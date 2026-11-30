import { GoogleGenAI, Type } from '@google/genai';
import type { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { getGeminiApiKey, getGeminiModel } from '../config.ts';
import { resolveSafeStoragePath } from '../security.ts';
import type { PriorityLevel, ReportCategory } from '../../src/types/drainwatch.ts';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface StructuredDrainageAnalysis {
  is_relevant: boolean;
  detected_category: ReportCategory;
  confidence_score: number;
  severity: PriorityLevel;
  visual_indicators: string[];
  explanation: string;
  recommended_action: string;
}

const VALID_CATEGORIES = new Set<ReportCategory>([
  'garbage_accumulation',
  'drainage_overflow',
  'waterlogging',
  'surface_blockage',
  'damaged_infrastructure',
  'plastic_waste',
  'other',
]);

const VALID_SEVERITIES = new Set<PriorityLevel>(['low', 'medium', 'high', 'critical']);

export function loadImageBufferForAnalysis(imageUrl: string): { buffer: Buffer; mimeType: string } | null {
  if (imageUrl.startsWith('/src/assets/images/')) {
    const filename = path.basename(imageUrl);
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
    const baseDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const resolved = path.resolve(baseDir, filename);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) return null;
    return { buffer: fs.readFileSync(resolved), mimeType: 'image/jpeg' };
  }

  // Handle /api/storage/:bucket/:filename?...
  const match = imageUrl.match(/^\/api\/storage\/([^/]+)\/([^/?]+)/);
  if (!match) return null;
  const [, bucket, filename] = match;
  const safePath = resolveSafeStoragePath(decodeURIComponent(bucket), decodeURIComponent(filename));
  if (!safePath || !fs.existsSync(safePath)) return null;
  const ext = path.extname(safePath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return { buffer: fs.readFileSync(safePath), mimeType };
}

export async function analyzeDrainageImageWithGemini(params: {
  imageBuffer: Buffer;
  mimeType: string;
  userTitle?: string;
  userDescription?: string;
}): Promise<{
  ok: boolean;
  modelName: string;
  result?: StructuredDrainageAnalysis;
  error?: string;
}> {
  const modelName = getGeminiModel();
  const ai = createGeminiClient();
  if (!ai) {
    return {
      ok: false,
      modelName,
      error: 'GEMINI_API_KEY is not configured in environment secrets. Report saved with pending AI analysis.',
    };
  }

  const systemInstruction = `You are a municipal stormwater and urban drainage computer-vision triage assistant for DrainWatch AI.
Analyze the submitted street/drainage photograph strictly for VISIBLE surface evidence.
CRITICAL SCIENTIFIC RULE: Never claim that an underground pipe blockage is confirmed from a surface photograph alone. Always frame findings as preliminary surface assessments requiring human field inspection.
If the image is blurry, dark, or unrelated to streets, drains, waterlogging, waste, or civic infrastructure, set is_relevant to false, confidence_score below 0.4, and recommend uploading a clearer street/drainage photograph.
Allowed detected_category values: garbage_accumulation, drainage_overflow, waterlogging, surface_blockage, damaged_infrastructure, plastic_waste, other.
Allowed severity values: low, medium, high, critical.`;

  const promptText = `Inspect this uploaded field photograph.
Citizen context (if provided): Title="${params.userTitle || 'N/A'}", Description="${params.userDescription || 'N/A'}".
Return structured JSON describing visible indicators, preliminary severity, confidence (0.0 to 1.0), and recommended inspection action.`;

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.imageBuffer.toString('base64'),
            },
          },
          { text: promptText },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            is_relevant: { type: Type.BOOLEAN },
            detected_category: { type: Type.STRING },
            confidence_score: { type: Type.NUMBER },
            severity: { type: Type.STRING },
            visual_indicators: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            explanation: { type: Type.STRING },
            recommended_action: { type: Type.STRING },
          },
          required: [
            'is_relevant',
            'detected_category',
            'confidence_score',
            'severity',
            'visual_indicators',
            'explanation',
            'recommended_action',
          ],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return { ok: false, modelName, error: 'AI returned an empty analysis response.' };
    }

    const parsed = JSON.parse(rawText) as Partial<StructuredDrainageAnalysis>;
    const cat = VALID_CATEGORIES.has(parsed.detected_category as ReportCategory)
      ? (parsed.detected_category as ReportCategory)
      : 'other';
    const sev = VALID_SEVERITIES.has(parsed.severity as PriorityLevel)
      ? (parsed.severity as PriorityLevel)
      : 'medium';
    const conf = Math.max(0, Math.min(1, Number(parsed.confidence_score ?? 0.5)));

    return {
      ok: true,
      modelName,
      result: {
        is_relevant: Boolean(parsed.is_relevant),
        detected_category: cat,
        confidence_score: Number(conf.toFixed(2)),
        severity: sev,
        visual_indicators: Array.isArray(parsed.visual_indicators)
          ? parsed.visual_indicators.slice(0, 6).map(String)
          : [],
        explanation: String(parsed.explanation || 'Preliminary surface inspection completed.'),
        recommended_action: String(
          parsed.recommended_action || 'Arrange a field inspection to verify drainage condition.'
        ),
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini vision request failed';
    return { ok: false, modelName, error: message };
  }
}

export async function compareBeforeAfterImagesWithGemini(params: {
  beforeUrl: string;
  afterBuffer: Buffer;
  afterMime: string;
}): Promise<string | null> {
  const ai = createGeminiClient();
  if (!ai) return null;

  const beforeImg = loadImageBufferForAnalysis(params.beforeUrl);
  if (!beforeImg) return null;

  try {
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: beforeImg.mimeType,
              data: beforeImg.buffer.toString('base64'),
            },
          },
          {
            inlineData: {
              mimeType: params.afterMime,
              data: params.afterBuffer.toString('base64'),
            },
          },
          {
            text: 'Compare Image 1 (before maintenance) and Image 2 (after maintenance). In 2 concise sentences, summarize visible surface changes to assist a human administrator reviewing resolution evidence. Never claim underground pipe clearance is guaranteed from surface photos alone.',
          },
        ],
      },
    });
    return response.text?.trim() || null;
  } catch {
    return null;
  }
}

export async function runReportAssistant(params: {
  db: DatabaseSync;
  userId?: string;
  role?: string;
  isDemo?: boolean;
  message: string;
}): Promise<{ reply: string; model: string }> {
  const model = getGeminiModel();
  const ai = createGeminiClient();

  let contextReports: Array<{
    report_number: string;
    title: string;
    status: string;
    priority_level: string;
    priority_score: number;
    address: string;
  }> = [];

  if (params.userId) {
    const sql =
      params.role === 'admin'
        ? `SELECT report_number, title, status, priority_level, priority_score, address FROM drainage_reports WHERE is_demo = ? ORDER BY updated_at DESC LIMIT 8`
        : `SELECT report_number, title, status, priority_level, priority_score, address FROM drainage_reports WHERE user_id = ? AND is_demo = ? ORDER BY updated_at DESC LIMIT 8`;

    contextReports =
      params.role === 'admin'
        ? (params.db.prepare(sql).all(params.isDemo ? 1 : 0) as typeof contextReports)
        : (params.db.prepare(sql).all(params.userId, params.isDemo ? 1 : 0) as typeof contextReports);
  }

  if (!ai) {
    return {
      model: 'local-knowledge-fallback',
      reply:
        'DrainWatch AI Assistant: To report an issue, open "Report Issue", attach a clear JPEG/PNG/WebP photo of the surface drain, confirm your GPS pin, and submit. Note: AI vision analysis requires GEMINI_API_KEY configured on the server; I can still guide you through reporting, tracking, and drainage safety.',
    };
  }

  const systemInstruction = `You are the DrainWatch AI Report Assistant.
Help citizens, maintenance staff, and municipal administrators:
1. Understand how to submit a clear drainage photo and location report.
2. Check their actual complaint statuses ONLY from the verified database context provided below.
3. Understand AI confidence scores and preliminary surface assessments (never claim underground blockage is confirmed by photo alone).
4. Share practical urban drainage safety tips (e.g., avoid walking through flooded curb inlets, never lift heavy grates without PPE).
STRICT RULE: Never invent report IDs, statuses, or claim repairs are complete unless shown in the verified database context below.

Verified authorized database records for this session:
${contextReports.length > 0 ? JSON.stringify(contextReports, null, 2) : 'No user-specific reports found in this session.'}`;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: params.message.slice(0, 1200),
      config: { systemInstruction },
    });
    return {
      model,
      reply: response.text?.trim() || 'Unable to generate a response right now. Please try again.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Assistant request failed';
    return {
      model,
      reply: `Assistant encountered an upstream error (${msg}). Please verify your question or check your server Gemini configuration.`,
    };
  }
}
