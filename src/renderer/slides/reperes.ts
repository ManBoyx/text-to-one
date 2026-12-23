import type { GroupObject, SlideObject } from '../../formats/slides/model';

/** Géométrie de la scène : positions absolues, boîtes englobantes, aimantation. */

export interface Boîte { x: number; y: number; w: number; h: number }
export interface Pose extends Boîte { rot: number; flipH: boolean; flipV: boolean }

const RAD = Math.PI / 180;
export const tourner = (x: number, y: number, degrés: number): [number, number] => {
  const [c, s] = [Math.cos(degrés * RAD), Math.sin(degrés * RAD)];
  return [x * c - y * s, x * s + y * c];
};

/** Les groupes qui contiennent un objet, du plus grand au plus petit ; null si l'objet n'est pas là. */
export function ancêtres(objets: SlideObject[], id: string): GroupObject[] | null {
  for (const o of objets) {
    if (o.id === id) return [];
    if (o.type === 'group') { const suite = ancêtres(o.children, id); if (suite) return [o, ...suite]; }
  }
  return null;
}
export function trouver(objets: SlideObject[], id: string): SlideObject | null {
  for (const o of objets) {
    if (o.id === id) return o;
    const dedans = o.type === 'group' ? trouver(o.children, id) : null;
    if (dedans) return dedans;
  }
  return null;
}

/** La place d'un objet dans la diapositive, une fois appliqués ses groupes. */
export function poseAbsolue(o: SlideObject, parents: GroupObject[]): Pose {
  let [cx, cy] = [o.x + o.w / 2, o.y + o.h / 2];
  let rot = o.rot ?? 0;
  let [flipH, flipV] = [!!o.flipH, !!o.flipV];
  for (const g of [...parents].reverse()) {
    let [dx, dy] = [cx - g.w / 2, cy - g.h / 2];
    if (g.flipH) { dx = -dx; rot = -rot; flipH = !flipH; }
    if (g.flipV) { dy = -dy; rot = -rot; flipV = !flipV; }
    [dx, dy] = tourner(dx, dy, g.rot ?? 0);
    [cx, cy] = [g.x + g.w / 2 + dx, g.y + g.h / 2 + dy];
    rot += g.rot ?? 0;
  }
  return { x: cx - o.w / 2, y: cy - o.h / 2, w: o.w, h: o.h, rot: ((rot % 360) + 360) % 360, flipH, flipV };
}
/** Un déplacement vu à l'écran, ramené dans le repère du groupe. */
export function versGroupe(dx: number, dy: number, parents: GroupObject[]): [number, number] {
  for (const g of parents) {
    [dx, dy] = tourner(dx, dy, -(g.rot ?? 0));
    if (g.flipH) dx = -dx;
    if (g.flipV) dy = -dy;
  }
  return [dx, dy];
}

/** Les quatre coins d'un objet tourné. */
export function coins(p: Pose | (Boîte & { rot?: number })): [number, number][] {
  const [cx, cy] = [p.x + p.w / 2, p.y + p.h / 2];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => { const [x, y] = tourner((a * p.w) / 2, (b * p.h) / 2, p.rot ?? 0); return [cx + x, cy + y]; });
}
export function englobante(boîtes: (Boîte & { rot?: number })[]): Boîte {
  const pts = boîtes.flatMap((b) => coins(b));
  const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Un groupe épouse ses enfants : après un changement, son cadre et leurs positions sont recalculés sans que rien ne bouge. */
export function resserrer(g: GroupObject): void {
  const b = englobante(g.children);
  if (Math.abs(b.x) + Math.abs(b.y) + Math.abs(b.w - g.w) + Math.abs(b.h - g.h) < 0.05) return;
  let [dx, dy] = [b.x + b.w / 2 - g.w / 2, b.y + b.h / 2 - g.h / 2];
  if (g.flipH) dx = -dx;
  if (g.flipV) dy = -dy;
  [dx, dy] = tourner(dx, dy, g.rot ?? 0);
  const [cx, cy] = [g.x + g.w / 2 + dx, g.y + g.h / 2 + dy];
  for (const o of g.children) { o.x -= b.x; o.y -= b.y; }
  Object.assign(g, { w: b.w, h: b.h, x: cx - b.w / 2, y: cy - b.h / 2 });
}

/** Change la taille d'un objet et de ce qu'il contient. */
export function redimensionner(o: SlideObject, w: number, h: number): void {
  const [sx, sy] = [o.w ? w / o.w : 1, o.h ? h / o.h : 1];
  if (o.type === 'group') for (const c of o.children) {
    const couché = Math.abs(((((c.rot ?? 0) % 180) + 180) % 180) - 90) < 45;
    const [cx, cy] = [(c.x + c.w / 2) * sx, (c.y + c.h / 2) * sy];
    redimensionner(c, c.w * (couché ? sy : sx), c.h * (couché ? sx : sy));
    c.x = cx - c.w / 2;
    c.y = cy - c.h / 2;
  }
  if (o.type === 'table') { o.cols = o.cols.map((c) => c * sx); for (const r of o.rows) r.h *= sy; }
  o.w = w;
  o.h = h;
}

/** Une ligne d'alignement montrée pendant un déplacement. */
export interface Repère { axe: 'x' | 'y'; à: number; de: number; jusque: number }

/** Aimante une boîte sur les bords et les milieux des autres, de la page et des repères ; renvoie le décalage et les lignes à montrer. */
export function aimanter(b: Boîte, autres: Boîte[], page: { width: number; height: number }, guides: { v: number[]; h: number[] }, seuil: number, bords: { x: (0 | 0.5 | 1)[]; y: (0 | 0.5 | 1)[] } = { x: [0, 0.5, 1], y: [0, 0.5, 1] }): { dx: number; dy: number; repères: Repère[] } {
  const chercher = (axe: 'x' | 'y'): { d: number; repères: Repère[] } => {
    const [p, t, q, u] = axe === 'x' ? (['x', 'w', 'y', 'h'] as const) : (['y', 'h', 'x', 'w'] as const);
    const total = axe === 'x' ? page.width : page.height;
    const travers = axe === 'x' ? page.height : page.width;
    const lignes: { à: number; de: number; jusque: number }[] = [
      ...[0, total / 2, total].map((à) => ({ à, de: 0, jusque: travers })), ...(axe === 'x' ? guides.v : guides.h).map((à) => ({ à, de: 0, jusque: travers })),
      ...autres.flatMap((o) => [0, 0.5, 1].map((k) => ({ à: o[p] + o[t] * k, de: o[q], jusque: o[q] + o[u] }))),
    ];
    let mieux = seuil + 1e-6;
    let d = 0;
    for (const k of bords[axe]) for (const l of lignes) {
      const écart = l.à - (b[p] + b[t] * k);
      if (Math.abs(écart) < mieux) { mieux = Math.abs(écart); d = écart; }
    }
    if (mieux > seuil) {
      // Espaces égaux entre voisins : à défaut d'un alignement, l'écart se répète.
      const même = autres.filter((o) => o[q] < b[q] + b[u] && o[q] + o[u] > b[q]).sort((m, n) => m[p] - n[p]);
      for (let i = 0; i + 1 < même.length; i++) {
        const espace = même[i + 1][p] - (même[i][p] + même[i][t]);
        if (espace <= 0) continue;
        for (const cible of [même[i + 1][p] + même[i + 1][t] + espace, même[i][p] - espace - b[t]]) if (bords[axe].length === 3 && Math.abs(cible - b[p]) < mieux) { mieux = Math.abs(cible - b[p]); d = cible - b[p]; }
        const milieu = (même[i][p] + même[i][t] + même[i + 1][p]) / 2 - b[t] / 2;
        if (bords[axe].length === 3 && espace > b[t] && Math.abs(milieu - b[p]) < mieux) { mieux = Math.abs(milieu - b[p]); d = milieu - b[p]; }
      }
    }
    if (mieux > seuil) return { d: 0, repères: [] };
    const repères = lignes.filter((l) => bords[axe].some((k) => Math.abs(l.à - (b[p] + d + b[t] * k)) < 0.05)).map((l): Repère => ({ axe, à: l.à, de: Math.min(l.de, b[q]), jusque: Math.max(l.jusque, b[q] + b[u]) }));
    return { d, repères };
  };
  const [x, y] = [chercher('x'), chercher('y')];
  return { dx: x.d, dy: y.d, repères: [...x.repères, ...y.repères] };
}

/** Les points d'attache d'un objet : milieu de chaque côté, dans l'ordre haut, gauche, bas, droite. */
export function attaches(p: Pose): [number, number][] {
  const [cx, cy] = [p.x + p.w / 2, p.y + p.h / 2];
  return ([[0, -1], [-1, 0], [0, 1], [1, 0]] as const).map(([a, b]) => { const [x, y] = tourner((a * p.w) / 2, (b * p.h) / 2, p.rot); return [cx + x, cy + y]; });
}
