import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('mobile Artists screen has no Spotify picker', () => {
  const src = read('app/admin/festival-links.tsx');

  it('tells the editor that Find Spotify links is on the web', () => {
    expect(src).toContain('Find Spotify links is on the web.');
  });

  it('verifies and merges here through the shared panel and keeps the Unverified filter', () => {
    expect(src).not.toContain('open Artists from the admin home');
    expect(src).toContain('verifyArtist');
    expect(src).toContain('<ArtistMergePanel');
    expect(src).toContain("key: 'unverified'");
    expect(src).not.toContain('mergeArtists');
  });

  it('has no "Find missing links" button and calls no Spotify route', () => {
    expect(src).not.toContain('Find missing links');
    expect(src).not.toContain('runSpotifyBackfill');
    expect(src).not.toContain('findSpotifyCandidates');
    expect(src).not.toContain('pickSpotifyCandidates');
  });
});
