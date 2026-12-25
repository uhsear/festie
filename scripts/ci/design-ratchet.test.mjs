import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TARGETS, check, loadAllowlist, scan } from './design-ratchet.mjs';

function fakeRepo(name, files) {
  const repo = mkdtempSync(join(tmpdir(), 'ratchet-'));
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(repo, TARGETS[name].dir, rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, body);
  }
  return repo;
}

const CASES = {
  web: [
    ['hex', 'src/a.tsx', 'const c = "#ff00aa";'],
    ['rgb', 'src/a.tsx', 'const c = "rgba(1,2,3,.5)";'],
    ['text-px', 'src/a.tsx', 'const c = "text-[11px]";'],
    ['duration', 'src/a.tsx', 'const c = "duration-300";'],
    ['ease', 'src/a.tsx', 'const c = "ease-[ease]";'],
    ['hex', 'src/a.css', '.a { color: #fff; }'],
    ['raw-button', 'src/a.tsx', 'const e = <button type="button">Go</button>;'],
    ['button-class', 'src/a.tsx', 'const e = <Button className="min-h-11">Go</Button>;'],
    ['button-class', 'src/b.tsx', 'const e = <Button onClick={() => go()} className={cn("text-sm", x)}>Go</Button>;'],
    ['radius', 'src/a.tsx', 'const c = "rounded-t-2xl";'],
    ['button-class', 'src/c.tsx', 'const e = <Button className={`${x} rounded-xl`}>Go</Button>;'],
    ['button-class', 'src/d.tsx', "const e = <Button className={cn({ a: b }, 'rounded-xl')}>Go</Button>;"],
    ['button-class', 'src/e.tsx', 'const e = <Button className="h-14">Go</Button>;'],
    ['button-class', 'src/f.tsx', 'const e = <Button className="text-xl">Go</Button>;'],
    ['radius', 'src/b.tsx', 'const c = "rounded-[24px]";'],
    ['radius', 'src/c.tsx', 'const c = "rounded-s-lg";'],
    ['radius', 'src/d.tsx', 'const c = "rounded-(--radius-md)";'],
    ['radius', 'src/a.css', '.a { border-radius: 16px; }'],
    ['radius', 'src/b.css', '.a { border-top-left-radius: 0.5rem }'],
    ['capitals', 'src/a.tsx', 'const c = "uppercase";'],
    ['capitals', 'src/a.css', '.a { text-transform: uppercase; }'],
    ['fill', 'src/a.tsx', 'const c = "bg-accent-aqua";'],
    ['loop', 'src/a.css', '.a { animation: x 1s infinite; }'],
    ['loop', 'src/a.tsx', 'const c = "animate-pulse";'],
    ['loop', 'src/b.tsx', 'const c = "animate-[x_1s_linear_infinite]";'],
  ],
  server: [
    ['hex', 'routes/email-auth.ts', 'const c = "#ff00aa";'],
    ['rgb', 'lib/email.ts', 'const c = "rgba(1,2,3,.5)";'],
  ],
  brand: [
    ['old-mark', 'docs/a.md', 'The pin over tent mark.'],
    ['old-mark', 'docs/a.md', 'see docs/brand/festie-mark.svg'],
    ['old-mark', 'lib/a.ts', 'const g = "#080810";'],
  ],
  mobile: [
    ['hex', 'components/A.tsx', 'const c = "#ff00aa";'],
    ['rgb', 'components/A.tsx', 'const c = "rgba(1,2,3,.5)";'],
    ['rgb', 'lib/a.js', 'const c = "hsl(1, 2%, 3%)";'],
    ['fontSize', 'components/A.tsx', 'const s = { fontSize: 14 };'],
    ['fontFamily', 'components/A.tsx', 'const s = { fontFamily: "X" };'],
    ['ionicons-size', 'components/A.tsx', 'const e = <Ionicons name="x" size={20} />;'],
    ['duration-ms', 'components/A.tsx', 'withTiming(1, { duration: 200 });'],
    ['animated-true', 'components/A.tsx', 'ref.scrollTo({ y: 0, animated: true });'],
    ['raw-press', 'components/A.tsx', 'const e = <AppPressable onPress={go} />;'],
    ['raw-press', 'components/B.tsx', 'const e = <AnimatedPressable onPress={go} />;'],
    ['alert', 'components/A.tsx', 'Alert.alert("Leave?");'],
    ['capitals', 'components/A.tsx', "const s = { textTransform: 'uppercase' };"],
    ['fill', 'components/A.tsx', 'const s = { backgroundColor: t.colors.accent.coralStrong };'],
    ['radius', 'components/A.tsx', 'const s = { borderRadius: 16 };'],
    ['radius', 'components/B.tsx', 'const s = { borderRadius: t.radii.sm };'],
    ['radius', 'components/C.tsx', 'const s = { borderTopLeftRadius: 16 };'],
    ['loop', 'components/A.tsx', 'v.value = withRepeat(x, -1);'],
    ['title', 'components/A.tsx', "const s = { ...typeStyle('title') };"],
    ['title', 'components/B.tsx', 'const s = { ...typeStyle("title") };'],
    ['ionicons', 'components/A.tsx', 'const e = <Ionicons name="x" size={s} />;'],
  ],
};

test('only lib/ask.ts may call the system alert', () => {
  const repo = fakeRepo('mobile', { 'lib/ask.ts': 'Alert.alert(title);', 'lib/other.ts': 'Alert.alert(title);' });
  try {
    assert.deepEqual([...scan('mobile', repo).keys()], ['lib/other.ts|alert']);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('the kit files may draw their own button, press area and fill, and nothing else', () => {
  const web = fakeRepo('web', { 'src/components/ui/A.tsx': '<button className="bg-accent-aqua rounded-lg" />' });
  const mobile = fakeRepo('mobile', {
    'components/Button.tsx': '<Pressable style={{ backgroundColor: t.colors.accent.aqua, borderRadius: 4 }} />',
  });
  try {
    assert.deepEqual([...scan('web', web).keys()], ['src/components/ui/A.tsx|radius']);
    assert.deepEqual([...scan('mobile', mobile).keys()], ['components/Button.tsx|radius']);
  } finally {
    rmSync(web, { recursive: true, force: true });
    rmSync(mobile, { recursive: true, force: true });
  }
});

test('the corners 12, 20 and pill, a tint and a comment are not offenders', () => {
  const web = fakeRepo('web', { 'src/a.tsx': '// uppercase\nconst c = "rounded rounded-xl rounded-full bg-accent-aqua/15";' });
  const mobile = fakeRepo('mobile', {
    'components/A.tsx': 'const s = { borderRadius: t.radii.default, a: { borderRadius: t.radii.lg }, b: { borderRadius: t.radii.pill } };',
  });
  try {
    assert.equal(scan('web', web).size, 0);
    assert.equal(scan('mobile', mobile).size, 0);
  } finally {
    rmSync(web, { recursive: true, force: true });
    rmSync(mobile, { recursive: true, force: true });
  }
});

test('the same corners in CSS, and an icon inside a Button, are not offenders', () => {
  const web = fakeRepo('web', {
    'src/a.css': '.a { border-radius: 20px 20px 0 0; }\n.b { border-radius:50% }\n.c { border-bottom-left-radius: 12px; border-radius: 9999px !important; }',
    'src/a.tsx': 'const e = <Button icon={<Plus className="w-4 h-4" />}>Add</Button>;',
  });
  try {
    assert.equal(scan('web', web).size, 0);
  } finally {
    rmSync(web, { recursive: true, force: true });
  }
});

// Both ESLint configs exempt the allowlisted files from their colour and type rules. An entry of a count-only rule must not.
test('ESLint takes its exemptions only from the rules that its selectors cover', () => {
  for (const [name, covered] of [['web', "['hex', 'rgb', 'text-px']"], ['mobile', "['hex', 'fontSize', 'fontFamily', 'ionicons-size']"]]) {
    const config = readFileSync(new URL(`../../packages/${name}/eslint.config.js`, import.meta.url), 'utf8');
    assert.ok(config.includes(`.filter((e) => ${covered}.includes(e.rule))`), name);
  }
});

for (const [name, cases] of Object.entries(CASES)) {
  for (const [rule, file, body] of cases) {
    test(`${name}: a new ${rule} offender in ${file} fails`, () => {
      const repo = fakeRepo(name, { [file]: body });
      try {
        const problems = check(name, repo, { entries: [] });
        assert.ok(problems.some((p) => p.startsWith(`${file}|${rule}:`)), problems.join('\n'));
      } finally {
        rmSync(repo, { recursive: true, force: true });
      }
    });
  }

  test(`${name}: a count above the allowlist max fails, a count at the max passes`, () => {
    const [rule, file, body] = cases[0];
    const repo = fakeRepo(name, { [file]: `${body}\n${body}` });
    try {
      const entry = (max) => ({ entries: [{ file, rule, max, reason: 'test' }] });
      assert.equal(check(name, repo, entry(2)).length, 0);
      assert.equal(check(name, repo, entry(1)).length, 1);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test(`${name}: a count below the allowlist max fails, also with no offender left`, () => {
    const [rule, file, body] = cases[0];
    for (const [text, max] of [[body, 2], ['export {};', 1]]) {
      const repo = fakeRepo(name, { [file]: text });
      try {
        const problems = check(name, repo, { entries: [{ file, rule, max, reason: 'test' }] });
        assert.equal(problems.length, 1, problems.join('\n'));
        assert.ok(problems[0].startsWith(`${file}|${rule}:`) && problems[0].includes('--write'), problems[0]);
      } finally {
        rmSync(repo, { recursive: true, force: true });
      }
    }
  });

  test(`${name}: an entry without a reason fails`, () => {
    const repo = fakeRepo(name, { [cases[0][1]]: 'export {};' });
    try {
      for (const reason of [undefined, '', '  ']) {
        const problems = check(name, repo, { entries: [{ file: 'x.ts', rule: Object.keys(TARGETS[name].rules)[0], max: 1, reason }] });
        assert.ok(problems.some((p) => p.includes('no reason')));
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test(`${name}: the committed allowlist holds and every entry has a reason`, () => {
    assert.deepEqual(check(name), []);
    for (const e of loadAllowlist(name).entries) assert.ok(e.reason?.trim(), `${e.file}|${e.rule}`);
  });
}

test('mobile: token source and posters are exempt from raw values', () => {
  const repo = fakeRepo('mobile', {
    'hooks/useTokens.ts': 'const c = "#ff00aa"; const s = { fontSize: 1 };',
    'components/wrap/WrapCardPoster.tsx': 'const s = { fontFamily: "X" };',
  });
  try {
    assert.deepEqual(check('mobile', repo, { entries: [] }), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('mobile: hex, rgb() and hsl() count outside comments only', () => {
  const repo = fakeRepo('mobile', {
    'lib/a.ts': "a('#fff', '#12345678', 'rgb(0,0,0)', 'rgba(0,0,0,.5)', 'hsl(1,2%,3%)', 'hsla(1,2%,3%,.5)');",
    'lib/b.ts': "// #fff\n/* rgb(1,2,3) */ const x = 'https://a.b/#frag'; id: '#12'",
  });
  try {
    assert.deepEqual([...scan('mobile', repo)].sort(), [['lib/a.ts|hex', 2], ['lib/a.ts|rgb', 4]]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('mobile: only the token source and the schedule poster may hold raw colours', () => {
  const body = 'const c = ["#ff00aa", "rgba(1,2,3,.5)", "hsl(1,2%,3%)"];';
  const repo = fakeRepo('mobile', {
    'hooks/useTokens.ts': body,
    'components/ScheduleImagePoster.tsx': body,
    'components/LockscreenPoster.tsx': body,
    'components/wrap/WrapCardPoster.tsx': body,
  });
  try {
    assert.deepEqual([...scan('mobile', repo).keys()].sort(), [
      'components/LockscreenPoster.tsx|hex',
      'components/LockscreenPoster.tsx|rgb',
      'components/wrap/WrapCardPoster.tsx|hex',
      'components/wrap/WrapCardPoster.tsx|rgb',
    ]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('HTML entities and test files are not offenders', () => {
  const repo = fakeRepo('web', { 'src/a.tsx': 'const c = "&#8212;";', 'src/a.test.tsx': 'const c = "#ff00aa";' });
  try {
    assert.deepEqual(check('web', repo, { entries: [] }), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
