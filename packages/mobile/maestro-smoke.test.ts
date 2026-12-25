// Source-level guards for the Maestro smoke flows: the authed phase must keep
// the controls that catch a broken session, and iOS must check what Android checks.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (name: string): string => readFileSync(join(__dirname, '.maestro', name), 'utf8');
const flows = [
  { name: 'ios', src: read('ios-smoke.yaml'), shotDir: 'screenshots/' },
  { name: 'android', src: read('android-smoke.yaml'), shotDir: '' },
];
const routes = read('smoke-routes.yaml');

// The wait that follows `openLink: festie://<route>`, up to the next openLink.
function section(src: string, route: string): string {
  const start = src.indexOf(`- openLink: "festie://${route}"`);
  expect(start, `${route} step exists`).toBeGreaterThan(-1);
  const next = src.indexOf('- openLink:', start + 1);
  return src.slice(start, next === -1 ? undefined : next);
}

describe.each(flows)('$name smoke', ({ src, shotDir }) => {
  it('runs the shared route tour with its own screenshot prefix', () => {
    expect(src).toMatch(new RegExp(`- runFlow:\\s+file: smoke-routes\\.yaml\\s+env:\\s+SHOT_DIR: "${shotDir}"`));
  });

  it('does not accept the non-admin empty state as a loaded admin home', () => {
    const admin = section(src, 'admin');
    expect(admin).not.toMatch(/text: "[^"]*Admins only[^"]*"/);
    expect(admin).toContain('- assertNotVisible: "Admins only"');
  });

  it('waits for content on cards and timeline', () => {
    // Cards no longer print "Must See" text, so both flows wait on the set card testID.
    expect(src).toContain('id: "set-card-.*"');
    expect(src).not.toContain('^Must See');
  });
});

describe('shared smoke routes', () => {
  it('does not wait on the Compass header title, which shows before any body state', () => {
    expect(section(routes, 'compass')).not.toMatch(/text: "(?:[^"|]*\|)*Compass(?:\|[^"]*)?"/);
  });

  it('waits for content on the map', () => {
    expect(routes).not.toContain('^Must See');
    expect(section(routes, 'map')).toMatch(/notVisible: "Loading map…"/);
  });

  it('requires the authed crew to load on crew-plan and crew-compare', () => {
    const plan = section(routes, 'crew-plan');
    expect(plan).toContain('visible: "Meet up"');
    expect(plan).not.toMatch(/No crew yet|Joining when/);
    expect(section(routes, 'crew-compare')).not.toMatch(/No crew yet|Joining when/);
  });
});

describe('guards on a state title', () => {
  // DisplayWords draws U+2005 between the words on Android. A guard with a plain space never matches there and always passes.
  it.each([
    ['android-smoke.yaml', 'Admins only'],
    ['store-android/map.yaml', "This festival isn't mapped yet."],
    ['store-android/wrap.yaml', "Couldn't load your Festival Wrap"],
  ])('%s fails on "%s" on both platforms', (flow, title) => {
    const guards = [...read(flow).matchAll(/^- assertNotVisible: "(.+)"$/gm)].map(([, text]) => new RegExp(`^(?:${text})$`));
    for (const drawn of [title, title.replace(/ /g, '\u2005')]) expect(guards.some((guard) => guard.test(drawn))).toBe(true);
  });
});
