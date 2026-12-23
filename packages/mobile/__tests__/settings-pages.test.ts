// Source-level guards for the More tab index and the settings pages it opens (mobile tests run without an RN renderer).
import { ACCOUNT_SECTIONS } from '@festie/shared/constants';
import { read } from './read-source';

const index = read('app/(tabs)/account.tsx');
const page = read('app/settings/[section].tsx');

/** The keys of a `const NAME ... = { key: value, ... };` map in a source file. */
const keysOf = (src: string, name: string) => {
  const start = src.indexOf(`const ${name}:`);
  const map = src.slice(start, src.indexOf('\n};', start));
  return [...map.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
};

describe('More tab index and settings pages', () => {
  const onIndex = ['signOut', 'danger'];
  const rows = ACCOUNT_SECTIONS.map((s) => s.id).filter((id) => !onIndex.includes(id));

  it('every section has a row, except the ones drawn on the index', () => {
    expect(keysOf(index, 'ROW_ICON')).toEqual(rows);
    expect(index).toContain('onPress={confirmLogout}');
    expect(index).toContain('<AccountDangerSection');
  });

  it('every row opens a page with a body, except Admin, which opens its own screen', () => {
    expect(keysOf(page, 'PAGES')).toEqual(rows.filter((id) => id !== 'admin'));
    expect(index).toContain("id === 'admin' ? '/admin'");
    expect(page).toContain('if (!section || !PAGES[section.id]) return <TabsRedirect href="/(tabs)/account" />;');
  });

  it('a signed-out visitor sees no settings page', () => {
    expect(page).toContain('if (!user) return null;');
  });

  it('the index has no sideways chip row, and a second tap on the tab goes back to the top', () => {
    expect(index).not.toMatch(/<ScrollView[^>]*\bhorizontal\b/);
    expect(index).toContain('useScrollToTop(scrollRef)');
  });

  it('a page is titled with its section label in the native header', () => {
    expect(page).toContain('options={{ headerShown: true, title: section.label }}');
  });

  it('switches on a page use AppSwitch', () => {
    expect(page).not.toMatch(/<Switch\b/);
  });
});
