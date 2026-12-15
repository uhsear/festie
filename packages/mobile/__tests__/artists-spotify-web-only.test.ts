import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('mobile Artists screen has no Spotify picker', () => {
  const src = read('app/admin/festival-links.tsx');

  it('tells the editor that Find Spotify links is on the web', () => {
    expect(src).toContain('Find Spotify links is on the web.');
  });

  it('points to the Artists screen for merges and has no merge call of its own', () => {
    expect(src).toContain('To merge or verify an artist, open Artists from the admin home.');
    expect(src).not.toContain('mergeArtists');
    expect(src).not.toContain('ArtistMerge');
  });

  it('has no "Find missing links" button and calls no Spotify route', () => {
    expect(src).not.toContain('Find missing links');
    expect(src).not.toContain('runSpotifyBackfill');
    expect(src).not.toContain('findSpotifyCandidates');
    expect(src).not.toContain('pickSpotifyCandidates');
  });
});
