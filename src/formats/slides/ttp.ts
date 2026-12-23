import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { nettoyerTracé } from '../../shared/formes';
import { nettoyerGraphique, type Graphique } from '../../shared/graphiques';
import { adresseMédiaValide, extDeMédia, genreDeAdresse, mimeDeMédiaParExt } from '../../shared/media';
import { FormatError } from '../errors';
import { bytesToDataUrl, dataUrlToBytes, extForMime, mimeForExt } from '../images';
import { CLÉS_DE_COULEUR, nettoyerCouleur, type Couleur, type Thème } from './couleurs';
import {
  MAX_OBJECTS, MAX_SLIDES, SLIDE_H, SLIDE_W, corpsDeTexte, nouvelId, sansVide, zoneDeTexte, forme,
  type Accroche, type Anim, type AnimEffect, type Borders, type Bullet, type Cell, type Dash, type Direction, type Fill, type GradientStop, type LevelStyle, type LineEnd, type NumStyle, type Paragraph, type ParaStyle, type Place, type Run, type RunStyle,
  type Slide, type SlideLayout, type SlideObject, type SlidesDoc, type Stroke, type TextBody, type TextLayout, type Transition, type TransitionType,
} from './model';
import { documentVide, dispositionDe, trouverDisposition } from './themes';

export const TTP_FORMAT_VERSION = 2;
const INVALIDE = "Ce fichier n'est pas une présentation Text to One valide.";
const TAILLE_MAX_FICHIER = 200 * 1024 * 1024;
const PROFONDEUR_MAX = 12;

type Brut = Record<string, unknown>;
const objetBrut = (v: unknown): Brut => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Brut) : {});
const liste = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const fini = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nombre = (v: unknown, défaut: number, min: number, max: number): number => (fini(v) ? Math.max(min, Math.min(max, v)) : défaut);
const nombreOuRien = (v: unknown, min: number, max: number): number | undefined => (fini(v) ? Math.max(min, Math.min(max, v)) : undefined);
const mot = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
const parmi = <T extends string>(v: unknown, choix: readonly T[]): T | undefined => (choix.includes(v as T) ? (v as T) : undefined);
const oui = (v: unknown): true | undefined => (v === true ? true : undefined);
const booléen = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const identifiant = (v: unknown): string => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : nouvelId());
const couleur = (v: unknown): Couleur | undefined => nettoyerCouleur(v) ?? undefined;

/** Un nom de police sans rien qui puisse sortir d'une déclaration CSS. */
export const nettoyerPolice = (v: unknown): string | undefined => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} +\-_.&()]/gu, '').trim().slice(0, 80) || undefined : undefined);
/** Un lien qu'on peut ouvrir sans risque : web, courriel, ou une diapositive du document. */
export const nettoyerLien = (v: unknown): string | undefined => (typeof v === 'string' && v.length < 2048 && /^(https?:\/\/|mailto:|#[A-Za-z0-9_-]{1,64}$)/i.test(v) ? v : undefined);
export const adresseImageValide = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(png|jpeg|gif|bmp|webp|svg\+xml)[;,]/.test(v.slice(0, 60));

// ---------- Texte ----------

const ALIGNEMENTS = ['left', 'center', 'right', 'justify'] as const;
const NUMÉROS: NumStyle[] = ['arabicPeriod', 'arabicParenR', 'alphaLcPeriod', 'alphaLcParenR', 'alphaUcPeriod', 'alphaUcParenR', 'romanLcPeriod', 'romanUcPeriod', 'arabicPlain'];

export function styleDeMorceau(o: Brut): RunStyle {
  return sansVide({
    font: nettoyerPolice(o.font), size: nombreOuRien(o.size, 1, 4000), bold: booléen(o.bold), italic: booléen(o.italic), underline: booléen(o.underline), strike: booléen(o.strike), color: couleur(o.color), highlight: couleur(o.highlight),
    script: parmi(o.script, ['super', 'sub'] as const), caps: parmi(o.caps, ['all', 'small'] as const), spacing: nombreOuRien(o.spacing, -50, 200), link: nettoyerLien(o.link),
  });
}
function puce(v: unknown): Bullet | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'object' || v === undefined) return undefined;
  const o = v as Brut;
  const b = sansVide<Bullet>({ char: mot(o.char, 4), num: parmi(o.num, NUMÉROS), start: nombreOuRien(o.start, 1, 32767), color: couleur(o.color), size: nombreOuRien(o.size, 10, 400), font: nettoyerPolice(o.font) });
  return b.char || b.num ? b : undefined;
}
export function styleDeParagraphe(o: Brut): ParaStyle {
  return sansVide({
    align: parmi(o.align, ALIGNEMENTS), bullet: puce(o.bullet), margin: nombreOuRien(o.margin, 0, 4000), indent: nombreOuRien(o.indent, -4000, 4000), line: nombreOuRien(o.line, 0.1, 10), lineExact: nombreOuRien(o.lineExact, 1, 2000),
    before: nombreOuRien(o.before, -1000, 2000), after: nombreOuRien(o.after, -1000, 2000), rtl: oui(o.rtl), tab: nombreOuRien(o.tab, 4, 2000),
  });
}
const niveau = (v: unknown): LevelStyle => ({ ...styleDeParagraphe(objetBrut(v)), ...styleDeMorceau(objetBrut(v)) });
const niveaux = (v: unknown): LevelStyle[] | undefined => (Array.isArray(v) && v.length ? v.slice(0, 9).map(niveau) : undefined);

function miseDuTexte(o: Brut): TextLayout {
  const m = Array.isArray(o.inset) && o.inset.length === 4 ? (o.inset.map((x) => nombre(x, 0, 0, 2000)) as [number, number, number, number]) : undefined;
  return sansVide({
    anchor: parmi(o.anchor, ['top', 'middle', 'bottom'] as const), inset: m, fit: parmi(o.fit, ['none', 'shrink', 'grow'] as const), wrap: booléen(o.wrap), vert: parmi(o.vert, ['vert', 'vert270'] as const), columns: nombreOuRien(o.columns, 1, 16), levels: niveaux(o.levels),
  });
}
function morceau(v: unknown): Run | null {
  const o = objetBrut(v);
  const field = parmi(o.field, ['slidenum', 'date'] as const);
  // eslint-disable-next-line no-control-regex
  const text = typeof o.text === 'string' ? o.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, 100_000) : '';
  return text || field ? sansVide<Run>({ text, field, ...styleDeMorceau(o) }) : null;
}
function paragraphe(v: unknown): Paragraph {
  const o = objetBrut(v);
  const fin = styleDeMorceau(objetBrut(o.end));
  return sansVide<Paragraph>({ ...styleDeParagraphe(o), level: fini(o.level) && o.level > 0 ? Math.min(8, Math.round(o.level)) : undefined, runs: liste(o.runs, 5000).map(morceau).filter((r): r is Run => r !== null), end: Object.keys(fin).length ? fin : undefined });
}
function corps(v: unknown): TextBody {
  const o = objetBrut(v);
  const p = liste(o.paragraphs, 5000).map(paragraphe);
  return sansVide<TextBody>({ ...miseDuTexte(o), paragraphs: p.length ? p : [{ runs: [] }], scale: nombreOuRien(o.scale, 0.1, 1) });
}

// ---------- Apparence ----------

function remplissage(v: unknown): Fill {
  if (typeof v === 'string') return nettoyerCouleur(v);
  const o = objetBrut(v);
  if (o.type === 'gradient') {
    const stops = liste(o.stops, 20).flatMap((s): GradientStop[] => {
      const c = couleur(objetBrut(s).color);
      return c ? [{ pos: nombre(objetBrut(s).pos, 0, 0, 100), color: c }] : [];
    });
    return stops.length > 1 ? sansVide({ type: 'gradient' as const, angle: nombre(o.angle, 0, -360, 360), radial: oui(o.radial), stops }) : (stops[0]?.color ?? null);
  }
  if (o.type === 'picture' && typeof o.src === 'string') return sansVide({ type: 'picture' as const, src: o.src, tile: oui(o.tile), opacity: nombreOuRien(o.opacity, 0, 1) });
  return null;
}
const TIRETS: Dash[] = ['solid', 'dot', 'dash', 'lgDash', 'dashDot', 'lgDashDot', 'lgDashDotDot', 'sysDot', 'sysDash'];
function bout(v: unknown): LineEnd | undefined {
  const o = objetBrut(v);
  const type = parmi(o.type, ['triangle', 'arrow', 'stealth', 'diamond', 'oval'] as const);
  return type && sansVide({ type, size: parmi(o.size, ['sm', 'med', 'lg'] as const) });
}
function contour(v: unknown): Stroke | null {
  const o = objetBrut(v);
  const c = couleur(o.color);
  return c ? sansVide({ color: c, width: nombre(o.width, 1, 0, 400), dash: parmi(o.dash, TIRETS), head: bout(o.head), tail: bout(o.tail), double: oui(o.double) }) : null;
}
const proportions = (v: unknown): number[] | undefined => (Array.isArray(v) && v.length ? v.slice(0, 10).map((x) => nombre(x, 0, -1e8, 1e8)) : undefined);
const nomDeForme = (v: unknown): string => (typeof v === 'string' && /^[A-Za-z][A-Za-z0-9]{1,40}$/.test(v) ? v : 'rect');

// ---------- Graphiques : clés sans accent dans le fichier ----------

const CLÉS_DE_GRAPHIQUE: [keyof Graphique, string][] = [['type', 'type'], ['titre', 'title'], ['catégories', 'categories'], ['légende', 'legend'], ['étiquettes', 'labels'], ['titreX', 'titleX'], ['titreY', 'titleY'], ['grille', 'grid'], ['min', 'min'], ['max', 'max'], ['format', 'format']];
const graphiqueEnFichier = (g: Graphique): Brut => sansVide({ ...Object.fromEntries(CLÉS_DE_GRAPHIQUE.map(([fr, en]) => [en, g[fr]])), series: g.séries.map((s) => sansVide({ name: s.nom, values: s.valeurs, x: s.x, color: s.couleur })) });
function graphique(v: unknown): Graphique | null {
  const o = objetBrut(v);
  if (!Array.isArray(o.series)) return nettoyerGraphique(v);
  return nettoyerGraphique({ ...Object.fromEntries(CLÉS_DE_GRAPHIQUE.map(([fr, en]) => [fr, o[en]])), séries: o.series.map((s: unknown) => { const x = objetBrut(s); return { nom: x.name, valeurs: x.values, x: x.x, couleur: x.color }; }) });
}

// ---------- Objets ----------

const accroche = (v: unknown): Accroche | undefined => {
  const o = objetBrut(v);
  return typeof o.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(o.id) ? { id: o.id, site: nombre(o.site, 0, 0, 64) } : undefined;
};
function cellule(v: unknown): Cell {
  const o = objetBrut(v);
  const b = objetBrut(o.borders);
  const bords: Borders = {};
  for (const c of ['l', 't', 'r', 'b'] as const) if (c in b) bords[c] = contour(b[c]);
  return sansVide<Cell>({ text: corps(o.text), fill: 'fill' in o ? remplissage(o.fill) : undefined, borders: Object.keys(bords).length ? bords : undefined, colspan: fini(o.colspan) && o.colspan > 1 ? Math.min(100, Math.round(o.colspan)) : undefined, rowspan: fini(o.rowspan) && o.rowspan > 1 ? Math.min(500, Math.round(o.rowspan)) : undefined, merged: oui(o.merged) });
}

export function nettoyerObjet(brut: unknown, profondeur = 0): SlideObject | null {
  if (typeof brut !== 'object' || brut === null || profondeur > PROFONDEUR_MAX) return null;
  const o = brut as Brut;
  const ph = objetBrut(o.ph);
  const ombre = objetBrut(o.shadow);
  const halo = objetBrut(o.glow);
  const base = sansVide({
    id: identifiant(o.id), x: nombre(o.x, 0, -50000, 50000), y: nombre(o.y, 0, -50000, 50000), w: nombre(o.w, 100, 0, 50000), h: nombre(o.h, 50, 0, 50000),
    rot: fini(o.rot) && o.rot % 360 ? ((o.rot % 360) + 360) % 360 : undefined, flipH: oui(o.flipH), flipV: oui(o.flipV), name: mot(o.name, 200), alt: mot(o.alt, 2000), opacity: nombreOuRien(o.opacity, 0, 1), hidden: oui(o.hidden), locked: oui(o.locked), link: nettoyerLien(o.link),
    ph: typeof ph.type === 'string' && /^[A-Za-z]{1,20}$/.test(ph.type) ? sansVide({ type: ph.type, idx: nombreOuRien(ph.idx, 0, 1e9) }) : undefined,
    shadow: couleur(ombre.color) ? { color: couleur(ombre.color)!, blur: nombre(ombre.blur, 4, 0, 400), distance: nombre(ombre.distance, 3, 0, 1000), angle: nombre(ombre.angle, 45, -360, 360) } : undefined,
    glow: couleur(halo.color) ? { color: couleur(halo.color)!, size: nombre(halo.size, 5, 0, 400) } : undefined, reflection: oui(o.reflection),
  });
  switch (o.type) {
    case 'shape': {
      const t = objetBrut(o.path);
      const parts = liste(t.parts, 200).flatMap((p) => { const x = objetBrut(p); const d = nettoyerTracé(x.d); return d ? [sansVide({ d, fond: x.fond === false ? false : undefined, trait: x.trait === false ? false : undefined, ton: nombreOuRien(x.ton, -1, 1) })] : []; });
      return sansVide({ ...base, type: 'shape' as const, shape: nomDeForme(o.shape), adj: proportions(o.adj), path: parts.length ? { w: nombre(t.w, base.w, 0.001, 1e6), h: nombre(t.h, base.h, 0.001, 1e6), parts } : undefined, fill: remplissage(o.fill), stroke: contour(o.stroke), text: o.text ? corps(o.text) : undefined, textBox: oui(o.textBox), from: accroche(o.from), to: accroche(o.to) });
    }
    case 'image':
      if (typeof o.src !== 'string') return null;
      return sansVide({
        ...base, type: 'image' as const, src: o.src, crop: Array.isArray(o.crop) && o.crop.length === 4 ? (o.crop.map((x) => nombre(x, 0, -5, 0.99)) as [number, number, number, number]) : undefined, shape: o.shape ? nomDeForme(o.shape) : undefined, adj: proportions(o.adj), stroke: contour(o.stroke) ?? undefined,
        brightness: nombreOuRien(o.brightness, -100, 100), contrast: nombreOuRien(o.contrast, -100, 100), gray: oui(o.gray),
      });
    case 'media': {
      if (typeof o.src !== 'string') return null;
      const genre = parmi(o.kind, ['audio', 'video'] as const) ?? genreDeAdresse(o.src);
      return sansVide({ ...base, type: 'media' as const, kind: genre, src: o.src, title: (mot(o.title, 200) ?? ''), poster: mot(o.poster, Infinity), autoplay: oui(o.autoplay), loop: oui(o.loop) });
    }
    case 'table': {
      const cols = liste(o.cols, 200).map((c) => nombre(c, 80, 1, 50000));
      const rows = liste(o.rows, 1000).map((r) => { const x = objetBrut(r); const cells = liste(x.cells, cols.length).map(cellule); while (cells.length < cols.length) cells.push(cellule({})); return { h: nombre(x.h, 30, 1, 50000), cells }; });
      if (!cols.length || !rows.length) return null;
      const l = objetBrut(o.look);
      const style = parmi(l.style, ['aucun', 'grille', 'clair', 'moyen', 'fonce'] as const);
      return sansVide({ ...base, type: 'table' as const, cols, rows, look: style && sansVide({ style, color: couleur(l.color) ?? 'accent1', header: oui(l.header), banded: oui(l.banded), firstCol: oui(l.firstCol), lastRow: oui(l.lastRow), lastCol: oui(l.lastCol) }) });
    }
    case 'chart': {
      const chart = graphique(o.chart);
      return chart && { ...base, type: 'chart', chart };
    }
    case 'group': {
      const children = liste(o.children, MAX_OBJECTS).map((x) => nettoyerObjet(x, profondeur + 1)).filter((x): x is SlideObject => x !== null);
      return children.length ? { ...base, type: 'group', children } : null;
    }
    default:
      return null;
  }
}
const nettoyerObjets = (v: unknown): SlideObject[] => liste(v, MAX_OBJECTS).map((x) => nettoyerObjet(x)).filter((x): x is SlideObject => x !== null);

// ---------- Diapositives ----------

const DIRECTIONS: Direction[] = ['l', 'r', 'u', 'd'];
export const TRANSITIONS: TransitionType[] = ['fade', 'push', 'wipe', 'split', 'cover', 'uncover', 'cut', 'zoom', 'dissolve', 'circle', 'blinds', 'flip', 'random'];
export const EFFETS: AnimEffect[] = ['appear', 'fade', 'fly', 'float', 'wipe', 'zoom', 'split', 'bounce', 'spin', 'pulse', 'grow', 'teeter', 'color', 'blink'];
function transition(v: unknown): Transition | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Brut;
  const t = sansVide<Transition>({ type: parmi(o.type, TRANSITIONS) ?? null, dir: parmi(o.dir, DIRECTIONS), duration: nombre(o.duration, 600, 0, 60_000), after: nombreOuRien(o.after, 0, 86_400_000), noClick: oui(o.noClick) });
  return t.type || t.after !== undefined || t.noClick ? t : undefined;
}
function animation(v: unknown): Anim[] {
  const o = objetBrut(v);
  const [kind, effect] = [parmi(o.kind, ['entr', 'emph', 'exit'] as const), parmi(o.effect, EFFETS)];
  if (!kind || !effect || typeof o.target !== 'string') return [];
  return [sansVide<Anim>({ id: identifiant(o.id), target: o.target.slice(0, 64), kind, effect, dir: parmi(o.dir, DIRECTIONS), trigger: parmi(o.trigger, ['click', 'with', 'after'] as const) ?? 'click', duration: nombre(o.duration, 500, 0, 60_000), delay: nombreOuRien(o.delay, 0, 600_000) || undefined, byParagraph: oui(o.byParagraph) })];
}

/** Deux objets ne peuvent pas porter le même identifiant : la sélection et les animations s'y perdraient. */
function dédoublonner(objets: SlideObject[], vus = new Set<string>()): SlideObject[] {
  for (const o of objets) {
    if (vus.has(o.id)) o.id = nouvelId();
    vus.add(o.id);
    if (o.type === 'group') dédoublonner(o.children, vus);
  }
  return objets;
}

export function diapositive(v: unknown, dispositions: Set<string>): Slide {
  const s = objetBrut(v);
  const objects = dédoublonner(nettoyerObjets(s.objects));
  const anims = liste(s.anims, 1000).flatMap(animation);
  const fond = 'background' in s && s.background !== undefined ? remplissage(s.background) : undefined;
  return sansVide<Slide>({
    id: identifiant(s.id), layout: typeof s.layout === 'string' && dispositions.has(s.layout) ? s.layout : undefined, background: fond ?? undefined, objects, notes: mot(s.notes, 200_000), hidden: oui(s.hidden), transition: transition(s.transition), anims: anims.length ? anims : undefined, section: mot(s.section, 200), noDecor: oui(s.noDecor),
  });
}

function place(v: unknown): Place[] {
  const o = nettoyerObjet({ ...objetBrut(v), type: 'shape' });
  if (!o?.ph) return [];
  const p = objetBrut(v);
  return [sansVide<Place>({ ph: o.ph, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, prompt: mot(p.prompt, 300), text: miseDuTexte(objetBrut(p.text)), fill: remplissage(p.fill) ?? undefined, stroke: contour(p.stroke) ?? undefined })];
}
function disposition(v: unknown): SlideLayout[] {
  const o = objetBrut(v);
  if (typeof o.id !== 'string') return [];
  return [sansVide<SlideLayout>({ id: identifiant(o.id), name: mot(o.name, 200) ?? 'Disposition', kind: mot(o.kind, 40) ?? 'obj', background: remplissage(o.background) ?? undefined, objects: nettoyerObjets(o.objects), places: liste(o.places, 200).flatMap(place) })];
}
function thème(v: unknown, défaut: Thème): Thème {
  const o = objetBrut(v);
  const c = objetBrut(o.colors);
  const colors = { ...défaut.colors };
  for (const clé of CLÉS_DE_COULEUR) if (typeof c[clé] === 'string' && /^#[0-9a-f]{6}$/i.test(c[clé] as string)) colors[clé] = (c[clé] as string).toLowerCase();
  return { id: mot(o.id, 40) ?? 'perso', name: mot(o.name, 100) ?? 'Thème', colors, titleFont: nettoyerPolice(o.titleFont) ?? défaut.titleFont, bodyFont: nettoyerPolice(o.bodyFont) ?? défaut.bodyFont };
}

/** Ne garde d'une présentation que ce qui est valide : un fichier abîmé ou hostile ne doit rien casser. */
export function nettoyerPrésentation(brut: unknown): SlidesDoc {
  const o = objetBrut(brut);
  const défaut = documentVide('simple');
  const layouts = liste(o.layouts, 500).flatMap(disposition);
  const doc: SlidesDoc = sansVide({
    width: nombre(o.width, SLIDE_W, 96, 10000), height: nombre(o.height, SLIDE_H, 96, 10000), theme: thème(o.theme, défaut.theme), background: remplissage(o.background) ?? 'bg1', layouts: layouts.length ? layouts : défaut.layouts, slides: [], loop: oui(o.loop),
    guides: o.guides ? { v: liste(objetBrut(o.guides).v, 50).filter(fini), h: liste(objetBrut(o.guides).h, 50).filter(fini) } : undefined,
  });
  const connues = new Set(doc.layouts.map((l) => l.id));
  doc.slides = liste(o.slides, MAX_SLIDES).map((d) => diapositive(d, connues));
  const vus = new Set<string>();
  for (const d of doc.slides) {
    if (vus.has(d.id)) d.id = nouvelId();
    vus.add(d.id);
  }
  if (!doc.slides.length) doc.slides = [{ id: nouvelId(), objects: [] }];
  return doc;
}

// ---------- Fichiers de la version 1 ----------

/**
 * La version 1 ne connaissait que du texte uni, des rectangles et des ellipses sur 960 × 540, sans thème. Ses objets
 * gardent leur place, leur taille et leurs couleurs exactes.
 */
export function depuisV1(brut: unknown): SlidesDoc {
  const o = objetBrut(brut);
  const doc = documentVide('simple');
  const vide = trouverDisposition(doc, 'blank')?.id;
  const hexa = (v: unknown): string | null => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  const convertir = (v: unknown): SlideObject | null => {
    const x = objetBrut(v);
    const [px, py, pw, ph] = [nombre(x.x, 0, -5000, 5000), nombre(x.y, 0, -5000, 5000), nombre(x.w, 100, 4, 5000), nombre(x.h, 50, 4, 5000)];
    const base = { id: identifiant(x.id), x: px, y: py, w: pw, h: ph };
    if (x.type === 'text' || x.type === 'shape') {
      const s = objetBrut(x.style);
      const style: LevelStyle = sansVide({ size: Math.round(nombre(s.size, 28, 6, 400) * 0.75 * 10) / 10, bold: oui(s.bold), italic: oui(s.italic), underline: oui(s.underline), color: hexa(s.color) ?? '#1d2330', align: parmi(s.align, ['left', 'center', 'right'] as const) ?? 'left' });
      const texte = typeof x.text === 'string' ? x.text.slice(0, 20000) : '';
      const zone = x.type === 'text' ? zoneDeTexte(px, py, pw, ph, '', {}, { fit: 'none', inset: [0, 0, 0, 0] }) : forme(x.shape === 'ellipse' ? 'ellipse' : 'rect', px, py, pw, ph);
      if (x.type === 'shape') {
        zone.fill = hexa(x.fill);
        const trait = hexa(x.stroke);
        zone.stroke = trait ? { color: trait, width: nombre(x.strokeWidth, 2, 0, 40) } : null;
      }
      // La mise en forme va au niveau : elle vaut aussi pour ce qu'on écrira ensuite.
      zone.text = { ...corpsDeTexte(texte), ...(x.type === 'text' ? { fit: 'none', inset: [0, 0, 0, 0] } : { anchor: 'middle', inset: [8, 8, 8, 8] }), levels: [style] };
      const lignes = zone.text.paragraphs;
      if (lignes.some((p) => p.runs.length) && lignes.every((p) => !p.runs.length || /^•\s/.test(p.runs[0].text))) {
        for (const p of lignes) if (p.runs.length) { p.runs[0].text = p.runs[0].text.replace(/^•\s+/, ''); Object.assign(p, { bullet: { char: '•' }, margin: Math.round(style.size! * 0.9), indent: -Math.round(style.size! * 0.9) }); }
      }
      return { ...zone, id: base.id };
    }
    return x.type === 'image' || x.type === 'media' ? nettoyerObjet({ ...x, ...base }) : null;
  };
  doc.slides = liste(o.slides, MAX_SLIDES).map((d): Slide => {
    const s = objetBrut(d);
    const fond = hexa(s.background);
    return sansVide<Slide>({ id: identifiant(s.id), layout: vide, background: fond && fond.toLowerCase() !== '#ffffff' ? fond : undefined, objects: dédoublonner(liste(s.objects, MAX_OBJECTS).map(convertir).filter((x): x is SlideObject => x !== null)) });
  });
  if (!doc.slides.length) doc.slides = [{ id: nouvelId(), layout: vide, objects: [] }];
  return doc;
}

// ---------- Archive ----------

/** Applique `f` à chaque image, son ou vidéo d'une valeur ; `null` retire l'objet qui le porte. */
function changerSources(v: unknown, f: (src: string, clé: 'src' | 'poster', objet: Brut) => string | null): unknown {
  if (Array.isArray(v)) return v.map((x) => changerSources(x, f)).filter((x) => x !== undefined);
  if (typeof v !== 'object' || v === null) return v;
  const o = v as Brut;
  const copie: Brut = {};
  for (const [clé, valeur] of Object.entries(o)) {
    if ((clé === 'src' || clé === 'poster') && typeof valeur === 'string') {
      const s = f(valeur, clé, o);
      if (s !== null) copie[clé] = s;
      else if (clé === 'src') return undefined;
    } else {
      const neuf = changerSources(valeur, f);
      if (neuf !== undefined) copie[clé] = neuf;
    }
  }
  return copie;
}

/** Écrit une présentation : archive zip avec manifest.json, slides.json et les images dans media/. */
export function packSlides(doc: SlidesDoc): Uint8Array {
  const médias: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  const nomParAdresse = new Map<string, string>();
  const rangé = changerSources(doc, (src, clé, objet) => {
    if (!src.startsWith('data:')) return src;
    const connu = nomParAdresse.get(src);
    if (connu) return connu;
    const décodé = dataUrlToBytes(src);
    if (!décodé) return src;
    const son = objet.type === 'media' && clé === 'src';
    if (son ? !adresseMédiaValide(src) : !décodé.mime.startsWith('image/')) return src;
    const nom = `media/${son ? (objet.kind === 'video' ? 'video' : 'audio') : 'image'}-${nomParAdresse.size + 1}.${son ? extDeMédia(décodé.mime) : extForMime(décodé.mime)}`;
    nomParAdresse.set(src, nom);
    médias[nom] = son || /png|jpeg|webp|gif/.test(décodé.mime) ? [décodé.bytes, { level: 0 }] : décodé.bytes; // déjà compressé
    return nom;
  }) as SlidesDoc;
  const enFichier = JSON.stringify(rangé, (clé, v) => (clé === 'chart' && v && Array.isArray(v.séries) ? graphiqueEnFichier(v as Graphique) : v));
  return zipSync(
    { 'manifest.json': strToU8(JSON.stringify({ format: 'text-to-one-slides', version: TTP_FORMAT_VERSION, width: doc.width, height: doc.height })), 'slides.json': strToU8(enFichier), ...médias },
    { level: 6 },
  );
}

/** Relit une présentation ; lève une FormatError au message clair si le fichier est invalide. */
export function unpackSlides(octets: Uint8Array): SlidesDoc {
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(octets, { filter: (f) => f.originalSize <= TAILLE_MAX_FICHIER });
  } catch {
    throw new FormatError(INVALIDE);
  }
  const manifesteBrut = fichiers['manifest.json'];
  const diapositivesBrutes = fichiers['slides.json'];
  if (!manifesteBrut || !diapositivesBrutes) throw new FormatError(INVALIDE);
  let manifeste: { format?: unknown; version?: unknown } | null;
  let brut: unknown;
  try {
    manifeste = JSON.parse(strFromU8(manifesteBrut));
    brut = JSON.parse(strFromU8(diapositivesBrutes));
  } catch {
    throw new FormatError(INVALIDE);
  }
  if (manifeste?.format !== 'text-to-one-slides' || typeof manifeste.version !== 'number') throw new FormatError(INVALIDE);
  if (manifeste.version > TTP_FORMAT_VERSION) {
    throw new FormatError("Cette présentation a été créée avec une version plus récente de Text to One. Mets le logiciel à jour pour l'ouvrir.");
  }
  if (typeof brut !== 'object' || brut === null) throw new FormatError(INVALIDE);
  const doc = manifeste.version < 2 ? depuisV1(brut) : nettoyerPrésentation(brut);
  // Les images : on ne lit que dans l'archive ; une image dont le fichier manque est retirée.
  const lues = new Map<string, string | null>();
  const complet = changerSources(doc, (src, clé, objet) => {
    const son = objet.type === 'media' && clé === 'src';
    if (son ? adresseMédiaValide(src) : adresseImageValide(src)) return src;
    if (!src.startsWith('media/')) return null;
    if (!lues.has(src)) {
      const données = Object.hasOwn(fichiers, src) ? fichiers[src] : undefined;
      const ext = src.split('.').pop() ?? '';
      const mime = son ? mimeDeMédiaParExt(ext) : mimeForExt(ext);
      lues.set(src, données && mime ? bytesToDataUrl(données, mime) : null);
    }
    return lues.get(src) ?? null;
  }) as SlidesDoc;
  complet.background ??= 'bg1';
  for (const d of complet.slides) if (d.layout && !dispositionDe(complet, d.layout)) delete d.layout;
  return complet;
}
