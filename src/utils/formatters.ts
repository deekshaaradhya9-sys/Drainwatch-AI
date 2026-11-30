import type { DrainageReport, PriorityLevel, ReportCategory, ReportStatus } from '../types/drainwatch';

export const CATEGORY_LABELS: Record<ReportCategory, string> = {
  garbage_accumulation: 'Garbage Accumulation',
  drainage_overflow: 'Drainage Overflow',
  waterlogging: 'Visible Waterlogging',
  surface_blockage: 'Surface Blockage',
  damaged_infrastructure: 'Damaged Infrastructure',
  plastic_waste: 'Plastic & Waste',
  other: 'Other Drainage Issue',
};

export const STATUS_LABELS: Record<ReportStatus, string> = {
  submitted: 'Submitted',
  ai_analysis_pending: 'AI Analysis Pending',
  under_review: 'Under Review',
  approved: 'Approved',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  rejected: 'Rejected',
};

export function getStatusStyle(status: ReportStatus): string {
  switch (status) {
    case 'resolved':
      return 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30';
    case 'in_progress':
    case 'assigned':
      return 'text-cyan-700 dark:text-cyan-300 bg-cyan-500/10 border-cyan-500/30';
    case 'approved':
    case 'under_review':
      return 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30';
    case 'rejected':
      return 'text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/30';
    default:
      return 'text-blue-700 dark:text-blue-300 bg-blue-500/10 border-blue-500/30';
  }
}

export function getPriorityColor(level: PriorityLevel): string {
  switch (level) {
    case 'critical':
      return '#DC2626';
    case 'high':
      return '#EA580C';
    case 'medium':
      return '#D97706';
    default:
      return '#0891B2';
  }
}

export function getPriorityTextClass(level: PriorityLevel): string {
  switch (level) {
    case 'critical':
      return 'text-red-600 dark:text-red-400';
    case 'high':
      return 'text-orange-600 dark:text-orange-400';
    case 'medium':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-cyan-600 dark:text-cyan-400';
  }
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function exportReportsCsv(reports: DrainageReport[], filename = 'drainwatch-reports.csv'): void {
  const headers = [
    'Report Number',
    'Title',
    'Category',
    'Status',
    'Priority Level',
    'Priority Score',
    'AI Status',
    'Latitude',
    'Longitude',
    'Address',
    'Mode',
    'Created At',
    'Resolved At',
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = reports.map((r) => [
    r.report_number,
    r.title,
    CATEGORY_LABELS[r.category] || r.category,
    STATUS_LABELS[r.status] || r.status,
    r.priority_level,
    r.priority_score,
    r.ai_analysis_status,
    r.latitude,
    r.longitude,
    r.address,
    r.is_demo ? 'DEMO DATA' : 'LIVE',
    r.created_at,
    r.resolved_at || '',
  ]);

  const csv = [headers.join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function compressImageFile(file: File, maxDimension = 1400, quality = 0.82): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const scale = maxDimension / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          resolve(new File([blob], file.name, { type: outputType, lastModified: Date.now() }));
        },
        outputType,
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}
