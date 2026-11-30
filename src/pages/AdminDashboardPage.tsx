import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  AreaChart,
  Area,
} from 'recharts';
import {
  Download,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UserPlus,
  CheckCircle2,
  Sliders,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  DrainageReport,
  PriorityWeightsConfig,
  ReportStatus,
  UserProfile,
  UserRole,
} from '../types/drainwatch';
import {
  CATEGORY_LABELS,
  exportReportsCsv,
  formatDateTime,
  getStatusStyle,
  STATUS_LABELS,
} from '../utils/formatters';

interface StaffSummary {
  id: string;
  full_name: string;
  email: string;
  area: string | null;
  active_tasks: number;
}

interface RecommendationItem {
  report_id: string;
  report_number: string;
  title: string;
  address: string;
  priority_level: string;
  priority_score: number;
  suggested_staff_id: string | null;
  suggested_staff_name: string | null;
  rationale: string;
}

export const AdminDashboardPage: React.FC = () => {
  const { user, apiFetch, lastRealtimeEvent } = useAuth();
  const { notify } = useToast();

  const [reports, setReports] = useState<DrainageReport[]>([]);
  const [staff, setStaff] = useState<StaffSummary[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [overview, setOverview] = useState<{
    total_reports: number;
    open_reports: number;
    high_priority_open: number;
    assigned_or_active: number;
    resolved_reports: number;
    avg_resolution_hours: number;
  } | null>(null);
  const [categories, setCategories] = useState<Array<{ category: string; count: number }>>([]);
  const [trends, setTrends] = useState<Array<{ date: string; submitted: number; resolved: number }>>([]);
  const [weights, setWeights] = useState<PriorityWeightsConfig>({
    severity_weight: 0.35,
    repeated_weight: 0.25,
    delay_weight: 0.20,
    rainfall_weight: 0.20,
  });

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedReport, setSelectedReport] = useState<DrainageReport | null>(null);
  const [assignStaffId, setAssignStaffId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DrainageReport | null>(null);
  const [activeTab, setActiveTab] = useState<'operations' | 'users' | 'settings'>('operations');
  const detailRef = useRef<HTMLDivElement | null>(null);

  const mode = user?.is_demo ? 'demo' : 'live';

  const loadAll = async () => {
    try {
      const [repRes, ovRes, stRes, recRes, usrRes, setRes] = await Promise.all([
        apiFetch<{ reports: DrainageReport[] }>(`/api/reports?mode=${mode}&limit=100`),
        apiFetch<{
          overview: typeof overview;
          categories: Array<{ category: string; count: number }>;
          trends: Array<{ date: string; submitted: number; resolved: number }>;
        }>(`/api/analytics/overview?mode=${mode}`),
        apiFetch<{ staff: StaffSummary[] }>(`/api/staff?mode=${mode}`),
        apiFetch<{ recommendations: RecommendationItem[] }>(`/api/analytics/recommendations?mode=${mode}`),
        apiFetch<{ users: UserProfile[] }>(`/api/admin/users?mode=${mode}`),
        apiFetch<{ priority_weights: PriorityWeightsConfig }>('/api/admin/settings'),
      ]);

      setReports(repRes.reports || []);
      setOverview(ovRes.overview || null);
      setCategories(ovRes.categories || []);
      setTrends(ovRes.trends || []);
      setStaff(stRes.staff || []);
      setRecommendations(recRes.recommendations || []);
      setUsers(usrRes.users || []);
      if (setRes.priority_weights) setWeights(setRes.priority_weights);
    } catch (err) {
      notify('Load Error', err instanceof Error ? err.message : 'Unable to load command center data.', 'error');
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, lastRealtimeEvent]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          r.title.toLowerCase().includes(q) ||
          r.address.toLowerCase().includes(q) ||
          r.report_number.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [reports, statusFilter, search]);

  const handleAssign = async (reportId: string, staffId: string, notesText: string) => {
    if (!staffId) {
      notify('Select Crew', 'Choose a maintenance staff member before dispatching.', 'warning');
      return;
    }
    try {
      await apiFetch('/api/assignments', {
        method: 'POST',
        body: JSON.stringify({ report_id: reportId, staff_id: staffId, notes: notesText }),
      });
      notify('Crew Dispatched', 'Maintenance assignment saved and notifications sent.', 'success');
      setAssignNotes('');
      await loadAll();
    } catch (err) {
      notify('Assignment Failed', err instanceof Error ? err.message : 'Could not assign staff.', 'error');
    }
  };

  const handleStatusChange = async (reportId: string, nextStatus: ReportStatus) => {
    try {
      const res = await apiFetch<{ report: DrainageReport }>(`/api/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setSelectedReport(res.report);
      notify('Status Updated', `Report transitioned to ${STATUS_LABELS[nextStatus]}.`, 'success');
      await loadAll();
    } catch (err) {
      notify('Update Failed', err instanceof Error ? err.message : 'Unable to update status.', 'error');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/reports/${deleteTarget.id}`, { method: 'DELETE' });
      notify('Report Deleted', `${deleteTarget.report_number} removed with audit log.`, 'info');
      setDeleteTarget(null);
      if (selectedReport?.id === deleteTarget.id) setSelectedReport(null);
      await loadAll();
    } catch (err) {
      notify('Delete Failed', err instanceof Error ? err.message : 'Unable to delete report.', 'error');
    }
  };

  const handleRoleUpdate = async (userId: string, role: UserRole) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      notify('Permissions Updated', `Account role set to ${role}.`, 'success');
      await loadAll();
    } catch (err) {
      notify('Role Change Blocked', err instanceof Error ? err.message : 'Unable to update role.', 'error');
    }
  };

  const saveWeights = async () => {
    try {
      const res = await apiFetch<{ priority_weights: PriorityWeightsConfig }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(weights),
      });
      setWeights(res.priority_weights);
      notify('Weights Saved', 'Priority scoring algorithm weights updated.', 'success');
    } catch (err) {
      notify('Save Failed', err instanceof Error ? err.message : 'Unable to update settings.', 'error');
    }
  };

  return (
    <AppLayout title="Administrator Command Center" breadcrumb="DrainWatch AI / Municipal Operations">
      <div className="space-y-6">
        {/* Top Mode Tabs & Export */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="grid grid-cols-1 sm:inline-flex w-full sm:w-auto items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#0B1324] border border-slate-200 dark:border-slate-800">
            {[
              { id: 'operations', label: 'Operations & Triage', icon: ShieldCheck },
              { id: 'users', label: 'Users & Field Crews', icon: UserPlus },
              { id: 'settings', label: 'Priority Weights', icon: Settings2 },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as typeof activeTab)}
                  className={`inline-flex min-h-[40px] items-center justify-center sm:justify-start gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === t.id
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => exportReportsCsv(filteredReports, `drainwatch-${mode}-reports.csv`)}
            className="inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1324] px-4 py-2 text-xs font-semibold hover:border-cyan-500 transition-colors shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-cyan-500" />
            Export CSV ({filteredReports.length})
          </button>
        </div>

        {activeTab === 'operations' && (
          <>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {[
                { label: 'Total Complaints', value: overview?.total_reports ?? '—' },
                { label: 'Open Queue', value: overview?.open_reports ?? '—', accent: 'text-cyan-500' },
                { label: 'High / Critical', value: overview?.high_priority_open ?? '—', accent: 'text-red-500' },
                { label: 'Active Crews', value: overview?.assigned_or_active ?? '—', accent: 'text-amber-500' },
                { label: 'Resolved', value: overview?.resolved_reports ?? '—', accent: 'text-emerald-500' },
                {
                  label: 'Avg Resolution',
                  value: overview ? `${overview.avg_resolution_hours}h` : '—',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4"
                >
                  <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                  <p className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${kpi.accent || ''}`}>
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Charts + Intelligent Recommendations */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-5">
                <h3 className="font-display text-sm font-semibold mb-4">Category Distribution</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categories.map((c) => ({ name: c.category.replace('_', ' '), count: c.count }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#06B6D4" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-5">
                <h3 className="font-display text-sm font-semibold mb-4">Submission vs Resolution Trend</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="submitted" stroke="#06B6D4" fill="#06B6D4" fillOpacity={0.2} />
                      <Area type="monotone" dataKey="resolved" stroke="#16A34A" fill="#16A34A" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold">Dispatch Recommendations (Approval Required)</h3>
                {recommendations.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">All open reports have been assigned.</p>
                ) : (
                  <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                    {recommendations.map((rec) => (
                      <div
                        key={rec.report_id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                            {rec.report_number}
                          </span>
                          <span className="font-mono font-bold tabular-nums">{rec.priority_score}/100</span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{rec.rationale}</p>
                        {rec.suggested_staff_id && (
                          <button
                            type="button"
                            onClick={() =>
                              handleAssign(
                                rec.report_id,
                                rec.suggested_staff_id!,
                                'Approved from intelligent dispatch recommendation'
                              )
                            }
                            className="w-full min-h-[40px] rounded-lg bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500"
                          >
                            Approve &amp; Assign to {rec.suggested_staff_name}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Report Management Table + Detail Drawer */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div
                className={`${
                  selectedReport ? 'lg:col-span-7' : 'lg:col-span-12'
                } min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5 space-y-4`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="font-display text-base font-semibold">Drainage Reports Queue</h3>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                    <div className="relative w-full sm:w-auto">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filter ID, title, area..."
                        className="w-full sm:w-48 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-base sm:text-xs"
                      />
                    </div>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      aria-label="Filter reports by status"
                      className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-base sm:text-xs"
                    >
                      <option value="">All Statuses</option>
                      {Object.entries(STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto max-w-full">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 pr-3 font-medium">ID</th>
                        <th className="py-2.5 pr-3 font-medium">Issue &amp; Location</th>
                        <th className="py-2.5 pr-3 font-medium">Status</th>
                        <th className="py-2.5 pr-3 font-medium text-right">Priority</th>
                        <th className="py-2.5 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredReports.map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => {
                            setSelectedReport(r);
                            setAssignStaffId(r.assignments?.[0]?.staff_id || staff[0]?.id || '');
                            if (window.innerWidth < 1024) {
                              window.setTimeout(() => {
                                detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                              }, 80);
                            }
                          }}
                          className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/60 ${
                            selectedReport?.id === r.id ? 'bg-cyan-500/5' : ''
                          }`}
                        >
                          <td className="py-3 pr-3 font-mono font-semibold text-cyan-600 dark:text-cyan-400 whitespace-nowrap">
                            {r.report_number}
                          </td>
                          <td className="py-3 pr-3 max-w-[200px] sm:max-w-xs">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">{r.title}</p>
                            <p className="text-slate-500 truncate">{r.address}</p>
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap">
                            <span className={`rounded-md border px-2 py-0.5 font-medium ${getStatusStyle(r.status)}`}>
                              {STATUS_LABELS[r.status]}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                            {r.priority_score} ({r.priority_level})
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(r);
                              }}
                              aria-label="Delete report"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedReport && (
                <div
                  ref={detailRef}
                  className="lg:col-span-5 min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5 space-y-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                        {selectedReport.report_number} · {CATEGORY_LABELS[selectedReport.category]}
                      </p>
                      <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                        {selectedReport.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Submitted by {selectedReport.reporter_name || 'Citizen'} ·{' '}
                        {formatDateTime(selectedReport.created_at)}
                      </p>
                    </div>
                  </div>

                  {/* Before & After Comparison */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 mb-1">Before (Citizen Photo)</p>
                      {selectedReport.image_url ? (
                        <img
                          src={selectedReport.image_url}
                          alt="Initial complaint"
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
                      <p className="text-[11px] font-medium text-slate-500 mb-1">After (Completion Photo)</p>
                      {selectedReport.evidence?.find((e) => e.evidence_type === 'completion') ? (
                        <img
                          src={selectedReport.evidence.find((e) => e.evidence_type === 'completion')!.image_url}
                          alt="Completion verification"
                          referrerPolicy="no-referrer"
                          className="w-full aspect-[4/3] rounded-xl object-cover border border-emerald-500/40"
                        />
                      ) : (
                        <div className="aspect-[4/3] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-500 text-center p-2">
                          Awaiting field completion photo
                        </div>
                      )}
                    </div>
                  </div>

                  {selectedReport.evidence?.find((e) => e.evidence_type === 'completion')?.ai_comparison && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-slate-700 dark:text-slate-200">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        AI Before/After Comparison:{' '}
                      </span>
                      {selectedReport.evidence.find((e) => e.evidence_type === 'completion')!.ai_comparison}
                    </div>
                  )}

                  {/* Status Controls */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold">Update Workflow Status</label>
                    <div className="flex flex-wrap gap-2">
                      {(['under_review', 'approved', 'resolved', 'rejected'] as ReportStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleStatusChange(selectedReport.id, st)}
                          className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            selectedReport.status === st
                              ? 'border-cyan-500 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {STATUS_LABELS[st]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Staff Assignment Controls */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-3">
                    <label className="block text-xs font-semibold">Assign Maintenance Crew</label>
                    <select
                      value={assignStaffId}
                      onChange={(e) => setAssignStaffId(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-base sm:text-xs"
                    >
                      <option value="">Select staff member...</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} ({s.active_tasks} active tasks)
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={assignNotes}
                      onChange={(e) => setAssignNotes(e.target.value)}
                      placeholder="Dispatch instructions..."
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-base sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAssign(selectedReport.id, assignStaffId, assignNotes)}
                      className="w-full min-h-[42px] rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                    >
                      Dispatch Maintenance Crew
                    </button>
                  </div>

                  {/* Related / Duplicate Reports */}
                  {selectedReport.related_reports && selectedReport.related_reports.length > 0 && (
                    <div className="text-xs space-y-1.5">
                      <p className="font-semibold">Linked Nearby / Duplicate Reports:</p>
                      {selectedReport.related_reports.map((rel) => (
                        <div key={rel.id} className="font-mono text-slate-500">
                          {rel.related_report_number} · {rel.distance_meters}m ·{' '}
                          {Math.round(rel.similarity_score * 100)}% similarity
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'users' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold">Role-Based Access Control Directory</h3>
              <p className="text-xs text-slate-500 mt-1">
                Promote verified personnel to Maintenance Staff or Administrator. Disabled inside Demo Sandbox mode.
              </p>
            </div>
            <div className="overflow-x-auto max-w-full">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 pr-4">Name</th>
                    <th className="py-2.5 pr-4">Email</th>
                    <th className="py-2.5 pr-4">Area</th>
                    <th className="py-2.5 pr-4">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4 font-semibold whitespace-nowrap">{u.full_name}</td>
                      <td className="py-3 pr-4 font-mono text-slate-500">{u.email}</td>
                      <td className="py-3 pr-4 text-slate-500">{u.area || '—'}</td>
                      <td className="py-3 pr-4">
                        <select
                          disabled={Boolean(user?.is_demo)}
                          value={u.role}
                          onChange={(e) => handleRoleUpdate(u.id, e.target.value as UserRole)}
                          className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-base sm:text-xs"
                        >
                          <option value="citizen">Citizen</option>
                          <option value="staff">Maintenance Staff</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Sliders className="h-5 w-5 text-cyan-500" />
              <h3 className="font-display text-base font-bold">Configurable Priority Scoring Weights</h3>
            </div>
            <p className="text-xs text-slate-500">
              Weights are normalized automatically to sum to 100% when calculating inspection priority scores (0–100).
            </p>

            {[
              { key: 'severity_weight', label: 'AI Visual Severity Weight' },
              { key: 'repeated_weight', label: 'Repeated / Nearby Report Weight' },
              { key: 'delay_weight', label: 'Unresolved Age Delay Weight' },
              { key: 'rainfall_weight', label: 'Open-Meteo Rainfall Context Weight' },
            ].map((item) => (
              <div key={item.key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">{item.label}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {Math.round((weights[item.key as keyof PriorityWeightsConfig] || 0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.75}
                  step={0.05}
                  value={weights[item.key as keyof PriorityWeightsConfig]}
                  onChange={(e) =>
                    setWeights((prev) => ({ ...prev, [item.key]: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-500"
                />
              </div>
            ))}

            <button
              type="button"
              disabled={Boolean(user?.is_demo)}
              onClick={saveWeights}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-cyan-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {user?.is_demo ? 'Disabled in Demo Sandbox' : 'Save Scoring Weights'}
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Drainage Report"
        description={`Permanently delete ${deleteTarget?.report_number}? This action is recorded in the security audit log.`}
        confirmLabel="Delete Report"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
      />
    </AppLayout>
  );
};
