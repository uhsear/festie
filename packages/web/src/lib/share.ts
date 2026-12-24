/**
 * Opens the native share sheet, or copies `copyText` when the browser has none or it fails to open.
 * The caller shows the result; dismissing the sheet gives 'cancelled' and copies nothing.
 */
export async function shareOrCopy(
  data: ShareData,
  copyText: string,
): Promise<'shared' | 'cancelled' | 'copied' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      console.warn('Could not open the share sheet, copying instead', err);
    }
  }
  try {
    await navigator.clipboard.writeText(copyText);
    return 'copied';
  } catch (err) {
    console.warn('Could not copy to the clipboard', err);
    return 'failed';
  }
}
