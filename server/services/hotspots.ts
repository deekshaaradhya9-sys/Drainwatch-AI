import type { HotspotCluster, PriorityLevel } from '../../src/types/drainwatch.ts';
import { haversineDistanceMeters } from './duplicates.ts';

interface ReportPoint {
  id: string;
  latitude: number;
  longitude: number;
  priority_score: number;
  status: string;
  address: string;
}

export function detectDbscanHotspots(
  reports: ReportPoint[],
  epsMeters = 450,
  minPts = 2
): HotspotCluster[] {
  const n = reports.length;
  if (n < minPts) return [];

  const visited = new Array<boolean>(n).fill(false);
  const clusterIds = new Array<number>(n).fill(-1);
  let currentCluster = 0;

  const regionQuery = (idx: number): number[] => {
    const neighbors: number[] = [];
    const p = reports[idx];
    for (let j = 0; j < n; j++) {
      if (haversineDistanceMeters(p.latitude, p.longitude, reports[j].latitude, reports[j].longitude) <= epsMeters) {
        neighbors.push(j);
      }
    }
    return neighbors;
  };

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const neighbors = regionQuery(i);
    if (neighbors.length < minPts) continue;

    clusterIds[i] = currentCluster;
    const queue = [...neighbors];
    let head = 0;

    while (head < queue.length) {
      const q = queue[head++];
      if (!visited[q]) {
        visited[q] = true;
        const qNeighbors = regionQuery(q);
        if (qNeighbors.length >= minPts) {
          for (const nb of qNeighbors) {
            if (!queue.includes(nb)) queue.push(nb);
          }
        }
      }
      if (clusterIds[q] === -1) {
        clusterIds[q] = currentCluster;
      }
    }
    currentCluster++;
  }

  const grouped = new Map<number, ReportPoint[]>();
  for (let i = 0; i < n; i++) {
    const cid = clusterIds[i];
    if (cid === -1) continue;
    const arr = grouped.get(cid) ?? [];
    arr.push(reports[i]);
    grouped.set(cid, arr);
  }

  const hotspots: HotspotCluster[] = [];
  for (const [cid, members] of grouped.entries()) {
    const centroidLat = members.reduce((s, m) => s + m.latitude, 0) / members.length;
    const centroidLng = members.reduce((s, m) => s + m.longitude, 0) / members.length;
    const maxDist = Math.max(
      140,
      ...members.map((m) => haversineDistanceMeters(centroidLat, centroidLng, m.latitude, m.longitude) + 75)
    );
    const unresolvedCount = members.filter((m) => m.status !== 'resolved' && m.status !== 'rejected').length;
    const avgPriority = Number(
      (members.reduce((s, m) => s + Number(m.priority_score || 0), 0) / members.length).toFixed(1)
    );

    let riskLevel: PriorityLevel = 'low';
    if (avgPriority >= 78 || unresolvedCount >= 3) riskLevel = 'critical';
    else if (avgPriority >= 60 || unresolvedCount >= 2) riskLevel = 'high';
    else if (avgPriority >= 35) riskLevel = 'medium';

    const firstAddress = members[0]?.address?.split(',').slice(0, 2).join(', ') || 'Urban Corridor';

    hotspots.push({
      id: `hotspot-${cid + 1}`,
      centroid_lat: Number(centroidLat.toFixed(6)),
      centroid_lng: Number(centroidLng.toFixed(6)),
      radius_meters: Math.round(maxDist),
      report_count: members.length,
      unresolved_count: unresolvedCount,
      avg_priority_score: avgPriority,
      area_label: firstAddress,
      risk_level: riskLevel,
      report_ids: members.map((m) => m.id),
    });
  }

  return hotspots.sort((a, b) => b.unresolved_count - a.unresolved_count || b.avg_priority_score - a.avg_priority_score);
}
