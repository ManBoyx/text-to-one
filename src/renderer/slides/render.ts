import { BarChart3, Film, Image as IcôneImage, Music, Pause, Play, Table as IcôneTableau } from 'lucide';
import { résoudre, enCss, enHex, teinter, type Thème } from '../../formats/slides/couleurs';
import { aspectDeCellule, fondDe, miseEnPage, origineDe, styleDuParagraphe, traitCommun, type Origine } from '../../formats/slides/heritage';
import { estVideTexte, type Cell, type Dash, type Fill, type ImageObject, type LineEnd, type MediaObject, type ShapeObject, type Slide, type SlideObject, type SlidesDoc, type Stroke, type TableObject, type TextBody, type ChartObject } from '../../formats/slides/model';
import { dispositionDe, familleDePlace, placeDe } from '../../formats/slides/themes';
import { cadreDuTexte, estLigne, lireTracé, tracerForme, étirer, type Trait } from '../../shared/formes';
import { COULEURS_DE_SÉRIE, dessinerGraphique, type Graphique } from '../../shared/graphiques';
import { adresseMédiaValide, créerLecteur } from '../../shared/media';
import { mixer } from '../../shared/themes';
import { fr } from '../fr';
import { el, icône } from '../ui/dom';
import { rendreParagraphes, type ContexteDeTexte } from './texte';

/**
 * Où l'on dessine : « miniature » (vignettes, impression, images) ne charge jamais les sons et vidéos, « édition » les
 * montre avec un bouton lecture et montre les emplacements vides, « présentation » leur donne leurs commandes complètes.
 */
export type ModeDeRendu = 'miniature' | 'édition' | 'présentation';

export interface Contexte {
  doc: SlidesDoc;
  diapo: Slide;
  /** Numéro affiché de la diapositive, à partir de 1. */
  numéro: number;
  mode: ModeDeRendu;
}
export const contexteDe = (doc: SlidesDoc, index: number, mode: ModeDeRendu = 'miniature'): Contexte => ({ doc, diapo: doc.slides[index], numéro: index + 1, mode });

const SVG = 'http://www.w3.org/2000/svg';
let suite = 0;
const svg = (nom: string, attributs: Record<string, string | number>, ...enfants: (Node | null)[]): SVGElement => {
  const e = document.createElementNS(SVG, nom);
  for (const [k, v] of Object.entries(attributs)) e.setAttribute(k, String(v));
  e.append(...enfants.filter((x): x is Node => x !== null));
  return e;
};
const r2 = (n: number): number => Math.round(n * 100) / 100;

export function placerObjet(élément: HTMLElement, o: Pick<SlideObject, 'x' | 'y' | 'w' | 'h' | 'rot'>): void {
  élément.style.left = `${r2(o.x)}px`;
  élément.style.top = `${r2(o.y)}px`;
  élément.style.width = `${r2(o.w)}px`;
  élément.style.height = `${r2(o.h)}px`;
  élément.style.transform = o.rot ? `rotate(${o.rot}deg)` : '';
}

// ---------- Fonds ----------

/** Peint un fond (diapositive, cellule) en CSS. */
export function appliquerFond(élément: HTMLElement, fill: Fill, thème: Thème): void {
  const s = élément.style;
  s.backgroundColor = s.backgroundImage = s.backgroundSize = s.backgroundRepeat = '';
  if (!fill) return;
  if (typeof fill === 'string') s.backgroundColor = enCss(fill, thème);
  else if (fill.type === 'gradient') {
    const arrêts = [...fill.stops].sort((a, b) => a.pos - b.pos).map((x) => `${enCss(x.color, thème)} ${x.pos}%`).join(', ');
    s.backgroundImage = fill.radial ? `radial-gradient(circle farthest-corner at center, ${arrêts})` : `linear-gradient(${fill.angle + 90}deg, ${arrêts})`;
  } else {
    const voile = fill.opacity !== undefined && fill.opacity < 1 ? `linear-gradient(rgba(255,255,255,${1 - fill.opacity}), rgba(255,255,255,${1 - fill.opacity})), ` : '';
    s.backgroundImage = `${voile}url("${fill.src}")`;
    s.backgroundSize = fill.tile ? 'auto' : '100% 100%';
    s.backgroundRepeat = fill.tile ? 'repeat' : 'no-repeat';
  }
}

/** Prépare la peinture SVG d'un fond et l'ajoute aux définitions. */
function peinture(fill: Fill, w: number, h: number, thème: Thème, defs: SVGElement, ton = 0): Record<string, string | number> {
  if (!fill) return { fill: 'none' };
  if (typeof fill === 'string') {
    const { hex, alpha } = résoudre(fill, thème);
    return { fill: ton ? teinter(hex, ton) : hex, ...(alpha < 1 ? { 'fill-opacity': alpha } : {}) };
  }
  const id = `p${++suite}`;
  if (fill.type === 'gradient') {
    const a = (fill.angle * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const demi = (Math.abs(w * c) + Math.abs(h * s)) / 2;
    const arrêts = [...fill.stops].sort((x, y) => x.pos - y.pos).map((x) => { const { hex, alpha } = résoudre(x.color, thème); return svg('stop', { offset: `${x.pos}%`, 'stop-color': ton ? teinter(hex, ton) : hex, ...(alpha < 1 ? { 'stop-opacity': alpha } : {}) }); });
    defs.append(fill.radial
      ? svg('radialGradient', { id, gradientUnits: 'userSpaceOnUse', cx: w / 2, cy: h / 2, r: Math.hypot(w, h) / 2 || 1 }, ...arrêts)
      : svg('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: r2(w / 2 - c * demi), y1: r2(h / 2 - s * demi), x2: r2(w / 2 + c * demi), y2: r2(h / 2 + s * demi) }, ...arrêts));
  } else {
    const [l, e] = fill.tile ? [120, 120] : [Math.max(1, w), Math.max(1, h)];
    defs.append(svg('pattern', { id, patternUnits: 'userSpaceOnUse', width: l, height: e }, svg('image', { href: fill.src, width: l, height: e, preserveAspectRatio: fill.tile ? 'xMidYMid slice' : 'none', opacity: fill.opacity ?? 1 })));
  }
  return { fill: `url(#${id})` };
}

// ---------- Traits et flèches ----------

const MOTIFS: Record<Dash, number[]> = { solid: [], dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3] };
export const motifDe = (dash: Dash | undefined, w: number): string => MOTIFS[dash ?? 'solid'].map((n) => r2(n * Math.max(w, 1))).join(' ');
function attributsDeTrait(s: Stroke | null | undefined, thème: Thème): Record<string, string | number> {
  if (!s || !s.width) return { stroke: 'none' };
  const { hex, alpha } = résoudre(s.color, thème);
  return { stroke: hex, 'stroke-width': r2(s.width), 'stroke-linejoin': 'round', ...(alpha < 1 ? { 'stroke-opacity': alpha } : {}), ...(s.dash && s.dash !== 'solid' ? { 'stroke-dasharray': motifDe(s.dash, s.width) } : {}) };
}

const TAILLE_DE_BOUT = { sm: 2, med: 3, lg: 5 };
/** Le bout d'une ligne et la longueur dont il faut raccourcir le trait pour qu'il ne dépasse pas la pointe. */
function dessinerBout(b: LineEnd, x: number, y: number, angle: number, s: Stroke, thème: Thème): { dessin: SVGElement; retrait: number } {
  const e = Math.max(s.width, 1.6);
  const long = TAILLE_DE_BOUT[b.size ?? 'med'] * e;
  const { hex, alpha } = résoudre(s.color, thème);
  const pt = (u: number, v: number): string => `${r2(x + u * Math.cos(angle) - v * Math.sin(angle))} ${r2(y + u * Math.sin(angle) + v * Math.cos(angle))}`;
  const plein = { fill: hex, 'fill-opacity': alpha };
  const demi = long / 2;
  switch (b.type) {
    case 'oval':
      return { dessin: svg('circle', { cx: x, cy: y, r: demi, ...plein }), retrait: 0 };
    case 'diamond':
      return { dessin: svg('path', { d: `M${pt(demi, 0)}L${pt(0, demi)}L${pt(-demi, 0)}L${pt(0, -demi)}Z`, ...plein }), retrait: 0 };
    case 'arrow':
      return { dessin: svg('path', { d: `M${pt(-long, -demi * 1.1)}L${pt(0, 0)}L${pt(-long, demi * 1.1)}`, fill: 'none', stroke: hex, 'stroke-opacity': alpha, 'stroke-width': r2(s.width), 'stroke-linejoin': 'miter' }), retrait: s.width * 0.9 };
    case 'stealth':
      return { dessin: svg('path', { d: `M${pt(0, 0)}L${pt(-long, demi)}L${pt(-long * 0.68, 0)}L${pt(-long, -demi)}Z`, ...plein }), retrait: long * 0.66 };
    default:
      return { dessin: svg('path', { d: `M${pt(0, 0)}L${pt(-long, demi)}L${pt(-long, -demi)}Z`, ...plein }), retrait: long * 0.9 };
  }
}
/** Trace une ligne et ses bouts. */
function ligneAvecBouts(d: string, s: Stroke, thème: Thème): SVGElement[] {
  const m = lireTracé(d);
  const pts = m.filter(([c]) => c !== 'Z');
  if (pts.length < 2 || (!s.head && !s.tail)) return [svg('path', { d, fill: 'none', ...attributsDeTrait(s, thème) })];
  const sortie: SVGElement[] = [];
  const fin = (v: number[]): [number, number] => [v[v.length - 2], v[v.length - 1]];
  const finit = (depuis: [number, number], vers: [number, number]): number => Math.atan2(vers[1] - depuis[1], vers[0] - depuis[0]);
  if (s.tail) {
    const dernier = pts[pts.length - 1];
    const bout = fin(dernier[1]);
    const avant: [number, number] = dernier[0] === 'C' ? [dernier[1][2], dernier[1][3]] : fin(pts[pts.length - 2][1]);
    const angle = finit(Math.hypot(avant[0] - bout[0], avant[1] - bout[1]) < 0.01 ? fin(pts[pts.length - 2][1]) : avant, bout);
    const { dessin, retrait } = dessinerBout(s.tail, ...bout, angle, s, thème);
    const [dx, dy] = [Math.cos(angle) * retrait, Math.sin(angle) * retrait];
    for (let i = dernier[0] === 'C' ? 2 : 0; i < dernier[1].length; i += 2) { dernier[1][i] -= dx; dernier[1][i + 1] -= dy; }
    sortie.push(dessin);
  }
  if (s.head) {
    const premier = pts[0];
    const second = pts[1];
    const bout = fin(premier[1]);
    let après: [number, number] = [second[1][0], second[1][1]];
    if (Math.hypot(après[0] - bout[0], après[1] - bout[1]) < 0.01) après = fin(second[1]);
    const angle = finit(après, bout);
    const { dessin, retrait } = dessinerBout(s.head, ...bout, angle, s, thème);
    premier[1][0] -= Math.cos(angle) * retrait;
    premier[1][1] -= Math.sin(angle) * retrait;
    sortie.push(dessin);
  }
  return [svg('path', { d: m.map(([c, v]) => c + v.map(r2).join(' ')).join(''), fill: 'none', ...attributsDeTrait(s, thème) }), ...sortie];
}

/** Les tracés d'une forme à sa taille réelle. */
export function tracésDe(o: Pick<ShapeObject, 'shape' | 'adj' | 'path' | 'w' | 'h'>): Trait[] {
  return o.path ? o.path.parts.map((p) => ({ ...p, d: étirer(p.d, o.w / o.path!.w, o.h / o.path!.h) })) : tracerForme(o.shape, o.w, o.h, o.adj);
}

function dessinDeForme(o: ShapeObject, thème: Thème, saisissable = false): SVGElement {
  const defs = svg('defs', {});
  const g = svg('g', o.flipH || o.flipV ? { transform: `translate(${o.flipH ? r2(o.w) : 0} ${o.flipV ? r2(o.h) : 0}) scale(${o.flipH ? -1 : 1} ${o.flipV ? -1 : 1})` } : {});
  const trait = o.stroke && o.stroke.width > 0 ? o.stroke : null;
  for (const t of tracésDe(o)) {
    if (t.fond !== false && o.fill) g.append(svg('path', { d: t.d, 'fill-rule': 'evenodd', ...peinture(o.fill, o.w, o.h, thème, defs, t.ton ?? 0) }));
    if (t.trait !== false && trait) g.append(...(/Z\s*$/.test(t.d) ? [svg('path', { d: t.d, fill: 'none', ...attributsDeTrait(trait, thème) })] : ligneAvecBouts(t.d, trait, thème)));
    // Un trait fin s'attrape à quelques pixels près.
    if (saisissable && !o.fill && t.trait !== false) g.append(svg('path', { d: t.d, class: 'prise', fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(14, (trait?.width ?? 0) + 6) }));
  }
  return svg('svg', { class: 'obj-forme', width: r2(Math.max(1, o.w)), height: r2(Math.max(1, o.h)), 'aria-hidden': 'true' }, defs.childNodes.length ? defs : null, g);
}

// ---------- Texte ----------

export const contexteDeTexte = (c: Contexte, origine: Origine): ContexteDeTexte => ({ thème: c.doc.theme, origine, numéro: c.numéro });

/** Le cadre du texte d'une forme : marges, ancrage, sens d'écriture ; les paragraphes vont dans « .txt-corps ». */
export function cadreDeTexte(o: ShapeObject, corps: TextBody, c: Contexte, origine: Origine): HTMLElement {
  const mise = miseEnPage(corps, origine);
  const [x0, y0, x1, y1] = o.path ? [0, 0, o.w, o.h] : cadreDuTexte(o.shape, o.w, o.h, o.adj);
  const cadre = el('div', 'txt');
  const s = cadre.style;
  s.left = `${r2(o.flipH ? o.w - x1 : x0)}px`;
  s.top = `${r2(o.flipV ? o.h - y1 : y0)}px`;
  s.width = `${r2(Math.max(0, x1 - x0))}px`;
  s.height = `${r2(Math.max(0, y1 - y0))}px`;
  s.padding = `${r2(mise.inset[1])}px ${r2(mise.inset[2])}px ${r2(mise.inset[3])}px ${r2(mise.inset[0])}px`;
  s.justifyContent = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[mise.anchor];
  if (o.flipV) s.transform = 'rotate(180deg)';
  if (mise.vert) {
    s.writingMode = 'vertical-rl';
    if (mise.vert === 'vert270') s.transform = 'rotate(180deg)';
  }
  if (!mise.wrap) cadre.classList.add('sans-retour');
  const bloc = el('div', 'txt-corps');
  if (corps.scale && corps.scale < 1) bloc.style.setProperty('--e', String(corps.scale));
  if (mise.columns && mise.columns > 1) Object.assign(bloc.style, { columnCount: String(mise.columns), columnGap: '24px' });
  if (!mise.wrap) bloc.style.alignSelf = { left: 'flex-start', center: 'center', right: 'flex-end', justify: 'flex-start' }[styleDuParagraphe(corps, corps.paragraphs[0] ?? { runs: [] }, origine).align];
  bloc.append(...rendreParagraphes(corps, contexteDeTexte(c, origine)));
  cadre.append(bloc);
  return cadre;
}

// ---------- Objets ----------

/** Le bloc d'un son ou d'une vidéo, selon l'endroit où l'on dessine. */
function rendreMédia(o: MediaObject, mode: ModeDeRendu): HTMLElement {
  const élément = el('div', `obj obj-media obj-media-${o.kind}`);
  const titre = el('div', 'media-title', o.title);
  const repère = el('span', 'media-icon');
  repère.append(icône(o.kind === 'video' ? Film : Music));
  if (o.poster && mode !== 'présentation') élément.style.background = `#000 url("${o.poster}") center / contain no-repeat`;
  if (mode === 'miniature' || !adresseMédiaValide(o.src)) {
    élément.append(...(o.poster ? [] : [repère, titre]));
    return élément;
  }
  const lecteur = créerLecteur(o.src, o.title, mode === 'présentation');
  lecteur.classList.add('media-player');
  if (lecteur instanceof HTMLVideoElement && o.poster) lecteur.poster = o.poster;
  if (mode === 'présentation') {
    lecteur.loop = !!o.loop;
    if (o.autoplay) lecteur.dataset.auto = '';
    élément.append(...(o.kind === 'audio' ? [repère, titre] : []), lecteur);
    return élément;
  }
  // En édition : pas de commandes natives (elles gêneraient le déplacement), un seul bouton lecture / pause.
  const bouton = el('button', 'media-play');
  bouton.type = 'button';
  const majBouton = () => {
    const lit = !lecteur.paused;
    bouton.replaceChildren(icône(lit ? Pause : Play));
    bouton.setAttribute('aria-label', lit ? fr.media.pause : fr.media.play);
  };
  majBouton();
  for (const é of ['play', 'pause', 'ended']) lecteur.addEventListener(é, majBouton);
  bouton.addEventListener('click', () => (lecteur.paused ? void lecteur.play().catch(() => undefined) : lecteur.pause()));
  élément.append(...(o.kind === 'audio' ? [repère] : []), titre, lecteur, bouton);
  return élément;
}

function rendreImage(o: ImageObject, thème: Thème): HTMLElement {
  const élément = el('div', 'obj obj-image');
  const cadre = el('div', 'img-cadre');
  const image = el('img');
  image.src = o.src;
  image.alt = o.alt ?? '';
  image.draggable = false;
  const [g, h, d, b] = o.crop ?? [0, 0, 0, 0];
  const [l, e] = [100 / Math.max(0.01, 1 - g - d), 100 / Math.max(0.01, 1 - h - b)];
  Object.assign(image.style, { left: `${r2(-g * l)}%`, top: `${r2(-h * e)}%`, width: `${r2(l)}%`, height: `${r2(e)}%` });
  const filtres = [o.gray && 'grayscale(1)', o.brightness && `brightness(${r2(1 + o.brightness / 100)})`, o.contrast && `contrast(${r2(1 + o.contrast / 100)})`].filter(Boolean);
  if (filtres.length) image.style.filter = filtres.join(' ');
  if (o.flipH || o.flipV) cadre.style.transform = `scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`;
  const découpe = o.shape && o.shape !== 'rect' ? tracerForme(o.shape, o.w, o.h, o.adj).filter((t) => t.fond !== false).map((t) => t.d).join('') : '';
  if (découpe) cadre.style.clipPath = `path(evenodd, "${découpe}")`;
  cadre.append(image);
  élément.append(cadre);
  if (o.stroke && o.stroke.width > 0) élément.append(dessinDeForme({ ...o, type: 'shape', shape: o.shape ?? 'rect', fill: null, stroke: o.stroke }, thème));
  return élément;
}

const bordCss = (s: Stroke | null, thème: Thème): string => (s && s.width > 0 ? `${r2(s.width)}px ${!s.dash || s.dash === 'solid' ? (s.double ? 'double' : 'solid') : /ot$/i.test(s.dash) && s.dash.length < 7 ? 'dotted' : 'dashed'} ${enCss(s.color, thème)}` : 'none');

function rendreTableau(o: TableObject, c: Contexte): HTMLElement {
  const élément = el('div', 'obj obj-table');
  const table = el('table', 'tableau');
  const colonnes = el('colgroup');
  const total = o.cols.reduce((s, x) => s + x, 0) || 1;
  for (const l of o.cols) colonnes.append(Object.assign(el('col'), { style: `width:${r2((l / total) * 100)}%` }));
  table.append(colonnes);
  const aspects = o.rows.map((r, i) => r.cells.map((_, j) => aspectDeCellule(o, i, j)));
  const précise = (cellule: Cell | undefined, côté: 'l' | 't' | 'r' | 'b'): boolean => cellule?.borders?.[côté] !== undefined;
  o.rows.forEach((rangée, i) => {
    const tr = table.insertRow();
    tr.style.height = `${r2(rangée.h)}px`;
    rangée.cells.forEach((cellule, j) => {
      if (cellule.merged) return;
      const td = tr.insertCell();
      td.dataset.r = String(i);
      td.dataset.c = String(j);
      if (cellule.colspan) td.colSpan = Math.min(cellule.colspan, o.cols.length - j);
      if (cellule.rowspan) td.rowSpan = Math.min(cellule.rowspan, o.rows.length - i);
      const a = aspects[i][j];
      const [i2, j2] = [i + (cellule.rowspan ?? 1), j + (cellule.colspan ?? 1)];
      appliquerFond(td, a.fill, c.doc.theme);
      const voisin = (r: number, k: number, côté: 'l' | 't' | 'r' | 'b', propre: 'l' | 't' | 'r' | 'b') => traitCommun(a.borders[propre], aspects[r]?.[k]?.borders[côté] ?? null, précise(cellule, propre), précise(o.rows[r]?.cells[k], côté));
      td.style.borderLeft = bordCss(j > 0 ? voisin(i, j - 1, 'r', 'l') : a.borders.l, c.doc.theme);
      td.style.borderTop = bordCss(i > 0 ? voisin(i - 1, j, 'b', 't') : a.borders.t, c.doc.theme);
      td.style.borderRight = bordCss(j2 < o.cols.length ? voisin(i, j2, 'l', 'r') : a.borders.r, c.doc.theme);
      td.style.borderBottom = bordCss(i2 < o.rows.length ? voisin(i2, j, 't', 'b') : a.borders.b, c.doc.theme);
      const origine: Origine = { cellule: a.style };
      const mise = miseEnPage(cellule.text, origine);
      td.style.padding = `${r2(mise.inset[1])}px ${r2(mise.inset[2])}px ${r2(mise.inset[3])}px ${r2(mise.inset[0])}px`;
      td.style.verticalAlign = mise.anchor;
      const bloc = el('div', 'txt-corps');
      if (mise.vert) bloc.style.writingMode = 'vertical-rl';
      if (mise.vert === 'vert270') bloc.style.transform = 'rotate(180deg)';
      bloc.append(...rendreParagraphes(cellule.text, contexteDeTexte(c, origine)));
      td.append(bloc);
    });
  });
  élément.append(table);
  return élément;
}

/** Un graphique prend les couleurs du thème, sauf celles qu'on lui a données. */
export const graphiqueAuxCouleurs = (g: Graphique, thème: Thème): Graphique => ({ ...g, séries: g.séries.map((s, i) => (s.couleur ? s : { ...s, couleur: enHex(`accent${(i % 6) + 1}`, thème) })) });
/** Les parts d'un secteur suivent un ordre fixe de couleurs : on y met celles du thème. */
export const colorerSecteurs = (dessin: string, thème: Thème): string => COULEURS_DE_SÉRIE.reduce((s, c, i) => s.replaceAll(new RegExp(c, 'gi'), i < 6 ? enHex(`accent${i + 1}`, thème) : enHex(`accent${i - 5}:35`, thème)), dessin);
export function svgDuGraphique(o: ChartObject, doc: SlidesDoc): string {
  const k = Math.max(0.5, (doc.width / 960) * 1.35);
  let dessin = dessinerGraphique(graphiqueAuxCouleurs(o.chart, doc.theme), Math.max(40, o.w / k), Math.max(40, o.h / k), { fond: null });
  if (o.chart.type === 'secteurs' || o.chart.type === 'anneau') dessin = colorerSecteurs(dessin, doc.theme);
  const [encre, fond] = [enHex('tx1', doc.theme), enHex('bg1', doc.theme)];
  return dessin.replace(/^<svg([^>]*?) width="[\d.]+" height="[\d.]+"/, '<svg$1 width="100%" height="100%"').replaceAll('fill="#1d2330"', `fill="${encre}"`).replaceAll('"#5b6678"', `"${mixer(encre, fond, 0.3)}"`).replaceAll('"#dfe3e9"', `"${mixer(fond, encre, 0.14)}"`).replaceAll('stroke="#ffffff"', `stroke="${fond}"`);
}

const OUTILS_D_EMPLACEMENT: [string, string, Parameters<typeof icône>[0], RegExp][] = [
  ['tableau', 'Insérer un tableau', IcôneTableau, /^(obj|tbl)$/], ['graphique', 'Insérer un graphique', BarChart3, /^(obj|chart)$/], ['image', 'Insérer une image', IcôneImage, /^(obj|pic)$/], ['media', 'Insérer un son ou une vidéo', Film, /^(obj|media)$/],
];
/** Un emplacement vide : son texte d'invite et de quoi y mettre un tableau, une image… */
function habillerVide(élément: HTMLElement, o: ShapeObject, c: Contexte, origine: Origine): void {
  const place = placeDe(dispositionDe(c.doc, c.diapo.layout), o);
  élément.classList.add('est-vide');
  const invite = place?.prompt ?? (familleDePlace(o.ph!.type) === 'title' ? 'Titre' : 'Texte');
  const corps = élément.querySelector('.txt-corps');
  if (corps) corps.replaceChildren(...rendreParagraphes({ ...o.text!, paragraphs: [{ ...o.text!.paragraphs[0], runs: [{ text: invite }] }] }, contexteDeTexte(c, origine)));
  const outils = OUTILS_D_EMPLACEMENT.filter(([, , , t]) => t.test(o.ph!.type));
  if (!outils.length || o.w < 130 || o.h < 150) return;
  const barre = el('div', 'ph-outils');
  for (const [id, titre, image] of outils) {
    const b = el('button', 'ph-outil');
    b.type = 'button';
    b.dataset.inserer = id;
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(icône(image, 26));
    barre.append(b);
  }
  élément.append(barre);
}

function ombres(o: SlideObject, thème: Thème): string {
  const f: string[] = [];
  if (o.shadow) {
    const a = (o.shadow.angle * Math.PI) / 180;
    f.push(`drop-shadow(${r2(Math.cos(a) * o.shadow.distance)}px ${r2(Math.sin(a) * o.shadow.distance)}px ${r2(o.shadow.blur / 2)}px ${enCss(o.shadow.color, thème)})`);
  }
  if (o.glow) f.push(`drop-shadow(0 0 ${r2(o.glow.size / 2)}px ${enCss(o.glow.color, thème)})`, `drop-shadow(0 0 ${r2(o.glow.size / 3)}px ${enCss(o.glow.color, thème)})`);
  return f.join(' ');
}

/** Fabrique l'élément d'un objet, aux dimensions de la diapositive. */
export function rendreObjet(o: SlideObject, c: Contexte): HTMLElement {
  let élément: HTMLElement;
  switch (o.type) {
    case 'shape': {
      élément = el('div', `obj ${o.textBox || o.ph || (!o.fill && !o.stroke) ? 'obj-text' : 'obj-shape'}${estLigne(o.shape) && !o.path ? ' obj-ligne' : ''}`);
      const place = o.ph ? placeDe(dispositionDe(c.doc, c.diapo.layout), o) : undefined;
      const peint = { ...o, fill: o.fill ?? place?.fill ?? null, stroke: o.stroke ?? place?.stroke ?? null };
      if (peint.fill || peint.stroke) élément.append(dessinDeForme(peint, c.doc.theme, c.mode === 'édition'));
      if (o.text) {
        const origine = origineDe(c.doc, c.diapo, o);
        élément.append(cadreDeTexte(o, o.text, c, origine));
        if (o.ph && c.mode === 'édition' && estVideTexte(o.text) && !o.text.paragraphs.some((p) => p.runs.some((r) => r.field))) habillerVide(élément, o, c, origine);
      }
      break;
    }
    case 'image':
      élément = rendreImage(o, c.doc.theme);
      break;
    case 'media':
      élément = rendreMédia(o, c.mode);
      break;
    case 'table':
      élément = rendreTableau(o, c);
      break;
    case 'chart':
      élément = el('div', 'obj obj-chart');
      élément.innerHTML = svgDuGraphique(o, c.doc);
      break;
    case 'group':
      élément = el('div', 'obj obj-group');
      élément.append(...o.children.map((x) => rendreObjet(x, c)));
      break;
  }
  élément.dataset.id = o.id;
  if (o.link) élément.dataset.lien = o.link;
  if (o.hidden) élément.classList.add('est-masqué');
  placerObjet(élément, o);
  if (o.type === 'group' && (o.flipH || o.flipV)) élément.style.transform += ` scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`;
  if (o.opacity !== undefined && o.opacity < 1) élément.style.opacity = String(o.opacity);
  const filtre = ombres(o, c.doc.theme);
  if (filtre) élément.style.filter = filtre;
  if (o.reflection) élément.style.setProperty('-webkit-box-reflect', 'below 0 linear-gradient(transparent 62%, rgba(0, 0, 0, 0.35))');
  return élément;
}

/** Le décor que la disposition ajoute derrière les objets. */
export function rendreDécor(c: Contexte): HTMLElement {
  const décor = el('div', 'slide-décor');
  const l = c.diapo.noDecor ? undefined : dispositionDe(c.doc, c.diapo.layout);
  if (l) décor.append(...l.objects.map((o) => rendreObjet(o, { ...c, mode: 'miniature' })));
  return décor;
}

/** Une diapositive complète, à sa taille réelle : on la réduit ou l'agrandit avec `transform: scale`. */
export function rendreDiapo(c: Contexte): HTMLElement {
  const conteneur = el('div', 'slide');
  conteneur.style.width = `${c.doc.width}px`;
  conteneur.style.height = `${c.doc.height}px`;
  appliquerFond(conteneur, fondDe(c.doc, c.diapo), c.doc.theme);
  conteneur.append(rendreDécor(c), ...c.diapo.objects.filter((o) => !o.hidden).map((o) => rendreObjet(o, c)));
  return conteneur;
}

/** Une diapositive réduite dans une boîte de la largeur voulue (miniature). */
export function miniature(doc: SlidesDoc, index: number, largeur: number): HTMLElement {
  const échelle = largeur / doc.width;
  const boîte = el('div', 'thumb-frame');
  boîte.style.width = `${largeur}px`;
  boîte.style.height = `${r2(doc.height * échelle)}px`;
  const rendu = rendreDiapo(contexteDe(doc, index));
  rendu.inert = true;
  rendu.style.transform = `scale(${échelle})`;
  boîte.append(rendu);
  return boîte;
}
