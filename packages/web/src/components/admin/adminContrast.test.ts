import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// R3gaps-22/23: coral text on a coral tint is 3.9:1 in Stage, and glass-border fields are ~1.2:1.
const root = fileURLToPath(new URL('../../', import.meta.url));
const files = [
  'components/admin/adminStyles.ts',
  'components/admin/FestivalEditForm.tsx',
  'components/admin/AdminFestivals.tsx',
  'routes/manage.tsx',
  'components/admin/AdminUsers.tsx',
  'components/admin/MapNameInput.tsx',
  'components/features/PickConflicts.tsx',
  'components/admin/AdminCrews.tsx',
  'components/admin/AdminAudit.tsx',
  'components/admin/AdminOrganizations.tsx',
  'components/admin/MapZonesPanel.tsx',
  'components/admin/SetEditor.tsx',
  'components/admin/FestivalListRow.tsx',
  'components/ui/Badge.tsx',
  'components/admin/AdminDashboard.tsx',
  'components/admin/AdminUserDetail.tsx',
  'components/admin/AnnouncedNames.tsx',
  'components/admin/FestivalMapEditor.tsx',
  'components/admin/MapAmenitiesPanel.tsx',
  'components/admin/MapSiteplanPanel.tsx',
];
const read = (f: string) => readFileSync(root + f, 'utf8');

describe('admin contrast', () => {
  it.each(files)('%s: no text-accent-coral on a bg-accent-coral/N tint', (f) => {
    const offenders = read(f)
      .split('\n')
      .filter((l) => /bg-accent-coral\/\d+/.test(l) && /(?<![\w-])text-accent-coral(?![\w/-])/.test(l));
    expect(offenders).toEqual([]);
  });

  it('text fields use border-border-input, not border-glass-border', () => {
    const offenders = ['components/admin/adminStyles.ts', 'components/admin/MapNameInput.tsx', 'routes/manage.tsx']
      .flatMap((f) => read(f).split('\n').filter((l) => /(?:<(?:input|select|textarea)\b|INPUT_CLASS =)/.test(l) && l.includes('border-glass-border')));
    expect(offenders).toEqual([]);
    expect(read('components/admin/adminStyles.ts')).toContain('border-border-input');
    expect(read('components/admin/MapNameInput.tsx')).toContain('border-border-input');
  });

  // R4gaps-9: raw checkboxes drop the primitive's 24px box, 44px target and focus ring.
  it.each([
    'components/admin/AdminOrganizations.tsx',
    'components/admin/AdminUsers.tsx',
    'components/admin/AnnouncedNames.tsx',
    'components/admin/DayEditor.tsx',
    'components/admin/FestivalEditForm.tsx',
    'components/admin/FestivalListRow.tsx',
    'components/admin/LineupImport.tsx',
    'components/admin/LineupImportMap.tsx',
    'components/admin/SetEditor.tsx',
    'components/admin/SetTimeReleasePanel.tsx',
    'components/crew/SchedulePollComposer.tsx',
    'routes/friend-picks.tsx',
    'routes/register.tsx',
    'components/auth/DobTermsFields.tsx',
  ])('%s: uses ui/Checkbox, not a raw checkbox', (f) => {
    expect(read(f)).not.toMatch(/type=["']checkbox["']/);
  });

  // R4gaps-22: faint borders on form fields fail the 3:1 outline rule.
  it.each([
    'components/admin/AdminLayout.tsx',
    'components/admin/AdminCommandPalette.tsx',
    'components/admin/MapBasemapPanel.tsx',
    'components/admin/AnnouncedNames.tsx',
    'routes/caught.tsx',
    'components/account/NotificationSection.tsx',
    'components/admin/AdminAnalytics.tsx',
    'components/admin/AdminArtistSuggestions.tsx',
    'components/admin/AdminGrowth.tsx',
    'components/admin/AdminReports.tsx',
    'components/admin/AdminReviewQueue.tsx',
    'components/admin/ArchivedFestivalRow.tsx',
    'components/admin/ArtistMerge.tsx',
    'components/admin/ArtistSlotMatch.tsx',
    'components/admin/FestivalPickInsight.tsx',
    'components/admin/FestivalStats.tsx',
    'components/admin/FestivalStatusPanel.tsx',
    'components/admin/MapAmenitiesPanel.tsx',
    'components/admin/MapSiteplanPanel.tsx',
    'components/admin/PickDistribution.tsx',
    'components/admin/SetTimeReleasePanel.tsx',
    'components/admin/SpotifyCandidates.tsx',
    'components/admin/TopSets.tsx',
    'components/admin/AdminOrganizations.tsx',
    'components/admin/AdminOrganizationDetail.tsx',
    'components/admin/AdminCrews.tsx',
    'components/admin/AdminDashboard.tsx',
    'components/admin/FestivalListRow.tsx',
  ])('%s: select and input fields use border-border-input', (f) => {
    const offenders = read(f)
      .split('\n')
      .filter((l) => /<(?:input|select|textarea)\b|(?:FIELD|INPUT_CLASS) =/.test(l) && /border-glass-border|border-border(?![-\w])/.test(l));
    expect(offenders).toEqual([]);
  });
});
