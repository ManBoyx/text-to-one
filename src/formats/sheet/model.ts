import type { TypeDeGraphique } from '../../shared/graphiques';
import type { GenreMédia } from '../../shared/media';
import { bandeVide, type Bande } from '../../shared/mise-en-page';

/**
 * Le classeur : ce que l'utilisateur a saisi (nombres, textes, formules) et sa présentation. Les résultats ne sont pas gardés,
 * ils se recalculent à l'ouverture. Les clés enregistrées sont en lettres simples, et courtes là où il y en a beaucoup.
 */

/** Un nombre, vrai/faux, ou du texte ; un texte qui commence par « = » est une formule (« '= » pour du texte qui commence ainsi). */
export type Contenu = number | boolean | string;

export type Alignement = 'left' | 'center' | 'right' | 'justify';
export type TraitDeBordure = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
export const TRAITS: TraitDeBordure[] = ['thin', 'medium', 'thick', 'dashed', 'dotted', 'double'];
export interface Bord { t: TraitDeBordure; c?: string }
export type Côté = 'h' | 'd' | 'b' | 'g';

export interface Style {
  b?: true;
  i?: true;
  u?: 'simple' | 'double';
  /** Barré. */
  s?: true;
  /** Police et taille (points). */
  p?: string;
  t?: number;
  /** Couleur du texte et du fond, « #rrggbb ». */
  c?: string;
  f?: string;
  a?: Alignement;
  /** Alignement vertical ; en bas s'il manque. */
  v?: 'top' | 'middle';
  /** Renvoi à la ligne. */
  w?: true;
  /** Rotation du texte, en degrés (-90 à 90). */
  r?: number;
  /** Retrait, en crans. */
  d?: number;
  /** Code de format des nombres, écrit comme dans Excel (« #,##0.00 », « dd/mm/yyyy »). */
  n?: string;
  /** Bordures : haut, droite, bas, gauche. */
  g?: Partial<Record<Côté, Bord>>;
}

/** Un son ou une vidéo rattaché à une cellule. */
export interface MediaCell {
  kind: GenreMédia;
  title: string;
  /** Adresse « data: » du fichier pendant l'édition ; « media/… » dans le fichier. */
  src: string;
}

export interface Range { r1: number; c1: number; r2: number; c2: number }

export type TypeDeRègle = 'valeur' | 'texte' | 'doublons' | 'uniques' | 'rang' | 'moyenne' | 'formule' | 'vide' | 'nonvide' | 'date' | 'echelle' | 'barres' | 'icones';
export type Comparaison = '>' | '<' | '>=' | '<=' | '=' | '<>' | 'entre' | 'horsde';
/** Une borne d'échelle de couleurs ou de barres : la plus petite valeur, un nombre, un pourcentage, un centile. */
export interface Borne { t: 'min' | 'max' | 'num' | 'pct' | 'centile'; v?: number; c?: string }
export interface RègleDeFormat {
  zone: string;
  type: TypeDeRègle;
  op?: Comparaison | 'contient' | 'sans' | 'debut' | 'fin' | 'haut' | 'bas' | 'dessus' | 'dessous' | 'aujourdhui' | 'hier' | 'demain' | 'semaine' | 'mois';
  a?: string;
  b?: string;
  /** Pour « rang » : combien de valeurs, et si c'est en pourcentage. */
  n?: number;
  pct?: true;
  style?: Style;
  bornes?: Borne[];
  couleur?: string;
  jeu?: 'fleches' | 'feux' | 'signes' | 'etoiles';
  stop?: true;
}

export interface Validation {
  zone: string;
  type: 'liste' | 'nombre' | 'entier' | 'date' | 'texte' | 'formule' | 'case';
  op?: Comparaison;
  a?: string;
  b?: string;
  /** Un message quand on choisit la cellule, un autre quand la saisie est refusée. */
  aide?: string;
  erreur?: string;
  /** Prévient sans refuser. */
  souple?: true;
}

export interface ConditionDeFiltre { op: Comparaison | 'contient' | 'sans' | 'debut' | 'fin' | 'vide' | 'nonvide'; a?: string; b?: string }
export interface Filtre { zone: string; colonnes: Record<string, { valeurs?: string[]; cond?: ConditionDeFiltre }> }

export interface SérieDeGraphique { nom?: string; valeurs: string; x?: string; couleur?: string }
/** Un graphique du tableur : ses données sont des zones du classeur (« 'Feuille 1'!A1:B5 »). */
export interface GraphiqueDeFeuille {
  type: TypeDeGraphique;
  titre?: string;
  categories?: string;
  series: SérieDeGraphique[];
  legende?: 'aucune' | 'bas' | 'droite' | 'haut';
  etiquettes?: true;
  titreX?: string;
  titreY?: string;
  sansGrille?: true;
  min?: number;
  max?: number;
}
/** Un objet posé sur la feuille : il suit la cellule où se trouve son coin (r, c), décalé de dx, dy pixels. */
export interface Objet { id: string; r: number; c: number; dx: number; dy: number; l: number; h: number; image?: string; alt?: string; graphique?: GraphiqueDeFeuille; texte?: string; fond?: string; bord?: string }

export interface Impression {
  papier: string;
  paysage: boolean;
  marges: { haut: number; droite: number; bas: number; gauche: number };
  /** « largeur » : toutes les colonnes sur une page ; « page » : tout sur une page. */
  ajuster: 'largeur' | 'page' | null;
  echelle: number;
  quadrillage: boolean;
  entetes: boolean;
  centrer: boolean;
  zone?: string;
  /** Lignes répétées en haut de chaque page (« 1:2 »). */
  repeter?: string;
  entete: Bande;
  pied: Bande;
}

export interface InfosDeLigne { h?: number; s?: number; m?: true; f?: true }
export interface InfosDeColonne { l?: number; s?: number; m?: true }

export interface FeuilleDoc {
  nom: string;
  /** Adresse « A1 » → contenu. */
  cellules: Record<string, Contenu>;
  /** Adresse « A1 » → rang du style dans le classeur. */
  formats?: Record<string, number>;
  /** Le dernier résultat connu des formules que Text to One ne sait pas calculer. */
  resultats?: Record<string, Contenu>;
  colonnes?: Record<string, InfosDeColonne>;
  lignes?: Record<string, InfosDeLigne>;
  fusions?: string[];
  figer?: { l: number; c: number };
  /** Tailles des colonnes et des lignes qui n'ont pas la leur (fichiers venus d'ailleurs). */
  largeurDefaut?: number;
  hauteurDefaut?: number;
  sansQuadrillage?: true;
  couleur?: string;
  cachee?: true;
  zoom?: number;
  filtre?: Filtre;
  regles?: RègleDeFormat[];
  validations?: Validation[];
  notes?: Record<string, { auteur: string; texte: string }>;
  liens?: Record<string, string>;
  objets?: Objet[];
  media?: Record<string, MediaCell>;
  impression?: Impression;
}

export interface Nom { nom: string; ref: string }

export interface SheetDoc {
  /** Police et taille des cellules qui n'en choisissent pas ; Calibri 11 sinon. */
  police?: string;
  taille?: number;
  styles: Style[];
  feuilles: FeuilleDoc[];
  active: number;
  noms?: Nom[];
}

/** Nombre maximal de sons et de vidéos dans un classeur. */
export const MAX_MEDIA = 20;
/** Les limites d'Excel. */
export const MAX_ROWS = 1048576;
export const MAX_COLS = 16384;
export const DEFAULT_ROWS = 200;
export const DEFAULT_COLS = 26;
export const DEFAULT_COL_WIDTH = 90;
export const ROW_HEIGHT = 21;
export const POLICE = 'Calibri';
export const TAILLE = 11;

export const feuilleVide = (nom = 'Feuille 1'): FeuilleDoc => ({ nom, cellules: {} });
export const emptySheet = (): SheetDoc => ({ styles: [{}], feuilles: [feuilleVide()], active: 0 });
export const impressionParDéfaut = (): Impression => ({ papier: 'a4', paysage: false, marges: { haut: 19, droite: 18, bas: 19, gauche: 18 }, ajuster: 'largeur', echelle: 100, quadrillage: false, entetes: false, centrer: false, entete: bandeVide(), pied: bandeVide() });

const nomsDeColonnes: string[] = [];
/** 0 → « A », 25 → « Z », 26 → « AA ». */
export function colName(c: number): string {
  const connu = nomsDeColonnes[c];
  if (connu) return connu;
  let nom = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) nom = String.fromCharCode(65 + ((n - 1) % 26)) + nom;
  return (nomsDeColonnes[c] = nom);
}

/** « A » → 0, « AA » → 26. */
export function colIndex(nom: string): number {
  let c = 0;
  for (const lettre of nom.toUpperCase()) c = c * 26 + (lettre.charCodeAt(0) - 64);
  return c - 1;
}

export const address = (r: number, c: number): string => `${colName(c)}${r + 1}`;

export function parseAddress(texte: string): { r: number; c: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(texte.trim());
  if (!m) return null;
  const a = { r: Number(m[2]) - 1, c: colIndex(m[1]) };
  return a.r >= 0 && a.r < MAX_ROWS && a.c < MAX_COLS ? a : null;
}

export const normaliserRange = (r1: number, c1: number, r2: number, c2: number): Range => ({ r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) });

/** « B2:C5 », « B2 », « B:C » ou « 2:5 » → une zone. */
export function lireZone(texte: string): Range | null {
  const [a, b = a] = texte.replace(/\$/g, '').trim().split(':');
  const [p, q] = [parseAddress(a), parseAddress(b)];
  if (p && q) return normaliserRange(p.r, p.c, q.r, q.c);
  if (/^[A-Za-z]{1,3}$/.test(a) && /^[A-Za-z]{1,3}$/.test(b) && texte.includes(':')) return normaliserRange(0, colIndex(a), MAX_ROWS - 1, Math.min(MAX_COLS - 1, colIndex(b)));
  if (/^\d{1,7}$/.test(a) && /^\d{1,7}$/.test(b) && texte.includes(':') && Number(a) && Number(b)) return normaliserRange(Number(a) - 1, 0, Math.min(MAX_ROWS, Number(b)) - 1, MAX_COLS - 1);
  return null;
}
export function écrireZone(z: Range): string {
  if (z.r1 === 0 && z.r2 >= MAX_ROWS - 1) return `${colName(z.c1)}:${colName(z.c2)}`;
  if (z.c1 === 0 && z.c2 >= MAX_COLS - 1) return `${z.r1 + 1}:${z.r2 + 1}`;
  const a = address(z.r1, z.c1);
  return z.r1 === z.r2 && z.c1 === z.c2 ? a : `${a}:${address(z.r2, z.c2)}`;
}
/** Plusieurs zones séparées par des espaces, comme dans les fichiers d'Excel. */
export const lireZones = (texte: string): Range[] => texte.split(/[\s,;]+/).flatMap((z) => lireZone(z) ?? []);

export const contient = (z: Range, r: number, c: number): boolean => r >= z.r1 && r <= z.r2 && c >= z.c1 && c <= z.c2;
export const seCroisent = (a: Range, b: Range): boolean => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
export const uneSeule = (z: Range): boolean => z.r1 === z.r2 && z.c1 === z.c2;

/** Le nom d'une feuille devant une adresse : entre apostrophes dès qu'il n'est pas un mot simple. */
export const citerFeuille = (nom: string): string => (/^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_]*$/.test(nom) && !/^[A-Za-z]{1,3}\d+$/.test(nom) ? nom : `'${nom.replace(/'/g, "''")}'`);
/** « 'Ma feuille'!A1:B2 » → son nom et sa zone. */
export function lireRéférence(texte: string): { feuille: string | null; zone: Range } | null {
  const m = /^(?:'((?:[^']|'')+)'!|([^'!]+)!)?(.+)$/.exec(texte.trim().replace(/^=/, ''));
  const zone = m && lireZone(m[3]);
  return zone ? { feuille: m[1]?.replace(/''/g, "'") ?? m[2] ?? null, zone } : null;
}
export const écrireRéférence = (feuille: string, zone: Range, fixe = false): string => `${citerFeuille(feuille)}!${fixe ? fixer(écrireZone(zone)) : écrireZone(zone)}`;
/** « A1:B2 » → « $A$1:$B$2 ». */
export const fixer = (zone: string): string => zone.replace(/[A-Z]+|\d+/g, (m) => `$${m}`);

/** Un nom de feuille accepté par Excel : 31 signes, sans : \ / ? * [ ]. */
export const nomDeFeuille = (brut: string): string => brut.replace(/[:\\/?*[\]]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Feuille';
export function nomLibre(voulu: string, pris: string[]): string {
  const base = nomDeFeuille(voulu);
  const occupés = new Set(pris.map((n) => n.toLowerCase()));
  if (!occupés.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const nom = `${base.slice(0, 27)} ${i}`;
    if (!occupés.has(nom.toLowerCase())) return nom;
  }
}
