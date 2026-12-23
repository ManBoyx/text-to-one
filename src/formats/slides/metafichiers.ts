import { gunzipSync, unzlibSync } from 'fflate';
import { bytesToDataUrl } from '../images';
import { estPoliceDeSymboles, symbole } from '../symboles';

/** Les dessins Windows (EMF et WMF) : une suite d'ordres de tracé, refaits ici en SVG. */

type M = [number, number, number, number, number, number];
const fois = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const UN: M = [1, 0, 0, 1, 0, 0];
const n2 = (v: number): string => String(Math.round(v * 100) / 100 || 0);
const hexa = (c: number): string => `#${[c & 255, (c >> 8) & 255, (c >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
const échapper = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Plume { sorte: 'plume'; couleur: string; largeur: number; style: number; géométrique?: boolean }
interface Pinceau { sorte: 'pinceau'; fond: string | null; hachure?: number; image?: string }
interface Police { sorte: 'police'; nom: string; hauteur: number; gras: boolean; italique: boolean; souligné: boolean; barré: boolean; angle: number; symboles: boolean }
type Outil = Plume | Pinceau | Police | { sorte: 'autre' };

interface État {
  plume: Plume; pinceau: Pinceau; police: Police;
  encre: string; papier: string; opaque: boolean; alignement: number; pairImpair: boolean;
  origine: [number, number]; étendue: [number, number]; vueOrigine: [number, number]; vueÉtendue: [number, number]; mode: number;
  monde: M; coupe: string; x: number; y: number; horaire: boolean;
}
const LIMITE = 12_000_000;

/** La feuille de dessin, commune aux deux formats. */
class Feuille {
  e: État = {
    plume: { sorte: 'plume', couleur: '#000000', largeur: 0, style: 0 }, pinceau: { sorte: 'pinceau', fond: '#ffffff' }, police: { sorte: 'police', nom: 'Arial', hauteur: -12, gras: false, italique: false, souligné: false, barré: false, angle: 0, symboles: false },
    encre: '#000000', papier: '#ffffff', opaque: true, alignement: 0, pairImpair: true, origine: [0, 0], étendue: [1, 1], vueOrigine: [0, 0], vueÉtendue: [1, 1], mode: 1, monde: UN, coupe: '', x: 0, y: 0, horaire: false,
  };
  private readonly pile: État[] = [];
  readonly outils = new Map<number, Outil>();
  private readonly morceaux: string[] = [];
  private readonly défs: string[] = [];
  private poids = 0;
  private n = 0;
  /** Les bords de tout ce qui est tracé, pour les dessins qui ne disent pas leur taille. */
  bords: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  /** Un chemin en cours de composition (entre « début » et « fin de chemin »). */
  chemin: string | null = null;
  prêt = '';

  get vide(): boolean { return !this.morceaux.length; }
  get plein(): boolean { return this.poids > LIMITE; }
  /** Pose un élément qui a son propre repère : la découpe, elle, reste celle de la feuille. */
  private poserDécoupé(s: string): void { this.poser(this.e.coupe ? `<g${this.coupe()}>${s}</g>` : s); }
  poser(s: string): void { this.poids += s.length; if (!this.plein) this.morceaux.push(s); }
  définir(s: (id: string) => string): string { const id = `d${++this.n}`; const t = s(id); this.poids += t.length; this.défs.push(t); return id; }

  garder(): void { if (this.pile.length < 200) this.pile.push(structuredClone(this.e)); }
  rendre(n: number): void { const i = n < 0 ? this.pile.length + n : n - 1; if (this.pile[i]) { this.e = this.pile[i]; this.pile.length = i; } }

  /** Des mesures du dessin à celles de la feuille. */
  matrice(): M {
    const { origine, étendue, vueOrigine, vueÉtendue, mode, monde } = this.e;
    let [kx, ky] = [1, 1];
    if (mode === 7 || mode === 8) { [kx, ky] = [vueÉtendue[0] / (étendue[0] || 1), vueÉtendue[1] / (étendue[1] || 1)]; if (mode === 7) { const k = Math.min(Math.abs(kx), Math.abs(ky)); [kx, ky] = [Math.sign(kx) * k, Math.sign(ky) * k]; } }
    else if (mode >= 2 && mode <= 6) { const k = { 2: 96 / 254, 3: 96 / 2540, 4: 0.96, 5: 0.096, 6: 96 / 1440 }[mode] ?? 1; [kx, ky] = [k, -k]; }
    return fois(monde, [kx, 0, 0, ky, vueOrigine[0] - origine[0] * kx, vueOrigine[1] - origine[1] * ky]);
  }
  pt(x: number, y: number, m = this.matrice()): [number, number] {
    const p: [number, number] = [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
    const b = this.bords;
    if (p[0] < b[0]) b[0] = p[0];
    if (p[1] < b[1]) b[1] = p[1];
    if (p[0] > b[2]) b[2] = p[0];
    if (p[1] > b[3]) b[3] = p[1];
    return p;
  }
  private échelle(): number { const m = this.matrice(); return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1; }

  ligneBrisée(p: number[], fermer = false, suite = false): string {
    const m = this.matrice();
    let s = '';
    for (let i = 0; i + 1 < p.length; i += 2) { const [x, y] = this.pt(p[i], p[i + 1], m); s += `${i || suite ? 'L' : 'M'}${n2(x)} ${n2(y)}`; }
    return s + (fermer ? 'Z' : '');
  }
  courbe(p: number[], suite = false): string {
    const m = this.matrice();
    const q: string[] = [];
    for (let i = 0; i + 1 < p.length; i += 2) { const [x, y] = this.pt(p[i], p[i + 1], m); q.push(`${n2(x)} ${n2(y)}`); }
    let s = suite ? '' : `M${q.shift() ?? '0 0'}`;
    for (let i = 0; i + 2 < q.length; i += 3) s += `C${q[i]} ${q[i + 1]} ${q[i + 2]}`;
    return s;
  }
  private fond(): string {
    const { fond, hachure, image } = this.e.pinceau;
    if (image) return `url(#${this.définir((id) => `<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse"><image href="${image}" width="8" height="8"/></pattern>`)})`;
    if (hachure !== undefined && fond) {
      const d = ['M0 4H8', 'M4 0V8', 'M0 0L8 8', 'M8 0L0 8', 'M0 4H8M4 0V8', 'M0 0L8 8M8 0L0 8'][hachure] ?? 'M0 4H8';
      const papier = this.e.opaque ? `<rect width="8" height="8" fill="${this.e.papier}"/>` : '';
      const k = Math.max(0.2, (this.bords[2] - this.bords[0]) / 600) || 1;
      return `url(#${this.définir((id) => `<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="scale(${n2(k)})">${papier}<path d="${d}" stroke="${fond}" fill="none"/></pattern>`)})`;
    }
    return fond ?? 'none';
  }
  private trait(): string {
    const { style, largeur, couleur, géométrique } = this.e.plume;
    if ((style & 15) === 5) return 'stroke="none"';
    const l = largeur * this.échelle();
    const mince = !largeur || l < 0.5;
    const pas = mince ? 1 : l;
    const tirets = ({ 1: [géométrique ? 3 : 18, géométrique ? 1 : 6], 2: [géométrique ? 1 : 3, géométrique ? 1 : 3], 3: [géométrique ? 3 : 9, géométrique ? 1 : 6, géométrique ? 1 : 3, géométrique ? 1 : 6], 4: [géométrique ? 3 : 9, 1, 1, 1, 1, 1] } as Record<number, number[]>)[style & 15];
    const bout = (style >> 8) & 15;
    const coin = (style >> 12) & 15;
    return `stroke="${couleur}" stroke-width="${mince ? 1 : n2(l)}"${mince ? ' vector-effect="non-scaling-stroke"' : ''}${tirets ? ` stroke-dasharray="${tirets.map((t) => n2(t * pas)).join(' ')}"` : ''} stroke-linecap="${tirets || bout === 1 ? (bout === 2 || !bout ? 'butt' : 'square') : bout === 2 ? 'butt' : 'round'}" stroke-linejoin="${coin === 1 ? 'bevel' : coin === 2 ? 'miter' : 'round'}"`;
  }
  /** Peint un tracé, ou l'ajoute au chemin en cours. */
  tracer(d: string, plein = true, contour = true): void {
    if (!d) return;
    if (this.chemin !== null) { this.chemin += d; return; }
    const fond = plein ? this.fond() : 'none';
    const trait = contour ? this.trait() : 'stroke="none"';
    if (fond === 'none' && trait === 'stroke="none"') return;
    this.poser(`<path d="${d}" fill="${fond}"${plein && this.e.pairImpair && fond !== 'none' ? ' fill-rule="evenodd"' : ''} ${trait}${this.coupe()}/>`);
  }
  private coupe(): string { return this.e.coupe ? ` clip-path="url(#${this.e.coupe})"` : ''; }
  couper(d: string, remplacer = false): void {
    if (this.n > 5000) return;
    const avant = remplacer ? '' : this.coupe();
    this.e.coupe = d ? this.définir((id) => `<clipPath id="${id}"${avant}><path d="${d}"/></clipPath>`) : '';
  }
  rectangle(g: number, h: number, d: number, b: number): string { return this.ligneBrisée([g, h, d, h, d, b, g, b], true); }
  ellipse(g: number, h: number, d: number, b: number): string {
    const [cx, cy, rx, ry, k] = [(g + d) / 2, (h + b) / 2, (d - g) / 2, (b - h) / 2, 0.5523];
    return `${this.courbe([cx + rx, cy, cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry, cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy, cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry, cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy])}Z`;
  }
  arrondi(g: number, h: number, d: number, b: number, ex: number, ey: number): string {
    const [rx, ry, k] = [Math.min(Math.abs(ex) / 2, Math.abs(d - g) / 2), Math.min(Math.abs(ey) / 2, Math.abs(b - h) / 2), 0.4477];
    const L = (x: number, y: number): string => this.ligneBrisée([x, y], false, true);
    const C = (...p: number[]): string => this.courbe(p, true);
    return this.ligneBrisée([g + rx, h]) + L(d - rx, h) + C(d - k * rx, h, d, h + k * ry, d, h + ry) + L(d, b - ry) + C(d, b - k * ry, d - k * rx, b, d - rx, b) + L(g + rx, b) + C(g + k * rx, b, g, b - k * ry, g, b - ry) + L(g, h + ry) + C(g, h + k * ry, g + k * rx, h, g + rx, h) + 'Z';
  }
  /** Un arc, du premier rayon au second ; `part` le ferme en corde ou en part. */
  arc(g: number, h: number, d: number, b: number, x1: number, y1: number, x2: number, y2: number, genre: 'arc' | 'corde' | 'part', suite = false): string {
    const [cx, cy, rx, ry] = [(g + d) / 2, (h + b) / 2, Math.abs(d - g) / 2 || 1, Math.abs(b - h) / 2 || 1];
    const a0 = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx);
    let a1 = Math.atan2((y2 - cy) / ry, (x2 - cx) / rx);
    if (this.e.horaire) { while (a1 <= a0) a1 += 2 * Math.PI; } else while (a1 >= a0) a1 -= 2 * Math.PI;
    return this.morceauDArc(cx, cy, rx, ry, a0, a1, suite) + (genre === 'part' ? this.ligneBrisée([cx, cy], true, true) : genre === 'corde' ? 'Z' : '');
  }
  morceauDArc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, suite: boolean): string {
    const n = Math.max(1, Math.min(16, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 4))));
    const pas = (a1 - a0) / n;
    const k = (4 / 3) * Math.tan(pas / 4);
    const p: number[] = [];
    for (let i = 0; i < n; i++) { const [u, z] = [a0 + i * pas, a0 + (i + 1) * pas]; p.push(cx + rx * (Math.cos(u) - k * Math.sin(u)), cy + ry * (Math.sin(u) + k * Math.cos(u)), cx + rx * (Math.cos(z) + k * Math.sin(z)), cy + ry * (Math.sin(z) - k * Math.cos(z)), cx + rx * Math.cos(z), cy + ry * Math.sin(z)); }
    this.e.x = cx + rx * Math.cos(a1);
    this.e.y = cy + ry * Math.sin(a1);
    return this.ligneBrisée([cx + rx * Math.cos(a0), cy + ry * Math.sin(a0)], false, suite) + this.courbe(p, true);
  }

  texte(brut: string, x: number, y: number, écarts: number[] | null): void {
    const { police: p, alignement, encre } = this.e;
    const s = p.symboles || estPoliceDeSymboles(p.nom) ? [...brut].map((c) => symbole(p.nom, c.charCodeAt(0)) || c).join('') : brut;
    if (alignement & 1) [x, y] = [this.e.x, this.e.y];
    const m = this.matrice();
    const [px, py] = this.pt(x, y, m);
    const [kx, ky] = [Math.hypot(m[0], m[1]) || 1, Math.hypot(m[2], m[3]) || 1];
    // Une hauteur positive compte aussi l'espace au-dessus des lettres.
    const corps = (p.hauteur < 0 ? -p.hauteur : p.hauteur / 1.15) * ky || 12;
    const rotation = -p.angle / 10 + (Math.atan2(m[1] * Math.sign(m[0] || 1), Math.abs(m[0]) || Math.abs(m[1])) * 180) / Math.PI;
    const dy = (alignement & 24) === 24 ? 0 : alignement & 8 ? -corps * 0.21 : corps * 0.9;
    const largeur = écarts ? écarts.reduce((a, b) => a + b, 0) * kx : 0;
    const dx = écarts ? ((alignement & 6) === 6 ? -largeur / 2 : alignement & 2 ? -largeur : 0) : 0;
    let cumul = dx;
    const xs = écarts && s.length > 1 && écarts.length >= s.length ? [...écarts.slice(0, s.length)].map((e) => { const v = cumul; cumul += e * kx; return n2(v); }).join(' ') : n2(dx);
    const ancre = !écarts && (alignement & 6) === 6 ? ' text-anchor="middle"' : !écarts && alignement & 2 ? ' text-anchor="end"' : '';
    if (alignement & 1) this.e.x += écarts ? écarts.reduce((a, b) => a + b, 0) : (corps * 0.5 * s.length) / kx;
    if (!s.trim()) return;
    const famille = p.nom.replace(/[^\p{L}\p{N} \-_.]/gu, '') || 'Arial';
    this.poserDécoupé(`<text transform="translate(${n2(px)} ${n2(py)})${Math.abs(rotation) > 0.05 ? ` rotate(${n2(rotation)})` : ''}" x="${xs}" y="${n2(dy)}" font-family="${estPoliceDeSymboles(famille) ? 'serif' : `'${famille}', ${/times|roman|serif|georgia|garamond|book/i.test(famille) ? 'serif' : 'sans-serif'}`}" font-size="${n2(corps)}"${p.gras ? ' font-weight="bold"' : ''}${p.italique ? ' font-style="italic"' : ''}${p.souligné || p.barré ? ` text-decoration="${[p.souligné && 'underline', p.barré && 'line-through'].filter(Boolean).join(' ')}"` : ''}${ancre} fill="${encre}" xml:space="preserve">${échapper(s)}</text>`);
  }
  /** Une image, étirée dans sa boîte. Les deux temps « masque puis image » de Windows sont rendus par des mélanges. */
  image(src: string, x: number, y: number, w: number, h: number, opération = 0xcc0020, opacité = 1): void {
    const m = this.matrice();
    const [[x0, y0], [x1, y1]] = [this.pt(x, y, m), this.pt(x + w, y + h, m)];
    const [L, H] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    if (!L || !H) return;
    const mélange = opération === 0x8800c6 ? 'multiply' : opération === 0xee0086 ? 'screen' : opération === 0x660046 ? 'difference' : '';
    const [sx, sy] = [x1 < x0 ? -1 : 1, y1 < y0 ? -1 : 1];
    this.poserDécoupé(`<image href="${src}" ${sx < 0 || sy < 0 ? `transform="translate(${n2(x0)} ${n2(y0)}) scale(${sx} ${sy})"` : `x="${n2(x0)}" y="${n2(y0)}"`} width="${n2(L)}" height="${n2(H)}" preserveAspectRatio="none"${opacité < 1 ? ` opacity="${n2(opacité)}"` : ''}${mélange ? ` style="mix-blend-mode:${mélange}"` : ''}/>`);
  }
  aplat(x: number, y: number, w: number, h: number, opération: number): void {
    const c = opération === 0x000042 ? '#000000' : opération === 0xff0062 ? '#ffffff' : opération === 0xf00021 ? this.fond() : null;
    if (c && c !== 'none') this.poser(`<path d="${this.rectangle(x, y, x + w, y + h)}" fill="${c}"${this.coupe()}/>`);
  }
  choisir(o: Outil | undefined): void { if (o && o.sorte !== 'autre') (this.e as unknown as Record<string, Outil>)[o.sorte] = o; }

  svg(cadre: [number, number, number, number]): string | null {
    const [x, y, w, h] = cadre;
    if (this.vide || !(w > 0) || !(h > 0) || ![x, y, w, h].every(Number.isFinite)) return null;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, w, h].map(n2).join(' ')}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="none">${this.défs.length ? `<defs>${this.défs.join('')}</defs>` : ''}${this.morceaux.join('')}</svg>`;
  }
}

/** Une image rangée sans en-tête de fichier : on le lui rend. `utile` : la partie du dessin employée. */
export function dibEnImage(o: Uint8Array, entête = 0, points = -1): string | null {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  if (entête + 40 > o.length) return null;
  const taille = v.getUint32(entête, true);
  if (taille < 12 || taille > 200) return null;
  const court = taille === 12;
  const [bits, compression] = [v.getUint16(entête + (court ? 10 : 14), true), court ? 0 : v.getUint32(entête + 16, true)];
  if (compression === 4 || compression === 5) { const d = points < 0 ? entête + taille : points; return bytesToDataUrl(o.slice(d), compression === 4 ? 'image/jpeg' : 'image/png'); }
  const employées = court ? 0 : v.getUint32(entête + 32, true);
  const palette = (bits <= 8 ? employées || 1 << bits : employées) * (court ? 3 : 4) + (compression === 3 && taille === 40 ? 12 : 0);
  const début = points < 0 ? entête + taille + palette : points;
  if (début > o.length) return null;
  const tête = o.subarray(entête, entête + taille + palette);
  const données = o.subarray(début);
  const f = new Uint8Array(14 + tête.length + données.length);
  const w = new DataView(f.buffer);
  f.set([0x42, 0x4d]);
  w.setUint32(2, f.length, true);
  w.setUint32(10, 14 + tête.length, true);
  f.set(tête, 14);
  f.set(données, 14 + tête.length);
  return bytesToDataUrl(f, 'image/bmp');
}

/** Lit des nombres sans jamais sortir du fichier. */
class Lecteur {
  private readonly v: DataView;
  constructor(readonly o: Uint8Array) { this.v = new DataView(o.buffer, o.byteOffset, o.byteLength); }
  u8 = (i: number): number => this.o[i] ?? 0;
  u16 = (i: number): number => (i >= 0 && i + 2 <= this.o.length ? this.v.getUint16(i, true) : 0);
  i16 = (i: number): number => (i >= 0 && i + 2 <= this.o.length ? this.v.getInt16(i, true) : 0);
  u32 = (i: number): number => (i >= 0 && i + 4 <= this.o.length ? this.v.getUint32(i, true) : 0);
  i32 = (i: number): number => (i >= 0 && i + 4 <= this.o.length ? this.v.getInt32(i, true) : 0);
  f32 = (i: number): number => { const x = i >= 0 && i + 4 <= this.o.length ? this.v.getFloat32(i, true) : 0; return Number.isFinite(x) ? x : 0; };
  latin(a: number, n: number): string { return new TextDecoder('windows-1252').decode(this.o.subarray(a, Math.min(this.o.length, a + n))); }
  utf16(a: number, n: number): string { return new TextDecoder('utf-16le').decode(this.o.subarray(a, Math.min(this.o.length, a + n * 2))); }
}

const DE_SÉRIE: Record<number, Outil> = {
  0: { sorte: 'pinceau', fond: '#ffffff' }, 1: { sorte: 'pinceau', fond: '#c0c0c0' }, 2: { sorte: 'pinceau', fond: '#808080' }, 3: { sorte: 'pinceau', fond: '#404040' }, 4: { sorte: 'pinceau', fond: '#000000' }, 5: { sorte: 'pinceau', fond: null },
  6: { sorte: 'plume', couleur: '#ffffff', largeur: 0, style: 0 }, 7: { sorte: 'plume', couleur: '#000000', largeur: 0, style: 0 }, 8: { sorte: 'plume', couleur: '#000000', largeur: 0, style: 5 },
};

function dessinerEmf(l: Lecteur): string | null {
  const s = new Feuille();
  const { e: _d, outils } = s;
  const [cadre, bornes] = [[24, 28, 32, 36].map(l.i32), [8, 12, 16, 20].map(l.i32)];
  const [pixels, mm] = [[72, 76].map(l.i32), [80, 84].map(l.i32)];
  const points = (i: number, n: number, court: boolean): number[] => { const p: number[] = []; const max = Math.min(n, 200000); for (let k = 0; k < max && i < l.o.length; k++, i += court ? 4 : 8) p.push(court ? l.i16(i) : l.i32(i), court ? l.i16(i + 2) : l.i32(i + 4)); return p; };
  const suivre = (p: number[]): void => { if (p.length > 1) [s.e.x, s.e.y] = p.slice(-2); };
  const dib = (i: number, tête: number, bits: number): string | null => (l.u32(i + tête) ? dibEnImage(l.o, i + l.u32(i + tête), i + l.u32(i + bits)) : null);
  const police = (i: number): Police => ({ sorte: 'police', nom: l.utf16(i + 28, 32).replace(/\0.*$/s, '') || 'Arial', hauteur: l.i32(i) || -12, angle: l.i32(i + 8), gras: l.i32(i + 16) >= 600, italique: !!l.u8(i + 20), souligné: !!l.u8(i + 21), barré: !!l.u8(i + 22), symboles: l.u8(i + 23) === 2 });
  for (let i = 0, vus = 0; i + 8 <= l.o.length && vus < 400000 && !s.plein; vus++) {
    const [type, taille] = [l.u32(i), l.u32(i + 4)];
    if (taille < 8 || type === 14) break;
    const a = i + 8;
    const e = s.e;
    const court = type >= 85 && type <= 91;
    switch (type) {
      case 2: case 85: { const p = points(a + 20, l.u32(a + 16), court); s.tracer(s.courbe(p), false); break; }
      case 3: case 86: s.tracer(s.ligneBrisée(points(a + 20, l.u32(a + 16), court), true)); break;
      case 4: case 87: s.tracer(s.ligneBrisée(points(a + 20, l.u32(a + 16), court)), false); break;
      case 5: case 88: { const p = points(a + 20, l.u32(a + 16), court); s.tracer((s.chemin ? '' : s.ligneBrisée([e.x, e.y])) + s.courbe(p, true), false); suivre(p); break; }
      case 6: case 89: { const p = points(a + 20, l.u32(a + 16), court); s.tracer((s.chemin ? '' : s.ligneBrisée([e.x, e.y])) + s.ligneBrisée(p, false, true), false); suivre(p); break; }
      case 7: case 8: case 90: case 91: {
        const n = Math.min(l.u32(a + 16), 50000);
        let k = a + 24 + n * 4;
        let d = '';
        for (let q = 0; q < n && k < i + taille; q++) { const c = l.u32(a + 24 + q * 4); d += s.ligneBrisée(points(k, c, court), type === 8 || type === 91); k += c * (court ? 4 : 8); }
        s.tracer(d, type === 8 || type === 91);
        break;
      }
      case 9: e.étendue = [l.i32(a), l.i32(a + 4)]; break;
      case 10: e.origine = [l.i32(a), l.i32(a + 4)]; break;
      case 11: e.vueÉtendue = [l.i32(a), l.i32(a + 4)]; break;
      case 12: e.vueOrigine = [l.i32(a), l.i32(a + 4)]; break;
      case 17: e.mode = l.u32(a); break;
      case 18: e.opaque = l.u32(a) === 2; break;
      case 19: e.pairImpair = l.u32(a) !== 2; break;
      case 22: e.alignement = l.u32(a); break;
      case 24: e.encre = hexa(l.u32(a)); break;
      case 25: e.papier = hexa(l.u32(a)); break;
      case 27: [e.x, e.y] = [l.i32(a), l.i32(a + 4)]; if (s.chemin !== null) s.chemin += s.ligneBrisée([e.x, e.y]); break;
      case 30: s.couper(s.rectangle(l.i32(a), l.i32(a + 4), l.i32(a + 8), l.i32(a + 12))); break;
      case 31: e.vueÉtendue = [(e.vueÉtendue[0] * l.i32(a)) / (l.i32(a + 4) || 1), (e.vueÉtendue[1] * l.i32(a + 8)) / (l.i32(a + 12) || 1)]; break;
      case 32: e.étendue = [(e.étendue[0] * l.i32(a)) / (l.i32(a + 4) || 1), (e.étendue[1] * l.i32(a + 8)) / (l.i32(a + 12) || 1)]; break;
      case 33: s.garder(); break;
      case 34: s.rendre(l.i32(a)); break;
      case 35: e.monde = [0, 4, 8, 12, 16, 20].map((k) => l.f32(a + k)) as M; break;
      case 36: { const m = [0, 4, 8, 12, 16, 20].map((k) => l.f32(a + k)) as M; const mode = l.u32(a + 24); e.monde = mode === 1 ? UN : mode === 2 ? fois(m, e.monde) : mode === 3 ? fois(e.monde, m) : m; break; }
      case 37: { const n = l.u32(a); s.choisir(n & 0x80000000 ? DE_SÉRIE[n & 0xff] : outils.get(n)); break; }
      case 38: outils.set(l.u32(a), { sorte: 'plume', style: l.u32(a + 4), largeur: l.i32(a + 8), couleur: hexa(l.u32(a + 16)) }); break;
      case 95: outils.set(l.u32(a), { sorte: 'plume', style: l.u32(a + 20), largeur: l.u32(a + 20) & 0x10000 ? l.u32(a + 24) : 0, couleur: hexa(l.u32(a + 32)), géométrique: true }); break;
      case 39: { const style = l.u32(a + 4); outils.set(l.u32(a), { sorte: 'pinceau', fond: style === 1 ? null : hexa(l.u32(a + 8)), ...(style === 2 ? { hachure: l.u32(a + 12) } : {}) }); break; }
      case 93: case 94: { const image = l.u32(a + 8) ? dibEnImage(l.o, i + l.u32(a + 8), i + l.u32(a + 16)) : null; outils.set(l.u32(a), { sorte: 'pinceau', fond: '#808080', ...(image ? { image } : {}) }); break; }
      case 40: outils.delete(l.u32(a)); break;
      case 41: { const [cx, cy, r, d, da] = [l.i32(a), l.i32(a + 4), l.u32(a + 8), l.f32(a + 12), l.f32(a + 16)]; const rad = -Math.PI / 180; const avant = s.ligneBrisée([e.x, e.y], false, !!s.chemin); s.tracer(avant + s.morceauDArc(cx, cy, r, r, d * rad, (d + da) * rad, true), false); break; }
      case 42: s.tracer(s.ellipse(...([0, 4, 8, 12].map((k) => l.i32(a + k)) as [number, number, number, number]))); break;
      case 43: s.tracer(s.rectangle(...([0, 4, 8, 12].map((k) => l.i32(a + k)) as [number, number, number, number]))); break;
      case 44: s.tracer(s.arrondi(...([0, 4, 8, 12, 16, 20].map((k) => l.i32(a + k)) as [number, number, number, number, number, number]))); break;
      case 45: case 46: case 47: case 55: { const v = [0, 4, 8, 12, 16, 20, 24, 28].map((k) => l.i32(a + k)) as [number, number, number, number, number, number, number, number]; const suite = type === 55; const avant = suite && !s.chemin ? s.ligneBrisée([e.x, e.y]) : ''; s.tracer(avant + s.arc(...v, type === 46 ? 'corde' : type === 47 ? 'part' : 'arc', suite), type === 46 || type === 47); break; }
      case 54: { const p = [l.i32(a), l.i32(a + 4)]; s.tracer(s.chemin !== null ? s.ligneBrisée(p, false, !!s.chemin) : s.ligneBrisée([e.x, e.y, ...p]), false); suivre(p); break; }
      case 57: e.horaire = l.u32(a) === 2; break;
      case 59: s.chemin = ''; break;
      case 60: s.prêt = s.chemin ?? ''; s.chemin = null; break;
      case 61: if (s.chemin) s.chemin += 'Z'; break;
      case 62: s.tracer(s.prêt, true, false); s.prêt = ''; break;
      case 63: s.tracer(s.prêt); s.prêt = ''; break;
      case 64: s.tracer(s.prêt, false); s.prêt = ''; break;
      case 67: s.couper(s.prêt, l.u32(a) === 5); s.prêt = ''; break;
      case 75: {
        const [n, mode] = [l.u32(a), l.u32(a + 4)];
        if (n < 32) { if (mode === 5) s.couper('', true); break; }
        let d = '';
        const identité: M = UN;
        for (let q = 0; q < Math.min(l.u32(a + 16), 2000); q++) { const [g, h, dr, b] = [0, 4, 8, 12].map((k) => l.i32(a + 40 + q * 16 + k)); const [[x0, y0], [x1, y1]] = [s.pt(g, h, identité), s.pt(dr, b, identité)]; d += `M${n2(x0)} ${n2(y0)}H${n2(x1)}V${n2(y1)}H${n2(x0)}Z`; }
        if (mode === 1 || mode === 5) s.couper(d || 'M0 0', mode === 5);
        break;
      }
      case 76: case 77: { const [x, y, w, h, op] = [l.i32(a + 16), l.i32(a + 20), l.i32(a + 24), l.i32(a + 28), l.u32(a + 32)]; const src = dib(i, 84, 92); if (src) s.image(src, x, y, w, h, op); else s.aplat(x, y, w, h, op); break; }
      case 80: { const src = dib(i, 48, 56); if (src) s.image(src, l.i32(a + 16), l.i32(a + 20), l.i32(a + 32), l.i32(a + 36)); break; }
      case 81: { const src = dib(i, 48, 56); const [w, h] = [l.i32(a + 64), l.i32(a + 68)]; if (src) s.image(src, l.i32(a + 16), l.i32(a + 20), w, h, l.u32(a + 60)); else s.aplat(l.i32(a + 16), l.i32(a + 20), w, h, l.u32(a + 60)); break; }
      case 114: case 116: { const src = dib(i, 84, 92); if (src) s.image(src, l.i32(a + 16), l.i32(a + 20), l.i32(a + 24), l.i32(a + 28), 0xcc0020, type === 114 ? l.u8(a + 34) / 255 : 1); break; }
      case 82: outils.set(l.u32(a), police(a + 4)); break;
      case 83: case 84: {
        const [x, y, n, où, options, dx] = [l.i32(a + 28), l.i32(a + 32), Math.min(l.u32(a + 36), 20000), l.u32(a + 40), l.u32(a + 44), l.u32(a + 64)];
        const texte = type === 84 ? l.utf16(i + où, n) : l.latin(i + où, n);
        if (options & 2) s.poser(`<path d="${s.rectangle(l.i32(a + 48), l.i32(a + 52), l.i32(a + 56), l.i32(a + 60))}" fill="${e.papier}"/>`);
        if (n) s.texte(texte, x, y, dx ? Array.from({ length: n }, (_, k) => l.i32(i + dx + k * 4)) : null);
        break;
      }
      default: break;
    }
    i += taille;
  }
  // La taille voulue est donnée en centièmes de millimètre ; les tracés, en points de l'écran d'origine.
  const k = [0, 1].map((n) => pixels[n] / (mm[n] || 1) / 100);
  const [x, y, w, h] = [cadre[0] * k[0], cadre[1] * k[1], (cadre[2] - cadre[0]) * k[0], (cadre[3] - cadre[1]) * k[1]];
  const b = s.bords;
  return s.svg(w > 0.5 && h > 0.5 ? [x, y, w, h] : bornes[2] > bornes[0] ? [bornes[0], bornes[1], bornes[2] - bornes[0], bornes[3] - bornes[1]] : [b[0], b[1], b[2] - b[0], b[3] - b[1]]);
}

function dessinerWmf(l: Lecteur, bornes: number[] | null): string | null {
  let i = 0;
  if (l.u32(0) === 0x9ac6cdd7) { bornes = [6, 8, 10, 12].map(l.i16); i = 22; }
  if (l.u16(i + 2) !== 9) return null;
  i += l.u16(i + 2) * 2;
  const s = new Feuille();
  s.e.mode = 8;
  let calée = false;
  /** Le premier cadre annoncé donne la taille de la feuille ; les suivants s'étirent dedans. */
  const caler = (): void => { s.e.vueÉtendue = [Math.abs(s.e.étendue[0]), Math.abs(s.e.étendue[1])]; };
  if (bornes && bornes[2] !== bornes[0]) { s.e.origine = [bornes[0], bornes[1]]; s.e.étendue = [bornes[2] - bornes[0], bornes[3] - bornes[1]]; }
  caler();
  const { outils } = s;
  const ranger = (o: Outil): void => { let n = 0; while (outils.has(n)) n++; outils.set(n, o); };
  const points = (a: number, n: number): number[] => Array.from({ length: Math.min(n, 60000) * 2 }, (_, k) => l.i16(a + k * 2));
  for (let vus = 0; i + 6 <= l.o.length && vus < 400000 && !s.plein; vus++) {
    const [taille, type] = [l.u32(i) * 2, l.u16(i + 4)];
    if (taille < 6 || type === 0) break;
    const a = i + 6;
    const e = s.e;
    const p = (n: number): number => l.i16(a + n * 2); // les paramètres sont écrits à l'envers
    switch (type) {
      case 0x20b: e.origine = [p(1), p(0)]; break;
      case 0x20c: { const neuf: [number, number] = [p(1), p(0)]; if (neuf[0] && neuf[1]) { e.étendue = neuf; if (!calée) { calée = true; caler(); } } break; }
      case 0x20f: e.origine = [e.origine[0] + p(1), e.origine[1] + p(0)]; break;
      case 0x410: e.étendue = [(e.étendue[0] * p(3)) / (p(2) || 1), (e.étendue[1] * p(1)) / (p(0) || 1)]; break;
      case 0x102: e.opaque = l.u16(a) === 2; break;
      case 0x106: e.pairImpair = l.u16(a) !== 2; break;
      case 0x12e: e.alignement = l.u16(a); break;
      case 0x201: e.papier = hexa(l.u32(a)); break;
      case 0x209: e.encre = hexa(l.u32(a)); break;
      case 0x1e: s.garder(); break;
      case 0x127: s.rendre(p(0)); break;
      case 0x214: [e.x, e.y] = [p(1), p(0)]; break;
      case 0x213: s.tracer(s.ligneBrisée([e.x, e.y, p(1), p(0)]), false); [e.x, e.y] = [p(1), p(0)]; break;
      case 0x324: s.tracer(s.ligneBrisée(points(a + 2, l.u16(a)), true)); break;
      case 0x325: s.tracer(s.ligneBrisée(points(a + 2, l.u16(a))), false); break;
      case 0x538: { const n = l.u16(a); let k = a + 2 + n * 2; let d = ''; for (let q = 0; q < n && k < i + taille; q++) { const c = l.u16(a + 2 + q * 2); d += s.ligneBrisée(points(k, c), true); k += c * 4; } s.tracer(d); break; }
      case 0x41b: s.tracer(s.rectangle(p(3), p(2), p(1), p(0))); break;
      case 0x418: s.tracer(s.ellipse(p(3), p(2), p(1), p(0))); break;
      case 0x61c: s.tracer(s.arrondi(p(5), p(4), p(3), p(2), p(1), p(0))); break;
      case 0x817: case 0x81a: case 0x830: s.tracer(s.arc(p(7), p(6), p(5), p(4), p(3), p(2), p(1), p(0), type === 0x81a ? 'part' : type === 0x830 ? 'corde' : 'arc'), type !== 0x817); break;
      case 0x416: s.couper(s.rectangle(p(3), p(2), p(1), p(0))); break;
      case 0x12c: if (!l.u16(a)) s.couper('', true); break;
      case 0x61d: s.aplat(p(5), p(4), p(3), p(2), l.u32(a)); break;
      case 0x2fa: ranger({ sorte: 'plume', style: l.u16(a), largeur: Math.abs(l.i16(a + 2)), couleur: hexa(l.u32(a + 6)) }); break;
      case 0x2fc: { const style = l.u16(a); ranger({ sorte: 'pinceau', fond: style === 1 ? null : hexa(l.u32(a + 2)), ...(style === 2 ? { hachure: l.u16(a + 6) } : {}) }); break; }
      case 0x2fb: ranger({ sorte: 'police', hauteur: l.i16(a) || -12, angle: l.i16(a + 4), gras: l.i16(a + 8) >= 600, italique: !!l.u8(a + 10), souligné: !!l.u8(a + 11), barré: !!l.u8(a + 12), symboles: l.u8(a + 13) === 2, nom: l.latin(a + 18, 32).replace(/\0.*$/s, '') || 'Arial' }); break;
      case 0x142: { const image = dibEnImage(l.o.subarray(a + 4, i + taille)); ranger({ sorte: 'pinceau', fond: '#808080', ...(image ? { image } : {}) }); break; }
      case 0xf7: case 0x1f9: case 0x6ff: ranger({ sorte: 'autre' }); break;
      case 0x12d: s.choisir(outils.get(l.u16(a))); break;
      case 0x1f0: outils.delete(l.u16(a)); break;
      case 0x521: { const n = l.u16(a); const k = a + 2 + n + (n & 1); s.texte(l.latin(a + 2, n), l.i16(k + 2), l.i16(k), null); break; }
      case 0xa32: {
        const [y, x, n, options] = [p(0), p(1), l.u16(a + 4), l.u16(a + 6)];
        const texte = a + 8 + (options & 6 ? 8 : 0);
        const dx = texte + n + (n & 1);
        if (options & 2) s.poser(`<path d="${s.rectangle(l.i16(a + 8), l.i16(a + 10), l.i16(a + 12), l.i16(a + 14))}" fill="${e.papier}"/>`);
        if (n) s.texte(l.latin(texte, n), x, y, dx + n * 2 <= i + taille ? Array.from({ length: n }, (_, k) => l.i16(dx + k * 2)) : null);
        break;
      }
      case 0xf43: { const src = dibEnImage(l.o.subarray(a + 22, i + taille)); if (src) s.image(src, p(10), p(9), p(8), p(7), l.u32(a)); break; }
      case 0xb41: { const src = taille > 26 ? dibEnImage(l.o.subarray(a + 20, i + taille)) : null; if (src) s.image(src, p(9), p(8), p(7), p(6), l.u32(a)); else s.aplat(p(9), p(8), p(7), p(6), l.u32(a)); break; }
      case 0x940: { const src = taille > 24 ? dibEnImage(l.o.subarray(a + 16, i + taille)) : null; if (src) s.image(src, p(7), p(6), p(5), p(4), l.u32(a)); else s.aplat(p(8), p(7), p(6), p(5), l.u32(a)); break; }
      default: break;
    }
    i += taille;
  }
  const b = s.bords;
  const [w, h] = s.e.vueÉtendue;
  return s.svg(calée || bornes ? [0, 0, w, h] : [b[0], b[1], b[2] - b[0], b[3] - b[1]]);
}

/** Refait en SVG un dessin EMF ou WMF (compressé ou non) ; rien si le fichier n'en est pas un, ou s'il ne trace rien. */
export function dessinWindows(octets: Uint8Array, bornes: number[] | null = null): string | null {
  try {
    let o = octets;
    if (o[0] === 0x1f && o[1] === 0x8b) o = gunzipSync(o);
    const l = new Lecteur(o);
    const svg = l.u32(0) === 1 && l.u32(40) === 0x464d4520 ? dessinerEmf(l) : dessinerWmf(l, bornes);
    return svg ? bytesToDataUrl(new TextEncoder().encode(svg), 'image/svg+xml') : null;
  } catch {
    return null;
  }
}

/** Un dessin rangé dans un fichier .ppt : sa boîte porte ses bornes, et son contenu est le plus souvent compressé. */
export function dessinDeBloc(o: Uint8Array, a: number, b: number, rang: number, type: number): string | null {
  const l = new Lecteur(o);
  const d = a + (rang & 1 ? 32 : 16);
  if (type === 0xf01f) return dibEnImage(o.subarray(d + 1, b));
  if (type !== 0xf01a && type !== 0xf01b) return null;
  let données = o.subarray(d + 34, Math.min(b, d + 34 + l.u32(d + 28)));
  try { if (l.u8(d + 32) === 0) données = unzlibSync(données); } catch { return null; }
  return dessinWindows(données, [4, 8, 12, 16].map((k) => l.i32(d + k)));
}
