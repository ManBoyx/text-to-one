/**
 * Les formes des présentations : chaque forme porte son nom DrawingML (« roundRect », « rightArrow »…), pour l'aller-retour
 * avec PowerPoint, et sait dessiner son contour. Les tracés n'emploient que M, L, C et Z en coordonnées absolues :
 * les exports et les redimensionnements peuvent ainsi les relire sans interpréter des arcs.
 */

export interface Trait {
  d: string;
  /** Peint l'intérieur (oui par défaut). */
  fond?: boolean;
  /** Trace le contour (oui par défaut). */
  trait?: boolean;
  /** Éclaircit (positif) ou assombrit (négatif) le fond, pour les faces d'un cube ou d'un cadre biseauté. */
  ton?: number;
}

/** Un petit losange jaune qui règle une proportion de la forme. */
export interface PoignéeDeForme {
  place: (w: number, h: number, a: number[]) => [number, number];
  /** Les nouvelles proportions quand on amène la poignée en (x, y). */
  régler: (x: number, y: number, w: number, h: number, a: number[]) => number[];
}

export type GroupeDeFormes = 'Lignes' | 'Rectangles' | 'Formes de base' | 'Flèches' | 'Équations' | 'Organigrammes' | 'Étoiles et bannières' | 'Bulles et légendes';

export interface Forme {
  id: string;
  nom: string;
  groupe: GroupeDeFormes;
  /** Proportions par défaut, dans les unités de DrawingML (100000 = 100 %, ou 60000 par degré). */
  adj: number[];
  tracé: (w: number, h: number, a: number[]) => string | Trait[];
  /** Le cadre du texte : gauche, haut, droite, bas. */
  texte?: (w: number, h: number, a: number[]) => [number, number, number, number];
  poignées?: PoignéeDeForme[];
}

const n2 = (n: number): string => String(Math.round(n * 100) / 100 || 0);
const borner = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const RAD = Math.PI / 180;
/** Un soixante millième de degré, l'unité d'angle de DrawingML. */
const DEG = 60000;

/** Construit un tracé comme le fait DrawingML : chaque arc part du point courant. */
export class Crayon {
  private s = '';
  private x = 0;
  private y = 0;
  private départ: [number, number] = [0, 0];

  m(x: number, y: number): this {
    this.s += `M${n2(x)} ${n2(y)}`;
    this.départ = [x, y];
    return this.à(x, y);
  }
  l(...points: number[]): this {
    for (let i = 0; i + 1 < points.length; i += 2) {
      this.s += `L${n2(points[i])} ${n2(points[i + 1])}`;
      this.à(points[i], points[i + 1]);
    }
    return this;
  }
  c(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.s += `C${[x1, y1, x2, y2, x, y].map(n2).join(' ')}`;
    return this.à(x, y);
  }
  q(x1: number, y1: number, x: number, y: number): this {
    return this.c(this.x + ((x1 - this.x) * 2) / 3, this.y + ((y1 - this.y) * 2) / 3, x + ((x1 - x) * 2) / 3, y + ((y1 - y) * 2) / 3, x, y);
  }
  /** Un arc d'ellipse de rayons rx et ry, depuis l'angle `début`, sur `ouverture` degrés (sens des aiguilles d'une montre). */
  arc(rx: number, ry: number, début: number, ouverture: number): this {
    if (!(rx > 0) || !(ry > 0) || !ouverture) return this;
    // L'angle est celui que l'on voit : sur une ellipse, il diffère de l'angle de la formule.
    const vu = (deg: number) => {
      const tours = Math.round(deg / 360) * 360;
      const r = (deg - tours) * RAD;
      return Math.atan2(rx * Math.sin(r), ry * Math.cos(r)) + tours * RAD;
    };
    const t0 = vu(début);
    const plein = Math.abs(ouverture) >= 359.999;
    let t1 = plein ? t0 + Math.sign(ouverture) * 2 * Math.PI : vu(début + ouverture);
    if (ouverture > 0 && t1 < t0) t1 += 2 * Math.PI;
    if (ouverture < 0 && t1 > t0) t1 -= 2 * Math.PI;
    const [cx, cy] = [this.x - rx * Math.cos(t0), this.y - ry * Math.sin(t0)];
    const morceaux = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2) - 1e-6));
    const pas = (t1 - t0) / morceaux;
    const k = (4 / 3) * Math.tan(pas / 4);
    for (let i = 0; i < morceaux; i++) {
      const [a, b] = [t0 + i * pas, t0 + (i + 1) * pas];
      const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
      this.c(cx + rx * (ca - k * sa), cy + ry * (sa + k * ca), cx + rx * (cb + k * sb), cy + ry * (sb - k * cb), cx + rx * cb, cy + ry * sb);
    }
    return this;
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, inverse = false): this {
    return this.m(cx - rx, cy).arc(rx, ry, 180, inverse ? -360 : 360).z();
  }
  rect(x: number, y: number, w: number, h: number): this {
    return this.m(x, y).l(x + w, y, x + w, y + h, x, y + h).z();
  }
  z(): this {
    this.s += 'Z';
    return this.à(...this.départ);
  }
  private à(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }
  get d(): string {
    return this.s;
  }
  get point(): [number, number] {
    return [this.x, this.y];
  }
}
const T = (): Crayon => new Crayon();
const poly = (...points: number[]): string => T().m(points[0], points[1]).l(...points.slice(2)).z().d;

const ss = Math.min;
/** Une proportion limitée à [0, max], ramenée à 1. */
const p = (v: number | undefined, max = 100000): number => borner(v ?? 0, 0, max) / 100000;

/** Un rectangle dont chaque coin (haut gauche, haut droit, bas droit, bas gauche) est arrondi ou coupé. */
function coins(w: number, h: number, rayons: [number, number, number, number], coupés: [boolean, boolean, boolean, boolean] = [false, false, false, false]): string {
  const [a, b, c, d] = rayons;
  const t = T().m(0, a);
  if (a) coupés[0] ? t.l(a, 0) : t.arc(a, a, 180, 90);
  t.l(w - b, 0);
  if (b) coupés[1] ? t.l(w, b) : t.arc(b, b, 270, 90);
  t.l(w, h - c);
  if (c) coupés[2] ? t.l(w - c, h) : t.arc(c, c, 0, 90);
  t.l(d, h);
  if (d) coupés[3] ? t.l(0, h - d) : t.arc(d, d, 90, 90);
  return t.z().d;
}

/** Un polygone régulier, étiré pour remplir sa boîte. */
function régulier(n: number, w: number, h: number, départ = -90): string {
  const pts = Array.from({ length: n }, (_, i) => [Math.cos((départ + (i * 360) / n) * RAD), Math.sin((départ + (i * 360) / n) * RAD)]);
  const [xs, ys] = [pts.map((q) => q[0]), pts.map((q) => q[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return poly(...pts.flatMap(([x, y]) => [((x - x0) / (x1 - x0)) * w, ((y - y0) / (y1 - y0)) * h]));
}
/** Une étoile à n branches ; `creux` est le rayon intérieur (50000 = le bord). */
function étoile(n: number, w: number, h: number, creux: number): string {
  const r = borner(creux, 0, 50000) / 50000;
  // PowerPoint élargit les étoiles dont les pointes ne touchent pas les quatre bords, pour remplir la boîte.
  const [kx, ky] = ({ 5: [1.05146, 1.10557], 6: [1.1547, 1], 7: [1.02572, 1.0521], 10: [1.05146, 1] } as Record<number, [number, number]>)[n] ?? [1, 1];
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const angle = (-90 + (i * 180) / n) * RAD;
    const k = i % 2 ? r : 1;
    pts.push(w / 2 + (w / 2) * kx * k * Math.cos(angle), (h / 2) * ky * (1 + k * Math.sin(angle)));
  }
  return poly(...pts);
}

const plein = (w: number, h: number): [number, number, number, number] => [0, 0, w, h];
const rond = (w: number, h: number): [number, number, number, number] => [w * 0.1464, h * 0.1464, w * 0.8536, h * 0.8536];
const marge = (m: number) => (w: number, h: number): [number, number, number, number] => [w * m, h * m, w * (1 - m), h * (1 - m)];

/** Une poignée qui glisse le long d'un bord : la proportion se mesure sur le plus petit côté, la largeur ou la hauteur. */
const surX = (i: number, x: (w: number, h: number, v: number) => number, v: (x: number, w: number, h: number) => number, y: (w: number, h: number) => number = () => 0, max = 50000): PoignéeDeForme => ({
  place: (w, h, a) => [x(w, h, borner(a[i], 0, max) / 100000), y(w, h)],
  régler: (px, _y, w, h, a) => a.map((b, k) => (k === i ? Math.round(borner(v(px, w, h) * 100000, 0, max)) : b)),
});
const surY = (i: number, y: (w: number, h: number, v: number) => number, v: (y: number, w: number, h: number) => number, x: (w: number, h: number) => number = () => 0, max = 50000): PoignéeDeForme => ({
  place: (w, h, a) => [x(w, h), y(w, h, borner(a[i], 0, max) / 100000)],
  régler: (_x, py, w, h, a) => a.map((b, k) => (k === i ? Math.round(borner(v(py, w, h) * 100000, 0, max)) : b)),
});
const coin = (i = 0, max = 50000): PoignéeDeForme => surX(i, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), () => 0, max);
const coinDroit = (i = 0, max = 50000): PoignéeDeForme => surX(i, (w, h, v) => w - ss(w, h) * v, (x, w, h) => (w - x) / ss(w, h), () => 0, max);
/** La pointe d'une bulle, libre dans les deux sens. */
const pointe: PoignéeDeForme = {
  place: (w, h, a) => [w / 2 + (w * a[0]) / 100000, h / 2 + (h * a[1]) / 100000],
  régler: (x, y, w, h, a) => [Math.round(((x - w / 2) / w) * 100000), Math.round(((y - h / 2) / h) * 100000), ...a.slice(2)],
};
/** Un angle qu'on fait tourner autour du centre. */
const angulaire = (i: number): PoignéeDeForme => ({
  place: (w, h, a) => {
    const r = (a[i] / DEG) * RAD;
    const t = Math.atan2(w * Math.sin(r), h * Math.cos(r));
    return [w / 2 + (w / 2) * Math.cos(t), h / 2 + (h / 2) * Math.sin(t)];
  },
  régler: (x, y, w, h, a) => a.map((b, k) => (k === i ? Math.round((((Math.atan2(y - h / 2, x - w / 2) / RAD + 360) % 360) * DEG) / 1000) * 1000 : b)),
});

/** Le point d'une ellipse vu sous cet angle (degrés). */
function surEllipse(w: number, h: number, deg: number): [number, number] {
  const r = deg * RAD;
  const t = Math.atan2(w * Math.sin(r), h * Math.cos(r));
  return [w / 2 + (w / 2) * Math.cos(t), h / 2 + (h / 2) * Math.sin(t)];
}
const ouverture = (a: number, b: number): number => {
  const o = (((b - a) / DEG) % 360 + 360) % 360;
  return o || 360;
};

// ---------- Flèches droites, dans les quatre sens ----------

type Sens = 'droite' | 'gauche' | 'haut' | 'bas';
/** Dessine vers la droite dans une boîte tournée, puis remet les points dans le bon sens. */
function tourner(sens: Sens, w: number, h: number, dessin: (l: number, e: number) => number[]): string {
  const couché = sens === 'droite' || sens === 'gauche';
  const pts = dessin(couché ? w : h, couché ? h : w);
  const sortie: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const [x, y] = [pts[i], pts[i + 1]];
    if (sens === 'droite') sortie.push(x, y);
    else if (sens === 'gauche') sortie.push(w - x, y);
    else if (sens === 'bas') sortie.push(y, x);
    else sortie.push(y, h - x);
  }
  return poly(...sortie);
}
const flèche = (a: number[]) => (l: number, e: number): number[] => {
  const tige = p(a[0]) * e;
  const tête = Math.min(l, p(a[1], (100000 * l) / ss(l, e)) * ss(l, e));
  const [h0, h1] = [(e - tige) / 2, (e + tige) / 2];
  return [0, h0, l - tête, h0, l - tête, 0, l, e / 2, l - tête, e, l - tête, h1, 0, h1];
};
const poignéesDeFlèche = (sens: Sens): PoignéeDeForme[] => {
  const lire = (x: number, y: number, w: number, h: number): [number, number, number, number] => (sens === 'droite' ? [x, y, w, h] : sens === 'gauche' ? [w - x, y, w, h] : sens === 'bas' ? [y, x, h, w] : [h - y, x, h, w]);
  const poser = (x: number, y: number, w: number, h: number): [number, number] => (sens === 'droite' ? [x, y] : sens === 'gauche' ? [w - x, y] : sens === 'bas' ? [y, x] : [y, h - x]);
  const dims = (w: number, h: number) => (sens === 'droite' || sens === 'gauche' ? [w, h] : [h, w]);
  return [
    { place: (w, h, a) => { const [l, e] = dims(w, h); return poser(l - Math.min(l, p(a[1], 1e7) * ss(l, e)), (e * (1 - p(a[0]))) / 2, w, h); },
      régler: (x, y, w, h) => { const [u, v, l, e] = lire(x, y, w, h); return [Math.round(borner(1 - (2 * v) / e, 0, 1) * 100000), Math.round(borner((l - u) / ss(l, e), 0, l / ss(l, e)) * 100000)]; } },
  ];
};

const RUBAN = (w: number, h: number, a: number[], haut: boolean): Trait[] => {
  const pli = h * p(a[0], 33333);
  const l = w * p(borner(a[1] ?? 50000, 25000, 75000));
  const [x0, x1] = [(w - l) / 2, (w + l) / 2];
  const r = w / 32;
  const Y = (y: number) => (haut ? h - y : y);
  const creux = w / 8;
  return [
    { d: poly(0, Y(pli), creux, Y((h + pli) / 2), 0, Y(h), x0 + r * 4, Y(h), x0 + r * 4, Y(pli)), ton: -0.12 },
    { d: poly(w, Y(pli), w - creux, Y((h + pli) / 2), w, Y(h), x1 - r * 4, Y(h), x1 - r * 4, Y(pli)), ton: -0.12 },
    { d: poly(x0, Y(0), x1, Y(0), x1, Y(h - pli), x0, Y(h - pli)) },
    { d: poly(x0, Y(h - pli), x0 + r * 4, Y(h), x0 + r * 4, Y(h - pli)), ton: -0.4 },
    { d: poly(x1, Y(h - pli), x1 - r * 4, Y(h), x1 - r * 4, Y(h - pli)), ton: -0.4 },
  ];
};

/** Un nuage tracé une fois pour toutes dans une boîte de 43200 × 43200, comme dans DrawingML. */
function nuage(w: number, h: number): string {
  const [x, y] = [w / 43200, h / 43200];
  const t = T().m(3900 * x, 14370 * y);
  for (const [rx, ry, d, o] of [
    [6753, 9190, -11429249, 7426832], [5333, 7267, -8646143, 5396714], [4365, 5945, -8748475, 5983381], [4857, 6595, -7859164, 7034504], [5333, 7273, -4722533, 6541615], [6775, 9220, -2776035, 7816140],
    [5785, 7867, 37501, 6842000], [6752, 9215, 1347096, 6910353], [7720, 10543, 3974558, 4542661], [4360, 5918, -16496525, 8804134], [4345, 5945, -14809710, 9151131],
  ]) t.arc(rx * x, ry * y, d / DEG, o / DEG);
  return t.z().d;
}

const cylindre = (w: number, h: number, r: number): Trait[] => [
  { d: T().m(0, r).arc(w / 2, r, 180, -180).l(w, h - r).arc(w / 2, r, 0, 180).z().d },
  { d: T().m(0, r).arc(w / 2, r, 180, 180).arc(w / 2, r, 0, 180).z().d, ton: 0.4 },
];
const accolade = (w: number, h: number, a: number[], droite: boolean): Trait[] => {
  const r = Math.min(ss(w, h) * p(a[0]), Math.min(h * p(a[1] ?? 50000), h - h * p(a[1] ?? 50000)) / 2);
  const m = h * p(a[1] ?? 50000);
  const t = droite
    ? T().m(0, 0).arc(w / 2, r, 270, 90).l(w / 2, m - r).arc(w / 2, r, 180, -90).arc(w / 2, r, 270, -90).l(w / 2, h - r).arc(w / 2, r, 0, 90)
    : T().m(w, h).arc(w / 2, r, 90, 90).l(w / 2, m + r).arc(w / 2, r, 0, -90).arc(w / 2, r, 90, -90).l(w / 2, r).arc(w / 2, r, 180, 90);
  return [{ d: `${t.d}Z`, trait: false }, { d: t.d, fond: false }];
};
const crochet = (w: number, h: number, a: number[], droite: boolean): Trait[] => {
  const r = Math.min(h / 2, ss(w, h) * p(a[0]));
  const t = droite ? T().m(0, 0).arc(w, r, 270, 90).l(w, h - r).arc(w, r, 0, 90) : T().m(w, h).arc(w, r, 90, 90).l(0, r).arc(w, r, 180, 90);
  return [{ d: `${t.d}Z`, trait: false }, { d: t.d, fond: false }];
};

/** Une bulle : son corps, avec la pointe qui sort du côté le plus proche. */
function bulleRect(w: number, h: number, a: number[], r: number): string {
  const [px, py] = [w / 2 + (w * a[0]) / 100000, h / 2 + (h * a[1]) / 100000];
  const [dx, dy] = [px - w / 2, py - h / 2];
  const vertical = Math.abs(dy) * w >= Math.abs(dx) * h;
  const côté: Sens | null = px > 0 && px < w && py > 0 && py < h ? null : vertical ? (dy > 0 ? 'bas' : 'haut') : dx > 0 ? 'droite' : 'gauche';
  const [x0, x1] = dx > 0 ? [(w * 7) / 12, (w * 10) / 12] : [(w * 2) / 12, (w * 5) / 12];
  const [y0, y1] = dy > 0 ? [(h * 7) / 12, (h * 10) / 12] : [(h * 2) / 12, (h * 5) / 12];
  const t = T().m(0, r);
  if (r) t.arc(r, r, 180, 90);
  if (côté === 'haut') t.l(x0, 0, px, py, x1, 0);
  t.l(w - r, 0);
  if (r) t.arc(r, r, 270, 90);
  if (côté === 'droite') t.l(w, y0, px, py, w, y1);
  t.l(w, h - r);
  if (r) t.arc(r, r, 0, 90);
  if (côté === 'bas') t.l(x1, h, px, py, x0, h);
  t.l(r, h);
  if (r) t.arc(r, r, 90, 90);
  if (côté === 'gauche') t.l(0, y1, px, py, 0, y0);
  return t.z().d;
}
function bulleRonde(w: number, h: number, a: number[]): string {
  const [px, py] = [w / 2 + (w * a[0]) / 100000, h / 2 + (h * a[1]) / 100000];
  const angle = Math.atan2((py - h / 2) * w, (px - w / 2) * h) / RAD;
  const t0 = angle + 11;
  const point = (d: number): [number, number] => [w / 2 + (w / 2) * Math.cos(d * RAD), h / 2 + (h / 2) * Math.sin(d * RAD)];
  const [x0, y0] = point(t0);
  const vu = (d: number) => Math.atan2((h / 2) * Math.sin(d * RAD), (w / 2) * Math.cos(d * RAD)) / RAD;
  const début = vu(t0);
  const fin = vu(t0 + 338);
  return T().m(px, py).l(x0, y0).arc(w / 2, h / 2, début, ((fin - début) % 360 + 360) % 360).z().d;
}
/** Une légende reliée par un trait : adj donne les points « y, x » du trait, en parts de la boîte. */
const légende = (barre: boolean, cadre: boolean) => (w: number, h: number, a: number[]): Trait[] => {
  const pts: number[] = [];
  for (let i = 0; i + 1 < a.length; i += 2) pts.push((w * a[i + 1]) / 100000, (h * a[i]) / 100000);
  const trait = T().m(pts[0], pts[1]).l(...pts.slice(2)).d;
  return [
    { d: poly(0, 0, w, 0, w, h, 0, h), trait: cadre },
    ...(barre ? [{ d: T().m(pts[0], 0).l(pts[0], h).d, fond: false }] : []),
    { d: trait, fond: false },
  ];
};
const poignéesDeLégende = (n: number): PoignéeDeForme[] =>
  Array.from({ length: n }, (_, i): PoignéeDeForme => ({
    place: (w, h, a) => [(w * a[i * 2 + 1]) / 100000, (h * a[i * 2]) / 100000],
    régler: (x, y, w, h, a) => a.map((v, k) => (k === i * 2 ? Math.round((y / h) * 100000) : k === i * 2 + 1 ? Math.round((x / w) * 100000) : v)),
  }));

const vague = (w: number, h: number, a: number[], n: number): string => {
  const amp = h * p(a[0], n === 1 ? 20000 : 12500);
  const déc = (w * borner(a[1] ?? 0, -10000, 10000)) / 100000;
  const [g, d] = [Math.max(0, -déc) * 2, Math.max(0, déc) * 2];
  const l = w - g - d;
  const k = (amp * 10) / 3;
  const t = T().m(g, amp);
  const pas = l / n;
  for (let i = 0; i < n; i++) t.c(g + pas * i + pas / 3, amp - k, g + pas * i + (2 * pas) / 3, amp + k, g + pas * (i + 1), amp);
  t.l(d + l, h - amp);
  for (let i = n; i > 0; i--) t.c(d + pas * i - pas / 3, h - amp + k, d + pas * i - (2 * pas) / 3, h - amp - k, d + pas * (i - 1), h - amp);
  return t.z().d;
};

const flècheCourbe = (sens: Sens) => (w: number, h: number, a: number[]): Trait[] => {
  // Dessinée vers la droite dans une boîte l × e, puis tournée : une bande qui revient sur elle-même et finit en pointe.
  const couché = sens === 'droite' || sens === 'gauche';
  const [l, e] = couché ? [w, h] : [h, w];
  const s = ss(l, e);
  const [tige, largeur, tête] = [s * p(a[0]), s * p(a[1]), Math.min(l, s * p(a[2]))];
  const place = (x: number, y: number): [number, number] => (sens === 'droite' ? [x, y] : sens === 'gauche' ? [w - x, y] : sens === 'bas' ? [y, x] : [y, h - x]);
  const axe = e - largeur / 2; // hauteur du milieu de la pointe
  const ry = Math.max(1, (axe - tige / 2) / 2);
  const courbe = (y0: number, y1: number, inverse: boolean, x0: number): number[][] => {
    const pas = 14;
    return Array.from({ length: pas + 1 }, (_, i) => {
      const t = ((inverse ? pas - i : i) / pas) * (Math.PI / 2) * 1.0;
      return [x0 - x0 * Math.sin(t), y0 + (y1 - y0) * (1 - Math.cos(t))];
    });
  };
  // Demi-ellipse extérieure du haut vers le milieu gauche, puis vers la pointe.
  const xt = l - tête;
  const haut = courbe(0, ry + tige / 2, false, l);
  const bas = courbe(axe + tige / 2, ry + tige / 2 + (axe + tige / 2 - ry - tige / 2) * 0, true, l).map(([x, y]) => [Math.min(x, xt), y]);
  const intérieur = courbe(axe - tige / 2, ry + tige / 2, false, l).map(([x, y]) => [Math.min(x, xt), y]);
  const retour = courbe(tige, ry + tige / 2, true, l);
  const tout = [...haut, ...bas, [xt, e], [l, axe], [xt, axe - largeur / 2], ...intérieur];
  const pts = tout.flatMap(([x, y]) => place(x, y));
  const pli = [...haut, ...retour].flatMap(([x, y]) => place(x, y));
  return [{ d: poly(...pts) }, { d: poly(...pli), ton: -0.2 }];
};

const F = (id: string, nom: string, groupe: GroupeDeFormes, adj: number[], tracé: Forme['tracé'], texte?: Forme['texte'], poignées?: PoignéeDeForme[]): Forme => ({ id, nom, groupe, adj, tracé, texte, poignées });
const boîte = (w: number, h: number): string => poly(0, 0, w, 0, w, h, 0, h);

const B: GroupeDeFormes = 'Formes de base';
const R: GroupeDeFormes = 'Rectangles';
const FL: GroupeDeFormes = 'Flèches';
const O: GroupeDeFormes = 'Organigrammes';
const E: GroupeDeFormes = 'Étoiles et bannières';
const U: GroupeDeFormes = 'Bulles et légendes';
const M: GroupeDeFormes = 'Équations';
const L: GroupeDeFormes = 'Lignes';

/** Toutes les formes que la suite sait dessiner, dans l'ordre de la galerie. */
export const FORMES: Forme[] = [
  // ---------- Lignes
  F('line', 'Trait', L, [], (w, h) => [{ d: T().m(0, 0).l(w, h).d, fond: false }]),
  F('straightConnector1', 'Connecteur droit', L, [], (w, h) => [{ d: T().m(0, 0).l(w, h).d, fond: false }]),
  F('bentConnector2', 'Connecteur en L', L, [], (w, h) => [{ d: T().m(0, 0).l(w, 0, w, h).d, fond: false }]),
  F('bentConnector3', 'Connecteur en angle', L, [50000], (w, h, a) => [{ d: T().m(0, 0).l((w * a[0]) / 100000, 0, (w * a[0]) / 100000, h, w, h).d, fond: false }], undefined, [
    { place: (w, h, a) => [(w * a[0]) / 100000, h / 2], régler: (x, _y, w) => [Math.round((x / (w || 1)) * 100000)] },
  ]),
  F('bentConnector4', 'Connecteur à trois angles', L, [50000, 50000], (w, h, a) => {
    const [x, y] = [(w * a[0]) / 100000, (h * a[1]) / 100000];
    return [{ d: T().m(0, 0).l(x, 0, x, y, w, y, w, h).d, fond: false }];
  }),
  F('bentConnector5', 'Connecteur à quatre angles', L, [50000, 50000, 50000], (w, h, a) => {
    const [x, y, x2] = [(w * a[0]) / 100000, (h * a[1]) / 100000, (w * a[2]) / 100000];
    return [{ d: T().m(0, 0).l(x, 0, x, y, x2, y, x2, h, w, h).d, fond: false }];
  }),
  F('curvedConnector2', 'Connecteur courbe simple', L, [], (w, h) => [{ d: T().m(0, 0).c(w / 2, 0, w, h / 2, w, h).d, fond: false }]),
  F('curvedConnector3', 'Connecteur en courbe', L, [50000], (w, h, a) => {
    const x = (w * a[0]) / 100000;
    return [{ d: T().m(0, 0).c(x / 2, 0, x, h / 4, x, h / 2).c(x, (h * 3) / 4, (x + w) / 2, h, w, h).d, fond: false }];
  }, undefined, [{ place: (w, h, a) => [(w * a[0]) / 100000, h / 2], régler: (x, _y, w) => [Math.round((x / (w || 1)) * 100000)] }]),
  F('curvedConnector4', 'Connecteur courbe double', L, [50000, 50000], (w, h, a) => {
    const [x, y] = [(w * a[0]) / 100000, (h * a[1]) / 100000];
    return [{ d: T().m(0, 0).c(x / 2, 0, x, y / 4, x, y / 2).c(x, (y * 3) / 4, x + (w - x) / 4, y, (x + w) / 2, y).c(x + ((w - x) * 3) / 4, y, w, y + (h - y) / 2, w, h).d, fond: false }];
  }),
  F('curvedConnector5', 'Connecteur courbe triple', L, [50000, 50000, 50000], (w, h, a) => {
    const [x, y, x2] = [(w * a[0]) / 100000, (h * a[1]) / 100000, (w * a[2]) / 100000];
    return [{ d: T().m(0, 0).c(x / 2, 0, x, y / 4, x, y / 2).c(x, (y * 3) / 4, x + (x2 - x) / 4, y, (x + x2) / 2, y).c(x + ((x2 - x) * 3) / 4, y, x2, y + (h - y) / 4, x2, (y + h) / 2).c(x2, y + ((h - y) * 3) / 4, (x2 + w) / 2, h, w, h).d, fond: false }];
  }),

  // ---------- Rectangles
  F('rect', 'Rectangle', R, [], boîte),
  F('roundRect', 'Rectangle à coins arrondis', R, [16667], (w, h, a) => { const r = ss(w, h) * p(a[0], 50000); return coins(w, h, [r, r, r, r]); }, (w, h, a) => { const r = ss(w, h) * p(a[0], 50000) * 0.29289; return [r, r, w - r, h - r]; }, [coin()]),
  F('snip1Rect', 'Un coin coupé', R, [16667], (w, h, a) => coins(w, h, [0, ss(w, h) * p(a[0], 50000), 0, 0], [false, true, false, false]), plein, [coinDroit()]),
  F('snip2SameRect', 'Deux coins coupés du même côté', R, [16667, 0], (w, h, a) => { const [r, s] = [ss(w, h) * p(a[0], 50000), ss(w, h) * p(a[1], 50000)]; return coins(w, h, [r, r, s, s], [true, true, true, true]); }, plein, [coinDroit()]),
  F('snip2DiagRect', 'Deux coins coupés en diagonale', R, [0, 16667], (w, h, a) => { const [r, s] = [ss(w, h) * p(a[0], 50000), ss(w, h) * p(a[1], 50000)]; return coins(w, h, [r, s, r, s], [true, true, true, true]); }, plein, [coinDroit(1)]),
  F('snipRoundRect', 'Un coin arrondi, un coin coupé', R, [16667, 16667], (w, h, a) => coins(w, h, [ss(w, h) * p(a[0], 50000), ss(w, h) * p(a[1], 50000), 0, 0], [false, true, false, false]), plein, [coin(), coinDroit(1)]),
  F('round1Rect', 'Un coin arrondi', R, [16667], (w, h, a) => coins(w, h, [0, ss(w, h) * p(a[0], 50000), 0, 0]), plein, [coinDroit()]),
  F('round2SameRect', 'Deux coins arrondis du même côté', R, [16667, 0], (w, h, a) => { const [r, s] = [ss(w, h) * p(a[0], 50000), ss(w, h) * p(a[1], 50000)]; return coins(w, h, [r, r, s, s]); }, plein, [coinDroit()]),
  F('round2DiagRect', 'Deux coins arrondis en diagonale', R, [16667, 0], (w, h, a) => { const [r, s] = [ss(w, h) * p(a[0], 50000), ss(w, h) * p(a[1], 50000)]; return coins(w, h, [r, s, r, s]); }, plein, [coin()]),

  // ---------- Formes de base
  F('ellipse', 'Ellipse', B, [], (w, h) => T().ellipse(w / 2, h / 2, w / 2, h / 2).d, rond),
  F('triangle', 'Triangle', B, [50000], (w, h, a) => poly(w * p(a[0]), 0, w, h, 0, h), (w, h, a) => [(w * p(a[0])) / 2, h / 2, (w * p(a[0])) / 2 + w / 2, h], [surX(0, (w, _h, v) => w * v, (x, w) => x / w, () => 0, 100000)]),
  F('rtTriangle', 'Triangle rectangle', B, [], (w, h) => poly(0, 0, w, h, 0, h), (w, h) => [w / 12, (h * 7) / 12, (w * 7) / 12, (h * 11) / 12]),
  F('parallelogram', 'Parallélogramme', B, [25000], (w, h, a) => { const x = Math.min(w, ss(w, h) * p(a[0], (100000 * w) / ss(w, h))); return poly(x, 0, w, 0, w - x, h, 0, h); }, marge(0.12), [surX(0, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), () => 0, 200000)]),
  F('trapezoid', 'Trapèze', B, [25000], (w, h, a) => { const x = Math.min(w / 2, ss(w, h) * p(a[0], (50000 * w) / ss(w, h))); return poly(x, 0, w - x, 0, w, h, 0, h); }, (w, h) => [w * 0.16, h * 0.16, w * 0.84, h], [surX(0, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), () => 0, 200000)]),
  F('diamond', 'Losange', B, [], (w, h) => poly(w / 2, 0, w, h / 2, w / 2, h, 0, h / 2), marge(0.25)),
  F('pentagon', 'Pentagone', B, [105146, 110557], (w, h) => régulier(5, w, h), (w, h) => [w * 0.19, h * 0.2, w * 0.81, h]),
  F('hexagon', 'Hexagone', B, [25000, 115470], (w, h, a) => { const x = Math.min(w / 2, ss(w, h) * p(a[0], (50000 * w) / ss(w, h))); return poly(0, h / 2, x, 0, w - x, 0, w, h / 2, w - x, h, x, h); }, marge(0.12), [surX(0, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), () => 0, 200000)]),
  F('heptagon', 'Heptagone', B, [102572, 105210], (w, h) => régulier(7, w, h), marge(0.13)),
  F('octagon', 'Octogone', B, [29289], (w, h, a) => { const r = ss(w, h) * p(a[0], 50000); return coins(w, h, [r, r, r, r], [true, true, true, true]); }, marge(0.1), [coin()]),
  F('decagon', 'Décagone', B, [105146], (w, h) => régulier(10, w, h, 0), marge(0.13)),
  F('dodecagon', 'Dodécagone', B, [], (w, h) => régulier(12, w, h, 15), marge(0.13)),
  F('pie', 'Secteur', B, [0, 16200000], (w, h, a) => { const [x, y] = surEllipse(w, h, a[0] / DEG); return T().m(x, y).arc(w / 2, h / 2, a[0] / DEG, ouverture(a[0], a[1])).l(w / 2, h / 2).z().d; }, rond, [angulaire(0), angulaire(1)]),
  F('chord', 'Corde', B, [2700000, 16200000], (w, h, a) => { const [x, y] = surEllipse(w, h, a[0] / DEG); return T().m(x, y).arc(w / 2, h / 2, a[0] / DEG, ouverture(a[0], a[1])).z().d; }, rond, [angulaire(0), angulaire(1)]),
  F('teardrop', 'Goutte', B, [100000], (w, h, a) => {
    const k = borner(a[0], 0, 200000) / 100000;
    const [x, y] = [w / 2 + (w / 2) * k, h / 2 - (h / 2) * k];
    return T().m(0, h / 2).arc(w / 2, h / 2, 180, 90).q((w / 2 + x) / 2, 0, x, y).q(w, (h / 2 + y) / 2, w, h / 2).arc(w / 2, h / 2, 0, 90).arc(w / 2, h / 2, 90, 90).z().d;
  }, rond),
  F('frame', 'Cadre', B, [12500], (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return T().rect(0, 0, w, h).m(e, e).l(e, h - e, w - e, h - e, w - e, e).z().d; }, (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return [e, e, w - e, h - e]; }, [coin()]),
  F('halfFrame', 'Demi-cadre', B, [33333, 33333], (w, h, a) => { const [y, x] = [Math.min(h, ss(w, h) * p(a[0])), Math.min(w, ss(w, h) * p(a[1]))]; return poly(0, 0, w, 0, w - (y * w) / h, y, x, y, x, h - (x * h) / w, 0, h); }, plein, [surX(1, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), (_w, h) => h / 2, 100000)]),
  F('corner', 'Équerre', B, [50000, 50000], (w, h, a) => { const [y, x] = [Math.min(h, ss(w, h) * p(a[0], (100000 * h) / ss(w, h))), Math.min(w, ss(w, h) * p(a[1], (100000 * w) / ss(w, h)))]; return poly(0, 0, x, 0, x, h - y, w, h - y, w, h, 0, h); }, plein, [surX(1, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), () => 0, 200000), surY(0, (w, h, v) => h - ss(w, h) * v, (y, w, h) => (h - y) / ss(w, h), (w) => w, 200000)]),
  F('diagStripe', 'Bande diagonale', B, [50000], (w, h, a) => poly(0, h * p(a[0]), w * p(a[0]), 0, w, 0, 0, h), plein, [surY(0, (_w, h, v) => h * v, (y, _w, h) => y / h, () => 0, 100000)]),
  F('plus', 'Croix', B, [25000], (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return poly(0, e, e, e, e, 0, w - e, 0, w - e, e, w, e, w, h - e, w - e, h - e, w - e, h, e, h, e, h - e, 0, h - e); }, plein, [coin()]),
  F('plaque', 'Plaque', B, [16667], (w, h, a) => { const r = ss(w, h) * p(a[0], 50000); return r ? T().m(0, r).arc(r, r, 90, -90).l(w - r, 0).arc(r, r, 180, -90).l(w, h - r).arc(r, r, 270, -90).l(r, h).arc(r, r, 0, -90).z().d : boîte(w, h); }, marge(0.12), [coin()]),
  F('can', 'Cylindre', B, [25000], (w, h, a) => cylindre(w, h, (ss(w, h) * p(a[0], (50000 * h) / ss(w, h))) / 2), (w, h, a) => [0, ss(w, h) * p(a[0], 50000), w, h - (ss(w, h) * p(a[0], 50000)) / 2], [surY(0, (w, h, v) => ss(w, h) * v, (y, w, h) => y / ss(w, h), (w) => w / 2)]),
  F('cube', 'Cube', B, [25000], (w, h, a) => { const e = ss(w, h) * p(a[0]); return [{ d: poly(0, e, w - e, e, w - e, h, 0, h) }, { d: poly(0, e, e, 0, w, 0, w - e, e), ton: 0.2 }, { d: poly(w - e, e, w, 0, w, h - e, w - e, h), ton: -0.2 }]; }, (w, h, a) => [0, ss(w, h) * p(a[0]), w - ss(w, h) * p(a[0]), h], [surY(0, (w, h, v) => ss(w, h) * v, (y, w, h) => y / ss(w, h), () => 0, 100000)]),
  F('bevel', 'Biseau', B, [12500], (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return [{ d: poly(e, e, w - e, e, w - e, h - e, e, h - e) }, { d: poly(0, 0, w, 0, w - e, e, e, e), ton: 0.2 }, { d: poly(0, 0, e, e, e, h - e, 0, h), ton: 0.4 }, { d: poly(0, h, e, h - e, w - e, h - e, w, h), ton: -0.2 }, { d: poly(w, 0, w, h, w - e, h - e, w - e, e), ton: -0.4 }]; }, (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return [e, e, w - e, h - e]; }, [coin()]),
  F('donut', 'Anneau', B, [25000], (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return T().ellipse(w / 2, h / 2, w / 2, h / 2).ellipse(w / 2, h / 2, w / 2 - e, h / 2 - e, true).d; }, rond, [surX(0, (w, h, v) => ss(w, h) * v, (x, w, h) => x / ss(w, h), (_w, h) => h / 2)]),
  F('noSmoking', 'Interdit', B, [18750], (w, h, a) => {
    const e = ss(w, h) * p(a[0], 50000);
    const [rx, ry] = [w / 2 - e, h / 2 - e];
    const t = T().ellipse(w / 2, h / 2, w / 2, h / 2);
    const demi = Math.asin(borner(e / 2 / Math.max(1, Math.min(rx, ry)), 0, 1)) / RAD;
    for (const début of [225, 45]) {
      const a0 = (début + demi) * RAD;
      const a1 = (début + 180 - demi) * RAD;
      const pts = Array.from({ length: 21 }, (_, i) => a0 + ((a1 - a0) * i) / 20).flatMap((x) => [w / 2 + rx * Math.cos(x), h / 2 + ry * Math.sin(x)]);
      t.m(pts[40], pts[41]);
      for (let i = 19; i >= 0; i--) t.l(pts[i * 2], pts[i * 2 + 1]);
      t.z();
    }
    return t.d;
  }, rond),
  F('blockArc', 'Arc plein', B, [10800000, 0, 25000], (w, h, a) => {
    const e = ss(w, h) * p(a[2], 50000);
    const [d, o] = [a[0] / DEG, ouverture(a[0], a[1])];
    const [x, y] = surEllipse(w, h, d);
    const t = T().m(x, y).arc(w / 2, h / 2, d, o);
    const [xi, yi] = surEllipse(w - 2 * e, h - 2 * e, d + o);
    return t.l(xi + e, yi + e).arc(w / 2 - e, h / 2 - e, d + o, -o).z().d;
  }, plein, [angulaire(0), angulaire(1)]),
  F('foldedCorner', 'Coin plié', B, [16667], (w, h, a) => { const e = ss(w, h) * p(a[0], 50000); return [{ d: poly(0, 0, w, 0, w, h - e, w - e, h, 0, h) }, { d: poly(w - e, h, w - e * 0.8, h - e * 0.8, w, h - e), ton: -0.2 }]; }, (w, h, a) => [0, 0, w, h - ss(w, h) * p(a[0], 50000)]),
  F('smileyFace', 'Visage souriant', B, [4653], (w, h, a) => {
    const k = (h * borner(a[0], -4653, 4653)) / 100000;
    return [
      { d: T().ellipse(w / 2, h / 2, w / 2, h / 2).d },
      { d: T().ellipse(w * 0.3395, h * 0.351, w * 0.052, h * 0.052).ellipse(w * 0.6605, h * 0.351, w * 0.052, h * 0.052).d, ton: -0.2 },
      { d: T().m(w * 0.23, h * 0.764 - k).q(w / 2, h * 0.764 + 3 * k, w * 0.77, h * 0.764 - k).d, fond: false },
    ];
  }, rond),
  F('heart', 'Cœur', B, [], (w, h) => T().m(w / 2, h / 4).c(w * 0.708, -h / 3, w * 1.5, h / 4, w / 2, h).c(-w * 0.5, h / 4, w * 0.292, -h / 3, w / 2, h / 4).z().d, (w, h) => [w / 6, h / 4, (w * 5) / 6, (h * 2) / 3]),
  F('lightningBolt', 'Éclair', B, [], (w, h) => poly(...[8472, 0, 12860, 6080, 11050, 6797, 16577, 12007, 14767, 12877, 21600, 21600, 10012, 14915, 12222, 13987, 5022, 9705, 7602, 8382, 0, 3890].map((v, i) => (v / 21600) * (i % 2 ? h : w))), marge(0.3)),
  F('sun', 'Soleil', B, [25000], (w, h, a) => {
    const g = borner(a[0], 12500, 46875) / 100000;
    const t = T();
    for (let i = 0; i < 8; i++) {
      const angle = i * 45 * RAD;
      const tour = (x: number, y: number): [number, number] => [w / 2 + w * (x * Math.cos(angle) - y * Math.sin(angle)), h / 2 + h * (x * Math.sin(angle) + y * Math.cos(angle))];
      const base = 0.5 - g * 0.72;
      t.m(...tour(0.5, 0)).l(...tour(base, 0.115), ...tour(base, -0.115)).z();
    }
    return t.ellipse(w / 2, h / 2, w * (0.5 - g), h * (0.5 - g)).d;
  }, marge(0.3)),
  F('moon', 'Lune', B, [50000], (w, h, a) => { const e = w * p(a[0], 87500); return T().m(w, h).arc(w, h / 2, 90, 180).c(e + (w - e) * 0.2, h * 0.17, e, h * 0.34, e, h / 2).c(e, h * 0.66, e + (w - e) * 0.2, h * 0.83, w, h).z().d; }, (w, h) => [w * 0.15, h * 0.2, w * 0.5, h * 0.8], [surX(0, (w, _h, v) => w * v, (x, w) => x / w, (_w, h) => h / 2, 87500)]),
  F('cloud', 'Nuage', B, [], nuage, (w, h) => [w * 0.1, h * 0.17, w * 0.76, h * 0.8]),
  F('arc', 'Arc', B, [16200000, 0], (w, h, a) => {
    const [x, y] = surEllipse(w, h, a[0] / DEG);
    const t = T().m(x, y).arc(w / 2, h / 2, a[0] / DEG, ouverture(a[0], a[1]));
    return [{ d: `${t.d}L${n2(w / 2)} ${n2(h / 2)}Z`, trait: false }, { d: t.d, fond: false }];
  }, plein, [angulaire(0), angulaire(1)]),
  F('bracketPair', 'Deux crochets', B, [16667], (w, h, a) => { const r = ss(w, h) * p(a[0], 50000); return [{ d: coins(w, h, [r, r, r, r]), trait: false }, { d: T().m(r, h).arc(r, r, 90, 90).l(0, r).arc(r, r, 180, 90).m(w - r, 0).arc(r, r, 270, 90).l(w, h - r).arc(r, r, 0, 90).d, fond: false }]; }, marge(0.05), [coin()]),
  F('bracePair', 'Deux accolades', B, [8333], (w, h, a) => { const r = ss(w, h) * p(a[0], 25000); return [{ d: T().m(2 * r, h).arc(r, r, 90, 90).l(r, h / 2 + r).arc(r, r, 0, -90).arc(r, r, 90, -90).l(r, r).arc(r, r, 180, 90).m(w - 2 * r, 0).arc(r, r, 270, 90).l(w - r, h / 2 - r).arc(r, r, 180, -90).arc(r, r, 270, -90).l(w - r, h - r).arc(r, r, 0, 90).d, fond: false }]; }, marge(0.08), [surY(0, (w, h, v) => ss(w, h) * v, (y, w, h) => y / ss(w, h), () => 0, 25000)]),
  F('leftBracket', 'Crochet ouvrant', B, [8333], (w, h, a) => crochet(w, h, a, false), plein),
  F('rightBracket', 'Crochet fermant', B, [8333], (w, h, a) => crochet(w, h, a, true), plein),
  F('leftBrace', 'Accolade ouvrante', B, [8333, 50000], (w, h, a) => accolade(w, h, a, false), plein, [surY(1, (_w, h, v) => h * v, (y, _w, h) => y / h, () => 0, 100000)]),
  F('rightBrace', 'Accolade fermante', B, [8333, 50000], (w, h, a) => accolade(w, h, a, true), plein, [surY(1, (_w, h, v) => h * v, (y, _w, h) => y / h, (w) => w, 100000)]),

  // ---------- Flèches
  F('rightArrow', 'Flèche droite', FL, [50000, 50000], (w, h, a) => tourner('droite', w, h, flèche(a)), (w, h, a) => [0, (h * (1 - p(a[0]))) / 2, w - (ss(w, h) * p(a[1])) / 2, (h * (1 + p(a[0]))) / 2], poignéesDeFlèche('droite')),
  F('leftArrow', 'Flèche gauche', FL, [50000, 50000], (w, h, a) => tourner('gauche', w, h, flèche(a)), (w, h, a) => [(ss(w, h) * p(a[1])) / 2, (h * (1 - p(a[0]))) / 2, w, (h * (1 + p(a[0]))) / 2], poignéesDeFlèche('gauche')),
  F('upArrow', 'Flèche haut', FL, [50000, 50000], (w, h, a) => tourner('haut', w, h, flèche(a)), (w, h, a) => [(w * (1 - p(a[0]))) / 2, (ss(w, h) * p(a[1])) / 2, (w * (1 + p(a[0]))) / 2, h], poignéesDeFlèche('haut')),
  F('downArrow', 'Flèche bas', FL, [50000, 50000], (w, h, a) => tourner('bas', w, h, flèche(a)), (w, h, a) => [(w * (1 - p(a[0]))) / 2, 0, (w * (1 + p(a[0]))) / 2, h - (ss(w, h) * p(a[1])) / 2], poignéesDeFlèche('bas')),
  ...(['droite', 'bas'] as const).map((sens) =>
    F(sens === 'droite' ? 'leftRightArrow' : 'upDownArrow', sens === 'droite' ? 'Flèche double horizontale' : 'Flèche double verticale', FL, [50000, 50000], (w, h, a) =>
      tourner(sens, w, h, (l, e) => {
        const [t, x] = [(e * (1 - p(a[0]))) / 2, Math.min(l / 2, ss(l, e) * p(a[1], (50000 * l) / ss(l, e)))];
        return [0, e / 2, x, 0, x, t, l - x, t, l - x, 0, l, e / 2, l - x, e, l - x, e - t, x, e - t, x, e];
      }), sens === 'droite' ? (w, h) => [w * 0.12, h * 0.25, w * 0.88, h * 0.75] : (w, h) => [w * 0.25, h * 0.12, w * 0.75, h * 0.88])),
  F('quadArrow', 'Quatre flèches', FL, [22500, 22500, 22500], (w, h, a) => {
    const s = ss(w, h);
    const [t, l, x] = [(s * p(a[0])) / 2, s * p(a[1], 50000), s * p(a[2], 50000)];
    const [cx, cy] = [w / 2, h / 2];
    return poly(0, cy, x, cy - l, x, cy - t, cx - t, cy - t, cx - t, x, cx - l, x, cx, 0, cx + l, x, cx + t, x, cx + t, cy - t, w - x, cy - t, w - x, cy - l, w, cy, w - x, cy + l, w - x, cy + t, cx + t, cy + t, cx + t, h - x, cx + l, h - x, cx, h, cx - l, h - x, cx - t, h - x, cx - t, cy + t, x, cy + t, x, cy + l);
  }, marge(0.3)),
  F('leftRightUpArrow', 'Trois flèches', FL, [25000, 25000, 25000], (w, h, a) => {
    const s = ss(w, h);
    const [t, l, x] = [(s * p(a[0])) / 2, s * p(a[1], 50000), s * p(a[2], 50000)];
    const [cx, cy] = [w / 2, h - l];
    return poly(0, cy, x, cy - l, x, cy - t, cx - t, cy - t, cx - t, x, cx - l, x, cx, 0, cx + l, x, cx + t, x, cx + t, cy - t, w - x, cy - t, w - x, cy - l, w, cy, w - x, h, w - x, cy + t, x, cy + t, x, h);
  }, (w, h) => [w * 0.1, h * 0.6, w * 0.9, h * 0.9]),
  F('bentArrow', 'Flèche à angle', FL, [25000, 25000, 25000, 43750], (w, h, a) => {
    const s = ss(w, h);
    const [t, l, x] = [s * p(a[0]), s * p(a[1], 50000), s * p(a[2], 50000)];
    const r = Math.min(s * p(a[3]), w - x, h - l + t / 2);
    const [y0, ri] = [l - t / 2, Math.max(0, r - t)];
    const c = T().m(0, h).l(0, y0 + r);
    if (r) c.arc(r, r, 180, 90);
    c.l(w - x, y0, w - x, 0, w, l, w - x, 2 * l, w - x, y0 + t, t + ri, y0 + t);
    if (ri) c.arc(ri, ri, 270, -90);
    return c.l(t, h).z().d;
  }, plein),
  F('uturnArrow', 'Demi-tour', FL, [25000, 25000, 25000, 43750, 75000], (w, h, a) => {
    const s = ss(w, h);
    const [t, l, x] = [s * p(a[0]), s * p(a[1], 25000), s * p(a[2])];
    const bas = Math.max(x, h * p(a[4]));
    const milieu = w - l;
    const r = Math.min(s * p(a[3]), (milieu + t / 2) / 2, bas - x);
    const ri = Math.max(0, r - t);
    const [d0, d1] = [milieu - t / 2, milieu + t / 2];
    const c = T().m(0, h).l(0, r);
    if (r) c.arc(r, r, 180, 90);
    c.l(d1 - r, 0);
    if (r) c.arc(r, r, 270, 90);
    c.l(d1, bas - x, w, bas - x, milieu, bas, w - 2 * l, bas - x, d0, bas - x, d0, t + ri);
    if (ri) c.arc(ri, ri, 0, -90);
    c.l(t + ri, t);
    if (ri) c.arc(ri, ri, 270, -90);
    return c.l(t, h).z().d;
  }, plein),
  F('leftUpArrow', 'Flèche gauche et haut', FL, [25000, 25000, 25000], (w, h, a) => {
    const s = ss(w, h);
    const [t, l, x] = [(s * p(a[0])) / 2, s * p(a[1], 50000), s * p(a[2], 50000)];
    const [cx, cy] = [w - l, h - l];
    return poly(0, cy, x, cy - l, x, cy - t, cx - t, cy - t, cx - t, x, cx - l, x, cx, 0, w, x, cx + t, x, cx + t, cy + t, x, cy + t, x, h);
  }, plein),
  F('bentUpArrow', 'Flèche vers le haut à angle', FL, [25000, 25000, 25000], (w, h, a) => {
    const s = ss(w, h);
    const [t, l, x] = [s * p(a[0]), s * p(a[1], 50000), s * p(a[2], 50000)];
    const cx = w - l;
    return poly(0, h - t, cx - t / 2, h - t, cx - t / 2, x, cx - l, x, cx, 0, w, x, cx + t / 2, x, cx + t / 2, h, 0, h);
  }, (w, h, a) => [0, h - ss(w, h) * p(a[0]), w, h]),
  F('curvedRightArrow', 'Flèche courbe vers la droite', FL, [25000, 50000, 25000], flècheCourbe('droite'), plein),
  F('curvedLeftArrow', 'Flèche courbe vers la gauche', FL, [25000, 50000, 25000], flècheCourbe('gauche'), plein),
  F('curvedUpArrow', 'Flèche courbe vers le haut', FL, [25000, 50000, 25000], flècheCourbe('haut'), plein),
  F('curvedDownArrow', 'Flèche courbe vers le bas', FL, [25000, 50000, 25000], flècheCourbe('bas'), plein),
  F('stripedRightArrow', 'Flèche rayée', FL, [50000, 50000], (w, h, a) => {
    const s = ss(w, h) / 32;
    const [t, x] = [(h * (1 - p(a[0]))) / 2, Math.min(w, ss(w, h) * p(a[1], (84375 * w) / ss(w, h)))];
    return T().rect(0, t, s, h - 2 * t).rect(2 * s, t, 2 * s, h - 2 * t).d + poly(5 * s, t, w - x, t, w - x, 0, w, h / 2, w - x, h, w - x, h - t, 5 * s, h - t);
  }, (w, h) => [w * 0.16, h * 0.25, w * 0.8, h * 0.75], poignéesDeFlèche('droite')),
  F('notchedRightArrow', 'Flèche entaillée', FL, [50000, 50000], (w, h, a) => {
    const [t, x] = [(h * (1 - p(a[0]))) / 2, Math.min(w, ss(w, h) * p(a[1], (100000 * w) / ss(w, h)))];
    return poly(0, t, w - x, t, w - x, 0, w, h / 2, w - x, h, w - x, h - t, 0, h - t, ((h / 2 - t) * x) / (h / 2), h / 2);
  }, (w, h) => [w * 0.12, h * 0.25, w * 0.85, h * 0.75], poignéesDeFlèche('droite')),
  F('homePlate', 'Pentagone fléché', FL, [50000], (w, h, a) => { const x = Math.min(w, ss(w, h) * p(a[0], (100000 * w) / ss(w, h))); return poly(0, 0, w - x, 0, w, h / 2, w - x, h, 0, h); }, (w, h, a) => [0, 0, w - (ss(w, h) * p(a[0])) / 2, h], [surX(0, (w, h, v) => w - ss(w, h) * v, (x, w, h) => (w - x) / ss(w, h), () => 0, 200000)]),
  F('chevron', 'Chevron', FL, [50000], (w, h, a) => { const x = Math.min(w, ss(w, h) * p(a[0], (100000 * w) / ss(w, h))); return poly(0, 0, w - x, 0, w, h / 2, w - x, h, 0, h, x, h / 2); }, (w, h, a) => { const x = Math.min(w / 2, ss(w, h) * p(a[0])); return [x, 0, w - x, h]; }, [surX(0, (w, h, v) => w - ss(w, h) * v, (x, w, h) => (w - x) / ss(w, h), () => 0, 200000)]),
  ...(['droite', 'gauche', 'haut', 'bas'] as const).map((sens) =>
    F({ droite: 'rightArrowCallout', gauche: 'leftArrowCallout', haut: 'upArrowCallout', bas: 'downArrowCallout' }[sens], `Cadre avec flèche ${{ droite: 'droite', gauche: 'gauche', haut: 'haut', bas: 'bas' }[sens]}`, FL, [25000, 25000, 25000, 64977], (w, h, a) =>
      tourner(sens, w, h, (l, e) => {
        const s = ss(l, e);
        const [t, k, x, c] = [(s * p(a[0])) / 2, s * p(a[1], 50000), s * p(a[2]), l * p(a[3])];
        return [0, 0, c, 0, c, e / 2 - t, l - x, e / 2 - t, l - x, e / 2 - k, l, e / 2, l - x, e / 2 + k, l - x, e / 2 + t, c, e / 2 + t, c, e, 0, e];
      }), (w, h, a) => { const c = p(a[3]); return sens === 'droite' ? [0, 0, w * c, h] : sens === 'gauche' ? [w * (1 - c), 0, w, h] : sens === 'bas' ? [0, 0, w, h * c] : [0, h * (1 - c), w, h]; })),
  F('leftRightArrowCallout', 'Cadre avec flèche double', FL, [25000, 25000, 25000, 48123], (w, h, a) => {
    const s = ss(w, h);
    const [t, k, x, c] = [(s * p(a[0])) / 2, s * p(a[1], 50000), s * p(a[2]), (w * p(a[3])) / 2];
    const [cx, cy] = [w / 2, h / 2];
    return poly(0, cy, x, cy - k, x, cy - t, cx - c, cy - t, cx - c, 0, cx + c, 0, cx + c, cy - t, w - x, cy - t, w - x, cy - k, w, cy, w - x, cy + k, w - x, cy + t, cx + c, cy + t, cx + c, h, cx - c, h, cx - c, cy + t, x, cy + t, x, cy + k);
  }, (w, h, a) => [w * (0.5 - p(a[3]) / 2), 0, w * (0.5 + p(a[3]) / 2), h]),
  F('circularArrow', 'Flèche circulaire', FL, [12500, 1142319, 20457681, 10800000, 12500], (w, h, a) => {
    const s = ss(w, h);
    const [e, tête] = [s * p(a[0], 25000), s * p(a[4], 25000)];
    const [rx, ry] = [w / 2 - tête, h / 2 - tête];
    const [d, f] = [a[3] / DEG, a[2] / DEG];
    const o = ouverture(a[3], a[2]);
    const pt = (r: number, deg: number): [number, number] => [w / 2 + (rx + r) * Math.cos(deg * RAD), h / 2 + (ry + r) * Math.sin(deg * RAD)];
    const n = 24;
    const pts: number[] = [];
    for (let i = 0; i <= n; i++) pts.push(...pt(e / 2, d + (o * i) / n));
    pts.push(...pt(tête, f), ...pt(0, f + a[1] / DEG), ...pt(-tête, f));
    for (let i = n; i >= 0; i--) pts.push(...pt(-e / 2, d + (o * i) / n));
    return poly(...pts);
  }, marge(0.2)),

  // ---------- Équations
  F('mathPlus', 'Plus', M, [23520], (w, h, a) => { const [d, x, y] = [(ss(w, h) * p(a[0], 73490)) / 2, w * 0.36745, h * 0.36745]; const [cx, cy] = [w / 2, h / 2]; return poly(cx - x, cy - d, cx - d, cy - d, cx - d, cy - y, cx + d, cy - y, cx + d, cy - d, cx + x, cy - d, cx + x, cy + d, cx + d, cy + d, cx + d, cy + y, cx - d, cy + y, cx - d, cy + d, cx - x, cy + d); }),
  F('mathMinus', 'Moins', M, [23520], (w, h, a) => { const [d, x] = [(h * p(a[0])) / 2, w * 0.36745]; return poly(w / 2 - x, h / 2 - d, w / 2 + x, h / 2 - d, w / 2 + x, h / 2 + d, w / 2 - x, h / 2 + d); }),
  F('mathMultiply', 'Multiplier', M, [23520], (w, h, a) => {
    const e = ss(w, h) * p(a[0], 51965);
    const angle = Math.atan2(h, w);
    const long = (Math.hypot(w, h) * 0.51965) / 2;
    const [c, s, cx, cy] = [Math.cos(angle), Math.sin(angle), w / 2, h / 2];
    const k = e / 2;
    const [ix, iy] = [k / s, k / c];
    return poly(cx - long * c - k * s, cy - long * s + k * c, cx - long * c + k * s, cy - long * s - k * c, cx, cy - iy, cx + long * c - k * s, cy - long * s - k * c, cx + long * c + k * s, cy - long * s + k * c, cx + ix, cy, cx + long * c + k * s, cy + long * s - k * c, cx + long * c - k * s, cy + long * s + k * c, cx, cy + iy, cx - long * c + k * s, cy + long * s + k * c, cx - long * c - k * s, cy + long * s - k * c, cx - ix, cy);
  }),
  F('mathDivide', 'Diviser', M, [23520, 5880, 11760], (w, h, a) => { const [d, g, r, x] = [(h * p(a[0])) / 2, h * p(a[1]), h * p(a[2]), w * 0.36745]; return T().ellipse(w / 2, h / 2 - d - g - r, r, r).ellipse(w / 2, h / 2 + d + g + r, r, r).rect(w / 2 - x, h / 2 - d, 2 * x, 2 * d).d; }),
  F('mathEqual', 'Égal', M, [23520, 11760], (w, h, a) => { const [d, g, x] = [h * p(a[0]), (h * p(a[1])) / 2, w * 0.36745]; return T().rect(w / 2 - x, h / 2 - g - d, 2 * x, d).rect(w / 2 - x, h / 2 + g, 2 * x, d).d; }),
  F('mathNotEqual', 'Différent', M, [23520, 6600000, 11760], (w, h, a) => {
    const [d, g, x] = [h * p(a[0]), (h * p(a[2])) / 2, w * 0.36745];
    const r = (a[1] / DEG - 90) * RAD;
    const [dx, e] = [Math.tan(r) * (h / 2), d / 2 / Math.max(0.2, Math.cos(r))];
    return T().rect(w / 2 - x, h / 2 - g - d, 2 * x, d).rect(w / 2 - x, h / 2 + g, 2 * x, d).m(w / 2 + dx - e, 0).l(w / 2 + dx + e, 0, w / 2 - dx + e, h, w / 2 - dx - e, h).z().d;
  }),

  // ---------- Organigrammes
  F('flowChartProcess', 'Traitement', O, [], boîte),
  F('flowChartAlternateProcess', 'Autre traitement', O, [], (w, h) => { const r = ss(w, h) / 6; return coins(w, h, [r, r, r, r]); }),
  F('flowChartDecision', 'Décision', O, [], (w, h) => poly(w / 2, 0, w, h / 2, w / 2, h, 0, h / 2), marge(0.25)),
  F('flowChartInputOutput', 'Données', O, [], (w, h) => poly(w / 5, 0, w, 0, (w * 4) / 5, h, 0, h), (w, h) => [w / 5, 0, (w * 4) / 5, h]),
  F('flowChartPredefinedProcess', 'Traitement prédéfini', O, [], (w, h) => [{ d: boîte(w, h) }, { d: T().m(w / 8, 0).l(w / 8, h).m((w * 7) / 8, 0).l((w * 7) / 8, h).d, fond: false }], (w, h) => [w / 8, 0, (w * 7) / 8, h]),
  F('flowChartInternalStorage', 'Mémoire interne', O, [], (w, h) => [{ d: boîte(w, h) }, { d: T().m(w / 8, 0).l(w / 8, h).m(0, h / 8).l(w, h / 8).d, fond: false }], (w, h) => [w / 8, h / 8, w, h]),
  F('flowChartDocument', 'Document', O, [], (w, h) => T().m(0, 0).l(w, 0, w, h * 0.802).c(w / 2, h * 0.802, w / 2, h * 1.1, 0, h * 0.934).z().d, (w, h) => [0, 0, w, h * 0.8]),
  F('flowChartMultidocument', 'Plusieurs documents', O, [], (w, h) => {
    const feuille = (x: number, y: number, l: number, e: number) => T().m(x, y).l(x + l, y, x + l, y + e * 0.86).c(x + l / 2, y + e * 0.86, x + l / 2, y + e * 1.08, x, y + e).z().d;
    return [{ d: feuille(w * 0.138, 0, w * 0.862, h * 0.84) }, { d: feuille(w * 0.069, h * 0.084, w * 0.862, h * 0.84) }, { d: feuille(0, h * 0.168, w * 0.862, h * 0.8) }];
  }, (w, h) => [0, h * 0.17, w * 0.86, h * 0.83]),
  F('flowChartTerminator', 'Début ou fin', O, [], (w, h) => { const [rx, ry] = [Math.min(w / 2, w * 0.161), h / 2]; return T().m(rx, 0).l(w - rx, 0).arc(rx, ry, 270, 180).l(rx, h).arc(rx, ry, 90, 180).z().d; }, (w, h) => [w * 0.05, h * 0.15, w * 0.95, h * 0.85]),
  F('flowChartPreparation', 'Préparation', O, [], (w, h) => poly(w / 5, 0, (w * 4) / 5, 0, w, h / 2, (w * 4) / 5, h, w / 5, h, 0, h / 2), (w, h) => [w / 5, 0, (w * 4) / 5, h]),
  F('flowChartManualInput', 'Saisie manuelle', O, [], (w, h) => poly(0, h / 5, w, 0, w, h, 0, h), (w, h) => [0, h / 5, w, h]),
  F('flowChartManualOperation', 'Opération manuelle', O, [], (w, h) => poly(0, 0, w, 0, (w * 4) / 5, h, w / 5, h), (w, h) => [w / 5, 0, (w * 4) / 5, h]),
  F('flowChartConnector', 'Renvoi', O, [], (w, h) => T().ellipse(w / 2, h / 2, w / 2, h / 2).d, rond),
  F('flowChartOffpageConnector', 'Renvoi hors page', O, [], (w, h) => poly(0, 0, w, 0, w, (h * 4) / 5, w / 2, h, 0, (h * 4) / 5), (w, h) => [0, 0, w, (h * 4) / 5]),
  F('flowChartPunchedCard', 'Carte', O, [], (w, h) => poly(0, h / 5, w / 5, 0, w, 0, w, h, 0, h), (w, h) => [0, h / 5, w, h]),
  F('flowChartPunchedTape', 'Bande perforée', O, [], (w, h) => vague(w, h, [10000, 0], 1), (w, h) => [0, h / 5, w, (h * 4) / 5]),
  F('flowChartSummingJunction', 'Jonction de somme', O, [], (w, h) => [{ d: T().ellipse(w / 2, h / 2, w / 2, h / 2).d }, { d: T().m(w * 0.1464, h * 0.1464).l(w * 0.8536, h * 0.8536).m(w * 0.8536, h * 0.1464).l(w * 0.1464, h * 0.8536).d, fond: false }], rond),
  F('flowChartOr', 'Ou', O, [], (w, h) => [{ d: T().ellipse(w / 2, h / 2, w / 2, h / 2).d }, { d: T().m(w / 2, 0).l(w / 2, h).m(0, h / 2).l(w, h / 2).d, fond: false }], rond),
  F('flowChartCollate', 'Assembler', O, [], (w, h) => poly(0, 0, w, 0, w / 2, h / 2, w, h, 0, h, w / 2, h / 2), marge(0.25)),
  F('flowChartSort', 'Trier', O, [], (w, h) => [{ d: poly(w / 2, 0, w, h / 2, w / 2, h, 0, h / 2) }, { d: T().m(0, h / 2).l(w, h / 2).d, fond: false }], marge(0.25)),
  F('flowChartExtract', 'Extraire', O, [], (w, h) => poly(w / 2, 0, w, h, 0, h), (w, h) => [w / 4, h / 2, (w * 3) / 4, h]),
  F('flowChartMerge', 'Fusionner', O, [], (w, h) => poly(0, 0, w, 0, w / 2, h), (w, h) => [w / 4, 0, (w * 3) / 4, h / 2]),
  F('flowChartOnlineStorage', 'Données stockées', O, [], (w, h) => T().m(w / 6, 0).l(w, 0).arc(w / 6, h / 2, 270, -180).l(w / 6, h).arc(w / 6, h / 2, 90, 180).z().d, (w, h) => [w / 6, 0, (w * 5) / 6, h]),
  F('flowChartDelay', 'Délai', O, [], (w, h) => T().m(0, 0).l(w / 2, 0).arc(w / 2, h / 2, 270, 180).l(0, h).z().d, (w, h) => [0, h * 0.15, w * 0.85, h * 0.85]),
  F('flowChartMagneticTape', 'Accès séquentiel', O, [], (w, h) => { const t = T().m(w / 2, h).arc(w / 2, h / 2, 90, 315); const [x] = t.point; void x; return t.l(w * 0.85, h * 0.8536, w, h * 0.8536, w, h).z().d; }, rond),
  F('flowChartMagneticDisk', 'Disque magnétique', O, [], (w, h) => cylindre(w, h, h / 6), (w, h) => [0, h / 3, w, (h * 5) / 6]),
  F('flowChartMagneticDrum', 'Accès direct', O, [], (w, h) => [{ d: T().m(w / 6, 0).l((w * 5) / 6, 0).arc(w / 6, h / 2, 270, 180).l(w / 6, h).arc(w / 6, h / 2, 90, 180).z().d }, { d: T().m((w * 5) / 6, h).arc(w / 6, h / 2, 90, 180).d, fond: false }], (w, h) => [w / 6, 0, (w * 2) / 3, h]),
  F('flowChartDisplay', 'Affichage', O, [], (w, h) => T().m(0, h / 2).l(w / 6, 0, (w * 5) / 6, 0).arc(w / 6, h / 2, 270, 180).l(w / 6, h).z().d, (w, h) => [w / 6, 0, (w * 5) / 6, h]),

  // ---------- Étoiles et bannières
  F('irregularSeal1', 'Explosion', E, [], (w, h) => poly(...[10800, 5800, 14522, 0, 14155, 5325, 18380, 4457, 16702, 7315, 21097, 8137, 17607, 10475, 21600, 13290, 16837, 12942, 18145, 18095, 14020, 14457, 13247, 19737, 10532, 14935, 8485, 21600, 7715, 15627, 4762, 17617, 5667, 13937, 135, 14587, 3722, 11775, 0, 8615, 4627, 7617, 370, 2295, 7312, 6320, 8352, 2295].map((v, i) => (v / 21600) * (i % 2 ? h : w))), marge(0.25)),
  F('irregularSeal2', 'Grande explosion', E, [], (w, h) => poly(...[11462, 4342, 14790, 0, 14525, 5777, 18007, 3172, 16380, 6532, 21600, 6645, 16985, 9402, 18270, 11290, 16380, 12310, 18877, 15632, 14640, 14350, 14942, 17370, 12180, 15935, 11612, 18842, 9872, 17370, 8700, 19712, 7527, 18125, 4917, 21600, 4805, 18240, 1285, 17825, 3330, 15370, 0, 12877, 3935, 11592, 1172, 8270, 5372, 7817, 4502, 3625, 8550, 6382, 9722, 1887].map((v, i) => (v / 21600) * (i % 2 ? h : w))), marge(0.25)),
  ...([[4, 12500], [5, 19098], [6, 28868], [7, 34601], [8, 37500], [10, 42533], [12, 37500], [16, 37500], [24, 37500], [32, 37500]] as const).map(([n, creux]) =>
    F(`star${n}`, `Étoile à ${n} branches`, E, [creux], (w, h, a) => étoile(n, w, h, a[0]), marge(n < 6 ? 0.3 : 0.18), [surY(0, (_w, h, v) => h / 2 - h * v, (y, _w, h) => (h / 2 - y) / h, (w) => w / 2)])),
  F('ribbon2', 'Ruban vers le haut', E, [16667, 50000], (w, h, a) => RUBAN(w, h, a, true), (w, h, a) => [(w * (1 - p(a[1]))) / 2, h * p(a[0], 33333), (w * (1 + p(a[1]))) / 2, h]),
  F('ribbon', 'Ruban vers le bas', E, [16667, 50000], (w, h, a) => RUBAN(w, h, a, false), (w, h, a) => [(w * (1 - p(a[1]))) / 2, 0, (w * (1 + p(a[1]))) / 2, h * (1 - p(a[0], 33333))]),
  F('verticalScroll', 'Parchemin vertical', E, [12500], (w, h, a) => {
    const e = ss(w, h) * p(a[0], 25000);
    return [
      { d: T().m(e, e).l(e, h - e).l(e / 2, h - e).arc(e / 2, e / 2, 270, -180).l(w - 1.5 * e, h).arc(e / 2, e / 2, 90, -90).l(w - e, e, w - e / 2, e).arc(e / 2, e / 2, 90, -180).l(1.5 * e, 0).arc(e / 2, e / 2, 270, -90).z().d },
      { d: T().m(1.5 * e, 0).arc(e / 2, e / 2, 270, 180).l(1.5 * e, e / 2 + e / 4).l(2 * e, e / 2).m(e / 2, h - e).arc(e / 2, e / 2, 270, 90).l(e, h - e).d, ton: -0.2, trait: false },
      { d: T().m(2 * e, e / 2).arc(e / 2, e / 2, 0, 90).l(w - e, e).m(e / 2, h).arc(e / 2, e / 2, 90, -90).l(e, h - e).d, fond: false },
    ];
  }, (w, h, a) => { const e = ss(w, h) * p(a[0], 25000); return [e, e, w - e, h - e]; }),
  F('horizontalScroll', 'Parchemin horizontal', E, [12500], (w, h, a) => {
    const e = ss(w, h) * p(a[0], 25000);
    return [
      { d: T().m(e, 2 * e).l(e / 2, e).arc(e / 2, e / 2, 270, -90).l(0, h - e / 2).arc(e / 2, e / 2, 180, -90).arc(e / 2, e / 2, 90, -90).l(e, h - e, w - e / 2, h - e).arc(e / 2, e / 2, 90, -90).l(w, e / 2).arc(e / 2, e / 2, 0, -180).l(w - e, e, e / 2, e).d },
      { d: T().m(e, 1.5 * e).arc(e / 2, e / 2, 0, 180).l(e, h - e).m(w - e, e).l(w - e / 2, e).arc(e / 2, e / 2, 90, -90).d, fond: false },
    ];
  }, (w, h, a) => { const e = ss(w, h) * p(a[0], 25000); return [e, e, w - e, h - e]; }),
  F('wave', 'Vague', E, [12500, 0], (w, h, a) => vague(w, h, a, 1), (w, h) => [0, h * 0.25, w, h * 0.75], [surY(0, (_w, h, v) => h * v, (y, _w, h) => y / h, () => 0, 20000)]),
  F('doubleWave', 'Double vague', E, [6250, 0], (w, h, a) => vague(w, h, a, 2), (w, h) => [0, h * 0.15, w, h * 0.85], [surY(0, (_w, h, v) => h * v, (y, _w, h) => y / h, () => 0, 12500)]),

  // ---------- Bulles et légendes
  F('wedgeRectCallout', 'Bulle rectangulaire', U, [-20833, 62500], (w, h, a) => bulleRect(w, h, a, 0), plein, [pointe]),
  F('wedgeRoundRectCallout', 'Bulle arrondie', U, [-20833, 62500, 16667], (w, h, a) => bulleRect(w, h, a, ss(w, h) * p(a[2], 50000)), plein, [pointe]),
  F('wedgeEllipseCallout', 'Bulle ronde', U, [-20833, 62500], bulleRonde, rond, [pointe]),
  F('cloudCallout', 'Bulle de pensée', U, [-20833, 62500], (w, h, a) => {
    const [px, py] = [w / 2 + (w * a[0]) / 100000, h / 2 + (h * a[1]) / 100000];
    const s = ss(w, h);
    const [dx, dy] = [px - w / 2, py - h / 2];
    const long = Math.hypot(dx, dy) || 1;
    const bord = Math.min(long, 0.5 / Math.hypot(dx / long / w, dy / long / h));
    const rond2 = (part: number, r: number) => { const k = bord + (long - bord) * part; return T().ellipse(w / 2 + (dx / long) * k, h / 2 + (dy / long) * k, r, r).d; };
    return nuage(w, h) + rond2(0.25, s / 12) + rond2(0.65, s / 18) + rond2(1, s / 36);
  }, (w, h) => [w * 0.1, h * 0.17, w * 0.76, h * 0.8], [pointe]),
  F('borderCallout1', 'Légende encadrée', U, [18750, -8333, 112500, -38333], légende(false, true), plein, poignéesDeLégende(2)),
  F('borderCallout2', 'Légende encadrée à un angle', U, [18750, -8333, 18750, -16667, 112500, -46667], légende(false, true), plein, poignéesDeLégende(3)),
  F('borderCallout3', 'Légende encadrée à deux angles', U, [18750, -8333, 18750, -16667, 100000, -16667, 112963, -8333], légende(false, true), plein, poignéesDeLégende(4)),
  F('accentCallout1', 'Légende avec barre', U, [18750, -8333, 112500, -38333], légende(true, false), plein, poignéesDeLégende(2)),
  F('accentCallout2', 'Légende avec barre à un angle', U, [18750, -8333, 18750, -16667, 112500, -46667], légende(true, false), plein, poignéesDeLégende(3)),
  F('accentCallout3', 'Légende avec barre à deux angles', U, [18750, -8333, 18750, -16667, 100000, -16667, 112963, -8333], légende(true, false), plein, poignéesDeLégende(4)),
  F('callout1', 'Légende sans cadre', U, [18750, -8333, 112500, -38333], légende(false, false), plein, poignéesDeLégende(2)),
  F('callout2', 'Légende sans cadre à un angle', U, [18750, -8333, 18750, -16667, 112500, -46667], légende(false, false), plein, poignéesDeLégende(3)),
  F('callout3', 'Légende sans cadre à deux angles', U, [18750, -8333, 18750, -16667, 100000, -16667, 112963, -8333], légende(false, false), plein, poignéesDeLégende(4)),
  F('accentBorderCallout1', 'Légende encadrée avec barre', U, [18750, -8333, 112500, -38333], légende(true, true), plein, poignéesDeLégende(2)),
  F('accentBorderCallout2', 'Légende encadrée avec barre à un angle', U, [18750, -8333, 18750, -16667, 112500, -46667], légende(true, true), plein, poignéesDeLégende(3)),
  F('accentBorderCallout3', 'Légende encadrée avec barre à deux angles', U, [18750, -8333, 18750, -16667, 100000, -16667, 112963, -8333], légende(true, true), plein, poignéesDeLégende(4)),
];

const PAR_ID = new Map(FORMES.map((f) => [f.id, f]));

/** Des formes voisines, dessinées comme celle qui leur ressemble le plus ; leur nom d'origine est gardé dans le fichier. */
const PROCHES: Record<string, string> = {
  flowChartOfflineStorage: 'flowChartMerge', nonIsoscelesTrapezoid: 'trapezoid', gear6: 'star12', gear9: 'star16', funnel: 'flowChartMerge', pieWedge: 'rtTriangle', leftCircularArrow: 'circularArrow', leftRightCircularArrow: 'circularArrow',
  swooshArrow: 'rightArrow', leftRightRibbon: 'ribbon', ellipseRibbon: 'ribbon', ellipseRibbon2: 'ribbon2', upDownArrowCallout: 'downArrowCallout', quadArrowCallout: 'quadArrow', chartPlus: 'mathPlus', chartStar: 'star6', chartX: 'mathMultiply', cornerTabs: 'rect', squareTabs: 'rect', plaqueTabs: 'plaque', lineInv: 'line',
};

/** La forme de ce nom ; les boutons d'action deviennent des biseaux, un nom inconnu un rectangle. */
export function formeDe(id: string): Forme {
  return PAR_ID.get(id) ?? PAR_ID.get(PROCHES[id] ?? '') ?? (id.startsWith('actionButton') ? PAR_ID.get('bevel')! : PAR_ID.get('rect')!);
}
export const formeConnue = (id: string): boolean => PAR_ID.has(id) || id in PROCHES || id.startsWith('actionButton');
/** Vrai pour ce qui se trace d'un point à un autre : pas de fond, deux poignées seulement. */
export const estLigne = (id: string): boolean => /^(line|lineInv|(straight|bent|curved)Connector\d)$/.test(id);

export const GROUPES_DE_FORMES: GroupeDeFormes[] = ['Lignes', 'Rectangles', 'Formes de base', 'Flèches', 'Équations', 'Organigrammes', 'Étoiles et bannières', 'Bulles et légendes'];

/** Les proportions d'une forme, complétées par celles d'origine. */
export const proportions = (f: Forme, adj: number[] | undefined): number[] => f.adj.map((v, i) => (Number.isFinite(adj?.[i]) ? (adj as number[])[i] : v));

export function tracerForme(id: string, w: number, h: number, adj?: number[]): Trait[] {
  const f = formeDe(id);
  // Un nom proche n'a pas les mêmes proportions : on garde celles du dessin de remplacement.
  const t = f.tracé(Math.max(w, estLigne(id) ? 0 : 0.01), Math.max(h, estLigne(id) ? 0 : 0.01), proportions(f, f.id === id ? adj : undefined));
  return typeof t === 'string' ? [{ d: t }] : t;
}

export function cadreDuTexte(id: string, w: number, h: number, adj?: number[]): [number, number, number, number] {
  const f = formeDe(id);
  return f.texte?.(w, h, proportions(f, f.id === id ? adj : undefined)) ?? [0, 0, w, h];
}

/** Les morceaux d'un tracé : une lettre (M, L, C, Z) et ses nombres. */
export function lireTracé(d: string): [string, number[]][] {
  return [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map((m) => [m[1], (m[2].match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)]);
}
/** Étire un tracé. */
export const étirer = (d: string, sx: number, sy: number): string => lireTracé(d).map(([c, v]) => c + v.map((x, i) => n2(x * (i % 2 ? sy : sx))).join(' ')).join('');

/**
 * Ne garde d'un tracé que M, L, C et Z suivis de nombres : il vient peut-être d'un fichier étranger.
 */
export function nettoyerTracé(d: unknown): string {
  if (typeof d !== 'string') return '';
  const attendu: Record<string, number> = { M: 2, L: 2, C: 6, Z: 0 };
  return lireTracé(d.slice(0, 400_000)).filter(([c, v]) => v.length === attendu[c] && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6)).map(([c, v]) => c + v.map(n2).join(' ')).join('');
}
