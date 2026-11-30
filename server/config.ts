import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');
export const DB_PATH = path.resolve(DATA_DIR, 'drainwatch.db');

export const ALLOWED_BUCKETS = ['drainage-reports', 'resolution-evidence', 'user-avatars'] as const;
export type StorageBucket = (typeof ALLOWED_BUCKETS)[number];

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// In-memory cryptographically random fallback if env vars are not set.
// Never hardcoded, never persisted to plaintext files.
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

export function getSignedUrlSecret(): string {
  const configured = process.env.SIGNED_URL_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  return crypto.createHmac('sha256', getSessionSecret()).update('signed-storage-url').digest('hex');
}

export function getGeminiApiKey(): string {
  return process.env.GEMINI_API_KEY?.trim() || '';
}

export function getGeminiModel(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (!raw || raw.includes('1.5') || raw.includes('2.0')) {
    return 'gemini-4-hydrogen';
  }
  return raw;
}

export function getOpenMeteoBaseUrl(): string {
  return process.env.OPEN_METEO_BASE_URL?.trim() || 'https://api.open-meteo.com/v1';
}

function cleanEnvSecret(raw?: string): string {
  if (!raw) return '';
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

export function getMaptilerApiKey(): { key: string; source: 'server' | 'vite' | 'none' } {
  const serverKey = cleanEnvSecret(process.env.MAPTILER_API_KEY);
  if (serverKey && serverKey !== 'MY_MAPTILER_API_KEY') {
    return { key: serverKey, source: 'server' };
  }
  const viteKey = cleanEnvSecret(process.env.VITE_MAPTILER_API_KEY);
  if (viteKey && viteKey !== 'MY_MAPTILER_API_KEY') {
    return { key: viteKey, source: 'vite' };
  }
  return { key: '', source: 'none' };
}

export function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const bucket of ALLOWED_BUCKETS) {
    fs.mkdirSync(path.resolve(UPLOADS_DIR, bucket), { recursive: true });
  }
}
