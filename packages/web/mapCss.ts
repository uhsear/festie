// The map library ships styles for every control it has. The app draws the zoom buttons and the map credits, so the rules
// for the other parts, mostly inlined pictures, only made the map's stylesheet longer. A part that CrewMap.tsx starts to use
// must come off this list; src/mapCss.test.ts fails if it does not.
export const UNUSED_MAP_PARTS =
  /\.maplibregl-(?:ctrl-(?:compass|fullscreen|shrink|globe|terrain|geolocate|logo|scale)|user-location|cooperative-gesture)/;

// A rule goes only when every selector in its list names an unused part.
export const dropUnusedMapRules = (css: string) =>
  css.replace(/([^{}]+)\{[^{}]*\}/g, (rule, selectors: string) =>
    selectors.split(',').every((selector) => UNUSED_MAP_PARTS.test(selector)) ? '' : rule,
  );
