import { zlibSync } from 'fflate';
import { bytesToDataUrl } from '../images';
import { Feuille } from './feuille';

/** Les dessins des vieux Macintosh (PICT, version 2), refaits en SVG. */

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** Une image PNG à partir de ses points (rouge, vert, bleu). */
export function enPng(w: number, h: number, points: Uint8Array): Uint8Array {
  const lignes = new Uint8Array(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) lignes.set(points.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const bloc = (nom: string, o: Uint8Array): Uint8Array => {
    const b = new Uint8Array(12 + o.length);
    const v = new DataView(b.buffer);
    v.setUint32(0, o.length);
    for (let i = 0; i < 4; i++) b[4 + i] = nom.charCodeAt(i);
    b.set(o, 8);
    let c = 0xffffffff;
    for (let i = 4; i < 8 + o.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    v.setUint32(8 + o.length, (c ^ 0xffffffff) >>> 0);
    return b;
  };
  const tête = new Uint8Array(13);
  const v = new DataView(tête.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  tête.set([8, 2], 8);
  const parties = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), bloc('IHDR', tête), bloc('IDAT', zlibSync(lignes, { level: 6 })), bloc('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parties.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parties) { png.set(p, i); i += p.length; }
  return png;
}

/** Un curseur sur des nombres rangés du plus grand au plus petit octet. */
class Curseur {
  i = 0;
  constructor(readonly o: Uint8Array) {}
  u8(): number { return this.o[this.i++] ?? 0; }
  u16(): number { return (this.u8() << 8) | this.u8(); }
  i16(): number { return (this.u16() << 16) >> 16; }
  u32(): number { return this.u16() * 65536 + this.u16(); }
  i8(): number { return (this.u8() << 24) >> 24; }
  sauter(n: number): void { this.i += n; }
  /** Un rectangle : haut, gauche, bas, droite. */
  rect(): Rect { const [h, g, b, d] = [this.i16(), this.i16(), this.i16(), this.i16()]; return { g, h, d, b }; }
  latin(n: number): string { const t = new TextDecoder('macintosh').decode(this.o.subarray(this.i, this.i + n)); this.i += n; return t; }
}
interface Rect { g: number; h: number; d: number; b: number }

/** Développe une ligne compressée : des éléments de `pas` octets, répétés ou tels quels. */
function développer(o: Uint8Array, taille: number, pas: number): Uint8Array {
  const s = new Uint8Array(taille);
  let [i, j] = [0, 0];
  while (i < o.length && j < taille) {
    const n = (o[i++] << 24) >> 24;
    if (n === -128) continue;
    if (n >= 0) { const l = (n + 1) * pas; s.set(o.subarray(i, i + Math.min(l, taille - j)), j); i += l; j += l; }
    else { const mot = o.subarray(i, i + pas); for (let k = 0; k < 1 - n && j < taille; k++, j += pas) s.set(mot.subarray(0, taille - j), j); i += pas; }
  }
  return s;
}

/** Les ordres 0x90 à 0x9B : une image en points. */
function lirePoints(c: Curseur, code: number): { src: string | null; vers: Rect } {
  const direct = code >= 0x9a;
  if (direct) c.i += 4;
  const mot = c.u16();
  const large = mot & 0x3fff;
  const cadre = c.rect();
  let [genre, bits, composantes] = [0, 1, 1];
  let palette: number[][] = [[255, 255, 255], [0, 0, 0]];
  if (mot & 0x8000 || direct) {
    c.i += 2;
    genre = c.u16();
    c.i += 14;
    bits = c.u16();
    composantes = c.u16();
    c.i += 14;
    if (!direct) {
      c.i += 4;
      const drapeaux = c.u16();
      palette = [];
      for (let n = Math.min(255, c.u16()), k = 0; k <= n; k++) { const v = c.u16(); palette[drapeaux & 0x8000 ? k : v & 255] = [c.u16() >> 8, c.u16() >> 8, c.u16() >> 8]; }
    }
  }
  const de = c.rect();
  const vers = c.rect();
  c.i += 2;
  if (code & 1) c.sauter(Math.max(0, c.u16() - 2));
  const [w, h] = [cadre.d - cadre.g, cadre.b - cadre.h];
  if (w <= 0 || h <= 0 || w * h > 40_000_000) return { src: null, vers };
  const serré = large >= 8 && genre !== 1 && !(code === 0x90 || code === 0x91);
  const points = new Uint8Array(w * h * 3).fill(255);
  const brut = genre === 2 && bits === 32;
  const longueur = brut ? w * 3 : large;
  for (let y = 0; y < h && c.i < c.o.length; y++) {
    let ligne: Uint8Array;
    if (serré && !brut) { const n = large > 250 ? c.u16() : c.u8(); ligne = développer(c.o.subarray(c.i, c.i + n), bits === 32 ? w * composantes : longueur, bits === 16 ? 2 : 1); c.i += n; }
    else { ligne = c.o.subarray(c.i, c.i + longueur); c.i += longueur; }
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 3;
      if (bits === 32) {
        const d = composantes === 4 ? w : 0;
        if (brut) points.set(ligne.subarray(x * 3, x * 3 + 3), p);
        else if (!serré) points.set(ligne.subarray(x * 4 + 1, x * 4 + 4), p);
        else { points[p] = ligne[d + x]; points[p + 1] = ligne[d + w + x]; points[p + 2] = ligne[d + 2 * w + x]; }
      } else if (bits === 16) { const v = (ligne[x * 2] << 8) | ligne[x * 2 + 1]; for (let k = 0; k < 3; k++) { const n = (v >> (10 - k * 5)) & 31; points[p + k] = (n << 3) | (n >> 2); } }
      else { const v = (ligne[(x * bits) >> 3] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1); points.set(palette[v] ?? [0, 0, 0], p); }
    }
  }
  // Seule la partie demandée est montrée.
  const [g, haut, l, H] = [Math.max(0, de.g - cadre.g), Math.max(0, de.h - cadre.h), Math.min(w, de.d - de.g), Math.min(h, de.b - de.h)];
  if (l <= 0 || H <= 0) return { src: null, vers };
  let utiles = points;
  if (l !== w || H !== h) { utiles = new Uint8Array(l * H * 3); for (let y = 0; y < H; y++) utiles.set(points.subarray(((haut + y) * w + g) * 3, ((haut + y) * w + g + l) * 3), y * l * 3); }
  return { src: bytesToDataUrl(enPng(l, H, utiles), 'image/png'), vers };
}

const POLICES: Record<number, string> = { 0: 'Helvetica', 1: 'Helvetica', 2: 'New York', 3: 'Geneva', 4: 'Monaco', 20: 'Times', 21: 'Helvetica', 22: 'Courier', 23: 'Symbol' };
const VIEILLES: Record<number, string> = { 33: '#000000', 30: '#ffffff', 205: '#ff0000', 341: '#00ff00', 409: '#0000ff', 273: '#00ffff', 137: '#ff00ff', 69: '#ffff00' };
/** Les motifs unis des vieux dessins : plein, vide, ou un gris à la mesure de ses points. */
const motif = (c: Curseur): number => { let n = 0; for (let k = 0; k < 8; k++) for (let v = c.u8(); v; v &= v - 1) n++; return n / 64; };

export function dessinPict(octets: Uint8Array): string | null {
  try {
    let o = octets;
    // Un fichier PICT commence par 512 octets vides ; un dessin incorporé, non.
    const début = [0, 512].find((d) => o[d + 10] === 0 && o[d + 11] === 0x11 && o[d + 12] === 2);
    if (début === undefined) return null;
    if (début) o = o.subarray(début);
    const c = new Curseur(o);
    const s = new Feuille();
    c.i = 2;
    let cadre = c.rect();
    c.i = 14;
    s.e.pairImpair = false;
    let [encre, papier, remplir, plume, police, style, corps] = ['#000000', '#ffffff', 1, 1, 1, 0, 12];
    let [ligne, dernier, poly, arrondi, origineTexte] = [[0, 0], { g: 0, h: 0, d: 0, b: 0 } as Rect, [] as number[], [0, 0], [0, 0]];
    let photo = false;
    const noms = { ...POLICES };
    const teinte = (part: number): string => { const [a, b] = [encre, papier].map((t) => [1, 3, 5].map((k) => parseInt(t.slice(k, k + 2), 16))); return `#${a.map((v, k) => Math.round(v * part + b[k] * (1 - part)).toString(16).padStart(2, '0')).join('')}`; };
    /** 0 : contour, 1 : peint, 2 : effacé, 3 : inversé, 4 : rempli. */
    const peindre = (d: string, geste: number): void => {
      if (geste === 3) return;
      s.e.pinceau = { sorte: 'pinceau', fond: geste === 2 ? papier : teinte(geste === 4 ? remplir : plume) };
      s.e.plume.couleur = teinte(plume);
      if (geste || s.e.plume.largeur) s.tracer(d, geste > 0, geste === 0);
    };
    const trait = (x: number, y: number): void => { if (s.e.plume.largeur) { s.e.plume.couleur = teinte(plume); s.tracer(s.ligneBrisée([ligne[0], ligne[1], x, y]), false); } ligne = [x, y]; };
    const écrire = (): void => {
      const texte = c.latin(c.u8());
      if (photo) return;
      s.e.police = { sorte: 'police', nom: noms[police] ?? 'Helvetica', hauteur: -(corps || 12), gras: !!(style & 1), italique: !!(style & 2), souligné: !!(style & 4), barré: false, angle: 0, symboles: false };
      s.e.encre = encre;
      s.e.alignement = 24;
      s.texte(texte, origineTexte[0], origineTexte[1], null);
    };
    const angle = (a: number): number => ((a - 90) * Math.PI) / 180;
    while (c.i + 2 <= o.length && !s.plein) {
      if (c.i & 1) c.i++;
      const code = c.u16();
      if (code === 0xff) break;
      const geste = code & 7;
      const même = !!(code & 8);
      if (code === 0x01) { const n = c.u16(); const r = c.rect(); c.i += n - 10; if (n === 10 && r.d > r.g && r.d - r.g < 32000) s.couper(s.rectangle(r.g, r.h, r.d, r.b), true); else s.couper('', true); }
      else if (code === 0x03) police = c.u16();
      else if (code === 0x04) style = c.u8();
      else if (code === 0x07) { const [y, x] = [c.u16(), c.u16()]; s.e.plume = { ...s.e.plume, largeur: Math.max(x, y) }; }
      else if (code === 0x09) plume = motif(c);
      else if (code === 0x0a) remplir = motif(c);
      else if (code === 0x0b) { const [y, x] = [c.u16(), c.u16()]; arrondi = [x, y]; }
      else if (code === 0x0d) corps = c.u16();
      else if (code === 0x0e) encre = VIEILLES[c.u32()] ?? '#000000';
      else if (code === 0x0f) papier = VIEILLES[c.u32()] ?? '#ffffff';
      else if (code === 0x1a || code === 0x1b) { const t = `#${[0, 1, 2].map(() => (c.u16() >> 8).toString(16).padStart(2, '0')).join('')}`; if (code === 0x1a) encre = t; else papier = t; }
      else if (code === 0x20) { const [y, x] = [c.i16(), c.i16()]; ligne = [x, y]; const [y2, x2] = [c.i16(), c.i16()]; trait(x2, y2); }
      else if (code === 0x21) { const [y, x] = [c.i16(), c.i16()]; trait(x, y); }
      else if (code === 0x22) { const [y, x] = [c.i16(), c.i16()]; ligne = [x, y]; trait(x + c.i8(), y + c.i8()); }
      else if (code === 0x23) trait(ligne[0] + c.i8(), ligne[1] + c.i8());
      else if (code === 0x28) { const [y, x] = [c.i16(), c.i16()]; origineTexte = [x, y]; écrire(); }
      else if (code === 0x29) { origineTexte = [origineTexte[0] + c.u8(), origineTexte[1]]; écrire(); }
      else if (code === 0x2a) { origineTexte = [origineTexte[0], origineTexte[1] + c.u8()]; écrire(); }
      else if (code === 0x2b) { origineTexte = [origineTexte[0] + c.u8(), origineTexte[1] + c.u8()]; écrire(); }
      else if (code === 0x2c) { const fin = c.u16() + c.i; const id = c.u16(); noms[id] = c.latin(c.u8()); c.i = fin; }
      else if (code >= 0x30 && code <= 0x5f && geste < 5) {
        if (!même) dernier = c.rect();
        const { g, h, d, b } = dernier;
        peindre(code < 0x40 ? s.rectangle(g, h, d, b) : code < 0x50 ? s.arrondi(g, h, d, b, arrondi[0], arrondi[1]) : s.ellipse(g, h, d, b), geste);
      } else if (code >= 0x60 && code <= 0x6f && geste < 5) {
        if (!même) dernier = c.rect();
        const [a, da] = [c.i16(), c.i16()];
        const { g, h, d, b } = dernier;
        const [cx, cy] = [(g + d) / 2, (h + b) / 2];
        const arc = s.morceauDArc(cx, cy, (d - g) / 2, (b - h) / 2, angle(a), angle(a + da), false);
        peindre(geste ? `${arc}${s.ligneBrisée([cx, cy], true, true)}` : arc, geste);
      } else if (code >= 0x70 && code <= 0x7f && geste < 5) {
        if (!même) { const fin = c.i + c.u16(); c.i += 8; poly = []; while (c.i + 4 <= fin) { const [y, x] = [c.i16(), c.i16()]; poly.push(x, y); } c.i = fin; }
        peindre(s.ligneBrisée(poly, geste > 0), geste);
      } else if (code >= 0x80 && code <= 0x87) { const fin = c.i + c.u16(); const r = c.rect(); if (fin - c.i === 0 && geste < 5) peindre(s.rectangle(r.g, r.h, r.d, r.b), geste); c.i = fin; }
      else if (code >= 0x90 && code <= 0x9b && !(code >= 0x92 && code <= 0x97)) { const { src, vers } = lirePoints(c, code); if (src && !photo) s.image(src, vers.g, vers.h, vers.d - vers.g, vers.b - vers.h); }
      else if (code === 0x0c00) { const v = c.i16(); c.i += 2; if (v === -2) { c.i += 8; const r = c.rect(); if (r.d > r.g && r.b > r.h) cadre = r; c.i += 4; } else c.i += 20; }
      else if (code === 0x8200 || code === 0x8201) {
        const fin = c.u32() + c.i;
        const bloc = o.subarray(c.i, fin);
        const j = bloc.findIndex((v, k) => v === 0xff && bloc[k + 1] === 0xd8 && bloc[k + 2] === 0xff);
        if (j >= 0) { c.i += 26; const [tx, ty] = [c.i16(), (c.i += 2, c.i16())]; c.i = fin - bloc.length + 52; const r = c.rect(); const plein = r.d > r.g && r.b > r.h ? r : { g: 0, h: 0, d: cadre.d - cadre.g, b: cadre.b - cadre.h }; s.image(bytesToDataUrl(bloc.slice(j), 'image/jpeg'), plein.g + tx, plein.h + ty, plein.d - plein.g, plein.b - plein.h); photo = true; }
        c.i = fin;
      }
      // Le reste n'a pas d'effet visible : seule sa longueur compte.
      else if (code === 0x02 || code === 0x10) c.i += 8;
      else if (code === 0x05 || code === 0x08 || code === 0x15 || code === 0x16 || code === 0xa0) c.i += 2;
      else if (code === 0x06 || code === 0x0c) c.i += 4;
      else if (code === 0x11) c.i += 1;
      else if (code >= 0x12 && code <= 0x14) { if (c.u16() === 2) c.i += 14; else return null; }
      else if (code === 0x1d || code === 0x1f) c.i += 6;
      else if (code === 0xa1) { c.i += 2; c.sauter(c.u16()); }
      else if ((code >= 0x24 && code <= 0x2f) || (code >= 0x92 && code <= 0x97) || (code >= 0x9c && code <= 0x9f) || (code >= 0xa2 && code <= 0xaf)) c.sauter(c.u16());
      else if (code >= 0x35 && code <= 0x57 && !même) c.i += 8;
      else if (code >= 0x65 && code <= 0x67) c.i += 12;
      else if (code >= 0x6d && code <= 0x6f) c.i += 4;
      else if (code >= 0x75 && code <= 0x77) c.sauter(Math.max(0, c.u16() - 2));
      else if (code >= 0xd0 && code <= 0xfe) c.sauter(c.u32());
      else if (code >= 0x100 && code <= 0x7fff) c.i += (code >> 8) * 2;
      else if (code >= 0x8100) c.sauter(c.u32());
    }
    const svg = s.svg([cadre.g, cadre.h, cadre.d - cadre.g, cadre.b - cadre.h]);
    return svg ? bytesToDataUrl(new TextEncoder().encode(svg), 'image/svg+xml') : null;
  } catch {
    return null;
  }
}
