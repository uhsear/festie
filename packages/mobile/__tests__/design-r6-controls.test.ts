import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { read } from './read-source';

const norm = (file: string) => read(file).replace(/\s+/g, ' ');

describe('design sweep r6 mobile controls', () => {
  it('TextField carries the field logic and AuthField only wraps it', () => {
    expect(norm('components/TextField.tsx')).toContain('label?: string');
    expect(norm('components/TextField.tsx')).toContain('multiline && styles.multiline');
    expect(read('components/AuthField.tsx')).toContain('<TextField {...props} />');
    expect(read('components/CrewPolls.tsx')).not.toContain('<TextInput');
  });
  it('delete-account button is a shared danger Button that keeps its name while busy', () => {
    const src = norm('components/AccountDangerSection.tsx');
    expect(src).toContain('variant="danger" icon="trash" loading={submitting}');
    expect(src).toContain('const submitBlocked');
  });
  it('the danger-outline Button cannot be overridden by caller state and names itself while busy', () => {
    expect(existsSync(join(__dirname, '..', 'components/DangerOutlineButton.tsx'))).toBe(false);
    expect(norm('components/AccountPrivacySection.tsx')).toContain('<Button variant="dangerOutline"');
    expect(norm('components/AccountPublicScheduleSection.tsx')).toContain('<Button variant="dangerOutline"');
    const src = norm('components/Button.tsx');
    expect(src.indexOf('{...rest}')).toBeLessThan(src.indexOf('accessibilityRole="button"'));
    expect(src).toContain('loadingLabel ?? label');
    expect(src).toContain("dangerOutline: (s) => s.labelDangerOutline");
    // The old name draws the quiet pill with danger words, and no line.
    expect(src).toContain('dangerOutline: (s) => s.quiet');
    expect(src).toContain('labelDangerOutline: { color: t.colors.text.danger, }');
    expect(src).not.toContain('borderColor: t.colors.text.danger');
  });
  it('TouchableOpacity is linted', () => {
    expect(read('eslint.config.js')).toContain("importNames: ['TouchableOpacity']");
    expect(read('app/wrap.tsx')).not.toContain('TouchableOpacity');
  });
});
