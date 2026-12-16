import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('mobile Artists screen delegates the Spotify picker to its panel', () => {
  const src = read('app/admin/festival-links.tsx');

  it('no longer sends the editor to the web for Find Spotify links', () => {
    expect(src).not.toContain('Find Spotify links on the web.');
    expect(src).toContain('<SpotifyCandidatesPanel');
  });

  it('verifies and merges here through the shared panel and keeps the Unverified filter', () => {
    expect(src).not.toContain('open Artists from the admin home');
    expect(src).toContain('verifyArtist');
    expect(src).toContain('<ArtistMergePanel');
    expect(src).toContain("key: 'unverified'");
    expect(src).not.toContain('mergeArtists');
  });

  it('has no "Find missing links" button and calls no Spotify route itself', () => {
    expect(src).not.toContain('Find missing links');
    expect(src).not.toContain('runSpotifyBackfill');
    expect(src).not.toContain('findSpotifyCandidates');
    expect(src).not.toContain('pickSpotifyCandidates');
  });
});
