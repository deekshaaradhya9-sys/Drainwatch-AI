import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  LineChart,
  Line,
} from 'recharts';
import { Download, Flame } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import type { DrainageReport, HotspotCluster } from '../types/drainwatch';
import { exportReportsCsv } from '../utils/formatters';

export const AnalyticsPage: React.FC = () => {
  const { user, apiFetch } = useAuth();
  const [mode, setMode] = useState<'demo' | 'live'>(() => (user?.is_demo || !user ? 'demo' : 'live'));
  const [data, setData] = useState<{
    overview: {
      total_reports: number;
      open_reports: number;
      high_priority_open: number;
      resolved_reports: number;
      avg_resolution_hours: number;
    };
    categories: Array<{ category: string; count: number }>;
    trends: Array<{ date: string; submitted: number; resolved: number }>;
    areaDistribution: Array<{ address: string; count: number; avg_priority: number }>;
    staffWorkload: Array<{ id: string; full_name: string; active_count: number; completed_count: number }>;
  } | null>(null);
  const [hotspots, setHotspots] = useState<HotspotCluster[]>([]);
  const [exportList, setExportList] = useState<DrainageReport[]>([]);
  const [isNarrow, setIsNarrow] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 640 : false));

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (user) setMode(user.is_demo ? 'demo' : 'live');
  }, [user]);

  useEffect(() => {
    Promise.all([
      fetch(`/api/analytics/overview?mode=${mode}`).then((r) => r.json()),
      fetch(`/api/map/hotspots?mode=${mode}`).then((r) => r.json()),
      fetch(`/api/map/reports?mode=${mode}`).then((r) => r.json()),
    ])
      .then(([ov, hs, rep]) => {
        setData(ov);
        setHotspots(hs.hotspots || []);
        setExportList(rep.reports || []);
      })
      .catch(() => {});
  }, [mode, apiFetch]);

  return (
    <AppLayout title="Analytics & Infrastructure Reports" breadcrumb="DrainWatch AI / Reporting">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {!user && (
              <div className="flex items-center p-1 rounded-xl bg-white dark:bg-[#0B1324] border border-slate-200 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setMode('demo')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg font-medium ${
                    mode === 'demo' ? 'bg-cyan-600 text-white' : 'text-slate-500'
                  }`}
                >
                  Demo Dataset
                </button>
                <button
                  type="button"
                  onClick={() => setMode('live')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg font-medium ${
                    mode === 'live' ? 'bg-cyan-600 text-white' : 'text-slate-500'
                  }`}
                >
                  Live Dataset
                </button>
              </div>
            )}
            <span className="text-xs font-mono text-slate-500">
              {mode === 'demo' ? 'DEMO DATA' : 'LIVE DATABASE'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => exportReportsCsv(exportList, `drainwatch-analytics-${mode}.csv`)}
            className="inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export Analytics CSV
          </button>
        </div>

        {/* Trend & Category Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
            <h3 className="font-display text-sm font-semibold mb-4">Daily Complaint &amp; Resolution Velocity</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data?.trends || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="submitted" stroke="#06B6D4" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="resolved" stroke="#16A34A" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
            <h3 className="font-display text-sm font-semibold mb-4">Area-Wise Complaint Concentration</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={(data?.areaDistribution || []).map((a) => ({
                    area: a.address.slice(0, isNarrow ? 16 : 26),
                    count: a.count,
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="area" width={isNarrow ? 96 : 140} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0891B2" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Hotspots & Maintenance Performance */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-orange-500" />
              <h3 className="font-display text-sm font-semibold">DBSCAN Repeated Hotspot Clusters</h3>
            </div>
            {hotspots.length === 0 ? (
              <p className="text-xs text-slate-500 py-6">No spatial clusters detected in this dataset yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {hotspots.map((hs) => (
                  <div key={hs.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white break-words">{hs.area_label}</p>
                      <p className="text-slate-500 font-mono">
                        Radius {hs.radius_meters}m · {hs.report_count} reports ({hs.unresolved_count} unresolved)
                      </p>
                    </div>
                    <span className="font-mono font-bold uppercase text-orange-600 dark:text-orange-400 tabular-nums shrink-0">
                      {hs.risk_level} ({hs.avg_priority_score})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-4">
            <h3 className="font-display text-sm font-semibold">Maintenance Crew Workload &amp; Completion</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.staffWorkload || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-6">No maintenance staff records in this dataset.</p>
              ) : (
                (data?.staffWorkload || []).map((s) => (
                  <div key={s.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">{s.full_name}</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                      {s.active_count} active · {s.completed_count} resolved
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};
