import { MARGES_DE_TEXTE, type Cell, type Fill, type LevelStyle, type NumStyle, type Paragraph, type Run, type Slide, type SlideObject, type SlidesDoc, type Stroke, type TableObject, type TextBody, type TextLayout } from './model';
import { dispositionDe, placeDe } from './themes';
import { lireCouleur, type Couleur } from './couleurs';
import { luminance } from '../../shared/themes';
import { enHex } from './couleurs';

/** Ce que vaut vraiment une mise en forme une fois remontés le niveau, la disposition et le thème. */

/** Le texte ordinaire, quand rien d'autre n'est dit. */
export const NIVEAU_DE_BASE: Required<Pick<LevelStyle, 'font' | 'size' | 'color' | 'align' | 'line' | 'before' | 'after' | 'margin' | 'indent'>> = { font: '+texte', size: 18, color: 'tx1', align: 'left', line: 1, before: 0, after: 0, margin: 0, indent: 0 };

/** D'où un texte tient sa mise en forme : l'emplacement de la disposition, puis l'objet lui-même. */
export interface Origine {
  /** Mise en page héritée (emplacement de la disposition). */
  mise?: TextLayout;
  /** Mise en forme propre à la cellule d'un tableau (couleur de l'en-tête…). */
  cellule?: LevelStyle;
}

export function origineDe(doc: SlidesDoc, diapo: Slide | undefined, o: SlideObject): Origine {
  return { mise: diapo && o.ph ? placeDe(dispositionDe(doc, diapo.layout), o)?.text : undefined };
}

export const auNiveau = (niveaux: LevelStyle[] | undefined, n: number): LevelStyle => niveaux?.[n] ?? niveaux?.[niveaux.length - 1] ?? {};

/** La mise en forme de départ des morceaux d'un paragraphe de ce niveau. */
export function styleDeNiveau(corps: Pick<TextBody, 'levels'> | undefined, origine: Origine, n = 0): LevelStyle & typeof NIVEAU_DE_BASE {
  return { ...NIVEAU_DE_BASE, ...origine.cellule, ...auNiveau(origine.mise?.levels, n), ...auNiveau(corps?.levels, n) };
}
export const styleDuParagraphe = (corps: TextBody | undefined, p: Paragraph, origine: Origine): LevelStyle & typeof NIVEAU_DE_BASE => {
  const { runs: _r, end: _e, level, ...propre } = p;
  return { ...styleDeNiveau(corps, origine, level ?? 0), ...propre };
};

/** Mise en page complète d'un texte : ancrage, marges, ajustement. */
export function miseEnPage(corps: TextBody | undefined, origine: Origine): Required<Pick<TextLayout, 'anchor' | 'inset' | 'fit' | 'wrap'>> & TextLayout {
  const { paragraphs: _p, levels: _l, scale: _s, ...propre } = corps ?? { paragraphs: [] };
  const { levels: _n, ...héritée } = origine.mise ?? {};
  return { anchor: 'top', inset: MARGES_DE_TEXTE, fit: 'none', wrap: true, ...héritée, ...propre };
}

// ---------- Listes ----------

const romain = (n: number): string => {
  let s = '';
  for (const [v, t] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) while (n >= v) { s += t; n -= v; }
  return s;
};
const alphabétique = (n: number): string => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);
export function écrireNuméro(style: NumStyle, n: number): string {
  const corps = style.startsWith('arabic') ? String(n) : style.startsWith('alphaLc') ? alphabétique(n) : style.startsWith('alphaUc') ? alphabétique(n).toUpperCase() : style.startsWith('romanLc') ? romain(n).toLowerCase() : romain(n);
  return corps + (style.endsWith('Period') ? '.' : style.endsWith('ParenR') ? ')' : '');
}

/** La puce ou le numéro de chaque paragraphe ; une chaîne vide quand il n'y en a pas. */
export function pucesDe(corps: TextBody, origine: Origine): string[] {
  const compteurs: { n: number; style: string }[] = [];
  return corps.paragraphs.map((p) => {
    const niveau = p.level ?? 0;
    const b = styleDuParagraphe(corps, p, origine).bullet;
    const vide = p.runs.every((r) => !r.text && !r.field);
    if (vide) return '';
    if (!b?.num) {
      compteurs.length = Math.min(compteurs.length, niveau);
      return b?.char ?? '';
    }
    compteurs.length = Math.min(compteurs.length, niveau + 1);
    const courant = compteurs[niveau];
    const n = courant && courant.style === b.num ? courant.n + 1 : (b.start ?? 1);
    compteurs[niveau] = { n, style: b.num };
    return écrireNuméro(b.num, n);
  });
}

// ---------- Champs ----------

export const dateDuJour = (): string => new Date().toLocaleDateString('fr-FR');
export const texteDuMorceau = (r: Run, numéro: number): string => (r.field === 'slidenum' ? String(numéro) : r.field === 'date' ? dateDuJour() : r.text);

// ---------- Fond ----------

export function fondDe(doc: SlidesDoc, d: Slide): Fill {
  return d.background ?? dispositionDe(doc, d.layout)?.background ?? doc.background ?? 'bg1';
}
/** Vrai si le fond de la diapositive est sombre : les graphiques y écrivent en clair. */
export function fondSombre(doc: SlidesDoc, d: Slide): boolean {
  const f = fondDe(doc, d);
  const c = typeof f === 'string' ? f : f?.type === 'gradient' ? f.stops[0].color : 'bg1';
  return luminance(enHex(c, doc.theme)) < 0.3;
}

// ---------- Tableaux ----------

const nuance = (c: Couleur, n: number): Couleur => `${lireCouleur(c).base}~${n}`;
const trait = (color: Couleur, width: number): Stroke => ({ color, width });

export interface AspectDeCellule {
  fill: Fill;
  borders: Record<'l' | 't' | 'r' | 'b', Stroke | null>;
  style: LevelStyle;
}
/** L'aspect d'une cellule : ce que dit le style du tableau, puis ce qu'elle dit elle-même. */
export function aspectDeCellule(t: TableObject, r: number, c: number): AspectDeCellule {
  const l = t.look;
  const cellule: Cell = t.rows[r].cells[c];
  const [R, C] = [t.rows.length, t.cols.length];
  const [finR, finC] = [r + (cellule.rowspan ?? 1) - 1, c + (cellule.colspan ?? 1) - 1];
  const base: AspectDeCellule = { fill: null, borders: { l: null, t: null, r: null, b: null }, style: {} };
  if (l && l.style !== 'aucun') {
    const entête = !!l.header && r === 0;
    const total = !!l.lastRow && finR === R - 1 && r > 0;
    const colonne = (!!l.firstCol && c === 0) || (!!l.lastCol && finC === C - 1);
    const paire = !!l.banded && (r - (l.header ? 1 : 0)) % 2 === 0 && !entête && !total;
    if ((entête || total || colonne) && l.style !== 'grille') base.style.bold = true;
    if (l.style === 'grille') {
      const f = trait('tx1', 1);
      base.borders = { l: f, t: f, r: f, b: f };
    } else if (l.style === 'clair') {
      if (r === 0) base.borders.t = trait(l.color, 1.33);
      if (finR === R - 1) base.borders.b = trait(l.color, 1.33);
      if (entête) base.borders.b = trait(l.color, 1.33);
      if (total) base.borders.t = trait(l.color, 1.33);
      if (paire) base.fill = nuance(l.color, 80);
    } else {
      const foncé = l.style === 'fonce';
      const f = trait('bg1', 1.33);
      base.borders = { l: f, t: f, r: f, b: f };
      if (entête) base.borders.b = trait('bg1', 4);
      if (total) base.borders.t = trait('bg1', 4);
      if (entête || total || colonne) {
        base.fill = foncé ? nuance(l.color, -40) : l.color;
        base.style.color = 'bg1';
      } else base.fill = foncé ? nuance(l.color, paire ? -20 : 0) : nuance(l.color, paire ? 60 : 80);
      if (foncé) base.style.color = 'bg1';
    }
  }
  return { fill: cellule.fill !== undefined ? cellule.fill : base.fill, borders: { ...base.borders, ...cellule.borders } as AspectDeCellule['borders'], style: base.style };
}
/** Le trait qui sépare deux cellules voisines : la cellule qui en précise un l'emporte. */
export function traitCommun(propre: Stroke | null, voisin: Stroke | null, propreExplicite: boolean, voisinExplicite: boolean): Stroke | null {
  if (propreExplicite && !voisinExplicite) return propre;
  if (voisinExplicite && !propreExplicite) return voisin;
  return !propre ? voisin : !voisin ? propre : propre.width >= voisin.width ? propre : voisin;
}

/** Un espace entre paragraphes, en points : négatif, il est donné en pourcentage de la hauteur de ligne. */
export const espaceEnPoints = (v: number | undefined, taille: number): number => (!v ? 0 : v < 0 ? Math.round(-v * taille * 0.12) / 10 : v);

/** Le retrait d'une liste, selon la taille du texte et son niveau. */
export const retraitDeListe = (taille: number, niveau = 0): Pick<LevelStyle, 'margin' | 'indent'> => {
  const pas = Math.round(Math.max(18, taille * 1.35));
  return { margin: pas * (niveau + 1), indent: -pas };
};
