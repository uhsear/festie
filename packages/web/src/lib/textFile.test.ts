import { describe, expect, it } from 'vitest';
import { readTextFile } from './textFile';

const read = (...bytes: number[]) => readTextFile(new Blob([new Uint8Array(bytes)]));
const utf8 = (text: string) => [...new TextEncoder().encode(text)];
const utf16 = (text: string, big = false) =>
  [...text].flatMap((c) => {
    const code = c.charCodeAt(0);
    return big ? [code >> 8, code & 0xff] : [code & 0xff, code >> 8];
  });

describe('readTextFile', () => {
  it('reads UTF-8, with and without its mark, and UTF-16 with its mark', async () => {
    const text = 'Björk\tŁona';
    const sure = { kind: 'text', text, sure: true };
    expect(await read(...utf8(text))).toEqual(sure);
    expect(await read(0xef, 0xbb, 0xbf, ...utf8(text))).toEqual(sure);
    expect(await read(0xff, 0xfe, ...utf16(text))).toEqual(sure);
    expect(await read(0xfe, 0xff, ...utf16(text, true))).toEqual(sure);
  });

  it('reads the plain CSV of Excel as Windows-1252, and says that it is a guess', async () => {
    // 0xf6 is ö, 0xeb is ë and 0x92 is the curly apostrophe.
    expect(await read(0x42, 0x6a, 0xf6, 0x72, 0x6b, 0x2c, 0x54, 0x69, 0xeb, 0x2c, 0x43, 0x92, 0x73)).toEqual({
      kind: 'text',
      text: 'Björk,Tië,C’s',
      sure: false,
    });
  });

  it('knows a workbook, new and old', async () => {
    expect(await read(0x50, 0x4b, 0x03, 0x04, 0x14)).toEqual({ kind: 'workbook' });
    expect(await read(0xd0, 0xcf, 0x11, 0xe0, 0xa1)).toEqual({ kind: 'workbook' });
  });

  it('refuses bytes that are no text', async () => {
    expect(await read(0x41, 0x00, 0x42)).toEqual({ kind: 'unreadable' });
    expect(await read(0x89, 0x50, 0x4e, 0x47, 0x00)).toEqual({ kind: 'unreadable' });
    expect(await read(0x41, 0x8d)).toEqual({ kind: 'unreadable' });
  });
});
