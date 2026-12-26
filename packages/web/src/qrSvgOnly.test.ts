import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dropQrCanvas } from '../qrSvgOnly';

const library = readFileSync(resolve(process.cwd(), 'node_modules/qrcode.react/lib/esm/index.js'), 'utf8');

describe('the QR code library without its canvas component', () => {
  it('drops the canvas component and its export, and nothing else', () => {
    const kept = dropQrCanvas(library);
    const start = library.indexOf('var QRCodeCanvas = ');
    const end = library.indexOf('var QRCodeSVG = ');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(kept).toBe(library.slice(0, start) + library.slice(end).replace('  QRCodeCanvas,\n', ''));
    expect(kept).not.toContain('QRCodeCanvas');
    expect(kept).toMatch(/export \{\s*QRCodeSVG\s*\}/);
    // The library's top-level names start a line, so this is all that the removed part declared.
    expect(library.slice(start, end).match(/^(?:var|let|const|function|class) \w+/gm)).toEqual(['var QRCodeCanvas']);
  });
});
