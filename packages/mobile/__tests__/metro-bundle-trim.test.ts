import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards the bundle trims in metro.config.js: each one is safe only while app code
// stays away from what the trim removes.
const root = join(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.expo', 'android', 'ios', 'shims', '__tests__']);

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(join(dir, entry.name));
    return /\.(ts|tsx|js|jsx)$/.test(entry.name) && !/\.test\.[jt]sx?$/.test(entry.name)
      ? [join(dir, entry.name)]
      : [];
  });

const files = sourceFiles(root)
  .filter((file) => !/[\\/](metro|babel|eslint)\.config\.js$|[\\/]vitest\.config\.ts$/.test(file))
  .map((file) => ({ name: relative(root, file).replace(/\\/g, '/'), text: readFileSync(file, 'utf8') }));

const offenders = (pattern: RegExp) => files.filter((f) => pattern.test(f.text)).map((f) => f.name);

describe('metro bundle trims', () => {
  it('scans the app sources', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('app code imports only Ionicons from @expo/vector-icons', () => {
    const named = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'@expo\/vector-icons'/g;
    const wrongImports: string[] = [];
    let total = 0;
    for (const f of files) {
      const mentions = f.text.split('@expo/vector-icons').length - 1;
      const imports = [...f.text.matchAll(named)];
      total += imports.length;
      const onlyIonicons = imports.every((m) => m[1]!.split(',').every((n) => n.trim() === 'Ionicons'));
      // A default, namespace, subpath or require() form would add a mention without a named import.
      if (mentions !== imports.length || !onlyIonicons) wrongImports.push(f.name);
    }
    expect(total).toBeGreaterThan(100);
    expect(wrongImports).toEqual([]);
  });

  it('app code does not use the react-native-svg CSS parser', () => {
    expect(offenders(/\b(SvgCss|SvgCssUri|SvgWithCss|SvgWithCssUri|LocalSvg|WithLocalSvg|inlineStyles)\b|react-native-svg\/css/)).toEqual([]);
  });

  it('QR codes carry no logo* prop (logoSVG loads react-native-svg/css LocalSvg) and no prop spread', () => {
    const qrFiles = files.filter((f) => f.text.includes('react-native-qrcode-svg'));
    expect(qrFiles.length).toBeGreaterThan(0);
    for (const f of qrFiles) {
      for (const tag of f.text.matchAll(/<QRCode\b[\s\S]*?\/>/g)) {
        expect(tag[0], f.name).not.toMatch(/\blogo\w*|\{\.\.\./);
      }
    }
  });

  describe('resolver', () => {
    const config = createRequire(__filename)('../metro.config.js') as {
      resolver: { resolveRequest: (ctx: object, name: string, platform: string) => unknown };
    };
    const resolve = (name: string, origin: string, platform = 'android') =>
      config.resolver.resolveRequest({ originModulePath: origin, resolveRequest: () => PASSED_THROUGH }, name, platform);
    const EMPTY = { type: 'empty' };
    const PASSED_THROUGH = { type: 'sourceFile', filePath: 'default' };
    const sentry = 'C:\\w\\node_modules\\.pnpm\\@sentry+browser@1\\node_modules\\@sentry\\browser\\build\\index.js';

    it('aliases @expo/vector-icons to the Ionicons-only shim on every platform', () => {
      for (const platform of ['android', 'ios', 'web']) {
        expect(resolve('@expo/vector-icons', '/app/x.tsx', platform)).toMatchObject({
          type: 'sourceFile',
          filePath: expect.stringMatching(/shims[\\/]ioniconsOnly\.js$/),
        });
      }
      expect(readFileSync(join(root, 'shims', 'ioniconsOnly.js'), 'utf8')).toMatch(/Ionicons/);
    });

    it('empties the unused dependencies on native, with Windows or POSIX origin paths', () => {
      const svg = 'C:\\w\\node_modules\\react-native-svg\\src\\css\\css.tsx';
      expect(resolve('css-tree', svg)).toEqual(EMPTY);
      expect(resolve('css-select', '/w/node_modules/react-native-svg/src/css/css.tsx', 'ios')).toEqual(EMPTY);
      expect(resolve('@sentry/replay', sentry)).toEqual(EMPTY);
      expect(resolve('@sentry/replay-canvas', sentry)).toEqual(EMPTY);
      expect(resolve('@sentry/feedback', sentry, 'ios')).toEqual(EMPTY);
      expect(resolve('./feedbackSync.js', sentry)).toEqual(EMPTY);
      expect(resolve('./integrations/mcp-server/index.js', 'C:\\w\\@sentry\\core\\build\\esm\\index.js')).toEqual(EMPTY);
    });

    it('leaves web bundles alone', () => {
      expect(resolve('@sentry/replay', sentry, 'web')).toBe(PASSED_THROUGH);
      expect(resolve('react-native', '/w/app/index.tsx')).toBe(PASSED_THROUGH);
    });
  });
});
