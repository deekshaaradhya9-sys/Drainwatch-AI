import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import { ensureDirectories, getGeminiApiKey } from './server/config.ts';
import { getDb } from './server/db.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createOperationsRouter } from './server/routes/operations.ts';
import { createReportsRouter } from './server/routes/reports.ts';
import { initWebSocketServer } from './server/ws.ts';

async function startServer(): Promise<void> {
  ensureDirectories();
  const db = getDb();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers tuned for iFrame + Leaflet OSM + Open-Meteo + PWA
  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://api.maptiler.com',
            'https://unpkg.com',
          ],
          connectSrc: [
            "'self'",
            'ws:',
            'wss:',
            'https://api.open-meteo.com',
            'https://api.maptiler.com',
            'https://nominatim.openstreetmap.org',
          ],
          frameAncestors: ["'self'", 'https://aistudio.google.com', 'https://*.google.com'],
        },
      },
    })
  );

  // Strict origin reflection only for configured origin or same-origin
  app.use((req, res, next) => {
    const allowedOrigin = process.env.FRONTEND_ORIGIN?.trim();
    const origin = req.headers.origin;
    if (origin && allowedOrigin && origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  const tileLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 3000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Map tile rate limit exceeded. Please wait briefly.' },
  });

  const globalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/map/tiles/'),
    message: { error: 'Rate limit exceeded. Please try again shortly.' },
  });

  app.use('/api/map/tiles', tileLimiter);
  app.use('/api', globalApiLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'DrainWatch AI',
      gemini_configured: Boolean(getGeminiApiKey() && getGeminiApiKey() !== 'MY_GEMINI_API_KEY'),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', createAuthRouter(db));
  app.use('/api', createReportsRouter(db));
  app.use('/api', createOperationsRouter(db));

  // Safe global API error handler (never leaks stack traces)
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(500).json({ error: message });
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distPath)) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {
          server: httpServer,
          path: '/vite-hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  initWebSocketServer(httpServer);

  const PORT = Number(process.env.PORT || 3000);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DrainWatch AI full-stack server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DrainWatch AI server:', err);
  process.exit(1);
});
