import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Compass, Search } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import type { DrainageReport } from '../types/drainwatch';
import { CATEGORY_LABELS, formatDateTime, getStatusStyle, STATUS_LABELS } from '../utils/formatters';

export const CitizenTrackingPage: React.FC = () => {
  const { user, apiFetch, lastRealtimeEvent } = useAuth();
  const [reports, setReports] = useState<DrainageReport[]>([]);
  const [selected, setSelected] = useState<DrainageReport | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const loadTracking = async () => {
    try {
      if (!user) {
        setReports([]);
        return;
      }
      const res = await apiFetch<{ reports: DrainageReport[] }>('/api/reports?scope=mine&limit=50');
      setReports(res.reports || []);
      if (selected) {
        const fresh = res.reports.find((r) => r.id === selected.id);
        if (fresh) setSelected(fresh);
      } else if (res.reports?.[0]) {
        setSelected(res.reports[0]);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTracking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, lastRealtimeEvent]);

  const filtered = reports.filter((r) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      r.report_number.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      r.address.toLowerCase().includes(q)
    );
  });

  return (
    <AppLayout title="Complaint Status Tracking" breadcrumb="DrainWatch AI / Citizen Tracking">
      {!user ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-6 sm:p-12 text-center space-y-4">
          <Compass className="h-10 w-10 mx-auto text-cyan-500" />
          <h2 className="font-display text-lg font-bold">Sign in to Track Your Complaints</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            View step-by-step status updates, assigned field teams, administrator notes, and before-and-after verification
            photographs.
          </p>
          <Link
            to="/auth"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500"
          >
            Sign In / Demo Mode
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5 space-y-4">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search report number or street..."
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-base sm:text-xs"
              />
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">No matching complaints found.</p>
            ) : (
              <div className="space-y-2.5">
                {filtered.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelected(r);
                      if (window.innerWidth < 1024) {
                        window.setTimeout(() => {
                          detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                        }, 80);
                      }
                    }}
                    className={`w-full text-left rounded-xl border p-4 transition-colors ${
                      selected?.id === r.id
                        ? 'border-cyan-500 bg-cyan-500/5'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                        {r.report_number}
                      </span>
                      <span className={`rounded-md border px-2 py-0.5 font-medium ${getStatusStyle(r.status)}`}>
                        {STATUS_LABELS[r.status]}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">{r.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">{r.address}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            ref={detailRef}
            className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-6"
          >
            {!selected ? (
              <p className="py-16 text-center text-sm text-slate-500">Select a report to view timeline &amp; evidence.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-cyan-600 dark:text-cyan-400">
                      {selected.report_number} · {CATEGORY_LABELS[selected.category]}
                    </p>
                    <h2 className="mt-1 font-display text-lg font-bold">{selected.title}</h2>
                    <p className="text-xs text-slate-500 mt-1">{selected.address}</p>
                  </div>
                  <Link
                    to={`/analysis/${selected.id}`}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:border-cyan-500"
                  >
                    View AI Assessment
                  </Link>
                </div>

                {/* Status History Timeline */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Inspection &amp; Resolution Timeline
                  </h3>
                  <div className="space-y-4">
                    {(selected.status_history || []).map((item) => (
                      <div key={item.id} className="flex items-start gap-3 text-xs">
                        {item.new_status === 'resolved' ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <Clock className="h-4 w-4 text-cyan-500 shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold text-slate-900 dark:text-white capitalize">
                              {item.new_status.replace('_', ' ')}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {formatDateTime(item.created_at)}
                            </span>
                          </div>
                          {item.comment && (
                            <p className="mt-0.5 text-slate-600 dark:text-slate-300">{item.comment}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Before & After Photos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs font-semibold mb-2">Submitted Photograph</p>
                    {selected.image_url ? (
                      <img
                        src={selected.image_url}
                        alt="Submitted issue"
                        referrerPolicy="no-referrer"
                        className="w-full aspect-[4/3] rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                      />
                    ) : (
                      <div className="aspect-[4/3] rounded-xl border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                        No photo uploaded
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold mb-2">Resolution Evidence</p>
                    {selected.evidence?.find((e) => e.evidence_type === 'completion') ? (
                      <img
                        src={selected.evidence.find((e) => e.evidence_type === 'completion')!.image_url}
                        alt="Resolution evidence"
                        referrerPolicy="no-referrer"
                        className="w-full aspect-[4/3] rounded-xl object-cover border border-emerald-500/40"
                      />
                    ) : (
                      <div className="aspect-[4/3] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-500 p-4 text-center">
                        Completion photograph will appear here once field maintenance finishes.
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </AppLayout>
  );
};
