import { useCallback } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';

export const ADMIN_TABS = ['dashboard', 'festivals', 'users', 'crews', 'audit', 'analytics', 'artists', 'review', 'organizations', 'reports'] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

const ADMIN_VIEWS = ['edit', 'map', 'import'] as const;
export const ADMIN_SECTIONS = ['organizations', 'review', 'held', 'artists'] as const;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

export type AdminSearch = {
  tab?: AdminTab;
  festival?: string;
  view?: (typeof ADMIN_VIEWS)[number];
  q?: string;
  /** Section of the Organizations tab; omitted for the organization list. */
  section?: (typeof ADMIN_SECTIONS)[number];
  /** T35 user detail deep link. */
  user?: string;
  /** Organization detail deep link on the Organizations tab. */
  org?: string;
  /** T35 preview deep link. */
  preview?: string;
};

const asId = (v: unknown): string | undefined => (typeof v === 'string' && ID_PATTERN.test(v) ? v : undefined);

/** Keeps only valid admin URL params; everything else is dropped. */
export function parseAdminSearch(raw: Record<string, unknown>): AdminSearch {
  const tab = ADMIN_TABS.find((t) => t === raw.tab);
  const view = ADMIN_VIEWS.find((v) => v === raw.view);
  const section = ADMIN_SECTIONS.find((v) => v === raw.section);
  const festival = asId(raw.festival);
  const user = asId(raw.user);
  const org = asId(raw.org);
  const preview = asId(raw.preview);
  const q = typeof raw.q === 'string' ? raw.q.trim() : '';
  return {
    ...(tab && { tab }),
    ...(festival && { festival }),
    ...(view && { view }),
    ...(q && q.length <= 200 && { q }),
    ...(section && { section }),
    ...(user && { user }),
    ...(org && { org }),
    ...(preview && { preview }),
  };
}

/**
 * Admin URL state. `setAdminSearch` navigates to exactly `next` (not merged); push by default.
 * The festival editor also runs under /manage for organizers, where the same params apply and `tab` does not.
 */
export function useAdminSearch(
  route: '/admin' | '/manage' = '/admin',
): [AdminSearch, (next: AdminSearch, opts?: { replace?: boolean }) => void] {
  const search = useSearch({ from: route }) as AdminSearch;
  const navigate = useNavigate();
  const setAdminSearch = useCallback(
    (next: AdminSearch, { replace = false }: { replace?: boolean } = {}) => {
      if (route === '/manage') {
        const { tab: _tab, ...rest } = next;
        void navigate({ to: '/manage', search: rest, replace });
        return;
      }
      void navigate({ to: '/admin', search: next, replace });
    },
    [navigate, route],
  );
  return [search, setAdminSearch];
}
