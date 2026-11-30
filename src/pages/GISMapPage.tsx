import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  CloudRain,
  Crosshair,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ThumbsUp,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import type { DrainageReport, HotspotCluster, WeatherRiskContext } from '../types/drainwatch';
import {
  CATEGORY_LABELS,
  formatDateTime,
  getPriorityColor,
  getStatusStyle,
  STATUS_LABELS,
} from '../utils/formatters';
import { attachMapResizeObserver, useMapTileLayer } from '../utils/mapTiles';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const GISMapPage: React.FC = () => {
  const { user, apiFetch, lastRealtimeEvent } = useAuth();
  const { theme } = useTheme();
  const { notify } = useToast();

  const [mode, setMode] = useState<'demo' | 'live'>(() => (user?.is_demo || !user ? 'demo' : 'live'));
  const [reports, setReports] = useState<DrainageReport[]>([]);
  const [hotspots, setHotspots] = useState<HotspotCluster[]>([]);
  const [weather, setWeather] = useState<WeatherRiskContext | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [showHotspots, setShowHotspots] = useState(true);
  const [selectedReport, setSelectedReport] = useState<DrainageReport | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapReady, setMapReady] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const detailPanelRef = useRef<HTMLDivElement | null>(null);

  const { configLoaded, tileStatus, tileErrorMessage, retryTiles } = useMapTileLayer(
    mapRef,
    theme,
    mapReady
  );

  useEffect(() => {
    if (user) {
      setMode(user.is_demo ? 'demo' : 'live');
    }
  }, [user]);

  const loadMapData = async () => {
    try {
      const [repRes, hsRes] = await Promise.all([
        fetch(`/api/map/reports?mode=${mode}`).then((r) => r.json()),
        fetch(`/api/map/hotspots?mode=${mode}`).then((r) => r.json()),
      ]);
      const list = (repRes.reports || []) as DrainageReport[];
      setReports(list);
      setHotspots((hsRes.hotspots || []) as HotspotCluster[]);

      const refLat = list[0]?.latitude ?? 12.9716;
      const refLng = list[0]?.longitude ?? 77.6412;
      const wRes = await fetch(`/api/weather/risk-context?lat=${refLat}&lng=${refLng}&mode=${mode}`).then((r) => r.json());
      if (wRes.weather) setWeather(wRes.weather);
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    loadMapData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, lastRealtimeEvent]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (categoryFilter && r.category !== categoryFilter) return false;
      if (priorityFilter && r.priority_level !== priorityFilter) return false;
      if (dateFrom && r.created_at.slice(0, 10) < dateFrom) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !r.title.toLowerCase().includes(q) &&
          !r.address.toLowerCase().includes(q) &&
          !r.report_number.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [reports, categoryFilter, priorityFilter, dateFrom, searchQuery]);

  // Initialize Leaflet Map only after tile configuration check completes
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!configLoaded || !container || mapRef.current) return;
    const map = L.map(container, {
      zoomControl: true,
      minZoom: 1,
      maxZoom: 20,
    }).setView([12.965, 77.635], 13);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;
    setMapReady(true);

    const detachResize = attachMapResizeObserver(container, map);

    return () => {
      detachResize();
      setMapReady(false);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [configLoaded]);

  // Re-measure map container when side detail panel opens or closes, and bring detail card into view on mobile
  useEffect(() => {
    const map = mapRef.current;
    if (map) {
      const timer = window.setTimeout(() => {
        map.invalidateSize({ pan: false });
      }, 120);
      if (selectedReport && window.innerWidth < 1024 && detailPanelRef.current) {
        window.setTimeout(() => {
          detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 160);
      }
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [selectedReport]);

  // Render markers, lightweight grid clusters on low zoom, and DBSCAN hotspots
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    if (showHotspots) {
      for (const hs of hotspots) {
        const color = getPriorityColor(hs.risk_level);
        const circle = L.circle([hs.centroid_lat, hs.centroid_lng], {
          radius: hs.radius_meters,
          color,
          fillColor: color,
          fillOpacity: 0.14,
          weight: 2,
          dashArray: '6 4',
        });
        circle.bindTooltip(
          `Hotspot: ${hs.area_label} (${hs.report_count} reports, ${hs.unresolved_count} open)`,
          { sticky: true }
        );
        circle.addTo(group);
      }
    }

    const renderMarkers = () => {
      const zoom = map.getZoom();
      // Remove non-circle markers when re-rendering clusters
      group.eachLayer((layer) => {
        if ((layer as L.CircleMarker & { _dwType?: string })._dwType === 'report') {
          group.removeLayer(layer);
        }
      });

      if (zoom <= 11 && filteredReports.length > 6) {
        const buckets = new Map<string, DrainageReport[]>();
        for (const r of filteredReports) {
          const key = `${r.latitude.toFixed(2)},${r.longitude.toFixed(2)}`;
          const arr = buckets.get(key) ?? [];
          arr.push(r);
          buckets.set(key, arr);
        }
        for (const members of buckets.values()) {
          const lat = members.reduce((s, m) => s + m.latitude, 0) / members.length;
          const lng = members.reduce((s, m) => s + m.longitude, 0) / members.length;
          const icon = L.divIcon({
            className: 'dw-cluster-icon',
            html: `<div style="background:#0891B2;color:#fff;border:2px solid #fff;border-radius:9999px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,0.35)">${members.length}</div>`,
            iconSize: [32, 32],
          });
          const m = L.marker([lat, lng], { icon }) as L.Marker & { _dwType?: string };
          m._dwType = 'report';
          m.on('click', () => map.setView([lat, lng], 14));
          m.addTo(group);
        }
        return;
      }

      for (const r of filteredReports) {
        const color = r.status === 'resolved' ? '#16A34A' : getPriorityColor(r.priority_level);
        const marker = L.circleMarker([r.latitude, r.longitude], {
          radius: r.priority_level === 'critical' ? 10 : 8,
          color: '#FFFFFF',
          fillColor: color,
          fillOpacity: 0.92,
          weight: 2,
        }) as L.CircleMarker & { _dwType?: string };
        marker._dwType = 'report';
        marker.bindTooltip(`${r.report_number} · ${r.title}`, { direction: 'top' });
        marker.bindPopup(
          `<div style="min-width:190px;font-size:12px;line-height:1.45">
            <div style="font-weight:700;color:#0891B2">${escapeHtml(r.report_number)}</div>
            <div style="font-weight:600;margin-top:2px">${escapeHtml(r.title)}</div>
            <div style="opacity:0.8;margin-top:3px">${escapeHtml(CATEGORY_LABELS[r.category])} · ${escapeHtml(
              STATUS_LABELS[r.status]
            )}</div>
            <div style="opacity:0.75;margin-top:2px">Priority: ${escapeHtml(
              r.priority_level.toUpperCase()
            )} (${r.priority_score}/100)</div>
            <div style="opacity:0.75;margin-top:2px">${escapeHtml(r.address)}</div>
          </div>`,
          { maxWidth: 260 }
        );
        marker.on('click', () => setSelectedReport(r));
        marker.addTo(group);
      }
    };

    renderMarkers();
    map.on('zoomend', renderMarkers);

    if (filteredReports.length > 0) {
      const bounds = L.latLngBounds(filteredReports.map((r) => [r.latitude, r.longitude] as [number, number]));
      if (bounds.isValid()) {
        map.fitBounds(bounds.pad(0.2), { maxZoom: 14 });
      }
    }

    return () => {
      map.off('zoomend', renderMarkers);
    };
  }, [filteredReports, hotspots, showHotspots, mapReady]);

  const locateUser = () => {
    if (!navigator.geolocation || !mapRef.current) {
      notify('Geolocation Unavailable', 'Enter an area in the search box to filter reports.', 'warning');
      return;
    }
    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      notify('HTTPS Required for GPS', 'Mobile browsers require a secure HTTPS connection for GPS location.', 'warning');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        mapRef.current?.setView([lat, lng], 15);
        try {
          const wRes = await fetch(`/api/weather/risk-context?lat=${lat}&lng=${lng}&mode=${mode}`).then((r) => r.json());
          if (wRes.weather) setWeather(wRes.weather);
        } catch {
          // weather update optional
        }
        setLocating(false);
        notify('Centered on GPS', `${lat.toFixed(4)}, ${lng.toFixed(4)}`, 'success');
      },
      (err) => {
        setLocating(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Enable location access in browser settings or use search filters.'
            : err.code === err.TIMEOUT
            ? 'GPS request timed out. Try again outdoors or use search filters.'
            : 'Unable to determine GPS coordinates. Pan the map or search manually.';
        notify('Location Notice', msg, 'warning');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const confirmExistingIssue = async () => {
    if (!selectedReport || !user) {
      notify('Sign In Required', 'Sign in to confirm an existing drainage issue.', 'warning');
      return;
    }
    setConfirming(true);
    try {
      const res = await apiFetch<{ confirmations_count: number; points_awarded: number }>(
        `/api/reports/${selectedReport.id}/confirm`,
        { method: 'POST' }
      );
      notify('Issue Confirmed', `+${res.points_awarded} community points awarded.`, 'success');
    } catch (err) {
      notify('Confirmation Notice', err instanceof Error ? err.message : 'Unable to confirm.', 'warning');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <AppLayout title="Interactive GIS Monitoring Map" breadcrumb="DrainWatch AI / Spatial Intelligence">
      <div className="space-y-4">
        {/* Filter & Weather Context Bar */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-3.5 sm:p-4 space-y-3.5 sm:space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2 flex-1 min-w-0">
              <div className="relative sm:col-span-2 lg:flex-1 lg:min-w-[200px]">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search area, street, or ID..."
                  className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-base sm:text-xs focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="w-full lg:w-auto min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
              >
                <option value="">All Categories</option>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                aria-label="Filter by priority"
                className="w-full lg:w-auto min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
              >
                <option value="">All Priorities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Filter from date"
                className="w-full lg:w-auto min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!user && (
                <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs">
                  <button
                    type="button"
                    onClick={() => setMode('demo')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md font-medium ${
                      mode === 'demo' ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400' : 'text-slate-500'
                    }`}
                  >
                    Demo Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('live')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md font-medium ${
                      mode === 'live' ? 'bg-white dark:bg-slate-800 text-cyan-600 dark:text-cyan-400' : 'text-slate-500'
                    }`}
                  >
                    Live Reports
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowHotspots((v) => !v)}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  showHotspots
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Hotspots ({hotspots.length})
              </button>

              <button
                type="button"
                disabled={locating}
                onClick={locateUser}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
              >
                {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
                {locating ? 'Locating...' : 'Locate Me'}
              </button>
            </div>
          </div>

          {/* Open-Meteo Rainfall Context Banner */}
          {weather && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-3.5 sm:px-4 py-2.5 text-xs">
              <div className="flex items-start sm:items-center gap-2.5">
                <CloudRain className="h-4 w-4 text-cyan-500 shrink-0 mt-0.5 sm:mt-0" />
                <span className="text-slate-700 dark:text-slate-200">{weather.advisory_message}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                <span>Now: {weather.current_rainfall_mm}mm</span>
                <span>24h: {weather.forecast_24h_rain_mm}mm</span>
                {weather.temperature_c !== null && <span>{weather.temperature_c}°C</span>}
              </div>
            </div>
          )}
        </div>

        {/* Map Canvas + Side Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`${selectedReport ? 'lg:col-span-8' : 'lg:col-span-12'} relative min-w-0`}>
            <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div
                ref={mapContainerRef}
                className="h-[56dvh] min-h-[320px] max-h-[460px] sm:h-[480px] sm:max-h-none lg:h-[560px] w-full"
              />

              {(tileStatus === 'checking' || tileStatus === 'loading') && (
                <div className="pointer-events-none absolute top-3 right-3 z-[400] inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 shadow-sm backdrop-blur-sm">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-500" />
                  Loading map tiles...
                </div>
              )}

              {(tileStatus === 'unconfigured' || tileStatus === 'error') && tileErrorMessage && (
                <div className="absolute bottom-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-50/95 dark:bg-slate-900/95 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 shadow-md backdrop-blur-sm">
                  <div className="flex items-start gap-2 max-w-2xl">
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>{tileErrorMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={retryTiles}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-500/25 shrink-0"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry Tiles
                  </button>
                </div>
              )}
            </div>
            {/* Map Legend */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] px-3.5 sm:px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Map Legend:</span>
                {[
                  { label: 'Critical', color: '#DC2626' },
                  { label: 'High', color: '#EA580C' },
                  { label: 'Medium', color: '#D97706' },
                  { label: 'Low', color: '#0891B2' },
                  { label: 'Resolved', color: '#16A34A' },
                ].map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span className="h-3 w-3 rounded-full border border-white" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                ))}
              </div>
              <span className="font-mono text-slate-500 tabular-nums">
                Showing {filteredReports.length} markers · {mode === 'demo' ? 'DEMO DATA' : 'LIVE RECORDS'}
              </span>
            </div>
          </div>

          {selectedReport && (
            <div
              ref={detailPanelRef}
              className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                      {selectedReport.report_number}
                    </p>
                    <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                      {selectedReport.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReport(null)}
                    aria-label="Close details panel"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {selectedReport.image_url && (
                  <img
                    src={selectedReport.image_url}
                    alt={selectedReport.title}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                  />
                )}

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Status</span>
                    <span className={`rounded-md border px-2 py-0.5 font-medium ${getStatusStyle(selectedReport.status)}`}>
                      {STATUS_LABELS[selectedReport.status]}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Category</span>
                    <span className="font-medium">{CATEGORY_LABELS[selectedReport.category]}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Priority Score</span>
                    <span className="font-mono font-bold tabular-nums uppercase">
                      {selectedReport.priority_level} ({selectedReport.priority_score}/100)
                    </span>
                  </div>
                  <p className="pt-1 text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-cyan-500 shrink-0 mt-0.5" />
                    {selectedReport.address}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400">
                    Reported: {formatDateTime(selectedReport.created_at)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Link
                  to={`/analysis/${selectedReport.id}`}
                  className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-cyan-600 px-4 py-2 text-center text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  Inspect Full AI Assessment
                </Link>
                <button
                  type="button"
                  disabled={confirming}
                  onClick={confirmExistingIssue}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                  Confirm Existing Issue (+5 pts)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
};
