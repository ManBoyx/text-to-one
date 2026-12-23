import { celluleVide, sansVide, type Borders, type Cell, type SlideObject, type Stroke, type TableObject } from '../../formats/slides/model';
import type { Atelier } from './atelier';
import type { PlageDeCellules } from './scene';

/** Les actions sur les tableaux : rangées, colonnes, fusions, bordures. */

const neuve = (modèle: Cell | undefined): Cell => sansVide<Cell>({ text: modèle ? { ...structuredClone(modèle.text), paragraphs: [{ runs: [], ...(modèle.text.paragraphs[0]?.align ? { align: modèle.text.paragraphs[0].align } : {}) }] } : celluleVide().text, fill: modèle?.fill, borders: modèle?.borders && structuredClone(modèle.borders) });

export function insérerRangée(t: TableObject, r: number): void {
  const modèle = t.rows[Math.min(r, t.rows.length - 1)] ?? t.rows[0];
  const h = modèle.h;
  t.rows.splice(r, 0, { h, cells: t.cols.map((_, j) => neuve(t.rows[Math.max(0, r - 1)]?.cells[j])) });
  // Une cellule fusionnée traversée par la nouvelle rangée grandit avec elle.
  t.rows.slice(0, r).forEach((x, i) => x.cells.forEach((c, j) => {
    if ((c.rowspan ?? 1) > r - i) { c.rowspan = (c.rowspan ?? 1) + 1; for (let k = 0; k < (c.colspan ?? 1); k++) t.rows[r].cells[j + k] = { ...celluleVide(), merged: true }; }
  }));
  t.h += h;
}
export function insérerColonne(t: TableObject, c: number): void {
  const l = t.w / (t.cols.length + 1);
  const k = (t.w - l) / t.w;
  t.cols = t.cols.map((x) => x * k);
  t.cols.splice(c, 0, l);
  t.rows.forEach((r) => r.cells.splice(c, 0, neuve(r.cells[Math.max(0, c - 1)])));
  t.rows.forEach((r, i) => r.cells.slice(0, c).forEach((x, j) => {
    if ((x.colspan ?? 1) > c - j) { x.colspan = (x.colspan ?? 1) + 1; for (let n = 0; n < (x.rowspan ?? 1); n++) t.rows[i + n].cells[c] = { ...celluleVide(), merged: true }; }
  }));
}
export function retirerRangées(t: TableObject, r0: number, r1: number): boolean {
  if (r1 - r0 + 1 >= t.rows.length) return false;
  for (let r = r1; r >= r0; r--) {
    t.rows.forEach((x, i) => x.cells.forEach((c, j) => {
      const n = c.rowspan ?? 1;
      if (n < 2 || i > r || i + n <= r) return;
      if (n === 2) delete c.rowspan; else c.rowspan = n - 1;
      // La cellule d'origine disparaît : la suivante prend sa place.
      if (i === r) { t.rows[i + 1].cells[j] = { ...c }; }
    }));
    t.h -= t.rows[r].h;
    t.rows.splice(r, 1);
  }
  return true;
}
export function retirerColonnes(t: TableObject, c0: number, c1: number): boolean {
  if (c1 - c0 + 1 >= t.cols.length) return false;
  for (let c = c1; c >= c0; c--) {
    t.rows.forEach((x) => x.cells.forEach((cell, j) => {
      const n = cell.colspan ?? 1;
      if (n < 2 || j > c || j + n <= c) return;
      if (n === 2) delete cell.colspan; else cell.colspan = n - 1;
      if (j === c) x.cells[j + 1] = { ...cell };
    }));
    t.w -= t.cols[c];
    t.cols.splice(c, 1);
    for (const r of t.rows) r.cells.splice(c, 1);
  }
  return true;
}
/** Fusionne une plage : les textes sont réunis dans la première cellule. */
export function fusionner(t: TableObject, p: PlageDeCellules): void {
  const tête = t.rows[p.r0].cells[p.c0];
  const textes = [];
  for (let r = p.r0; r <= p.r1; r++) for (let c = p.c0; c <= p.c1; c++) {
    const x = t.rows[r].cells[c];
    if (!x.merged) textes.push(...x.text.paragraphs.filter((q) => q.runs.length));
    if (r !== p.r0 || c !== p.c0) t.rows[r].cells[c] = { ...celluleVide(), merged: true };
  }
  tête.text.paragraphs = textes.length ? textes : [{ runs: [] }];
  if (p.c1 > p.c0) tête.colspan = p.c1 - p.c0 + 1; else delete tête.colspan;
  if (p.r1 > p.r0) tête.rowspan = p.r1 - p.r0 + 1; else delete tête.rowspan;
}
export function scinder(t: TableObject, r: number, c: number): void {
  const tête = t.rows[r].cells[c];
  for (let i = 0; i < (tête.rowspan ?? 1); i++) for (let j = 0; j < (tête.colspan ?? 1); j++) if (i || j) t.rows[r + i].cells[c + j] = sansVide<Cell>({ ...celluleVide(), fill: tête.fill, borders: tête.borders && structuredClone(tête.borders) });
  delete tête.rowspan;
  delete tête.colspan;
}

export type GenreDeBordure = 'toutes' | 'aucune' | 'contour' | 'intérieur' | 'haut' | 'bas' | 'gauche' | 'droite';
/** Pose ou retire des bordures autour ou à l'intérieur d'une plage. */
export function border(t: TableObject, p: PlageDeCellules, genre: GenreDeBordure, trait: Stroke | null): void {
  for (let r = p.r0; r <= p.r1; r++) for (let c = p.c0; c <= p.c1; c++) {
    const x = t.rows[r].cells[c];
    if (x.merged) continue;
    const [bas, droite] = [r + (x.rowspan ?? 1) - 1, c + (x.colspan ?? 1) - 1];
    const bord = { t: r === p.r0, b: bas >= p.r1, l: c === p.c0, r: droite >= p.c1 };
    const b: Borders = { ...x.borders };
    const s = genre === 'aucune' ? null : trait;
    for (const côté of ['t', 'b', 'l', 'r'] as const) {
      const oui = genre === 'toutes' || genre === 'aucune' || (genre === 'contour' && bord[côté]) || (genre === 'intérieur' && !bord[côté]) || (genre === 'haut' && côté === 't' && bord.t) || (genre === 'bas' && côté === 'b' && bord.b) || (genre === 'gauche' && côté === 'l' && bord.l) || (genre === 'droite' && côté === 'r' && bord.r);
      if (oui) b[côté] = s && { ...s };
    }
    x.borders = b;
  }
}

export const plageDe = (a: Atelier, t: TableObject): PlageDeCellules => a.scène.cellules ?? { r0: 0, c0: 0, r1: t.rows.length - 1, c1: t.cols.length - 1 };
export type ActionDeTableau = 'rangée-avant' | 'rangée-après' | 'colonne-avant' | 'colonne-après' | 'retirer-rangées' | 'retirer-colonnes' | 'fusionner' | 'scinder' | 'répartir-rangées' | 'répartir-colonnes';

export function agirSurTableau(a: Atelier, quoi: ActionDeTableau): void {
  const o = a.scène.objetSélectionné();
  if (o?.type !== 'table') return;
  const p = plageDe(a, o);
  const agir = (f: (t: TableObject) => void): void => a.scène.modifier((x: SlideObject) => { if (x.type === 'table') f(x); }, true);
  switch (quoi) {
    case 'rangée-avant': return agir((t) => insérerRangée(t, p.r0));
    case 'rangée-après': return agir((t) => insérerRangée(t, p.r1 + 1));
    case 'colonne-avant': return agir((t) => insérerColonne(t, p.c0));
    case 'colonne-après': return agir((t) => insérerColonne(t, p.c1 + 1));
    case 'retirer-rangées': if (p.r1 - p.r0 + 1 >= o.rows.length) return a.scène.supprimer(); return agir((t) => retirerRangées(t, p.r0, p.r1));
    case 'retirer-colonnes': if (p.c1 - p.c0 + 1 >= o.cols.length) return a.scène.supprimer(); return agir((t) => retirerColonnes(t, p.c0, p.c1));
    case 'fusionner': return agir((t) => { if (p.r0 !== p.r1 || p.c0 !== p.c1) fusionner(t, p); });
    case 'scinder': return agir((t) => { for (let r = p.r0; r <= p.r1; r++) for (let c = p.c0; c <= p.c1; c++) { const x = t.rows[r].cells[c]; if (x.colspan || x.rowspan) scinder(t, r, c); } });
    case 'répartir-rangées': return agir((t) => { for (const r of t.rows) r.h = t.h / t.rows.length; });
    case 'répartir-colonnes': return agir((t) => { t.cols = t.cols.map(() => t.w / t.cols.length); });
  }
}
