import { describe, expect, it } from 'vitest';
import { mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';
import { buildMapDock } from '@festie/shared/utils/mapDock';
import { read } from './read-source';


describe('T52 mobile map peer', () => {
  it('OfflineMap labels peers near a stage and opens the peer compass', () => {
    const src = read('components/OfflineMap.tsx');
    expect(src).toContain('nearStageName(');
    expect(src).toContain('peerCompassHref(');
  });

  it('Map tab leads to a friend who shares, and to nobody else', () => {
    const src = read('app/(tabs)/map.tsx');
    expect(src).toContain('const peers = useMemo(() => Object.values(peersRecord), [peersRecord]);');
    expect(src).toContain('peers={crewLayers ? peers : []}');
    const { peers } = mapDockInput();
    const card = (id: string) => buildMapDock(mapDockInput({ peers, view: { kind: 'friend', id } })).card;
    expect(card('maya')?.main?.act).toMatchObject({ do: 'guide', target: { id: 'peer:maya' } });
    expect(card('someone-who-shares-nothing')).toBeNull();
  });

  it('CrewActivity has the battery-low icon', () => {
    expect(read('components/CrewActivity.tsx')).toContain("'battery-low'");
  });

  it('adds no raw fontSize', () => {
    expect(read('components/CrewActivity.tsx')).not.toMatch(/fontSize:/);
    expect(read('app/(tabs)/map.tsx')).not.toMatch(/fontSize:/);
  });
});
