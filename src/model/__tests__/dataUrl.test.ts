import { describe, expect, it } from 'vitest';
import { decodeDataUrl } from '../../lib/assets';

describe('decodeDataUrl (no fetch: the desktop CSP blocks fetch of data: URLs)', () => {
  it('decodes base64 images byte for byte', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const b = decodeDataUrl(png);
    expect(b.type).toBe('image/png');
    const bytes = new Uint8Array(await b.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]); // PNG signature
    expect(bytes.length).toBe(70);
  });
  it('decodes percent-encoded SVG', async () => {
    const b = decodeDataUrl('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E');
    expect(b.type).toBe('image/svg+xml');
    expect(await b.text()).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>');
  });
  it('rejects non data: URLs', () => {
    expect(() => decodeDataUrl('https://example.com/x.png')).toThrow();
  });
});
