// Source-level guards for the Maestro smoke flows: the authed phase must keep
// the controls that catch a broken session, and iOS must check what Android checks.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUTH_COPY, PROVIDER_COPY } from '@festie/shared/constants';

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

describe('sign-in and join steps', () => {
  const signIns = readdirSync(join(__dirname, '.maestro'), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.yaml'))
    // Each part starts after a typed name and ends where the flow waits for the form to go.
    .flatMap((name) => read(name).split(/inputText: ["']?\$\{\w*USERNAME\w*\}/).slice(1).map((form) => ({ name, form: form.slice(0, form.indexOf('notVisible')) })));

  it('finds the flows that sign in', () => {
    expect(signIns.length).toBeGreaterThanOrEqual(10);
  });

  // The switch above the form also reads "Sign in" and comes first.
  it.each(signIns)('$name taps the sign-in button by its id', ({ form }) => {
    expect(form).toContain('id: "login-submit-button"');
    expect(form).not.toMatch(/(?:tapOn|text): ["']\^?Sign in\$?["']/i);
  });

  // The title can be scrolled away while the keyboard is up. "or" stands above the fields.
  it.each(signIns)('$name never taps the title to close the keyboard', ({ form }) => {
    expect(form).not.toMatch(/tapOn:\s*(?:text: )?["']Sign in to your account/);
  });

  // After a failed sign-in the title can be out of view as well, so only a field that goes proves the sign-in.
  it('every flow waits for the username field to go, not for the title', () => {
    for (const { name } of signIns) expect(read(name), name).not.toMatch(/extendedWaitUntil:\s+notVisible: ["']Sign in to your account/);
  });

  it('the iOS flows close the keyboard with a tap on the plain "or", twice each', () => {
    for (const name of ['ios-smoke.yaml', 'qa/ios-design-sweep.yaml', 'store-shots-login.yaml']) {
      expect(read(name).match(new RegExp(`- tapOn:\\s+text: "${PROVIDER_COPY.divider}"\\n`, 'g')), name).toHaveLength(2);
    }
  });

  it('the ids are on the buttons, and the crew name in the join button does not matter', () => {
    const app = (path: string) => readFileSync(join(__dirname, 'app', path), 'utf8');
    expect(app('(auth)/login.tsx')).toMatch(/label=\{AUTH_COPY\.signIn\}\s+testID="login-submit-button"/);
    expect(app('join/[code].tsx')).toMatch(/'Join crew'\}\s+testID="join-crew-button"/);
    expect(read('crew-invite.yaml').match(/id: "join-crew-button"/g)).toHaveLength(2);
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

describe('waits for a drawn title', () => {
  it.each(['android-smoke.yaml', 'android-smoke-guest.yaml'])('%s finds the reset screen with the word gap of Android', (flow) => {
    const wait = new RegExp(`^(?:${section(read(flow), 'forgot-password').match(/visible: "(.+)"/)?.[1]})$`);
    expect(wait.test(AUTH_COPY.resetTitle.replace(/ /g, '\u2005'))).toBe(true);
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
