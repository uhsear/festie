/** What a chosen file holds. `sure` is false when the letters are a best guess, so the caller must ask before it uses them. */
type TextFile = { kind: 'text'; text: string; sure: boolean } | { kind: 'workbook' } | { kind: 'unreadable' };

// xlsx, ods and numbers are zip files. The old xls has its own mark.
const WORKBOOK_MARKS = [
  [0x50, 0x4b, 0x03, 0x04],
  [0xd0, 0xcf, 0x11, 0xe0],
];
const UTF16_MARKS: [string, number[]][] = [
  ['utf-16le', [0xff, 0xfe]],
  ['utf-16be', [0xfe, 0xff]],
];

const startsWith = (bytes: Uint8Array, mark: number[]) => mark.every((byte, i) => bytes[i] === byte);

function decode(bytes: Uint8Array, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    // fatal throws on a byte that the encoding does not have: the file is in another one.
    return null;
  }
}

/**
 * Reads a text file without losing a letter. File.text() always reads UTF-8 and turns every other byte into U+FFFD, but
 * Excel's plain CSV is Windows-1252. A file does not name its encoding, so Windows-1252 is a guess: `sure` is false.
 */
export async function readTextFile(file: Blob): Promise<TextFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (WORKBOOK_MARKS.some((mark) => startsWith(bytes, mark))) return { kind: 'workbook' };
  const encoding = UTF16_MARKS.find(([, mark]) => startsWith(bytes, mark))?.[0] ?? 'utf-8';
  const known = decode(bytes, encoding);
  // TextDecoder maps the five bytes that Windows-1252 leaves empty to control characters. A real file has none of them.
  const text = known ?? (encoding === 'utf-8' ? decode(bytes, 'windows-1252') : null);
  if (text === null || text.includes('\0') || (known === null && /[\u0081\u008d\u008f\u0090\u009d]/.test(text))) return { kind: 'unreadable' };
  return { kind: 'text', text, sure: known !== null };
}
