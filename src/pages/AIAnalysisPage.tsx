import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, Upload } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { DrainageReport } from '../types/drainwatch';
import { CATEGORY_LABELS, compressImageFile, formatDateTime } from '../utils/formatters';

interface StandaloneResult {
  is_relevant: boolean;
  detected_category: string;
  confidence_score: number;
  severity: string;
  visual_indicators: string[];
  explanation: string;
  recommended_action: string;
}

export const AIAnalysisPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { user, apiFetch } = useAuth();
  const { notify } = useToast();

  const [reports, setReports] = useState<DrainageReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<DrainageReport | null>(null);
  const [retrying, setRetrying] = useState(false);

  // Standalone ad-hoc image test bench
  const [adhocFile, setAdhocFile] = useState<File | null>(null);
  const [adhocPreview, setAdhocPreview] = useState<string | null>(null);
  const [adhocLoading, setAdhocLoading] = useState(false);
  const [adhocResult, setAdhocResult] = useState<{
    analysis: StandaloneResult;
    model_name: string;
    analyzed_at: string;
  } | null>(null);
  const [adhocError, setAdhocError] = useState<string | null>(null);

  const loadReports = async () => {
    try {
      if (id) {
        const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
        if (res.ok) {
          const data = (await res.json()) as { report: DrainageReport };
          setSelectedReport(data.report);
        }
      }
      if (user) {
        const list = await apiFetch<{ reports: DrainageReport[] }>('/api/reports?limit=25');
        setReports(list.reports || []);
        if (!id && list.reports?.[0]) setSelectedReport(list.reports[0]);
      } else {
        const demo = await fetch('/api/map/reports?mode=demo').then((r) => r.json());
        const firstId = demo.reports?.[0]?.id;
        if (!id && firstId) {
          const r = await fetch(`/api/reports/${firstId}`).then((x) => x.json());
          if (r.report) setSelectedReport(r.report);
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  const handleRetryAnalysis = async () => {
    if (!selectedReport || !user) return;
    setRetrying(true);
    try {
      const data = await apiFetch<{ report: DrainageReport }>('/api/ai/analyze-report', {
        method: 'POST',
        body: JSON.stringify({ report_id: selectedReport.id }),
      });
      setSelectedReport(data.report);
      notify('AI Analysis Completed', 'Structured vision assessment updated.', 'success');
    } catch (err) {
      notify('AI Analysis Unavailable', err instanceof Error ? err.message : 'Retry failed.', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const handleAdhocFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file);
    setAdhocFile(compressed);
    setAdhocPreview(URL.createObjectURL(compressed));
    setAdhocResult(null);
    setAdhocError(null);
  };

  const runAdhocAnalysis = async () => {
    if (!adhocFile) return;
    if (!user) {
      notify('Sign In Required', 'Sign in or use Demo Sandbox to run live Gemini image analysis.', 'warning');
      navigate('/auth');
      return;
    }
    setAdhocLoading(true);
    setAdhocError(null);
    try {
      const fd = new FormData();
      fd.append('file', adhocFile);
      const res = await apiFetch<{
        analysis: StandaloneResult;
        model_name: string;
        analyzed_at: string;
      }>('/api/ai/analyze-image', { method: 'POST', body: fd });
      setAdhocResult(res);
    } catch (err) {
      setAdhocError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setAdhocLoading(false);
    }
  };

  const ai = selectedReport?.ai_analysis;
  const breakdown = selectedReport?.priority_breakdown;

  return (
    <AppLayout title="AI Vision Assessment Lab" breadcrumb="DrainWatch AI / Computer Vision Triage">
      <div className="space-y-6">
        {/* Disclaimer Banner */}
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-4 py-3 flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300">
          <Info className="h-4 w-4 text-cyan-500 shrink-0 mt-0.5" />
          <span>
            <strong>Scientific Boundary:</strong> Computer vision scores reflect visible surface indicators only.
            DrainWatch AI never claims an underground pipe blockage is confirmed from a surface photograph alone; all
            high-priority findings are preliminary assessments requiring human field inspection.
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Stored Report AI Inspection */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Report Vision &amp; Priority Breakdown
              </h2>
              {reports.length > 0 && (
                <select
                  value={selectedReport?.id || ''}
                  onChange={(e) => navigate(`/analysis/${e.target.value}`)}
                  aria-label="Select report for AI inspection"
                  className="w-full sm:w-auto max-w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-base sm:text-xs"
                >
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.report_number} — {r.title.slice(0, 40)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {!selectedReport ? (
              <p className="text-sm text-slate-500 py-8 text-center">Select or submit a drainage report to inspect.</p>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950">
                    {selectedReport.image_url ? (
                      <img
                        src={selectedReport.image_url}
                        alt={selectedReport.title}
                        referrerPolicy="no-referrer"
                        className="w-full aspect-[4/3] object-cover"
                      />
                    ) : (
                      <div className="aspect-[4/3] flex items-center justify-center text-xs text-slate-500">
                        No photograph attached
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                        {selectedReport.report_number}
                      </span>
                      {user && selectedReport.image_url && (
                        <button
                          type="button"
                          disabled={retrying}
                          onClick={handleRetryAnalysis}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {retrying ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                          Re-run AI
                        </button>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{selectedReport.title}</h3>

                    {ai ? (
                      <div className="space-y-2.5 text-xs">
                        {!ai.is_relevant && (
                          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200 flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            Uncertain / Irrelevant image detected. Request clearer drainage photo.
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-500">Detected Category</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {CATEGORY_LABELS[ai.detected_category as keyof typeof CATEGORY_LABELS] || ai.detected_category}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Preliminary Severity</span>
                          <span className="font-semibold uppercase text-amber-600 dark:text-amber-400">
                            {ai.severity}
                          </span>
                        </div>
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-500">AI Confidence</span>
                            <span className="font-mono font-semibold tabular-nums">
                              {Math.round(ai.confidence_score * 100)}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-cyan-500"
                              style={{ width: `${Math.round(ai.confidence_score * 100)}%` }}
                            />
                          </div>
                        </div>
                        <p className="text-[11px] font-mono text-slate-400">
                          Model: {ai.model_name} · {formatDateTime(ai.created_at)}
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        AI analysis is currently {selectedReport.ai_analysis_status}.
                      </p>
                    )}
                  </div>
                </div>

                {ai && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-3 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">Observation: </span>
                      <span className="text-slate-600 dark:text-slate-300">{ai.explanation}</span>
                    </div>
                    {ai.visual_indicators.length > 0 && (
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">Visible Indicators: </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {ai.visual_indicators.join(' · ')}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">Recommended Action: </span>
                      <span className="text-cyan-700 dark:text-cyan-300">{ai.recommended_action}</span>
                    </div>
                  </div>
                )}

                {breakdown && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                        Transparent Priority Scoring Breakdown
                      </h4>
                      <span className="font-mono text-sm font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
                        {breakdown.final_score} / 100
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2.5">
                        <p className="text-slate-500">Severity ({Math.round(breakdown.severity_weight * 100)}%)</p>
                        <p className="mt-1 font-mono font-semibold tabular-nums">{breakdown.severity_score}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2.5">
                        <p className="text-slate-500">Duplicates ({Math.round(breakdown.repeated_weight * 100)}%)</p>
                        <p className="mt-1 font-mono font-semibold tabular-nums">{breakdown.repeated_score}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2.5">
                        <p className="text-slate-500">Delay Age ({Math.round(breakdown.delay_weight * 100)}%)</p>
                        <p className="mt-1 font-mono font-semibold tabular-nums">{breakdown.delay_score}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2.5">
                        <p className="text-slate-500">Rainfall ({Math.round(breakdown.rainfall_weight * 100)}%)</p>
                        <p className="mt-1 font-mono font-semibold tabular-nums">{breakdown.rainfall_score}</p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{breakdown.explanation}</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Live Instant Image Inspector */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-cyan-500" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Instant Image Triage Sandbox
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Test a drainage photograph directly against the server-side Gemini Vision pipeline before submitting a full
              complaint.
            </p>

            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-6 cursor-pointer hover:border-cyan-500 transition-colors">
              <Upload className="h-7 w-7 text-cyan-500" />
              <span className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                Choose JPEG / PNG / WebP photo
              </span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAdhocFile} className="hidden" />
            </label>

            {adhocPreview && (
              <div className="space-y-3">
                <img src={adhocPreview} alt="Test upload" className="w-full max-h-56 object-contain rounded-xl bg-slate-950" />
                <button
                  type="button"
                  disabled={adhocLoading}
                  onClick={runAdhocAnalysis}
                  className="w-full min-h-[44px] rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {adhocLoading ? 'Analyzing with Gemini Vision...' : 'Run Structured AI Analysis'}
                </button>
              </div>
            )}

            {adhocError && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300">
                {adhocError}
              </div>
            )}

            {adhocResult && (
              <div className="rounded-xl border border-emerald-500/30 bg-slate-50 dark:bg-slate-900 p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    {adhocResult.analysis.is_relevant ? 'Drainage Issue Assessed' : 'Uncertain / Irrelevant Image'}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    {Math.round(adhocResult.analysis.confidence_score * 100)}%
                  </span>
                </div>
                <p>
                  <strong>Category:</strong> {adhocResult.analysis.detected_category} · <strong>Severity:</strong>{' '}
                  {adhocResult.analysis.severity}
                </p>
                <p className="text-slate-600 dark:text-slate-300">{adhocResult.analysis.explanation}</p>
                <p className="text-cyan-700 dark:text-cyan-300">
                  <strong>Action:</strong> {adhocResult.analysis.recommended_action}
                </p>
                <p className="font-mono text-[11px] text-slate-400">Model: {adhocResult.model_name}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
};
