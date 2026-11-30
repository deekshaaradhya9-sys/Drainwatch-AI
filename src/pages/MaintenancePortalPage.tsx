import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ExternalLink, MapPin, Play, Upload, Wrench } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  CATEGORY_LABELS,
  compressImageFile,
  formatDateTime,
  getStatusStyle,
  STATUS_LABELS,
} from '../utils/formatters';
import type { ReportCategory, ReportStatus, PriorityLevel } from '../types/drainwatch';

interface AssignedTask {
  id: string;
  report_id: string;
  report_number: string;
  title: string;
  description: string;
  category: ReportCategory;
  latitude: number;
  longitude: number;
  address: string;
  image_url: string | null;
  report_status: ReportStatus;
  priority_level: PriorityLevel;
  priority_score: number;
  notes: string | null;
  assigned_at: string;
  staff_name: string;
}

export const MaintenancePortalPage: React.FC = () => {
  const { user, apiFetch, lastRealtimeEvent } = useAuth();
  const { notify } = useToast();

  const [tasks, setTasks] = useState<AssignedTask[]>([]);
  const [selected, setSelected] = useState<AssignedTask | null>(null);
  const [notes, setNotes] = useState('');
  const [completionFile, setCompletionFile] = useState<File | null>(null);
  const [completionPreview, setCompletionPreview] = useState<string | null>(null);
  const [aiComparison, setAiComparison] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const loadTasks = async () => {
    try {
      const data = await apiFetch<{ assignments: AssignedTask[] }>('/api/assignments');
      setTasks(data.assignments || []);
      if (selected) {
        const refreshed = data.assignments.find((t) => t.id === selected.id);
        if (refreshed) setSelected(refreshed);
      } else if (data.assignments?.[0]) {
        setSelected(data.assignments[0]);
      }
    } catch (err) {
      notify('Load Error', err instanceof Error ? err.message : 'Could not load assigned tasks.', 'error');
    }
  };

  useEffect(() => {
    if (user && (user.role === 'staff' || user.role === 'admin')) {
      loadTasks();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, lastRealtimeEvent]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file);
    setCompletionFile(compressed);
    setCompletionPreview(URL.createObjectURL(compressed));
  };

  const uploadCompletionPhoto = async () => {
    if (!selected || !completionFile) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('report_id', selected.report_id);
      fd.append('evidence_type', 'completion');
      fd.append('description', notes || 'Field completion verification photograph');
      fd.append('file', completionFile);

      const res = await apiFetch<{ evidence: { ai_comparison: string | null } }>('/api/maintenance/evidence', {
        method: 'POST',
        body: fd,
      });
      setAiComparison(res.evidence.ai_comparison);
      notify('Completion Photo Uploaded', 'Verification photo stored securely.', 'success');
    } catch (err) {
      notify('Upload Failed', err instanceof Error ? err.message : 'Unable to upload evidence.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async (status: 'in_progress' | 'resolved') => {
    if (!selected) return;
    setBusy(true);
    try {
      await apiFetch('/api/maintenance/status', {
        method: 'PATCH',
        body: JSON.stringify({ report_id: selected.report_id, status, notes }),
      });
      notify(
        status === 'resolved' ? 'Task Resolved' : 'Work Started',
        status === 'resolved'
          ? 'Completion verified and citizen notified.'
          : 'Report marked as In Progress.',
        'success'
      );
      setNotes('');
      await loadTasks();
    } catch (err) {
      notify('Action Blocked', err instanceof Error ? err.message : 'Could not update status.', 'warning');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppLayout title="Maintenance Team Portal" breadcrumb="DrainWatch AI / Field Operations">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Task Queue */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Assigned Field Tasks ({tasks.length})</h2>
            <Wrench className="h-4 w-4 text-cyan-500" />
          </div>

          {tasks.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">No field tasks assigned right now.</p>
          ) : (
            <div className="space-y-3">
              {tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelected(t);
                    setAiComparison(null);
                    setCompletionFile(null);
                    setCompletionPreview(null);
                    if (window.innerWidth < 1024) {
                      window.setTimeout(() => {
                        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                      }, 80);
                    }
                  }}
                  className={`w-full text-left rounded-xl border p-4 transition-colors ${
                    selected?.id === t.id
                      ? 'border-cyan-500 bg-cyan-500/5'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                      {t.report_number}
                    </span>
                    <span className="font-mono font-bold tabular-nums uppercase">
                      {t.priority_level} · {t.priority_score}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{t.title}</p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 truncate">{t.address}</span>
                    <span className={`rounded-md border px-2 py-0.5 font-medium shrink-0 ${getStatusStyle(t.report_status)}`}>
                      {STATUS_LABELS[t.report_status]}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Selected Task Execution Panel */}
        <div
          ref={detailRef}
          className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-5"
        >
          {!selected ? (
            <p className="py-16 text-center text-sm text-slate-500">Select an assigned task to inspect and update.</p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                    {selected.report_number} · {CATEGORY_LABELS[selected.category]}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
                    {selected.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 flex items-start gap-1.5 break-words">
                    <MapPin className="h-3.5 w-3.5 text-cyan-500 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words">
                      {selected.address} ({selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)})
                    </span>
                  </p>
                </div>

                <a
                  href={`https://www.openstreetmap.org/?mlat=${selected.latitude}&mlon=${selected.longitude}#map=17/${selected.latitude}/${selected.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:border-cyan-500 shrink-0"
                >
                  Navigate (OSM)
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-xs space-y-2">
                <p className="text-slate-700 dark:text-slate-300">{selected.description}</p>
                {selected.notes && (
                  <p className="text-cyan-700 dark:text-cyan-300">
                    <strong>Dispatch Note:</strong> {selected.notes}
                  </p>
                )}
                <p className="text-slate-400 font-mono">Assigned: {formatDateTime(selected.assigned_at)}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold mb-2">Citizen Reported Photo</p>
                  {selected.image_url ? (
                    <img
                      src={selected.image_url}
                      alt="Before maintenance"
                      referrerPolicy="no-referrer"
                      className="w-full aspect-[4/3] rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                    />
                  ) : (
                    <div className="aspect-[4/3] rounded-xl border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                      No initial photo
                    </div>
                  )}
                </div>

                <div>
                  <p className="text-xs font-semibold mb-2">Completion Verification Photo (Required)</p>
                  {completionPreview ? (
                    <img
                      src={completionPreview}
                      alt="Completion preview"
                      className="w-full aspect-[4/3] rounded-xl object-cover border border-emerald-500/40"
                    />
                  ) : (
                    <label className="aspect-[4/3] flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 cursor-pointer hover:border-cyan-500 p-4 text-center">
                      <Camera className="h-7 w-7 text-cyan-500" />
                      <span className="mt-2 text-xs font-medium">Upload post-clearance photo</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        onChange={handlePhotoSelect}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>

              {aiComparison && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-xs text-slate-700 dark:text-slate-200">
                  <strong className="text-emerald-600 dark:text-emerald-400">AI Before/After Comparison: </strong>
                  {aiComparison}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5">Inspection &amp; Work Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Describe debris removed, drain grate cleared, or civil repair notes..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-xs"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  disabled={busy || selected.report_status === 'resolved'}
                  onClick={() => updateStatus('in_progress')}
                  className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Mark In Progress
                </button>

                {completionFile && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={uploadCompletionPhoto}
                    className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload Completion Photo
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy || selected.report_status === 'resolved'}
                  onClick={() => updateStatus('resolved')}
                  className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Mark Work Completed
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
};
