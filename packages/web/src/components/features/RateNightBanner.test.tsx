import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithQueryClient } from '../../test-utils';
import { fetchWrap } from '@festie/shared/services';
import RateNightBanner from './RateNightBanner';

const mocks = vi.hoisted(() => ({ toRate: [] as unknown[], phase: 'post' as string | null, readOnly: false }));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: React.ReactNode;
  }) => (
    <a href={`${to}?${new URLSearchParams(search).toString()}`} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@festie/shared/services', () => ({
  fetchWrap: vi.fn(async () => ({ planned: [], festival: { id: 'f1', days: [] } })),
}));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => mocks.readOnly }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'u1' } }),
  useFestivalStore: (sel: (s: unknown) => unknown) => sel({ currentFestival: { id: 'f1', name: 'Fest' }, days: [] }),
}));
vi.mock('@festie/shared/utils', () => ({
  festivalPhase: () => mocks.phase,
  selectSetsToRate: (offered: unknown[]) => (mocks.toRate.length > 0 ? mocks.toRate : offered),
}));

function renderBanner() {
  return renderWithQueryClient(<RateNightBanner />);
}

describe('RateNightBanner', () => {
  beforeEach(() => {
    mocks.toRate = [];
    mocks.phase = 'post';
    mocks.readOnly = false;
    vi.mocked(fetchWrap).mockClear();
  });

  it('stays hidden on an archived festival and asks the server nothing', async () => {
    mocks.toRate = [{}];
    mocks.readOnly = true;
    const { container } = renderBanner();
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
    expect(fetchWrap).not.toHaveBeenCalled();
  });

  it('renders nothing when no set is left to rate', async () => {
    const { container } = renderBanner();
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the count and links to the rate screen', async () => {
    mocks.toRate = [{}, {}];
    renderBanner();
    expect(await screen.findByText('2 sets to rate')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rate now' })).toHaveAttribute('href', '/rate?festival=f1');
  });

  it('counts a set that was added without a pick', async () => {
    vi.mocked(fetchWrap).mockResolvedValueOnce({ planned: [], caughtExtra: [{ setId: 'x' }], festival: { id: 'f1', days: [] } } as never);
    renderBanner();
    expect(await screen.findByText('1 set to rate')).toBeInTheDocument();
  });

  it('stays hidden before the festival starts', async () => {
    mocks.toRate = [{}];
    mocks.phase = 'pre';
    const { container } = renderBanner();
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
