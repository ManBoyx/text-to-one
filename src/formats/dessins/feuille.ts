import { estPoliceDeSymboles, symbole } from '../symboles';

export type M = [number, number, number, number, number, number];
export const fois = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
export const UN: M = [1, 0, 0, 1, 0, 0];
export const n2 = (v: number): string => String(Math.round(v * 100) / 100 || 0);
export const hexa = (c: number): string => `#${[c & 255, (c >> 8) & 255, (c >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
const échapper = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface Plume { sorte: 'plume'; couleur: string; largeur: number; style: number; géométrique?: boolean }
export interface Pinceau { sorte: 'pinceau'; fond: string | null; hachure?: number; image?: string }
export interface Police { sorte: 'police'; nom: string; hauteur: number; gras: boolean; italique: boolean; souligné: boolean; barré: boolean; angle: number; symboles: boolean }
export type Outil = Plume | Pinceau | Police | { sorte: 'autre' };

interface État {
  plume: Plume; pinceau: Pinceau; police: Police;
  encre: string; papier: string; opaque: boolean; alignement: number; pairImpair: boolean;
  origine: [number, number]; étendue: [number, number]; vueOrigine: [number, number]; vueÉtendue: [number, number]; mode: number;
  monde: M; coupe: string; x: number; y: number; horaire: boolean;
}
const LIMITE = 12_000_000;

/** Une feuille de dessin en SVG, commune aux vieux formats de dessin (EMF, WMF, PICT). */
export class Feuille {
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
