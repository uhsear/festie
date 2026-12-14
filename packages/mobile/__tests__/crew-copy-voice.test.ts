import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew copy voice', () => {
  it('writes Home Base in title case in labels and hints', () => {
    expect(read('components/CrewHomeBase.tsx')).not.toMatch(/Home base|crew home base/);
    expect(read('components/CrewPolls.tsx')).not.toContain('or home base');
  });

  it("uses Couldn't, not Could not, in crew alert titles", () => {
    expect(read('components/CrewSos.tsx')).not.toContain('Could not clear SOS');
  });
});
