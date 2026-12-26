import { useEffect, useState } from 'react';
import { PICTURE_QUIET_OPACITY, PICTURE_VIEWBOX, pictureAccent, type PictureName } from '@festie/shared/illustrations/meta';

type Pictures = typeof import('@festie/shared/illustrations').PICTURES;
let loaded: Pictures | undefined;
let loading: Promise<Pictures> | undefined;

// The art lives in its own lazy chunk, so it stays out of the first-paint chunk. The service worker
// precaches it, so offline states still draw it once the worker is installed.
function loadPictures(): Promise<Pictures> {
  loading ??= import('@festie/shared/illustrations').then(
    (m) => (loaded = m.PICTURES),
    (err: unknown) => {
      loading = undefined; // let the next mount retry
      throw err;
    },
  );
  return loading;
}

// Forced colours do not reach an SVG fill by themselves.
const INK_FILL = 'fill-text-primary forced-colors:fill-[CanvasText]';
const FLAG_FILL ={ aqua: 'fill-accent-aqua', amber: 'fill-accent-amber' } as const;

/**
 * One picture of the empty-state family, hidden from screen readers. theme.css reserves the slot at once,
 * so the art arriving later shifts nothing. The slot stays empty if the chunk cannot load.
 */
export default function Picture({ name }: { name: PictureName }) {
  const [pictures, setPictures] = useState(loaded);
  useEffect(() => {
    if (pictures) return;
    let live = true;
    loadPictures().then(
      (p) => live && setPictures(p),
      () => undefined, // cold offline first visit: the title and description still render
    );
    return () => {
      live = false;
    };
  }, [pictures]);
  const art = pictures?.[name];
  return (
    <div aria-hidden="true" className="empty-state-illustration">
      {art && (
        <svg viewBox={PICTURE_VIEWBOX} className="h-full w-full">
          {art.quiet && <path d={art.quiet} fillOpacity={PICTURE_QUIET_OPACITY} className={INK_FILL} />}
          {art.ink && <path d={art.ink} className={INK_FILL} />}
          <path d={art.flag} className={FLAG_FILL[pictureAccent(name)]} />
        </svg>
      )}
    </div>
  );
}
