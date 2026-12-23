import { strFromU8 } from 'fflate';
import { couleurDeRang, dessinerGraphique } from '../../shared/graphiques';
import { bandeVide, type Bande } from '../../shared/mise-en-page';
import { FormatError } from '../errors';
import { CORRESPONDANCE, THÈME_PAR_DÉFAUT, couleurDrawingML, couleurExcel, lireThème, type ThèmeOffice } from '../ooxml/couleurs';
import { lireGraphique } from '../ooxml/graphique';
import { PaquetOoxml } from '../ooxml/paquet';
import { analyserXml, attr, attrNombre, descendants, enfants, estOui, premier } from '../xml';
import { Classeur, estFormule, saitCalculer } from './classeur';
import { enToFrFormula, intersecter, shiftReferences } from './formula';
import { Axe } from './geometrie';
import {
  MAX_COLS, MAX_ROWS, POLICE, TAILLE, address, contient, impressionParDéfaut, lireRéférence, lireZone, lireZones, nomLibre, parseAddress, écrireRéférence, écrireZone,
  type Bord, type Contenu, type FeuilleDoc, type Filtre, type Impression, type InfosDeColonne, type InfosDeLigne, type Nom, type Objet, type Range, type RègleDeFormat, type SheetDoc, type Style, type TraitDeBordure, type Validation,
} from './model';
import { estFormatDeDate, formater } from './nombres';

const INVALIDE = "Ce fichier n'est pas un classeur Excel valide.";
const PAPIERS: Record<number, string> = { 1: 'lettre', 5: 'legal', 8: 'a3', 9: 'a4', 11: 'a5' };

/** Les formats de nombre qu'Excel ne décrit pas dans le fichier, tels qu'il les montre en français. */
const FORMATS_INTERNES: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '#,##0 "€"', 6: '#,##0 "€";[Red]-#,##0 "€"', 7: '#,##0.00 "€"', 8: '#,##0.00 "€";[Red]-#,##0.00 "€"', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm',
  37: '#,##0;-#,##0', 38: '#,##0;[Red]-#,##0', 39: '#,##0.00;-#,##0.00', 40: '#,##0.00;[Red]-#,##0.00', 41: '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-', 42: '_-* #,##0 "€"_-;-* #,##0 "€"_-;_-* "-" "€"_-;_-@_-', 43: '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-', 44: '_-* #,##0.00 "€"_-;-* #,##0.00 "€"_-;_-* "-"?? "€"_-;_-@_-', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};

const ENTITÉS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const décoder = (s: string): string => {
  const t = s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : (ENTITÉS[n] ?? m))) : s;
  return /_x/i.test(t) ? t.replace(/_x([0-9A-F]{4})_/gi, (_m, h) => { const c = parseInt(h, 16); return c === 13 ? '' : c === 95 ? '_' : c < 32 && c !== 9 && c !== 10 ? '' : String.fromCharCode(c); }) : t;
};
const TRAIT: Record<string, TraitDeBordure> = { thin: 'thin', hair: 'dotted', dotted: 'dotted', dashed: 'dashed', dashDot: 'dashed', dashDotDot: 'dashed', medium: 'medium', mediumDashed: 'dashed', mediumDashDot: 'dashed', mediumDashDotDot: 'dashed', slantDashDot: 'dashed', thick: 'thick', double: 'double' };

/** Une police, un fond, des bordures : les morceaux dont sont faits les styles de cellules et ceux des règles. */
function lirePolice(e: Element | undefined, thème: ThèmeOffice): Style {
  const oui = (n: string) => { const x = premier(e, n); return x ? estOui(x) || attr(x, 'val') === null : false; };
  const u = premier(e, 'u');
  const [nom, t, c] = [attr(premier(e, 'name'), 'val') ?? attr(premier(e, 'rFont'), 'val'), attrNombre(premier(e, 'sz'), 'val'), couleurExcel(premier(e, 'color'), thème)];
  return { ...(oui('b') ? { b: true } : {}), ...(oui('i') ? { i: true } : {}), ...(oui('strike') ? { s: true } : {}), ...(u && attr(u, 'val') !== 'none' ? { u: /double/i.test(attr(u, 'val') ?? '') ? 'double' : 'simple' } : {}), ...(nom ? { p: nom } : {}), ...(t ? { t } : {}), ...(c && c !== '#000000' ? { c } : {}) };
}
function lireFond(e: Element | undefined, thème: ThèmeOffice, règle = false): string | undefined {
  const dégradé = premier(e, 'gradientFill', 'stop', 'color');
  if (dégradé) return couleurExcel(dégradé, thème);
  const p = premier(e, 'patternFill');
  if (!p) return undefined;
  const type = attr(p, 'patternType') ?? (règle ? 'solid' : 'none');
  const [avant, arrière] = [couleurExcel(premier(p, 'fgColor'), thème), couleurExcel(premier(p, 'bgColor'), thème)];
  if (type === 'none') return undefined;
  if (type === 'solid') return règle ? (arrière ?? avant) : (avant ?? '#000000');
  // Un motif hachuré devient une couleur unie, à mi-chemin de ses deux couleurs.
  const part = ({ gray125: 0.125, gray0625: 0.0625, lightGray: 0.25, mediumGray: 0.5, darkGray: 0.75 } as Record<string, number>)[type] ?? 0.3;
  const [a, b] = [avant ?? '#000000', arrière ?? '#ffffff'];
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(b.slice(i, i + 2), 16) * (1 - part) + parseInt(a.slice(i, i + 2), 16) * part).toString(16).padStart(2, '0')).join('')}`;
}
function lireBordures(e: Element | undefined, thème: ThèmeOffice): Style['g'] {
  const g: NonNullable<Style['g']> = {};
  for (const [côté, noms] of [['h', ['top']], ['d', ['right', 'end']], ['b', ['bottom']], ['g', ['left', 'start']]] as const) {
    const x = noms.map((n) => premier(e, n)).find(Boolean);
    const t = TRAIT[attr(x, 'style') ?? ''];
    if (!t) continue;
    const c = couleurExcel(premier(x, 'color'), thème);
    g[côté] = { t, ...(c && c !== '#000000' ? { c } : {}) } satisfies Bord;
  }
  return Object.keys(g).length ? g : undefined;
}

interface Styles { cellules: Style[]; règles: Style[]; police: string; taille: number }
function lireStyles(racine: Element | null, thème: ThèmeOffice): Styles {
  const codes = new Map(enfants(premier(racine, 'numFmts'), 'numFmt').map((n) => [attrNombre(n, 'numFmtId') ?? -1, attr(n, 'formatCode') ?? '']));
  const polices = enfants(premier(racine, 'fonts'), 'font').map((e) => lirePolice(e, thème));
  const fonds = enfants(premier(racine, 'fills'), 'fill').map((e) => lireFond(e, thème));
  const bordures = enfants(premier(racine, 'borders'), 'border').map((e) => lireBordures(e, thème));
  const xfs = enfants(premier(racine, 'cellXfs'), 'xf');
  const normale = polices[attrNombre(xfs[0], 'fontId') ?? 0] ?? {};
  const [police, taille] = [normale.p ?? POLICE, normale.t ?? TAILLE];
  const code = (id: number): string | undefined => { const n = codes.get(id) ?? FORMATS_INTERNES[id]; return n && !/^general$/i.test(n) ? n : undefined; };
  const cellules = xfs.map((x): Style => {
    const s: Style = { ...polices[attrNombre(x, 'fontId') ?? 0] };
    if (s.p === police) delete s.p;
    if (s.t === taille) delete s.t;
    const f = fonds[attrNombre(x, 'fillId') ?? 0];
    if (f) s.f = f;
    const g = bordures[attrNombre(x, 'borderId') ?? 0];
    if (g) s.g = g;
    const n = code(attrNombre(x, 'numFmtId') ?? 0);
    if (n) s.n = n;
    const al = premier(x, 'alignment');
    const h = attr(al, 'horizontal') ?? '';
    if (['left', 'center', 'right', 'justify'].includes(h)) s.a = h as Style['a'];
    else if (h === 'centerContinuous' || h === 'distributed') s.a = 'center';
    const v = attr(al, 'vertical');
    if (v === 'top' || v === 'justify') s.v = 'top';
    if (v === 'center' || v === 'distributed') s.v = 'middle';
    if (estOui(al, 'wrapText') && attr(al, 'wrapText')) s.w = true;
    const r = attrNombre(al, 'textRotation') ?? 0;
    if (r && r <= 180) s.r = r <= 90 ? r : 90 - r;
    const d = attrNombre(al, 'indent');
    if (d) s.d = d;
    return s;
  });
  const règles = enfants(premier(racine, 'dxfs'), 'dxf').map((x): Style => {
    const s: Style = lirePolice(premier(x, 'font'), thème);
    const [f, g, n] = [lireFond(premier(x, 'fill'), thème, true), lireBordures(premier(x, 'border'), thème), premier(x, 'numFmt')];
    if (f) s.f = f;
    if (g) s.g = g;
    if (n) s.n = attr(n, 'formatCode') ?? undefined;
    return s;
  });
  return { cellules, règles, police, taille };
}

interface Tableau { nom: string; feuille: string; zone: Range; colonnes: string[]; entête: boolean; total: boolean }

/** « Table1[Prix] », « Table1[@Prix] »… deviennent des zones ordinaires. */
function sansTableaux(formule: string, tableaux: Tableau[], feuille: string, r: number, c: number): string {
  if (!formule.includes('[') || !tableaux.length) return formule;
  return formule.replace(/([\p{L}_\\][\p{L}\p{N}_.\\]*)?\[((?:[^[\]]|\[(?:[^\]']|'.)*\])*)\]/gu, (tout, nom: string | undefined, corps: string) => {
    const t = nom ? tableaux.find((x) => x.nom.toLowerCase() === nom.toLowerCase()) : tableaux.find((x) => x.feuille === feuille && contient(x.zone, r, c));
    if (!t) return tout;
    const éléments = corps.includes('[') ? [...corps.matchAll(/\[((?:[^\]']|'.)*)\]/g)].map((m) => m[1]) : [corps];
    const ligne = corps.startsWith('@') || éléments.some((x) => /^#This Row$/i.test(x));
    const z = { ...t.zone };
    const [données1, données2] = [z.r1 + (t.entête ? 1 : 0), z.r2 - (t.total ? 1 : 0)];
    const sections = éléments.filter((x) => x.startsWith('#')).map((x) => x.toLowerCase());
    if (ligne) z.r1 = z.r2 = r;
    else if (sections.includes('#all')) { /* tout le tableau */ }
    else if (sections.includes('#headers') && !sections.includes('#data')) z.r2 = z.r1;
    else if (sections.includes('#totals') && !sections.includes('#data')) z.r1 = z.r2;
    else { z.r1 = sections.includes('#headers') ? z.r1 : données1; z.r2 = sections.includes('#totals') ? z.r2 : données2; }
    const noms = éléments.map((x) => x.replace(/^@/, '').replace(/'(.)/g, '$1')).filter((x) => x && !x.startsWith('#'));
    const rangs = noms.map((n) => t.colonnes.findIndex((x) => x.toLowerCase() === n.toLowerCase()));
    if (rangs.some((x) => x < 0)) return tout;
    if (rangs.length) { z.c1 = t.zone.c1 + Math.min(...rangs); z.c2 = t.zone.c1 + Math.max(...rangs); }
    return t.feuille === feuille ? écrireZone(z) : écrireRéférence(t.feuille, z);
  });
}

const CHAMPS_EXCEL: Record<string, string> = { P: '{page}', N: '{pages}', D: '{date}', T: '{heure}', F: '{titre}', A: '{feuille}' };
/** « &LPrix&CPage &P » → les trois parties d'un en-tête. */
function lireBande(texte: string): Bande {
  const b = bandeVide();
  let partie: keyof Bande = 'centre';
  for (const m of texte.matchAll(/&([LCR])|&([PNDTFA])|&&|&"[^"]*"|&K[0-9A-F]{6}|&\d+|&.|[^&]+/g)) {
    if (m[1]) partie = ({ L: 'gauche', C: 'centre', R: 'droite' } as const)[m[1] as 'L' | 'C' | 'R'];
    else if (m[2]) b[partie] += CHAMPS_EXCEL[m[2]];
    else if (m[0] === '&&') b[partie] += '&';
    else if (!m[0].startsWith('&')) b[partie] += m[0];
  }
  return b;
}

const OPÉRATEURS: Record<string, RègleDeFormat['op']> = { greaterThan: '>', lessThan: '<', greaterThanOrEqual: '>=', lessThanOrEqual: '<=', equal: '=', notEqual: '<>', between: 'entre', notBetween: 'horsde' };
/** « "Paris" » → « Paris », « 12.5 » → « 12,5 », le reste est une formule. */
function champ(f: string | null | undefined, traduire: (f: string) => string): string | undefined {
  if (f === null || f === undefined || f === '') return undefined;
  const t = /^"((?:[^"]|"")*)"$/.exec(f);
  if (t) return t[1].replace(/""/g, '"');
  if (/^-?\d+(\.\d+)?(E[-+]?\d+)?$/i.test(f)) return String(Number(f)).replace('.', ',');
  return traduire(f);
}

/** Une formule du fichier, avec le résultat qu'Excel lui avait trouvé. */
interface FormuleLue {
  f: number;
  a: string;
  v: Contenu | undefined;
  matrice?: { zone: Range; valeurs: [string, Contenu][] };
  /** Écrite comme une formule de tableau : elle a le droit de s'étaler. */
  dynamique?: boolean;
  essayée?: boolean;
}

export interface Lecture { doc: SheetDoc; warnings: string[] }

/** Lit un classeur Excel (.xlsx, .xlsm, .xltx) avec toute sa mise en forme. */
export function importXlsx(octets: Uint8Array): Lecture {
  const p = new PaquetOoxml(octets, INVALIDE);
  const chemin = p.principale() ?? 'xl/workbook.xml';
  const racine = p.racine(chemin);
  if (!racine || racine.localName !== 'workbook') throw new FormatError(INVALIDE);
  const partieThème = p.liée(chemin, 'theme');
  const thème = partieThème ? lireThème(p.racine(partieThème)) : THÈME_PAR_DÉFAUT;
  const styles = lireStyles(p.racine(p.liée(chemin, 'styles') ?? 'xl/styles.xml'), thème);
  const manques = new Set<string>();

  // Les textes, partagés entre toutes les cellules.
  const partagés: string[] = [];
  const cheminTextes = p.liée(chemin, 'sharedStrings') ?? 'xl/sharedStrings.xml';
  if (p.fichiers[cheminTextes]) {
    for (const m of strFromU8(p.fichiers[cheminTextes]).matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) {
      const corps = (m[1] ?? '').replace(/<(\w+:)?rPh\b[\s\S]*?<\/(\w+:)?rPh>/g, '');
      if ((corps.match(/<(?:\w+:)?r>/g)?.length ?? 0) > 1) manques.add('les mises en forme différentes à l’intérieur d’une même cellule');
      partagés.push(décoder([...corps.matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([^<]*)<)/g)].map((t) => t[1] ?? '').join('')));
    }
  }

  const relations = p.relations(chemin);
  const déclarées = enfants(premier(racine, 'sheets'), 'sheet').flatMap((s) => { const r = relations.get(attr(s, 'r:id') ?? attr(s, 'id') ?? ''); return [{ nom: attr(s, 'name') ?? '', état: attr(s, 'state'), chemin: r?.type === 'worksheet' ? r.cible : null, type: r?.type ?? '' }]; });
  if (déclarées.some((d) => d.type === 'chartsheet')) manques.add('les feuilles qui ne contiennent qu’un graphique');
  const lisibles = déclarées.filter((d) => d.chemin && p.fichiers[d.chemin]);
  if (!lisibles.length) throw new FormatError(INVALIDE);
  const noms: string[] = [];
  const nomRéel = new Map<string, string>();
  for (const d of lisibles) { const n = nomLibre(d.nom || 'Feuille', noms); noms.push(n); nomRéel.set(d.nom, n); }
  const depuis1904 = estOui(premier(racine, 'workbookPr'), 'date1904') && attr(premier(racine, 'workbookPr'), 'date1904') !== null;

  // Les tableaux d'abord : des formules d'autres feuilles peuvent les citer.
  const tableaux: (Tableau & { style: string; bandes: boolean; filtre: Element | undefined })[] = [];
  lisibles.forEach((d, i) => {
    for (const r of p.relations(d.chemin!).values()) {
      const t = r.type === 'table' ? p.racine(r.cible) : null;
      const zone = t && lireZone(attr(t, 'ref') ?? '');
      if (!t || !zone) continue;
      const info = premier(t, 'tableStyleInfo');
      tableaux.push({ nom: attr(t, 'displayName') ?? attr(t, 'name') ?? '', feuille: noms[i], zone, colonnes: enfants(premier(t, 'tableColumns'), 'tableColumn').map((c) => décoder(attr(c, 'name') ?? '')), entête: attr(t, 'headerRowCount') !== '0', total: Number(attr(t, 'totalsRowCount') ?? 0) > 0, style: attr(info, 'name') ?? '', bandes: attr(info, 'showRowStripes') === '1', filtre: premier(t, 'autoFilter') });
    }
  });

  const doc: SheetDoc = { ...(styles.police === POLICE ? {} : { police: styles.police }), ...(styles.taille === TAILLE ? {} : { taille: styles.taille }), styles: [{}], feuilles: [], active: 0 };
  // Le style 0 est toujours vide chez nous ; celui d'Excel est décalé d'un rang.
  const rangs = styles.cellules.map((s) => (Object.keys(s).length ? doc.styles.push(s) - 1 : 0));
  const inconnus: FormuleLue[] = [];

  lisibles.forEach((d, i) => {
    doc.feuilles.push(lireFeuille(i, d.chemin!, noms[i], d.état === 'hidden' || d.état === 'veryHidden'));
  });

  // Zones nommées, zone d'impression et lignes répétées.
  const nommées: Nom[] = [];
  for (const n of enfants(premier(racine, 'definedNames'), 'definedName')) {
    const [nom, ref] = [attr(n, 'name') ?? '', (n.textContent ?? '').trim()];
    const f = doc.feuilles[lisibles.indexOf(déclarées[attrNombre(n, 'localSheetId') ?? -1])];
    if (nom === '_xlnm.Print_Area' && f) {
      const z = ref.split(',').flatMap((x) => { const y = lireRéférence(x); return y ? [écrireZone(y.zone)] : []; });
      if (z.length) f.impression = { ...(f.impression ?? impressionParDéfaut()), zone: z.join(' ') };
    } else if (nom === '_xlnm.Print_Titles' && f) {
      const l = /\$(\d+):\$(\d+)/.exec(ref);
      if (l) f.impression = { ...(f.impression ?? impressionParDéfaut()), repeter: `${l[1]}:${l[2]}` };
    } else if (!nom.startsWith('_xl') && ref && !ref.includes('#REF!') && !nommées.some((x) => x.nom.toLowerCase() === nom.toLowerCase())) nommées.push({ nom, ref: enToFrFormula(`=${sansTableaux(ref, tableaux, '', -1, -1)}`).slice(1) });
  }
  if (nommées.length) doc.noms = nommées;
  const active = lisibles.indexOf(déclarées[attrNombre(premier(racine, 'bookViews', 'workbookView'), 'activeTab') ?? 0]);
  doc.active = Math.max(0, active);
  if (doc.feuilles[doc.active].cachee) doc.active = Math.max(0, doc.feuilles.findIndex((f) => !f.cachee));
  if (doc.feuilles.every((f) => f.cachee)) delete doc.feuilles[0].cachee;
  vérifierCalculs(doc, inconnus);
  if (Object.keys(p.fichiers).some((c) => /vbaProject\.bin$/.test(c))) manques.add('les macros');
  if (Object.keys(p.fichiers).some((c) => /pivotTables\//.test(c))) manques.add('la mise à jour des tableaux croisés (leurs valeurs sont gardées)');
  return { doc, warnings: manques.size ? [`Ce fichier contient des éléments que Text to One ne reprend pas : ${[...manques].join(', ')}.`] : [] };

  // ---------- Une feuille ----------

  function lireFeuille(rang: number, partie: string, nom: string, cachée: boolean): FeuilleDoc {
    const source = strFromU8(p.fichiers[partie]);
    // Les cellules se lisent d'un trait : c'est bien plus rapide que de fabriquer un arbre pour chacune.
    const début = /<(?:\w+:)?sheetData\b[^>]*>/.exec(source);
    const fin = début ? source.search(/<\/(?:\w+:)?sheetData>/) : -1;
    const pleine = début && !début[0].endsWith('/>') && fin > 0;
    const e = analyserXml(pleine ? source.slice(0, début.index + début[0].length) + source.slice(fin) : source).documentElement;
    const f: FeuilleDoc = { nom, cellules: {} };
    if (cachée) f.cachee = true;
    const formats: Record<string, number> = {};
    const lignes: Record<string, InfosDeLigne> = {};
    const colonnes: Record<string, InfosDeColonne> = {};
    const traduire = (r: number, c: number) => (t: string) => enToFrFormula(`=${sansTableaux(t, tableaux, nom, r, c)}`);

    const réglages = premier(e, 'sheetFormatPr');
    const hauteurDéfaut = attrNombre(réglages, 'defaultRowHeight');
    f.hauteurDefaut = Math.round(((hauteurDéfaut ?? 15) * 96) / 72);
    f.largeurDefaut = Math.round((attrNombre(réglages, 'defaultColWidth') ?? (attrNombre(réglages, 'baseColWidth') ?? 8) + 1.14) * 7);
    const toutesMasquées = estOui(réglages, 'zeroHeight') && attr(réglages, 'zeroHeight') !== null;
    for (const c of enfants(premier(e, 'cols'), 'col')) {
      const [min, max] = [(attrNombre(c, 'min') ?? 1) - 1, Math.min(MAX_COLS, attrNombre(c, 'max') ?? 1) - 1];
      const l = attrNombre(c, 'width');
      const infos: InfosDeColonne = { ...(l !== undefined ? { l: Math.max(8, Math.round(l * 7)) } : {}), ...(rangs[attrNombre(c, 'style') ?? 0] ? { s: rangs[attrNombre(c, 'style') ?? 0] } : {}), ...(estOui(c, 'hidden') && attr(c, 'hidden') !== null ? { m: true } : {}) };
      if (infos.l === f.largeurDefaut) delete infos.l;
      if (Object.keys(infos).length) for (let k = min; k <= max; k++) colonnes[k] = infos;
    }

    const filtre = premier(e, 'autoFilter');
    const filtrées = [filtre, ...tableaux.filter((t) => t.feuille === nom).map((t) => t.filtre)].flatMap((x) => { const z = x && enfants(x, 'filterColumn').length ? lireZone(attr(x, 'ref') ?? '') : null; return z ? [z] : []; });
    if (pleine) lireCellules(source.slice(début.index + début[0].length, fin));
    if (Object.keys(formats).length) f.formats = formats;
    if (Object.keys(lignes).length) f.lignes = lignes;
    if (Object.keys(colonnes).length) f.colonnes = colonnes;
    if (toutesMasquées) manques.add('les lignes masquées jusqu’en bas de la feuille');

    function lireCellules(corps: string): void {
      const partagées = new Map<string, { f: string; r: number; c: number }>();
      const matrices: Range[] = [];
      const valeursDeMatrice = new Map<Range, [string, Contenu][]>();
      const motif = /<(?:\w+:)?(row|c)\b([^>]*?)(\/?)>/g;
      const attribut = (a: string, n: string): string | undefined => { const i = a.indexOf(` ${n}="`); return i < 0 ? undefined : a.slice(i + n.length + 3, a.indexOf('"', i + n.length + 3)); };
      let [r, c] = [-1, -1];
      for (let m = motif.exec(corps); m; m = motif.exec(corps)) {
        const a = ` ${m[2].replace(/\s+/g, ' ').trim().replace(/'([^'"]*)'/g, '"$1"')}`;
        if (m[1] === 'row') {
          r = attribut(a, 'r') ? Number(attribut(a, 'r')) - 1 : r + 1;
          c = -1;
          if (r >= MAX_ROWS) break;
          const infos: InfosDeLigne = {};
          const [ht, s] = [Number(attribut(a, 'ht')), rangs[Number(attribut(a, 's') ?? 0)]];
          const oui = (n: string) => ['1', 'true'].includes(attribut(a, n) ?? '');
          if (ht > 0 && oui('customHeight')) infos.h = Math.max(4, Math.round((ht * 96) / 72));
          if (oui('customFormat') && s) infos.s = s;
          if (oui('hidden')) { if (filtrées.some((z) => r > z.r1 && r <= z.r2)) infos.f = true; else infos.m = true; }
          if (Object.keys(infos).length) lignes[r] = infos;
          continue;
        }
        const adresse = attribut(a, 'r');
        const position = adresse ? parseAddress(adresse) : { r, c: c + 1 };
        if (!position) continue;
        ({ r, c } = position);
        const nomCellule = address(r, c);
        const s = rangs[Number(attribut(a, 's') ?? 0)] ?? 0;
        // Un style vide compte aussi, là où la ligne ou la colonne en imposerait un autre.
        if (s || lignes[r]?.s || colonnes[c]?.s) formats[nomCellule] = s;
        if (m[3]) continue;
        const finCellule = corps.indexOf('</', motif.lastIndex);
        let limite = corps.slice(motif.lastIndex).search(/<\/(?:\w+:)?c>/);
        if (finCellule < 0 || limite < 0) break;
        limite += motif.lastIndex;
        const dedans = corps.slice(motif.lastIndex, limite);
        motif.lastIndex = limite;
        const type = attribut(a, 't') ?? 'n';
        const v = /<(?:\w+:)?v\b[^>]*>([^<]*)</.exec(dedans)?.[1];
        const code = doc.styles[s]?.n;
        let valeur: Contenu | undefined;
        if (type === 's') valeur = partagés[Number(v)] || undefined;
        else if (type === 'inlineStr') valeur = décoder([...dedans.matchAll(/<(?:\w+:)?t\b[^>]*>([^<]*)</g)].map((t) => t[1]).join('')) || undefined;
        else if (v === undefined) valeur = undefined;
        else if (type === 'str') valeur = décoder(v);
        else if (type === 'b') valeur = v.trim() === '1' || v.trim() === 'true';
        else if (type === 'e') valeur = ({ '#NAME?': '#NOM?', '#VALUE!': '#VALEUR!', '#NUM!': '#NOMBRE!', '#NULL!': '#NUL!' } as Record<string, string>)[v] ?? v;
        else if (type === 'd') { const j = Date.parse(v.endsWith('Z') || /[+-]\d\d:\d\d$/.test(v) ? v : `${v}Z`); valeur = Number.isNaN(j) ? v : (j - Date.UTC(1899, 11, 30)) / 86400000; }
        else if (v.trim() !== '' && Number.isFinite(Number(v))) valeur = Number(v) + (depuis1904 && estFormatDeDate(code) && Number(v) >= 0 ? 1462 : 0);
        const formule = /<(?:\w+:)?f\b([^>]*?)(?:\/>|>([^<]*)<)/.exec(dedans);
        const dansUneMatrice = matrices.find((z) => contient(z, r, c));
        if (!formule) {
          if (valeur === undefined) continue;
          if (dansUneMatrice) valeursDeMatrice.get(dansUneMatrice)!.push([nomCellule, valeur]);
          else f.cellules[nomCellule] = type === 'e' && valeur === '#N/A' ? '=NA()' : typeof valeur === 'string' && valeur.startsWith('=') ? `'${valeur}` : valeur;
          continue;
        }
        const af = ` ${formule[1].trim()}`;
        let texte = décoder(formule[2] ?? '');
        const genre = attribut(af, 't');
        if (genre === 'shared') {
          const si = attribut(af, 'si') ?? '';
          const mère = partagées.get(si);
          if (texte) partagées.set(si, { f: texte, r, c });
          else if (mère) texte = shiftReferences(`=${mère.f}`, r - mère.r, c - mère.c).slice(1);
        }
        if (!texte || genre === 'dataTable') { if (valeur !== undefined) f.cellules[nomCellule] = typeof valeur === 'string' && valeur.startsWith('=') ? `'${valeur}` : valeur; continue; }
        const fr = traduire(r, c)(texte);
        f.cellules[nomCellule] = fr;
        const zone = genre === 'array' ? lireZone(attribut(af, 'ref') ?? '') : null;
        let matrice: { zone: Range; valeurs: [string, Contenu][] } | undefined;
        if (zone && (zone.r1 !== zone.r2 || zone.c1 !== zone.c2)) { matrices.push(zone); valeursDeMatrice.set(zone, []); matrice = { zone, valeurs: valeursDeMatrice.get(zone)! }; }
        inconnus.push({ f: rang, a: nomCellule, v: valeur, ...(genre === 'array' ? { dynamique: true } : {}), ...(matrice ? { matrice } : {}) });
      }
    }

    // Vue : volets figés, quadrillage, zoom, couleur de l'onglet.
    const vue = premier(e, 'sheetViews', 'sheetView');
    if (attr(vue, 'showGridLines') === '0' || attr(vue, 'showGridLines') === 'false') f.sansQuadrillage = true;
    const zoom = attrNombre(vue, 'zoomScale');
    if (zoom && zoom !== 100) f.zoom = Math.max(25, Math.min(400, zoom));
    const volet = premier(vue, 'pane');
    if (volet && /^frozen/.test(attr(volet, 'state') ?? '')) { const [l, c] = [attrNombre(volet, 'ySplit') ?? 0, attrNombre(volet, 'xSplit') ?? 0]; if (l || c) f.figer = { l: Math.min(l, 1000), c: Math.min(c, 200) }; }
    const teinte = couleurExcel(premier(e, 'sheetPr', 'tabColor'), thème);
    if (teinte) f.couleur = teinte;

    const fusions = enfants(premier(e, 'mergeCells'), 'mergeCell').flatMap((m) => { const z = lireZone(attr(m, 'ref') ?? ''); return z && (z.r1 !== z.r2 || z.c1 !== z.c2) ? [écrireZone(z)] : []; });
    if (fusions.length) f.fusions = fusions;

    // Liens et notes.
    const rels = p.relations(partie);
    const liens: Record<string, string> = {};
    for (const h of enfants(premier(e, 'hyperlinks'), 'hyperlink')) {
      const z = lireZone(attr(h, 'ref') ?? '');
      const r = rels.get(attr(h, 'r:id') ?? attr(h, 'id') ?? '');
      const cible = r ? r.cible + (attr(h, 'location') ? `#${attr(h, 'location')}` : '') : attr(h, 'location') ? `#${attr(h, 'location')}` : '';
      if (z && cible && !/^\s*(javascript|data|vbscript):/i.test(cible)) liens[address(z.r1, z.c1)] = cible;
    }
    if (Object.keys(liens).length) f.liens = liens;
    const notes: NonNullable<FeuilleDoc['notes']> = {};
    for (const r of rels.values()) {
      if (r.type === 'comments') {
        const n = p.racine(r.cible);
        const auteurs = enfants(premier(n, 'authors'), 'author').map((x) => x.textContent ?? '');
        for (const x of enfants(premier(n, 'commentList'), 'comment')) {
          const z = lireZone(attr(x, 'ref') ?? '');
          const auteur = auteurs[attrNombre(x, 'authorId') ?? 0] ?? '';
          // Excel répète le nom de l'auteur sur la première ligne de la note.
          const t = descendants(premier(x, 'text'), 't').map((y) => y.textContent ?? '').join('').replace(/\r/g, '');
          if (z) notes[address(z.r1, z.c1)] ??= { auteur, texte: (auteur && t.startsWith(`${auteur}:`) ? t.slice(auteur.length + 1) : t).trim() };
        }
      } else if (r.type === 'threadedComment') {
        const personnes = new Map([...p.relations(chemin).values()].filter((x) => x.type === 'person').flatMap((x) => enfants(p.racine(x.cible), 'person').map((y): [string, string] => [attr(y, 'id') ?? '', attr(y, 'displayName') ?? ''])));
        const fils = new Map<string, { auteur: string; texte: string }>();
        for (const x of enfants(p.racine(r.cible), 'threadedComment')) {
          const z = lireZone(attr(x, 'ref') ?? '');
          if (!z) continue;
          const [a, auteur, t] = [address(z.r1, z.c1), personnes.get(attr(x, 'personId') ?? '') ?? '', premier(x, 'text')?.textContent ?? ''];
          const n = fils.get(a);
          fils.set(a, n ? { ...n, texte: `${n.texte}\n${auteur} : ${t}` } : { auteur, texte: t });
        }
        for (const [a, n] of fils) notes[a] = n;
      }
    }
    for (const a of Object.keys(notes)) if (!notes[a].texte) delete notes[a];
    if (Object.keys(notes).length) f.notes = notes;

    const règles = lireRègles(e, traduire);
    if (règles.length) f.regles = règles;
    const validations = lireValidations(e, traduire);
    if (validations.length) f.validations = validations;
    if (filtre) f.filtre = lireFiltre(filtre);
    habillerTableaux(f, tableaux.filter((t) => t.feuille === nom));
    const impression = lireImpression(e);
    if (impression) f.impression = impression;

    // Images, graphiques et zones de texte.
    const axes = {
      c: new Axe(f.largeurDefaut, new Map(Object.entries(colonnes).flatMap(([k, x]) => (x.m ? [[Number(k), 0]] : x.l ? [[Number(k), x.l]] : []) as [number, number][])), MAX_COLS),
      r: new Axe(f.hauteurDefaut, new Map(Object.entries(lignes).flatMap(([k, x]) => (x.m || x.f ? [[Number(k), 0]] : x.h ? [[Number(k), x.h]] : []) as [number, number][])), MAX_ROWS),
    };
    const objets = [...rels.values()].filter((r) => r.type === 'drawing').flatMap((r) => lireDessin(r.cible, axes, nom));
    if (objets.length) f.objets = objets;
    return f;
  }

  function lireRègles(e: Element, traduire: (r: number, c: number) => (t: string) => string): RègleDeFormat[] {
    const règles: { ordre: number; g: RègleDeFormat }[] = [];
    for (const bloc of descendants(e, 'conditionalFormatting')) {
      const zone = lireZones(attr(bloc, 'sqref') ?? premier(bloc, 'sqref')?.textContent ?? '').map(écrireZone).join(' ');
      const origine = lireZones(zone)[0];
      if (!origine) continue;
      for (const x of enfants(bloc, 'cfRule')) {
        const type = attr(x, 'type') ?? '';
        const formules = enfants(x).filter((y) => y.localName === 'formula' || y.localName === 'f').map((y) => y.textContent ?? '');
        const lire = (t: string | undefined) => champ(t, traduire(origine.r1, origine.c1));
        const style = styles.règles[attrNombre(x, 'dxfId') ?? -1] ?? {};
        const base = { zone, ...(attr(x, 'stopIfTrue') === '1' ? { stop: true as const } : {}) };
        const net = { ...base, style };
        const texte = attr(x, 'text') ?? undefined;
        let g: RègleDeFormat | null = null;
        const bornes = (p: Element | undefined) => {
          const couleurs = enfants(p, 'color').map((c) => couleurExcel(c, thème));
          return enfants(p, 'cfvo').map((v, i) => {
            const t = attr(v, 'type') ?? '';
            const brut = attr(v, 'val') ?? premier(v, 'f')?.textContent ?? '';
            const n = Number(brut);
            return { t: t === 'min' || t === 'autoMin' ? 'min' as const : t === 'max' || t === 'autoMax' ? 'max' as const : t === 'percent' ? 'pct' as const : t === 'percentile' ? 'centile' as const : 'num' as const, ...(brut !== '' && Number.isFinite(n) && !/min|max/i.test(t) ? { v: n } : {}), ...(couleurs[i] ? { c: couleurs[i] } : {}) };
          });
        };
        if (type === 'cellIs') g = { ...net, type: 'valeur', op: OPÉRATEURS[attr(x, 'operator') ?? 'equal'], a: lire(formules[0]), ...(formules[1] ? { b: lire(formules[1]) } : {}) };
        else if (type === 'expression') g = { ...net, type: 'formule', a: traduire(origine.r1, origine.c1)(formules[0] ?? '') };
        else if (type === 'containsText') g = { ...net, type: 'texte', op: 'contient', a: texte };
        else if (type === 'notContainsText') g = { ...net, type: 'texte', op: 'sans', a: texte };
        else if (type === 'beginsWith') g = { ...net, type: 'texte', op: 'debut', a: texte };
        else if (type === 'endsWith') g = { ...net, type: 'texte', op: 'fin', a: texte };
        else if (type === 'containsBlanks') g = { ...net, type: 'vide' };
        else if (type === 'notContainsBlanks') g = { ...net, type: 'nonvide' };
        else if (type === 'containsErrors' || type === 'notContainsErrors') g = { ...net, type: 'formule', a: `=${type === 'containsErrors' ? '' : 'NON('}ESTERREUR(${address(origine.r1, origine.c1)})${type === 'containsErrors' ? '' : ')'}` };
        else if (type === 'duplicateValues') g = { ...net, type: 'doublons' };
        else if (type === 'uniqueValues') g = { ...net, type: 'uniques' };
        else if (type === 'top10') g = { ...net, type: 'rang', op: attr(x, 'bottom') === '1' ? 'bas' : 'haut', n: attrNombre(x, 'rank') ?? 10, ...(attr(x, 'percent') === '1' ? { pct: true as const } : {}) };
        else if (type === 'aboveAverage') g = { ...net, type: 'moyenne', op: attr(x, 'aboveAverage') === '0' ? 'dessous' : 'dessus' };
        else if (type === 'timePeriod') { const op = ({ today: 'aujourdhui', yesterday: 'hier', tomorrow: 'demain', thisWeek: 'semaine', thisMonth: 'mois' } as const)[(attr(x, 'timePeriod') ?? '') as 'today']; if (op) g = { ...net, type: 'date', op }; }
        else if (type === 'colorScale') g = { ...base, type: 'echelle', bornes: bornes(premier(x, 'colorScale')) };
        else if (type === 'dataBar') { const b = premier(x, 'dataBar'); g = { ...base, type: 'barres', bornes: bornes(b).map(({ c: _c, ...y }) => y), couleur: couleurExcel(premier(b, 'color') ?? premier(b, 'fillColor'), thème) ?? '#5b9bd5' }; }
        else if (type === 'iconSet') {
          const jeu = attr(premier(x, 'iconSet'), 'iconSet') ?? '3TrafficLights1';
          const b = bornes(premier(x, 'iconSet'));
          g = { ...base, type: 'icones', jeu: /Arrow|Triangle/.test(jeu) ? 'fleches' : /Star|Rating|Quarter|Box/.test(jeu) ? 'etoiles' : /Sign|Symbol|Flag/.test(jeu) ? 'signes' : 'feux', bornes: b.length > 2 ? [b[b.length > 3 ? 2 : 1], b[b.length - 1]] : b };
        }
        // Les barres sont écrites deux fois (forme ancienne et récente) : une seule est gardée.
        if (g && !(g.type === 'barres' && règles.some((y) => y.g.type === 'barres' && y.g.zone === g.zone))) règles.push({ ordre: attrNombre(x, 'priority') ?? 1e6, g: JSON.parse(JSON.stringify(g)) as RègleDeFormat });
      }
    }
    return règles.sort((a, b) => a.ordre - b.ordre).map((x) => x.g);
  }

  function lireValidations(e: Element, traduire: (r: number, c: number) => (t: string) => string): Validation[] {
    return descendants(e, 'dataValidation').flatMap((v): Validation[] => {
      const zone = lireZones(attr(v, 'sqref') ?? premier(v, 'sqref')?.textContent ?? '').map(écrireZone).join(' ');
      const o = lireZones(zone)[0];
      const type = ({ list: 'liste', whole: 'entier', decimal: 'nombre', date: 'date', time: 'nombre', textLength: 'texte', custom: 'formule' } as Record<string, Validation['type'] | undefined>)[attr(v, 'type') ?? ''];
      if (!o || !type) return [];
      const source = (n: string) => { const x = premier(v, n); return x ? (x.textContent ?? '').trim() : ''; };
      let [a, b] = [champ(source('formula1'), traduire(o.r1, o.c1)), champ(source('formula2'), traduire(o.r1, o.c1))];
      if (type === 'liste' && a && !a.startsWith('=')) a = a.split(',').map((x) => x.trim()).join(';');
      if (type === 'liste' && /^(TRUE;FALSE|VRAI;FAUX)$/i.test(a ?? '')) return [{ zone, type: 'case' }];
      if (type === 'date') [a, b] = [a, b].map((x) => (x && /^\d+(,\d+)?$/.test(x) ? formater(Number(x.replace(',', '.')), 'dd/mm/yyyy').texte : x));
      const base = { zone, ...(attr(v, 'prompt') ? { aide: décoder(attr(v, 'prompt')!) } : {}), ...(attr(v, 'error') ? { erreur: décoder(attr(v, 'error')!) } : {}), ...(['warning', 'information'].includes(attr(v, 'errorStyle') ?? '') || attr(v, 'showErrorMessage') !== '1' ? { souple: true as const } : {}) };
      return [{ ...base, type, ...(type === 'liste' || type === 'formule' ? {} : { op: (OPÉRATEURS[attr(v, 'operator') ?? 'between'] ?? 'entre') as Validation['op'] }), ...(a ? { a } : {}), ...(b ? { b } : {}) }];
    });
  }

  function lireFiltre(e: Element): Filtre | undefined {
    const z = lireZone(attr(e, 'ref') ?? '');
    if (!z) return undefined;
    const colonnes: Filtre['colonnes'] = {};
    for (const c of enfants(e, 'filterColumn')) {
      const k = attr(c, 'colId') ?? '';
      const f = premier(c, 'filters');
      const l = enfants(premier(c, 'customFilters'), 'customFilter');
      if (f && !enfants(f, 'dateGroupItem').length) colonnes[k] = { valeurs: [...enfants(f, 'filter').map((x) => attr(x, 'val') ?? ''), ...(attr(f, 'blank') === '1' ? [''] : [])] };
      else if (l.length) {
        const brut = attr(l[0], 'val') ?? '';
        const op = OPÉRATEURS[attr(l[0], 'operator') ?? 'equal'] ?? '=';
        const joker = /^\*(.*)\*$/.exec(brut);
        const [début, fin] = [/^([^*]+)\*$/.exec(brut), /^\*([^*]+)$/.exec(brut)];
        colonnes[k] = l.length === 2 && op === '>=' ? { cond: { op: 'entre', a: brut.replace('.', ','), b: (attr(l[1], 'val') ?? '').replace('.', ',') } } : { cond: joker ? { op: op === '<>' ? 'sans' : 'contient', a: joker[1] } : début ? { op: 'debut', a: début[1] } : fin ? { op: 'fin', a: fin[1] } : { op: op as '=', a: /^-?\d+\.\d+$/.test(brut) ? brut.replace('.', ',') : brut } };
      }
    }
    return { zone: écrireZone(z), colonnes };
  }

  /** Les tableaux d'Excel ont un habillage que le fichier ne détaille pas : on en donne une version proche. */
  function habillerTableaux(f: FeuilleDoc, liste: typeof tableaux): void {
    for (const t of liste) {
      if (t.filtre && !f.filtre) f.filtre = lireFiltre(t.filtre);
      const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(t.style);
      if (!m || (t.zone.r2 - t.zone.r1) * (t.zone.c2 - t.zone.c1) > 200000) continue;
      const n = (Number(m[2]) - 1) % 7;
      const teinte = thème.couleurs[n ? `accent${n}` : 'dk1'] ?? '#4472c4';
      const clair = `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(teinte.slice(i, i + 2), 16)) * 0.2).toString(16).padStart(2, '0')).join('')}`;
      const plein = m[1] !== 'Light' || Number(m[2]) > 7;
      const rang = new Map<string, number>();
      for (let r = t.zone.r1; r <= t.zone.r2; r++) {
        const genre = t.entête && r === t.zone.r1 ? 'entête' : t.total && r === t.zone.r2 ? 'total' : t.bandes && (r - t.zone.r1 - (t.entête ? 1 : 0)) % 2 === 0 ? 'bande' : '';
        if (!genre) continue;
        const ajout: Style = genre === 'entête' ? (plein ? { b: true, f: teinte, c: '#ffffff' } : { b: true, g: { b: { t: 'thin', c: teinte } } }) : genre === 'total' ? { b: true, g: { h: { t: 'double', c: teinte } } } : { f: clair };
        for (let c = t.zone.c1; c <= t.zone.c2; c++) {
          const a = address(r, c);
          const avant = f.formats?.[a] ?? 0;
          const s = doc.styles[avant];
          if (s.f) continue;
          const k = `${avant}|${genre}`;
          let i = rang.get(k);
          if (i === undefined) rang.set(k, (i = doc.styles.push({ ...ajout, ...s, ...(ajout.g || s.g ? { g: { ...ajout.g, ...s.g } } : {}), ...(genre === 'entête' && plein && ajout.c ? { c: ajout.c } : {}) }) - 1));
          (f.formats ??= {})[a] = i;
        }
      }
    }
  }

  function lireImpression(e: Element): Impression | undefined {
    const [marges, page, options, entête] = [premier(e, 'pageMargins'), premier(e, 'pageSetup'), premier(e, 'printOptions'), premier(e, 'headerFooter')];
    const d = impressionParDéfaut();
    const marge = (k: string, défaut: number) => { const v = attrNombre(marges, k); return v === undefined ? défaut : Math.round(v * 254) / 10; };
    // Les marges d'origine d'Excel, sans autre réglage : la feuille garde les nôtres.
    if (!page && !options && !entête && (!marges || (marge('left', 0) === 17.8 && marge('top', 0) === 19.1))) return undefined;
    const ajusté = estOui(premier(e, 'sheetPr', 'pageSetUpPr'), 'fitToPage') && attr(premier(e, 'sheetPr', 'pageSetUpPr'), 'fitToPage') !== null;
    const bande = (n: string) => lireBande(premier(entête, n)?.textContent ?? '');
    return {
      ...d,
      papier: PAPIERS[attrNombre(page, 'paperSize') ?? 9] ?? 'a4',
      paysage: attr(page, 'orientation') === 'landscape',
      marges: { haut: marge('top', d.marges.haut), droite: marge('right', d.marges.droite), bas: marge('bottom', d.marges.bas), gauche: marge('left', d.marges.gauche) },
      ajuster: ajusté ? (attr(page, 'fitToHeight') === '0' ? 'largeur' : 'page') : null,
      echelle: attrNombre(page, 'scale') ?? 100,
      quadrillage: attr(options, 'gridLines') === '1',
      entetes: attr(options, 'headings') === '1',
      centrer: attr(options, 'horizontalCentered') === '1',
      entete: bande('oddHeader'),
      pied: bande('oddFooter'),
    };
  }

  function lireDessin(partie: string, axes: { c: Axe; r: Axe }, feuille: string): Objet[] {
    const EMU = 9525;
    const rels = p.relations(partie);
    const objets: Objet[] = [];
    for (const ancre of enfants(p.racine(partie))) {
      if (!/Anchor$/.test(ancre.localName)) continue;
      const point = (n: string) => { const m = premier(ancre, n); const v = (k: string) => Number(premier(m, k)?.textContent ?? 0) || 0; return m ? { c: v('col'), dx: v('colOff') / EMU, r: v('row'), dy: v('rowOff') / EMU } : null; };
      const [de, à, taille, pos] = [point('from'), point('to'), premier(ancre, 'ext'), premier(ancre, 'pos')];
      const [x0, y0] = [(attrNombre(pos, 'x') ?? 0) / EMU, (attrNombre(pos, 'y') ?? 0) / EMU];
      const place = de ?? { c: axes.c.à(x0), r: axes.r.à(y0), dx: x0 - axes.c.position(axes.c.à(x0)), dy: y0 - axes.r.position(axes.r.à(y0)) };
      const l = à ? axes.c.position(à.c) + à.dx - axes.c.position(place.c) - place.dx : (attrNombre(taille, 'cx') ?? 0) / EMU;
      const h = à ? axes.r.position(à.r) + à.dy - axes.r.position(place.r) - place.dy : (attrNombre(taille, 'cy') ?? 0) / EMU;
      const base = { r: Math.min(place.r, MAX_ROWS - 1), c: Math.min(place.c, MAX_COLS - 1), dx: Math.max(0, Math.round(place.dx)), dy: Math.max(0, Math.round(place.dy)), l: Math.max(8, Math.round(l)), h: Math.max(8, Math.round(h)) };
      const id = () => `o${objets.length + 1}-${base.r}-${base.c}`;
      const image = premier(ancre, 'pic');
      const cadre = premier(ancre, 'graphicFrame') ?? descendants(ancre, 'graphicFrame')[0];
      const forme = premier(ancre, 'sp');
      const alt = attr(descendants(ancre, 'cNvPr')[0], 'descr') ?? undefined;
      if (image ?? descendants(ancre, 'pic')[0]) {
        const pic = image ?? descendants(ancre, 'pic')[0];
        const cible = rels.get(attr(descendants(pic, 'blip')[0], 'r:embed') ?? attr(descendants(pic, 'blip')[0], 'embed') ?? '');
        const adresse = cible && !cible.externe ? p.image(cible.cible) : null;
        if (adresse) objets.push({ id: id(), ...base, image: adresse, ...(alt ? { alt } : {}) });
        else manques.add('des images dans un format ancien (EMF, WMF)');
      } else if (cadre) {
        const cible = rels.get(attr(descendants(cadre, 'chart')[0], 'r:id') ?? attr(descendants(cadre, 'chart')[0], 'id') ?? '');
        const lu = cible?.type === 'chart' ? lireGraphique(p.racine(cible.cible), thème) : null;
        if (!lu) { manques.add('certains graphiques'); continue; }
        const { graphique: g, refs } = lu;
        const zone = (t: string | undefined): string | undefined => { const x = t ? lireRéférence(t.replace(/^\(|\)$/g, '').split(/,(?![^']*'!)/)[0]) : null; const n = x && (x.feuille === null ? feuille : nomRéel.get(x.feuille)); return x && n ? écrireRéférence(n, x.zone) : undefined; };
        const series = g.séries.flatMap((s, i) => { const valeurs = zone(refs.séries[i]?.valeurs); const nom = zone(refs.séries[i]?.nom); const x = zone(refs.séries[i]?.x); return valeurs ? [{ valeurs, ...(nom ? { nom: `=${nom}` } : s.nom ? { nom: s.nom } : {}), ...(x ? { x } : {}), ...(s.couleur && s.couleur !== couleurDeRang(i) ? { couleur: s.couleur } : {}) }] : []; });
        // Un graphique dont les données ne sont pas dans le classeur est gardé en image.
        if (!series.length) { objets.push({ id: id(), ...base, image: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(dessinerGraphique(g, base.l, base.h))))}`, ...(g.titre ? { alt: g.titre } : {}) }); continue; }
        const catégories = zone(refs.catégories);
        objets.push({ id: id(), ...base, graphique: { type: g.type, ...(g.titre ? { titre: g.titre } : {}), ...(catégories ? { categories: catégories } : {}), series, ...(g.légende ? { legende: g.légende } : {}), ...(g.étiquettes ? { etiquettes: true } : {}), ...(g.titreX ? { titreX: g.titreX } : {}), ...(g.titreY ? { titreY: g.titreY } : {}), ...(g.grille === false ? { sansGrille: true } : {}), ...(g.min !== undefined ? { min: g.min } : {}), ...(g.max !== undefined ? { max: g.max } : {}) } });
      } else if (forme) {
        const texte = enfants(premier(forme, 'txBody'), 'p').map((x) => descendants(x, 't').map((t) => t.textContent ?? '').join('')).join('\n').trim();
        const [fond, bord] = [couleurDrawingML(premier(forme, 'spPr', 'solidFill'), thème, CORRESPONDANCE), couleurDrawingML(premier(forme, 'spPr', 'ln', 'solidFill'), thème, CORRESPONDANCE)];
        if (texte) objets.push({ id: id(), ...base, texte, ...(fond ? { fond: fond.hex } : {}), ...(bord ? { bord: bord.hex } : {}) });
        else manques.add('des dessins et des formes');
      }
    }
    return objets;
  }
}

/**
 * Refait tous les calculs et les compare aux résultats écrits dans le fichier : là où Text to One donne une erreur et pas Excel,
 * le résultat d'Excel est gardé. Le classeur montre ainsi les mêmes valeurs qu'à l'origine.
 */
function vérifierCalculs(doc: SheetDoc, formules: FormuleLue[]): void {
  if (!formules.length) return;
  // Les noms qui montrent un autre classeur ne se calculent pas ici.
  const ailleurs = (doc.noms ?? []).filter((n) => n.ref.includes('[')).map((n) => n.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const externes = ailleurs.length ? new RegExp(`(?<![\\wÀ-ÿ.])(${ailleurs.join('|')})(?![\\wÀ-ÿ.(!])`, 'i') : null;
  const figer = (x: FormuleLue) => {
    const f = doc.feuilles[x.f];
    (f.resultats ??= {})[x.a] = x.v ?? '';
    for (const [a, v] of x.matrice?.valeurs ?? []) if (a !== x.a) f.cellules[a] = typeof v === 'string' && v.startsWith('=') ? `'${v}` : v;
  };
  // Une formule ordinaire ne remplit que sa cellule : si la nôtre s'étale, elle prenait la cellule de sa ligne.
  const recouper = (x: FormuleLue, sûr = false): boolean => {
    const a = parseAddress(x.a)!;
    const f = intersecter(doc.feuilles[x.f].cellules[x.a] as string, a.r, a.c, sûr);
    if (f) doc.feuilles[x.f].cellules[x.a] = f;
    return !!f;
  };
  const reste = formules.filter((x) => {
    const t = doc.feuilles[x.f].cellules[x.a];
    if (!estFormule(t)) return false;
    if (saitCalculer(t) && !/'[^']*:[^']*'!|[\wÀ-ÿ]:[\wÀ-ÿ]+!/.test(t) && !(externes && externes.test(t))) {
      if (!x.dynamique) recouper(x, true);
      return true;
    }
    figer(x);
    return false;
  });
  // Une formule figée peut en débloquer d'autres : deux passages suffisent en pratique.
  for (let passage = 0; passage < 3; passage++) {
    const c = new Classeur(doc);
    let changé = false;
    for (const x of reste) {
      const f = doc.feuilles[x.f];
      if (f.resultats?.[x.a] !== undefined) continue;
      const { r, c: k } = parseAddress(x.a)!;
      const v = c.valeur(r, k, c.feuilles[x.f]);
      const erreur = typeof v === 'object' && v !== null;
      const f0 = c.feuilles[x.f];
      if (!x.matrice && !x.essayée && (erreur || (!x.dynamique && c.étalement(r, k, f0)))) { x.essayée = true; if (recouper(x)) { changé = true; continue; } }
      const attendue = typeof x.v === 'string' && /^#(N\/A|[A-ZÉ/0-9]+[!?])$/.test(x.v);
      if (erreur && !attendue && x.v !== undefined) { figer(x); changé = true; continue; }
      if (x.matrice && !erreur) {
        const z = c.étalement(r, k, c.feuilles[x.f]);
        const m = x.matrice.zone;
        if (!z || z.r2 !== m.r2 || z.c2 !== m.c2) { figer(x); changé = true; }
      }
    }
    if (!changé) break;
  }
}
