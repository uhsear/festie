import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// R6-115: the marker tap selects the pursue target; the bar carries the detail the popup showed.
describe('peer popup removed, pursue bar carries the detail', () => {
  const src = read('components/OfflineMap.tsx');

  it('builds the heading, battery, low power and window detail for the pursued peer', () => {
    expect(src).toContain('pursuedPin.headingArrow');
    expect(src).toContain('pursuedPin.batteryLabel');
    expect(src).toContain('pursuedPin.lowPower');
    expect(src).toContain('pursuedPin.windowLabel');
  });

  it('shows the detail in the bar and reads it to a screen reader', () => {
    expect(src).toContain('{peerDetail}');
    expect(src).toContain('${peerDetail}');
  });

  it('the document no longer builds a popup', () => {
    const doc = read('lib/mapDocument.ts');
    expect(doc).not.toContain('setPopup');
    expect(doc).not.toContain('popupHtml');
  });
});
