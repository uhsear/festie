import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards for design sweep round 5, mobile admin core (no RN renderer in mobile vitest).

const admin = (name: string) => read(`app/admin/${name}.tsx`);

describe('admin core r5', () => {
  it('ConfirmDialog has a busy state that disables both buttons', () => {
    const src = read('components/admin/ConfirmDialog.tsx');
    expect(src).toContain('busy?: boolean');
    expect(src).toContain("busy ? 'Working…' : confirmLabel");
    expect(src.match(/disabled=\{busy\}/g)).toHaveLength(2);
    expect(src).toContain('onClose={busy ? noop : onCancel}');
  });
  it.each(['users', 'crews', 'reports', 'organization-detail', 'index'])('%s keeps its confirm dialog open while busy', (name) => {
    const src = admin(name);
    expect(src).not.toMatch(/visible=\{[^}]*&& !(busy|archiving)\}/);
    expect(src).toMatch(/busy=\{(busy|archiving)\}/);
  });
  it('the shared banner centres, dismisses and auto-clears a success notice', () => {
    const src = read('components/admin/NoticeBanner.tsx');
    expect(src).toContain("alignSelf: 'center'");
    expect(src).toContain('NOTICE_AUTO_DISMISS_MS');
    expect(src).toContain('accessibilityLabel="Dismiss notice"');
  });
  it('the notice hook skips the iOS-style announce on Android', () => {
    expect(read('components/admin/useNoticeScroll.ts')).toContain("Platform.OS !== 'android'");
  });
  it('home caps the festival list and shows loading and error states for archived', () => {
    const src = admin('index');
    expect(src).toContain('festivals.slice(0, FESTIVAL_ROWS)');
    expect(src).toContain('Show all (${festivals.length})');
    expect(src).toContain("archivedState === 'loading'");
    expect(src).toContain("archivedState === 'error'");
    expect(src).toContain('showArchived ? loadArchived() : null');
    expect(src).toContain('<Text style={styles.rowTitle}>{f.name}</Text>');
  });
  it.each(['index', 'users'])('%s uses AppPressable for the Android ripple and hints in select mode', (name) => {
    const src = admin(name);
    expect(src).toContain("import AppPressable from '../../components/AppPressable'");
    expect(src).not.toContain('TouchableOpacity');
    expect(src).toMatch(/selectMode \? \(?\s*<Text style=\{styles\.rowHint\}>Tap /);
  });
  it('users expander points down when collapsed', () => {
    expect(admin('users')).toContain("expanded ? 'chevron-up' : 'chevron-down'");
  });
  it('selection bar count is a live region', () => {
    const src = read('components/admin/SelectionBar.tsx');
    expect(src).toContain('accessibilityLiveRegion="polite"');
    expect(src).toContain('announceForAccessibility');
  });
  it('UserPicker maps errors, announces them, shows searching and the cap', () => {
    const src = read('components/admin/UserPicker.tsx');
    expect(src).not.toContain('err.message');
    expect(src).toContain('mapErrorToUserMessage(err');
    expect(src).toContain('accessibilityRole="alert"');
    expect(src).toContain('Searching…');
    expect(src).toContain('Type more to narrow.');
  });
  it('PickInsight shows export errors inline, not in an Alert', () => {
    const src = read('components/admin/PickInsight.tsx');
    expect(src).not.toContain('Alert');
    expect(src).toContain('accessibilityRole="alert"');
  });
  it('reports names its action', () => {
    expect(admin('reports')).toContain('label="Mark as actioned"');
    expect(admin('reports')).not.toContain('Take action');
  });
  it('ArtistMergePanel maps the merge error', () => {
    const src = read('components/admin/ArtistMergePanel.tsx');
    expect(src).not.toContain('err.message');
    expect(src).toContain("mapErrorToUserMessage(err, \"Couldn't merge these artists. Try again.\")");
  });
});
