import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudOff,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { DrainageReport, ReportCategory } from '../types/drainwatch';
import { CATEGORY_LABELS, compressImageFile } from '../utils/formatters';
import { attachMapResizeObserver, useMapTileLayer } from '../utils/mapTiles';
import {
  dataUrlToFile,
  deleteOfflineDraft,
  fileToDataUrl,
  listOfflineDrafts,
  saveOfflineDraft,
  type OfflineDraftReport,
} from '../utils/offlineDrafts';

interface DuplicateWarning {
  related_report_id: string;
  report_number: string;
  title: string;
  status: string;
  distance_meters: number;
  similarity_score: number;
}

export const ReportIssuePage: React.FC = () => {
  const { user, apiFetch } = useAuth();
  const { theme } = useTheme();
  const { notify } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ReportCategory>('surface_blockage');
  const [latitude, setLatitude] = useState(12.9716);
  const [longitude, setLongitude] = useState(77.6412);
  const [address, setAddress] = useState('');
  const [locating, setLocating] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [duplicates, setDuplicates] = useState<DuplicateWarning[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [createdReport, setCreatedReport] = useState<DrainageReport | null>(null);
  const [aiWarning, setAiWarning] = useState<string | null>(null);

  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraftReport[]>([]);
  const [stepMapReady, setStepMapReady] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);

  const { configLoaded, tileStatus, tileErrorMessage, retryTiles } = useMapTileLayer(
    mapRef,
    theme,
    stepMapReady
  );

  const loadDrafts = async () => {
    const list = await listOfflineDrafts();
    setOfflineDrafts(list);
  };

  useEffect(() => {
    loadDrafts();
  }, []);

  // Initialize interactive Leaflet picker on Step 3 only after tile configuration check completes
  useEffect(() => {
    const container = mapContainerRef.current;
    if (step !== 3 || !configLoaded || !container) return;
    if (mapRef.current) {
      mapRef.current.setView([latitude, longitude], 15);
      mapRef.current.invalidateSize({ pan: false });
      return;
    }

    const map = L.map(container, {
      zoomControl: true,
      minZoom: 1,
      maxZoom: 20,
    }).setView([latitude, longitude], 15);

    const marker = L.circleMarker([latitude, longitude], {
      radius: 9,
      color: '#0891B2',
      fillColor: '#06B6D4',
      fillOpacity: 0.85,
      weight: 3,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      setLatitude(lat);
      setLongitude(lng);
      marker.setLatLng([lat, lng]);
      reverseGeocode(lat, lng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    setStepMapReady(true);

    const detachResize = attachMapResizeObserver(container, map);

    return () => {
      detachResize();
      setStepMapReady(false);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, configLoaded]);

  useEffect(() => {
    if (markerRef.current) {
      markerRef.current.setLatLng([latitude, longitude]);
    }
    if (mapRef.current) {
      mapRef.current.panTo([latitude, longitude]);
    }
  }, [latitude, longitude]);

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const res = await fetch(`/api/map/reverse-geocode?lat=${lat}&lng=${lng}`);
      if (!res.ok) return;
      const data = (await res.json()) as { address?: string | null };
      if (data.address) {
        setAddress(data.address);
      }
    } catch {
      // Allow manual address entry if reverse geocoding unavailable
    }
  };

  const detectGps = () => {
    if (!navigator.geolocation) {
      notify('Geolocation Unavailable', 'Please click the map or enter your address manually.', 'warning');
      return;
    }
    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      notify('HTTPS Required for GPS', 'Mobile browsers require HTTPS for GPS access. Tap the map to pin manually.', 'warning');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatitude(lat);
        setLongitude(lng);
        reverseGeocode(lat, lng);
        setLocating(false);
        notify('Location Captured', `${lat}, ${lng}`, 'success');
      },
      (err) => {
        setLocating(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'GPS access blocked. Enable location permission or tap the map manually.'
            : err.code === err.TIMEOUT
            ? 'GPS signal timed out. Try again or tap the map to place the marker.'
            : 'Unable to determine location. Tap the map to pin manually.';
        notify('Location Notice', msg, 'warning');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify('Unsupported Format', 'Please upload a JPEG, PNG, or WebP photograph.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('File Too Large', 'Maximum image size is 5 MB.', 'error');
      return;
    }
    const compressed = await compressImageFile(file);
    setSelectedFile(compressed);
    setPreviewUrl(URL.createObjectURL(compressed));
  };

  const removeSelectedFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadProgress(0);
  };

  const checkDuplicatesBeforeReview = async () => {
    setStep(4);
    if (!isOnline || !user) return;
    try {
      const res = await apiFetch<{ candidates: DuplicateWarning[] }>('/api/reports/check-duplicates', {
        method: 'POST',
        body: JSON.stringify({ latitude, longitude, category, title, description }),
      });
      setDuplicates(res.candidates || []);
    } catch {
      // ignore non-blocking check failure
    }
  };

  const saveDraftLocally = async (syncStatus: OfflineDraftReport['syncStatus'], errMsg?: string) => {
    const imageDataUrl = selectedFile ? await fileToDataUrl(selectedFile) : null;
    const draft: OfflineDraftReport = {
      id: `draft-${Date.now()}`,
      title: title.trim() || 'Untitled Drainage Draft',
      description: description.trim(),
      category,
      latitude,
      longitude,
      address: address.trim() || `${latitude}, ${longitude}`,
      imageDataUrl,
      imageName: selectedFile?.name || null,
      imageType: selectedFile?.type || null,
      savedAt: new Date().toISOString(),
      syncStatus,
      lastError: errMsg,
    };
    await saveOfflineDraft(draft);
    await loadDrafts();
    notify(
      'Saved Locally',
      'Draft saved in browser storage. It has NOT reached the cloud yet and can be synced once online.',
      'warning'
    );
  };

  const uploadAndSubmit = async (payload: {
    title: string;
    description: string;
    category: ReportCategory;
    latitude: number;
    longitude: number;
    address: string;
    file: File | null;
  }) => {
    let uploadedUrl: string | null = null;
    if (payload.file) {
      setUploadProgress(35);
      const fd = new FormData();
      fd.append('bucket', 'drainage-reports');
      fd.append('file', payload.file);
      const uploadRes = await apiFetch<{ url: string }>('/api/storage/upload', {
        method: 'POST',
        body: fd,
      });
      uploadedUrl = uploadRes.url;
      setUploadProgress(75);
    }

    const res = await apiFetch<{
      report: DrainageReport;
      duplicate_warnings: DuplicateWarning[];
      ai_warning: string | null;
    }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        title: payload.title,
        description: payload.description,
        category: payload.category,
        latitude: payload.latitude,
        longitude: payload.longitude,
        address: payload.address,
        image_url: uploadedUrl,
      }),
    });
    setUploadProgress(100);
    return res;
  };

  const handleSubmit = async () => {
    if (!user) {
      notify('Sign In Required', 'Please sign in or launch Demo Mode before submitting to the cloud.', 'warning');
      navigate('/auth');
      return;
    }

    if (!isOnline) {
      await saveDraftLocally('pending_sync', 'Submitted while offline');
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await uploadAndSubmit({
        title: title.trim(),
        description: description.trim(),
        category,
        latitude,
        longitude,
        address: address.trim() || `${latitude}, ${longitude}`,
        file: selectedFile,
      });
      setCreatedReport(outcome.report);
      setAiWarning(outcome.ai_warning);
      notify(
        'Report Submitted',
        `Saved as ${outcome.report.report_number} (Priority ${outcome.report.priority_score}/100).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Submission failed';
      await saveDraftLocally('sync_failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const retryDraft = async (draft: OfflineDraftReport) => {
    if (!user) {
      navigate('/auth');
      return;
    }
    if (!isOnline) {
      notify('Still Offline', 'Reconnect to sync this draft to the cloud.', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const file =
        draft.imageDataUrl && draft.imageName && draft.imageType
          ? dataUrlToFile(draft.imageDataUrl, draft.imageName, draft.imageType)
          : null;
      const outcome = await uploadAndSubmit({
        title: draft.title,
        description: draft.description,
        category: draft.category,
        latitude: draft.latitude,
        longitude: draft.longitude,
        address: draft.address,
        file,
      });
      await deleteOfflineDraft(draft.id);
      await loadDrafts();
      setCreatedReport(outcome.report);
      notify('Draft Synchronized', `Uploaded as ${outcome.report.report_number}.`, 'success');
    } catch (err) {
      notify('Sync Failed', err instanceof Error ? err.message : 'Retry failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (createdReport) {
    return (
      <AppLayout title="Submission Confirmed" breadcrumb="DrainWatch AI / Report Issue">
        <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-5 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
            <div>
              <p className="text-xs font-mono text-slate-500">{createdReport.report_number}</p>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Drainage Report Recorded in Cloud
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-xs">
            <div>
              <span className="text-slate-500">Initial Priority</span>
              <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white uppercase tabular-nums">
                {createdReport.priority_level} ({createdReport.priority_score})
              </p>
            </div>
            <div>
              <span className="text-slate-500">AI Triage Status</span>
              <p className="mt-1 font-mono text-base font-semibold text-cyan-600 dark:text-cyan-400 capitalize">
                {createdReport.ai_analysis_status}
              </p>
            </div>
            <div>
              <span className="text-slate-500">Workflow Status</span>
              <p className="mt-1 font-semibold text-slate-900 dark:text-white capitalize">
                {createdReport.status.replace('_', ' ')}
              </p>
            </div>
          </div>

          {aiWarning && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
              AI Analysis Notice: {aiWarning} Your report is safely stored and can be re-analyzed anytime.
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Link
              to={`/analysis/${createdReport.id}`}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500"
            >
              Inspect AI Assessment
            </Link>
            <Link
              to="/tracking"
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200"
            >
              Track Complaint
            </Link>
            <button
              type="button"
              onClick={() => {
                setCreatedReport(null);
                setStep(1);
                setTitle('');
                setDescription('');
                setAddress('');
                removeSelectedFile();
              }}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300"
            >
              Submit Another
            </button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Report Drainage Issue" breadcrumb="DrainWatch AI / Citizen Submission">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Offline Draft Queue */}
        {offlineDrafts.length > 0 && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CloudOff className="h-4 w-4 text-amber-500" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Local Offline Drafts ({offlineDrafts.length})
                </h3>
              </div>
              <span className="text-xs text-amber-700 dark:text-amber-300">Not yet synced to cloud</span>
            </div>
            <div className="space-y-2">
              {offlineDrafts.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{d.title}</p>
                    <p className="text-slate-500">{d.address} · Saved locally</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={submitting || !isOnline}
                      onClick={() => retryDraft(d)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 font-medium text-white disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry Sync
                    </button>
                    <button
                      type="button"
                      aria-label="Delete draft"
                      onClick={async () => {
                        await deleteOfflineDraft(d.id);
                        await loadDrafts();
                      }}
                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Step Indicator */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {['1. Issue Details', '2. Field Photo', '3. GPS & Pin', '4. Review & Submit'].map((label, idx) => {
            const num = idx + 1;
            const active = step === num;
            const done = step > num;
            return (
              <button
                key={label}
                type="button"
                onClick={() => num < step && setStep(num)}
                className={`min-h-[44px] rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                  active
                    ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                    : done
                    ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] text-slate-500'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Multi-step Form Card */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-8 space-y-6">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Issue Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ReportCategory)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                >
                  {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Report Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Plastic bottles blocking curb grate near 5th Cross"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Detailed Observation
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe visible standing water, debris accumulation, or damaged infrastructure..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (title.trim().length < 4 || description.trim().length < 8) {
                      notify('Missing Details', 'Enter a descriptive title and at least 8 characters of detail.', 'warning');
                      return;
                    }
                    setStep(2);
                  }}
                  className="min-h-[44px] w-full sm:w-auto rounded-xl bg-cyan-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500"
                >
                  Continue to Photo Upload
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Upload Drainage Field Photograph
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  JPEG, PNG, or WebP up to 5 MB. Images are compressed automatically before upload and scanned by AI for
                  preliminary surface triage.
                </p>
              </div>

              {!previewUrl ? (
                <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-10 cursor-pointer hover:border-cyan-500 transition-colors">
                  <Camera className="h-10 w-10 text-cyan-500" />
                  <span className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Click to select or capture street drain photo
                  </span>
                  <span className="mt-1 text-xs text-slate-500">JPEG · PNG · WebP (max 5 MB)</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              ) : (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950">
                    <img src={previewUrl} alt="Drainage preview" className="max-h-80 w-full object-contain mx-auto" />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {selectedFile?.name} ({Math.round((selectedFile?.size || 0) / 1024)} KB compressed)
                    </span>
                    <button
                      type="button"
                      onClick={removeSelectedFile}
                      className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove Photo
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="min-h-[44px] flex-1 sm:flex-none rounded-xl bg-cyan-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500"
                >
                  Continue to Location
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">Pin Geographical Location</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Use GPS or tap anywhere on the interactive map to place the report marker.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={locating}
                  onClick={detectGps}
                  className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20"
                >
                  {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
                  Use Current GPS
                </button>
              </div>

              <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div
                  ref={mapContainerRef}
                  className="h-64 sm:h-72 w-full"
                />

                {(tileStatus === 'checking' || tileStatus === 'loading') && (
                  <div className="pointer-events-none absolute top-2.5 right-2.5 z-[400] inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 shadow-sm backdrop-blur-sm">
                    <Loader2 className="h-3 w-3 animate-spin text-cyan-500" />
                    Loading map tiles...
                  </div>
                )}

                {(tileStatus === 'unconfigured' || tileStatus === 'error') && tileErrorMessage && (
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 z-[400] flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-50/95 dark:bg-slate-900/95 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 shadow-md backdrop-blur-sm">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      {tileErrorMessage}
                    </span>
                    <button
                      type="button"
                      onClick={retryTiles}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold hover:bg-amber-500/25 shrink-0"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Latitude</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={latitude}
                    onChange={(e) => setLatitude(Number(e.target.value))}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Longitude</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={longitude}
                    onChange={(e) => setLongitude(Number(e.target.value))}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Street / Area Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, intersection, landmark"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!address.trim()) {
                      notify('Address Needed', 'Please enter or reverse-geocode an area address.', 'warning');
                      return;
                    }
                    checkDuplicatesBeforeReview();
                  }}
                  className="min-h-[44px] flex-1 sm:flex-none rounded-xl bg-cyan-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500"
                >
                  Review &amp; Check Nearby
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Review Report &amp; Duplicate Check
              </h3>

              {duplicates.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4" />
                    Possible Nearby / Similar Reports Detected ({duplicates.length})
                  </div>
                  <p className="text-xs text-amber-700 dark:text-amber-200">
                    Your report will still be preserved and linked for administrator review. Unnecessary duplicates do
                    not earn extra contribution points.
                  </p>
                  <ul className="space-y-1 text-xs text-slate-800 dark:text-slate-200">
                    {duplicates.map((d) => (
                      <li key={d.related_report_id} className="font-mono">
                        {d.report_number} · {d.distance_meters}m away · {Math.round(d.similarity_score * 100)}% match —{' '}
                        {d.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-sm">
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Title &amp; Category</p>
                  <p className="font-semibold text-slate-900 dark:text-white">{title}</p>
                  <p className="text-xs text-cyan-600 dark:text-cyan-400">{CATEGORY_LABELS[category]}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{description}</p>
                </div>
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Coordinates &amp; Address</p>
                  <p className="text-xs font-medium text-slate-900 dark:text-white flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
                    {address}
                  </p>
                  <p className="font-mono text-xs text-slate-500 tabular-nums">
                    {latitude}, {longitude}
                  </p>
                  {previewUrl && (
                    <img src={previewUrl} alt="Selected drain" className="h-24 w-36 rounded-lg object-cover border border-slate-700" />
                  )}
                </div>
              </div>

              {uploadProgress > 0 && submitting && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Uploading image &amp; running preliminary Gemini AI analysis...</span>
                    <span className="font-mono">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-500 transition-all duration-300"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStep(3)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium"
                >
                  Back
                </button>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => saveDraftLocally('draft')}
                    className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Save Offline Draft
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmit}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-cyan-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                    {submitting ? 'Analyzing & Saving...' : 'Submit Report to Cloud'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
};
