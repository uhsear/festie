import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDebouncedNote, type UseDebouncedNoteArgs } from './useDebouncedNote';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useUIStore } from '../stores/uiStore';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const saveNote = vi.fn<(req: { festivalId: string; setId: string; note: string; bases?: string[] }) => Promise<void | 'joined'>>();

const base: UseDebouncedNoteArgs = {
  festivalId: 'f1',
  profileId: 'p1',
  noteKey: 'set-1',
  initialValue: 'old',
};

describe('useDebouncedNote', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveNote.mockReset();
    saveNote.mockResolvedValue(undefined);
    useFestivalDataStore.setState({ saveNote });
    useUIStore.setState({ offlineMode: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the last value once after the delay', async () => {
    const { result } = renderHook(() => useDebouncedNote(base));
    act(() => result.current.setValue('a'));
    act(() => result.current.setValue('ab'));
    expect(result.current.value).toBe('ab');
    expect(saveNote).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(saveNote).toHaveBeenCalledWith({ festivalId: 'f1', setId: 'set-1', note: 'ab' });
  });

  it('flushes a pending save on unmount before the delay ends', () => {
    const { result, unmount } = renderHook(() => useDebouncedNote(base));
    act(() => result.current.setValue('typed then closed'));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    unmount();
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(saveNote).toHaveBeenCalledWith({ festivalId: 'f1', setId: 'set-1', note: 'typed then closed' });

    vi.advanceTimersByTime(1000);
    expect(saveNote).toHaveBeenCalledTimes(1);
  });

  it('flushes a pending save on pagehide', () => {
    const { result } = renderHook(() => useDebouncedNote(base));
    act(() => result.current.setValue('x'));
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(saveNote).toHaveBeenCalledWith({ festivalId: 'f1', setId: 'set-1', note: 'x' });
  });

  it('goes saving then saved', async () => {
    let resolve!: () => void;
    saveNote.mockImplementationOnce(() => new Promise<void>((r) => (resolve = r)));
    const onSaved = vi.fn();
    const { result } = renderHook(() => useDebouncedNote({ ...base, onSaved }));
    expect(result.current.status).toBe('idle');

    act(() => result.current.setValue('x'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.status).toBe('saving');

    await act(async () => resolve());
    expect(result.current.status).toBe('saved');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('goes queued when offline', async () => {
    useUIStore.setState({ offlineMode: true });
    const { result } = renderHook(() => useDebouncedNote(base));
    act(() => result.current.setValue('x'));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.status).toBe('queued');
  });

  it('goes failed on reject, calls onError, and retry re-sends the latest value', async () => {
    const err = new Error('500');
    saveNote.mockRejectedValueOnce(err);
    const onError = vi.fn();
    const { result } = renderHook(() => useDebouncedNote({ ...base, onError }));
    act(() => result.current.setValue('keep me'));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.status).toBe('failed');
    expect(onError).toHaveBeenCalledWith(err);

    await act(async () => result.current.retry());
    expect(saveNote).toHaveBeenCalledTimes(2);
    expect(saveNote).toHaveBeenLastCalledWith({ festivalId: 'f1', setId: 'set-1', note: 'keep me' });
    expect(result.current.status).toBe('saved');
  });

  it('does not reset the value when the profile object refreshes with the same id', () => {
    const { result, rerender } = renderHook((props: UseDebouncedNoteArgs) => useDebouncedNote(props), {
      initialProps: base,
    });
    act(() => result.current.setValue('mid-typing'));
    rerender({ ...base, initialValue: 'server copy' });
    expect(result.current.value).toBe('mid-typing');
  });

  it('follows a newer stored note while the field is untouched, and again after its own save', async () => {
    const { result, rerender } = renderHook((props: UseDebouncedNoteArgs) => useDebouncedNote(props), {
      initialProps: base,
    });
    rerender({ ...base, initialValue: 'from another device' });
    expect(result.current.value).toBe('from another device');
    expect(saveNote).not.toHaveBeenCalled();

    act(() => result.current.setValue('mine'));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    rerender({ ...base, initialValue: 'mine' });
    rerender({ ...base, initialValue: 'edited elsewhere' });
    expect(result.current.value).toBe('edited elsewhere');
    expect(result.current.status).toBe('saved');
  });

  it('keeps the typed text for Try again when a failed save rolls the stored note back', async () => {
    saveNote.mockRejectedValueOnce(new Error('500'));
    const { result, rerender } = renderHook((props: UseDebouncedNoteArgs) => useDebouncedNote(props), {
      initialProps: base,
    });
    act(() => result.current.setValue('keep me'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    rerender({ ...base, initialValue: 'keep me' });
    await act(async () => {});
    rerender({ ...base, initialValue: 'old' });
    expect(result.current.status).toBe('failed');
    expect(result.current.value).toBe('keep me');
  });

  it('keeps text typed while an earlier save was in flight when that save succeeds', async () => {
    let resolve!: () => void;
    saveNote.mockImplementationOnce(() => new Promise<void>((r) => (resolve = r)));
    const { result, rerender } = renderHook((props: UseDebouncedNoteArgs) => useDebouncedNote(props), {
      initialProps: base,
    });
    act(() => result.current.setValue('a'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    act(() => result.current.setValue('ab'));
    await act(async () => resolve());
    rerender({ ...base, initialValue: 'a' });
    expect(result.current.value).toBe('ab');
  });

  describe('when the note also changed on another device', () => {
    const storeNote = (note: string) =>
      useFestivalDataStore.setState({ currentProfile: { id: 'p1', notes: { 'set-1': note } } } as never);
    const mount = () =>
      renderHook((props: UseDebouncedNoteArgs) => useDebouncedNote(props), { initialProps: base });
    const type = async (result: { current: { setValue: (v: string) => void } }, text: string) => {
      act(() => result.current.setValue(text));
      await act(async () => void vi.advanceTimersByTime(500));
    };
    const lastSave = () => saveNote.mock.calls.at(-1)![0];

    beforeEach(() => storeNote('old'));
    afterEach(() => useFestivalDataStore.setState({ currentProfile: null }));

    it('names the text it was typed over when a newer note arrived while typing', async () => {
      const { result, rerender } = mount();
      act(() => result.current.setValue('old plus'));
      storeNote('from the phone');
      rerender({ ...base, initialValue: 'from the phone' });
      expect(result.current.value).toBe('old plus');
      await act(async () => void vi.advanceTimersByTime(500));
      expect(lastSave()).toEqual({ festivalId: 'f1', setId: 'set-1', note: 'old plus', bases: ['old'] });
    });

    it('shows both texts after a save that kept both, and types on from there', async () => {
      saveNote.mockImplementationOnce(async () => {
        storeNote('from the phone\n\nold plus');
        return 'joined';
      });
      const { result, rerender } = mount();
      await type(result, 'old plus');
      expect(result.current.status).toBe('joined');
      expect(result.current.value).toBe('from the phone\n\nold plus');

      rerender({ ...base, initialValue: 'from the phone\n\nold plus' });
      await type(result, 'from the phone\n\nold plus more');
      expect(lastSave()).toEqual({ festivalId: 'f1', setId: 'set-1', note: 'from the phone\n\nold plus more' });
      expect(result.current.status).toBe('saved');
    });

    it('keeps typing that went on during that save', async () => {
      let resolve!: (outcome: 'joined') => void;
      saveNote.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
      const { result } = mount();
      await type(result, 'old plus');
      act(() => result.current.setValue('old plus more'));
      storeNote('from the phone\n\nold plus');
      await act(async () => resolve('joined'));
      expect(result.current.value).toBe('old plus more');
      await act(async () => void vi.advanceTimersByTime(500));
      expect(lastSave()).toMatchObject({ note: 'old plus more', bases: ['old plus'] });
    });

    it('keeps a text that is too long with the other one, and names it when a shorter one is saved', async () => {
      saveNote.mockRejectedValueOnce(Object.assign(new Error('409'), { code: 'NOTE_TOO_LONG' }));
      const { result } = mount();
      await type(result, 'a very long text');
      expect(result.current.status).toBe('tooLong');
      expect(result.current.value).toBe('a very long text');
      await type(result, 'short');
      expect(lastSave()).toMatchObject({ note: 'short', bases: ['old', 'a very long text'] });
      expect(result.current.status).toBe('saved');
    });

    it.each([
      ['saved', undefined],
      ['joined', undefined],
      ['tooLong', 'NOTE_TOO_LONG'],
      ['failed', 'OTHER'],
    ])('keeps a late "%s" answer away from the note that is shown now', async (outcome, code) => {
      let answer!: () => void;
      saveNote.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            answer = () => (code ? reject(Object.assign(new Error('409'), { code })) : resolve(outcome === 'joined' ? 'joined' : undefined));
          }),
      );
      const { result, rerender } = mount();
      await type(result, 'for set 1');
      useFestivalDataStore.setState({ currentProfile: { id: 'p1', notes: { 'set-1': 'for set 1', 'set-2': 'two' } } } as never);
      rerender({ ...base, noteKey: 'set-2', initialValue: 'two' });
      await act(async () => answer());
      expect(result.current).toMatchObject({ value: 'two', status: 'idle' });

      await type(result, 'two more');
      // No bases: the text was typed over the stored one.
      expect(lastSave()).toEqual({ festivalId: 'f1', setId: 'set-2', note: 'two more' });
    });
  });

  it('re-seeds on a new note key and saves the pending text under the old key', () => {
    const { result, rerender } = renderHook((props: UseDebouncedNoteArgs) => useDebouncedNote(props), {
      initialProps: base,
    });
    act(() => result.current.setValue('for set 1'));
    rerender({ ...base, noteKey: 'set-2', initialValue: 'set 2 note' });
    expect(saveNote).toHaveBeenCalledWith({ festivalId: 'f1', setId: 'set-1', note: 'for set 1' });
    expect(result.current.value).toBe('set 2 note');
  });

  it('does not save without a festival or profile', () => {
    const { result, unmount } = renderHook(() => useDebouncedNote({ ...base, profileId: undefined }));
    act(() => result.current.setValue('x'));
    vi.advanceTimersByTime(500);
    unmount();
    expect(saveNote).not.toHaveBeenCalled();
  });
});
