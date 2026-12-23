import { beforeEach, describe, expect, it } from 'vitest';
import { useLiveLocationStore } from './liveLocationStore';
import type { SosEntry } from '../types';

const entry = (userId: string): SosEntry => ({
  crewId: 'c1',
  userId,
  username: userId,
  raisedAt: '2026-06-06T12:00:00.000Z',
});
const position = { lat: 28.5, lng: -81.4, capturedAt: '2026-06-06T12:00:03.000Z' };

describe('applySosLocation', () => {
  beforeEach(() => {
    useLiveLocationStore.getState().reset();
    useLiveLocationStore.setState({ crewId: 'c1' });
  });

  it('adds the late fix to the raiser\'s SOS and keeps who has seen it', () => {
    const store = useLiveLocationStore.getState();
    store.applySos(entry('u1'));
    store.applySosSeen('u1', [{ userId: 'u2', username: 'u2' }]);
    useLiveLocationStore.getState().applySosLocation('u1', position);
    const next = useLiveLocationStore.getState();
    expect(next.sosByUser.u1?.position).toEqual(position);
    expect(next.sosByUser.u1?.seenBy).toHaveLength(1);
    expect(next.activeSosList[0]?.position).toEqual(position);
  });

  it('ignores a fix for an SOS that is gone', () => {
    useLiveLocationStore.getState().applySosLocation('u1', position);
    expect(useLiveLocationStore.getState().sosByUser).toEqual({});
  });
});
