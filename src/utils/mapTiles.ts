import { useCallback, useEffect, useState } from 'react';
import L from 'leaflet';

export interface ServerTileConfig {
  provider: string;
  configured: boolean;
  mode: 'proxy' | 'unconfigured';
  tileUrlTemplate: string;
  styles: {
    light: string;
    dark: string;
  };
  attribution: string;
  tileSize: number;
  zoomOffset: number;
  minZoom: number;
  maxZoom: number;
}

export type MapTileStatus = 'checking' | 'loading' | 'ready' | 'unconfigured' | 'error';

export interface ResolvedTileSource {
  configured: boolean;
  urlTemplate: string | null;
  attribution: string;
  tileSize: number;
  zoomOffset: number;
  minZoom: number;
  maxZoom: number;
}

const DEFAULT_ATTRIBUTION =
  '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>';

const PLACEHOLDER_KEYS = new Set(['', 'MY_MAPTILER_API_KEY', 'YOUR_API_KEY', 'YOUR_MAPTILER_API_KEY']);

export function getClientMaptilerKey(): string {
  const raw = (import.meta.env.VITE_MAPTILER_API_KEY as string | undefined)?.trim() || '';
  return PLACEHOLDER_KEYS.has(raw) ? '' : raw;
}

export function resolveMapTileSource(
  serverConfig: ServerTileConfig | null,
  theme: 'light' | 'dark'
): ResolvedTileSource {
  const style =
    theme === 'dark'
      ? serverConfig?.styles?.dark || 'streets-v2-dark'
      : serverConfig?.styles?.light || 'streets-v2';

  if (serverConfig?.configured) {
    return {
      configured: true,
      urlTemplate: serverConfig.tileUrlTemplate.replace('{style}', style),
      attribution: serverConfig.attribution || DEFAULT_ATTRIBUTION,
      tileSize: serverConfig.tileSize || 512,
      zoomOffset: typeof serverConfig.zoomOffset === 'number' ? serverConfig.zoomOffset : -1,
      minZoom: serverConfig.minZoom || 1,
      maxZoom: serverConfig.maxZoom || 20,
    };
  }

  const viteKey = getClientMaptilerKey();
  if (viteKey) {
    return {
      configured: true,
      urlTemplate: `https://api.maptiler.com/maps/${style}/{z}/{x}/{y}.png?key=${encodeURIComponent(viteKey)}`,
      attribution: DEFAULT_ATTRIBUTION,
      tileSize: 512,
      zoomOffset: -1,
      minZoom: 1,
      maxZoom: 20,
    };
  }

  return {
    configured: false,
    urlTemplate: null,
    attribution: DEFAULT_ATTRIBUTION,
    tileSize: 512,
    zoomOffset: -1,
    minZoom: 1,
    maxZoom: 20,
  };
}

export function useMapTileLayer(
  mapRef: React.MutableRefObject<L.Map | null>,
  theme: 'light' | 'dark',
  mapInitialized: boolean
) {
  const [serverConfig, setServerConfig] = useState<ServerTileConfig | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [tileStatus, setTileStatus] = useState<MapTileStatus>('checking');
  const [tileErrorMessage, setTileErrorMessage] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const fetchConfig = useCallback(async () => {
    setTileStatus('checking');
    setTileErrorMessage(null);
    try {
      const res = await fetch('/api/map/tile-config');
      if (res.ok) {
        const data = (await res.json()) as ServerTileConfig;
        setServerConfig(data);
      } else {
        setServerConfig(null);
      }
    } catch {
      setServerConfig(null);
    } finally {
      setConfigLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchConfig();
  }, [fetchConfig]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapInitialized || !map || !configLoaded) return;

    const source = resolveMapTileSource(serverConfig, theme);
    if (!source.configured || !source.urlTemplate) {
      setTileStatus('unconfigured');
      setTileErrorMessage(
        'MapTiler API key (MAPTILER_API_KEY) is not configured. Add MAPTILER_API_KEY in Environment Secrets to load street map tiles. All markers, hotspots, filters, and GPS remain active.'
      );
      return;
    }

    setTileStatus('loading');
    setTileErrorMessage(null);

    const tileLayer = L.tileLayer(source.urlTemplate, {
      attribution: source.attribution,
      tileSize: source.tileSize,
      zoomOffset: source.zoomOffset,
      minZoom: source.minZoom,
      maxZoom: source.maxZoom,
      crossOrigin: true,
      keepBuffer: 2,
      updateWhenIdle: false,
    });

    let errorCount = 0;
    let loadCount = 0;
    let aborted = false;

    const loadingTimeout = window.setTimeout(() => {
      setTileStatus((prev) => (prev === 'loading' ? 'ready' : prev));
    }, 6000);

    const diagnoseTileFailure = async () => {
      if (serverConfig?.configured) {
        try {
          const healthRes = await fetch('/api/map/tile-health');
          const healthData = (await healthRes.json()) as {
            status?: number;
            detail?: string;
            error?: string;
          };
          if (aborted) return;
          if (healthRes.status === 401 || healthRes.status === 403) {
            setTileErrorMessage(
              `MapTiler rejected MAPTILER_API_KEY (HTTP ${healthRes.status})${
                healthData.detail ? `: ${healthData.detail}` : '.'
              } Update MAPTILER_API_KEY in Secrets and click Retry Tiles.`
            );
            return;
          }
          if (healthRes.status === 429) {
            setTileErrorMessage(
              'MapTiler API quota or rate limit exceeded. Wait briefly or check your key plan, then click Retry Tiles.'
            );
            return;
          }
          if (healthData.error || healthData.detail) {
            setTileErrorMessage(`${healthData.error || healthData.detail} Click Retry Tiles.`);
            return;
          }
        } catch {
          // fall through to generic check
        }
      }

      if (!source.urlTemplate) return;
      const probeUrl = source.urlTemplate
        .replace('{z}', '1')
        .replace('{x}', '0')
        .replace('{y}', '0');
      try {
        const res = await fetch(probeUrl, { method: 'GET' });
        if (aborted) return;
        if (res.status === 401 || res.status === 403) {
          setTileErrorMessage(
            `Invalid or unauthorized MapTiler API key (HTTP ${res.status}). Verify MAPTILER_API_KEY in Environment Secrets and click Retry Tiles.`
          );
          return;
        }
        if (res.status === 429) {
          setTileErrorMessage(
            'MapTiler API quota or rate limit exceeded. Wait briefly or verify your key plan, then click Retry Tiles.'
          );
          return;
        }
      } catch {
        // Network error fallback below
      }
      if (!aborted) {
        setTileErrorMessage(
          'Unable to load MapTiler street tiles. Verify your MAPTILER_API_KEY and network connection, then click Retry Tiles.'
        );
      }
    };

    tileLayer.on('loading', () => {
      if (!aborted) {
        setTileStatus('loading');
      }
    });

    tileLayer.on('tileload', () => {
      loadCount += 1;
      errorCount = 0;
      if (!aborted) {
        setTileStatus('ready');
        setTileErrorMessage(null);
      }
    });

    tileLayer.on('load', () => {
      window.clearTimeout(loadingTimeout);
      if (!aborted) {
        setTileStatus('ready');
      }
    });

    tileLayer.on('tileerror', () => {
      errorCount += 1;
      if (errorCount >= 4 && loadCount === 0 && !aborted) {
        aborted = true;
        window.clearTimeout(loadingTimeout);
        if (map.hasLayer(tileLayer)) {
          map.removeLayer(tileLayer);
        }
        setTileStatus('error');
        setTileErrorMessage(
          'Unable to load MapTiler street tiles. Checking configuration...'
        );
        void diagnoseTileFailure();
      }
    });

    tileLayer.addTo(map);
    tileLayer.bringToBack();

    return () => {
      aborted = true;
      window.clearTimeout(loadingTimeout);
      tileLayer.off();
      if (map.hasLayer(tileLayer)) {
        map.removeLayer(tileLayer);
      }
    };
  }, [mapRef, mapInitialized, configLoaded, serverConfig, theme, retryToken]);

  const retryTiles = useCallback(async () => {
    await fetchConfig();
    setRetryToken((n) => n + 1);
  }, [fetchConfig]);

  return {
    configLoaded,
    tileStatus,
    tileErrorMessage,
    retryTiles,
  };
}

export function attachMapResizeObserver(
  container: HTMLElement,
  map: L.Map
): () => void {
  const invalidate = () => {
    window.requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
    });
  };

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      invalidate();
    });
    observer.observe(container);
  }

  window.addEventListener('resize', invalidate);
  window.addEventListener('orientationchange', invalidate);
  const initialTimer = window.setTimeout(invalidate, 150);

  return () => {
    window.clearTimeout(initialTimer);
    observer?.disconnect();
    window.removeEventListener('resize', invalidate);
    window.removeEventListener('orientationchange', invalidate);
  };
}
