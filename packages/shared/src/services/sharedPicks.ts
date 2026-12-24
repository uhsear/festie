// Before zod: sets zod jitless so the web CSP never sees the eval probe (see zodJitless.ts).
import '../zodJitless';
import * as z from 'zod/mini';
import { ApiClientError, getApiBase } from './api';
import type { FestivalSet, Priority, Stage } from '../types/domain';

const lenientObject = z.looseObject({ id: z.string() });
const sharedPicksPayloadSchema = z.object({
  username: z.string(),
  festivalName: z.string(),
  festivalId: z.string(),
  picks: z.record(z.string(), z.enum(['must', 'want-to-see', 'maybe'])),
  festival: z.object({
    stages: z.array(lenientObject),
    days: z.array(
      z.object({
        label: z.optional(z.string()),
        date: z.optional(z.string()),
        sets: z.array(lenientObject),
      }),
    ),
    b2bSeparator: z.optional(z.nullable(z.string())),
  }),
});

export interface SharedPicksPayload {
  username: string;
  festivalName: string;
  festivalId: string;
  picks: Record<string, Priority>;
  festival: {
    stages: Stage[];
    days: Array<{ label?: string; date?: string; sets: FestivalSet[] }>;
    b2bSeparator?: string | null;
  };
}

export function sharedPicksJsonUrl(ref: string, apiBase?: string): string {
  const path = ref.split('/').map(encodeURIComponent).join('/');
  return `${(apiBase ?? getApiBase()).replace(/\/api\/v1\/?$/, '')}/s/${path}/json`;
}

/** Public, unauthenticated read of a friend's shared picks. Validates the payload before returning it. */
export async function fetchSharedPicks(ref: string): Promise<SharedPicksPayload> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    let response: Response;
    try {
      response = await fetch(sharedPicksJsonUrl(ref), { signal: controller.signal, credentials: 'omit' });
    } catch (err) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      throw new ApiClientError(
        aborted ? 'Request timed out' : err instanceof Error ? err.message : 'Network request failed',
        0,
        undefined,
        undefined,
        true,
      );
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const info = body?.error ?? {};
      throw new ApiClientError(info.message || response.statusText || 'Request failed', response.status, info.code);
    }
    const parsed = sharedPicksPayloadSchema.safeParse(body?.data ?? body);
    if (!parsed.success) throw new ApiClientError("This link can't be read.", 0, 'INVALID_INPUT');
    return parsed.data as unknown as SharedPicksPayload;
  } finally {
    clearTimeout(timeoutId);
  }
}
