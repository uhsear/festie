// Metadata only: no picture data import, so the web first-paint chunk can use it without the art. See index.ts.

/** The one family of pictures for empty and error screens. docs/brand/README.md holds the drawing rules. */
export type PictureName = 'crew' | 'picks' | 'map' | 'alerts' | 'lineup' | 'done' | 'offline' | 'notFound';

/** The state an empty screen shows. `loadError` is a state of its own because the screen-reader alert depends on it. */
export type IllustrationName = PictureName | 'loadError';

/** A failed load draws the offline picture: its copy says "Check your connection". */
export const pictureFor = (state: IllustrationName): PictureName => (state === 'loadError' ? 'offline' : state);

/** The accent token of the flag. Read the colour from `tokens.accent[...]`. */
export const pictureAccent = (picture: PictureName): 'amber' | 'aqua' => (picture === 'offline' ? 'amber' : 'aqua');

export const PICTURE_VIEWBOX = '0 0 160 112';

/** Opacity of the quiet parts, over `text.primary`. */
export const PICTURE_QUIET_OPACITY = 0.3;

/** The picture slot in px. Web repeats both sizes in theme.css, because a media rule picks one there. */
export const pictureSlot = { width: 160, height: 112 } as const;

/** The slot for large text, or for a window lower than `PICTURE_LOW_WINDOW`. */
export const pictureSlotSmall = { width: 96, height: 67 } as const;

export const PICTURE_LOW_WINDOW = 700;
