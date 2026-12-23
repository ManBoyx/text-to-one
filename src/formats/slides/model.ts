import type { Trait } from '../../shared/formes';
import type { Graphique } from '../../shared/graphiques';
import type { GenreMédia } from '../../shared/media';
import type { Couleur, Thème } from './couleurs';

export type { Couleur, Thème } from './couleurs';

/** Taille d'une diapositive neuve, en pixels (96 par pouce) : 25,4 × 14,29 cm, comme dans Google Slides. */
export const SLIDE_W = 960;
export const SLIDE_H = 540;
export const MAX_SLIDES = 2000;
export const MAX_OBJECTS = 3000;
/** Un point typographique en pixels. */
export const PX_PAR_POINT = 96 / 72;

// ---------- Texte ----------

export type Align = 'left' | 'center' | 'right' | 'justify';

/** La mise en forme d'un morceau de texte. Ce qui manque vient du niveau, de la disposition, puis du thème. */
export interface RunStyle {
  /** Nom de la police ; « +titre » et « +texte » désignent celles du thème. */
  font?: string;
  /** En points. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: Couleur;
  highlight?: Couleur;
  script?: 'super' | 'sub';
  caps?: 'all' | 'small';
  /** Espace ajouté entre les lettres, en points. */
  spacing?: number;
  /** Adresse web, ou « #suivante », « #precedente », « #premiere », « #derniere », « #fin », « #<identifiant de diapositive> ». */
  link?: string;
}

/** Un texte calculé : numéro de la diapositive ou date du jour. */
export type ChampCalculé = 'slidenum' | 'date';

export interface Run extends RunStyle {
  /** « \n » est un retour à la ligne dans le même paragraphe. */
  text: string;
  field?: ChampCalculé;
}

export type NumStyle = 'arabicPeriod' | 'arabicParenR' | 'alphaLcPeriod' | 'alphaLcParenR' | 'alphaUcPeriod' | 'alphaUcParenR' | 'romanLcPeriod' | 'romanUcPeriod' | 'arabicPlain';

export interface Bullet {
  char?: string;
  num?: NumStyle;
  start?: number;
  color?: Couleur;
  /** En pourcentage de la taille du texte. */
  size?: number;
  font?: string;
}

export interface ParaStyle {
  align?: Align;
  /** null : pas de puce, même si le niveau en donne une. */
  bullet?: Bullet | null;
  /** Retrait du texte à gauche, et décalage de la première ligne, en pixels. */
  margin?: number;
  indent?: number;
  /** Interligne : 1 = simple. */
  line?: number;
  /** Interligne exact, en points ; l'emporte sur `line`. */
  lineExact?: number;
  /** Espaces avant et après, en points ; négatifs, ce sont des pourcentages de la hauteur de ligne. */
  before?: number;
  after?: number;
  rtl?: boolean;
  /** Écart entre les taquets de tabulation, en pixels (96 si rien n'est dit). */
  tab?: number;
}

export type LevelStyle = ParaStyle & RunStyle;

export interface Paragraph extends ParaStyle {
  level?: number;
  runs: Run[];
  /** Mise en forme d'un paragraphe vide (celle qu'aura le texte qu'on y tapera). */
  end?: RunStyle;
}

export type Ancrage = 'top' | 'middle' | 'bottom';
export type Ajustement = 'none' | 'shrink' | 'grow';

export interface TextLayout {
  anchor?: Ancrage;
  /** Marges intérieures : gauche, haut, droite, bas, en pixels. */
  inset?: [number, number, number, number];
  /** « shrink » réduit le texte qui déborde, « grow » agrandit la forme. */
  fit?: Ajustement;
  /** Le texte passe à la ligne au bord de la forme (oui par défaut). */
  wrap?: boolean;
  vert?: 'vert' | 'vert270';
  columns?: number;
  /** Mise en forme par défaut de chaque niveau, propre à cet objet. */
  levels?: LevelStyle[];
}

export interface TextBody extends TextLayout {
  paragraphs: Paragraph[];
  /** Réduction du texte calculée par l'ajustement automatique ; 1 : à mesurer à l'ouverture. */
  scale?: number;
}

// ---------- Apparence ----------

export interface GradientStop {
  /** De 0 à 100. */
  pos: number;
  color: Couleur;
}
export interface Gradient {
  type: 'gradient';
  /** En degrés : 0 va de gauche à droite, 90 de haut en bas. */
  angle: number;
  radial?: boolean;
  stops: GradientStop[];
}
export interface PictureFill {
  type: 'picture';
  src: string;
  /** Répète l'image au lieu de l'étirer. */
  tile?: boolean;
  /** De 0 à 1. */
  opacity?: number;
}
export type Fill = Couleur | Gradient | PictureFill | null;

export type Dash = 'solid' | 'dot' | 'dash' | 'lgDash' | 'dashDot' | 'lgDashDot' | 'lgDashDotDot' | 'sysDot' | 'sysDash';
export interface LineEnd {
  type: 'triangle' | 'arrow' | 'stealth' | 'diamond' | 'oval';
  size?: 'sm' | 'med' | 'lg';
}
export interface Stroke {
  color: Couleur;
  /** En pixels. */
  width: number;
  dash?: Dash;
  head?: LineEnd;
  tail?: LineEnd;
  /** Deux traits parallèles. */
  double?: boolean;
}
export interface Shadow {
  color: Couleur;
  blur: number;
  distance: number;
  /** En degrés : 45 tombe en bas à droite. */
  angle: number;
}

// ---------- Objets ----------

export interface Placeholder {
  /** title, ctrTitle, subTitle, body, obj, pic, chart, tbl, media, dt, ftr, sldNum… */
  type: string;
  idx?: number;
}

interface ObjetDeBase {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** En degrés, dans le sens des aiguilles d'une montre. */
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
  name?: string;
  alt?: string;
  /** De 0 à 1. */
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
  /** Ce qui s'ouvre quand on clique l'objet pendant le diaporama (mêmes adresses que `RunStyle.link`). */
  link?: string;
  ph?: Placeholder;
  shadow?: Shadow;
  glow?: { color: Couleur; size: number };
  reflection?: boolean;
}

/** Une forme, avec ou sans texte. Une zone de texte est un rectangle sans fond (`textBox`). */
export interface ShapeObject extends ObjetDeBase {
  type: 'shape';
  /** Nom DrawingML (voir shared/formes.ts). */
  shape: string;
  adj?: number[];
  /** Un tracé libre, dans sa propre boîte w × h ; l'emporte sur `shape`. */
  path?: { w: number; h: number; parts: Trait[] };
  fill: Fill;
  stroke: Stroke | null;
  text?: TextBody;
  textBox?: boolean;
  /** Les bouts d'un connecteur collés à d'autres objets. */
  from?: Accroche;
  to?: Accroche;
}
export interface Accroche {
  id: string;
  /** Côté : 0 haut, 1 gauche, 2 bas, 3 droite (l'ordre de PowerPoint pour un rectangle). */
  site: number;
}

export interface ImageObject extends ObjetDeBase {
  type: 'image';
  /** Adresse « data: » de l'image pendant l'édition ; « media/… » dans le fichier. */
  src: string;
  /** Parties rognées à gauche, en haut, à droite, en bas (de 0 à 1 ; négatif : marge ajoutée). */
  crop?: [number, number, number, number];
  /** La forme qui découpe l'image. */
  shape?: string;
  adj?: number[];
  stroke?: Stroke | null;
  /** De -100 à 100. */
  brightness?: number;
  contrast?: number;
  gray?: boolean;
}

/** Un son ou une vidéo : lu par un lecteur pendant la présentation. */
export interface MediaObject extends ObjetDeBase {
  type: 'media';
  kind: GenreMédia;
  /** Adresse « data: » du fichier pendant l'édition ; « media/… » dans le fichier. */
  src: string;
  title: string;
  /** L'image montrée avant la lecture. */
  poster?: string;
  autoplay?: boolean;
  loop?: boolean;
}

export interface Borders {
  l?: Stroke | null;
  t?: Stroke | null;
  r?: Stroke | null;
  b?: Stroke | null;
}
export interface Cell {
  text: TextBody;
  /** Absent : celui du style du tableau ; null : aucun. */
  fill?: Fill;
  borders?: Borders;
  colspan?: number;
  rowspan?: number;
  /** Recouverte par une cellule fusionnée. */
  merged?: boolean;
}
export interface TableLook {
  style: 'aucun' | 'grille' | 'clair' | 'moyen' | 'fonce';
  color: Couleur;
  header?: boolean;
  banded?: boolean;
  firstCol?: boolean;
  lastRow?: boolean;
  lastCol?: boolean;
}
export interface TableObject extends ObjetDeBase {
  type: 'table';
  cols: number[];
  rows: { h: number; cells: Cell[] }[];
  look?: TableLook;
}

export interface ChartObject extends ObjetDeBase {
  type: 'chart';
  chart: Graphique;
}

/** Les enfants sont placés par rapport au coin du groupe, avant sa rotation. */
export interface GroupObject extends ObjetDeBase {
  type: 'group';
  children: SlideObject[];
}

export type SlideObject = ShapeObject | ImageObject | MediaObject | TableObject | ChartObject | GroupObject;

// ---------- Diapositives ----------

export type TransitionType = 'fade' | 'push' | 'wipe' | 'split' | 'cover' | 'uncover' | 'cut' | 'zoom' | 'dissolve' | 'circle' | 'blinds' | 'flip' | 'random';
export type Direction = 'l' | 'r' | 'u' | 'd';
export interface Transition {
  type: TransitionType | null;
  dir?: Direction;
  /** En millisecondes. */
  duration: number;
  /** Passe seule à la suivante après ce temps (ms). */
  after?: number;
  /** Un clic n'avance pas. */
  noClick?: boolean;
}

export type AnimEffect = 'appear' | 'fade' | 'fly' | 'float' | 'wipe' | 'zoom' | 'split' | 'bounce' | 'spin' | 'pulse' | 'grow' | 'teeter' | 'color' | 'blink';
export interface Anim {
  id: string;
  /** L'objet animé. */
  target: string;
  kind: 'entr' | 'emph' | 'exit';
  effect: AnimEffect;
  dir?: Direction;
  trigger: 'click' | 'with' | 'after';
  duration: number;
  delay?: number;
  /** Un paragraphe à la fois. */
  byParagraph?: boolean;
}

export interface Slide {
  id: string;
  /** La disposition suivie. */
  layout?: string;
  /** Absent : le fond de la disposition. */
  background?: Fill;
  objects: SlideObject[];
  notes?: string;
  hidden?: boolean;
  transition?: Transition;
  anims?: Anim[];
  /** Nom de la section qui commence à cette diapositive. */
  section?: string;
  /** Ne montre pas le décor de la disposition. */
  noDecor?: boolean;
}

/** L'emplacement d'un contenu dans une disposition (titre, texte, image…). */
export interface Place {
  ph: Placeholder;
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  /** Le texte pâle montré tant que rien n'est écrit. */
  prompt?: string;
  /** Mise en page et niveaux complets, héritages compris. */
  text: TextLayout;
  fill?: Fill;
  stroke?: Stroke | null;
}

export interface SlideLayout {
  id: string;
  name: string;
  /** Type DrawingML : title, obj, twoObj, secHead, titleOnly, blank, picTx, objTx… */
  kind: string;
  background?: Fill;
  /** Le décor, commun aux diapositives qui suivent cette disposition. */
  objects: SlideObject[];
  places: Place[];
}

export interface SlidesDoc {
  width: number;
  height: number;
  theme: Thème;
  /** Fond des diapositives sans fond propre. */
  background: Fill;
  layouts: SlideLayout[];
  slides: Slide[];
  /** Le diaporama recommence à la fin. */
  loop?: boolean;
  /** Repères de l'utilisateur, en pixels. */
  guides?: { v: number[]; h: number[] };
}

// ---------- Fabriques ----------

export function nouvelId(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

/** Un texte brut : une ligne par paragraphe. */
export function corpsDeTexte(texte = '', style: LevelStyle = {}, mise: TextLayout = {}): TextBody {
  const { align, bullet, margin, indent, line, lineExact, before, after, rtl, tab, ...run } = style;
  const para = sansVide({ align, bullet, margin, indent, line, lineExact, before, after, rtl, tab });
  const paragraphs = texte.split('\n').map((l): Paragraph => ({ ...para, runs: l ? [{ text: l, ...run }] : [], ...(l || !Object.keys(run).length ? {} : { end: { ...run } }) }));
  return { ...mise, paragraphs };
}

/** Retire les clés sans valeur, pour des documents compacts et comparables. */
export function sansVide<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Les marges intérieures que donne PowerPoint à un texte : 0,1 pouce sur les côtés, 0,05 en haut et en bas. */
export const MARGES_DE_TEXTE: [number, number, number, number] = [9.6, 4.8, 9.6, 4.8];

export function zoneDeTexte(x: number, y: number, w: number, h: number, texte = '', style: LevelStyle = {}, mise: TextLayout = {}): ShapeObject {
  return { id: nouvelId(), type: 'shape', shape: 'rect', textBox: true, x, y, w, h, fill: null, stroke: null, text: corpsDeTexte(texte, style, { fit: 'grow', ...mise }) };
}

export const TEXTE_DE_FORME: TextLayout = { anchor: 'middle', levels: [{ align: 'center', color: 'bg1' }] };

export function forme(shape: string, x: number, y: number, w: number, h: number, texte = ''): ShapeObject {
  return { id: nouvelId(), type: 'shape', shape, x, y, w, h, fill: 'accent1', stroke: null, text: corpsDeTexte(texte, {}, structuredClone(TEXTE_DE_FORME)) };
}

export function ligne(shape: string, x: number, y: number, w: number, h: number, bouts: Pick<Stroke, 'head' | 'tail'> = {}): ShapeObject {
  return { id: nouvelId(), type: 'shape', shape, x, y, w, h, fill: null, stroke: { color: 'tx1', width: 2, ...bouts } };
}

export const celluleVide = (texte = ''): Cell => ({ text: corpsDeTexte(texte) });

export function tableau(rangées: number, colonnes: number, x: number, y: number, w: number, h: number): TableObject {
  return {
    id: nouvelId(), type: 'table', x, y, w, h,
    cols: Array.from({ length: colonnes }, () => w / colonnes),
    rows: Array.from({ length: rangées }, () => ({ h: h / rangées, cells: Array.from({ length: colonnes }, () => celluleVide()) })),
    look: { style: 'moyen', color: 'accent1', header: true, banded: true },
  };
}

// ---------- Parcours ----------

/** Vrai pour les objets qui portent du texte. */
export const aDuTexte = (o: SlideObject): o is ShapeObject => o.type === 'shape';

export const texteDe = (corps: TextBody | undefined): string => (corps?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
export const estVideTexte = (corps: TextBody | undefined): boolean => !corps || corps.paragraphs.every((p) => p.runs.every((r) => !r.text));

/** Tous les objets, y compris ceux des groupes. */
export function* tousLesObjets(objets: SlideObject[]): Generator<SlideObject> {
  for (const o of objets) {
    yield o;
    if (o.type === 'group') yield* tousLesObjets(o.children);
  }
}
/** Tous les textes d'une liste d'objets (formes et cellules). */
export function* tousLesTextes(objets: SlideObject[]): Generator<{ corps: TextBody; objet: SlideObject; cellule?: Cell }> {
  for (const o of tousLesObjets(objets)) {
    if (o.type === 'shape' && o.text) yield { corps: o.text, objet: o };
    else if (o.type === 'table') for (const r of o.rows) for (const c of r.cells) if (!c.merged) yield { corps: c.text, objet: o, cellule: c };
  }
}

export const titreDe = (d: Slide): string => {
  const o = d.objects.find((x): x is ShapeObject => x.type === 'shape' && !!x.ph && /title$/i.test(x.ph.type) && !estVideTexte(x.text)) ?? d.objects.find((x): x is ShapeObject => x.type === 'shape' && !estVideTexte(x.text));
  return texteDe(o?.text).replace(/\s+/g, ' ').trim().slice(0, 120);
};

/** Donne de nouveaux identifiants à des objets copiés, en gardant les liens entre eux ; renvoie la correspondance. */
export function renommer(objets: SlideObject[], noms = new Map<string, string>()): Map<string, string> {
  for (const o of tousLesObjets(objets)) {
    const neuf = nouvelId();
    noms.set(o.id, neuf);
    o.id = neuf;
  }
  for (const o of tousLesObjets(objets)) {
    if (o.type !== 'shape') continue;
    for (const bout of ['from', 'to'] as const) {
      const a = o[bout];
      if (a) noms.has(a.id) ? (a.id = noms.get(a.id)!) : delete o[bout];
    }
  }
  return noms;
}

/** Copie profonde avec de nouveaux identifiants (dupliquer une diapositive ou un objet). */
export function cloner<T extends Slide | SlideObject>(élément: T): T {
  const copie = depuisInstantané<T>(enInstantané(élément));
  if ('objects' in copie) {
    copie.id = nouvelId();
    const noms = renommer(copie.objects);
    copie.anims = copie.anims?.map((a) => ({ ...a, id: nouvelId(), target: noms.get(a.target) ?? a.target }));
    if (!copie.anims) delete copie.anims;
    delete copie.section;
  } else renommer([copie as SlideObject]);
  return copie;
}

// ---------- Historique ----------
// Chaque action garde un instantané du document. Y recopier les images et les vidéos épuiserait la mémoire :
// on n'y écrit qu'une référence courte, et leur contenu reste une seule fois dans ce registre.

const parSource = new Map<string, string>();
const parRéférence = new Map<string, string>();
const lourde = (clé: string, v: unknown): v is string => (clé === 'src' || clé === 'poster') && typeof v === 'string' && v.length > 1024 && v.startsWith('data:');

export const enInstantané = (valeur: unknown): string =>
  JSON.stringify(valeur, (clé, v) => {
    if (!lourde(clé, v)) return v;
    let r = parSource.get(v);
    if (!r) {
      r = `@src:${parSource.size + 1}`;
      parSource.set(v, r);
      parRéférence.set(r, v);
    }
    return r;
  });
export const depuisInstantané = <T>(texte: string): T => JSON.parse(texte, (_clé, v) => (typeof v === 'string' && v.startsWith('@src:') ? (parRéférence.get(v) ?? '') : v)) as T;

/** L'historique « annuler » : un instantané du document après chaque action. */
export class Historique<T> {
  private instantanés: string[];
  private position = 0;

  constructor(initial: T, private readonly max = 100) {
    this.instantanés = [enInstantané(initial)];
  }

  reset(valeur: T): void {
    this.instantanés = [enInstantané(valeur)];
    this.position = 0;
  }

  commit(valeur: T): boolean {
    const instantané = enInstantané(valeur);
    if (instantané === this.instantanés[this.position]) return false;
    this.instantanés = [...this.instantanés.slice(0, this.position + 1), instantané].slice(-this.max);
    this.position = this.instantanés.length - 1;
    return true;
  }

  canUndo = (): boolean => this.position > 0;
  canRedo = (): boolean => this.position < this.instantanés.length - 1;

  undo(): T | null {
    return this.canUndo() ? depuisInstantané<T>(this.instantanés[--this.position]) : null;
  }

  redo(): T | null {
    return this.canRedo() ? depuisInstantané<T>(this.instantanés[++this.position]) : null;
  }
}
