import * as CFB from 'cfb';
import { beforeAll, describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { slidesCodec } from '../../../src/formats/slides';
import { texteDe, type GroupObject, type ShapeObject, type SlidesDoc } from '../../../src/formats/slides/model';

// Un petit fichier PowerPoint 97, écrit bloc par bloc : aucun fichier étranger n'est rangé dans le dépôt.
type Octets = number[];
const u16 = (...v: number[]): Octets => v.flatMap((n) => [n & 255, (n >> 8) & 255]);
const u32 = (...v: number[]): Octets => v.flatMap((n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
const lettres = (s: string): Octets => [...s].flatMap((c) => u16(c.charCodeAt(0)));
const bloc = (type: number, contenu: Octets, rang = 0, version = 0): Octets => [...u16((rang << 4) | version, type), ...u32(contenu.length), ...contenu];
const boîte = (type: number, ...enfants: Octets[]): Octets => bloc(type, enfants.flat(), 0, 15);
const boîteDe = (type: number, rang: number, ...enfants: Octets[]): Octets => bloc(type, enfants.flat(), rang, 15);

const options = (...p: [number, number][]): Octets => bloc(0xf00b, p.flatMap(([clé, v]) => [...u16(clé), ...u32(v)]), p.length, 3);
const atome = (genre: number, id: number, drapeaux: number): Octets => bloc(0xf00a, u32(id, drapeaux), genre, 2);
const texte = (sorte: number, t: string, ...plus: Octets[]): Octets => boîte(0xf00d, bloc(0xf9f, u32(sorte)), bloc(0xfa0, lettres(t)), ...plus);
/** Haut, gauche, droite, bas, en 576es de pouce. */
const ancre = (h: number, g: number, d: number, b: number): Octets => bloc(0xf010, u16(h, g, d, b));
const racine = boîte(0xf004, bloc(0xf009, u32(0, 0, 0, 0), 0, 1), atome(0, 1, 5));
const dessin = (...formes: Octets[]): Octets => boîte(0x40c, boîte(0xf002, boîte(0xf003, racine, ...formes)));
const place = (type: number): Octets => boîte(0xf011, bloc(0xbc3, [...u32(0), type, 0, 0, 0]));
const atomeDiapo = (maître: number): Octets => bloc(0x3ef, [...u32(0, 0, 0, maître, 0), ...u16(maître ? 7 : 0, 0)], 0, 2);
const couleurs = bloc(0x7f0, [0xffffff, 0x000000, 0x808080, 0x993300, 0x0000ff, 0x00ff00, 0xff0000, 0x00ffff].flatMap((c) => u32(c)), 1);

function fichier(formes: Octets[], jeton = 0xe391c05f): Uint8Array {
  const maître = boîte(0x3f8, atomeDiapo(0), dessin(
    boîte(0xf004, atome(1, 10, 0xa00), ancre(100, 200, 5560, 700), place(1), texte(0, 'Titre du masque')),
  ), couleurs);
  const diapo = boîte(0x3ee, atomeDiapo(-2147483648), dessin(...formes));
  const persistant = (ref: number, id: number): Octets => bloc(0x3f3, u32(ref, 0, 0, id, 0));
  const police = bloc(0xfb7, [...lettres('Georgia'), ...Array(54).fill(0)], 0);
  const document = boîte(0x3e8, bloc(0x3e9, [...u32(5760, 4320), ...Array(32).fill(0)], 0, 1), boîte(0x3f2, boîte(0x7d5, police)), boîteDe(0xff0, 1, persistant(2, -2147483648)), boîteDe(0xff0, 0, persistant(3, 256)));
  const morceaux = [document, maître, diapo];
  const où = morceaux.map((_, i) => morceaux.slice(0, i).flat().length);
  const corps = morceaux.flat();
  const répertoire = bloc(0x1772, u32((3 << 20) | 1, ...où));
  const édition = bloc(0xff5, u32(256, 0x03000dac, 0, corps.length, 1, 4, 0));
  const boîteOle = CFB.utils.cfb_new();
  CFB.utils.cfb_add(boîteOle, '/PowerPoint Document', Uint8Array.from([...corps, ...répertoire, ...édition]));
  CFB.utils.cfb_add(boîteOle, '/Current User', Uint8Array.from(bloc(0xff6, [...u32(20, jeton, corps.length + répertoire.length), ...Array(12).fill(0)])));
  return new Uint8Array(CFB.write(boîteOle, { type: 'array' }) as ArrayLike<number>);
}

describe('lecture des .ppt', () => {
  let doc: SlidesDoc;
  let warnings: string[];
  beforeAll(async () => {
    // Le morceau « gras » : 4 lettres en gras, 24 points, rouge ; puis le reste.
    const style = bloc(0xfa1, [...u32(11), ...u16(0), ...u32(0x800), ...u16(1), ...u32(4), ...u32(0x60001), ...u16(1, 24), ...u32(0xfe0000ff), ...u32(7), ...u32(0)]);
    ({ doc, warnings } = await slidesCodec.decode('vieux.ppt', fichier([
      boîte(0xf004, atome(1, 20, 0xa00), ancre(100, 200, 5560, 700), place(13), texte(0, 'Bonjour')),
      boîte(0xf004, atome(3, 21, 0xa00), options([0x181, 0x0000ff], [0x1c0, 0xff0000], [0x1cb, 25400]), ancre(1200, 600, 1200, 1800), texte(4, 'Gras suite', style)),
      boîte(0xf004, atome(1, 22, 0xa40), options([4, 30 * 65536], [0x181, 0x08000004]), ancre(2400, 600, 1200, 3000)),
      boîte(0xf003, boîte(0xf004, bloc(0xf009, u32(0, 0, 100, 100), 0, 1), atome(0, 30, 1), ancre(2400, 2400, 3600, 3600)), boîte(0xf004, atome(1, 31, 0xa02), bloc(0xf00f, u32(50, 50, 100, 100)))),
      boîte(0xf004, atome(20, 23, 0xa00), options([0x1d1, 1]), ancre(3700, 600, 1200, 4000)),
    ])));
  });

  it('retrouve la taille, les couleurs, la police et le titre à sa place', () => {
    expect(warnings).toEqual([]);
    expect([doc.width, doc.height]).toEqual([960, 720]);
    expect(doc.theme.colors).toMatchObject({ bg1: '#ffffff', tx1: '#000000', accent1: '#ff0000' });
    expect(doc.theme.bodyFont).toBe('Georgia');
    const titre = doc.slides[0].objects[0] as ShapeObject;
    expect(titre).toMatchObject({ ph: { type: 'title' }, x: 33.33, y: 16.67, w: 893.33, h: 100 });
    expect(texteDe(titre.text)).toBe('Bonjour');
  });

  it('lit les formes, les fonds, les traits et la mise en forme des lettres', () => {
    const ovale = doc.slides[0].objects[1] as ShapeObject;
    expect(ovale).toMatchObject({ shape: 'ellipse', x: 100, y: 200, w: 100, h: 100, fill: '#ff0000', stroke: { color: '#0000ff', width: 2.67 } });
    const p = ovale.text!.paragraphs[0];
    expect(p.runs.map((r) => [r.text, !!r.bold, r.size === 24, r.color])).toEqual([['Gras', true, true, '#ff0000'], [' suite', false, false, undefined]]);
  });

  it('inverse la rotation d’une forme retournée, garde les groupes et les flèches', () => {
    const [, , retournée, groupe, flèche] = doc.slides[0].objects;
    expect(retournée).toMatchObject({ rot: 330, flipH: true, fill: 'accent1' });
    expect(groupe).toMatchObject({ type: 'group', x: 400, y: 400, w: 200, h: 200 });
    expect((groupe as GroupObject).children[0]).toMatchObject({ x: 100, y: 100, w: 100, h: 100 });
    expect(flèche).toMatchObject({ shape: 'line', stroke: { tail: { type: 'triangle' } } });
  });

  it('refuse clairement ce qu’il ne sait pas lire', async () => {
    await expect(slidesCodec.decode('x.ppt', fichier([], 0xf3d1c4df))).rejects.toThrow(/mot de passe/);
    const vieux = CFB.utils.cfb_new();
    CFB.utils.cfb_add(vieux, '/PP40', Uint8Array.from([1, 2, 3]));
    await expect(slidesCodec.decode('x.ppt', new Uint8Array(CFB.write(vieux, { type: 'array' }) as ArrayLike<number>))).rejects.toThrow(/1997/);
  });

  it('un fichier coupé ou brouillé ne donne que des erreurs claires', async () => {
    const bon = fichier([boîte(0xf004, atome(1, 20, 0xa00), ancre(100, 200, 5560, 700), place(13), texte(0, 'Bonjour'))]);
    for (let i = 0; i < 60; i++) {
      const abîmé = i % 2 ? bon.slice(0, 600 + i * 40) : bon.slice();
      // Un brouillage toujours pareil, pour que l'essai se répète à l'identique.
      if (!(i % 2)) for (let k = 0; k < 40; k++) abîmé[512 + ((k * 7919 + i * 104729) % (abîmé.length - 512))] = (k * 31 + i * 17) & 255;
      try { expect((await slidesCodec.decode('x.ppt', abîmé)).doc.slides.length).toBeGreaterThan(0); } catch (e) { expect(e, `essai ${i} : ${(e as Error).stack}`).toBeInstanceOf(FormatError); }
    }
  });
});
