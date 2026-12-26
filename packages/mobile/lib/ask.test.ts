import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ system: vi.fn(), platform: { OS: 'ios' } }));
vi.mock('react-native', () => ({ Alert: { alert: h.system }, Platform: h.platform }));

let lib: typeof import('./ask');

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  h.system.mockClear();
  h.platform.OS = 'ios';
  lib = await import('./ask');
});
afterEach(() => vi.useRealTimers());

const host = Symbol('root');
const looks = () => lib.questionFor(host)?.buttons.map((b) => `${b.label}:${b.kind}`);

describe('ask: order and look', () => {
  beforeEach(() => void lib.addHost(host));

  it('puts Cancel at the left and the act at the right, whatever order they come in', () => {
    lib.ask('Leave crew?', undefined, [{ text: 'Leave', style: 'destructive' }, { text: 'Cancel', style: 'cancel' }]);
    expect(looks()).toEqual(['Cancel:quiet', 'Leave:danger']);
  });

  it('fills an act that destroys nothing in the main colour', () => {
    lib.ask('Turn on alerts?', undefined, [{ text: 'Not now', style: 'cancel' }, { text: 'Turn on' }]);
    expect(looks()).toEqual(['Not now:quiet', 'Turn on:primary']);
  });

  it('gives one button the full look, and OK when none is given', () => {
    lib.ask('Saved');
    expect(looks()).toEqual(['OK:primary']);
  });

  it('stacks three with the main act first and Cancel last', () => {
    lib.ask('Photo', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Choose a photo' },
      { text: 'Remove', style: 'destructive' },
    ]);
    expect(looks()).toEqual(['Choose a photo:primary', 'Remove:danger', 'Cancel:quiet']);
  });
});

describe('ask: scrim and Back', () => {
  beforeEach(() => void lib.addHost(host));

  it('counts as Cancel', () => {
    const cancel = vi.fn();
    lib.ask('Leave?', undefined, [{ text: 'Cancel', style: 'cancel', onPress: cancel }, { text: 'Leave' }]);
    lib.questionFor(host)!.onDismiss!();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('runs onDismiss of a cancelable question', () => {
    const onDismiss = vi.fn();
    lib.ask('Leave?', undefined, [{ text: 'A' }, { text: 'B' }], { cancelable: true, onDismiss });
    lib.questionFor(host)!.onDismiss!();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('does nothing when the question has no way out', () => {
    lib.ask('Pick one', undefined, [{ text: 'A' }, { text: 'B' }]);
    expect(lib.questionFor(host)!.onDismiss).toBeUndefined();
  });
});

describe('ask: one at a time', () => {
  it('shows the second question after the first is answered', () => {
    lib.addHost(host);
    lib.ask('First');
    lib.ask('Second');
    expect(lib.questionFor(host)?.title).toBe('First');
    lib.answer(lib.questionFor(host)!);
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    expect(lib.questionFor(host)?.title).toBe('Second');
    lib.answer(lib.questionFor(host)!);
    expect(lib.questionFor(host)).toBeNull();
  });

  it('answers once when the button is tapped twice while the card fades out', () => {
    lib.addHost(host);
    const act = vi.fn();
    lib.ask('Delete?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: act }]);
    const question = lib.questionFor(host)!;
    const tap = () => lib.answer(question, question.buttons[1]!.onPress);
    tap();
    tap();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    tap();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    expect(act).toHaveBeenCalledOnce();
  });

  it('keeps the next question off the screen until the card has left, so a second tap cannot answer it unread', () => {
    lib.addHost(host);
    lib.ask('First');
    lib.ask('Second');
    const first = lib.questionFor(host)!;
    lib.answer(first);
    expect(lib.questionFor(host)).toBeNull();
    lib.answer(first);
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    expect(lib.questionFor(host)?.title).toBe('Second');
  });

  it('runs the act once the card has left on iOS, and at once on Android', () => {
    lib.addHost(host);
    const act = vi.fn();
    lib.ask('Leave?');
    lib.answer(lib.questionFor(host)!, act);
    expect(act).not.toHaveBeenCalled();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    expect(act).toHaveBeenCalledOnce();
    h.platform.OS = 'android';
    lib.ask('Leave?');
    lib.answer(lib.questionFor(host)!, act);
    expect(act).toHaveBeenCalledTimes(2);
  });
});

describe('ask: hosts', () => {
  const sheet = Symbol('sheet');

  it('is drawn by the host that came last', () => {
    lib.addHost(host);
    lib.addHost(sheet);
    lib.ask('Leave?');
    expect(lib.questionFor(sheet)?.title).toBe('Leave?');
    expect(lib.questionFor(host)).toBeNull();
  });

  it('goes to the next host when its sheet has left', () => {
    lib.addHost(host);
    const leave = lib.addHost(sheet);
    lib.ask('Leave?');
    leave();
    expect(lib.questionFor(host)).toBeNull();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    expect(lib.questionFor(host)?.title).toBe('Leave?');
    expect(h.system).not.toHaveBeenCalled();
  });

  it('waits until the last of two sheets that close one after the other has left', () => {
    lib.addHost(host);
    const leaveFirst = lib.addHost(sheet);
    const leaveSecond = lib.addHost(Symbol('dialog'));
    lib.ask('Leave?');
    leaveSecond();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS / 2);
    leaveFirst();
    // The first one has left and the other one is still on its way out.
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS / 2);
    expect(lib.questionFor(host)).toBeNull();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS / 2);
    expect(lib.questionFor(host)?.title).toBe('Leave?');
    expect(h.system).not.toHaveBeenCalled();
  });

  it('is the system alert without a host, with the same four arguments', () => {
    const buttons = [{ text: 'OK' }];
    const options = { cancelable: true };
    lib.ask('Title', 'Message', buttons, options);
    expect(h.system).toHaveBeenCalledWith('Title', 'Message', buttons, options);
  });

  it('hands an open question to the system when the last host leaves', () => {
    const act = vi.fn();
    const leave = lib.addHost(sheet);
    lib.ask('Leave?', 'Really?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: act }]);
    leave();
    vi.advanceTimersByTime(lib.MODAL_LEAVE_MS);
    expect(h.system).toHaveBeenCalledOnce();
    const [title, message, buttons] = h.system.mock.calls[0]!;
    expect([title, message]).toEqual(['Leave?', 'Really?']);
    expect(buttons.map((b: { text: string; style: string }) => `${b.text}:${b.style}`)).toEqual(['Cancel:cancel', 'Leave:destructive']);
    buttons[1].onPress();
    expect(act).toHaveBeenCalledOnce();
  });
});
