import type { JSONContent } from '@tiptap/core';
import {
  AlignmentType, Bookmark, BorderStyle, CommentRangeEnd, CommentRangeStart, CommentReference, DeletedTextRun, Document, ExternalHyperlink, Footer, FootnoteReferenceRun, Header, HeadingLevel,
  HorizontalPositionAlign, HorizontalPositionRelativeFrom, ImageRun, InsertedTextRun, InternalHyperlink, LevelFormat, LineRuleType, Math as MathWord, Packer, PageBreak as SautDePage, PageNumber, Paragraph,
  RelativeHorizontalPosition, SectionType, ShadingType, SimpleField, Tab, TabStopType, Table, TableAnchorType, TableCell, TableOfContents, TableRow, TextRun, TextWrappingSide, TextWrappingType, UnderlineType,
  VerticalAlignTable, VerticalPositionRelativeFrom, WidthType,
  type IBaseParagraphStyleOptions, type IBorderOptions, type ICommentOptions, type IParagraphOptions, type IRunOptions, type ISectionOptions,
} from 'docx';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { dataUrlToBytes, readImageSize } from './images';
import { formeDe } from '../shared/formes';
import { cadreDeForme, nettoyerForme, type FormeDeTexte } from '../shared/formes-texte';
import { nettoyerGraphique, type Graphique } from '../shared/graphiques';
import { genreDeAdresse } from '../shared/media';
import { estVide, nettoyerCommentaires, nettoyerPage, type Bande, type Commentaire, type MiseEnPage } from '../shared/mise-en-page';
import { STYLES, listeDesStyles, miseEnForme, nettoyerStyles, type MiseEnFormeDeStyle, type StylesDuDocument } from '../shared/styles-texte';
import { LÉGENDE, ancreDuLien, nomDAncre } from '../shared/renvois';
import { entréesDuSommaire } from '../shared/toc';
import { formuleEnWord } from './math-docx';
import { hexOoxml } from './ooxml/couleurs';
import { classeurDeGraphique } from './ooxml/classeur-graphique';
import { TYPE_PARTIE_GRAPHIQUE, écrireGraphique } from './ooxml/graphique';
import { NS_RELATIONS } from './ooxml/paquet';
import { échapper } from './xml';

type Noeud = JSONContent;
type Bloc = Paragraph | Table | TableOfContents;
type EnLigne = TextRun | ExternalHyperlink | InternalHyperlink | Bookmark | SimpleField | ImageRun | MathWord | InsertedTextRun | DeletedTextRun | FootnoteReferenceRun | CommentRangeStart | CommentRangeEnd;

const TWIPS_PAR_MM = 1440 / 25.4;
const twips = (mm: number): number => Math.round(mm * TWIPS_PAR_MM);

const enfants = (n: Noeud): Noeud[] => n.content ?? [];


const TYPES_IMAGE: Record<string, 'png' | 'jpg' | 'gif' | 'bmp'> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
};

const ALIGNEMENTS: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};

const TITRES = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];

const SOULIGNEMENTS: Record<string, (typeof UnderlineType)[keyof typeof UnderlineType]> = { double: UnderlineType.DOUBLE, dotted: UnderlineType.DOTTED, dashed: UnderlineType.DASH, wavy: UnderlineType.WAVE };

const FAMILLES_GÉNÉRIQUES: Record<string, string> = { 'sans-serif': 'Arial', serif: 'Times New Roman', monospace: 'Courier New' };

/** Ce qu'il faut savoir du document entier pour écrire ses blocs. */
class Contexte {
  private compteur = 0;
  readonly notes: string[] = [];
  readonly graphiques: Graphique[] = [];
  readonly formes: { forme: FormeDeTexte; largeur: number; hauteur: number }[] = [];
  readonly page: MiseEnPage;
  readonly styles: StylesDuDocument;
  readonly commentaires: Record<string, Commentaire>;
  /** Pour chaque commentaire : son numéro, le premier et le dernier morceau de texte qu'il couvre. */
  /** Les listes numérotées qui ne commencent pas à 1. */
  readonly départs = new Map<string, { base: string; début: number }>();
  readonly portées = new Map<string, { numéro: number; premier: Noeud; dernier: Noeud }>();
  private révision = 100_000;

  constructor(readonly doc: Noeud) {
    this.page = nettoyerPage(doc.attrs?.page);
    this.styles = nettoyerStyles(doc.attrs?.styles);
    this.commentaires = nettoyerCommentaires(doc.attrs?.commentaires);
    let numéro = 0;
    const parcourir = (n: Noeud) => {
      for (const m of n.marks ?? []) {
        const id = String(m.attrs?.id ?? '');
        if (m.type !== 'commentaire' || !this.commentaires[id]) continue;
        const portée = this.portées.get(id);
        if (portée) portée.dernier = n;
        else {
          this.portées.set(id, { numéro, premier: n, dernier: n });
          numéro += 1 + (this.commentaires[id].reponses?.length ?? 0);
        }
      }
      enfants(n).forEach(parcourir);
    };
    parcourir(doc);
  }
  /** Chaque liste numérotée reçoit sa propre instance pour repartir de 1. */
  nouvelleInstance(): number {
    return ++this.compteur;
  }
  suivante(): number {
    return ++this.révision;
  }
  note(texte: string): number {
    return this.notes.push(texte);
  }
  /** Largeur utile de la page, en pixels. */
  get largeurUtile(): number {
    return ((this.page.largeur - this.page.marges.gauche - this.page.marges.droite) / 25.4) * 96;
  }
}

/** « #f00 », « #ff0000 » ou « rgb(255, 0, 0) » → « FF0000 » ; undefined si la couleur n'est pas reconnue. */
export function couleurEnHex(css: unknown): string | undefined {
  if (typeof css !== 'string') return undefined;
  const c = css.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return m[1].toUpperCase();
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (m) return `${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase();
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c);
  if (m) return [m[1], m[2], m[3]].map((v) => Math.min(255, Number(v)).toString(16).padStart(2, '0')).join('').toUpperCase();
  return undefined;
}

/** « 12pt » ou « 16px » → demi-points, l'unité de Word (12 pt = 24). Sans unité, on compte en points. */
export function demiPoints(taille: unknown): number | undefined {
  if (typeof taille !== 'string') return undefined;
  const m = /^([\d.]+)\s*(px|pt)?$/i.exec(taille.trim());
  if (!m) return undefined;
  const valeur = Number(m[1]);
  return Math.round(m[2]?.toLowerCase() === 'px' ? valeur * 1.5 : valeur * 2);
}

function nomDePolice(famille: unknown): string | undefined {
  if (typeof famille !== 'string' || !famille.trim()) return undefined;
  const premier = famille.split(',')[0].replace(/["']/g, '').trim();
  return FAMILLES_GÉNÉRIQUES[premier.toLowerCase()] ?? (premier || undefined);
}

/** Les options de la bibliothèque sont en lecture seule ; on les remplit ici avant de les lui donner. */
type Modifiable<T> = { -readonly [K in keyof T]: T[K] };

function optionsDeTexte(marques: Noeud['marks'] = []): IRunOptions {
  const o: Modifiable<IRunOptions> = {};
  for (const m of marques) {
    switch (m.type) {
      case 'bold':
        o.bold = true;
        break;
      case 'italic':
        o.italics = true;
        break;
      case 'underline':
        o.underline = { type: SOULIGNEMENTS[String(m.attrs?.forme)] ?? UnderlineType.SINGLE };
        break;
      case 'strike':
        o.strike = true;
        break;
      case 'superscript':
        o.superScript = true;
        break;
      case 'subscript':
        o.subScript = true;
        break;
      case 'code':
        o.font = 'Courier New';
        break;
      case 'highlight':
        o.shading = { type: ShadingType.CLEAR, color: 'auto', fill: couleurEnHex(m.attrs?.color) ?? 'FFFF00' };
        break;
      case 'textStyle': {
        const couleur = couleurEnHex(m.attrs?.color);
        if (couleur) o.color = couleur;
        const police = nomDePolice(m.attrs?.fontFamily);
        if (police) o.font = police;
        const taille = demiPoints(m.attrs?.fontSize);
        if (taille) o.size = taille;
        if (m.attrs?.casse === 'majuscules') o.allCaps = true;
        if (m.attrs?.casse === 'petites-capitales') o.smallCaps = true;
        if (typeof m.attrs?.espacement === 'number') o.characterSpacing = Math.round(m.attrs.espacement * 20);
        break;
      }
      case 'link':
        o.color ??= '0563C1';
        o.underline ??= {};
        break;
    }
  }
  return o;
}

function segmentDeTexte(texte: string, options: IRunOptions): TextRun {
  const morceaux = texte.split('\t');
  if (morceaux.length === 1) return new TextRun({ ...options, text: texte });
  return new TextRun({ ...options, children: morceaux.flatMap((m, i) => (i === 0 ? [m] : [new Tab(), m])) });
}

const POINT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
function imageWord(noeud: Noeud, ctx: Contexte): EnLigne {
  const LARGEUR_MAX_IMAGE = Math.max(50, Math.round(ctx.largeurUtile));
  const graphique = nettoyerGraphique(noeud.attrs?.graphique);
  // L'image d'un graphique ne fait que tenir sa place : le vrai graphique la remplace à la fin.
  const forme = graphique ? null : nettoyerForme(noeud.attrs?.forme);
  const src = String(noeud.attrs?.src ?? '');
  const décodée = dataUrlToBytes(graphique || (forme && src.startsWith('data:image/svg')) ? POINT : src);
  const type = décodée ? TYPES_IMAGE[décodée.mime] : undefined;
  if (!décodée || !type) return new TextRun('[image non prise en charge]');
  const naturelle = (graphique ? { width: 480, height: 288 } : readImageSize(décodée.bytes)) ?? { width: 300, height: 200 };
  let largeur = Number(noeud.attrs?.width) || naturelle.width;
  let hauteur = Number(noeud.attrs?.height) || Math.round((largeur * naturelle.height) / naturelle.width);
  if (largeur > LARGEUR_MAX_IMAGE) {
    hauteur = Math.round((hauteur * LARGEUR_MAX_IMAGE) / largeur);
    largeur = LARGEUR_MAX_IMAGE;
  }
  const habillage = noeud.attrs?.habillage;
  return new ImageRun({
    type,
    ...(habillage
      ? {
          floating: {
            horizontalPosition: { relative: HorizontalPositionRelativeFrom.COLUMN, align: habillage === 'gauche' ? HorizontalPositionAlign.LEFT : habillage === 'droite' ? HorizontalPositionAlign.RIGHT : HorizontalPositionAlign.CENTER },
            verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 },
            wrap: habillage === 'centre' ? { type: TextWrappingType.TOP_AND_BOTTOM } : { type: TextWrappingType.SQUARE, side: TextWrappingSide.BOTH_SIDES },
            margins: { left: habillage === 'droite' ? 114300 : 0, right: habillage === 'gauche' ? 114300 : 0, top: 0, bottom: 57150 },
          },
        }
      : {}),
    data: décodée.bytes,
    transformation: { width: largeur, height: hauteur },
    altText: { name: graphique ? `Graphique ${ctx.graphiques.push(graphique)}` : forme ? `Forme ${ctx.formes.push({ forme, largeur, hauteur })}` : 'image', description: String(noeud.attrs?.alt ?? ''), title: '' },
  });
}

/** Word ne porte pas nos lecteurs : on garde la trace du son ou de la vidéo, en texte. */
const repèreMédia = (n: Noeud): string => `[${genreDeAdresse(String(n.attrs?.src ?? '')) === 'video' ? 'vidéo' : 'audio'} : ${String(n.attrs?.title ?? '') || 'sans titre'}]`;

/** Une formule en objet mathématique de Word ; si elle n'est pas convertible, son code LaTeX en texte. */
function formuleWord(noeud: Noeud): EnLigne {
  const latex = String(noeud.attrs?.latex ?? '');
  return formuleEnWord(latex) ?? new TextRun(latex);
}

function enLigne(noeud: Noeud, ctx: Contexte): EnLigne[] {
  const sortie: EnLigne[] = [];
  const repère = nomDAncre(noeud.attrs?.ancre);
  if (repère) sortie.push(new Bookmark({ id: repère, children: [] }));
  for (const c of enfants(noeud)) {
    const portées = (c.marks ?? []).flatMap((m) => (m.type === 'commentaire' ? [ctx.portées.get(String(m.attrs?.id))].filter((p) => !!p) : []));
    for (const p of portées) if (p.premier === c) sortie.push(new CommentRangeStart(p.numéro));
    if (c.type === 'text') {
      const options = optionsDeTexte(c.marks);
      const révision = c.marks?.find((m) => m.type === 'insertion' || m.type === 'suppression');
      const href = c.marks?.find((m) => m.type === 'link')?.attrs?.href;
      if (révision) {
        const signature = { id: ctx.suivante(), author: String(révision.attrs?.auteur || 'Auteur'), date: dateIso(révision.attrs?.date) };
        const texte = (c.text ?? '').replace(/\t/g, ' ');
        sortie.push(révision.type === 'insertion' ? new InsertedTextRun({ ...options, ...signature, text: texte }) : new DeletedTextRun({ ...options, ...signature, text: texte }));
      } else {
        const légende = noeud.attrs?.style === 'legende' && c === noeud.content?.[0] && !href ? LÉGENDE.exec(c.text ?? '') : null;
        const ancre = ancreDuLien(href);
        if (légende) {
          // Un vrai champ de légende : Word sait ainsi refaire la liste des figures.
          sortie.push(new TextRun({ ...options, text: `${légende[1]} ` }), new SimpleField(` SEQ ${légende[1].replace(/ /g, '_')} \\* ARABIC `, légende[3]), segmentDeTexte(c.text!.slice(légende[0].length), options));
        } else {
          const course = segmentDeTexte(c.text ?? '', options);
          sortie.push(ancre ? new InternalHyperlink({ anchor: ancre, children: [course] }) : typeof href === 'string' ? new ExternalHyperlink({ link: href, children: [course] }) : course);
        }
      }
    } else if (c.type === 'hardBreak') {
      sortie.push(new TextRun({ break: 1 }));
    } else if (c.type === 'image') {
      sortie.push(imageWord(c, ctx));
    } else if (c.type === 'mathInline') {
      sortie.push(formuleWord(c));
    } else if (c.type === 'note') {
      sortie.push(new FootnoteReferenceRun(ctx.note(String(c.attrs?.texte ?? ''))));
    }
    for (const p of portées) if (p.dernier === c) sortie.push(new CommentRangeEnd(p.numéro), new TextRun({ children: [new CommentReference(p.numéro)] }));
  }
  return sortie;
}

const dateIso = (d: unknown): string => {
  const t = Date.parse(String(d ?? ''));
  return new Date(Number.isNaN(t) ? 0 : t).toISOString().replace(/\.\d+Z$/, 'Z');
};

const TRAIT: IBorderOptions = { style: BorderStyle.SINGLE, size: 6, color: '555555', space: 3 };
const BORDURES_WORD: Record<string, IParagraphOptions['border']> = {
  cadre: { top: TRAIT, bottom: TRAIT, left: { ...TRAIT, space: 5 }, right: { ...TRAIT, space: 5 } },
  bas: { bottom: { ...TRAIT, space: 1 } },
  haut: { top: { ...TRAIT, space: 1 } },
  gauche: { left: { ...TRAIT, size: 18, space: 6 } },
};

/** L'identifiant Word d'un style : celui des styles d'origine de Word quand il existe. */
const styleWord = (id: string): string => STYLES.find((s) => s.id === id)?.word ?? `TTO_${id}`;

/** Espaces, retraits, interligne et alignement, communs aux paragraphes et aux styles. */
function espacesEtRetraits(a: { avant?: unknown; apres?: unknown; interligne?: unknown; retrait?: unknown; retraitDroit?: unknown; premiere?: unknown; alignement?: unknown }) {
  const nombre = (v: unknown): number | undefined => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
  const [avant, apres, interligne, retrait, droit, premiere] = [a.avant, a.apres, a.interligne, a.retrait, a.retraitDroit, a.premiere].map(nombre);
  const spacing = { ...(avant !== undefined ? { before: Math.round(avant * 20) } : {}), ...(apres !== undefined ? { after: Math.round(apres * 20) } : {}), ...(interligne ? { line: Math.round(interligne * 240), lineRule: LineRuleType.AUTO } : {}) };
  const indent = { ...(retrait !== undefined ? { left: twips(retrait) } : {}), ...(droit ? { right: twips(droit) } : {}), ...(premiere ? (premiere < 0 ? { hanging: twips(-premiere) } : { firstLine: twips(premiere) }) : {}) };
  const alignment = ALIGNEMENTS[String(a.alignement ?? '')];
  return { ...(Object.keys(spacing).length ? { spacing } : {}), ...(Object.keys(indent).length ? { indent } : {}), ...(alignment ? { alignment } : {}) };
}

function paragraphe(noeud: Noeud, ctx: Contexte, extra: Partial<IParagraphOptions> = {}, préfixe = ''): Paragraph {
  const a = noeud.attrs ?? {};
  const niveau = Math.min(6, Math.max(1, Number(a.level ?? 1)));
  const fond = couleurEnHex(a.fond);
  const { spacing, indent, ...reste } = espacesEtRetraits({ ...a, interligne: a.lineHeight, alignement: a.textAlign });
  return new Paragraph({
    ...(noeud.type === 'heading' ? { heading: TITRES[niveau - 1] } : a.style ? { style: styleWord(String(a.style)) } : {}),
    ...reste,
    ...(fond ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: fond } } : {}),
    ...(a.bordure && BORDURES_WORD[String(a.bordure)] ? { border: BORDURES_WORD[String(a.bordure)] } : {}),
    ...extra,
    ...(spacing || extra.spacing ? { spacing: { ...extra.spacing, ...spacing } } : {}),
    ...(indent || extra.indent ? { indent: { ...extra.indent, ...indent } } : {}),
    children: [...(préfixe ? [new TextRun(préfixe)] : []), ...enLigne(noeud, ctx)],
  });
}

function blocDeCode(noeud: Noeud, ctx: Contexte, extra: Partial<IParagraphOptions>): Paragraph {
  const lignes = enfants(noeud).map((c) => c.text ?? '').join('').split('\n');
  return new Paragraph({
    ...extra,
    style: styleWord('code'),
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F3F3' },
    children: lignes.map((ligne, i) => new TextRun({ text: ligne, font: miseEnForme('code', ctx.styles).police, ...(i ? { break: 1 } : {}) })),
  });
}

const estListe = (n: Noeud): boolean => n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'taskList';

const NUMÉROS: Record<string, string> = { '1': 'tto-chiffres', a: 'tto-lettres', A: 'tto-majuscules', i: 'tto-romains', I: 'tto-romains-maj' };

function liste(noeud: Noeud, ctx: Contexte, niveau: number, instance: number): Bloc[] {
  const tâches = noeud.type === 'taskList';
  const base = noeud.type === 'orderedList' ? (NUMÉROS[String(noeud.attrs?.type)] ?? 'tto-ordonnee') : noeud.attrs?.puce ? `tto-${noeud.attrs.puce}` : 'tto-puces';
  const n = Math.min(niveau, 8);
  const début = noeud.type === 'orderedList' ? Number(noeud.attrs?.start ?? 1) : 1;
  const référence = début > 1 ? `${base}-${début}` : base;
  if (début > 1) ctx.départs.set(référence, { base, début });
  const sortie: Bloc[] = [];
  for (const item of enfants(noeud)) {
    const [premier, ...suite] = enfants(item);
    const préfixe = tâches ? (item.attrs?.checked ? '☑ ' : '☐ ') : '';
    const options: Partial<IParagraphOptions> = tâches
      ? { indent: { left: 720 * (n + 1), hanging: 360 } }
      : { numbering: { reference: référence, level: n, instance } };
    if (premier && (premier.type === 'paragraph' || premier.type === 'heading')) sortie.push(paragraphe(premier, ctx, options, préfixe));
    else if (premier) sortie.push(...blocs([premier], ctx));
    for (const autre of suite) {
      if (estListe(autre)) sortie.push(...liste(autre, ctx, niveau + 1, ctx.nouvelleInstance()));
      else sortie.push(...blocs([autre], ctx, { indent: { left: 720 * (n + 1) } }));
    }
  }
  return sortie;
}

const AUCUN: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const FILET: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: '999999' };
const bordures = (extérieur: IBorderOptions, h: IBorderOptions, v: IBorderOptions) => ({ top: extérieur, bottom: extérieur, left: extérieur === FILET && v === AUCUN && h === FILET ? AUCUN : extérieur, right: extérieur === FILET && v === AUCUN && h === FILET ? AUCUN : extérieur, insideHorizontal: h, insideVertical: v });

/** Dans un tableau, un paragraphe n'a pas d'espace autour de lui, comme à l'écran. */
const SERRÉ: Partial<IParagraphOptions> = { spacing: { before: 0, after: 0 } };

function tableau(noeud: Noeud, ctx: Contexte): Table {
  const lignes = enfants(noeud);
  const largeurs = enfants(lignes[0] ?? {}).flatMap((c) => {
    const n = Number(c.attrs?.colspan) || 1;
    const connues = Array.isArray(c.attrs?.colwidth) ? (c.attrs.colwidth as unknown[]).map(Number) : [];
    return Array.from({ length: n }, (_, i) => (connues[i] > 0 ? connues[i] : 0));
  });
  const colonnes = Math.max(1, largeurs.length);
  const total = Math.round(ctx.largeurUtile * 15);
  const fixées = largeurs.reduce((s, l) => s + l * 15, 0);
  const reste = Math.max(300, Math.floor((total - fixées) / Math.max(1, largeurs.filter((l) => !l).length)));
  const mode = noeud.attrs?.bordures;
  return new Table({
    width: fixées && largeurs.every(Boolean) ? { size: Math.round(fixées), type: WidthType.DXA } : { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: Array.from({ length: colonnes }, (_, i) => Math.round(largeurs[i] ? largeurs[i] * 15 : reste)),
    borders: mode === 'aucune' ? bordures(AUCUN, AUCUN, AUCUN) : mode === 'exterieures' ? bordures(FILET, AUCUN, AUCUN) : mode === 'lignes' ? bordures(FILET, FILET, AUCUN) : bordures(FILET, FILET, FILET),
    rows: lignes.map((ligne) => {
      const cellules = enfants(ligne);
      return new TableRow({
        tableHeader: cellules.length > 0 && cellules.every((c) => c.type === 'tableHeader'),
        children: cellules.map((cellule) => {
          const contenu = blocs(enfants(cellule), ctx, SERRÉ).filter((b): b is Paragraph | Table => !(b instanceof TableOfContents));
          if (!contenu.length || contenu[contenu.length - 1] instanceof Table) contenu.push(new Paragraph(SERRÉ));
          const colspan = Number(cellule.attrs?.colspan) || 1;
          const rowspan = Number(cellule.attrs?.rowspan) || 1;
          const fond = couleurEnHex(cellule.attrs?.fond) ?? (cellule.type === 'tableHeader' ? 'F2F2F2' : undefined);
          return new TableCell({
            ...(colspan > 1 ? { columnSpan: colspan } : {}),
            ...(rowspan > 1 ? { rowSpan: rowspan } : {}),
            ...(fond ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: fond } } : {}),
            ...(cellule.attrs?.vertical ? { verticalAlign: cellule.attrs.vertical === 'middle' ? VerticalAlignTable.CENTER : VerticalAlignTable.BOTTOM } : {}),
            children: contenu,
          });
        }),
      });
    }),
  });
}

/** Un encadré : un tableau d'une seule case, que Word sait habiller de texte. Le nom de son style permet de le reconnaître. */
function zone(noeud: Noeud, ctx: Contexte): Table {
  const a = noeud.attrs ?? {};
  const bord = couleurEnHex(a.bordure);
  const trait: IBorderOptions = bord ? { style: BorderStyle.SINGLE, size: 6, color: bord } : AUCUN;
  const fond = couleurEnHex(a.fond);
  const largeur = Math.round(ctx.largeurUtile * 15 * ((Number(a.largeur) || 100) / 100));
  const contenu = blocs(enfants(noeud), ctx).filter((b): b is Paragraph | Table => !(b instanceof TableOfContents));
  if (!contenu.length || contenu[contenu.length - 1] instanceof Table) contenu.push(new Paragraph(SERRÉ));
  return new Table({
    style: 'TTOZone',
    width: { size: largeur, type: WidthType.DXA },
    columnWidths: [largeur],
    borders: bordures(trait, AUCUN, AUCUN),
    ...(a.habillage === 'gauche' || a.habillage === 'droite'
      ? { float: { horizontalAnchor: TableAnchorType.MARGIN, verticalAnchor: TableAnchorType.TEXT, relativeHorizontalPosition: a.habillage === 'gauche' ? RelativeHorizontalPosition.LEFT : RelativeHorizontalPosition.RIGHT, absoluteVerticalPosition: 1, leftFromText: 180, rightFromText: 180, bottomFromText: 100 } }
      : a.habillage === 'centre' ? { alignment: AlignmentType.CENTER } : {}),
    rows: [new TableRow({ children: [new TableCell({ children: contenu, margins: { top: 100, bottom: 100, left: 140, right: 140 }, ...(fond ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: fond } } : {}) })] })],
  });
}

/** Word réunit deux tableaux qui se touchent : une ligne invisible les sépare. */
const séparés = (liste: Bloc[]): Bloc[] => liste.flatMap((b, i) => (b instanceof Table && liste[i - 1] instanceof Table ? [new Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT }, children: [] }), b] : [b]));

function blocs(noeuds: Noeud[], ctx: Contexte, extra: Partial<IParagraphOptions> = {}): Bloc[] {
  return séparés(noeuds.flatMap((n): Bloc[] => {
    switch (n.type) {
      case 'paragraph':
      case 'heading':
        return [paragraphe(n, ctx, extra)];
      case 'blockquote':
        return blocs(enfants(n), ctx, {
          ...extra,
          style: styleWord('citation'),
          indent: { left: 567 },
          border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'AAAAAA', space: 8 } },
        });
      case 'media':
        return [new Paragraph({ ...extra, children: [new TextRun({ text: repèreMédia(n), italics: true, color: '666666' })] })];
      case 'mathBlock':
        return [new Paragraph({ ...extra, alignment: AlignmentType.CENTER, children: [formuleWord(n)] })];
      case 'codeBlock':
        return [blocDeCode(n, ctx, extra)];
      case 'horizontalRule':
        return [new Paragraph({ ...extra, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } } })];
      case 'pageBreak':
        return [new Paragraph({ children: [new SautDePage()] })];
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return liste(n, ctx, 0, ctx.nouvelleInstance());
      case 'table':
        return enfants(n).length ? [tableau(n, ctx)] : [];
      case 'zoneTexte':
        return [zone(n, ctx)];
      case 'colonnes': // dans une cellule ou une liste, Word ne sait pas faire de colonnes : le texte reste, à la suite
        return blocs(enfants(n), ctx, extra);
      case 'sommaire': {
        const niveaux = Number(n.attrs?.niveaux) || 3;
        const titre = String(n.attrs?.titre ?? '');
        const genre = n.attrs?.genre ? String(n.attrs.genre).replace(/ /g, '_') : '';
        return [
          ...(titre ? [new Paragraph({ style: 'TOCHeading', children: [new TextRun({ text: titre, bold: true, size: 28 })] })] : []),
          new TableOfContents(titre || 'Sommaire', { hyperlink: true, ...(genre ? { captionLabelIncludingNumbers: genre } : { headingStyleRange: `1-${niveaux}` }), cachedEntries: entréesDuSommaire(ctx.doc, n).map((e) => ({ title: e.titre, level: e.niveau, ...(e.page ? { page: e.page } : {}) })) }),
        ];
      }
      default:
        return [];
    }
  }));
}

function configurationDesListes(départs: Contexte['départs']) {
  const niveaux = (formats: (typeof LevelFormat)[keyof typeof LevelFormat][], textes: (n: number) => string) =>
    Array.from({ length: 9 }, (_, level) => ({ level, format: formats[level % formats.length], text: textes(level), alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } }));
  const puces = (signes: string[]) => niveaux([LevelFormat.BULLET], (n) => signes[n % signes.length]);
  const numéros = (...formats: (typeof LevelFormat)[keyof typeof LevelFormat][]) => niveaux(formats, (n) => `%${n + 1}.`);
  const { DECIMAL, LOWER_LETTER, LOWER_ROMAN, UPPER_LETTER, UPPER_ROMAN } = LevelFormat;
  const listes = [
    { reference: 'tto-puces', levels: puces(['•', '◦', '▪']) },
    { reference: 'tto-cercle', levels: puces(['◦']) },
    { reference: 'tto-carre', levels: puces(['▪']) },
    { reference: 'tto-tiret', levels: puces(['–']) },
    { reference: 'tto-coche', levels: puces(['✓']) },
    { reference: 'tto-fleche', levels: puces(['→']) },
    { reference: 'tto-ordonnee', levels: numéros(DECIMAL, LOWER_LETTER, LOWER_ROMAN) },
    { reference: 'tto-chiffres', levels: numéros(DECIMAL) },
    { reference: 'tto-lettres', levels: numéros(LOWER_LETTER) },
    { reference: 'tto-majuscules', levels: numéros(UPPER_LETTER) },
    { reference: 'tto-romains', levels: numéros(LOWER_ROMAN) },
    { reference: 'tto-romains-maj', levels: numéros(UPPER_ROMAN) },
  ];
  return [...listes, ...[...départs].map(([reference, { base, début }]) => ({ reference, levels: listes.find((l) => l.reference === base)!.levels.map((l) => ({ ...l, start: début })) }))];
}

// ---------- Styles, en-têtes, sections ----------

function styleEnWord(f: MiseEnFormeDeStyle): Pick<IBaseParagraphStyleOptions, 'run' | 'paragraph'> {
  const couleur = couleurEnHex(f.couleur);
  return {
    run: {
      ...(f.police ? { font: nomDePolice(f.police) } : {}), ...(f.taille ? { size: Math.round(f.taille * 2) } : {}), color: couleur ?? '000000',
      ...(f.gras !== undefined ? { bold: f.gras } : {}), ...(f.italique !== undefined ? { italics: f.italique } : {}), ...(f.souligne ? { underline: { type: UnderlineType.SINGLE } } : {}), ...(f.majuscules !== undefined ? { allCaps: f.majuscules } : {}),
    },
    paragraph: espacesEtRetraits({ ...f }),
  };
}

function stylesWord(ctx: Contexte) {
  const base = { basedOn: 'Normal', next: 'Normal', quickFormat: true };
  const titre = (n: number): IBaseParagraphStyleOptions => {
    const s = styleEnWord(miseEnForme(`titre${n}`, ctx.styles));
    return { ...base, ...s, paragraph: { ...s.paragraph, keepNext: true, outlineLevel: n - 1 } };
  };
  const normal = styleEnWord(miseEnForme('normal', ctx.styles));
  return {
    default: {
      document: { run: { ...normal.run, color: undefined }, paragraph: normal.paragraph },
      title: { ...base, ...styleEnWord(miseEnForme('titre', ctx.styles)) },
      heading1: titre(1), heading2: titre(2), heading3: titre(3), heading4: titre(4), heading5: titre(5), heading6: titre(6),
    },
    paragraphStyles: listeDesStyles(ctx.styles)
      .filter(({ id }) => id !== 'normal' && id !== 'titre' && !/^titre\d$/.test(id))
      .map(({ id, nom }) => ({ id: styleWord(id), name: ({ sansinterligne: 'No Spacing', soustitre: 'Subtitle', citation: 'Quote', legende: 'caption' } as Record<string, string>)[id] ?? nom, ...base, next: undefined, ...styleEnWord(miseEnForme(id, ctx.styles)) })),
  };
}

/** Un en-tête ou un pied de page : gauche, centre et droite séparés par des tabulations, avec de vrais champs Word. */
function bandeWord(b: Bande, page: MiseEnPage, titre: string): Paragraph {
  const utile = twips(page.largeur - page.marges.gauche - page.marges.droite);
  const morceaux = (texte: string): (TextRun | SimpleField)[] =>
    texte.split(/(\{(?:page|pages|titre|date|heure)\})/).filter(Boolean).map((m) => {
      if (m === '{page}') return new TextRun({ children: [PageNumber.CURRENT] });
      if (m === '{pages}') return new TextRun({ children: [PageNumber.TOTAL_PAGES] });
      if (m === '{date}') return new SimpleField('DATE \\@ "dd/MM/yyyy"', new Date().toLocaleDateString('fr-FR'));
      if (m === '{heure}') return new SimpleField('TIME \\@ "HH:mm"', new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));
      if (m === '{titre}') return new SimpleField('TITLE', titre);
      return new TextRun(m);
    });
  const tab = () => new TextRun({ children: [new Tab()] });
  return new Paragraph({
    ...SERRÉ,
    tabStops: [{ type: TabStopType.CENTER, position: Math.round(utile / 2) }, { type: TabStopType.RIGHT, position: utile }],
    children: [...morceaux(b.gauche), ...(b.centre || b.droite ? [tab(), ...morceaux(b.centre)] : []), ...(b.droite ? [tab(), ...morceaux(b.droite)] : [])],
  });
}

function commentairesWord(ctx: Contexte): ICommentOptions[] {
  return [...ctx.portées].flatMap(([id, { numéro }]) => {
    const c = ctx.commentaires[id];
    const un = (x: { auteur: string; date: string; texte: string }, n: number, parent?: number): ICommentOptions => ({
      id: n, author: x.auteur || 'Auteur', initials: (x.auteur || 'A').slice(0, 1).toUpperCase(), date: new Date(dateIso(x.date)), ...(parent !== undefined ? { parentId: parent } : {}), ...(c.resolu ? { resolved: true } : {}),
      children: x.texte.split('\n').map((l) => new Paragraph({ ...SERRÉ, children: [new TextRun(l)] })),
    });
    return [un(c, numéro), ...(c.reponses ?? []).map((r, i) => un(r, numéro + 1 + i, numéro))];
  });
}

/** Word écrit un filigrane sous la forme d'un texte dessiné dans l'en-tête ; la bibliothèque ne sait pas le faire. */
function ajouterFiligrane(octets: Uint8Array, texte: string): Uint8Array {
  const fichiers = unzipSync(octets);
  const dessin =
    '<w:r><w:rPr><w:noProof/></w:rPr><w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/>' +
    '<v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas>' +
    '<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>' +
    '<v:shape id="PowerPlusWaterMarkObject1" o:spid="_x0000_s2049" type="#_x0000_t136" ' +
    'style="position:absolute;margin-left:0;margin-top:0;width:440pt;height:110pt;rotation:315;z-index:-251658752;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" fillcolor="silver" stroked="f">' +
    `<v:fill opacity=".5"/><v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="${échapper(texte)}" on="t" fitshape="t"/></v:shape></w:pict></w:r>`;
  for (const nom of Object.keys(fichiers)) {
    if (/^word\/header\d+\.xml$/.test(nom)) fichiers[nom] = strToU8(strFromU8(fichiers[nom]).replace(/<\/w:p>(?![\s\S]*<\/w:p>)/, `${dessin}</w:p>`));
  }
  return zipSync(fichiers, { level: 6 });
}

/** Les graphiques ont été écrits comme des images : ils deviennent de vrais graphiques de Word, avec leurs données. */
function poserGraphiques(octets: Uint8Array, graphiques: Graphique[]): Uint8Array {
  const fichiers: Record<string, Uint8Array> = unzipSync(octets);
  const [DOC, LIENS, TYPES] = ['word/document.xml', 'word/_rels/document.xml.rels', '[Content_Types].xml'];
  let [doc, liens, types] = [DOC, LIENS, TYPES].map((f) => strFromU8(fichiers[f]));
  graphiques.forEach((g, i) => {
    const n = i + 1;
    const [id, partie] = [`rIdGraphique${n}`, `chart${n}.xml`];
    let image = '';
    doc = doc.replace(new RegExp(`(<wp:docPr\\b[^>]*\\bname="Graphique ${n}"(?:(?!</w:drawing>)[\\s\\S])*?<a:graphic\\b[^>]*>)([\\s\\S]*?)(</a:graphic>)`), (_tout, avant: string, dessin: string, après: string) => {
      image = /r:embed="([^"]+)"/.exec(dessin)?.[1] ?? '';
      return `${avant}<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${NS_RELATIONS}" r:id="${id}"/></a:graphicData>${après}`;
    });
    if (!image) return;
    // L'image qui le représentait ne sert plus.
    if (!doc.includes(`"${image}"`)) liens = liens.replace(new RegExp(`<Relationship\\b[^>]*\\bId="${image}"[^>]*/>`), (lien) => { delete fichiers[`word/${/Target="([^"]+)"/.exec(lien)?.[1]}`]; return ''; });
    const { octets: classeur, refs } = classeurDeGraphique(g);
    fichiers[`word/embeddings/Classeur${n}.xlsx`] = classeur;
    fichiers[`word/charts/${partie}`] = strToU8(écrireGraphique(g, refs).replace('</c:chartSpace>', '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>'));
    fichiers[`word/charts/_rels/${partie}.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_RELATIONS}/package" Target="../embeddings/Classeur${n}.xlsx"/></Relationships>`);
    liens = liens.replace('</Relationships>', `<Relationship Id="${id}" Type="${NS_RELATIONS}/chart" Target="charts/${partie}"/></Relationships>`);
    types = types.replace('</Types>', `<Override PartName="/word/charts/${partie}" ContentType="${TYPE_PARTIE_GRAPHIQUE}"/></Types>`);
  });
  if (!/Extension="xlsx"/.test(types)) types = types.replace(/(<Types\b[^>]*>)/, '$1<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>');
  [fichiers[DOC], fichiers[LIENS], fichiers[TYPES]] = [doc, liens, types].map((t) => strToU8(t));
  return zipSync(fichiers, { level: 6 });
}

/** Les formes deviennent de vraies formes de Word ; leur image reste à côté, pour les logiciels qui ne les dessinent pas. */
function poserFormes(octets: Uint8Array, formes: Contexte['formes']): Uint8Array {
  const fichiers: Record<string, Uint8Array> = unzipSync(octets);
  const emu = (px: number): number => Math.round(px * 9525);
  const plein = (c: string | null): string => (c ? `<a:solidFill><a:srgbClr val="${hexOoxml(c)}"/></a:solidFill>` : '<a:noFill/>');
  let doc = strFromU8(fichiers['word/document.xml']);
  formes.forEach(({ forme: f, largeur, hauteur }, i) => {
    const c = cadreDeForme(f, largeur, hauteur);
    const taille = `cx="${emu(c.l)}" cy="${emu(c.h)}"`;
    const noms = formeDe(f.id).adj.length === 1 ? ['adj'] : formeDe(f.id).adj.map((_, k) => `adj${k + 1}`);
    const lignes = f.texte.split('\n').map((l) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:color w:val="${hexOoxml(f.encre)}"/><w:sz w:val="${Math.round(f.taille * 2)}"/></w:rPr><w:t xml:space="preserve">${échapper(l)}</w:t></w:r></w:p>`).join('');
    const dessin =
      '<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/>' +
      `<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${taille}/></a:xfrm><a:prstGeom prst="${formeDe(f.id).id}"><a:avLst>${(f.adj ?? []).slice(0, noms.length).map((v, k) => `<a:gd name="${noms[k]}" fmla="val ${Math.round(v)}"/>`).join('')}</a:avLst></a:prstGeom>${plein(f.fond)}<a:ln w="${emu(f.epaisseur)}">${plein(f.trait)}${f.bouts === 'debut' || f.bouts === 'deux' ? '<a:headEnd type="triangle"/>' : ''}${f.bouts === 'fin' || f.bouts === 'deux' ? '<a:tailEnd type="triangle"/>' : ''}</a:ln></wps:spPr>` +
      `${f.texte ? `<wps:txbx><w:txbxContent>${lignes}</w:txbxContent></wps:txbx>` : ''}<wps:bodyPr lIns="57150" tIns="28575" rIns="57150" bIns="28575" anchor="ctr"/></wps:wsp></a:graphicData>`;
    doc = doc.replace(new RegExp(`<w:drawing>(?:(?!</w:drawing>)[\\s\\S])*?\\bname="Forme ${i + 1}"[\\s\\S]*?</w:drawing>`), (image) => {
      const vraie = image.replace(/<a:graphicData\b[\s\S]*<\/a:graphicData>/, () => dessin).replace(/(<wp:extent) [^>]*\/>/, `$1 ${taille}/>`);
      return `<mc:AlternateContent><mc:Choice Requires="wps">${vraie}</mc:Choice><mc:Fallback>${image}</mc:Fallback></mc:AlternateContent>`;
    });
  });
  fichiers['word/document.xml'] = strToU8(doc);
  return zipSync(fichiers, { level: 6 });
}

/** Produit un fichier .docx avec sa mise en page, ses styles, ses notes, ses commentaires et ses modifications suivies. */
export async function exportDocx(doc: Noeud, titre = ''): Promise<Uint8Array> {
  const ctx = new Contexte(doc);
  const { page } = ctx;
  const trait: IBorderOptions = { style: BorderStyle.SINGLE, size: 6, color: '555555', space: 24 };
  const propriétés = {
    page: {
      size: { width: twips(page.largeur), height: twips(page.hauteur) }, // la bibliothèque attend la page telle qu'on la voit
      margin: { top: twips(page.marges.haut), right: twips(page.marges.droite), bottom: twips(page.marges.bas), left: twips(page.marges.gauche), header: twips(page.marges.haut * 0.45), footer: twips(page.marges.bas * 0.45) },
      ...(page.premierNumero !== 1 ? { pageNumbers: { start: page.premierNumero } } : {}),
      ...(page.bordure ? { borders: { pageBorderTop: trait, pageBorderRight: trait, pageBorderBottom: trait, pageBorderLeft: trait } } : {}),
    },
  };
  const sections: { colonnes: Noeud | null; blocs: Noeud[] }[] = [];
  for (const n of enfants(doc)) {
    if (n.type === 'colonnes') sections.push({ colonnes: n, blocs: enfants(n) });
    else {
      if (!sections.length || sections[sections.length - 1].colonnes) sections.push({ colonnes: null, blocs: [] });
      sections[sections.length - 1].blocs.push(n);
    }
  }
  if (!sections.length) sections.push({ colonnes: null, blocs: [] });
  const avecEntête = !estVide(page.entete) || !!page.filigrane;
  const avecPied = !estVide(page.pied);
  const vide = { gauche: '', centre: '', droite: '' };
  const enSections = sections.map((s, i): ISectionOptions => {
    const contenu = blocs(s.blocs, ctx);
    return {
      properties: {
        ...propriétés,
        ...(i ? { type: SectionType.CONTINUOUS } : page.premiereDifferente ? { titlePage: true } : {}),
        ...(s.colonnes ? { column: { count: Number(s.colonnes.attrs?.nombre) || 2, space: twips(8), equalWidth: true, ...(s.colonnes.attrs?.filet ? { separate: true } : {}) } } : {}),
      },
      ...(i === 0 && avecEntête ? { headers: { default: new Header({ children: [bandeWord(page.entete, page, titre)] }), ...(page.premiereDifferente ? { first: new Header({ children: [bandeWord(vide, page, titre)] }) } : {}) } } : {}),
      ...(i === 0 && avecPied ? { footers: { default: new Footer({ children: [bandeWord(page.pied, page, titre)] }), ...(page.premiereDifferente ? { first: new Footer({ children: [bandeWord(vide, page, titre)] }) } : {}) } } : {}),
      children: contenu.length ? contenu : [new Paragraph('')],
    };
  });
  const commentaires = commentairesWord(ctx);
  const fond = couleurEnHex(page.fond);
  const document = new Document({
    creator: 'Text to One',
    lastModifiedBy: 'Text to One',
    ...(titre ? { title: titre } : {}),
    numbering: { config: configurationDesListes(ctx.départs) },
    styles: stylesWord(ctx),
    ...(ctx.notes.length ? { footnotes: Object.fromEntries(ctx.notes.map((t, i) => [String(i + 1), { children: t.split('\n').map((l) => new Paragraph({ ...SERRÉ, children: [new TextRun({ text: l, size: 20 })] })) }])) } : {}),
    ...(commentaires.length ? { comments: { children: commentaires } } : {}),
    ...(fond ? { background: { color: fond } } : {}),
    ...(doc.attrs?.suivi === true ? { features: { trackRevisions: true } } : {}),
    sections: enSections,
  });
  let octets: Uint8Array = new Uint8Array(await Packer.toArrayBuffer(document));
  if (ctx.graphiques.length) octets = poserGraphiques(octets, ctx.graphiques);
  if (ctx.formes.length) octets = poserFormes(octets, ctx.formes);
  return page.filigrane ? ajouterFiligrane(octets, page.filigrane) : octets;
}
