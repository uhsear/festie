import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { colors } from '@festie/shared/tokens';
import { read } from './read-source';


describe('t41 native config source guards', () => {
  const raw = read('app.json');
  const expo = JSON.parse(raw).expo;

  it('app.json declares version 1.7.0 and the /join app link', () => {
    // runtimeVersion follows this version, so OTAs reach only 1.7.0 builds.
    expect(expo.version).toBe('1.7.0');
    const prefixes = expo.android.intentFilters[0].data.map((d: { pathPrefix: string }) => d.pathPrefix);
    expect(prefixes).toEqual(expect.arrayContaining(['/set', '/reset-password', '/join', '/crew']));
  });
  it('claims /f/ and /discord/ with a trailing slash, so /f never matches /friend-picks', () => {
    const prefixes = expo.android.intentFilters[0].data.map((d: { pathPrefix: string }) => d.pathPrefix);
    expect(prefixes).toEqual(expect.arrayContaining(['/f/', '/discord/']));
    expect(prefixes).not.toContain('/f');
    expect(prefixes).not.toContain('/discord');
  });
  it('only the GitHub Android build names an update channel itself, because EAS Build sets its own', () => {
    const build = createRequire(import.meta.url)(join(process.cwd(), 'app.config.js'));
    vi.stubEnv('ANDROID_GH_SIGNING', '1');
    expect(build({ config: expo }).updates).toEqual({ url: expo.updates.url, requestHeaders: { 'expo-channel-name': 'production' } });
    vi.stubEnv('ANDROID_GH_SIGNING', undefined);
    expect(build({ config: expo }).updates).toEqual({ url: expo.updates.url });
    vi.unstubAllEnvs();
  });
  it('ships iPhone only: ios.supportsTablet is false', () => {
    expect(expo.ios.supportsTablet).toBe(false);
  });
  it('expo-location plugin enables background location', () => {
    const entry = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-location');
    expect(entry[1]).toMatchObject({
      isIosBackgroundLocationEnabled: true,
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    });
    expect(raw).not.toContain('Only used while the app is open');
  });
  it('package.json declares the new native modules', () => {
    const deps = JSON.parse(read('package.json')).dependencies;
    for (const name of ['expo-task-manager', 'expo-keep-awake', 'expo-brightness']) {
      expect(deps).toHaveProperty(name);
    }
  });
  it('index.js loads bootstrap, then backgroundShare, then the router entry', () => {
    const src = read('index.js');
    const a = src.indexOf("'./bootstrap'");
    const b = src.indexOf("'./lib/backgroundShare'");
    const c = src.indexOf("'expo-router/entry'");
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });
  it('new native modules are never statically imported, so 1.4.0 binaries still launch', () => {
    const banned = ['expo-task-manager', 'expo-keep-awake', 'expo-brightness'];
    for (const file of ['index.js', 'lib/backgroundShare.ts', 'components/BeaconModal.tsx']) {
      const src = read(file);
      for (const name of banned) {
        expect(src, `${file} imports ${name}`).not.toMatch(
          new RegExp(String.raw`^\s*import\s+(?!type\b)(?:[^'";]*\sfrom\s+)?['"]${name}['"]`, 'm'),
        );
      }
    }
    expect(read('lib/backgroundShare.ts')).toContain("requireOptionalNativeModule('ExpoTaskManager')");
    const beacon = read('components/BeaconModal.tsx');
    expect(beacon).toContain("requireOptionalNativeModule('ExpoKeepAwake')");
    expect(beacon).toContain("requireOptionalNativeModule('ExpoBrightness')");
  });
  it('backgroundShare defines the task and imports only declared deps', () => {
    const src = read('lib/backgroundShare.ts');
    expect(src).toContain('TaskManager.defineTask');
    const pkg = JSON.parse(read('package.json'));
    const declared = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
    const specs = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) {
      expect(s === 'react-native' || s.startsWith('@festie/shared') || declared.has(s), s).toBe(true);
    }
  });

  it('expo-notifications accent is the aqua token and the icon is RGBA', () => {
    const entry = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-notifications');
    expect(entry[1].color).toBe(colors.accent.aqua);
    const png = readFileSync(join(__dirname, '..', entry[1].icon));
    expect(png.readUInt8(25)).toBe(6); // colour type 6 = RGBA, so the system can tint it by alpha
  });

  it('ios icon declares light, dark and tinted files that exist and are 1024 px', () => {
    expect(Object.keys(expo.ios.icon).sort()).toEqual(['dark', 'light', 'tinted']);
    expect(expo.icon).toBe(expo.ios.icon.light);
    for (const rel of Object.values(expo.ios.icon) as string[]) {
      const png = readFileSync(join(__dirname, '..', rel));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 1024]);
    }
  });
});
