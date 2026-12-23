import { describe, it, expect, afterEach, vi } from 'vitest';
import { ApiClientError } from '../api';
import {
  publishFestival,
  issuesFromError,
  checklistFromError,
  fetchAdminFestival,
  fetchDeleteImpact,
  updateAdminFestival,
  deleteAdminFestival,
} from '../festivalAdmin';

afterEach(() => vi.unstubAllGlobals());

describe('publishFestival', () => {
  it('posts to the publish route', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => null },
      json: async () => ({ data: { publishedAt: 'now', checklist: [] }, error: null }),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    await expect(publishFestival('x')).resolves.toEqual({ publishedAt: 'now', checklist: [] });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/admin/festivals/x/publish');
    expect(url).not.toContain('?');
    expect(init.method).toBe('POST');

    await publishFestival('x', 'admin', { review: true });
    expect((fetchSpy.mock.calls[1] as unknown as [string])[0]).toMatch(/\/admin\/festivals\/x\/publish\?review=1$/);
  });
});

describe('scope paths', () => {
  const stubFetch = () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => null },
      json: async () => ({ data: {}, error: null }),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    return fetchSpy;
  };
  const call = (spy: ReturnType<typeof stubFetch>) => spy.mock.calls[0] as unknown as [string, RequestInit];

  it.each([
    ['admin', '/admin/festivals/f1'],
    ['manage', '/manage/festivals/f1'],
  ] as const)('reads, saves and deletes under %s', async (scope, base) => {
    for (const [run, suffix, method] of [
      [() => fetchAdminFestival('f1', scope), '', 'GET'],
      [() => fetchDeleteImpact('f1', scope), '/impact', 'GET'],
      [() => updateAdminFestival('f1', { name: 'x' }, scope), '', 'PUT'],
      [() => deleteAdminFestival('f1', scope), '', 'DELETE'],
      [() => publishFestival('f1', scope), '/publish', 'POST'],
    ] as const) {
      const spy = stubFetch();
      await run();
      const [url, init] = call(spy);
      expect(url).toContain(`${base}${suffix}`);
      expect(init.method).toBe(method);
    }
  });

  it('defaults to the admin scope', async () => {
    const spy = stubFetch();
    await updateAdminFestival('f1', {});
    expect(call(spy)[0]).toContain('/admin/festivals/f1');
  });
});

describe('error readers', () => {
  const issue = { code: 'name_required', message: 'Name is required', target: { kind: 'festival', field: 'name' } };
  const checklist = [{ key: 'stages', status: 'todo', label: 'Add at least one stage.' }];

  it('issuesFromError reads details.issues', () => {
    const err = new ApiClientError('bad', 400, 'INVALID_INPUT', null, false, { issues: [issue] });
    expect(issuesFromError(err)).toEqual([issue]);
    expect(issuesFromError(new Error('x'))).toEqual([]);
    expect(issuesFromError(new ApiClientError('bad', 400))).toEqual([]);
  });

  it('checklistFromError only answers PUBLISH_BLOCKED', () => {
    const blocked = new ApiClientError('no', 409, 'PUBLISH_BLOCKED', null, false, { checklist });
    const other = new ApiClientError('no', 409, 'CONFLICT', null, false, { checklist });
    expect(checklistFromError(blocked)).toEqual(checklist);
    expect(checklistFromError(other)).toBeNull();
    expect(checklistFromError('x')).toBeNull();
  });
});
