import { NOM_DE_FONCTION, RÉCENTES, enToFrFormula, frToEnFormula, références, surLeCode } from './formula';
import { MAX_COLS, MAX_ROWS, colIndex, colName, écrireZone, citerFeuille, type Range } from './model';

// Les formules et les adresses d'OpenDocument : « of:=SUM([.A1:.B2];[$'Ma feuille'.C3]) ».

/** Les fonctions récentes que la norme OpenDocument connaît sous leur nom simple ; les autres prennent « COM.MICROSOFT. ». */
const NORMALISÉES = new Set('ACOT ACOTH ARABIC BASE BITAND BITLSHIFT BITOR BITRSHIFT BITXOR COMBINA COT COTH CSC CSCH DAYS DECIMAL FORMULATEXT GAMMA GAUSS IFNA ISFORMULA ISOWEEKNUM NUMBERVALUE PDURATION PHI RRI SEC SECH SHEET SHEETS SKEW.P UNICHAR UNICODE XOR F.DIST F.INV'.split(' '));
const PROPRES_À_EXCEL = new Set('NETWORKDAYS.INTL WORKDAY.INTL CEILING FLOOR ISO.CEILING FILTER SORT'.split(' '));
const VERS_ODF: Record<string, string> = { FORMULATEXT: 'FORMULA', 'SKEW.P': 'SKEWP', 'F.DIST': 'FDIST', 'F.INV': 'FINV', CHITEST: 'LEGACY.CHITEST', TDIST: 'LEGACY.TDIST', NORMSDIST: 'LEGACY.NORMSDIST', NORMSINV: 'LEGACY.NORMSINV', FINV: 'LEGACY.FINV', FDIST: 'LEGACY.FDIST', CHIDIST: 'LEGACY.CHIDIST', CHIINV: 'LEGACY.CHIINV' };
const DEPUIS_ODF = Object.fromEntries(Object.entries(VERS_ODF).map(([a, b]) => [b, a]));

const feuilleOdf = (nom: string): string => (/^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_]*$/.test(nom) ? nom : `'${nom.replace(/'/g, "''")}'`);

/** « 'Prix & co'.A1:'Prix & co'.B2 », comme dans les attributs « cell-range-address ». */
export function adresseOdf(feuille: string, z: Range, fixe = false): string {
  const f = `${fixe ? '$' : ''}${feuilleOdf(feuille)}`;
  const coin = (r: number, c: number) => `${f}.${fixe ? '$' : ''}${colName(c)}${fixe ? '$' : ''}${r + 1}`;
  return z.r1 === z.r2 && z.c1 === z.c2 ? coin(z.r1, z.c1) : `${coin(z.r1, z.c1)}:${coin(z.r2, z.c2)}`;
}

const COIN = String.raw`\$?(?:'(?:[^']|'')*'|[^'.:\[\]\s]*)`;
const ADRESSE = new RegExp(String.raw`^(${COIN})\.(\$?)([A-Za-z]{0,3})(\$?)(\d*)(?::(${COIN})\.(\$?)([A-Za-z]{0,3})(\$?)(\d*))?$`);
const nomNu = (t: string): string | null => { const n = t.replace(/^\$/, ''); return n ? (n.startsWith("'") ? n.slice(1, -1).replace(/''/g, "'") : n) : null; };

/** Lit « Feuille1.A1:Feuille1.B2 » (ou « .A1:.B2 ») ; null si ce n'est pas une adresse. */
export function lireAdresseOdf(texte: string): { feuille: string | null; zone: Range; fixe: [boolean, boolean, boolean, boolean] } | null {
  const m = ADRESSE.exec(texte.trim());
  if (!m || (!m[3] && !m[5])) return null;
  const [c1, r1] = [m[3] ? colIndex(m[3]) : 0, m[5] ? Number(m[5]) - 1 : 0];
  const deux = m[6] !== undefined;
  const [c2, r2] = [deux ? (m[8] ? colIndex(m[8]) : MAX_COLS - 1) : m[3] ? c1 : MAX_COLS - 1, deux ? (m[10] ? Number(m[10]) - 1 : MAX_ROWS - 1) : m[5] ? r1 : MAX_ROWS - 1];
  if (Math.max(c1, c2) >= MAX_COLS || Math.max(r1, r2) >= MAX_ROWS) return null;
  return { feuille: nomNu(m[1]), zone: { r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) }, fixe: [!!m[2], !!m[4], deux ? !!m[7] : !!m[2], deux ? !!m[9] : !!m[4]] };
}
/** Plusieurs adresses séparées par des espaces ; les noms entre apostrophes peuvent en contenir. */
export const lireAdressesOdf = (texte: string | null): NonNullable<ReturnType<typeof lireAdresseOdf>>[] => ((texte ?? '').match(/(?:'(?:[^']|'')*'|[^\s'])+/g) ?? []).flatMap((t) => lireAdresseOdf(t) ?? []);

/** Notre formule française → celle d'OpenDocument, avec son préfixe « of: ». */
export function versOdf(formule: string): string {
  const refs = références(formule);
  let jetée = '';
  let i = 0;
  refs.forEach((x, n) => { jetée += `${formule.slice(i, x.début)}\u0002${n}\u0003`; i = x.fin; });
  jetée += formule.slice(i);
  const en = surLeCode(frToEnFormula(jetée), (c) =>
    c.replace(/;/g, '|').replace(/,/g, ';').replace(NOM_DE_FONCTION, (nom) => { const n = nom.toUpperCase(); return VERS_ODF[n] ?? ((RÉCENTES.has(n) && !NORMALISÉES.has(n)) || PROPRES_À_EXCEL.has(n) ? `COM.MICROSOFT.${n}` : n); }),
  );
  return `of:${en.replace(/\u0002(\d+)\u0003/g, (_m, n: string) => {
    const x = refs[Number(n)];
    const [a, b, c, d] = x.fixe.map((f) => (f ? '$' : ''));
    const f = x.feuille === null ? '' : `$${feuilleOdf(x.feuille)}`;
    const { r1, c1, r2, c2 } = x.zone;
    if (x.forme === 'colonnes') return `[${f}.${a}${colName(c1)}:.${c}${colName(c2)}]`;
    if (x.forme === 'lignes') return `[${f}.${b}${r1 + 1}:.${d}${r2 + 1}]`;
    return `[${f}.${a}${colName(c1)}${b}${r1 + 1}${x.forme === 'plage' ? `:.${c}${colName(c2)}${d}${r2 + 1}` : ''}]`;
  })}`;
}

const enExcel = (contenu: string): string => {
  if (/#REF!/.test(contenu)) return '#REF!';
  const x = lireAdresseOdf(contenu);
  if (!x) {
    // Un autre classeur : « 'file:///x.ods'#$Feuille1.A1 » devient « [x.ods]Feuille1!A1 », que l'on garde sans le calculer.
    const m = /^'([^']*)'#(.*)$/.exec(contenu);
    const y = m && lireAdresseOdf(m[2]);
    return y ? `'[${m![1].split('/').pop()}]${y.feuille ?? ''}'!${écrireZone(y.zone)}` : '#REF!';
  }
  const { r1, c1, r2, c2 } = x.zone;
  const [a, b, c, d] = x.fixe.map((f) => (f ? '$' : ''));
  const f = x.feuille === null ? '' : `${citerFeuille(x.feuille)}!`;
  if (r1 === 0 && r2 === MAX_ROWS - 1) return `${f}${a}${colName(c1)}:${c}${colName(c2)}`;
  if (c1 === 0 && c2 === MAX_COLS - 1) return `${f}${b}${r1 + 1}:${d}${r2 + 1}`;
  return `${f}${a}${colName(c1)}${b}${r1 + 1}${contenu.includes(':') ? `:${c}${colName(c2)}${d}${r2 + 1}` : ''}`;
};

/** La formule d'un fichier OpenDocument → la nôtre, en français. */
export function depuisOdf(brut: string): string {
  const m = /^([a-z]+):/.exec(brut);
  const f = m ? brut.slice(m[0].length) : brut;
  if (m?.[1] === 'msoxl') return enToFrFormula(f.startsWith('=') ? f : `=${f}`);
  let en = '';
  for (const p of f.match(/"(?:[^"]|"")*"|\[(?:'(?:[^']|'')*'|[^\]'])*\]|[^"[]+/g) ?? []) {
    if (p.startsWith('"')) en += p;
    else if (p.startsWith('[')) en += enExcel(p.slice(1, -1));
    else {
      en += p.replace(/;/g, ',').replace(/\|/g, ';').replace(/~/g, ',').replace(/!(?!\()/g, ' ')
        .replace(/#(N\/A|REF|DIV\/0|VALUE|NAME\?|NUM|NULL)\s?/g, (_x, n: string) => (n === 'N/A' || n === 'NAME?' ? `#${n}` : `#${n}!`))
        .replace(/\b(?:COM\.MICROSOFT|ORG\.OPENOFFICE|ORG\.LIBREOFFICE)\./g, '').replace(NOM_DE_FONCTION, (nom) => DEPUIS_ODF[nom.toUpperCase()] ?? nom.replace(/^LEGACY\./, ''));
    }
  }
  return enToFrFormula(en.startsWith('=') ? en : `=${en}`);
}
