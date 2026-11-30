import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyAuthToken } from './security.ts';

interface ClientMeta {
  ws: WebSocket;
  userId: string | null;
  role: string | null;
  isDemo: boolean;
}

const clients = new Set<ClientMeta>();

export function initWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      if (parsed.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    let userId: string | null = null;
    let role: string | null = null;
    let isDemo = false;

    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const token = url.searchParams.get('token');
      if (token) {
        const payload = verifyAuthToken(token);
        if (payload) {
          userId = payload.sub;
          role = payload.role;
          isDemo = payload.is_demo;
        }
      }
    } catch {
      // ignore malformed URL
    }

    const meta: ClientMeta = { ws, userId, role, isDemo };
    clients.add(meta);

    ws.send(JSON.stringify({ event: 'ws:connected', timestamp: new Date().toISOString() }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && msg.token) {
          const payload = verifyAuthToken(msg.token);
          if (payload) {
            meta.userId = payload.sub;
            meta.role = payload.role;
            meta.isDemo = payload.is_demo;
          }
        }
      } catch {
        // ignore invalid frames
      }
    });

    ws.on('close', () => {
      clients.delete(meta);
    });
  });

  return wss;
}

export function broadcastEvent(
  event: string,
  payload: Record<string, unknown>,
  options?: { targetUserId?: string; demoOnly?: boolean }
): void {
  const frame = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (options?.targetUserId && client.userId !== options.targetUserId && client.role !== 'admin') {
      continue;
    }
    if (typeof options?.demoOnly === 'boolean' && client.userId && client.isDemo !== options.demoOnly) {
      continue;
    }
    try {
      client.ws.send(frame);
    } catch {
      // ignore closed socket race
    }
  }
}
