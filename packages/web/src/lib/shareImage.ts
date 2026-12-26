import { POSTER } from '@festie/shared/tokens';
import { saveBlob } from './downloadExport';

interface CaptureOptions {
  width: number;
  height: number;
  backgroundColor?: string;
  pixelRatio?: number;
}

interface ShareImageOptions extends CaptureOptions {
  filename: string;
  title: string;
  /** Rides along in the share sheet, so the recipient gets a tappable page and not only the image. */
  link?: { text: string; url: string };
}

/**
 * Captures fixed-size nodes to PNGs. Waits for fonts so iOS Safari does not render fallback glyphs, and embeds the web
 * fonts once for all nodes. Never set `cacheBust`: it changes the address of each font, so offline the stored copy is
 * not found and the picture gets the wrong letters.
 */
async function capture(els: HTMLElement[], opts: CaptureOptions): Promise<Blob[]> {
  if (document.fonts?.ready) await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(r));
  try {
    const { toBlob } = await import('html-to-image');
    const fontEmbedCSS = els.length > 1 ? await (await import('html-to-image')).getFontEmbedCSS(els[0]!) : undefined;
    const blobs: Blob[] = [];
    for (const el of els) {
      const blob = await toBlob(el, {
        width: opts.width,
        height: opts.height,
        pixelRatio: opts.pixelRatio ?? 1,
        backgroundColor: opts.backgroundColor ?? POSTER.colors.ground,
        fontEmbedCSS,
      });
      if (!blob) throw new Error('The browser returned no image');
      blobs.push(blob);
    }
    return blobs;
  } catch (e: unknown) {
    console.warn('Could not capture the image', e);
    // For an AbortError, toastError shows the caller's own sentence. For any other error it shows this raw text.
    throw new DOMException('Capture failed', 'AbortError');
  }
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
 * else downloads it.
 */
export async function captureAndShareImage(
  el: HTMLElement,
  opts: ShareImageOptions,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const [blob] = await capture([el], opts);
  const file = new File([blob!], opts.filename, { type: 'image/png' });
  const result = await tryShare({ files: [file], title: opts.title, ...opts.link });
  if (result) return result;
  saveBlob(blob!, opts.filename);
  return 'downloaded';
}

interface ShareImagesOptions extends Omit<ShareImageOptions, 'filename' | 'link'> {
  filenames: string[];
}

/**
 * Captures several fixed-size nodes to PNGs, then shares them in one share sheet when files can be
 * shared, else downloads them one by one.
 */
export async function captureAndShareImages(
  els: HTMLElement[],
  opts: ShareImagesOptions,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blobs = await capture(els, opts);
  const files = blobs.map((blob, i) => new File([blob], opts.filenames[i] ?? `festie-${i + 1}.png`, { type: 'image/png' }));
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
