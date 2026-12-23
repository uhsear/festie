// Source-level guards for the Find rows, faces and activity dates (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const photos = read('components/CrewPhotoLink.tsx');

describe('crew Find rows', () => {
  it('give Live location, Beacon and the album one 28 pt icon column', () => {
    for (const file of ['CrewLiveLocation', 'BeaconModal', 'CrewPhotoLink']) {
      const src = read(`components/${file}.tsx`);
      expect(src).toMatch(/rowIcon: \{[^}]*width: 28/);
      expect(src).toContain('<View style={styles.rowIcon} accessibilityElementsHidden');
    }
    expect(read('components/BeaconModal.tsx')).toContain('name="flashlight-outline" size={t.iconSize.md} color={t.colors.accent.aqua}');
  });

  it('draws the album row solid, saved or not', () => {
    expect(photos).not.toContain('dashed');
    expect(photos).toMatch(/card: \{[^}]*minHeight: 56[^}]*borderColor: t\.colors\.border\.default/);
  });

  it('passes the member photo to each face', () => {
    expect(read('components/crew/CrewFacesRow.tsx')).toContain('image={member ? memberAvatarUrl(member, FESTIE_ORIGIN) : undefined}');
  });

  it('shows and speaks the same activity date', () => {
    const src = read('components/CrewActivity.tsx');
    expect(src).toContain('const when = activityTimeLabel(Date.parse(it.created_at));');
    expect(src).toContain(', ${when}`}');
    expect(src).toContain('<Text style={styles.time}>{when}</Text>');
  });
});
