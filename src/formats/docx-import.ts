import type { JSONContent } from '@tiptap/core';
import { dessinDImage } from '../shared/blocs-texte';
import { formeConnue } from '../shared/formes';
import { nettoyerForme, tailleDeForme, type FormeDeTexte } from '../shared/formes-texte';
import { nettoyerGraphique } from '../shared/graphiques';
import { nomDAncre } from '../shared/renvois';
import { bandeVide, nettoyerPage, pageParDéfaut, type Bande, type Commentaire, type MiseEnPage } from '../shared/mise-en-page';
import { formuleValide } from '../shared/math';
import { miseEnForme, type MiseEnFormeDeStyle, type StylesDuDocument } from '../shared/styles-texte';
import { symbole } from './symboles';
import { FormatError } from './errors';
import { adresseSûre, assemblerListes, enDocument, fusionnerTextes, imagesIgnorées, type BlocÀPlat } from './listes';
import { ommlEnLatex, ommlEnTexte } from './omml';
import { couleurDrawingML, lireThème, type ThèmeOffice } from './ooxml/couleurs';
import { lireGraphique } from './ooxml/graphique';
import { PaquetOoxml } from './ooxml/paquet';
import { attr, attrNombre, descendants, enfants, estOui, premier } from './xml';

type Noeud = JSONContent;
type Marque = NonNullable<Noeud['marks']>[number];
type EnLigne = Noeud | { type: '__saut' } | { type: '__blocs'; content: Noeud[] };

export interface ImportResult {
  doc: Noeud;
  warnings: string[];
}

const INVALIDE = "Ce fichier n'est pas un document Word valide.";
const ENDOMMAGÉ = 'Ce document Word est endommagé : son contenu est illisible.';
const EMU_PAR_PIXEL = 9525;
const MM_PAR_TWIP = 25.4 / 1440;
const SURLIGNAGES: Record<string, string> = {
  yellow: '#FFFF00', green: '#00FF00', cyan: '#00FFFF', magenta: '#FF00FF', blue: '#0000FF', red: '#FF0000', darkBlue: '#000080', darkCyan: '#008080',
  darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#C0C0C0', black: '#000000', white: '#FFFFFF',
};
const NUMÉROTATIONS: Record<string, string> = { decimal: '1', lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' };
const DESSIN_DES_PUCES: Record<string, string> = { '–': 'tiret', '-': 'tiret', '—': 'tiret', '✓': 'coche', '✔': 'coche', '\uf0fc': 'coche', '→': 'fleche', '➔': 'fleche', '\uf0e0': 'fleche', '\uf0d8': 'fleche', '➢': 'fleche', '◦': 'cercle', o: 'cercle', '▪': 'carre', '\uf0a7': 'carre', '■': 'carre' };
const DESSINÉS = new Set(['footnote text', 'endnote text', 'header', 'footer', 'list paragraph', 'normal', 'paragraphe de liste', 'body text', 'default']);
/** Les styles d'origine de Word qui ont leur équivalent ici. */
const ÉQUIVALENTS: Record<string, string> = { title: 'titre', titre: 'titre', subtitle: 'soustitre', 'sous-titre': 'soustitre', 'no spacing': 'sansinterligne', 'sans interligne': 'sansinterligne', caption: 'legende', légende: 'legende' };
const CITATIONS = new Set(['quote', 'intense quote', 'citation', 'citation intense', 'block text']);

interface Style { nom: string; type: string; baséSur?: string; rPr?: Element; pPr?: Element; élément: Element }
interface NiveauDeListe { format: string; signe: string; début: number }

interface Contexte {
  paquet: PaquetOoxml;
  chemin: string;
  thème: ThèmeOffice;
  styles: Map<string, Style>;
  parDéfaut: string | null;
  /** Mise en forme du texte ordinaire, une fois tous les défauts réunis. */
  normal: MiseEnFormeDeStyle;
  retenus: Map<string, string>;
  niveauDeListe: (numId: string, niveau: number) => NiveauDeListe;
  notes: Record<'footnoteReference' | 'endnoteReference', Map<string, string>>;
  commentaires: Map<string, Commentaire>;
  cités: Set<string>;
  ouverts: Set<string>;
  liens: (string | null)[];
  /** Les repères auxquels mènent des liens du document. */
  ancres: Set<string>;
  imagesIgnorées: number;
  largeurUtile: number;
  objets: boolean;
  tournées?: boolean;
  /** Combien de tableaux, l'un dans l'autre, on est en train de lire. */
  profondeur: number;
}

// ---------- Styles ----------

const val = (e: Element | undefined, ...noms: string[]): string | null => attr(premier(e, ...noms), 'val');
const pt = (twips: number): number => Math.round((twips / 20) * 10) / 10;
const mm = (twips: number): number => Math.round(twips * MM_PAR_TWIP * 10) / 10;

function police(rPr: Element | undefined, thème: ThèmeOffice): string | undefined {
  const f = premier(rPr, 'rFonts');
  const duThème = attr(f, 'asciiTheme') ?? attr(f, 'hAnsiTheme');
  if (duThème) return duThème.startsWith('major') ? thème.policeTitres : thème.policeTexte;
  return attr(f, 'ascii') ?? attr(f, 'hAnsi') ?? undefined;
}

const couleurDe = (e: Element | undefined): string | undefined => {
  const v = attr(e, 'val');
  return v && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toUpperCase()}` : undefined;
};

/** Ce que des propriétés de texte et de paragraphe changent, dans nos unités. */
function lireMiseEnForme(rPr: Element | undefined, pPr: Element | undefined, thème: ThèmeOffice): MiseEnFormeDeStyle {
  const f: MiseEnFormeDeStyle = {};
  const nom = police(rPr, thème);
  if (nom) f.police = nom;
  const taille = attrNombre(premier(rPr, 'sz'), 'val');
  if (taille) f.taille = taille / 2;
  const couleur = premier(rPr, 'color');
  if (couleur) f.couleur = couleurDe(couleur) ?? '#000000';
  for (const [balise, clé] of [['b', 'gras'], ['i', 'italique'], ['u', 'souligne'], ['caps', 'majuscules']] as const) {
    const e = premier(rPr, balise);
    if (e) f[clé] = estOui(e);
  }
  const alignement = alignementDe(pPr);
  if (alignement) f.alignement = alignement as MiseEnFormeDeStyle['alignement'];
  const espace = premier(pPr, 'spacing');
  const avant = attrNombre(espace, 'before');
  const apres = attrNombre(espace, 'after');
  if (avant !== undefined) f.avant = pt(avant);
  if (apres !== undefined) f.apres = pt(apres);
  const interligne = interligneDe(espace, f.taille);
  if (interligne) f.interligne = interligne;
  const retrait = premier(pPr, 'ind');
  const gauche = attrNombre(retrait, 'left') ?? attrNombre(retrait, 'start');
  if (gauche !== undefined) f.retrait = Math.max(0, mm(gauche));
  const premiere = attrNombre(retrait, 'firstLine') ?? -(attrNombre(retrait, 'hanging') ?? 0);
  if (premiere) f.premiere = mm(premiere);
  return f;
}

function alignementDe(pPr: Element | undefined): string | null {
  const jc = val(pPr, 'jc');
  return jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : jc === 'left' || jc === 'start' ? 'left' : null;
}

/** L'interligne en nombre de lignes ; une hauteur exacte est rapportée à la taille du texte. */
function interligneDe(espace: Element | undefined, taille = 11): number | undefined {
  const ligne = attrNombre(espace, 'line');
  if (!ligne || ligne < 0) return undefined;
  const règle = attr(espace, 'lineRule') ?? 'auto';
  if (règle === 'auto') return Math.round((ligne / 240) * 100) / 100;
  return règle === 'exact' ? Math.round((ligne / 20 / (taille * 1.2)) * 100) / 100 : undefined;
}

/** La chaîne « basé sur » d'un style, du plus général au plus précis. */
function lignée(id: string | null | undefined, styles: Map<string, Style>): Style[] {
  const chaîne: Style[] = [];
  let courant = id ? styles.get(id) : undefined;
  while (courant && chaîne.length < 12 && !chaîne.includes(courant)) {
    chaîne.unshift(courant);
    courant = courant.baséSur ? styles.get(courant.baséSur) : undefined;
  }
  return chaîne;
}

const résolu = (id: string | null | undefined, ctx: Pick<Contexte, 'styles' | 'thème'>): MiseEnFormeDeStyle => Object.assign({}, ...lignée(id, ctx.styles).map((s) => lireMiseEnForme(s.rPr, s.pPr, ctx.thème)));

/** Un titre se reconnaît au nom de son style (« heading 1 »), y compris à travers les styles dérivés. */
function niveauDeTitre(id: string | null, pPr: Element | undefined, styles: Map<string, Style>): number | null {
  if (id && !styles.has(id)) {
    const direct = /^(?:heading|titre) ?([1-6])$/i.exec(id);
    if (direct) return Number(direct[1]);
  }
  for (const s of lignée(id, styles).reverse()) {
    const trouvé = /^(?:heading|titre) ?([1-6])$/.exec(s.nom);
    if (trouvé) return Number(trouvé[1]);
    const plan = attrNombre(premier(s.pPr, 'outlineLvl'), 'val');
    if (plan !== undefined && plan < 6) return plan + 1;
  }
  const plan = attrNombre(premier(pPr, 'outlineLvl'), 'val');
  return plan !== undefined && plan < 6 ? plan + 1 : null;
}

/** Le style du document qui correspond à un style de Word : un style d'origine, ou un style personnel repris avec son nom. */
function styleRetenu(id: string | null, ctx: Contexte): string | null {
  if (!id || id === ctx.parDéfaut) return null;
  const connu = ctx.retenus.get(id);
  if (connu !== undefined) return connu || null;
  const style = ctx.styles.get(id);
  let retenu = '';
  if (style && style.type === 'paragraph') {
    if (ÉQUIVALENTS[style.nom]) retenu = ÉQUIVALENTS[style.nom];
    else if (!DESSINÉS.has(style.nom) && !CITATIONS.has(style.nom) && !/^(toc|index|list|tm|table)\b/.test(style.nom)) retenu = id.replace(/^TTO_/, '').replace(/[^\w-]/g, '').slice(0, 60) || `style${ctx.retenus.size}`;
  }
  ctx.retenus.set(id, retenu);
  return retenu || null;
}

function lireStyles(paquet: PaquetOoxml, chemin: string | null, thème: ThèmeOffice): Pick<Contexte, 'styles' | 'parDéfaut' | 'normal'> {
  const racine = chemin ? paquet.racine(chemin) : null;
  const styles = new Map<string, Style>();
  let parDéfaut: string | null = null;
  for (const s of enfants(racine, 'style')) {
    const id = attr(s, 'styleId');
    if (!id) continue;
    const type = attr(s, 'type') ?? 'paragraph';
    styles.set(id, { nom: (val(s, 'name') ?? '').toLowerCase(), type, baséSur: val(s, 'basedOn') ?? undefined, rPr: premier(s, 'rPr'), pPr: premier(s, 'pPr'), élément: s });
    if (type === 'paragraph' && ['1', 'true', 'on'].includes(attr(s, 'default') ?? '')) parDéfaut = id;
  }
  const défauts = premier(racine, 'docDefaults');
  // Sans rien d'écrit, Word prend du Times New Roman en 10 points, sur une ligne, sans espace.
  const base: MiseEnFormeDeStyle = racine ? { police: 'Times New Roman', taille: 10, interligne: 1, apres: 0, avant: 0 } : {};
  const normal = { ...base, ...lireMiseEnForme(premier(défauts, 'rPrDefault', 'rPr'), premier(défauts, 'pPrDefault', 'pPr'), thème), ...résolu(parDéfaut, { styles, thème }) };
  return { styles, parDéfaut, normal };
}

/** Les styles à inscrire dans le document : le texte normal, les titres, et ceux que ses paragraphes emploient. */
function stylesDuDocument(ctx: Contexte): StylesDuDocument | null {
  if (!ctx.styles.size) return null;
  const sortie: StylesDuDocument = {};
  const inscrire = (id: string, mise: MiseEnFormeDeStyle, nom?: string) => {
    const complet: MiseEnFormeDeStyle = { ...mise };
    if (id !== 'normal') {
      const origine = miseEnForme(id, {});
      // Notre style d'origine ne doit rien ajouter à celui du fichier : on écrit ce que Word laisse à sa valeur normale.
      for (const clé of Object.keys({ ...origine, ...ctx.normal }) as (keyof MiseEnFormeDeStyle)[]) if (complet[clé] === undefined && origine[clé] !== undefined) Object.assign(complet, { [clé]: ctx.normal[clé] ?? ({ gras: false, italique: false, couleur: '#000000', retrait: 0 } as MiseEnFormeDeStyle)[clé] });
      for (const clé of ['avant', 'apres', 'interligne'] as const) complet[clé] ??= ctx.normal[clé];
    }
    if (nom) complet.nom = nom;
    for (const clé of Object.keys(complet) as (keyof MiseEnFormeDeStyle)[]) if (complet[clé] === undefined) delete complet[clé];
    sortie[id] = complet;
  };
  inscrire('normal', ctx.normal);
  for (const [id, s] of ctx.styles) {
    const n = /^(?:heading|titre) ?([1-6])$/.exec(s.nom)?.[1];
    if (n && s.type === 'paragraph') inscrire(`titre${n}`, résolu(id, ctx));
  }
  for (const [id, retenu] of ctx.retenus) if (retenu) inscrire(retenu, résolu(id, ctx), Object.values(ÉQUIVALENTS).includes(retenu) ? undefined : (val(ctx.styles.get(id)!.élément, 'name') ?? retenu));
  return sortie;
}

// ---------- Listes ----------

function lireNumérotation(racine: Element | null): Contexte['niveauDeListe'] {
  const abstraites = new Map<string, Map<number, NiveauDeListe>>();
  const numéros = new Map<string, { abstraite: string; surcharges: Map<number, number> }>();
  const lireNiveau = (l: Element): NiveauDeListe => ({ format: val(l, 'numFmt') ?? 'decimal', signe: val(l, 'lvlText') ?? '', début: Number(val(l, 'start') ?? 1) });
  for (const a of enfants(racine, 'abstractNum')) abstraites.set(attr(a, 'abstractNumId') ?? '', new Map(enfants(a, 'lvl').map((l) => [Number(attr(l, 'ilvl')), lireNiveau(l)])));
  for (const n of enfants(racine, 'num')) {
    numéros.set(attr(n, 'numId') ?? '', {
      abstraite: val(n, 'abstractNumId') ?? '',
      surcharges: new Map(enfants(n, 'lvlOverride').flatMap((o) => { const d = attrNombre(premier(o, 'startOverride'), 'val'); return d === undefined ? [] : [[Number(attr(o, 'ilvl')), d] as [number, number]]; })),
    });
  }
  return (numId, niveau) => {
    const n = numéros.get(numId);
    const trouvé = abstraites.get(n?.abstraite ?? '')?.get(niveau) ?? { format: 'bullet', signe: '', début: 1 };
    return { ...trouvé, début: n?.surcharges.get(niveau) ?? trouvé.début };
  };
}

function numérotationDuStyle(id: string | null, styles: Map<string, Style>): { numId: string; niveau: number } | null {
  for (const s of lignée(id, styles).reverse()) {
    const numId = val(s.pPr, 'numPr', 'numId');
    if (numId) return { numId, niveau: Number(val(s.pPr, 'numPr', 'ilvl')) || 0 };
  }
  return null;
}

// ---------- Texte ----------

/** Les marques d'un morceau de texte : ce qu'il change par rapport au style de son paragraphe. */
function lireMarques(rPr: Element | undefined, ctx: Contexte, base: MiseEnFormeDeStyle, dansLien: boolean): Marque[] {
  if (!rPr) return [];
  const deCaractère = val(rPr, 'rStyle');
  const couches = [...lignée(deCaractère, ctx.styles).map((s) => s.rPr), rPr];
  const f: MiseEnFormeDeStyle = Object.assign({}, ...couches.map((c) => lireMiseEnForme(c, undefined, ctx.thème)));
  const dernier = (nom: string) => couches.map((c) => premier(c, nom)).filter(Boolean).pop();
  const nomDeStyle = (deCaractère ?? '').toLowerCase();
  const marques: Marque[] = [];
  if ((f.gras || (f.gras === undefined && nomDeStyle === 'strong')) && !base.gras) marques.push({ type: 'bold' });
  if ((f.italique || (f.italique === undefined && nomDeStyle === 'emphasis')) && !base.italique) marques.push({ type: 'italic' });
  if (f.souligne && !dansLien && !base.souligne) {
    const forme = { double: 'double', dotted: 'dotted', dash: 'dashed', dashLong: 'dashed', wave: 'wavy' }[attr(dernier('u'), 'val') ?? ''];
    marques.push(forme ? { type: 'underline', attrs: { forme } } : { type: 'underline' });
  }
  if (estOui(dernier('strike')) || estOui(dernier('dstrike'))) marques.push({ type: 'strike' });
  // LibreOffice écrit certains exposants en décalant la ligne, avec un texte plus petit.
  const décalage = attrNombre(dernier('position'), 'val') ?? 0;
  const position = attr(dernier('vertAlign'), 'val') ?? (décalage > 0 ? 'superscript' : décalage < 0 ? 'subscript' : null);
  if (position === 'superscript' || position === 'subscript') marques.push({ type: position });
  const fond = attr(dernier('shd'), 'fill');
  const surlignage = SURLIGNAGES[attr(dernier('highlight'), 'val') ?? ''] ?? (/^[0-9a-f]{6}$/i.test(fond ?? '') && fond!.toUpperCase() !== 'FFFFFF' ? `#${fond!.toUpperCase()}` : undefined);
  if (surlignage) marques.push({ type: 'highlight', attrs: { color: surlignage } });
  const attrs: Record<string, unknown> = {};
  if (f.couleur && !dansLien && f.couleur !== (base.couleur ?? '#000000')) attrs.color = f.couleur;
  if (f.police && f.police !== base.police) attrs.fontFamily = f.police;
  if (f.taille && f.taille !== base.taille && !décalage) attrs.fontSize = `${f.taille}pt`;
  if (f.majuscules && !base.majuscules) attrs.casse = 'majuscules';
  else if (estOui(dernier('smallCaps'))) attrs.casse = 'petites-capitales';
  const espacement = attrNombre(dernier('spacing'), 'val');
  if (espacement) attrs.espacement = pt(espacement);
  if (Object.keys(attrs).length) marques.push({ type: 'textStyle', attrs });
  return marques;
}

function fusionnerMarques(a: Marque[], b: Marque[]): Marque[] {
  const vus = new Set<string>();
  const clé = (m: Marque) => (m.type === 'commentaire' ? `c${m.attrs?.id}` : m.type);
  return [...a, ...b].filter((m) => !vus.has(clé(m)) && vus.add(clé(m)));
}

function habillageDe(ancre: Element | undefined, largeurUtile: number): string | null {
  if (!ancre || ancre.localName !== 'anchor') return null;
  if (premier(ancre, 'wrapTopAndBottom') || premier(ancre, 'wrapNone')) return 'centre';
  const horizontal = premier(ancre, 'positionH');
  const aligné = premier(horizontal, 'align')?.textContent?.trim();
  if (aligné === 'right' || aligné === 'outside') return 'droite';
  if (aligné === 'left' || aligné === 'inside') return 'gauche';
  if (aligné === 'center') return 'centre';
  const décalage = Number(premier(horizontal, 'posOffset')?.textContent ?? 0) / EMU_PAR_PIXEL;
  const largeur = (attrNombre(premier(ancre, 'extent'), 'cx') ?? 0) / EMU_PAR_PIXEL;
  return décalage + largeur / 2 > largeurUtile / 2 ? 'droite' : 'gauche';
}

/** Une forme seule (flèche, bulle, étoile…) avec au plus un petit texte ; les rectangles à texte restent des zones de texte. */
function lireForme(dessin: Element, ctx: Contexte): FormeDeTexte | null {
  const [forme, autre] = descendants(dessin, 'wsp');
  const id = attr(premier(forme, 'spPr', 'prstGeom'), 'prst') ?? '';
  if (!forme || autre || !formeConnue(id)) return null;
  const contenu = premier(forme, 'txbx', 'txbxContent');
  const texte = contenu ? descendants(contenu, 'p').map((p) => descendants(p, 't').map((t) => t.textContent ?? '').join('')).join('\n').trim() : '';
  if (texte && (id === 'rect' || texte.length > 300 || ['tbl', 'drawing', 'pict', 'numPr'].some((n) => descendants(contenu, n).length))) return null;
  const [props, style] = [premier(forme, 'spPr'), premier(forme, 'style')];
  const teinte = (source: Element | undefined, renvoi: string): string | null => {
    if (premier(source, 'noFill')) return null;
    const direct = couleurDrawingML(premier(source, 'solidFill') ?? descendants(premier(source, 'gradFill'), 'gs')[0], ctx.thème)?.hex;
    const r = premier(style, renvoi);
    return direct ?? (r && attr(r, 'idx') !== '0' ? (couleurDrawingML(r, ctx.thème)?.hex ?? null) : null);
  };
  const cadre = premier(props, 'xfrm');
  if (attrNombre(cadre, 'rot')) ctx.tournées = true;
  const police = contenu && descendants(contenu, 'rPr')[0];
  const encre = attr(premier(police ?? undefined, 'color'), 'val');
  const épaisseur = attrNombre(premier(props, 'ln'), 'w');
  const bout = (nom: string): boolean => { const t = attr(premier(props, 'ln', nom), 'type'); return !!t && t !== 'none'; };
  return nettoyerForme({
    bouts: bout('headEnd') ? (bout('tailEnd') ? 'deux' : 'debut') : bout('tailEnd') ? 'fin' : undefined,
    id: id === 'line' && (attr(cadre, 'flipV') === '1') !== (attr(cadre, 'flipH') === '1') ? 'lineInv' : id,
    adj: enfants(premier(props, 'prstGeom', 'avLst'), 'gd').map((g) => Number(/^val\s+(-?[\d.]+)/.exec(attr(g, 'fmla') ?? '')?.[1] ?? NaN)),
    fond: teinte(props, 'fillRef'), trait: teinte(premier(props, 'ln'), 'lnRef'), epaisseur: épaisseur ? épaisseur / EMU_PAR_PIXEL : 1,
    texte, encre: encre && /^[0-9a-f]{6}$/i.test(encre) ? `#${encre}` : (couleurDrawingML(premier(style, 'fontRef'), ctx.thème)?.hex ?? '#1d2330'), taille: (attrNombre(premier(police ?? undefined, 'sz'), 'val') ?? 22) / 2,
  });
}

function lireDessin(dessin: Element, ctx: Contexte): EnLigne[] {
  const cadre = enfants(dessin)[0];
  const zones = descendants(dessin, 'txbxContent');
  const étendue = premier(cadre, 'extent');
  const largeur = Math.round((attrNombre(étendue, 'cx') ?? 0) / EMU_PAR_PIXEL);
  const hauteur = Math.round((attrNombre(étendue, 'cy') ?? 0) / EMU_PAR_PIXEL);
  const dessinée = lireForme(dessin, ctx);
  if (dessinée) {
    const { width, height } = tailleDeForme(dessinée, largeur || 96, hauteur || 1);
    const attrs = { width, height, forme: dessinée };
    const place = habillageDe(cadre, ctx.largeurUtile);
    return [{ type: 'image', attrs: { src: dessinDImage(attrs), alt: attr(premier(cadre, 'docPr'), 'descr') ?? '', ...attrs, ...(place ? { habillage: place } : {}) } }];
  }
  if (zones.length) {
    const forme = descendants(dessin, 'spPr')[0];
    const fond = couleurDrawingML(premier(forme, 'solidFill'), ctx.thème)?.hex;
    const trait = premier(forme, 'ln');
    const bordure = trait && !premier(trait, 'noFill') ? (couleurDrawingML(premier(trait, 'solidFill'), ctx.thème)?.hex ?? '#555555') : null;
    return zones.flatMap((z) => {
      const contenu = lireBlocs(z, ctx);
      if (!contenu.some((b) => b.content?.length || b.type !== 'paragraph')) return [];
      const part = largeur ? Math.min(100, Math.max(10, Math.round((largeur / ctx.largeurUtile) * 100))) : null;
      return [{ type: '__blocs' as const, content: [{ type: 'zoneTexte', attrs: { habillage: part && part > 85 ? null : habillageDe(cadre, ctx.largeurUtile), largeur: part, fond: fond ?? null, bordure }, content: contenu }] }];
    });
  }
  const image = descendants(dessin, 'blip')[0];
  const lienDuGraphique = ctx.paquet.relations(ctx.chemin).get(attr(descendants(dessin, 'chart')[0], 'id') ?? '');
  const lu = lienDuGraphique && !lienDuGraphique.externe ? lireGraphique(ctx.paquet.racine(lienDuGraphique.cible), ctx.thème) : null;
  const graphique = lu && nettoyerGraphique(lu.graphique);
  if (graphique) {
    const [width, height] = [largeur || 480, hauteur || 288];
    const place = habillageDe(cadre, ctx.largeurUtile);
    return [{ type: 'image', attrs: { src: dessinDImage({ graphique, width, height }), alt: attr(premier(cadre, 'docPr'), 'descr') || graphique.titre || '', width, height, ...(place ? { habillage: place } : {}), graphique } }];
  }
  if (!image) {
    if (descendants(dessin, 'chart').length || descendants(dessin, 'wsp').length || descendants(dessin, 'relIds').length) ctx.objets = true;
    return [];
  }
  const relation = ctx.paquet.relations(ctx.chemin).get(attr(image, 'embed') ?? '');
  const src = relation && !relation.externe ? ctx.paquet.image(relation.cible) : null;
  if (!src) {
    ctx.imagesIgnorées++;
    return [];
  }
  const habillage = habillageDe(cadre, ctx.largeurUtile);
  return [{ type: 'image', attrs: { src, alt: attr(premier(cadre, 'docPr'), 'descr') ?? '', ...(largeur ? { width: largeur } : {}), ...(hauteur ? { height: hauteur } : {}), ...(habillage ? { habillage } : {}) } }];
}

/** Une image à l'ancienne (VML), telle que l'écrivent encore certains logiciels. */
function lireVml(pict: Element, ctx: Contexte): EnLigne[] {
  const zone = descendants(pict, 'txbxContent')[0];
  if (zone) return [{ type: '__blocs', content: [{ type: 'zoneTexte', attrs: { habillage: null, largeur: null, fond: null, bordure: '#555555' }, content: lireBlocs(zone, ctx) }] }];
  const données = descendants(pict, 'imagedata')[0];
  if (!données) return [];
  const relation = ctx.paquet.relations(ctx.chemin).get(attr(données, 'id') ?? '');
  const src = relation && !relation.externe ? ctx.paquet.image(relation.cible) : null;
  if (!src) {
    ctx.imagesIgnorées++;
    return [];
  }
  const style = attr(données.parentElement, 'style') ?? '';
  const côté = (nom: string) => { const m = new RegExp(`(?:^|;)\\s*${nom}:([\\d.]+)(pt|in|px)`).exec(style); return m ? Math.round(Number(m[1]) * (m[2] === 'pt' ? 4 / 3 : m[2] === 'in' ? 96 : 1)) : undefined; };
  const [width, height] = [côté('width'), côté('height')];
  return [{ type: 'image', attrs: { src, alt: '', ...(width ? { width } : {}), ...(height ? { height } : {}) } }];
}

interface Champ { instruction: string; phase: 'instruction' | 'résultat' }

/** Où mène un champ de lien ou de renvoi ; undefined si ce n'en est pas un. */
function adresseDuChamp(instruction: string): string | undefined {
  if (/^\s*HYPERLINK/i.test(instruction)) {
    const interne = /\\l\s+"([^"]+)"/i.exec(instruction)?.[1];
    return /HYPERLINK\s+(?:\\[a-km-z]\s+)*"([^"]+)"/i.exec(instruction)?.[1] ?? (interne ? `#${interne}` : '');
  }
  const renvoi = /^\s*(?:PAGE|NOTE)?REF\s+([^\s\\]+).*\\h/i.exec(instruction)?.[1];
  return renvoi && `#${renvoi}`;
}
/** Les repères que le document utilise vraiment : Word en pose partout pour lui-même. */
const ancresVisées = (corps: Element): Set<string> => new Set([
  ...descendants(corps, 'hyperlink').map((h) => attr(h, 'anchor') ?? ''),
  ...descendants(corps, 'instrText').map((i) => adresseDuChamp(i.textContent ?? '')?.slice(1) ?? ''),
].filter((a) => a && !a.startsWith('_Toc')));

function lireExécution(course: Element, ctx: Contexte, héritées: Marque[], base: MiseEnFormeDeStyle, champs: Champ[]): EnLigne[] {
  const lien = ctx.liens[ctx.liens.length - 1];
  const dansLien = !!lien || héritées.some((m) => m.type === 'link');
  const propres = lireMarques(premier(course, 'rPr'), ctx, base, dansLien);
  const commentaires: Marque[] = [...ctx.ouverts].map((id) => ({ type: 'commentaire', attrs: { id: `c${id}` } }));
  const marques = fusionnerMarques([...héritées, ...(lien ? [{ type: 'link', attrs: { href: lien } }] : []), ...commentaires], propres);
  if (estOui(premier(course, 'rPr', 'vanish'))) return [];
  const sortie: EnLigne[] = [];
  const texte = (t: string) => {
    if (t) sortie.push({ type: 'text', text: t, ...(marques.length ? { marks: marques } : {}) });
  };
  for (const c of enfants(course)) {
    const champ = champs[champs.length - 1];
    switch (c.localName) {
      case 't': case 'delText': texte((c.textContent ?? '').replace(/[\uf020-\uf0ff]/g, (x) => symbole(attr(premier(course, 'rPr', 'rFonts'), 'ascii'), x.charCodeAt(0)))); break;
      case 'tab': case 'ptab': texte('\t'); break;
      case 'noBreakHyphen': texte('‑'); break;
      case 'softHyphen': texte('\u00ad'); break;
      case 'sym': texte(symbole(attr(c, 'font'), parseInt(attr(c, 'char') ?? '', 16) || 0)); break;
      case 'cr': sortie.push({ type: 'hardBreak' }); break;
      case 'br': sortie.push(attr(c, 'type') === 'page' ? { type: '__saut' } : { type: 'hardBreak' }); break;
      case 'fldChar': {
        const type = attr(c, 'fldCharType');
        if (type === 'begin') champs.push({ instruction: '', phase: 'instruction' });
        else if (type === 'separate' && champ) {
          champ.phase = 'résultat';
          const href = adresseDuChamp(champ.instruction);
          if (href !== undefined) ctx.liens.push(adresseSûre(href) ? href : null);
        } else if (type === 'end') {
          if (champ?.phase === 'résultat' && adresseDuChamp(champ.instruction) !== undefined) ctx.liens.pop();
          champs.pop();
        }
        break;
      }
      case 'instrText': if (champ) champ.instruction += c.textContent ?? ''; break;
      case 'footnoteReference': case 'endnoteReference': {
        const note = ctx.notes[c.localName].get(attr(c, 'id') ?? '');
        if (note !== undefined) sortie.push({ type: 'note', attrs: { texte: note } });
        break;
      }
      case 'drawing': sortie.push(...lireDessin(c, ctx)); break;
      case 'pict': case 'object': sortie.push(...lireVml(c, ctx)); break;
      case 'AlternateContent': {
        const choix = premier(c, 'Choice');
        const dessin = descendants(choix, 'drawing')[0];
        const repli = descendants(premier(c, 'Fallback'), 'pict')[0];
        if (dessin) sortie.push(...lireDessin(dessin, ctx));
        else if (repli) sortie.push(...lireVml(repli, ctx));
        break;
      }
    }
  }
  return sortie;
}

/** Une formule Word en nœud de formule ; si KaTeX ne la comprend pas, son texte brut, pour ne rien perdre. */
function formuleImportée(formule: Element, bloc: boolean): EnLigne[] {
  const latex = ommlEnLatex(formule);
  if (latex && formuleValide(latex)) return [{ type: bloc ? 'mathBlock' : 'mathInline', attrs: { latex } }];
  const texte = ommlEnTexte(formule);
  return texte ? [{ type: 'text', text: texte }] : [];
}

function lireEnLigne(parent: Element, ctx: Contexte, héritées: Marque[], base: MiseEnFormeDeStyle, champs: Champ[] = []): EnLigne[] {
  const sortie: EnLigne[] = [];
  const révision = (c: Element, type: 'insertion' | 'suppression'): Marque[] => [...héritées, { type, attrs: { auteur: attr(c, 'author') ?? '', date: attr(c, 'date') ?? '' } }];
  for (const c of enfants(parent)) {
    switch (c.localName) {
      case 'r': sortie.push(...lireExécution(c, ctx, héritées, base, champs)); break;
      case 'hyperlink': {
        const relation = ctx.paquet.relations(ctx.chemin).get(attr(c, 'id') ?? '');
        const interne = attr(c, 'anchor');
        const href = relation?.externe ? relation.cible : interne ? `#${interne}` : undefined;
        sortie.push(...lireEnLigne(c, ctx, adresseSûre(href) ? [...héritées, { type: 'link', attrs: { href } }] : héritées, base, champs));
        break;
      }
      case 'oMath': sortie.push(...formuleImportée(c, false)); break;
      // Une formule seule sur sa ligne : Word l'entoure d'un « oMathPara ».
      case 'oMathPara': for (const f of enfants(c, 'oMath')) sortie.push(...formuleImportée(f, true)); break;
      case 'ins': case 'moveTo': sortie.push(...lireEnLigne(c, ctx, révision(c, 'insertion'), base, champs)); break;
      case 'del': case 'moveFrom': sortie.push(...lireEnLigne(c, ctx, révision(c, 'suppression'), base, champs)); break;
      case 'commentRangeStart': ouvrirCommentaire(c, ctx); break;
      case 'commentRangeEnd': ctx.ouverts.delete(attr(c, 'id') ?? ''); break;
      case 'fldSimple': case 'smartTag': case 'sdt': case 'sdtContent': case 'customXml': case 'dir': case 'bdo': sortie.push(...lireEnLigne(c, ctx, héritées, base, champs)); break;
    }
  }
  return sortie;
}

function ouvrirCommentaire(e: Element, ctx: Contexte): void {
  const id = attr(e, 'id') ?? '';
  if (!ctx.commentaires.has(id)) return;
  ctx.ouverts.add(id);
  ctx.cités.add(id);
}

// ---------- Blocs ----------

function bordureDe(pPr: Element | undefined): string | null {
  const b = premier(pPr, 'pBdr');
  const côté = (nom: string) => { const e = premier(b, nom); return !!e && !['nil', 'none'].includes(attr(e, 'val') ?? 'none'); };
  if (!b) return null;
  if (côté('top') && côté('bottom')) return 'cadre';
  return côté('bottom') ? 'bas' : côté('top') ? 'haut' : côté('left') ? 'gauche' : null;
}

interface Drapeaux { citation?: boolean; tâche?: boolean | null; titreDeSommaire?: string }

function lireParagraphe(p: Element, ctx: Contexte): { élément: BlocÀPlat; drapeaux: Drapeaux } {
  const pPr = premier(p, 'pPr');
  const styleId = val(pPr, 'pStyle');
  const nomDuStyle = ctx.styles.get(styleId ?? '')?.nom ?? '';
  const niveauTitre = niveauDeTitre(styleId, pPr, ctx.styles);
  const duStyle: MiseEnFormeDeStyle = { ...ctx.normal, ...résolu(styleId, ctx) };
  const directe = lireMiseEnForme(undefined, pPr, ctx.thème);
  const retenu = niveauTitre ? null : styleRetenu(styleId, ctx);

  // La numérotation écrite dans le paragraphe l'emporte (« 0 » veut dire : pas de liste) ; sinon celle de son style.
  const numPr = premier(pPr, 'numPr');
  const écrite = val(numPr, 'numId');
  const héritée = écrite === null ? numérotationDuStyle(styleId, ctx.styles) : null;
  const numId = écrite ?? héritée?.numId ?? null;
  const niveau = écrite !== null ? Number(val(numPr, 'ilvl')) || 0 : (héritée?.niveau ?? 0);
  const enListe = !!numId && numId !== '0' && !niveauTitre;

  const attrs: Record<string, unknown> = {};
  if (retenu) attrs.style = retenu;
  // Un style qu'on ne reprend pas laisse quand même sa mise en forme au paragraphe.
  const effective: MiseEnFormeDeStyle = retenu || niveauTitre ? directe : { ...Object.fromEntries(Object.entries(duStyle).filter(([clé, v]) => ctx.normal[clé as keyof MiseEnFormeDeStyle] !== v)), ...directe };
  const référence = retenu || niveauTitre ? duStyle : ctx.normal;
  if (effective.alignement && effective.alignement !== (référence.alignement ?? 'left')) attrs.textAlign = effective.alignement;
  if (effective.interligne && Math.abs(effective.interligne - (référence.interligne ?? 1)) > 0.01) attrs.lineHeight = String(effective.interligne);
  if (effective.avant !== undefined && effective.avant !== (référence.avant ?? 0)) attrs.avant = effective.avant;
  if (effective.apres !== undefined && effective.apres !== (référence.apres ?? 0)) attrs.apres = effective.apres;
  const ind = premier(pPr, 'ind');
  if (!enListe && !CITATIONS.has(nomDuStyle)) {
    if (effective.retrait !== undefined && effective.retrait !== (référence.retrait ?? 0)) attrs.retrait = effective.retrait;
    if (effective.premiere !== undefined && effective.premiere !== (référence.premiere ?? 0)) attrs.premiere = effective.premiere;
    const droit = attrNombre(ind, 'right') ?? attrNombre(ind, 'end');
    if (droit) attrs.retraitDroit = mm(droit);
  }
  const ancre = ctx.ancres.size ? descendants(p, 'bookmarkStart').map((b) => attr(b, 'name') ?? '').find((a) => ctx.ancres.has(a)) : undefined;
  if (nomDAncre(ancre)) attrs.ancre = ancre;
  const fond = attr(premier(pPr, 'shd'), 'fill');
  if (/^[0-9a-f]{6}$/i.test(fond ?? '') && fond!.toUpperCase() !== 'FFFFFF') attrs.fond = `#${fond!.toLowerCase()}`;
  const bordure = bordureDe(pPr);
  if (bordure && !CITATIONS.has(nomDuStyle)) attrs.bordure = bordure;

  const fabriquer = (contenu: Noeud[]): Noeud => {
    const noeud: Noeud = niveauTitre ? { type: 'heading', attrs: { level: niveauTitre, ...attrs } } : { type: 'paragraph' };
    if (!niveauTitre && Object.keys(attrs).length) noeud.attrs = { ...attrs };
    if (contenu.length) noeud.content = contenu;
    return noeud;
  };
  // La mise en forme de texte à laquelle se compare chaque morceau : celle du style si on le garde, sinon celle du texte normal.
  const base = retenu || niveauTitre || CITATIONS.has(nomDuStyle) ? duStyle : ctx.normal;
  const stylePerdu: Marque[] = !retenu && !niveauTitre && !CITATIONS.has(nomDuStyle) && styleId ? marquesDuStyle(duStyle, ctx.normal) : [];

  const noeuds: Noeud[] = [];
  if (estOui(premier(pPr, 'pageBreakBefore'))) noeuds.push({ type: 'pageBreak' });
  let courant: Noeud[] = [];
  let coupé = false;
  for (const e of lireEnLigne(p, ctx, [], base)) {
    if (e.type === '__saut' || e.type === 'mathBlock' || e.type === '__blocs') {
      if (courant.length) noeuds.push(fabriquer(fusionnerTextes(courant)));
      courant = [];
      if (e.type === '__blocs') noeuds.push(...((e as { content: Noeud[] }).content));
      else {
        coupé = true;
        noeuds.push(e.type === 'mathBlock' ? (e as Noeud) : { type: 'pageBreak' });
      }
    } else courant.push(stylePerdu.length && e.type === 'text' ? { ...(e as Noeud), marks: fusionnerMarques((e as Noeud).marks ?? [], stylePerdu) } : (e as Noeud));
  }
  if (courant.length || (!coupé && !noeuds.some((n) => n.type === 'zoneTexte'))) noeuds.push(fabriquer(fusionnerTextes(courant)));

  const seul = noeuds.length === 1 && noeuds[0].type === 'paragraph' ? noeuds[0] : null;
  if (enListe && seul) {
    const n = ctx.niveauDeListe(numId, niveau);
    const puces = n.format === 'bullet' || n.format === 'none';
    const dessin = puces ? DESSIN_DES_PUCES[n.signe] : undefined;
    const ordinaire = ['', 'cercle', 'carre'][niveau % 3]; // les puces que la page dessine toute seule à ce niveau
    const listeAttrs = puces ? (dessin && dessin !== ordinaire ? { puce: dessin } : undefined) : NUMÉROTATIONS[n.format] && NUMÉROTATIONS[n.format] !== ['1', 'a', 'i'][niveau % 3] ? { type: NUMÉROTATIONS[n.format] } : undefined;
    return { élément: { kind: 'liste', noeud: seul, clé: numId, niveau, type: puces ? 'puces' : 'numérotée', début: n.début, attrs: listeAttrs }, drapeaux: {} };
  }
  const début = seul?.content?.[0];
  const case_ = début?.type === 'text' ? /^([☐☑☒])\s+/.exec(début.text ?? '') : null;
  if (case_ && seul) {
    début!.text = début!.text!.slice(case_[0].length);
    if (!début!.text) seul.content!.shift();
    if (!seul.content?.length) delete seul.content;
    if (seul.attrs) for (const clé of ['retrait', 'premiere']) delete seul.attrs[clé];
    return { élément: { kind: 'bloc', noeuds }, drapeaux: { tâche: case_[1] !== '☐' } };
  }
  const drapeaux: Drapeaux = {};
  if (CITATIONS.has(nomDuStyle)) drapeaux.citation = true;
  if (/^toc heading$|^en-tête de table des matières$/.test(nomDuStyle) || styleId === 'TOCHeading') drapeaux.titreDeSommaire = p.textContent?.trim() ?? '';
  return { élément: { kind: 'bloc', noeuds }, drapeaux };
}

/** La mise en forme de texte d'un style qu'on ne garde pas, en marques. */
function marquesDuStyle(f: MiseEnFormeDeStyle, normal: MiseEnFormeDeStyle): Marque[] {
  const attrs: Record<string, unknown> = {};
  if (f.couleur && f.couleur !== (normal.couleur ?? '#000000')) attrs.color = f.couleur;
  if (f.police && f.police !== normal.police) attrs.fontFamily = f.police;
  if (f.taille && f.taille !== normal.taille) attrs.fontSize = `${f.taille}pt`;
  return [...(f.gras && !normal.gras ? [{ type: 'bold' }] : []), ...(f.italique && !normal.italique ? [{ type: 'italic' }] : []), ...(Object.keys(attrs).length ? [{ type: 'textStyle', attrs }] : [])];
}

const tracé = (b: Element | undefined): boolean => !!b && !['nil', 'none'].includes(attr(b, 'val') ?? 'none');
const remplissage = (tcPr: Element | undefined): string | null => {
  const f = attr(premier(tcPr, 'shd'), 'fill');
  return /^[0-9a-f]{6}$/i.test(f ?? '') && f!.toUpperCase() !== 'FFFFFF' ? `#${f!.toLowerCase()}` : null;
};

function lireTableau(tbl: Element, ctx: Contexte): Noeud | null {
  // Au-delà de quelques tableaux emboîtés, on ne garde que le texte : des fichiers piégés en contiennent des milliers.
  if (ctx.profondeur >= 6) {
    const texte = (tbl.textContent ?? '').trim();
    return texte ? { type: 'paragraph', content: [{ type: 'text', text: texte }] } : null;
  }
  ctx.profondeur++;
  try {
    return lireRangées(tbl, ctx);
  } finally {
    ctx.profondeur--;
  }
}

function lireRangées(tbl: Element, ctx: Contexte): Noeud | null {
  const tblPr = premier(tbl, 'tblPr');
  const lignéeDuStyle = lignée(val(tblPr, 'tblStyle'), ctx.styles);
  const bords = [...lignéeDuStyle.map((s) => premier(s.élément, 'tblPr', 'tblBorders')), premier(tblPr, 'tblBorders')].filter(Boolean).pop();
  const largeurs = enfants(premier(tbl, 'tblGrid'), 'gridCol').map((g) => Math.round((attrNombre(g, 'w') ?? 0) / 15));
  const conditionnel = (type: string) => lignéeDuStyle.flatMap((s) => enfants(s.élément, 'tblStylePr')).filter((e) => attr(e, 'type') === type).pop();
  const apparence = premier(tblPr, 'tblLook');
  const masque = parseInt(attr(apparence, 'val') ?? '04A0', 16);
  const premièreActive = (attr(apparence, 'firstRow') ?? (masque & 0x20 ? '1' : '0')) === '1';
  const bandesActives = (attr(apparence, 'noHBand') ?? (masque & 0x200 ? '1' : '0')) === '0';
  const styleDEntête = premièreActive ? conditionnel('firstRow') : undefined;
  const fondDEntête = remplissage(premier(styleDEntête, 'tcPr'));
  const marquesDEntête = styleDEntête ? marquesDuStyle(lireMiseEnForme(premier(styleDEntête, 'rPr'), undefined, ctx.thème), {}) : [];
  const fondDeBande = bandesActives ? remplissage(premier(conditionnel('band1Horz'), 'tcPr')) : null;

  const lignes: Noeud[] = [];
  let encadrées = 0;
  let total = 0;
  const ouvertes = new Map<number, Noeud>(); // colonne → cellule qui se prolonge vers le bas
  const rangées = enfants(tbl).flatMap((e) => (e.localName === 'tr' ? [e] : e.localName === 'sdt' || e.localName === 'customXml' ? descendants(e, 'tr') : []));
  rangées.forEach((tr, indice) => {
    const enTête = indice === 0 && (estOui(premier(tr, 'trPr', 'tblHeader')) || (!!fondDEntête && rangées.length > 1));
    const cellules: Noeud[] = [];
    let colonne = attrNombre(premier(tr, 'trPr', 'gridBefore'), 'val') ?? 0;
    for (const tc of enfants(tr).flatMap((e) => (e.localName === 'tc' ? [e] : e.localName === 'sdt' ? descendants(e, 'tc') : []))) {
      const tcPr = premier(tc, 'tcPr');
      const étendue = attrNombre(premier(tcPr, 'gridSpan'), 'val') || 1;
      const fusion = premier(tcPr, 'vMerge');
      const valeurFusion = fusion ? (attr(fusion, 'val') ?? 'continue') : null;
      if (valeurFusion === 'continue' && ouvertes.get(colonne)) {
        const propriétaire = ouvertes.get(colonne)!;
        propriétaire.attrs!.rowspan = Number(propriétaire.attrs!.rowspan) + 1;
        colonne += étendue;
        continue;
      }
      total++;
      const tcBorders = premier(tcPr, 'tcBorders');
      if (enfants(tcBorders).some(tracé)) encadrées++;
      const contenu = lireBlocs(tc, ctx).map((b) => dansCellule(b, enTête ? marquesDEntête : []));
      const connues = largeurs.slice(colonne, colonne + étendue);
      const fond = remplissage(tcPr) ?? (indice === 0 ? fondDEntête : (indice - (premièreActive ? 1 : 0)) % 2 === 0 ? fondDeBande : null);
      const vertical = { center: 'middle', bottom: 'bottom' }[val(tcPr, 'vAlign') ?? ''];
      const cellule: Noeud = {
        type: enTête ? 'tableHeader' : 'tableCell',
        attrs: {
          colspan: étendue, rowspan: 1, ...(connues.length === étendue && connues.every((l) => l > 0) ? { colwidth: connues } : {}),
          ...(fond && !(enTête && fond === '#f2f2f2') ? { fond } : {}), ...(vertical ? { vertical } : {}),
        },
        content: contenu.length ? contenu : [{ type: 'paragraph' }],
      };
      for (let i = 0; i < étendue; i++) {
        if (valeurFusion === 'restart') ouvertes.set(colonne + i, cellule);
        else ouvertes.delete(colonne + i);
      }
      cellules.push(cellule);
      colonne += étendue;
    }
    if (cellules.length) lignes.push({ type: 'tableRow', content: cellules });
  });
  if (!lignes.length) return null;

  const position = premier(tblPr, 'tblpPr');
  if (val(tblPr, 'tblStyle') === 'TTOZone') {
    const cellule = lignes[0].content![0];
    const largeur = attrNombre(premier(tblPr, 'tblW'), 'w') ?? 0;
    const part = Math.min(100, Math.max(10, Math.round((largeur / 15 / ctx.largeurUtile) * 100)));
    const côté = attr(position, 'tblpXSpec');
    return { type: 'zoneTexte', attrs: { habillage: côté === 'left' ? 'gauche' : côté === 'right' ? 'droite' : val(tblPr, 'jc') === 'center' ? 'centre' : null, largeur: largeur ? part : null, fond: cellule.attrs?.fond ?? null, bordure: tracé(premier(bords, 'top')) ? `#${attr(premier(bords, 'top'), 'color') ?? '555555'}` : null }, content: cellule.content };
  }
  const [dedansH, dedansV, dehors] = [tracé(premier(bords, 'insideH')), tracé(premier(bords, 'insideV')), tracé(premier(bords, 'top')) || tracé(premier(bords, 'bottom'))];
  const mode = encadrées * 2 > total || (dedansH && dedansV) ? null : dedansH ? 'lignes' : dehors ? 'exterieures' : 'aucune';
  // Un fichier sans feuille de style ne dit rien de ses bordures : on garde celles de la page.
  return { type: 'table', ...(mode && (bords || ctx.styles.size) ? { attrs: { bordures: mode } } : {}), content: lignes };
}

/** Dans une cellule, nos paragraphes n'ont déjà ni espace avant ni espace après. */
function dansCellule(b: Noeud, marques: Marque[]): Noeud {
  const garnir = (n: Noeud): Noeud => (n.type === 'text' ? (marques.length ? { ...n, marks: fusionnerMarques(n.marks ?? [], marques) } : n) : n.content ? { ...n, content: n.content.map(garnir) } : n);
  const sortie = garnir(b);
  if (sortie.type !== 'paragraph' || !sortie.attrs) return sortie;
  const { avant, apres, ...reste } = sortie.attrs;
  const attrs = { ...reste, ...(avant ? { avant } : {}), ...(apres ? { apres } : {}) };
  const { attrs: _attrs, ...sans } = sortie;
  return Object.keys(attrs).length ? { ...sans, attrs } : sans;
}

const équilibreDesChamps = (e: Element): number => descendants(e, 'fldChar').reduce((n, c) => n + ({ begin: 1, end: -1 }[attr(c, 'fldCharType') ?? ''] ?? 0), 0);

function lireBlocs(conteneur: Element | Element[], ctx: Contexte): Noeud[] {
  const éléments: BlocÀPlat[] = [];
  let titreDeSommaire: string | null = null;
  let profondeurDeSommaire = 0;
  const bloc = (noeuds: Noeud[]) => éléments.push({ kind: 'bloc', noeuds });
  /** Le dernier bloc écrit, s'il est de ce type : les citations et les tâches qui se suivent vont ensemble. */
  const précédent = (type: string): Noeud | null => {
    const e = éléments[éléments.length - 1];
    const n = e?.kind === 'bloc' ? e.noeuds[e.noeuds.length - 1] : null;
    return n?.type === type ? n : null;
  };
  const sommaire = (instruction: string, titre: string | null) => {
    if (titreDeSommaire !== null) éléments.pop(); // le titre fait partie du sommaire
    const niveaux = Number(/\\o\s+"\d-(\d)"/.exec(instruction)?.[1]) || 3;
    const genre = /\\[ca]\s+"([^"]{1,40})"/.exec(instruction)?.[1].replace(/_/g, ' '); // une liste de légendes
    bloc([{ type: 'sommaire', attrs: { titre: titre ?? titreDeSommaire ?? '', niveaux: Math.min(6, niveaux), ...(genre ? { genre } : {}) } }]);
    titreDeSommaire = null;
  };
  const instructions = (e: Element) => descendants(e, 'instrText').map((i) => i.textContent ?? '').join('');
  const parcourir = (liste: Element[]) => {
    for (const c of liste) {
      if (profondeurDeSommaire > 0) {
        profondeurDeSommaire += équilibreDesChamps(c);
        continue;
      }
      switch (c.localName) {
        case 'p': {
          if (/^\s*TOC\b/.test(instructions(c))) {
            sommaire(instructions(c), null);
            profondeurDeSommaire = équilibreDesChamps(c);
            break;
          }
          const espace = premier(c, 'pPr', 'spacing');
          if (attr(espace, 'line') === '20' && attr(espace, 'lineRule') === 'exact' && !premier(c, 'r')) break; // notre séparateur de tableaux
          const { élément, drapeaux } = lireParagraphe(c, ctx);
          titreDeSommaire = null;
          if (val(premier(c, 'pPr'), 'pStyle') === 'TTOCode') { // nos blocs de code
            const lignes = (élément.kind === 'bloc' ? élément.noeuds : []).flatMap((n) => n.content ?? []).map((n) => (n.type === 'hardBreak' ? '\n' : (n.text ?? ''))).join('');
            bloc([{ type: 'codeBlock', ...(lignes ? { content: [{ type: 'text', text: lignes }] } : {}) }]);
            break;
          }
          if (drapeaux.citation && élément.kind === 'bloc') {
            const cité = précédent('blockquote');
            if (cité) cité.content!.push(...élément.noeuds);
            else bloc([{ type: 'blockquote', content: élément.noeuds }]);
          } else if (drapeaux.tâche !== undefined && élément.kind === 'bloc') {
            const tâche: Noeud = { type: 'taskItem', attrs: { checked: drapeaux.tâche }, content: élément.noeuds };
            const liste = précédent('taskList');
            if (liste) liste.content!.push(tâche);
            else bloc([{ type: 'taskList', content: [tâche] }]);
          } else {
            éléments.push(élément);
            if (drapeaux.titreDeSommaire) titreDeSommaire = drapeaux.titreDeSommaire;
          }
          break;
        }
        case 'tbl': {
          const table = lireTableau(c, ctx);
          if (table) bloc([table]);
          break;
        }
        case 'sdt': {
          const contenu = premier(c, 'sdtContent') ?? c;
          if (/table of contents|tables? des mati/i.test(attr(descendants(premier(c, 'sdtPr'), 'docPartGallery')[0], 'val') ?? '') || /^\s*TOC\b/.test(instructions(contenu))) {
            const tête = enfants(contenu, 'p').find((p) => !descendants(p, 'fldChar').length && !descendants(p, 'hyperlink').length && !/^(TOC|TM)\d/i.test(val(premier(p, 'pPr'), 'pStyle') ?? ''));
            sommaire(instructions(contenu), tête?.textContent?.trim() || null);
          } else parcourir(enfants(contenu));
          break;
        }
        case 'customXml': case 'ins': case 'moveTo': parcourir(enfants(c)); break;
        case 'commentRangeStart': ouvrirCommentaire(c, ctx); break;
        case 'commentRangeEnd': ctx.ouverts.delete(attr(c, 'id') ?? ''); break;
        case 'oMathPara': bloc(enfants(c, 'oMath').flatMap((f) => formuleImportée(f, true)) as Noeud[]); break;
        case 'AlternateContent': parcourir(enfants(premier(c, 'Choice') ?? premier(c, 'Fallback'))); break;
      }
    }
  };
  parcourir(Array.isArray(conteneur) ? conteneur : enfants(conteneur));
  return assemblerListes(éléments);
}

// ---------- En-têtes, pieds, notes, commentaires, sections ----------

const CHAMPS_DE_PAGE: [RegExp, string][] = [[/^\s*PAGE\b/i, '{page}'], [/^\s*(NUMPAGES|SECTIONPAGES)\b/i, '{pages}'], [/^\s*(DATE|SAVEDATE|CREATEDATE|PRINTDATE)\b/i, '{date}'], [/^\s*TIME\b/i, '{heure}'], [/^\s*(TITLE|FILENAME)\b/i, '{titre}']];
const champDePage = (instruction: string): string | null => CHAMPS_DE_PAGE.find(([m]) => m.test(instruction))?.[1] ?? null;

/** Le texte d'un paragraphe d'en-tête, avec ses champs entre accolades et ses tabulations. */
function texteDeBande(p: Element): string {
  let sortie = '';
  const champs: { instruction: string; résultat: boolean; remplacé: boolean }[] = [];
  const visiter = (e: Element) => {
    for (const c of enfants(e)) {
      const champ = champs[champs.length - 1];
      if (c.localName === 'fldSimple') {
        const remplacé = champDePage(attr(c, 'instr') ?? '');
        if (remplacé) sortie += remplacé;
        else visiter(c);
      } else if (c.localName === 'fldChar') {
        const type = attr(c, 'fldCharType');
        if (type === 'begin') champs.push({ instruction: '', résultat: false, remplacé: false });
        else if (champ && !champ.résultat) {
          const texte = champDePage(champ.instruction);
          champ.résultat = true;
          champ.remplacé = !!texte;
          if (texte) sortie += texte;
        }
        if (type === 'end') champs.pop();
      } else if (c.localName === 'instrText') {
        if (champ) champ.instruction += c.textContent ?? '';
      } else if (c.localName === 't') {
        if (!champs.some((x) => x.remplacé || !x.résultat)) sortie += c.textContent ?? '';
      } else if (c.localName === 'tab' && e.localName === 'r') sortie += '\t';
      else if (c.localName === 'ptab') sortie += '\t';
      else if (!['pPr', 'rPr', 'pict', 'drawing', 'del', 'AlternateContent', 'object'].includes(c.localName)) visiter(c);
    }
  };
  visiter(p);
  return sortie;
}

function lireBande(racine: Element | null): Bande {
  const b = bandeVide();
  const ajouter = (où: keyof Bande, t: string) => {
    const net = t.replace(/\s+/g, ' ').trim();
    if (net) b[où] = b[où] ? `${b[où]} ${net}` : net;
  };
  for (const p of descendants(racine, 'p')) {
    if (descendants(p, 'txbxContent').length) continue;
    const texte = texteDeBande(p);
    const alignement = alignementDe(premier(p, 'pPr'));
    const morceaux = texte.split('\t');
    const cellule = p.closest('*|tc') ?? null;
    if (cellule) {
      const cellules = enfants(cellule.parentElement, 'tc');
      const i = cellules.indexOf(cellule);
      ajouter(i === 0 ? 'gauche' : i === cellules.length - 1 ? 'droite' : 'centre', texte);
    } else if (alignement === 'center') ajouter('centre', texte);
    else if (alignement === 'right') ajouter('droite', texte);
    else if (morceaux.length > 1) {
      ajouter('gauche', morceaux[0]);
      ajouter('centre', morceaux[1]);
      ajouter('droite', morceaux.slice(2).join(' '));
    } else ajouter('gauche', texte);
  }
  return b;
}

interface Section { éléments: Element[]; sectPr: Element | undefined }

function lirePage(sections: Section[], corps: Element, ctx: Contexte, avertir: (t: string) => void): MiseEnPage | null {
  const première = sections[0]?.sectPr;
  if (!première) return null;
  const page = pageParDéfaut();
  const taille = premier(première, 'pgSz');
  const marges = premier(première, 'pgMar');
  const côté = (e: Element | undefined, nom: string, défaut: number) => { const v = attrNombre(e, nom); return v === undefined ? défaut : mm(Math.abs(v)); };
  Object.assign(page, { largeur: côté(taille, 'w', page.largeur), hauteur: côté(taille, 'h', page.hauteur) });
  page.marges = { haut: côté(marges, 'top', 25), droite: côté(marges, 'right', 25), bas: côté(marges, 'bottom', 25), gauche: côté(marges, 'left', 25) };
  if (sections.some((s) => premier(s.sectPr, 'pgSz') && (attr(premier(s.sectPr, 'pgSz'), 'w') !== attr(taille, 'w') || attr(premier(s.sectPr, 'pgSz'), 'h') !== attr(taille, 'h')))) avertir('Le document change de format de page en cours de route : toutes les pages prennent celui du début.');
  page.premierNumero = attrNombre(premier(première, 'pgNumType'), 'start') ?? 1;
  page.bordure = enfants(premier(première, 'pgBorders')).some(tracé);
  page.premiereDifferente = estOui(premier(première, 'titlePg'));
  const fond = attr(premier(corps.parentElement, 'background'), 'color');
  if (/^[0-9a-f]{6}$/i.test(fond ?? '') && fond!.toUpperCase() !== 'FFFFFF') page.fond = `#${fond!.toLowerCase()}`;
  const relations = ctx.paquet.relations(ctx.chemin);
  for (const [balise, clé] of [['headerReference', 'entete'], ['footerReference', 'pied']] as const) {
    for (const type of ['default', 'first']) {
      const référence = sections.flatMap((s) => enfants(s.sectPr, balise)).find((r) => (attr(r, 'type') ?? 'default') === type);
      const racine = référence ? ctx.paquet.racine(relations.get(attr(référence, 'id') ?? '')?.cible ?? '') : null;
      if (!racine) continue;
      const bande = lireBande(racine);
      const filigrane = descendants(racine, 'textpath').map((e) => attr(e, 'string')).find(Boolean);
      if (filigrane) page.filigrane = filigrane;
      if (type === 'default') {
        page[clé] = bande;
        if (descendants(racine, 'blip').length || descendants(racine, 'imagedata').length) avertir("Les images des en-têtes et pieds de page ne sont pas reprises.");
      } else if (page.premiereDifferente && (bande.gauche || bande.centre || bande.droite)) avertir("L'en-tête propre à la première page n'est pas repris.");
    }
  }
  return nettoyerPage(page);
}

const texteDesParagraphes = (e: Element): string => descendants(e, 'p').map((p) => descendants(p, 't').map((t) => t.textContent ?? '').join('')).join('\n').trim();

function lireNotes(racine: Element | null): Map<string, string> {
  return new Map(enfants(racine).filter((n) => !attr(n, 'type')).map((n) => [attr(n, 'id') ?? '', texteDesParagraphes(n)]));
}

function lireCommentaires(paquet: PaquetOoxml, chemin: string): Map<string, Commentaire> {
  const partie = (type: string) => { const c = paquet.liée(chemin, type); return c ? paquet.racine(c) : null; };
  const parParagraphe = new Map<string, { id: string; c: Commentaire }>();
  const tous = new Map<string, Commentaire>();
  for (const e of enfants(partie('comments'), 'comment')) {
    const c: Commentaire = { auteur: attr(e, 'author') ?? '', date: attr(e, 'date') ?? '', texte: texteDesParagraphes(e) };
    const id = attr(e, 'id') ?? '';
    tous.set(id, c);
    for (const p of enfants(e, 'p')) parParagraphe.set(attr(p, 'paraId') ?? `?${id}`, { id, c });
  }
  // Les réponses et l'état « résolu » sont dans une partie à part, reliés par le numéro du dernier paragraphe.
  for (const e of enfants(partie('commentsExtended'), 'commentEx')) {
    const lui = parParagraphe.get(attr(e, 'paraId') ?? '');
    const parent = parParagraphe.get(attr(e, 'paraIdParent') ?? '');
    if (lui && estOui(e, 'done') && attr(e, 'done')) lui.c.resolu = true;
    if (lui && parent && lui.id !== parent.id) {
      (parent.c.reponses ??= []).push({ auteur: lui.c.auteur, date: lui.c.date, texte: lui.c.texte });
      tous.delete(lui.id);
    }
  }
  return tous;
}

// ---------- Point d'entrée ----------

/** Lit un fichier Word (.docx, .docm, .dotx) ; lève une FormatError au message clair s'il est invalide ou endommagé. */
export function importDocx(octets: Uint8Array): ImportResult {
  const paquet = new PaquetOoxml(octets, INVALIDE);
  const chemin = paquet.fichiers['word/document.xml'] ? 'word/document.xml' : (paquet.principale() ?? '');
  if (!paquet.fichiers[chemin]) throw new FormatError(`${INVALIDE} (contenu principal introuvable)`);
  const corps = premier(paquet.racine(chemin), 'body');
  if (!corps) throw new FormatError(ENDOMMAGÉ);
  const voisine = (type: string, habituelle: string) => paquet.liée(chemin, type) ?? (paquet.fichiers[habituelle] ? habituelle : null);
  const thème = lireThème(paquet.racine(voisine('theme', 'word/theme/theme1.xml') ?? ''));
  const ctx: Contexte = {
    paquet, chemin, thème,
    ...lireStyles(paquet, voisine('styles', 'word/styles.xml'), thème),
    retenus: new Map(),
    niveauDeListe: lireNumérotation(paquet.racine(voisine('numbering', 'word/numbering.xml') ?? '')),
    notes: { footnoteReference: lireNotes(paquet.racine(voisine('footnotes', 'word/footnotes.xml') ?? '')), endnoteReference: lireNotes(paquet.racine(voisine('endnotes', 'word/endnotes.xml') ?? '')) },
    commentaires: lireCommentaires(paquet, chemin),
    cités: new Set(), ouverts: new Set(), liens: [], ancres: ancresVisées(corps), imagesIgnorées: 0, largeurUtile: 605, objets: false, profondeur: 0,
  };
  const warnings: string[] = [];

  // Une section se termine au paragraphe qui porte ses réglages ; la dernière, à la fin du document.
  const sections: Section[] = [{ éléments: [], sectPr: undefined }];
  for (const e of enfants(corps)) {
    const courante = sections[sections.length - 1];
    if (e.localName === 'sectPr') courante.sectPr = e;
    else {
      courante.éléments.push(e);
      const sectPr = e.localName === 'p' ? premier(e, 'pPr', 'sectPr') : undefined;
      if (sectPr) {
        courante.sectPr = sectPr;
        sections.push({ éléments: [], sectPr: undefined });
      }
    }
  }
  if (sections.length > 1 && !sections[sections.length - 1].éléments.length) sections.pop();
  const page = lirePage(sections, corps, ctx, (t) => warnings.push(t));
  if (page) ctx.largeurUtile = ((page.largeur - page.marges.gauche - page.marges.droite) / 25.4) * 96;

  const contenu: Noeud[] = [];
  sections.forEach((s, i) => {
    const blocs = lireBlocs(s.éléments, ctx);
    // Le paragraphe vide qui ne sert qu'à porter la fin de section n'est pas du contenu.
    if (sections.length > 1 && i < sections.length - 1 && blocs.length > 1 && blocs[blocs.length - 1].type === 'paragraph' && !blocs[blocs.length - 1].content) blocs.pop();
    if (i > 0 && (val(s.sectPr, 'type') ?? 'nextPage') !== 'continuous' && contenu.length && contenu[contenu.length - 1].type !== 'pageBreak') contenu.push({ type: 'pageBreak' });
    const cols = premier(s.sectPr, 'cols');
    const nombre = attrNombre(cols, 'num') ?? 1;
    if (nombre > 1 && blocs.length) contenu.push({ type: 'colonnes', attrs: { nombre: Math.min(4, nombre), filet: estOui(cols, 'sep') && attr(cols, 'sep') !== null }, content: blocs });
    else contenu.push(...blocs);
  });

  const doc = enDocument(contenu);
  const styles = stylesDuDocument(ctx);
  const commentaires = Object.fromEntries([...ctx.commentaires].filter(([id]) => ctx.cités.has(id)).map(([id, c]) => [`c${id}`, c]));
  const réglages = paquet.racine(voisine('settings', 'word/settings.xml') ?? '');
  const attrs = { ...(page ? { page } : {}), ...(styles ? { styles } : {}), ...(Object.keys(commentaires).length ? { commentaires } : {}), ...(estOui(premier(réglages, 'trackRevisions')) ? { suivi: true } : {}) };
  if (Object.keys(attrs).length) doc.attrs = attrs;
  if (ctx.objets) warnings.push('Certains dessins et les schémas SmartArt ne sont pas repris.');
  if (ctx.tournées) warnings.push('Les formes tournées sont remises droites.');
  warnings.push(...imagesIgnorées(ctx.imagesIgnorées));
  return { doc, warnings: [...new Set(warnings)] };
}
