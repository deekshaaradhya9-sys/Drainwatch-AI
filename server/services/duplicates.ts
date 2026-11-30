import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2)
  );
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicateCandidate {
  related_report_id: string;
  report_number: string;
  title: string;
  status: string;
  distance_meters: number;
  similarity_score: number;
  relationship_type: 'possible_duplicate' | 'nearby_cluster';
}

export function findAndLinkRelatedReports(params: {
  db: DatabaseSync;
  reportId: string;
  latitude: number;
  longitude: number;
  category: string;
  title: string;
  description: string;
  isDemo: boolean;
  linkInDb?: boolean;
}): DuplicateCandidate[] {
  const cutoffIso = new Date(Date.now() - 14 * 86400000).toISOString();
  const rows = params.db
    .prepare(
      `SELECT id, report_number, title, description, category, latitude, longitude, status, created_at
       FROM drainage_reports
       WHERE id != ? AND is_demo = ? AND status != 'rejected' AND created_at >= ?`
    )
    .all(params.reportId, params.isDemo ? 1 : 0, cutoffIso) as Array<{
    id: string;
    report_number: string;
    title: string;
    description: string;
    category: string;
    latitude: number;
    longitude: number;
    status: string;
    created_at: string;
  }>;

  const candidates: DuplicateCandidate[] = [];
  const sourceText = `${params.title} ${params.description}`;

  for (const row of rows) {
    const dist = haversineDistanceMeters(params.latitude, params.longitude, row.latitude, row.longitude);
    if (dist > 250) continue;

    const geoScore = Math.max(0, 1 - dist / 250);
    const catScore = row.category === params.category ? 1 : 0.25;
    const textScore = jaccardSimilarity(sourceText, `${row.title} ${row.description}`);
    const similarity = Number((geoScore * 0.55 + catScore * 0.25 + textScore * 0.20).toFixed(2));

    if (dist <= 150 || similarity >= 0.55) {
      const relType = dist <= 75 && similarity >= 0.65 ? 'possible_duplicate' : 'nearby_cluster';
      candidates.push({
        related_report_id: row.id,
        report_number: row.report_number,
        title: row.title,
        status: row.status,
        distance_meters: Math.round(dist),
        similarity_score: similarity,
        relationship_type: relType,
      });

      if (params.linkInDb) {
        const exists = params.db
          .prepare('SELECT id FROM related_reports WHERE report_id = ? AND related_report_id = ?')
          .get(params.reportId, row.id);
        if (!exists) {
          params.db
            .prepare(
              `INSERT INTO related_reports (id, report_id, related_report_id, similarity_score, distance_meters, relationship_type, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              crypto.randomUUID(),
              params.reportId,
              row.id,
              similarity,
              Math.round(dist),
              relType,
              new Date().toISOString()
            );
        }
      }
    }
  }

  return candidates.sort((a, b) => b.similarity_score - a.similarity_score).slice(0, 5);
}
