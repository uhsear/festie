// pmtiles, the one user of fflate, calls it only in a browser without DecompressionStream. Every browser that can show the app
// has that (Safari from 16.4, which the styles need too), so the build leaves the 2 KB out of the map.
export const decompressSync = () => {
  throw new Error('This browser is too old for the street map. Update it.');
};
