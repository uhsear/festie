import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PackingTab from './PackingTab';

const { state, addPackingItems, updatePackingItem } = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  addPackingItems: vi.fn(),
  updatePackingItem: vi.fn(),
}));

vi.mock('@festie/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared')>()),
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel(state),
}));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn(), toastUndo: vi.fn() }),
}));
vi.mock('../../hooks/useHaptics', () => ({
  useHaptics: () => ({ select: vi.fn(), warning: vi.fn() }),
}));

const members = [
  { userId: 'me', username: 'me', name: 'Me' },
  { userId: 'sam', username: 'sam', name: 'Sam' },
];

const offlineError = () =>
  Object.assign(new Error('Failed to fetch'), { name: 'ApiClientError', status: 0, isNetworkError: true });
const serverError = () => Object.assign(new Error('upstream exploded'), { name: 'ApiClientError', status: 503 });
const OFFLINE_COPY = "You're offline. Check your connection and try again.";
const SERVER_COPY = 'Something went wrong on our side. Try again in a minute.';

function setup(
  items: unknown[],
  isOwner = false,
  loadPacking: () => Promise<void> = vi.fn().mockResolvedValue(undefined),
  readOnly = false,
  ended = false,
) {
  Object.assign(state, {
    packingItems: items,
    loadPacking,
    createPackingItem: vi.fn(),
    updatePackingItem,
    deletePackingItem: vi.fn(),
    addPackingItems,
    crewMembers: members,
    activeCrew: { id: 'crew-1', members },
  });
  return render(<PackingTab crewId="crew-1" currentUserId="me" isOwner={isOwner} readOnly={readOnly} ended={ended} />);
}

const item = (over: Record<string, unknown>) => ({
  id: 'p1',
  label: 'Tent',
  claimed: false,
  brought_by: null,
  created_by: 'sam',
  ...over,
});

describe('PackingTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addPackingItems.mockResolvedValue('sent');
    updatePackingItem.mockResolvedValue(undefined);
  });

  it('shows the items without add, rename, claim or remove controls when read-only', () => {
    setup([item({})], true, undefined, true);
    expect(screen.getByText('Tent')).toBeInTheDocument();
    expect(screen.getByText('This festival has ended. This list is read-only.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add packing item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I'll bring it/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
  });

  it('invites no additions on an ended crew with an empty list', async () => {
    await act(async () => {
      setup([], true, undefined, true);
    });
    expect(screen.getByText('This festival has ended. This list is read-only.')).toBeInTheDocument();
    expect(screen.queryByText(/Add what your crew needs/)).not.toBeInTheDocument();
    expect(screen.queryByText('Nothing on the list yet')).not.toBeInTheDocument();
  });

  it('asks for nothing more once the festival is over, and keeps claim and remove on saved items', async () => {
    const { unmount } = setup([item({})], true, undefined, false, true);
    expect(screen.queryByRole('button', { name: 'Add packing item' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /I'll bring it/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Remove / })).toBeInTheDocument();
    unmount();

    await act(async () => {
      setup([], true, undefined, false, true);
    });
    expect(screen.getByText('Nothing on the list')).toBeInTheDocument();
    expect(screen.queryByText(/Add what your crew needs/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('explains why Add is disabled until an item name is typed', () => {
    setup([item({})]);
    fireEvent.click(screen.getByRole('button', { name: 'Add packing item' }));
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription('Type an item name to add it.');
  });

  it('shows one loading status while the list loads', () => {
    setup([], false, () => new Promise(() => {}));
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('says the device is offline when the load fails offline', async () => {
    setup([], false, vi.fn().mockRejectedValue(offlineError()));
    expect(await screen.findByText("Couldn't load packing list")).toBeTruthy();
    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
  });

  it('shows the offline state when the load fails while offlineMode is on', async () => {
    useUIStore.setState({ offlineMode: true });
    try {
      setup([], false, vi.fn().mockRejectedValue(serverError()));
      expect(await screen.findByText("You're offline")).toBeTruthy();
      expect(screen.queryByText("Couldn't load packing list")).toBeNull();
    } finally {
      useUIStore.setState({ offlineMode: false });
    }
  });

  it('reloads when the device comes back online while the load error is showing', async () => {
    useUIStore.setState({ offlineMode: true });
    try {
      const loadPacking = vi.fn().mockRejectedValueOnce(offlineError()).mockResolvedValue(undefined);
      setup([], false, loadPacking);
      expect(await screen.findByText("You're offline")).toBeTruthy();
      act(() => useUIStore.setState({ offlineMode: false }));
      expect(await screen.findByText('Nothing on the list yet')).toBeTruthy();
      expect(loadPacking).toHaveBeenCalledTimes(2);
    } finally {
      useUIStore.setState({ offlineMode: false });
    }
  });

  it('says the server failed when the load fails with a 5xx', async () => {
    setup([], false, vi.fn().mockRejectedValue(serverError()));
    expect(await screen.findByText(SERVER_COPY)).toBeTruthy();
    expect(screen.queryByText(/upstream exploded/)).toBeNull();
  });

  it('open item offers a claim button', async () => {
    setup([item({})]);
    fireEvent.click(await screen.findByRole('button', { name: /^I'll bring it/ }));
    expect(updatePackingItem).toHaveBeenCalledWith('crew-1', 'p1', { claimed: true });
  });

  it.each([
    ['saved', () => Promise.resolve()],
    ['refused', () => Promise.reject(serverError())],
  ])('a %s claim leaves keyboard focus on the primary action', async (_name, answer) => {
    updatePackingItem.mockImplementation(answer);
    setup([item({})]);
    const button = await screen.findByRole('button', { name: /^I'll bring it/ });
    fireEvent.click(button);
    await vi.waitFor(() => expect(document.activeElement).toBe(document.getElementById('packing-primary-p1')));
  });

  it('my claim shows packed and release actions, never struck through', async () => {
    const { container } = setup([item({ claimed: true, brought_by: 'me' })]);
    expect(await screen.findByText("You're bringing it")).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Packed/ }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: /^Not bringing it/ })).toBeTruthy();
    expect(container.querySelector('.line-through')).toBeNull();
  });

  it.each([false, true])('draws the Packed tick only when packed is %s', async (packed) => {
    setup([item({ claimed: true, brought_by: 'me', packed })]);
    const toggle = await screen.findByRole('button', { name: /^Packed/ });
    expect(toggle.querySelector('svg') !== null).toBe(packed);
  });

  it('Packed keeps the focus during its save, and a second press sends nothing', async () => {
    updatePackingItem.mockReturnValue(new Promise(() => {}));
    setup([item({ claimed: true, brought_by: 'me' })]);
    const toggle = await screen.findByRole('button', { name: /^Packed/ });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-busy', 'true');
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveFocus();
    await userEvent.keyboard(' ');
    expect(updatePackingItem).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Packed', { claimed: true, brought_by: 'me' }, /^Packed/],
    ["I'll bring it", {}, /^I'll bring it/],
  ])('a %s save that ends while the person types elsewhere leaves the focus there', async (_name, over, button) => {
    let endSave = () => {};
    updatePackingItem.mockReturnValue(new Promise<void>((resolve) => { endSave = resolve; }));
    setup([item(over)]);
    const pressed = await screen.findByRole('button', { name: button });
    await userEvent.click(pressed);
    await userEvent.click(screen.getByRole('button', { name: 'Add packing item' }));
    const box = screen.getByLabelText(/^Item/);
    await userEvent.type(box, 'Big blue');
    await act(async () => {
      endSave();
      // The frame in which a focus move after the save would run.
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(pressed).not.toHaveAttribute('aria-busy');
    expect(pressed).toBeEnabled();
    expect(box).toHaveFocus();
    await userEvent.keyboard(' tarp');
    expect(box).toHaveValue('Big blue tarp');
    expect(updatePackingItem).toHaveBeenCalledTimes(1);
  });

  it('the rename button says when the item is packed', async () => {
    setup([item({ claimed: true, brought_by: 'me', packed: true })]);
    expect(await screen.findByRole('button', { name: 'Rename Tent (packed)' })).toBeTruthy();
  });

  it('another member claim names them and hides release for a non-owner', async () => {
    setup([item({ claimed: true, brought_by: 'sam' })]);
    expect(await screen.findByText('Sam is bringing it')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Remove claim/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^I'll bring it/ })).toBeNull();
  });

  it('the owner can remove another member claim', async () => {
    setup([item({ claimed: true, brought_by: 'sam' })], true);
    fireEvent.click(await screen.findByRole('button', { name: /^Remove claim/ }));
    expect(updatePackingItem).toHaveBeenCalledWith('crew-1', 'p1', { claimed: false });
  });

  it('renames an item on submit', async () => {
    setup([item({})]);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Tent' }));
    const input = screen.getByLabelText('Item name');
    fireEvent.change(input, { target: { value: 'Big tent' } });
    fireEvent.submit(input.closest('form')!);
    await vi.waitFor(() => expect(updatePackingItem).toHaveBeenCalledWith('crew-1', 'p1', { label: 'Big tent' }));
  });

  it('empty list offers templates and adds the camping items', async () => {
    setup([]);
    fireEvent.click(await screen.findByRole('button', { name: /^Camping list/ }));
    expect(screen.getByRole('button', { name: /^Day trip list/ })).toBeTruthy();
    await vi.waitFor(() => expect(addPackingItems).toHaveBeenCalledTimes(1));
    const [crewId, labels] = addPackingItems.mock.calls[0]!;
    expect(crewId).toBe('crew-1');
    expect(labels).toHaveLength(12);
    expect(labels[0]).toBe('Tent');
  });

  it('a second click on a template while it adds does not add the list twice', async () => {
    addPackingItems.mockReturnValue(new Promise(() => {}));
    setup([]);
    const button = await screen.findByRole('button', { name: /^Camping list/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(addPackingItems).toHaveBeenCalledTimes(1);
  });

  it('rename moves focus into the field, and Cancel returns it to the Rename button', async () => {
    setup([item({})]);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Tent' }));
    const input = await screen.findByLabelText('Item name');
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rename Tent' })));
  });
});
