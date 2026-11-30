import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CheckCircle2, Clock, FilePlus2, MapPin, ShieldAlert, Eye, EyeOff } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { DrainageReport } from '../types/drainwatch';
import { CATEGORY_LABELS, formatRelativeTime, getStatusStyle, STATUS_LABELS } from '../utils/formatters';

interface LeaderboardRow {
  id: string;
  display_name: string;
  area: string | null;
  points: number;
  reports_count: number;
}

export const CitizenDashboardPage: React.FC = () => {
  const { user, apiFetch, refreshProfile, lastRealtimeEvent } = useAuth();
  const { notify } = useToast();
  const [reports, setReports] = useState<DrainageReport[]>([]);
  const [nearby, setNearby] = useState<DrainageReport[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    try {
      const modeParam = user?.is_demo ? 'demo' : 'live';
      const [myData, mapData, lbData] = await Promise.all([
        user ? apiFetch<{ reports: DrainageReport[] }>('/api/reports?scope=mine&limit=20') : Promise.resolve({ reports: [] }),
        fetch(`/api/map/reports?mode=${modeParam}`).then((r) => r.json()),
        fetch(`/api/analytics/leaderboard?mode=${modeParam}`).then((r) => r.json()),
      ]);
      setReports(myData.reports || []);
      setNearby((mapData.reports || []).slice(0, 5));
      setLeaderboard(lbData.leaderboard || []);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, lastRealtimeEvent]);

  const toggleLeaderboardPrivacy = async () => {
    if (!user) return;
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ show_on_leaderboard: !user.show_on_leaderboard }),
      });
      await refreshProfile();
      await loadDashboard();
      notify(
        'Privacy Updated',
        user.show_on_leaderboard ? 'Your name is now masked on the leaderboard.' : 'Your name is visible on the leaderboard.',
        'success'
      );
    } catch (err) {
      notify('Update Failed', err instanceof Error ? err.message : 'Could not update setting.', 'error');
    }
  };

  const pendingCount = reports.filter((r) => r.status === 'submitted' || r.status === 'ai_analysis_pending').length;
  const inspectionCount = reports.filter((r) =>
    ['under_review', 'approved', 'assigned', 'in_progress'].includes(r.status)
  ).length;
  const resolvedCount = reports.filter((r) => r.status === 'resolved').length;

  return (
    <AppLayout title="Citizen Overview" breadcrumb="DrainWatch AI / Citizen Portal">
      <div className="space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {user ? `Welcome, ${user.full_name}` : 'Community Drainage Overview'}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {user
                ? 'Track your drainage complaints, AI triage assessments, and nearby neighborhood updates.'
                : 'Sign in or launch Demo Mode to submit reports and earn community verification points.'}
            </p>
          </div>
          <Link
            to="/report"
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="h-4 w-4" />
            Submit New Report
          </Link>
        </div>

        {/* KPI Cards loaded from real DB */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Submitted Reports</p>
            <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : reports.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pending Review</p>
            <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              {loading ? '—' : pendingCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Under Inspection</p>
            <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
              {loading ? '—' : inspectionCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Verified Resolved</p>
            <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {loading ? '—' : resolvedCount}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* My Recent Reports & Status Timeline */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Your Recent Reports
              </h3>
              <Link to="/tracking" className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline">
                View All Tracking
              </Link>
            </div>

            {loading ? (
              <div className="py-8 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
                ))}
              </div>
            ) : reports.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <Clock className="h-8 w-8 mx-auto text-slate-400" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {user
                    ? 'You have not submitted any drainage reports yet.'
                    : 'Sign in to view and track your submitted complaints.'}
                </p>
                <Link
                  to={user ? '/report' : '/auth'}
                  className="inline-flex items-center rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  {user ? 'Log First Report' : 'Sign In / Demo Mode'}
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {reports.slice(0, 5).map((r) => (
                  <div key={r.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {r.report_number}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{CATEGORY_LABELS[r.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(r.created_at)}</span>
                      </div>
                      <Link
                        to={`/analysis/${r.id}`}
                        className="mt-1 block text-sm font-semibold text-slate-900 dark:text-white hover:text-cyan-500 truncate"
                      >
                        {r.title}
                      </Link>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{r.address}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${getStatusStyle(r.status)}`}>
                        {STATUS_LABELS[r.status]}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        {r.priority_score}/100
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Community Participation & Nearby Issues */}
          <div className="lg:col-span-5 space-y-6">
            {/* Community Participation Score */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-cyan-500" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Community Participation
                  </h3>
                </div>
                {user && (
                  <button
                    type="button"
                    onClick={toggleLeaderboardPrivacy}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs text-slate-500 hover:text-cyan-500"
                  >
                    {user.show_on_leaderboard ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {user.show_on_leaderboard ? 'Public Name' : 'Private Mode'}
                  </button>
                )}
              </div>

              {user && (
                <div className="mt-4 flex items-baseline justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Your Verified Contribution Score</span>
                  <span className="font-mono text-2xl font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
                    {user.points} pts
                  </span>
                </div>
              )}

              <div className="mt-4 space-y-2.5">
                {leaderboard.length === 0 ? (
                  <p className="text-xs text-slate-500">No community contributors ranked in this mode yet.</p>
                ) : (
                  leaderboard.slice(0, 5).map((entry, idx) => (
                    <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-slate-400 w-5 tabular-nums">#{idx + 1}</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {entry.display_name}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                        {entry.points} pts · {entry.reports_count} reports
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Nearby Issues */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Nearby Drainage Alerts
                </h3>
                <Link to="/map" className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline">
                  Open Map
                </Link>
              </div>
              <div className="mt-3 space-y-3">
                {nearby.length === 0 ? (
                  <p className="text-xs text-slate-500">No active drainage reports in this mode.</p>
                ) : (
                  nearby.map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-3 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        {item.status === 'resolved' ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{item.title}</p>
                          <p className="text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {item.address}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-slate-500 shrink-0 tabular-nums">{item.priority_score}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};
