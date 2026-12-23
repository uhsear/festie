import { Router } from 'express';
import type { Request, Response } from 'express';
import type { Params } from '../lib/types/app-context';
import type { RouteDeps } from '../lib/types';

// In-memory cache: { key: { data, expiresAt } }
// shortcut: per-process cache, so N instances fetch up to N times per TTL; move to Redis if the app scales out.
const weatherCache = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

// Forecasts being fetched now, by festival id, so overlapping cache misses share one upstream request.
const inFlight = new Map<string, Promise<object>>();

/** Fetch and cache one forecast from Open-Meteo (free, no API key needed). Rejects on a timeout or a network failure. */
async function fetchForecast(festivalId: string, latitude: number, longitude: number, timeoutMs: number): Promise<object> {
  // The timer runs until the body is read, because a stalled body would block every request that shares this fetch.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode&hourly=temperature_2m,precipitation_probability,weathercode&timezone=auto&forecast_days=7`;

    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) {
      return { available: false, reason: 'Weather service unavailable' };
    }

    const weather = await resp.json();
    const data = {
      available: true,
      latitude,
      longitude,
      timezone: weather.timezone,
      daily: {
        dates: weather.daily?.time || [],
        maxTemp: weather.daily?.temperature_2m_max || [],
        minTemp: weather.daily?.temperature_2m_min || [],
        precipChance: weather.daily?.precipitation_probability_max || [],
        weatherCode: weather.daily?.weathercode || [],
      },
      hourly: {
        times: weather.hourly?.time || [],
        temp: weather.hourly?.temperature_2m || [],
        precipChance: weather.hourly?.precipitation_probability || [],
        weatherCode: weather.hourly?.weathercode || [],
      },
    };

    weatherCache.set(festivalId, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    if (weatherCache.size > 50) {
      const now = Date.now();
      for (const [key, val] of weatherCache) {
        if (val.expiresAt < now) weatherCache.delete(key);
      }
      if (weatherCache.size > 50) {
        const oldest = weatherCache.keys().next().value;
        weatherCache.delete(oldest);
      }
    }

    return data;
  } finally {
    clearTimeout(timeout);
    inFlight.delete(festivalId);
  }
}

export function createWeatherRoutes(deps: RouteDeps) {
  const { config, stores, userAuth, sendSuccess, sendError, ErrorCodes, rateLimit, schemas, validateParams } = deps;
  const router = Router();

  // GET /weather/:festivalId — returns weather for festival's coordinates
  router.get('/:festivalId', userAuth, rateLimit(30, 'weather'), validateParams(schemas.festivalIdParams), async (req: Request, res: Response) => {
    try {
      const festivalId = (req.validatedParams as Params).festivalId as string;

      // Check the festival before the cache, so a draft is never served from a
      // cached entry and never cached itself.
      const festival = await stores.festivals.getPublishedCoordinates(festivalId);
      if (!festival) {
        return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
      }

      const cached = weatherCache.get(festivalId);
      if (cached && cached.expiresAt > Date.now()) {
        return sendSuccess(res, cached.data);
      }

      const { latitude, longitude } = festival;
      if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
          latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return sendSuccess(res, { available: false, reason: 'No coordinates set for this festival' });
      }

      let pending = inFlight.get(festivalId);
      if (!pending) {
        pending = fetchForecast(festivalId, latitude, longitude, config.WEATHER_API_TIMEOUT_MS);
        inFlight.set(festivalId, pending);
      }
      return sendSuccess(res, await pending);
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        return sendSuccess(res, { available: false, reason: 'Weather request timed out' });
      }
      return sendError(res, 500, 'Failed to fetch weather data', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}
