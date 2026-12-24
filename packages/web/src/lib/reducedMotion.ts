// Apart from lib/flip, so the first script carries this check and not the glide code that only lazy pages use.

/** The reduced-motion block in animations.css does not reach the Web Animations API, so its callers ask here. */
export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
