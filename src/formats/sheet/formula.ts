import { fonctionsConnues, versAnglais, versFrançais } from './fonctions';
import { MAX_COLS, MAX_ROWS, citerFeuille, colIndex, colName, parseAddress, type Range } from './model';

// L'utilisateur écrit les formules en français (« =SOMME(A1;B1) »), les fichiers les gardent en anglais (« SUM(A1,B1) »).

/** Découpe une formule : textes entre guillemets et noms de feuilles entre apostrophes d'un côté (à ne pas toucher), code de l'autre. */
function morceaux(formule: string): { code: boolean; valeur: string }[] {
  return [...formule.matchAll(/("(?:[^"]|"")*"?)|('(?:[^']|'')*'(?=!))|((?:[^"']|'(?!(?:[^']|'')*'!))+)/g)].map((m) => ({ code: m[3] !== undefined, valeur: m[0] }));
}
export const surLeCode = (formule: string, f: (code: string) => string): string => morceaux(formule).map((m) => (m.code ? f(m.valeur) : m.valeur)).join('');

export const NOM_DE_FONCTION = /([A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*)(?=\()/g;
const ERREURS: [string, string][] = [['#NOM?', '#NAME?'], ['#VALEUR!', '#VALUE!'], ['#NOMBRE!', '#NUM!'], ['#NUL!', '#NULL!'], ['#EPARS!', '#SPILL!']];
export const RÉCENTES = new Set(
  ('ACOT ACOTH AGGREGATE ARABIC BASE BETA.DIST BETA.INV BINOM.DIST BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH ' +
    'COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FLOOR.MATH FLOOR.PRECISE FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS HYPGEOM.DIST IFNA IFS ISFORMULA ISOWEEKNUM ' +
    'LOGNORM.DIST LOGNORM.INV MAXIFS MINIFS MODE.SNGL NEGBINOM.DIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.INC PHI POISSON.DIST QUARTILE.EXC QUARTILE.INC RANK.AVG RANK.EQ RRI SEC SECH SHEET SHEETS ' +
    'SKEW.P STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TEXTJOIN UNICHAR UNICODE VAR.P VAR.S WEIBULL.DIST XLOOKUP XMATCH XOR Z.TEST SEQUENCE SORTBY UNIQUE TAKE DROP CHOOSECOLS CHOOSEROWS TOCOL TOROW VSTACK HSTACK TEXTBEFORE TEXTAFTER LET').split(' '),
);

/** « =SI(A1>0,5;SOMME(A1:B1);"non, merci") » → « =IF(A1>0.5,SUM(A1:B1),"non, merci") ». */
export function frToEnFormula(formule: string, options: { préfixes?: boolean } = {}): string {
  if (options.préfixes && AVEC_LET.test(formule)) formule = nommerLet(formule, (n) => `_xlpm.${n}`);
  return surLeCode(formule, (code) => {
    let c = code.replace(NOM_DE_FONCTION, (nom) => {
      const en = versAnglais.get(nom.toUpperCase()) ?? nom;
      if (!options.préfixes) return en;
      return en === 'FILTER' || en === 'SORT' ? `_xlfn._xlws.${en}` : RÉCENTES.has(en) ? `_xlfn.${en}` : en;
    });
    for (const [fr, en] of ERREURS) c = c.split(fr).join(en);
    return c.replace(/\bVRAI\b(?!\()/gi, 'TRUE').replace(/\bFAUX\b(?!\()/gi, 'FALSE').replace(/,/g, '.').replace(/;/g, ',').replace(/\|/g, ';');
  });
}

/** L'inverse : « =IF(A1>0.5,SUM(A1:B1),"non") » → « =SI(A1>0,5;SOMME(A1:B1);"non") ». */
export function enToFrFormula(formule: string): string {
  let accolades = 0;
  return surLeCode(formule, (code) => {
    let c = code.replace(/_xlfn\.|_xlws\.|_xludf\.|_xlpm\./g, '').replace(NOM_DE_FONCTION, (nom) => versFrançais.get(nom.toUpperCase()) ?? nom);
    for (const [fr, en] of ERREURS) c = c.split(en).join(fr);
    c = c.replace(/\bTRUE\b(?!\()/gi, 'VRAI').replace(/\bFALSE\b(?!\()/gi, 'FAUX');
    let sortie = '';
    for (const s of c) {
      if (s === '{') accolades++;
      if (s === '}') accolades--;
      sortie += s === ',' ? ';' : s === ';' && accolades > 0 ? '|' : s;
    }
    return sortie.replace(/(\d)\.(\d)/g, '$1,$2').replace(/(^|[^\w.])\.(\d)/g, '$1,$2');
  });
}

/** Ce que l'utilisateur a tapé, mis au propre : noms anglais ou accentués traduits, parenthèses fermées. */
export function mettreAuPropre(formule: string): string {
  const connues = fonctionsConnues();
  let ouvertes = 0;
  const f = surLeCode(formule, (code) => {
    const c = code.replace(NOM_DE_FONCTION, (nom) => {
      const haut = nom.toUpperCase();
      if (connues.has(haut)) return haut;
      const nu = haut.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (connues.has(nu)) return nu;
      return ({ 'MAX.SI': 'MAX.SI.ENS', 'MIN.SI': 'MIN.SI.ENS', CONCATENATE: 'CONCATENER' } as Record<string, string>)[nu] ?? versFrançais.get(haut) ?? nom;
    });
    for (const s of c) ouvertes += s === '(' ? 1 : s === ')' ? -1 : 0;
    return c;
  });
  return ouvertes > 0 ? f + ')'.repeat(ouvertes) : f;
}

/** Les noms de fonctions d'une formule (en français). */
export const fonctionsDe = (formule: string): string[] => morceaux(formule).flatMap((m) => (m.code ? [...m.valeur.matchAll(NOM_DE_FONCTION)].map((x) => x[1].toUpperCase()) : []));

// ---------- Ce que le moteur de calcul n'écrit pas comme Excel ----------

const AVEC_LET = /(?<![\wÀ-ÿ.])LET\(/i;
const AVEC_DÉCALER = /(?<![\wÀ-ÿ.:])DECALER\(/gi;
/** Vrai si la formule est réécrite avant d'être donnée au moteur : son texte ne peut alors pas être relu chez lui. */
export const estRéécrite = (formule: string): boolean => /(?<![\wÀ-ÿ.])(LET|DECALER)\(/i.test(formule);

/** Les arguments d'un appel dont la parenthèse s'ouvre juste avant `début`, et la place de la parenthèse qui le ferme. */
function lireArguments(formule: string, début: number): { args: string[]; fin: number } | null {
  const args: string[] = [];
  let [départ, niveau, guillemet] = [début, 0, ''];
  for (let i = début; i < formule.length; i++) {
    const s = formule[i];
    if (guillemet) { if (s === guillemet) guillemet = ''; continue; }
    if (s === '"' || s === "'") guillemet = s;
    else if (s === '(' || s === '{') niveau++;
    else if (s === ';' && !niveau) { args.push(formule.slice(départ, i)); départ = i + 1; }
    else if (s === ')' || s === '}') {
      if (!niveau) return { args: [...args, formule.slice(départ, i)], fin: i };
      niveau--;
    }
  }
  return null;
}
const nomSeul = (nom: string): RegExp => new RegExp(`(?<![\\wÀ-ÿ.!$])${nom.replace(/[.\\]/g, '\\$&')}(?![\\wÀ-ÿ.(!])`, 'gi');
const remplacerNom = (formule: string, nom: string, par: string): string => surLeCode(formule, (c) => c.replace(nomSeul(nom), () => par));

/** « LET(x;A1*2;x+1) » → « ((A1*2)+1) » : chaque nom laisse la place à sa valeur. */
function développerLet(formule: string): string {
  let f = formule;
  for (let tour = 0; tour < 40 && f.length < 30000; tour++) {
    const m = AVEC_LET.exec(f);
    const lu = m && lireArguments(f, m.index + m[0].length);
    if (!m || !lu || lu.args.length < 3 || lu.args.length % 2 === 0) return f;
    const a = lu.args.map((x) => x.trim());
    for (let i = 0; i + 1 < a.length; i += 2) {
      const valeur = /^[\w$.,:!'À-ÿ]+$/.test(a[i + 1]) ? a[i + 1] : `(${a[i + 1]})`;
      for (let j = i + 2; j < a.length; j++) if (j % 2 || j === a.length - 1) a[j] = remplacerNom(a[j], a[i], valeur);
    }
    f = `${f.slice(0, m.index)}(${a[a.length - 1]})${f.slice(lu.fin + 1)}`;
  }
  return f;
}
/** Renomme les variables d'un LET (Excel leur met un préfixe dans ses fichiers). */
function nommerLet(formule: string, renommer: (nom: string) => string): string {
  const m = AVEC_LET.exec(formule);
  const lu = m && lireArguments(formule, m.index + m[0].length);
  if (!m || !lu) return formule;
  let corps = formule.slice(m.index + m[0].length, lu.fin);
  for (let i = 0; i + 1 < lu.args.length; i += 2) corps = remplacerNom(corps, lu.args[i].trim(), renommer(lu.args[i].trim()));
  return formule.slice(0, m.index + m[0].length) + corps + formule.slice(lu.fin);
}

/** Le moteur refuse les noms qui finissent par un chiffre (« taux1 ») : il les connaît sous un autre nom. */
export const nomPourMoteur = (nom: string): string => (/^[A-Za-z]+\d+$/.test(nom) ? `_tto_${nom}` : nom);
const NOM_À_CHIFFRE = /(?<![\wÀ-ÿ.$!':])[A-Za-z]{3,}\d+(?![\wÀ-ÿ.(!:'])/g;
/** Le moteur ne connaît pas les guillemets doublés dans un texte, ni une barre oblique inverse à la fin. */
const texteDuMoteur = (t: string): string => {
  if (!t.includes('""') && !t.endsWith('\\"')) return t;
  const corps = t.slice(1, t.length > 1 && t.endsWith('"') ? -1 : undefined);
  return `(${corps.split(/(""|\\)/).map((m) => (m === '""' ? 'CAR(34)' : m === '\\' ? 'CAR(92)' : `"${m}"`)).filter((m, i, l) => m !== '""' || l.length === 1).join('&')})`;
};

/** La formule telle que le moteur sait la calculer (`nommée` : la formule cachée derrière un nom). */
export function pourMoteur(formule: string, nommée = false): string {
  const f = AVEC_LET.test(formule) ? développerLet(formule) : formule;
  const seule = nommée ? undefined : /^=\s*\(*([^()]*:[^()]*?)\)*\s*$/.exec(f)?.[1];
  if (seule && seule.length < 200) {
    const [x, y] = références(`=${seule}`);
    if (x && !y && x.forme !== 'cellule' && x.début === 1 && x.fin === seule.length + 1) return `=TTO.ZONE(${seule})`;
  }
  // Dans une matrice écrite à la main ({VRAI;FAUX}), le moteur ne reconnaît que VRAI().
  const matrice = f.includes('{');
  return morceaux(f).map((m) => {
    if (!m.code) return m.valeur.startsWith('"') ? texteDuMoteur(m.valeur) : m.valeur;
    const code = m.valeur.replace(AVEC_DÉCALER, 'TTO.DECALER(').replace(NOM_À_CHIFFRE, (n) => (parseAddress(n) ? n : `_tto_${n}`));
    return matrice ? code.replace(/(?<![\wÀ-ÿ.])(VRAI|FAUX)(?![\wÀ-ÿ.(])/gi, '$1()') : code;
  }).join('');
}

/** Au-delà, une zone est ramenée à la partie remplie de la feuille avant d'être calculée. */
const [HAUTE, LARGE] = [20_000, 2_000];
/**
 * « =RECHERCHEV(A1;Feuille!A$2:D$1048576;2) » : le moteur créerait des millions de cellules vides. Les zones démesurées sont coupées à `limite`,
 * qui dépasse toujours le contenu du classeur, sauf là où les cellules vides comptent (LIGNES, NB.VIDE, comparaison à "").
 */
export function bornerZones(formule: string, limite: { r: number; c: number }): string {
  if (!/\d{5}|:\$?[A-Z]{3}/i.test(formule)) return formule;
  return transformerRéférences(formule, (x) => {
    const z = { ...x.zone };
    if (x.forme !== 'colonnes' && z.r2 >= limite.r && z.r2 - z.r1 > HAUTE) z.r2 = Math.max(z.r1, limite.r - 1);
    if (x.forme !== 'lignes' && z.c2 >= limite.c && z.c2 - z.c1 > LARGE) z.c2 = Math.max(z.c1, limite.c - 1);
    if (z.r2 === x.zone.r2 && z.c2 === x.zone.c2) return x;
    return /^(LIGNES|COLONNES|NB\.VIDE)$/.test(autourDe(formule, x.début)) || /^\)*\s*[=;]\s*""/.test(formule.slice(x.fin)) ? x : { ...x, zone: z };
  });
}

const SUR_UNE_VALEUR = new Set('SI SIERREUR SI.NON.DISP ABS ARRONDI ARRONDI.SUP ARRONDI.INF ENT RACINE GAUCHE DROITE STXT NBCAR MAJUSCULE MINUSCULE NOMPROPRE SUPPRESPACE TEXTE CNUM ANNEE MOIS JOUR HEURE MINUTE SECONDE JOURSEM SUBSTITUE REMPLACER CHERCHE TROUVE EXACT ESTVIDE ESTNUM ESTTEXTE ESTERREUR ESTNA NON MOD PUISSANCE EXP LN LOG LOG10 REPT CONCATENER TEXTE.AVANT TEXTE.APRES DATE FIN.MOIS MOIS.DECALER PLAFOND PLANCHER'.split(' '));
/** La fonction qui entoure une place de la formule ; vide si elle est au premier niveau. */
function autourDe(formule: string, place: number): string {
  let niveau = 0;
  for (let i = place - 1; i > 0; i--) {
    if (formule[i] === ')') niveau++;
    else if (formule[i] === '(' && niveau-- === 0) {
      const nom = /([\wÀ-ÿ.]*)$/.exec(formule.slice(0, i))![1].toUpperCase();
      if (nom) return nom;
      niveau = 0;
    }
  }
  return '';
}
/** Vrai si la formule calcule sur des zones entières (« =SOMME(A1:A3*B1:B3) ») : Excel doit alors la lire comme une formule de tableau. */
export const demandeTableau = (formule: string): boolean =>
  références(formule).some((x) => {
    if (x.forme === 'cellule' || (x.zone.r1 === x.zone.r2 && x.zone.c1 === x.zone.c2)) return false;
    const autour = autourDe(formule, x.début);
    if (!autour || SUR_UNE_VALEUR.has(autour)) return true;
    return autour !== 'SOMMEPROD' && (/[-+*/^&=<>]\s*\(*$/.test(formule.slice(1, x.début)) || /^\)*\s*[-+*/^&=<>]/.test(formule.slice(x.fin)));
  });

/**
 * Avant Excel 365, une formule simple qui cite toute une colonne (« =A:A*2 ») n'en prend que la cellule de sa ligne.
 * Renvoie la formule écrite avec ces cellules, ou null si une zone n'en a pas. `prudent` laisse les zones qu'un SI peut rendre entières.
 */
export function intersecter(formule: string, r: number, c: number, prudent = false): string | null {
  let sûr = true;
  const f = transformerRéférences(formule, (x) => {
    if (x.forme === 'cellule') return x;
    // La fonction qui entoure la zone : une somme garde toute la zone, un calcul sur une valeur n'en veut qu'une cellule.
    const autour = autourDe(formule, x.début);
    if (autour && !SUR_UNE_VALEUR.has(autour)) return x;
    if (prudent && /^(SI|SIERREUR|SI\.NON\.DISP)$/.test(autour) && /[;(]\s*$/.test(formule.slice(0, x.début)) && /^\s*[;)]/.test(formule.slice(x.fin))) return x;
    const z = x.zone;
    const cellule = z.c1 === z.c2 && r >= z.r1 && r <= z.r2 ? { r, c: z.c1 } : z.r1 === z.r2 && c >= z.c1 && c <= z.c2 ? { r: z.r1, c } : null;
    if (!cellule) { sûr = false; return x; }
    return { feuille: x.feuille, forme: 'cellule', fixe: [z.c1 === z.c2, z.r1 === z.r2, false, false], zone: { r1: cellule.r, c1: cellule.c, r2: cellule.r, c2: cellule.c } };
  });
  return sûr && f !== formule ? f : null;
}

// ---------- Références ----------

export interface RéférenceDeFormule {
  feuille: string | null;
  zone: Range;
  /** Ce qui porte un « $ » : colonne et ligne de début, colonne et ligne de fin. */
  fixe: [boolean, boolean, boolean, boolean];
  /** Une cellule, une plage, des colonnes entières ou des lignes entières. */
  forme: 'cellule' | 'plage' | 'colonnes' | 'lignes';
  début: number;
  fin: number;
}

const CELLULE = '\\$?[A-Za-z]{1,3}\\$?[1-9]\\d{0,6}';
const RÉFÉRENCE = new RegExp(`(?<![\\w.$À-ÿ'!:])(?:('(?:[^']|'')*'|[A-Za-zÀ-ÿ_][\\wÀ-ÿ.]*)!)?(${CELLULE}:${CELLULE}|${CELLULE}|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}|\\$?[1-9]\\d{0,6}:\\$?[1-9]\\d{0,6})(?![\\w(.À-ÿ!:])`, 'g');

/** Toutes les références d'une formule, avec leur place dans le texte. */
export function références(formule: string): RéférenceDeFormule[] {
  if (!formule.startsWith('=')) return [];
  // Les textes entre guillemets sont masqués, à longueur égale, pour garder les positions.
  const masquée = formule.replace(/"(?:[^"]|"")*"?/g, (t) => '\u0001'.repeat(t.length));
  const liste: RéférenceDeFormule[] = [];
  for (const m of masquée.matchAll(RÉFÉRENCE)) {
    const feuille = m[1] ? (m[1].startsWith("'") ? m[1].slice(1, -1).replace(/''/g, "'") : m[1]) : null;
    const [a, b = a] = m[2].split(':');
    const lire = (t: string) => /^(\$?)([A-Za-z]{0,3})(\$?)(\d*)$/.exec(t)!;
    const [p, q] = [lire(a), lire(b)];
    const forme = p[2] && p[4] ? (m[2].includes(':') ? 'plage' : 'cellule') : p[2] ? 'colonnes' : 'lignes';
    const [c1, c2] = [p[2] ? colIndex(p[2]) : 0, q[2] ? colIndex(q[2]) : MAX_COLS - 1];
    const [r1, r2] = [p[4] ? Number(p[4]) - 1 : 0, q[4] ? Number(q[4]) - 1 : MAX_ROWS - 1];
    if (c1 >= MAX_COLS || c2 >= MAX_COLS || r1 >= MAX_ROWS || r2 >= MAX_ROWS) continue;
    // Pour « $5:$7 », le « $ » se lit devant le numéro de ligne, qui occupe alors la première place.
    const lignes = forme === 'lignes';
    liste.push({ feuille, forme, début: m.index, fin: m.index + m[0].length, zone: { r1, c1, r2, c2 }, fixe: lignes ? [false, a.startsWith('$'), false, b.startsWith('$')] : [!!p[1], !!p[3], !!q[1], !!q[3]] });
  }
  return liste;
}

export function écrireRéférenceDeFormule(r: Pick<RéférenceDeFormule, 'feuille' | 'zone' | 'fixe' | 'forme'>): string {
  const [fc1, fr1, fc2, fr2] = r.fixe;
  const { zone: z } = r;
  const colonne = (c: number, f: boolean) => (f ? '$' : '') + colName(c);
  const ligne = (l: number, f: boolean) => `${f ? '$' : ''}${l + 1}`;
  const corps =
    r.forme === 'cellule' ? colonne(z.c1, fc1) + ligne(z.r1, fr1)
    : r.forme === 'colonnes' ? `${colonne(z.c1, fc1)}:${colonne(z.c2, fc2)}`
    : r.forme === 'lignes' ? `${ligne(z.r1, fr1)}:${ligne(z.r2, fr2)}`
    : `${colonne(z.c1, fc1)}${ligne(z.r1, fr1)}:${colonne(z.c2, fc2)}${ligne(z.r2, fr2)}`;
  return `${r.feuille === null ? '' : `${citerFeuille(r.feuille)}!`}${corps}`;
}

/** Réécrit chaque référence ; `null` la remplace par #REF!. */
export function transformerRéférences(formule: string, changer: (r: RéférenceDeFormule) => Pick<RéférenceDeFormule, 'feuille' | 'zone' | 'fixe' | 'forme'> | null): string {
  let sortie = '';
  let fin = 0;
  for (const r of références(formule)) {
    const n = changer(r);
    sortie += formule.slice(fin, r.début) + (n === r ? formule.slice(r.début, r.fin) : n ? écrireRéférenceDeFormule(n) : '#REF!');
    fin = r.fin;
  }
  return sortie + formule.slice(fin);
}

/**
 * Décale les références relatives d'une formule (« =A1+B$2 » copiée une ligne plus bas devient « =A2+B$2 »),
 * comme quand on copie-colle ou qu'on recopie. Une référence qui sortirait de la feuille devient #REF!.
 */
export function shiftReferences(formule: string, lignes: number, colonnes: number): string {
  if (!lignes && !colonnes) return formule;
  return transformerRéférences(formule, (r) => {
    const [fc1, fr1, fc2, fr2] = r.fixe;
    const z = { ...r.zone };
    if (r.forme !== 'lignes') {
      if (!fc1) z.c1 += colonnes;
      if (!(r.forme === 'cellule' ? fc1 : fc2)) z.c2 += colonnes;
    }
    if (r.forme !== 'colonnes') {
      if (!fr1) z.r1 += lignes;
      if (!(r.forme === 'cellule' ? fr1 : fr2)) z.r2 += lignes;
    }
    if (z.c1 < 0 || z.r1 < 0 || z.c2 < 0 || z.r2 < 0 || z.c1 >= MAX_COLS || z.c2 >= MAX_COLS || z.r1 >= MAX_ROWS || z.r2 >= MAX_ROWS) return null;
    return { ...r, zone: z };
  });
}

/** Fait tourner les « $ » de la référence où se trouve le curseur (touche F4) : A1 → $A$1 → A$1 → $A1. */
export function tournerDollars(formule: string, curseur: number): { formule: string; curseur: number } | null {
  const r = références(formule).find((x) => curseur >= x.début && curseur <= x.fin);
  if (!r) return null;
  const état = (r.fixe[0] ? 2 : 0) + (r.fixe[1] ? 1 : 0);
  const [c, l] = [[true, true], [true, false], [false, false], [false, true]][état];
  const nouveau = écrireRéférenceDeFormule({ ...r, fixe: [c, l, c, l] });
  return { formule: formule.slice(0, r.début) + nouveau + formule.slice(r.fin), curseur: r.début + nouveau.length };
}

/** Le décalage d'une zone quand `n` lignes (ou colonnes) sont insérées (n > 0) ou supprimées (n < 0) à partir de `à` ; null si elle disparaît. */
export function décalerZone(z: Range, axe: 'ligne' | 'colonne', à: number, n: number): Range | null {
  const [a, b, max] = axe === 'ligne' ? [z.r1, z.r2, MAX_ROWS - 1] : [z.c1, z.c2, MAX_COLS - 1];
  if (a === 0 && b === max) return z;
  let [x, y] = [a, b];
  if (n > 0) {
    if (a >= à) x += n;
    if (b >= à) y += n;
    if (x > max) return null;
    y = Math.min(y, max);
  } else {
    const fin = à - n; // première ligne gardée après la coupe
    if (a >= à && b < fin) return null;
    x = a >= fin ? a + n : Math.min(a, à);
    y = b >= fin ? b + n : b >= à ? à - 1 : b;
  }
  return axe === 'ligne' ? { ...z, r1: x, r2: y } : { ...z, c1: x, c2: y };
}
