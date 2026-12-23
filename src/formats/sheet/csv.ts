import { Classeur } from './classeur';
import { MAX_COLS, MAX_ROWS, address, emptySheet, type SheetDoc } from './model';
import { estFormatDeDate, interpréter } from './nombres';

type Séparateur = ';' | ',' | '\t';

/** Devine le séparateur d'après la première ligne : « ; » (Excel en français), tabulation, sinon « , ». */
export function detectDelimiter(texte: string): Séparateur {
  const première = texte.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  let entreGuillemets = false;
  const nombre: Record<string, number> = { ';': 0, '\t': 0, ',': 0 };
  for (const c of première) {
    if (c === '"') entreGuillemets = !entreGuillemets;
    else if (!entreGuillemets && c in nombre) nombre[c]++;
  }
  if (nombre[';'] >= nombre['\t'] && nombre[';'] >= nombre[','] && nombre[';'] > 0) return ';';
  if (nombre['\t'] >= nombre[','] && nombre['\t'] > 0) return '\t';
  return ',';
}

export function parseCsv(texte: string, séparateur: Séparateur = detectDelimiter(texte)): string[][] {
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let champ = '';
  let entreGuillemets = false;
  const finirChamp = () => {
    ligne.push(champ);
    champ = '';
  };
  const finirLigne = () => {
    finirChamp();
    lignes.push(ligne);
    ligne = [];
  };
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (entreGuillemets) {
      if (c === '"' && texte[i + 1] === '"') {
        champ += '"';
        i++;
      } else if (c === '"') entreGuillemets = false;
      else champ += c;
    } else if (c === '"' && champ === '') entreGuillemets = true;
    else if (c === séparateur) finirChamp();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      finirLigne();
    } else champ += c;
  }
  if (champ !== '' || ligne.length) finirLigne();
  return lignes;
}

const échapper = (valeur: string, séparateur: string): string =>
  /["\r\n]/.test(valeur) || valeur.includes(séparateur) ? `"${valeur.replace(/"/g, '""')}"` : valeur;

/** Du CSV compris par Excel en français : séparateur « ; », accents en UTF-8 (avec l'indicateur BOM). */
export function toCsv(lignes: string[][], séparateur = ';'): string {
  return `﻿${lignes.map((l) => l.map((v) => échapper(v, séparateur)).join(séparateur)).join('\r\n')}\r\n`;
}

export function sheetFromCsv(texte: string, séparateur?: Séparateur): { doc: SheetDoc; warnings: string[] } {
  let source = texte.replace(/^\uFEFF/, '');
  // Excel accepte « sep=; » en première ligne.
  const annoncé = /^sep=(.)\r?\n/i.exec(source);
  if (annoncé) source = source.slice(annoncé[0].length);
  const s = séparateur ?? (annoncé && ';,\t'.includes(annoncé[1]) ? (annoncé[1] as Séparateur) : detectDelimiter(source));
  const lignes = parseCsv(source, s);
  const doc = emptySheet();
  const f = doc.feuilles[0];
  const formats: Record<string, number> = {};
  const rangs = new Map<string, number>();
  let coupé = lignes.length > MAX_ROWS;
  const largeurs: number[] = [];
  lignes.slice(0, MAX_ROWS).forEach((ligne, r) => {
    if (ligne.length > MAX_COLS) coupé = true;
    ligne.slice(0, MAX_COLS).forEach((brut, c) => {
      if (brut === '') return;
      // Un CSV « à l'anglaise » écrit 1,234.5 pour 1234,5.
      const { valeur, format } = interpréter(s === ',' && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(brut) ? brut.replace(/,/g, '') : brut);
      if (valeur === null) return;
      const a = address(r, c);
      f.cellules[a] = valeur;
      if (r < 200) largeurs[c] = Math.max(largeurs[c] ?? 0, Math.min(40, brut.length));
      if (!format) return;
      let rang = rangs.get(format);
      if (rang === undefined) rangs.set(format, (rang = doc.styles.push({ n: format }) - 1));
      formats[a] = rang;
    });
  });
  if (Object.keys(formats).length) f.formats = formats;
  const colonnes = Object.fromEntries(largeurs.flatMap((l, c) => (l > 11 ? [[c, { l: Math.round(l * 7 + 16) }]] : [])));
  if (Object.keys(colonnes).length) f.colonnes = colonnes;
  return { doc, warnings: coupé ? [`Le fichier est trop grand : seuls ${MAX_ROWS} lignes et ${MAX_COLS} colonnes sont repris.`] : [] };
}

/** La feuille affichée, en valeurs (les résultats, pas les formules), du coin A1 à la dernière cellule utilisée. */
export function csvFromSheet(doc: SheetDoc, séparateur: ';' | '\t' = ';'): string {
  const c = new Classeur(doc);
  const { r: r2, c: c2 } = c.étendueVisible();
  const e = c.étendue();
  // La valeur, pas sa mise en forme : « 1,5 » et non « 1,50 € », pour qu'un CSV se relise comme des nombres. Une date reste une date.
  const valeur = (r: number, k: number): string => {
    const v = c.valeur(r, k);
    return typeof v === 'number' && !estFormatDeDate(c.code(r, k)) ? String(Number(v.toPrecision(15))).replace('.', ',') : c.texte(r, k);
  };
  const lignes = Array.from({ length: (e.r < 0 ? -1 : r2) + 1 }, (_, r) => Array.from({ length: c2 + 1 }, (_x, k) => valeur(r, k)));
  while (lignes.length && lignes[lignes.length - 1].every((v) => v === '')) lignes.pop();
  const largeur = Math.max(1, ...lignes.map((l) => l.findLastIndex((v) => v !== '') + 1));
  return toCsv(lignes.map((l) => l.slice(0, largeur)), séparateur);
}
