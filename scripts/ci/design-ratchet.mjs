// Design drift ratchet (DP-12). Counts today's design-token offenders per file and rule.
// The check fails when a count differs from its allowlist max (higher or lower), when a file
// gains an offender that has no allowlist entry, or when an entry has no reason. A change that
// removes offenders runs --write, so the freed room cannot be used again.
// Hex and rgb entries are the exception: they end as a named exception list, not at zero.
//
//   node scripts/ci/design-ratchet.mjs <web|mobile|server|brand|all>           check
//   node scripts/ci/design-ratchet.mjs <web|mobile|server|brand|all> --write   set every max to today's count
//
// ESLint (packages/*/eslint.config.js) gives instant feedback on files outside the allowlist.
// This check is the count guard, so it also covers CSS and the allowlisted files.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const HEX = /(?<![&\w])#[0-9a-fA-F]{3,8}\b/g;

// shortcut: comment stripping is regex-based and ignores `//` inside strings that follow whitespace; upgrade to a tokenizer if that ever miscounts.
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

// The phone parts that may hold a press area or a filled ground of their own. On the web these are src/components/ui.
const PHONE_KIT =
  /^components\/(AppPressable|Button|Checkbox|ChoiceChip|CountBadge|DialogShell|IconButton|Notice|PressableScale|Radio|Row|SegmentedControl|SheetShell|SosControl|Toaster)\.tsx$/;

export const TARGETS = {
  web: {
    dir: 'packages/web',
    allowlist: 'packages/web/design-ratchet.allowlist.json',
    exts: ['.ts', '.tsx', '.css'],
    skipDirs: ['node_modules', 'dist', '__tests__'],
    skipFile: (name) => /\.(test|spec|stories)\.[tj]sx?$/.test(name) || name === 'theme.generated.css',
    roots: ['src'],
    // The parts themselves draw the button and its fill.
    exempt: (file, rule) => ['raw-button', 'fill'].includes(rule) && file.startsWith('src/components/ui/'),
    rules: {
      hex: { re: HEX, seed: 'Offender today. DP-28 tokenises it or names a reason to keep it.' },
      rgb: { re: /\brgba?\(/g, seed: 'Offender today. DP-28 tokenises it or names a reason to keep it.' },
      // The common look: one button, three corners (12, 20, pill), no capitals, one filled button per view, nothing moves at rest.
      'raw-button': {
        re: /<button\b/g,
        codeOnly: true,
        seed: 'Offender today. A part of src/components/ui replaces it, then the entry is deleted.',
      },
      // `=>` is matched first, so an arrow function before className does not end the tag, and `{...}` is matched whole,
      // so a template literal or an object does not end className. Heights start at 9: an icon in the tag is smaller.
      'button-class': {
        re: /<Button\b(?:=>|[^>])*?className=(?:"[^"]*|\{(?:\{[^{}]*\}|[^}])*?)(?:\btext-(?:xs|sm|base|lg|[2-9]?xl|\[)|\bborder|\brounded|!?\bp[xy]-|min-h-|\bh-(?:9|1\d|\[))/gs,
        codeOnly: true,
        seed: 'Offender today. The size and variant of Button replace the class, then the entry is deleted.',
      },
      // A class with a side or a corner counts too. In CSS every value counts that is not 0, 12, 20, a circle or a pill.
      radius: {
        re: /\brounded(?:-[trblse]{1,2})?-(?:xs|sm|md|lg|2xl|3xl|\[|\()|\bborder(?:-[a-z]+)*-radius:(?!\s*(?:(?:0|12px|20px|50%|9999px|inherit)\s*)+[;}!'"`])/g,
        codeOnly: true,
        seed: 'Offender today. Corner 12 is rounded, 20 is rounded-xl and a pill is rounded-full; then the entry is deleted.',
      },
      capitals: {
        re: /\buppercase\b|text-transform:\s*uppercase|tracking-wide/g,
        codeOnly: true,
        seed: 'Offender today. A label is 14/600 in sentence case (sectionHeading), then the entry is deleted.',
      },
      fill: {
        re: /\bbg-accent-(?:aqua|coral-strong)\b(?!\/)/g,
        codeOnly: true,
        seed: 'Offender today. Button, CountBadge or bg-bg-chosen replaces the fill, then the entry is deleted.',
      },
      loop: {
        re: /(?:\b|_)infinite\b|animate-(?:pulse|ping|bounce|spin)\b/g,
        codeOnly: true,
        seed: 'Offender today. Only a spinner, a skeleton and the waving flag may repeat; else the entry is deleted.',
      },
      'text-px': { re: /\btext-\[\d/g, seed: 'Offender today. TK-19 removes it, then the entry is deleted.' },
      duration: { re: /\bduration-(\d|\[)/g, seed: 'Offender today. DP-47 moves it to a motion token, then the entry is deleted.' },
      ease: { re: /\bease-\[ease/g, seed: 'Offender today. DP-47 moves it to a motion token, then the entry is deleted.' },
    },
  },
  // Server-rendered HTML that lives inside a route or mail module. Static pages are covered by tests/static-pages.test.ts.
  server: {
    dir: '.',
    allowlist: 'scripts/ci/design-ratchet.server.allowlist.json',
    files: ['routes/email-auth.ts', 'lib/email.ts'],
    rules: {
      hex: { re: HEX, seed: 'Offender today. Take the value from lib/design-css.ts instead.' },
      rgb: { re: /\brgba?\(/g, seed: 'Offender today. Take the value from lib/design-css.ts instead.' },
    },
  },
  // DP-82: nothing may name the retired pin-over-tent mark, its master files or its #080810 ground.
  brand: {
    dir: '.',
    allowlist: 'scripts/ci/design-ratchet.brand.allowlist.json',
    exts: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.md', '.json', '.css', '.html', '.svg'],
    skipDirs: ['node_modules', 'dist', '.expo', 'android', 'ios', 'coverage'],
    skipFile: (name) => /^design-ratchet(\..+)?\.(mjs|json)$/.test(name),
    roots: ['docs', 'packages', 'lib', 'public', 'routes', 'scripts', 'tests'],
    rules: {
      'old-mark': {
        re: /pin.?over.?tent|festie-mark(-daylight)?\.svg|festie-favicon(-daylight)?\.svg|festie-lockup\.(svg|png)|080810/gi,
        seed: 'Offender today. Use the flag mark from docs/brand and packages/shared/src/brand instead.',
      },
    },
  },
  mobile: {
    dir: 'packages/mobile',
    allowlist: 'packages/mobile/design-ratchet.allowlist.json',
    exts: ['.ts', '.tsx', '.js', '.jsx'],
    skipDirs: ['node_modules', '__tests__', 'vendor', 'android', 'ios', 'maestro', 'scripts', 'assets', '.expo', 'dist'],
    skipFile: (name) => /\.test\.[tj]sx?$/.test(name),
    // The token source may hold raw values. So may the fixed-artwork schedule poster (colours), and
    // every poster's type, which sits on its own artboard.
    exempt: (file, rule) =>
      (['hex', 'rgb'].includes(rule) && (file === 'hooks/useTokens.ts' || file === 'components/ScheduleImagePoster.tsx')) ||
      (['fontSize', 'fontFamily'].includes(rule) && (file === 'hooks/useTokens.ts' || /Poster\.tsx$/.test(file))) ||
      // `ask` hands a question to the system when no host is there to draw it.
      (rule === 'alert' && file === 'lib/ask.ts') ||
      (['raw-press', 'fill'].includes(rule) && PHONE_KIT.test(file)),
    rules: {
      // codeOnly: a colour quoted in a comment is not an offender.
      hex: { re: HEX, codeOnly: true, seed: 'Offender today. DP-29 tokenises it or names a reason to keep it.' },
      rgb: {
        re: /\b(?:rgba?|hsla?)\(/g,
        codeOnly: true,
        seed: 'Offender today. Use a token from @festie/shared/tokens instead of rgb() or hsl().',
      },
      fontSize: { re: /\bfontSize\s*:/g, seed: 'Offender today. DP-25 moves it to typeStyle(), then the entry is deleted.' },
      fontFamily: { re: /\bfontFamily\s*:/g, seed: 'Offender today. DP-25 moves it to typeStyle(), then the entry is deleted.' },
      'ionicons-size': {
        re: /<Ionicons\b[^>]*?\bsize=\{\s*\d/gs,
        seed: 'Offender today. TK-21 moves it to an icon size token, then the entry is deleted.',
      },
      'duration-ms': {
        re: /\bduration:\s*[1-9]|\bwithDelay\(\s*\d|\.(delay|duration)\(\s*\d/g,
        seed: 'Offender today. DP-47 moves it to a motion token, then the entry is deleted.',
      },
      'animated-true': { re: /\banimated:\s*true/g, seed: 'Offender today. DP-49 honours reduced motion, then the entry is deleted.' },
      // The common look, the same rules as on the web.
      'raw-press': {
        re: /<[\w.]*(?:Pressable|Touchable(?:Opacity|Highlight|WithoutFeedback))\b/g,
        codeOnly: true,
        seed: 'Offender today. Button, IconButton, ChoiceChip or Row replaces it, then the entry is deleted.',
      },
      alert: {
        re: /\bAlert\.alert\(/g,
        codeOnly: true,
        seed: 'Offender today. A question on DialogShell replaces the system alert, then the entry is deleted.',
      },
      capitals: {
        re: /textTransform:\s*['"]uppercase['"]/g,
        codeOnly: true,
        seed: 'Offender today. A label is 14/600 in sentence case, then the entry is deleted.',
      },
      fill: {
        re: /backgroundColor:\s*[\w.]*accent\.(?:aqua|coralStrong)\b/g,
        codeOnly: true,
        seed: 'Offender today. Button, CountBadge or bg.chosen replaces the fill, then the entry is deleted.',
      },
      radius: {
        re: /border(?:Top|Bottom|Left|Right|Start|End)*Radius:\s*(?:\d+|[\w.]*radii\.(?:xs|sm|md)\b)/g,
        codeOnly: true,
        seed: 'Offender today. radii.default, radii.lg or radii.pill replaces it, then the entry is deleted.',
      },
      loop: {
        re: /withRepeat\(|Animated\.loop\(/g,
        codeOnly: true,
        seed: 'Offender today. Only a spinner, a skeleton and the waving flag may repeat; else the entry is deleted.',
      },
      title: {
        re: /typeStyle\(\s*['"]title['"]/g,
        codeOnly: true,
        seed: "Offender today. typeStyle('display-sm') replaces the old title role, then the entry is deleted.",
      },
      ionicons: {
        re: /<Ionicons\b/g,
        codeOnly: true,
        seed: 'Offender today. A Festie sign replaces it, then the entry is deleted.',
      },
    },
  },
};

function* walk(abs, target) {
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const full = join(abs, entry.name);
    if (entry.isDirectory()) {
      if (!target.skipDirs.includes(entry.name)) yield* walk(full, target);
    } else if (target.exts.some((ext) => entry.name.endsWith(ext)) && !target.skipFile(entry.name)) {
      yield full;
    }
  }
}

/** Returns Map<"file|rule", count>; file paths are relative to the package, with forward slashes. */
export function scan(name, repo = REPO) {
  const target = TARGETS[name];
  const pkg = join(repo, target.dir);
  const counts = new Map();
  const paths = target.files
    ? [target.files.map((f) => join(pkg, f)).filter(existsSync)]
    : (target.roots ?? ['']).filter((root) => existsSync(join(pkg, root))).map((root) => walk(join(pkg, root), target));
  for (const group of paths) {
    for (const abs of group) {
      const file = relative(pkg, abs).split('\\').join('/');
      const text = readFileSync(abs, 'utf8');
      for (const [rule, { re, codeOnly }] of Object.entries(target.rules)) {
        if (target.exempt?.(file, rule)) continue;
        const n = ((codeOnly ? stripComments(text) : text).match(re) ?? []).length;
        if (n > 0) counts.set(`${file}|${rule}`, n);
      }
    }
  }
  return counts;
}

export function loadAllowlist(name, repo = REPO) {
  return JSON.parse(readFileSync(join(repo, TARGETS[name].allowlist), 'utf8'));
}

/** Returns a list of problem strings. An empty list means the ratchet holds. */
export function check(name, repo = REPO, allowlist = loadAllowlist(name, repo)) {
  const rules = TARGETS[name].rules;
  const problems = [];
  const allowed = new Map();
  for (const e of allowlist.entries) {
    const key = `${e.file}|${e.rule}`;
    if (!rules[e.rule]) problems.push(`${key}: unknown rule`);
    if (typeof e.reason !== 'string' || e.reason.trim() === '') problems.push(`${key}: allowlist entry has no reason`);
    if (!Number.isInteger(e.max) || e.max < 1) problems.push(`${key}: max must be a positive integer`);
    allowed.set(key, e.max);
  }
  const counts = scan(name, repo);
  for (const [key, count] of counts) {
    const max = allowed.get(key);
    if (max === undefined) problems.push(`${key}: ${count} new offender(s), not in the allowlist. Use a token or a shared part instead.`);
    else if (count > max) problems.push(`${key}: ${count} offenders, allowlist max is ${max}. Use a token or a shared part instead.`);
  }
  for (const [key, max] of allowed) {
    const count = counts.get(key) ?? 0;
    if (count < max) {
      problems.push(`${key}: ${count} offenders, allowlist max is ${max}. Run \`node scripts/ci/design-ratchet.mjs ${name} --write\` to lower it.`);
    }
  }
  return problems;
}

/** Sets every max to today's count. Keeps existing reasons; drops entries that reached zero. */
export function write(name, repo = REPO) {
  const target = TARGETS[name];
  const old = new Map(loadAllowlist(name, repo).entries.map((e) => [`${e.file}|${e.rule}`, e.reason]));
  const entries = [...scan(name, repo)]
    .map(([key, max]) => {
      const [file, rule] = key.split('|');
      return { file, rule, max, reason: old.get(key) ?? target.rules[rule].seed };
    })
    .sort((a, b) => a.file.localeCompare(b.file) || a.rule.localeCompare(b.rule));
  writeFileSync(join(repo, target.allowlist), `${JSON.stringify({ entries }, null, 2)}\n`);
  return entries.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [which, flag] = process.argv.slice(2);
  const names = which === 'all' ? Object.keys(TARGETS) : [which];
  if (!names.every((n) => TARGETS[n])) {
    console.error('Usage: node scripts/ci/design-ratchet.mjs <web|mobile|server|brand|all> [--write]');
    process.exit(2);
  }
  let failed = false;
  for (const name of names) {
    if (flag === '--write') {
      console.log(`${name}: wrote ${write(name)} allowlist entries`);
      continue;
    }
    const problems = check(name);
    for (const p of problems) console.error(`design-ratchet ${name}: ${p}`);
    if (problems.length) failed = true;
    else console.log(`design-ratchet ${name}: ok`);
  }
  process.exit(failed ? 1 : 0);
}
