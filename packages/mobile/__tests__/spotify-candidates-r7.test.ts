import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('mobile Spotify link picker (R5-229, R6-226)', () => {
  const panel = read('components/admin/SpotifyCandidatesPanel.tsx');
  const screen = read('app/admin/festival-links.tsx');

  it('opens from "Find Spotify links" on the festival artists screen and reloads after apply', () => {
    expect(screen).not.toContain('Find Spotify links on the web.');
    expect(screen).toContain('<SpotifyCandidatesPanel');
    expect(screen).toContain('onPress={() => setPicking(true)}');
    expect(screen).toContain('onApplied={() => void load()}');
  });

  it('searches on open, selects one candidate per artist and lets the editor skip', () => {
    expect(panel).toContain('findSpotifyCandidates(festivalId');
    expect(panel).toContain('accessibilityRole="radio"');
    expect(panel).toContain('None of these');
    expect(panel).toContain('skip.current.add(row.artist.id)');
  });

  it('opens a preview only for a safe Spotify URL', () => {
    expect(panel).toContain('isSafeExternalUrl(candidate.spotifyUrl)');
    expect(panel).toContain('Linking.openURL(candidate.spotifyUrl)');
  });

  it('applies through the service after a confirm, and calls onApplied once something saved', () => {
    expect(panel).toContain('Apply selected (');
    expect(panel).toContain('<ConfirmDialog');
    expect(panel).toContain('pickSpotifyCandidates(festivalId, picks)');
    expect(panel).toMatch(/if \(saved\.size > 0\) \{[\s\S]*onApplied\(\)/);
  });

  it('reports busy state, per-row failures and the shared-artist re-ask', () => {
    expect(panel).toContain("busy ? 'Saving…'");
    expect(panel).toContain("result.message ?? \"Couldn't save this pick. Try again.\"");
    expect(panel).toContain("result.status === 'shared'");
    expect(panel).toContain('changeEverywhereText');
  });

  it('shows a round candidate photo from imageUrl, only for a safe URL, with a placeholder and hidden from the screen reader', () => {
    expect(panel).toContain('candidate.imageUrl && isSafeExternalUrl(candidate.imageUrl)');
    expect(panel).toContain('source={{ uri: candidate.imageUrl }}');
    expect(panel).toContain('<View accessible={false} style={styles.avatar}>');
    expect(panel).toContain('accessible={false} accessibilityIgnoresInvertColors');
    expect(panel).toMatch(/avatar: \{[^}]*borderRadius: 22/);
    expect(panel).toMatch(/avatar: \{[^}]*backgroundColor/);
  });
});
