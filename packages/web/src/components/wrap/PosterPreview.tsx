import { forwardRef, type ReactNode } from 'react';

const DEFAULT_WIDTH = 270;

/**
 * On-screen preview of the 1080x1920 share poster, scaled down. The ref points at the
 * unscaled poster node, so html-to-image captures the real artwork, not the preview.
 * The poster keeps its own dark palette in both themes.
 */
export const POSTER_CAPTION = 'This is the image you will share';

/** `caption` adds the caption under the poster; a poster with no label is aria-hidden, so its caption is too. */
const PosterPreview = forwardRef<HTMLDivElement, { children: ReactNode; width?: number; label?: string; caption?: boolean }>(function PosterPreviewInner(
  { children, width = DEFAULT_WIDTH, label, caption = false },
  ref,
) {
  const scale = width / 1080;
  return (
    <figure className="m-0">
      <div
        {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
        className="mx-auto overflow-hidden rounded-lg border border-border pointer-events-none"
        style={{ width, height: 1920 * scale }}
      >
        <div style={{ width: 1080, height: 1920, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <div ref={ref}>{children}</div>
        </div>
      </div>
      {caption && (
        <figcaption aria-hidden={!label || undefined} className="mt-2 text-center text-xs text-text-muted">
          {POSTER_CAPTION}
        </figcaption>
      )}
    </figure>
  );
});

export default PosterPreview;
