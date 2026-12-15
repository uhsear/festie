// Source-level guard for design sweep round 3: text-field outlines use the
// border.input token (WCAG 1.4.11, 3:1), not the faint border.default/light.
import { read } from './read-source';

const FIELD_STYLES: Record<string, string[]> = {
  'components/TextField.tsx': ['input', 'row'],
  'app/(auth)/register.tsx': ['dobPressable'],
  'app/(auth)/complete-signup.tsx': ['dobPressable'],
  'components/admin/AdminFields.tsx': ['input'],
  'components/picks/styles.ts': ['searchRow'],
  'app/admin/artists.tsx': ['search'],
  'app/admin/audit.tsx': ['input'],
  'app/admin/crews.tsx': ['search'],
  'components/CrewRides.tsx': ['input'],
  'components/CrewMeetingPoints.tsx': ['input'],
  'components/RatingButtons.tsx': ['memoryInput'],
  'components/crew/MemberSafetySheet.tsx': ['input'],
};

describe('R3/R4 text-field outlines', () => {
  it.each(Object.entries(FIELD_STYLES))('%s outlines fields with border.input', (file, keys) => {
    const src = read(file);
    for (const key of keys) {
      const block = src.match(new RegExp(`\\n  ${key}: \\{[\\s\\S]*?\\n  \\},`))?.[0] ?? '';
      expect(block, `${file} ${key}`).toContain('borderColor: t.colors.border.input');
      expect(block, `${file} ${key}`).not.toMatch(/border\.(default|light)/);
    }
  });
});

describe('account sections use the shared TextField for their outline', () => {
  it.each([
    'AccountDisplayNameSection',
    'AccountPasswordSection',
    'AccountPaymentHandlesSection',
    'AccountDangerSection',
    'AccountEmailSection',
  ])('%s renders TextField, not a raw TextInput', (name) => {
    const src = read(`components/${name}.tsx`);
    expect(src).toContain('<TextField');
    expect(src).not.toMatch(/<TextInput\b/);
  });
});

describe('TextField row props', () => {
  it('pins leading, trailing and controlled secure entry in the bordered row', () => {
    const src = read('components/TextField.tsx').replace(/\s+/g, ' ');
    expect(src).toContain('secure?: boolean');
    expect(src).toContain('secureTextEntry={reveal ? !showPw : secure}');
    expect(src).toContain('const inRow = !!(reveal || leading || trailing)');
    expect(src).toContain('{leading ? <View style={styles.leading}>{leading}</View> : null} {input} {trailing}');
    expect(src).toContain('<View style={[styles.row, ...stateStyle, rowStyle]}>');
  });
});
