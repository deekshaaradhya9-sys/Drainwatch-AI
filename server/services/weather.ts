import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getOpenMeteoBaseUrl } from '../config.ts';
import type { PriorityLevel, WeatherRiskContext } from '../../src/types/drainwatch.ts';
import { haversineDistanceMeters } from './duplicates.ts';

function describeWmoCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Fog or mist';
  if (code <= 57) return 'Light drizzle';
  if (code <= 65) return 'Moderate to heavy rain';
  if (code <= 82) return 'Rain showers';
  if (code >= 95) return 'Thunderstorm with heavy precipitation';
  return 'Variable conditions';
}

export async function getWeatherRiskContext(params: {
  db: DatabaseSync;
  latitude: number;
  longitude: number;
  isDemo: boolean;
}): Promise<WeatherRiskContext> {
  const latRounded = Number(params.latitude.toFixed(2));
  const lngRounded = Number(params.longitude.toFixed(2));

  const openReports = params.db
    .prepare(
      `SELECT latitude, longitude FROM drainage_reports
       WHERE is_demo = ? AND status NOT IN ('resolved', 'rejected')`
    )
    .all(params.isDemo ? 1 : 0) as Array<{ latitude: number; longitude: number }>;

  const nearbyUnresolved = openReports.filter(
    (r) => haversineDistanceMeters(params.latitude, params.longitude, r.latitude, r.longitude) <= 3000
  ).length;

  // Check 15-minute cache in weather_snapshots
  const cacheCutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const cached = params.db
    .prepare(
      `SELECT rainfall_mm, forecast_rain_24h, temperature_c, weather_description, recorded_at
       FROM weather_snapshots
       WHERE ABS(latitude - ?) < 0.03 AND ABS(longitude - ?) < 0.03 AND recorded_at >= ?
       ORDER BY recorded_at DESC LIMIT 1`
    )
    .get(latRounded, lngRounded, cacheCutoff) as
    | {
        rainfall_mm: number;
        forecast_rain_24h: number;
        temperature_c: number | null;
        weather_description: string;
        recorded_at: string;
      }
    | undefined;

  let currentRain = cached?.rainfall_mm ?? 0;
  let forecast24h = cached?.forecast_rain_24h ?? 0;
  let tempC = cached?.temperature_c ?? null;
  let description = cached?.weather_description ?? 'Weather data unavailable';
  let recordedAt = cached?.recorded_at ?? new Date().toISOString();
  let unavailable = false;
  let source = cached ? 'Open-Meteo (cached 15m)' : 'Open-Meteo Live API';

  if (!cached) {
    try {
      const base = getOpenMeteoBaseUrl();
      const url = `${base}/forecast?latitude=${latRounded}&longitude=${lngRounded}&current=temperature_2m,precipitation,weather_code&daily=precipitation_sum&forecast_days=2&timezone=auto`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (!resp.ok) {
        throw new Error(`Open-Meteo HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        current?: { temperature_2m?: number; precipitation?: number; weather_code?: number };
        daily?: { precipitation_sum?: number[] };
      };

      currentRain = Number(data.current?.precipitation ?? 0);
      forecast24h = Number(data.daily?.precipitation_sum?.[0] ?? 0);
      tempC = typeof data.current?.temperature_2m === 'number' ? data.current.temperature_2m : null;
      description = describeWmoCode(Number(data.current?.weather_code ?? 0));
      recordedAt = new Date().toISOString();

      params.db
        .prepare(
          `INSERT INTO weather_snapshots (id, latitude, longitude, rainfall_mm, forecast_rain_24h, temperature_c, weather_description, risk_level, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          latRounded,
          lngRounded,
          currentRain,
          forecast24h,
          tempC,
          description,
          forecast24h >= 15 || currentRain >= 5 ? 'high' : 'low',
          recordedAt
        );
    } catch {
      unavailable = true;
      source = 'Open-Meteo unavailable (graceful fallback)';
      description = 'Live weather feed temporarily unreachable';
    }
  }

  let riskLevel: PriorityLevel = 'low';
  let advisoryMessage =
    'Current precipitation context is low. Standard inspection intervals apply.';

  if (unavailable) {
    riskLevel = nearbyUnresolved >= 2 ? 'medium' : 'low';
    advisoryMessage = `Weather feed unavailable; ${nearbyUnresolved} unresolved drainage report(s) remain within 3 km. Prioritize field checks based on reported surface severity.`;
  } else if ((forecast24h >= 15 || currentRain >= 5) && nearbyUnresolved > 0) {
    riskLevel = 'critical';
    advisoryMessage = `Elevated rainfall context (${forecast24h.toFixed(1)} mm 24h forecast) with ${nearbyUnresolved} unresolved drainage report(s) nearby. Consider early preventive field inspection. Note: weather-based risk indication, not a confirmed flood prediction.`;
  } else if (forecast24h >= 5 || currentRain >= 1.5) {
    riskLevel = nearbyUnresolved > 0 ? 'high' : 'medium';
    advisoryMessage = `Moderate rainfall expected (${forecast24h.toFixed(1)} mm 24h forecast) with ${nearbyUnresolved} open report(s) in this sector. Schedule surface grate clearance checks.`;
  } else if (nearbyUnresolved >= 3) {
    riskLevel = 'medium';
    advisoryMessage = `Dry weather conditions (${forecast24h.toFixed(1)} mm forecast), though ${nearbyUnresolved} unresolved drainage reports are clustered nearby.`;
  }

  return {
    latitude: latRounded,
    longitude: lngRounded,
    current_rainfall_mm: Number(currentRain.toFixed(1)),
    forecast_24h_rain_mm: Number(forecast24h.toFixed(1)),
    temperature_c: tempC,
    weather_description: description,
    nearby_unresolved_count: nearbyUnresolved,
    risk_level: riskLevel,
    advisory_message: advisoryMessage,
    source,
    recorded_at: recordedAt,
    unavailable,
  };
}
