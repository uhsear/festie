import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// DESIGN.md: a disabled filled button takes bg.disabled with a text.disabled label, never a lower opacity.
const FILLED: [string, string, string][] = [
  ['app/admin/festival-announcements.tsx', 'primaryBtnDisabled', 'primaryBtnTextDisabled'],
  ['components/admin/PromptDialog.tsx', 'disabled', 'disabledLabel'],
  ['components/admin/ReauthDialog.tsx', 'confirmDisabled', 'confirmDisabledLabel'],
  ['components/admin/ConfirmDialog.tsx', 'busy', 'busyLabel'],
  ['components/admin/UserPicker.tsx', 'addDisabled', 'addDisabledLabel'],
  ['components/admin/ArtistMergePanel.tsx', 'dangerBtnDisabled', 'dangerBtnTextDisabled'],
  ['components/admin/festival-edit/AnnouncedNamesSection.tsx', 'disabled', 'disabledText'],
  ['components/admin/festival-map/styles.ts', 'zoneBtnPrimaryDisabled', 'zoneBtnPrimaryTextDisabled'],
];

const rule = (src: string, key: string) => src.match(new RegExp(`\\n\\s+${key}: \\{([^}]*)\\}`))?.[1]?.trim().replace(/,$/, '');

describe('disabled filled buttons', () => {
  it.each(FILLED)('%s uses the disabled token pair', (file, fill, label) => {
    const src = read(file);
    expect(rule(src, fill)).toBe('backgroundColor: t.colors.bg.disabled');
    expect(rule(src, label)).toBe('color: t.colors.text.disabled');
    expect(src).toContain(file.endsWith('styles.ts') ? label : `styles.${label}`);
  });

  it.each(['SitePlanSection', 'ZonesSection'])('%s applies the pair to its filled map button', (name) => {
    const src = read(`components/admin/festival-map/${name}.tsx`);
    expect(src).toContain('styles.zoneBtnPrimaryDisabled');
    expect(src).toContain('styles.zoneBtnPrimaryTextDisabled');
  });
});
