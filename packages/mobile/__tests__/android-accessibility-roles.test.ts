// React Native throws "Invalid accessibility role value" on Android for a role outside this list, and the whole
// app goes blank. TypeScript allows more roles than Android does, so only this scan catches one.
// Source: enum AccessibilityRole in react-native's ReactAccessibilityDelegate.kt.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ANDROID_ROLES = new Set(
  ('none button dropdownlist togglebutton link search image imagebutton keyboardkey text adjustable summary header alert ' +
    'checkbox combobox menu menubar menuitem progressbar radio radiogroup scrollbar spinbutton switch tab tabbar tablist ' +
    'timer list grid pager scrollview horizontalscrollview viewgroup webview drawerlayout slidingdrawer iconmenu toolbar').split(' '),
);
const root = join(__dirname, '..');

const sourceFiles = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return sourceFiles(rel);
    return /\.tsx$/.test(e.name) ? [rel] : [];
  });

/** Role literals: `accessibilityRole="x"`, and both results of `accessibilityRole={cond ? 'x' : 'y'}`. */
export function roleLiterals(src: string): string[] {
  return [...src.matchAll(/accessibilityRole=(?:"([a-z]+)"|\{([^}]*)\})/g)].flatMap((m) =>
    m[1] ? [m[1]] : [...m[2]!.matchAll(/[?:]\s*'([a-z]+)'/g)].map((r) => r[1]!),
  );
}

describe('accessibility roles', () => {
  it('reads plain and conditional roles', () => {
    expect(roleLiterals(`<View accessibilityRole="status" /><View accessibilityRole={mode === 'myday' ? 'button' : 'radio'} />`)).toEqual([
      'status',
      'button',
      'radio',
    ]);
  });

  it('uses only roles that Android accepts', () => {
    const files = ['app', 'components'].flatMap(sourceFiles);
    const found = files.flatMap((f) => roleLiterals(readFileSync(join(root, f), 'utf8')).map((role) => `${f}: ${role}`));
    expect(found.length).toBeGreaterThan(500);
    expect(found.filter((x) => !ANDROID_ROLES.has(x.split(': ')[1]!))).toEqual([]);
  });
});
