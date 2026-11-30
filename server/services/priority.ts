import type { DatabaseSync } from 'node:sqlite';
import type { PriorityFactorBreakdown, PriorityLevel, PriorityWeightsConfig } from '../../src/types/drainwatch.ts';

const DEFAULT_WEIGHTS: PriorityWeightsConfig = {
  severity_weight: 0.35,
  repeated_weight: 0.25,
  delay_weight: 0.20,
  rainfall_weight: 0.20,
};

export function getPriorityWeights(db: DatabaseSync): PriorityWeightsConfig {
  const row = db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?').get('priority_weights') as
    | { setting_value: string }
    | undefined;
  if (!row) return DEFAULT_WEIGHTS;
  try {
    const parsed = JSON.parse(row.setting_value) as Partial<PriorityWeightsConfig>;
    return {
      severity_weight: Number(parsed.severity_weight ?? DEFAULT_WEIGHTS.severity_weight),
      repeated_weight: Number(parsed.repeated_weight ?? DEFAULT_WEIGHTS.repeated_weight),
      delay_weight: Number(parsed.delay_weight ?? DEFAULT_WEIGHTS.delay_weight),
      rainfall_weight: Number(parsed.rainfall_weight ?? DEFAULT_WEIGHTS.rainfall_weight),
    };
  } catch {
    return DEFAULT_WEIGHTS;
  }
}

export function mapSeverityToScore(severity: string): number {
  switch (severity) {
    case 'critical':
      return 95;
    case 'high':
      return 78;
    case 'medium':
      return 52;
    case 'low':
    default:
      return 25;
  }
}

export function scoreToPriorityLevel(score: number): PriorityLevel {
  if (score >= 81) return 'critical';
  if (score >= 61) return 'high';
  if (score >= 31) return 'medium';
  return 'low';
}

export function calculatePriorityScore(params: {
  db: DatabaseSync;
  severity: string;
  relatedCount: number;
  createdAtIso: string;
  rainfallMm?: number;
  forecastRain24hMm?: number;
}): { score: number; level: PriorityLevel; breakdown: PriorityFactorBreakdown } {
  const weights = getPriorityWeights(params.db);
  const weightSum =
    weights.severity_weight + weights.repeated_weight + weights.delay_weight + weights.rainfall_weight || 1;

  const wSeverity = weights.severity_weight / weightSum;
  const wRepeated = weights.repeated_weight / weightSum;
  const wDelay = weights.delay_weight / weightSum;
  const wRainfall = weights.rainfall_weight / weightSum;

  const severityScore = mapSeverityToScore(params.severity);
  const repeatedScore = Math.min(100, params.relatedCount * 25 + (params.relatedCount > 0 ? 20 : 10));

  const ageHours = Math.max(0, (Date.now() - new Date(params.createdAtIso).getTime()) / 3600000);
  const delayScore = Math.min(100, Math.round(15 + (ageHours / 168) * 85));

  const rainCombined = (params.rainfallMm ?? 0) * 4 + (params.forecastRain24hMm ?? 0) * 1.5;
  const rainfallScore = Math.min(100, Math.max(15, Math.round(15 + rainCombined)));

  const finalScore = Number(
    (
      severityScore * wSeverity +
      repeatedScore * wRepeated +
      delayScore * wDelay +
      rainfallScore * wRainfall
    ).toFixed(1)
  );

  const level = scoreToPriorityLevel(finalScore);

  const explanation = `Priority ${finalScore}/100 (${level.toUpperCase()}): Visual severity=${severityScore} (${Math.round(
    wSeverity * 100
  )}%), nearby reports=${repeatedScore} (${Math.round(wRepeated * 100)}%), unresolved age=${delayScore} (${Math.round(
    wDelay * 100
  )}%), rainfall context=${rainfallScore} (${Math.round(wRainfall * 100)}%). Supports inspection triage.`;

  return {
    score: finalScore,
    level,
    breakdown: {
      severity_score: severityScore,
      severity_weight: Number(wSeverity.toFixed(2)),
      repeated_score: repeatedScore,
      repeated_weight: Number(wRepeated.toFixed(2)),
      delay_score: delayScore,
      delay_weight: Number(wDelay.toFixed(2)),
      rainfall_score: rainfallScore,
      rainfall_weight: Number(wRainfall.toFixed(2)),
      final_score: finalScore,
      explanation,
    },
  };
}
