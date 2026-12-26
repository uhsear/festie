import { POSTER } from '@festie/shared/tokens';
import { saveBlob } from './downloadExport';

interface ShareImageOptions {
  width: number;
  height: number;
  filename: string;
  title: string;
  backgroundColor?: string;
  pixelRatio?: number;
  /** Rides along in the share sheet, so the recipient gets a tappable page and not only the image. */
  link?: { text: string; url: string };
}

/** Opens the share sheet. Null when this browser cannot share the files or refuses to: the caller then downloads them. */
async function tryShare(data: ShareData & { files: File[] }): Promise<'shared' | 'cancelled' | null> {
  if (!navigator.canShare?.({ files: data.files })) return null;
  try {
    await navigator.share(data);
    return 'shared';
  } catch (e: unknown) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    // A browser accepts a tap for about 5 seconds, and a slow phone needs longer than that for several images.
    console.warn('Could not open the share sheet, downloading instead', e);
    return null;
  }
}

/**
 * Captures a fixed-size node to a PNG, then opens the share sheet when files can be shared,
 * else downloads it. Waits for fonts so iOS Safari does not render fallback glyphs.
 */
export async function captureAndShareImage(
  el: HTMLElement,
  opts: ShareImageOptions,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (document.fonts?.ready) await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(r));
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(el, {
    width: opts.width,
    height: opts.height,
    pixelRatio: opts.pixelRatio ?? 1,
    backgroundColor: opts.backgroundColor ?? POSTER.colors.ground,
    cacheBust: true,
  });
  if (!blob) throw new Error('Capture failed');
  const file = new File([blob], opts.filename, { type: 'image/png' });
  const result = await tryShare({ files: [file], title: opts.title, ...opts.link });
  if (result) return result;
  saveBlob(blob, opts.filename);
  return 'downloaded';
}

interface ShareImagesOptions extends Omit<ShareImageOptions, 'filename' | 'link'> {
  filenames: string[];
}

/**
 * Captures several fixed-size nodes to PNGs, then shares them in one share sheet when files can be
 * shared, else downloads them one by one. Embeds the web fonts once (not per node).
 */
export async function captureAndShareImages(
  els: HTMLElement[],
  opts: ShareImagesOptions,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (document.fonts?.ready) await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(r));
  const { toBlob, getFontEmbedCSS } = await import('html-to-image');
  const fontEmbedCSS = els[0] ? await getFontEmbedCSS(els[0]) : '';
  const files: File[] = [];
  for (const [i, el] of els.entries()) {
    const blob = await toBlob(el, {
      width: opts.width,
      height: opts.height,
      pixelRatio: opts.pixelRatio ?? 1,
      backgroundColor: opts.backgroundColor ?? POSTER.colors.ground,
      cacheBust: true,
      fontEmbedCSS,
    });
    if (!blob) throw new Error('Capture failed');
    files.push(new File([blob], opts.filenames[i] ?? `festie-${i + 1}.png`, { type: 'image/png' }));
  }
  const result = await tryShare({ files, title: opts.title });
  if (result) return result;
  // Browsers drop several download clicks fired in one tick, and an early revoke can cancel one.
  for (const [i, file] of files.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 400));
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return 'downloaded';
}
