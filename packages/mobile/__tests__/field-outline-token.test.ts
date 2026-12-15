// Source-level guard for design sweep round 3: text-field outlines use the
// border.input token (WCAG 1.4.11, 3:1), not the faint border.default/light.
import { read } from './read-source';

const FIELD_STYLES: Record<string, string[]> = {
  'app/(auth)/login.tsx': ['input', 'passwordRow'],
  'app/(auth)/register.tsx': ['input', 'passwordRow', 'dobPressable'],
  'app/(auth)/forgot-password.tsx': ['input'],
  'app/(auth)/complete-signup.tsx': ['input', 'dobPressable'],
  'components/admin/AdminFields.tsx': ['input'],
  'components/CreateCrewForm.tsx': ['input'],
  'components/AccountDisplayNameSection.tsx': ['inputWrap'],
  'components/picks/styles.ts': ['searchRow'],
  'components/CrewPolls.tsx': ['input'],
  'components/CrewPacking.tsx': ['input'],
  'components/AccountPasswordSection.tsx': ['input'],
  'components/AccountPaymentHandlesSection.tsx': ['inputWrap'],
  'components/AccountDangerSection.tsx': ['input'],
  'components/AccountEmailSection.tsx': ['input'],
  'app/reset-password.tsx': ['input', 'passwordRow'],
  'app/caught.tsx': ['input'],
  'app/admin/artists.tsx': ['search'],
  'app/admin/audit.tsx': ['input'],
  'app/admin/crews.tsx': ['search'],
  'components/admin/ArtistMergePanel.tsx': ['input'],
  'components/CrewExpenses.tsx': ['input'],
  'components/CrewRides.tsx': ['input'],
  'components/CrewMeetingPoints.tsx': ['input'],
  'components/CrewHomeBase.tsx': ['input'],
  'components/CrewPhotoLink.tsx': ['input'],
  'components/CrewStatus.tsx': ['input', 'etaInput'],
  'components/CrewSwitcherSheet.tsx': ['input'],
  'components/RatingButtons.tsx': ['memoryInput'],
  'components/SetReportSheet.tsx': ['input'],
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
