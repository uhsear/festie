import { beforeEach, describe, expect, it, vi } from 'vitest';

const extra = vi.hoisted(() => ({ liveActivity: true }));
const instance = vi.hoisted(() => ({ update: vi.fn(), end: vi.fn() }));
const factory = vi.hoisted(() => ({ start: vi.fn(), getInstances: vi.fn() }));
const widget = vi.hoisted(() => ({ updateSnapshot: vi.fn() }));

vi.mock('expo-constants', () => ({ default: { expoConfig: { extra } } }));
vi.mock('../widgets/NowNextActivity.ios', () => {
  return { NowNextActivityFactory: factory, NowNextWidgetInstance: widget };
});

const card = {
  kind: 'now' as const,
  name: 'A',
  stage: 'Main Stage',
  stageColor: '#496ea2',
  time: 'until 10 PM',
  note: 'Meet: Tower',
  endsAt: '2026-07-01T02:00:00.000Z',
};
// The hook passes its whole model. Whatever is not on the card must stay in the app.
const content = { ...card, title: 'Now: A', body: 'Main Stage', focusSet: { id: 's1' }, meetingPointLabel: 'Tower' };
const placeholder = { kind: 'none', name: 'Open the app to plan your sets', stage: '', stageColor: '', time: '', note: '', endsAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  extra.liveActivity = true;
  factory.getInstances.mockReturnValue([]);
});

describe('Live Activity flag', () => {
  it('never starts or updates while the flag is off', async () => {
    extra.liveActivity = false;
    factory.getInstances.mockReturnValue([instance]);
    const mod = await import('./liveActivity.ios');
    await mod.startOrUpdateLiveActivity(content);
    await mod.updateWidgetSnapshot(content);
    expect(factory.start).not.toHaveBeenCalled();
    expect(instance.update).not.toHaveBeenCalled();
    expect(widget.updateSnapshot).not.toHaveBeenCalled();
  });

  it('still ends survivors and clears the snapshot while the flag is off', async () => {
    extra.liveActivity = false;
    factory.getInstances.mockReturnValue([instance]);
    const mod = await import('./liveActivity.ios');
    await mod.endLiveActivity();
    await mod.clearWidgetSnapshot();
    expect(instance.end).toHaveBeenCalledWith('immediate');
    expect(widget.updateSnapshot).toHaveBeenCalledWith(placeholder);
  });

  it('starts one activity when none survived a relaunch', async () => {
    const mod = await import('./liveActivity.ios');
    await mod.startOrUpdateLiveActivity(content);
    expect(factory.start).toHaveBeenCalledWith(
      card,
      'festie://festival-mode',
    );
  });

  it('updates the survivor and ends duplicates', async () => {
    const dup = { update: vi.fn(), end: vi.fn() };
    factory.getInstances.mockReturnValue([instance, dup]);
    const mod = await import('./liveActivity.ios');
    await mod.startOrUpdateLiveActivity(content);
    expect(instance.update).toHaveBeenCalledOnce();
    expect(dup.end).toHaveBeenCalledWith('immediate');
    expect(factory.start).not.toHaveBeenCalled();
  });

  it('pushes the widget snapshot and a neutral placeholder on clear', async () => {
    const mod = await import('./liveActivity.ios');
    await mod.updateWidgetSnapshot(content);
    expect(widget.updateSnapshot).toHaveBeenLastCalledWith(card);
    await mod.clearWidgetSnapshot();
    expect(widget.updateSnapshot).toHaveBeenLastCalledWith(placeholder);
  });

  it('asks a signed-out person to sign in', async () => {
    const mod = await import('./liveActivity.ios');
    await mod.clearWidgetSnapshot(true);
    expect(widget.updateSnapshot).toHaveBeenLastCalledWith({ ...placeholder, name: 'Sign in to see your next set' });
  });

  it('swallows native failures', async () => {
    factory.getInstances.mockImplementation(() => {
      throw new Error('native');
    });
    const mod = await import('./liveActivity.ios');
    await expect(mod.startOrUpdateLiveActivity(content)).resolves.toBeUndefined();
    await expect(mod.endLiveActivity()).resolves.toBeUndefined();
  });
});
