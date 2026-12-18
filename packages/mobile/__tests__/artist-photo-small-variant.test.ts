import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// The render sites and the offline prefetch (the useOfflineDownload hook) must request the same small
// Spotify variant, and each retries the original URL once if the variant fails.
describe('artist photo small variant', () => {
  it('Avatar requests the small variant and retries the original once', () => {
    const src = read('components/Avatar.tsx');
    expect(src).toContain('spotifySmallImage(image, sz)');
    expect(src).toContain('source={{ uri: src }}');
    expect(src).toContain('src !== image ? setFullImage(image) : setFailedImage(image)');
  });

  it('set detail artist photo requests the small variant and retries the original once', () => {
    const src = read('app/set/[setId].tsx');
    expect(src).toContain('spotifySmallImage(artistPhoto, 64)');
    expect(src).toContain('source={{ uri: artistPhotoSrc }}');
    expect(src).toContain('artistPhotoSrc !== artistPhoto && setFullArtistPhoto(artistPhoto)');
  });

  it('the offline download prefetches the same small variant the screens render', () => {
    expect(read('hooks/useOfflineDownload.ts')).toContain('{ prefetchImage: prefetchSmallImage }');
  });

  it('the artist sheet draws its photos through Avatar', () => {
    expect(read('components/ArtistSheetHost.tsx')).toContain('image={artist.photo}');
  });
});
