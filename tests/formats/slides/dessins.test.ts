import { describe, expect, it } from 'vitest';
import { dataUrlToBytes, readImageSize } from '../../../src/formats/images';
import { signesLisibles } from '../../../src/formats/slides/ecarts';
import { dessinWindows, dibEnImage } from '../../../src/formats/dessins/metafichiers';
import { dessinPict, enPng } from '../../../src/formats/dessins/pict';

const u16 = (...v: number[]): number[] => v.flatMap((n) => [n & 255, (n >> 8) & 255]);
const u32 = (...v: number[]): number[] => v.flatMap((n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
const gros = (...v: number[]): number[] => v.flatMap((n) => [(n >> 8) & 255, n & 255]);
const svgDe = (adresse: string | null): string => new TextDecoder().decode(dataUrlToBytes(adresse!)!.bytes);

describe('vieux dessins refaits en SVG', () => {
  const wmf = (...ordres: [number, number[]][]): Uint8Array => Uint8Array.from([
    ...u32(0x9ac6cdd7), ...u16(0, 0, 0, 200, 100, 1440), ...u32(0), ...u16(0), // en-tête placé : 200 × 100
    ...u16(1, 9, 0x300), ...u32(0), ...u16(4), ...u32(0), ...u16(0),
    ...ordres.flatMap(([code, mots]) => [...u32(3 + mots.length), ...u16(code), ...u16(...mots)]), ...u32(3), ...u16(0),
  ]);

  it('WMF : un rectangle rouge, du texte protégé', () => {
    const svg = svgDe(dessinWindows(wmf([0x20c, [100, 200]], [0x2fc, [0, 0x00ff, 0, 0]], [0x12d, [0]], [0x41b, [80, 150, 20, 50]], [0x521, [4, 0x3c61, 0x3e62, 10, 10]])));
    expect(svg).toContain('viewBox="0 0 200 100"');
    expect(svg).toMatch(/M50 20L15\d(\.\d+)? 20/);
    expect(svg).toContain('fill="#ff0000"');
    expect(svg).toContain('a&lt;b&gt;');
  });

  it('EMF : un trait et une ellipse', () => {
    const ordre = (code: number, ...v: number[]): number[] => [...u32(code, 8 + v.length * 4), ...u32(...v)];
    const suite = [ordre(27, 10, 10), ordre(54, 90, 40), ordre(42, 20, 20, 60, 40), ordre(14, 0, 0, 20)].flat();
    const tête = [...u32(1, 88, 0, 0, 100, 50, 0, 0, 2646, 1323, 0x464d4520, 0x10000, 88 + suite.length, 5), ...u16(1, 0), ...u32(0, 0, 0, 1000, 500, 265, 132)];
    const svg = svgDe(dessinWindows(Uint8Array.from([...tête, ...suite])));
    expect(svg).toContain('M10 10L90 40');
    expect(svg).toMatch(/M60 30C/);
  });

  it('PICT : un rectangle peint et une image compressée', () => {
    const points = [...gros(0x98, 0x8008, 0, 0, 1, 8), ...gros(0, 0), 0, 0, 0, 0, 0, 72, 0, 0, 0, 72, 0, 0, ...gros(0, 8, 1, 8), ...Array(12).fill(0), ...Array(4).fill(0), ...gros(0, 1, 0, 0xffff, 0, 0, 1, 0, 0, 0xffff), ...gros(0, 0, 1, 8), ...gros(50, 0, 60, 80), ...gros(0), 2, 0xf9, 0];
    const pict = Uint8Array.from([...gros(0, 0, 0, 100, 200, 0x11, 0x2ff, 0xc00, 0xfffe, 0, 72, 0, 72, 0), ...gros(0, 0, 100, 200), 0, 0, 0, 0, ...gros(0x1a, 0, 0xffff, 0), ...gros(0x31, 10, 20, 30, 40), ...points, 0, ...gros(0xff)]);
    const svg = svgDe(dessinPict(pict));
    expect(svg).toContain('viewBox="0 0 200 100"');
    expect(svg).toContain('fill="#00ff00"');
    expect(svg).toMatch(/<image href="data:image\/png[^>]+x="0" y="50" width="80" height="10"/);
  });

  it('une image sans en-tête retrouve le sien ; un PNG écrit se relit', () => {
    const dib = Uint8Array.from([...u32(40, 2, 1), ...u16(1, 24), ...u32(0, 0, 0, 0, 0, 0), 255, 0, 0, 0, 255, 0, 0, 0]);
    const lu = dataUrlToBytes(dibEnImage(dib)!)!;
    expect(lu.mime).toBe('image/bmp');
    expect(String.fromCharCode(lu.bytes[0], lu.bytes[1])).toBe('BM');
    expect(readImageSize(enPng(3, 2, new Uint8Array(18)))).toMatchObject({ width: 3, height: 2 });
  });

  it('un dessin vide, coupé ou brouillé ne fait rien planter', () => {
    for (const o of [[], [1], u32(1, 88), Array(400).fill(255), u32(1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x464d4520)]) {
      expect(dessinWindows(Uint8Array.from(o))).toBeNull();
      expect(dessinPict(Uint8Array.from(o))).toBeNull();
    }
    const bon = wmf([0x20c, [100, 200]], [0x41b, [80, 150, 20, 50]]);
    for (let i = 0; i < 200; i++) { const x = bon.slice(); x[(i * 37) % x.length] = (i * 91) & 255; expect(() => dessinWindows(x)).not.toThrow(); }
  });
});

it('les signes de Symbol et Wingdings deviennent de vrais caractères', () => {
  expect(signesLisibles('a \uf0de b', 'Symbol').text).toMatch(/⇒/);
  expect(signesLisibles('Texte \uf0e0', 'Arial', 'Wingdings')).toEqual({ text: 'Texte →' });
  expect(signesLisibles('Rien', 'Arial')).toEqual({ text: 'Rien' });
});
