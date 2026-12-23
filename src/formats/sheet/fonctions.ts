import { ArraySize, CellError, EmptyValue, ErrorType, FunctionArgumentType as T, FunctionPlugin, HyperFormula, SimpleRangeValue, type FunctionArgument, type FunctionMetadata, type FunctionPluginDefinition, type RawTranslationPackage } from 'hyperformula';
import enGB from 'hyperformula/i18n/languages/enGB';
import frFR from 'hyperformula/i18n/languages/frFR';
import { MAX_COLS, MAX_ROWS, lireRéférence, type Nom, type Range } from './model';
import { codeDepuisFrançais, dateDeNuméro, enDateFrançaise, estFormatDeDate, formater, interpréter } from './nombres';

// Les fonctions qu'Excel connaît et que le moteur de calcul n'a pas, et les noms français de toutes les fonctions.

/** Valeur interne du moteur : nombre (parfois emballé avec son type), texte, vrai/faux, vide ou erreur. */
type Valeur = number | string | boolean | symbol | CellError | { val: number };
type Résultat = Valeur | SimpleRangeValue;
// Le moteur ne donne pas les types de ses arguments internes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Interne = any;

const nu = (v: Valeur): number | string | boolean | symbol | CellError => (typeof v === 'object' && v !== null && 'val' in v ? v.val : (v as number));
const plage = (z: SimpleRangeValue): (number | string | boolean | symbol | CellError)[] => (z.valuesFromTopLeftCorner() as Valeur[]).map(nu);
const nombres = (z: SimpleRangeValue): number[] => plage(z).filter((v): v is number => typeof v === 'number');
const erreurDans = (z: SimpleRangeValue): CellError | undefined => plage(z).find((v): v is CellError => v instanceof CellError);
const err = (t: ErrorType): CellError => new CellError(t);
const rangée = (z: SimpleRangeValue): Valeur[][] => z.data as Valeur[][];
const texte = (v: Valeur): string => {
  const n = nu(v);
  return typeof n === 'symbol' ? '' : typeof n === 'boolean' ? (n ? 'VRAI' : 'FAUX') : typeof n === 'number' ? String(Number(n.toPrecision(15))).replace('.', ',') : String(n);
};
const ordre = (a: Valeur, b: Valeur): number => {
  const [x, y] = [nu(a), nu(b)];
  const rang = (v: unknown) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  if (rang(x) !== rang(y)) return rang(x) - rang(y);
  if (typeof x === 'string') return x.localeCompare(y as string, 'fr', { sensitivity: 'accent' });
  return Number(x) - Number(y) || 0;
};

const Z: FunctionArgument = { argumentType: T.RANGE };
const N: FunctionArgument = { argumentType: T.NUMBER };
const S: FunctionArgument = { argumentType: T.STRING };
const V: FunctionArgument = { argumentType: T.NOERROR };
const X: FunctionArgument = { argumentType: T.ANY };
const défaut = (a: FunctionArgument, defaultValue: number | string | boolean): FunctionArgument => ({ ...a, defaultValue });
const libre = (a: FunctionArgument): FunctionArgument => ({ ...a, optionalArg: true });

interface Définition {
  fr: string;
  p: FunctionArgument[];
  répéter?: number;
  calc?: (aide: Interne, ...a: Interne[]) => Résultat;
  taille?: (aide: Interne, ast: Interne, état: Interne) => ArraySize;
  /** À refaire à chaque changement : ce qu'elle lit ne se voit pas dans la formule. */
  volatile?: true;
  /** Remplace `calc` pour une fonction qui a besoin des références elles-mêmes. */
  brut?: (aide: Interne, ast: Interne, état: Interne) => Résultat;
}

const moyenne = (l: number[]): number => l.reduce((s, x) => s + x, 0) / l.length;
const paires = (y: SimpleRangeValue, x: SimpleRangeValue): [number, number][] => {
  const [a, b] = [plage(y), plage(x)];
  return a.flatMap((v, i): [number, number][] => (typeof v === 'number' && typeof b[i] === 'number' ? [[b[i] as number, v]] : []));
};
const droite = (y: SimpleRangeValue, x: SimpleRangeValue): { pente: number; origine: number } | null => {
  const p = paires(y, x);
  if (!p.length) return null;
  const [mx, my] = [moyenne(p.map((q) => q[0])), moyenne(p.map((q) => q[1]))];
  const sxx = p.reduce((s, [a]) => s + (a - mx) ** 2, 0);
  if (!sxx) return null;
  const pente = p.reduce((s, [a, b]) => s + (a - mx) * (b - my), 0) / sxx;
  return { pente, origine: my - pente * mx };
};
/** Les moindres carrés à une ou plusieurs variables (DROITEREG, TENDANCE, LOGREG, CROISSANCE). */
interface Régression { pentes: () => Valeur[]; stats: () => Valeur[][]; prévoir: (nouveaux: Résultat | undefined) => Valeur[][] }
class Refus extends Error { constructor(readonly erreur: CellError) { super(); } }
const chiffres = (z: Résultat | undefined): number[][] | null => {
  if (z === undefined || typeof z === 'symbol') return null;
  const l = z instanceof SimpleRangeValue ? rangée(z).map((r) => r.map(nu)) : [[nu(z)]];
  if (l.some((r) => r.some((v) => typeof v !== 'number'))) throw new Refus(err(ErrorType.VALUE));
  return l as number[][];
};
const retourner = (l: number[][]): number[][] => l[0].map((_, i) => l.map((r) => r[i]));
function régression(y: SimpleRangeValue, x: Résultat | undefined, b: Résultat | undefined, exponentielle: boolean, rendre: (r: Régression) => Valeur[][]): Résultat {
  try {
    const grille = chiffres(y)!;
    const enLigne = grille.length === 1 && grille[0].length > 1;
    let ys = grille.flat();
    const n = ys.length;
    if (exponentielle) { if (ys.some((v) => v <= 0)) return err(ErrorType.NUM); ys = ys.map(Math.log); }
    const connus = chiffres(x);
    const variables = (l: number[][], k: number): number[][] => (k === 1 ? l.flat().map((v) => [v]) : enLigne ? retourner(l) : l);
    let xs = ys.map((_, i) => [i + 1]);
    if (connus) {
      const même = connus.length === grille.length && connus[0].length === grille[0].length;
      if (!même && (enLigne ? connus[0].length !== n : grille[0].length !== 1 || connus.length !== n)) return err(ErrorType.REF);
      xs = même ? connus.flat().map((v) => [v]) : enLigne ? retourner(connus) : connus;
    }
    const k = xs[0].length;
    const constante = b === undefined || typeof b === 'symbol' || !(nu(b as Valeur) === false || nu(b as Valeur) === 0);
    const mx = xs[0].map((_, j) => (constante ? moyenne(xs.map((r) => r[j])) : 0));
    const my = constante ? moyenne(ys) : 0;
    // Gauss-Jordan sur X'X | X'y | I
    const a = mx.map((_, i) => [...mx.map((_m, j) => xs.reduce((s, r) => s + (r[i] - mx[i]) * (r[j] - mx[j]), 0)), xs.reduce((s, r, t) => s + (r[i] - mx[i]) * (ys[t] - my), 0), ...mx.map((_m, j) => Number(i === j))]);
    const échelle = a.map((l, i) => l[i]);
    let inconnues = 0;
    for (let i = 0; i < k; i++) {
      if (Math.abs(a[i][i]) <= 1e-11 * (échelle[i] || 1)) { a[i] = a[i].map(() => 0); for (const l of a) l[i] = 0; continue; } // variable inutile : pente nulle, comme Excel
      inconnues++;
      const p = a[i][i];
      a[i] = a[i].map((v) => v / p);
      for (let j = 0; j < k; j++) if (j !== i) { const f = a[j][i]; a[j] = a[j].map((v, t) => v - f * a[i][t]); }
    }
    const m = a.map((l) => l[k]);
    const origine = my - m.reduce((s, v, j) => s + v * mx[j], 0);
    const estimer = (r: number[]): number => origine + m.reduce((s, v, j) => s + v * r[j], 0);
    return tableau(rendre({
      pentes: () => [...m].reverse().concat(origine),
      stats: () => {
        const reste = xs.reduce((s, r, i) => s + (ys[i] - estimer(r)) ** 2, 0);
        const total = ys.reduce((s, v) => s + (v - my) ** 2, 0);
        const libres = n - inconnues - Number(constante);
        const s2 = libres > 0 ? reste / libres : 0;
        const na = () => err(ErrorType.NA);
        const erreurs = m.map((_, i) => Math.sqrt(Math.max(0, s2 * a[i][k + 1 + i])));
        const erreurOrigine = constante ? Math.sqrt(s2 * (1 / n + mx.reduce((s, u, i) => s + mx.reduce((t, v, j) => t + u * v * a[i][k + 1 + j], 0), 0))) : na();
        const compléter = (l: Valeur[]): Valeur[] => Array.from({ length: k + 1 }, (_, i) => l[i] ?? na());
        return [[...m].reverse().concat(origine), [...erreurs.reverse(), erreurOrigine], compléter([total ? 1 - reste / total : 1, Math.sqrt(s2)]), compléter([libres > 0 && reste > 0 && inconnues ? (total - reste) / inconnues / s2 : err(ErrorType.NUM), libres]), compléter([total - reste, reste])];
      },
      prévoir: (nouveaux) => {
        const l = chiffres(nouveaux) ?? connus ?? (enLigne ? retourner(xs) : xs);
        if (k === 1) return l.map((r) => r.map((v) => estimer([v])));
        if ((enLigne ? l.length : l[0].length) !== k) throw new Refus(err(ErrorType.REF));
        const sortie = variables(l, k).map((r) => estimer(r));
        return enLigne ? [sortie] : sortie.map((v) => [v]);
      },
    }));
  } catch (e) {
    if (e instanceof Refus) return e.erreur;
    throw e;
  }
}
/** Le nombre de variables d'une régression, d'après la forme de ses zones. */
const variablesDe = (aide: Interne, ast: Interne, état: Interne): number => {
  if (!ast.args[1] || ast.args[1].type === 'EMPTY') return 1;
  const [y, x] = [tailleDe(aide, ast.args[0], état), tailleDe(aide, ast.args[1], état)];
  return x.width === y.width && x.height === y.height ? 1 : y.height === 1 && y.width > 1 ? x.height : x.width;
};
const rang = (v: number, z: SimpleRangeValue, ordreCroissant: number, milieu: boolean): Résultat => {
  const e = erreurDans(z);
  if (e) return e;
  const l = nombres(z);
  const égaux = l.filter((x) => x === v).length;
  if (!égaux) return err(ErrorType.NA);
  return 1 + l.filter((x) => (ordreCroissant ? x < v : x > v)).length + (milieu ? (égaux - 1) / 2 : 0);
};
const mode = (...zones: (SimpleRangeValue | Valeur)[]): Résultat => {
  const compte = new Map<number, number>();
  for (const z of zones) for (const v of z instanceof SimpleRangeValue ? plage(z) : [nu(z)]) if (typeof v === 'number') compte.set(v, (compte.get(v) ?? 0) + 1);
  const max = Math.max(0, ...compte.values());
  return max < 2 ? err(ErrorType.NA) : [...compte].find(([, n]) => n === max)![0];
};
const rangPourcent = (z: SimpleRangeValue, x: number, chiffres: number): Résultat => {
  const l = nombres(z).sort((a, b) => a - b);
  if (!l.length || x < l[0] || x > l[l.length - 1]) return err(ErrorType.NA);
  const bas = l.filter((v) => v < x).length;
  const juste = l.includes(x);
  const position = juste ? bas : bas - 1 + (x - l[bas - 1]) / (l[bas] - l[bas - 1]);
  const p = l.length === 1 ? 1 : position / (l.length - 1);
  return Math.floor(p * 10 ** chiffres + 1e-9) / 10 ** chiffres;
};
const occurrence = (t: string, s: string, n: number, sansCasse: number): number => {
  const [a, b] = sansCasse ? [t.toLowerCase(), s.toLowerCase()] : [t, s];
  if (n > 0) {
    let i = -1;
    for (let k = 0; k < n; k++) if ((i = a.indexOf(b, i + 1)) < 0) return -1;
    return i;
  }
  let i = a.length + 1;
  for (let k = 0; k < -n; k++) if (i <= 0 || (i = a.lastIndexOf(b, i - 1)) < 0) return -1;
  return i;
};
const entierDe = (a: Interne): number | null => (a?.type === 'NUMBER' ? a.value : a?.type === 'MINUS_UNARY_OP' && a.value?.type === 'NUMBER' ? -a.value.value : null);
const tailleDe = (aide: Interne, a: Interne, état: Interne): ArraySize => aide.arraySizeForAst(a, état);
const tranche = <A,>(l: A[], n: number | undefined, garder: boolean): A[] => (n === undefined ? l : garder ? (n >= 0 ? l.slice(0, n) : l.slice(n)) : n >= 0 ? l.slice(n) : l.slice(0, n));
const longueur = (total: number, n: number | null, garder: boolean): number => Math.max(1, n === null ? total : garder ? Math.min(total, Math.abs(n)) : total - Math.abs(n));
const tableau = (d: Valeur[][]): Résultat => (d.length && d[0].length ? SimpleRangeValue.onlyValues(d as Interne) : err(ErrorType.VALUE));

// Unités de CONVERT : facteur vers l'unité de base de sa famille, avec les préfixes du système métrique.
const UNITÉS: Record<string, [string, number, boolean?]> = {
  g: ['masse', 1, true], lbm: ['masse', 453.59237], ozm: ['masse', 28.349523125], stone: ['masse', 6350.29318], ton: ['masse', 907184.74], u: ['masse', 1.66053906660e-24, true],
  m: ['longueur', 1, true], mi: ['longueur', 1609.344], Nmi: ['longueur', 1852], in: ['longueur', 0.0254], ft: ['longueur', 0.3048], yd: ['longueur', 0.9144], ang: ['longueur', 1e-10, true], ly: ['longueur', 9.4607304725808e15, true], parsec: ['longueur', 3.0856775814913673e16, true], pc: ['longueur', 3.0856775814913673e16, true],
  yr: ['temps', 31557600], day: ['temps', 86400], d: ['temps', 86400], hr: ['temps', 3600], mn: ['temps', 60], min: ['temps', 60], sec: ['temps', 1, true], s: ['temps', 1, true],
  Pa: ['pression', 1, true], p: ['pression', 1, true], atm: ['pression', 101325, true], at: ['pression', 101325, true], mmHg: ['pression', 133.322, true], psi: ['pression', 6894.757293168361], bar: ['pression', 1e5, true],
  N: ['force', 1, true], dyn: ['force', 1e-5, true], lbf: ['force', 4.4482216152605],
  J: ['énergie', 1, true], e: ['énergie', 1e-7, true], c: ['énergie', 4.184, true], cal: ['énergie', 4.1868, true], eV: ['énergie', 1.602176634e-19, true], Wh: ['énergie', 3600, true], wh: ['énergie', 3600, true], BTU: ['énergie', 1055.05585262], HPh: ['énergie', 2684519.537696173],
  W: ['puissance', 1, true], w: ['puissance', 1, true], HP: ['puissance', 745.6998715822702], PS: ['puissance', 735.49875],
  l: ['volume', 1, true], L: ['volume', 1, true], lt: ['volume', 1, true], tsp: ['volume', 0.00492892159375], tbs: ['volume', 0.01478676478125], cup: ['volume', 0.2365882365], pt: ['volume', 0.473176473], qt: ['volume', 0.946352946], gal: ['volume', 3.785411784], oz: ['volume', 0.0295735295625], m3: ['volume', 1000],
  m2: ['surface', 1], ha: ['surface', 1e4], ar: ['surface', 100, true], uk_acre: ['surface', 4046.8564224], ft2: ['surface', 0.09290304], in2: ['surface', 0.00064516], mi2: ['surface', 2589988.110336],
  'm/s': ['vitesse', 1, true], 'm/h': ['vitesse', 1 / 3600, true], mph: ['vitesse', 0.44704], kn: ['vitesse', 0.5144444444444445],
  bit: ['information', 1, true], byte: ['information', 8, true],
};
const PRÉFIXES: Record<string, number> = { Y: 1e24, Z: 1e21, E: 1e18, P: 1e15, T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 10, e: 10, d: 0.1, c: 0.01, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, a: 1e-18, Ki: 1024, Mi: 1048576, Gi: 1073741824, Ti: 1099511627776 };
const unité = (u: string): [string, number] | null => {
  if (UNITÉS[u]) return [UNITÉS[u][0], UNITÉS[u][1]];
  for (const l of [2, 1]) {
    const [f, reste] = [PRÉFIXES[u.slice(0, l)], UNITÉS[u.slice(l)]];
    if (f && reste?.[2]) return [reste[0], reste[1] * f];
  }
  return null;
};
const versCelsius: Record<string, [(x: number) => number, (x: number) => number]> = { C: [(x) => x, (x) => x], F: [(x) => ((x - 32) * 5) / 9, (x) => (x * 9) / 5 + 32], K: [(x) => x - 273.15, (x) => x + 273.15] };
versCelsius.cel = versCelsius.C;
versCelsius.fah = versCelsius.F;
versCelsius.kel = versCelsius.K;

function chercher(liste: Valeur[], v: Valeur, correspondance: number, sens: number): number {
  const indices = liste.map((_, i) => i);
  if (sens < 0) indices.reverse();
  if (correspondance === 2) {
    const motif = new RegExp(`^${texte(v).replace(/~([*?~])|[.+^${}()|[\]\\]/g, (m, e) => (e ? `\\${e}` : `\\${m}`)).replace(/(?<!\\)\*/g, '.*').replace(/(?<!\\)\?/g, '.')}$`, 'i');
    return indices.find((i) => typeof nu(liste[i]) === 'string' && motif.test(nu(liste[i]) as string)) ?? -1;
  }
  const juste = indices.find((i) => typeof nu(liste[i]) === typeof nu(v) && ordre(liste[i], v) === 0);
  if (juste !== undefined || !correspondance) return juste ?? -1;
  let meilleur = -1;
  for (const i of indices) {
    if (typeof nu(liste[i]) !== typeof nu(v)) continue;
    const o = ordre(liste[i], v);
    if (correspondance < 0 ? o < 0 && (meilleur < 0 || ordre(liste[i], liste[meilleur]) > 0) : o > 0 && (meilleur < 0 || ordre(liste[i], liste[meilleur]) < 0)) meilleur = i;
  }
  return meilleur;
}
const déterminant = (m: number[][]): number => {
  const a = m.map((l) => [...l]);
  let d = 1;
  for (let i = 0; i < a.length; i++) {
    let p = i;
    for (let r = i + 1; r < a.length; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    if (Math.abs(a[p][i]) < 1e-14) return 0;
    if (p !== i) { [a[p], a[i]] = [a[i], a[p]]; d = -d; }
    d *= a[i][i];
    for (let r = i + 1; r < a.length; r++) { const f = a[r][i] / a[i][i]; for (let c = i; c < a.length; c++) a[r][c] -= f * a[i][c]; }
  }
  return Number(d.toPrecision(14));
};

const AJOUTS: Record<string, Définition> = {
  TEXT: {
    fr: 'TEXTE',
    p: [V, S],
    calc: (_a, v: Valeur, code: string) => {
      const n = nu(v);
      return formater(typeof n === 'symbol' ? 0 : (n as number | string | boolean), codeDepuisFrançais(code)).texte.replace(/[\u202f\u2007]/g, (c) => (c === '\u202f' ? '\u00a0' : ' '));
    },
  },
  RANK: { fr: 'RANG', p: [N, Z, défaut(N, 0)], calc: (_a, v, z, o) => rang(v, z, o, false) },
  'RANK.EQ': { fr: 'EQUATION.RANG', p: [N, Z, défaut(N, 0)], calc: (_a, v, z, o) => rang(v, z, o, false) },
  'RANK.AVG': { fr: 'MOYENNE.RANG', p: [N, Z, défaut(N, 0)], calc: (_a, v, z, o) => rang(v, z, o, true) },
  MODE: { fr: 'MODE', p: [X], répéter: 1, calc: (_a, ...z) => mode(...z) },
  'MODE.SNGL': { fr: 'MODE.SIMPLE', p: [X], répéter: 1, calc: (_a, ...z) => mode(...z) },
  PERCENTRANK: { fr: 'RANG.POURCENTAGE', p: [Z, N, défaut(N, 3)], calc: (_a, z, x, c) => rangPourcent(z, x, c) },
  'PERCENTRANK.INC': { fr: 'RANG.POURCENTAGE.INCLURE', p: [Z, N, défaut(N, 3)], calc: (_a, z, x, c) => rangPourcent(z, x, c) },
  TRIMMEAN: {
    fr: 'MOYENNE.REDUITE',
    p: [Z, N],
    calc: (_a, z, part) => {
      const l = nombres(z).sort((a, b) => a - b);
      const k = Math.floor((l.length * part) / 2);
      return l.length && part >= 0 && part < 1 ? moyenne(l.slice(k, l.length - k)) : err(ErrorType.NUM);
    },
  },
  FORECAST: { fr: 'PREVISION', p: [N, Z, Z], calc: (_a, x, y, xs) => { const d = droite(y, xs); return d ? d.origine + d.pente * x : err(ErrorType.DIV_BY_ZERO); } },
  'FORECAST.LINEAR': { fr: 'PREVISION.LINEAIRE', p: [N, Z, Z], calc: (_a, x, y, xs) => { const d = droite(y, xs); return d ? d.origine + d.pente * x : err(ErrorType.DIV_BY_ZERO); } },
  INTERCEPT: { fr: 'ORDONNEE.ORIGINE', p: [Z, Z], calc: (_a, y, x) => droite(y, x)?.origine ?? err(ErrorType.DIV_BY_ZERO) },
  KURT: {
    fr: 'KURTOSIS',
    p: [Z],
    calc: (_a, z) => {
      const l = nombres(z);
      const n = l.length;
      if (n < 4) return err(ErrorType.DIV_BY_ZERO);
      const m = moyenne(l);
      const s = Math.sqrt(l.reduce((t, x) => t + (x - m) ** 2, 0) / (n - 1));
      return ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * l.reduce((t, x) => t + ((x - m) / s) ** 4, 0) - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
    },
  },
  PERMUT: { fr: 'PERMUTATION', p: [N, N], calc: (_a, n, k) => { [n, k] = [Math.trunc(n), Math.trunc(k)]; if (n <= 0 || k < 0 || k > n) return err(ErrorType.NUM); let p = 1; for (let i = 0; i < k; i++) p *= n - i; return p; } },
  FREQUENCY: {
    fr: 'FREQUENCE',
    p: [Z, Z],
    calc: (_a, z, bornes) => {
      const b = nombres(bornes);
      const l = nombres(z);
      const triées = [...b].sort((x, y) => x - y);
      const compte = triées.map((x, i) => l.filter((v) => v <= x && (i === 0 || v > triées[i - 1])).length);
      return tableau([...b.map((x) => [compte[triées.indexOf(x)]]), [l.filter((v) => v > (triées[triées.length - 1] ?? -Infinity)).length]]);
    },
    taille: (aide, ast, état) => new ArraySize(1, tailleDe(aide, ast.args[1], état).height + 1),
  },
  LINEST: {
    fr: 'DROITEREG', p: [Z, libre(X), libre(X), libre(X)],
    calc: (_a, y, x, b, s) => régression(y, x, b, false, (r) => (nu(s) === true || nu(s) === 1 ? r.stats() : [r.pentes()])),
    taille: (aide, ast, état) => new ArraySize(variablesDe(aide, ast, état) + 1, ['VRAI', 'TRUE', 1].includes(ast.args[3]?.procedureName ?? ast.args[3]?.expressionName ?? ast.args[3]?.value) ? 5 : 1),
  },
  LOGEST: {
    fr: 'LOGREG', p: [Z, libre(X), libre(X), libre(X)],
    calc: (_a, y, x, b, s) => régression(y, x, b, true, (r) => { const l = nu(s) === true || nu(s) === 1 ? r.stats() : [r.pentes()]; return [l[0].map((v) => (typeof v === 'number' ? Math.exp(v) : v)), ...l.slice(1)]; }),
    taille: (aide, ast, état) => new ArraySize(variablesDe(aide, ast, état) + 1, ['VRAI', 'TRUE', 1].includes(ast.args[3]?.procedureName ?? ast.args[3]?.expressionName ?? ast.args[3]?.value) ? 5 : 1),
  },
  TREND: { fr: 'TENDANCE', p: [Z, libre(X), libre(X), libre(X)], calc: (_a, y, x, n, b) => régression(y, x, b, false, (r) => r.prévoir(n)), taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[2] && ast.args[2].type !== 'EMPTY' ? ast.args[2] : ast.args[0], état); const v = variablesDe(aide, ast, état); return v === 1 ? new ArraySize(t.width, t.height) : tailleDe(aide, ast.args[0], état).height > 1 ? new ArraySize(1, t.height) : new ArraySize(t.width, 1); } },
  GROWTH: { fr: 'CROISSANCE', p: [Z, libre(X), libre(X), libre(X)], calc: (_a, y, x, n, b) => régression(y, x, b, true, (r) => r.prévoir(n).map((l) => l.map((v) => Math.exp(v as number)))), taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[2] && ast.args[2].type !== 'EMPTY' ? ast.args[2] : ast.args[0], état); return new ArraySize(t.width, t.height); } },
  AVERAGEIFS: {
    fr: 'MOYENNE.SI.ENS',
    p: [Z, Z, V],
    répéter: 2,
    calc: (aide, z: SimpleRangeValue, ...reste) => {
      const valeurs = plage(z);
      const tests: [Valeur[], (v: unknown) => boolean][] = [];
      for (let i = 0; i < reste.length; i += 2) {
        const c = aide.interpreter.criterionBuilder.fromCellValue(nu(reste[i + 1]), aide.arithmeticHelper);
        const l = plage(reste[i]);
        if (!c || l.length !== valeurs.length) return err(ErrorType.VALUE);
        tests.push([l, c.lambda]);
      }
      const gardées = valeurs.filter((v, i): v is number => typeof v === 'number' && tests.every(([l, t]) => t(l[i])));
      return gardées.length ? moyenne(gardées) : err(ErrorType.DIV_BY_ZERO);
    },
  },
  LOOKUP: {
    fr: 'RECHERCHE',
    p: [V, Z, libre(Z)],
    calc: (_a, v, z: SimpleRangeValue, résultats?: SimpleRangeValue) => {
      const large = z.width() > z.height();
      const d = rangée(z);
      const liste = résultats || z.width() === 1 || z.height() === 1 ? (z.valuesFromTopLeftCorner() as Valeur[]) : large ? d[0] : d.map((l) => l[0]);
      const i = chercher(liste, v, -1, -1);
      if (i < 0) return err(ErrorType.NA);
      if (résultats) return (résultats.valuesFromTopLeftCorner() as Valeur[])[i] ?? err(ErrorType.NA);
      return z.width() === 1 || z.height() === 1 ? liste[i] : large ? d[d.length - 1][i] : d[i][d[i].length - 1];
    },
  },
  XMATCH: { fr: 'EQUIVX', p: [V, Z, défaut(N, 0), défaut(N, 1)], calc: (_a, v, z: SimpleRangeValue, mode, sens) => { const i = chercher(z.valuesFromTopLeftCorner() as Valeur[], v, mode, sens); return i < 0 ? err(ErrorType.NA) : i + 1; } },
  CONCAT: { fr: 'CONCAT', p: [X], répéter: 1, calc: (_a, ...z: (SimpleRangeValue | Valeur)[]) => { const l = z.flatMap((x) => (x instanceof SimpleRangeValue ? (x.valuesFromTopLeftCorner() as Valeur[]) : [x])); return l.find((v): v is CellError => v instanceof CellError) ?? l.map(texte).join(''); } },
  TEXTBEFORE: { fr: 'TEXTE.AVANT', p: [S, S, défaut(N, 1), défaut(N, 0)], calc: (_a, t: string, s: string, n, casse) => { const i = occurrence(t, s, n, casse); return i < 0 ? err(ErrorType.NA) : t.slice(0, i); } },
  TEXTAFTER: { fr: 'TEXTE.APRES', p: [S, S, défaut(N, 1), défaut(N, 0)], calc: (_a, t: string, s: string, n, casse) => { const i = occurrence(t, s, n, casse); return i < 0 ? err(ErrorType.NA) : t.slice(i + s.length); } },
  FIXED: { fr: 'CTXT', p: [N, défaut(N, 2), défaut({ argumentType: T.BOOLEAN }, false)], calc: (_a, v, d, sans) => formater(Math.round(v * 10 ** d) / 10 ** d, `${sans ? '0' : '#,##0'}${d > 0 ? `.${'0'.repeat(Math.min(20, d))}` : ''}`).texte.replace(/\u202f/g, '\u00a0') },
  DOLLAR: { fr: 'DEVISE', p: [N, défaut(N, 2)], calc: (_a, v, d) => formater(Math.round(v * 10 ** d) / 10 ** d, `#,##0${d > 0 ? `.${'0'.repeat(Math.min(20, d))}` : ''} "€"`).texte.replace(/\u202f/g, '\u00a0') },
  DATEVALUE: { fr: 'DATEVAL', p: [S], calc: (_a, t: string) => { const { valeur, format } = interpréter(enDateFrançaise(t)); return typeof valeur === 'number' && estFormatDeDate(format) ? Math.floor(valeur) : err(ErrorType.VALUE); } },
  TIMEVALUE: { fr: 'TEMPSVAL', p: [S], calc: (_a, t: string) => { const { valeur, format } = interpréter(enDateFrançaise(t)); return typeof valeur === 'number' && estFormatDeDate(format) ? valeur - Math.floor(valeur) : err(ErrorType.VALUE); } },
  NUMBERVALUE: {
    fr: 'VALEURNOMBRE',
    p: [S, défaut(S, ','), défaut(S, ' ')],
    calc: (_a, t: string, décimale: string, groupe: string) => {
      const pourcents = /%*$/.exec(t.trim())![0].length;
      const propre = t.replace(/[\s\u00a0\u202f%]/g, '').split(groupe[0] ?? ' ').join('').replace(décimale[0] ?? ',', '.');
      const n = propre === '' ? 0 : Number(propre);
      return Number.isFinite(n) ? n / 100 ** pourcents : err(ErrorType.VALUE);
    },
  },
  CONVERT: {
    fr: 'CONVERT',
    p: [N, S, S],
    calc: (_a, v, de: string, vers: string) => {
      if (versCelsius[de] && versCelsius[vers]) return versCelsius[vers][1](versCelsius[de][0](v));
      const [a, b] = [unité(de), unité(vers)];
      return a && b && a[0] === b[0] ? Number(((v * a[1]) / b[1]).toPrecision(15)) : err(ErrorType.NA);
    },
  },
  TYPE: { fr: 'TYPE', p: [X], calc: (_a, v) => (v instanceof SimpleRangeValue ? 64 : ({ number: 1, symbol: 1, string: 2, boolean: 4 } as Record<string, number>)[typeof nu(v)] ?? 16) },
  MDETERM: { fr: 'DETERMAT', p: [Z], calc: (_a, z: SimpleRangeValue) => (z.width() === z.height() && nombres(z).length === z.width() ** 2 ? déterminant(rangée(z).map((l) => l.map((v) => nu(v) as number))) : err(ErrorType.VALUE)) },
  SORTBY: {
    fr: 'TRIERPAR',
    p: [Z, Z, défaut(N, 1)],
    répéter: 2,
    calc: (_a, z: SimpleRangeValue, ...clés) => {
      const d = rangée(z);
      const paires: [Valeur[], number][] = [];
      for (let i = 0; i < clés.length; i += 2) paires.push([clés[i].valuesFromTopLeftCorner(), clés[i + 1] ?? 1]);
      if (paires.some(([l]) => l.length !== d.length)) return err(ErrorType.VALUE);
      return tableau(d.map((_, i) => i).sort((a, b) => { for (const [l, s] of paires) { const o = ordre(l[a], l[b]) * s; if (o) return o; } return a - b; }).map((i) => d[i]));
    },
    taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[0], état); return new ArraySize(t.width, t.height); },
  },
  TAKE: {
    fr: 'PRENDRE',
    p: [Z, libre(N), libre(N)],
    calc: (_a, z: SimpleRangeValue, l, c) => tableau(tranche(rangée(z), l || undefined, true).map((x) => tranche(x, c || undefined, true))),
    taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[0], état); return new ArraySize(longueur(t.width, entierDe(ast.args[2]), true), longueur(t.height, entierDe(ast.args[1]), true)); },
  },
  DROP: {
    fr: 'EXCLURE',
    p: [Z, libre(N), libre(N)],
    calc: (_a, z: SimpleRangeValue, l, c) => tableau(tranche(rangée(z), l, false).map((x) => tranche(x, c, false))),
    taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[0], état); return new ArraySize(longueur(t.width, entierDe(ast.args[2]), false), longueur(t.height, entierDe(ast.args[1]), false)); },
  },
  CHOOSECOLS: {
    fr: 'CHOISIRCOLS',
    p: [Z, N],
    répéter: 1,
    calc: (_a, z: SimpleRangeValue, ...n: number[]) => (n.some((i) => !i || Math.abs(i) > z.width()) ? err(ErrorType.VALUE) : tableau(rangée(z).map((l) => n.map((i) => l[i > 0 ? i - 1 : l.length + i])))),
    taille: (aide, ast, état) => new ArraySize(ast.args.length - 1, tailleDe(aide, ast.args[0], état).height),
  },
  CHOOSEROWS: {
    fr: 'CHOISIRLIGNES',
    p: [Z, N],
    répéter: 1,
    calc: (_a, z: SimpleRangeValue, ...n: number[]) => (n.some((i) => !i || Math.abs(i) > z.height()) ? err(ErrorType.VALUE) : tableau(n.map((i) => rangée(z)[i > 0 ? i - 1 : z.height() + i]))),
    taille: (aide, ast, état) => new ArraySize(tailleDe(aide, ast.args[0], état).width, ast.args.length - 1),
  },
  TOCOL: { fr: 'DANSCOL', p: [Z], calc: (_a, z: SimpleRangeValue) => tableau((z.valuesFromTopLeftCorner() as Valeur[]).map((v) => [v])), taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[0], état); return new ArraySize(1, t.width * t.height); } },
  TOROW: { fr: 'DANSLIGNE', p: [Z], calc: (_a, z: SimpleRangeValue) => tableau([z.valuesFromTopLeftCorner() as Valeur[]]), taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[0], état); return new ArraySize(t.width * t.height, 1); } },
};

/** Les calculs de SOUS.TOTAL et d'AGREGAT, par numéro. */
function agréger(f: number, valeurs: ReturnType<typeof nu>[], n = 1): Résultat {
  const l = valeurs.filter((v): v is number => typeof v === 'number');
  const tri = [...l].sort((a, b) => a - b);
  if (!l.length && ![2, 3, 4, 5, 6, 9].includes(f)) return err(f === 13 ? ErrorType.NA : f > 13 ? ErrorType.NUM : ErrorType.DIV_BY_ZERO);
  const m = moyenne(l);
  const s2 = l.reduce((t, x) => t + (x - m) ** 2, 0);
  const quantile = (p: number) => { const i = p * (tri.length - 1); const b = Math.floor(i); return tri[b] + (i - b) * ((tri[b + 1] ?? tri[b]) - tri[b]); };
  switch (f) {
    case 1: return m;
    case 2: return l.length;
    case 3: return valeurs.filter((v) => typeof v !== 'symbol').length;
    case 4: return tri[tri.length - 1] ?? 0;
    case 5: return tri[0] ?? 0;
    case 6: return l.length ? l.reduce((a, b) => a * b, 1) : 0;
    case 7: return l.length > 1 ? Math.sqrt(s2 / (l.length - 1)) : err(ErrorType.DIV_BY_ZERO);
    case 8: return Math.sqrt(s2 / l.length);
    case 9: return l.reduce((a, b) => a + b, 0);
    case 10: return l.length > 1 ? s2 / (l.length - 1) : err(ErrorType.DIV_BY_ZERO);
    case 11: return s2 / l.length;
    case 12: return quantile(0.5);
    case 13: return mode(SimpleRangeValue.onlyNumbers([l]));
    case 14: return tri[tri.length - n] ?? err(ErrorType.NUM);
    case 15: return tri[n - 1] ?? err(ErrorType.NUM);
    case 16: return n < 0 || n > 1 ? err(ErrorType.NUM) : quantile(n);
    case 17: return n < 0 || n > 4 ? err(ErrorType.NUM) : quantile(n / 4);
    default: return err(ErrorType.VALUE);
  }
}
/** La cellule ou la zone que cite un argument, sans la calculer ; null si c'est autre chose qu'une référence. */
function zoneCitée(a: Interne, état: Interne): { feuille: number; zone: Range } | null {
  const [début, fin] = a?.type === 'CELL_REFERENCE' ? [a.reference, a.reference] : a?.type?.endsWith('RANGE') ? [a.start, a.end] : [null, null];
  if (!début) return null;
  const base = état.formulaAddress;
  const colonnes = a.type === 'COLUMN_RANGE';
  const lignes = a.type === 'ROW_RANGE';
  const p = colonnes ? { sheet: début.sheet, row: 0, col: début.toSimpleColumnAddress(base).col } : lignes ? { sheet: début.sheet, row: début.toSimpleRowAddress(base).row, col: 0 } : début.toSimpleCellAddress(base);
  const q = colonnes ? { row: MAX_ROWS - 1, col: fin.toSimpleColumnAddress(base).col } : lignes ? { row: fin.toSimpleRowAddress(base).row, col: MAX_COLS - 1 } : fin.toSimpleCellAddress(base);
  return { feuille: p.sheet, zone: { r1: p.row, c1: p.col, r2: q.row, c2: q.col } };
}
/** Les valeurs des arguments de SOUS.TOTAL et d'AGREGAT, sans les autres sous-totaux ni, au choix, les lignes masquées. */
function valeursVisibles(aide: Interne, asts: Interne[], état: Interne, o: { masquées: boolean; filtrées: boolean; totaux: boolean }): ReturnType<typeof nu>[] {
  const g = aide.dependencyGraph;
  const suivi = suivis.get(g);
  if (suivi) suivi.utilisé = true;
  return asts.flatMap((ast) => {
    const cité = zoneCitée(ast, état);
    if (!cité) { const v = aide.evaluateAst(ast, état) as Résultat; return v instanceof SimpleRangeValue ? plage(v) : [nu(v)]; }
    const { feuille, zone: z } = cité;
    const l: ReturnType<typeof nu>[] = [];
    const [r2, c2] = [Math.min(z.r2, g.getSheetHeight(feuille) - 1), Math.min(z.c2, g.getSheetWidth(feuille) - 1)];
    for (let r = z.r1; r <= r2; r++) {
      const cachée = suivi?.ligne(feuille, r);
      if ((cachée === 'f' && o.filtrées) || (cachée === 'm' && o.masquées)) continue;
      for (let c = z.c1; c <= c2; c++) if (!(o.totaux && suivi?.total(feuille, r, c))) l.push(nu(g.getScalarValue({ sheet: feuille, row: r, col: c })));
    }
    return l;
  });
}
const décalé = (v: number, d: number): number => { const [m, e = '0'] = String(v).split('e'); return Number(`${m}e${Number(e) + d}`); };
/** Arrondit comme Excel : sur l'écriture à 15 chiffres, pour que 0,05 (en fait 0,04999…) donne bien 0,1. */
const arrondirÀ = (n: number, d: number, comment: (x: number) => number): Résultat => {
  const x = Math.sign(n) * décalé(comment(décalé(Number(Math.abs(n).toPrecision(15)), Math.trunc(d))), -Math.trunc(d));
  return Number.isFinite(x) ? x : n;
};
const morceauDeDate = (n: number, i: 0 | 1 | 2): Résultat => {
  if (n < 0 || n > 2958466) return err(ErrorType.NUM);
  if (n < 1) return [1900, 1, 0][i];
  const d = dateDeNuméro(Math.floor(n));
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()][i];
};

// ---------- INDIRECT et DECALER : des zones connues seulement pendant le calcul ----------

/** Pour chaque moteur : les noms du classeur, et ce que ses INDIRECT et DECALER ont donné la dernière fois. */
interface Vues {
  noms: () => readonly Nom[];
  /** Une ligne masquée par un filtre (f) ou à la main (m). */
  ligne: (feuille: number, r: number) => 'f' | 'm' | null;
  /** Vrai si la cellule est elle-même un sous-total. */
  total: (feuille: number, r: number, c: number) => boolean;
}
interface Suivi extends Vues { résultats: Map<string, string>; changé: boolean; utilisé: boolean }
const suivis = new WeakMap<object, Suivi>();
export function suivre(moteur: HyperFormula, vues: Vues): Suivi {
  const suivi: Suivi = { ...vues, résultats: new Map(), changé: false, utilisé: false };
  suivis.set((moteur as Interne)._dependencyGraph, suivi);
  return suivi;
}
function lireZoneDuMoteur(aide: Interne, état: Interne, feuille: number, z: Range): Résultat {
  const g = aide.dependencyGraph;
  if (z.r1 < 0 || z.c1 < 0 || z.r2 >= MAX_ROWS || z.c2 >= MAX_COLS) return err(ErrorType.REF);
  const [r2, c2] = [Math.min(z.r2, Math.max(z.r1, g.getSheetHeight(feuille) - 1)), Math.min(z.c2, Math.max(z.c1, g.getSheetWidth(feuille) - 1))];
  if ((r2 - z.r1 + 1) * (c2 - z.c1 + 1) > 2_000_000) return err(ErrorType.NUM);
  const données: Valeur[][] = [];
  const suivi = suivis.get(g);
  // Une cellule pas encore calculée compte pour vide ; un deuxième passage la reprendra.
  const lire = (r: number, c: number): Valeur => { try { return g.getScalarValue({ sheet: feuille, row: r, col: c }); } catch { if (suivi) suivi.changé = true; return EmptyValue; } };
  for (let r = z.r1; r <= r2; r++) { const l: Valeur[] = []; for (let c = z.c1; c <= c2; c++) l.push(lire(r, c)); données.push(l); }
  if (suivi) {
    suivi.utilisé = true;
    const { sheet, row, col } = état.formulaAddress;
    const [k, v] = [`${sheet}:${row}:${col}:${feuille}:${z.r1}:${z.c1}:${z.r2}:${z.c2}`, JSON.stringify(données.map((l) => l.map((x) => (typeof x === 'symbol' ? null : x instanceof CellError ? x.type : nu(x)))))];
    if (suivi.résultats.get(k) !== v) { suivi.résultats.set(k, v); suivi.changé = true; }
  }
  return données.length === 1 && données[0].length === 1 ? données[0][0] : SimpleRangeValue.onlyValues(données as Interne);
}
function lireAdresse(texte: string, ligne: number, colonne: number, styleA1: boolean): { feuille: string | null; zone: Range } | null {
  if (styleA1) return lireRéférence(texte);
  // L1C1 : « L2C3 », ou « L(-1)C » compté depuis la formule.
  const m = /^(?:('(?:[^']|'')*'|[^!']+)!)?([^!]+)$/.exec(texte.trim());
  const cellules = (m?.[2] ?? '').split(':').map((t) => /^[LR](\d+|[([]-?\d+[)\]])?C(\d+|[([]-?\d+[)\]])?$/i.exec(t.trim()));
  if (!m || cellules.length > 2 || cellules.some((x) => !x)) return null;
  const rang = (t: string | undefined, ici: number) => (!t ? ici : /^\d/.test(t) ? Number(t) - 1 : ici + Number(t.slice(1, -1)));
  const p = cellules.map((x) => ({ r: rang(x![1], ligne), c: rang(x![2], colonne) }));
  const q = p[p.length - 1];
  return { feuille: m[1] ? m[1].replace(/^'|'$/g, '').replace(/''/g, "'") : null, zone: { r1: Math.min(p[0].r, q.r), c1: Math.min(p[0].c, q.c), r2: Math.max(p[0].r, q.r), c2: Math.max(p[0].c, q.c) } };
}
const ENTIER = (aide: Interne, ast: Interne, état: Interne, défaut: number): number | CellError => {
  if (!ast || ast.type === 'EMPTY') return défaut;
  const v = nu(aide.evaluateAst(ast, état));
  if (v instanceof CellError) return v;
  const n = typeof v === 'symbol' ? 0 : typeof v === 'boolean' ? Number(v) : typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return Number.isFinite(n) ? Math.trunc(n) : err(ErrorType.VALUE);
};
Object.assign(AJOUTS, {
  INDIRECT: {
    fr: 'INDIRECT', p: [S, défaut({ argumentType: T.BOOLEAN }, true)], volatile: true,
    brut: (aide, ast, état) => aide.runFunction(ast.args, état, aide.metadata('INDIRECT'), (texteRéférence: string, styleA1: boolean) => {
      const { sheet, row, col } = état.formulaAddress;
      const g = aide.dependencyGraph;
      const nom = suivis.get(g)?.noms().find((n) => n.nom.toLowerCase() === texteRéférence.trim().toLowerCase());
      const ref = lireAdresse(nom ? nom.ref.replace(/^=/, '') : texteRéférence, row, col, nom ? true : styleA1);
      if (!ref) return err(ErrorType.REF);
      let feuille = sheet;
      try { if (ref.feuille !== null) feuille = g.getSheetId(ref.feuille) as number; } catch { return err(ErrorType.REF); }
      return lireZoneDuMoteur(aide, état, feuille, ref.zone);
    }),
  },
  // Le moteur cherche un texte exact ; Excel accepte aussi « *an* » et « Poi?e ».
  MATCH: {
    fr: 'EQUIV', p: [V, Z, défaut(N, 1)],
    brut: (aide, ast, état) => {
      const clé = ast.args[0] ? nu(aide.evaluateAst(ast.args[0], état)) : null;
      if (typeof clé === 'string' && /[*?~]/.test(clé) && ENTIER(aide, ast.args[2], état, 1) === 0)
        return aide.runFunction(ast.args, état, aide.metadata('MATCH'), (v: Valeur, z: SimpleRangeValue) => { const i = chercher(z.valuesFromTopLeftCorner() as Valeur[], v, 2, 1); return i < 0 ? err(ErrorType.NA) : i + 1; });
      return (new (RechercheDuMoteur as Interne)(aide.interpreter) as Interne).match(ast, état);
    },
  },
  // « =A1:A3 » tout seul : la zone s'étale, comme dans Excel 365.
  'TTO.RANGE': {
    fr: 'TTO.ZONE', p: [Z],
    calc: (_a, z: SimpleRangeValue) => tableau((z.data as Valeur[][]).map((l) => l.map((v) => (typeof v === 'symbol' ? 0 : v)))),
    taille: (aide, ast, état) => { const t = tailleDe(aide, ast.args[0], état); return new ArraySize(t.width, t.height); },
  },
  'TTO.OFFSET': {
    fr: 'TTO.DECALER', p: [X, N, N, libre(N), libre(N)], volatile: true,
    brut: (aide, ast, état) => {
      const cité = zoneCitée(ast.args[0], état);
      if (!cité) return err(ErrorType.VALUE);
      const p = { sheet: cité.feuille, row: cité.zone.r1, col: cité.zone.c1 };
      const q = { row: cité.zone.r2, col: cité.zone.c2 };
      const [dl, dc] = [ENTIER(aide, ast.args[1], état, 0), ENTIER(aide, ast.args[2], état, 0)];
      const [h, l] = [ENTIER(aide, ast.args[3], état, q.row - p.row + 1), ENTIER(aide, ast.args[4], état, q.col - p.col + 1)];
      for (const x of [dl, dc, h, l]) if (x instanceof CellError) return x;
      if (!h || !l) return err(ErrorType.REF);
      const [r, c] = [p.row + (dl as number), p.col + (dc as number)];
      const [r2, c2] = [r + (h as number) - Math.sign(h as number), c + (l as number) - Math.sign(l as number)];
      return lireZoneDuMoteur(aide, état, p.sheet, { r1: Math.min(r, r2), r2: Math.max(r, r2), c1: Math.min(c, c2), c2: Math.max(c, c2) });
    },
  },
  SUBTOTAL: {
    fr: 'SOUS.TOTAL', p: [N, X], répéter: 1, volatile: true,
    brut: (aide, ast, état) => {
      const f = ENTIER(aide, ast.args[0], état, 0);
      if (f instanceof CellError) return f;
      if (ast.args.length < 2 || !((f >= 1 && f <= 11) || (f >= 101 && f <= 111))) return err(ErrorType.VALUE);
      const l = valeursVisibles(aide, ast.args.slice(1), état, { filtrées: true, masquées: f > 100, totaux: true });
      return (f % 100 === 3 || f % 100 === 2 ? undefined : l.find((v): v is CellError => v instanceof CellError)) ?? agréger(f % 100, l);
    },
  },
  AGGREGATE: {
    fr: 'AGREGAT', p: [N, N, X, libre(X)], répéter: 1, volatile: true,
    brut: (aide, ast, état) => {
      const [f, o] = [ENTIER(aide, ast.args[0], état, 0), ENTIER(aide, ast.args[1], état, 0)];
      if (f instanceof CellError) return f;
      if (o instanceof CellError) return o;
      if (ast.args.length < 3) return err(ErrorType.VALUE);
      const avecRang = f >= 14;
      const cachées = [1, 3, 5, 7].includes(o);
      const l = valeursVisibles(aide, avecRang ? [ast.args[2]] : ast.args.slice(2), état, { filtrées: cachées, masquées: cachées, totaux: o < 4 });
      const e = [2, 3, 6, 7].includes(o) ? undefined : l.find((v): v is CellError => v instanceof CellError);
      const k = avecRang ? nu(aide.evaluateAst(ast.args[3], état)) : 1;
      return e ?? (k instanceof CellError ? k : agréger(f, l.filter((v) => !(v instanceof CellError)), Number(typeof k === 'symbol' ? 0 : k)));
    },
  },
  ROUND: { fr: 'ARRONDI', p: [N, défaut(N, 0)], calc: (_a, n: number, d: number) => arrondirÀ(n, d, Math.round) },
  ROUNDUP: { fr: 'ARRONDI.SUP', p: [N, défaut(N, 0)], calc: (_a, n: number, d: number) => arrondirÀ(n, d, Math.ceil) },
  ROUNDDOWN: { fr: 'ARRONDI.INF', p: [N, défaut(N, 0)], calc: (_a, n: number, d: number) => arrondirÀ(n, d, Math.floor) },
  YEAR: { fr: 'ANNEE', p: [N], calc: (_a, n: number) => morceauDeDate(n, 0) },
  MONTH: { fr: 'MOIS', p: [N], calc: (_a, n: number) => morceauDeDate(n, 1) },
  DAY: { fr: 'JOUR', p: [N], calc: (_a, n: number) => morceauDeDate(n, 2) },
  'ERROR.TYPE': {
    fr: 'TYPE.ERREUR', p: [X],
    calc: (_a, v: Valeur) => (v instanceof CellError ? (({ [ErrorType.DIV_BY_ZERO]: 2, [ErrorType.VALUE]: 3, [ErrorType.REF]: 4, [ErrorType.NAME]: 5, [ErrorType.NUM]: 6, [ErrorType.NA]: 7, [ErrorType.SPILL]: 9 } as Record<string, number>)[v.type] ?? 8) : err(ErrorType.NA)),
  },
} satisfies Record<string, Définition>);

/** Les vrais noms français d'Excel, là où la traduction du moteur manque ou se trompe. */
const NOMS_CORRIGÉS: Record<string, string> = { SWITCH: 'SI.MULTIPLE', FILTER: 'FILTRE', VSTACK: 'ASSEMB.V', HSTACK: 'ASSEMB.H', MAXIFS: 'MAX.SI.ENS', MINIFS: 'MIN.SI.ENS', 'ISO.CEILING': 'ISO.PLAFOND', 'CEILING.PRECISE': 'PLAFOND.PRECIS', 'FLOOR.PRECISE': 'PLANCHER.PRECIS', ARABIC: 'CHIFFRE.ARABE' };

export const versFrançais = new Map<string, string>();
export const versAnglais = new Map<string, string>();
const nomsAnglais = enGB.functions as Record<string, string>;
for (const [id, nom] of Object.entries({ ...frFR.functions, ...NOMS_CORRIGÉS, ...Object.fromEntries(Object.entries(AJOUTS).map(([id, d]) => [id, d.fr])) })) {
  const fr = nom || id;
  const en = nomsAnglais[id] || id;
  versFrançais.set(en.toUpperCase(), fr);
  versAnglais.set(fr.toUpperCase(), en);
}
versFrançais.set('LET', 'LET');
versAnglais.set('LET', 'LET');

let RechercheDuMoteur: FunctionPluginDefinition | undefined;
let prêt = false;
/** Installe les fonctions ajoutées et la langue française ; ne fait rien la deuxième fois. */
export function installerFonctions(): void {
  if (prêt) return;
  prêt = true;
  RechercheDuMoteur = HyperFormula.getFunctionPlugin('MATCH');
  class Compléments extends FunctionPlugin {}
  const déclarées: Record<string, FunctionMetadata> = {};
  const méthodes = Compléments.prototype as unknown as Record<string, unknown>;
  Object.entries(AJOUTS).forEach(([id, d], i) => {
    const méthode = `calcul${i}`;
    déclarées[id] = { method: méthode, parameters: d.p, ...(d.répéter ? { repeatLastArgs: d.répéter } : {}), ...(d.volatile ? { isVolatile: true } : {}), ...(d.taille ? { sizeOfResultArrayMethod: `taille${i}`, vectorizationForbidden: true, enableArrayArithmeticForArguments: true } : {}) };
    méthodes[méthode] = function (this: Interne, ast: Interne, état: Interne) {
      return d.brut ? d.brut(this, ast, état) : this.runFunction(ast.args, état, this.metadata(id), (...a: Interne[]) => d.calc!(this, ...a));
    };
    if (d.taille) méthodes[`taille${i}`] = function (this: Interne, ast: Interne, état: Interne) {
      // Il manque un paramètre : pas de taille à prévoir, le calcul dira l'erreur.
      if (ast.args.length < Math.max(1, d.p.filter((p) => !p.optionalArg && p.defaultValue === undefined).length)) return ArraySize.error();
      try {
        return d.taille!(this, ast, état);
      } catch {
        return ArraySize.error();
      }
    };
  });
  (Compléments as unknown as { implementedFunctions: unknown }).implementedFunctions = déclarées;
  const noms = Object.fromEntries(Object.entries(AJOUTS).map(([id, d]) => [id, d.fr]));
  if (!HyperFormula.getRegisteredLanguagesCodes().includes('frFR')) {
    HyperFormula.registerLanguage('frFR', { ...frFR, functions: { ...frFR.functions, ...NOMS_CORRIGÉS } } as RawTranslationPackage);
  }
  for (const id of Object.keys(AJOUTS)) HyperFormula.registerFunction(id, Compléments as unknown as FunctionPluginDefinition, { frFR: noms, enGB: Object.fromEntries(Object.keys(AJOUTS).map((x) => [x, x])) });
  // Un critère pris dans une cellule vide vaut 0, comme dans Excel (SOMME.SI, NB.SI…) ; le moteur, lui, le refuse.
  const essai = HyperFormula.buildEmpty({ licenseKey: 'gpl-v3' });
  const critères = Object.getPrototypeOf((essai as Interne)._evaluator?.interpreter?.criterionBuilder ?? {});
  if (critères.fromCellValue) {
    const lire = critères.fromCellValue;
    critères.fromCellValue = function (this: Interne, v: unknown, a: Interne) {
      // « >abc » compare des textes, ce que le moteur refuse aussi.
      const m = typeof v === 'string' ? /^(<=|>=|<|>)([^=<>].*)$/s.exec(v) : null;
      if (m && a.coerceToMaybeNumber(m[2]) === undefined) {
        const vrai = (d: number) => (m[1] === '<' ? d < 0 : m[1] === '>' ? d > 0 : m[1] === '<=' ? d <= 0 : d >= 0);
        return { operator: 'GREATER_THAN', value: `${v}`, lambda: (x: unknown) => typeof x === 'string' && x !== '' && vrai(ordre(x, m[2])) };
      }
      return lire.call(this, v === EmptyValue ? 0 : v, a);
    };
  }
  essai.destroy();
}

// ---------- L'assistant de fonctions ----------

export interface FicheDeFonction { nom: string; catégorie: string; arguments: string; aide: string }

const FICHES = `
Courantes
SOMME(nombre1;[nombre2]…)|Additionne des nombres ou les nombres d’une zone.
MOYENNE(nombre1;[nombre2]…)|La moyenne des nombres.
NB(valeur1;[valeur2]…)|Compte les cellules qui contiennent un nombre.
NBVAL(valeur1;[valeur2]…)|Compte les cellules qui ne sont pas vides.
MAX(nombre1;[nombre2]…)|Le plus grand nombre.
MIN(nombre1;[nombre2]…)|Le plus petit nombre.
SI(test;si_vrai;[si_faux])|Renvoie une valeur si la condition est vraie, une autre sinon.
SOMME.SI(plage;critère;[somme_plage])|Additionne les cellules qui répondent à un critère, par exemple ">10" ou "Paris".
NB.SI(plage;critère)|Compte les cellules qui répondent à un critère.
RECHERCHEV(valeur;table;no_colonne;[valeur_proche])|Cherche une valeur dans la première colonne d’un tableau et renvoie celle d’une autre colonne. Mets FAUX à la fin pour une recherche exacte.
RECHERCHEX(valeur;plage_recherche;plage_résultat;[si_absent];[correspondance];[sens])|Cherche une valeur dans une plage et renvoie celle qui lui correspond dans une autre.
ARRONDI(nombre;décimales)|Arrondit au nombre de décimales demandé.
AUJOURDHUI()|La date du jour.
Logique
ET(test1;[test2]…)|Vrai si toutes les conditions sont vraies.
OU(test1;[test2]…)|Vrai si au moins une condition est vraie.
NON(test)|L’inverse d’une condition.
OUX(test1;[test2]…)|Vrai si un nombre impair de conditions sont vraies.
SI.CONDITIONS(test1;valeur1;[test2;valeur2]…)|La valeur qui suit la première condition vraie.
SI.MULTIPLE(expression;cas1;résultat1;[cas2;résultat2]…;[défaut])|Compare une valeur à une liste de cas.
SIERREUR(valeur;si_erreur)|Remplace une erreur par autre chose.
SI.NON.DISP(valeur;si_absent)|Remplace seulement l’erreur #N/A.
VRAI()|La valeur logique vrai.
FAUX()|La valeur logique faux.
Maths
PRODUIT(nombre1;[nombre2]…)|Multiplie des nombres.
SOMMEPROD(matrice1;[matrice2]…)|Multiplie les éléments de même place, puis additionne le tout.
SOMME.SI.ENS(somme_plage;plage1;critère1;[plage2;critère2]…)|Additionne les cellules qui répondent à plusieurs critères.
SOUS.TOTAL(no_fonction;plage1;[plage2]…)|Un total qui ignore les autres sous-totaux (9 : somme, 1 : moyenne, 2 : nombre).
ARRONDI.SUP(nombre;décimales)|Arrondit en s’éloignant de zéro.
ARRONDI.INF(nombre;décimales)|Arrondit en se rapprochant de zéro.
ARRONDI.AU.MULTIPLE(nombre;multiple)|Arrondit au multiple le plus proche.
PLAFOND(nombre;précision)|Arrondit au multiple supérieur.
PLANCHER(nombre;précision)|Arrondit au multiple inférieur.
ENT(nombre)|Arrondit à l’entier inférieur.
TRONQUE(nombre;[décimales])|Enlève les décimales sans arrondir.
MOD(nombre;diviseur)|Le reste d’une division.
QUOTIENT(numérateur;dénominateur)|La partie entière d’une division.
ABS(nombre)|La valeur sans son signe.
SIGNE(nombre)|1, 0 ou -1 selon le signe.
PUISSANCE(nombre;exposant)|Élève un nombre à une puissance.
RACINE(nombre)|La racine carrée.
EXP(nombre)|e élevé à une puissance.
LN(nombre)|Le logarithme népérien.
LOG(nombre;[base])|Le logarithme dans la base voulue (10 sinon).
LOG10(nombre)|Le logarithme décimal.
PI()|Le nombre pi.
SIN(angle)|Le sinus d’un angle en radians.
COS(angle)|Le cosinus d’un angle en radians.
TAN(angle)|La tangente d’un angle en radians.
ASIN(nombre)|L’angle dont on connaît le sinus.
ACOS(nombre)|L’angle dont on connaît le cosinus.
ATAN(nombre)|L’angle dont on connaît la tangente.
ATAN2(x;y)|L’angle d’un point de coordonnées x et y.
RADIANS(angle)|Convertit des degrés en radians.
DEGRES(angle)|Convertit des radians en degrés.
FACT(nombre)|La factorielle.
COMBIN(total;choisis)|Le nombre de combinaisons possibles.
PERMUTATION(total;choisis)|Le nombre d’arrangements possibles.
PGCD(nombre1;[nombre2]…)|Le plus grand commun diviseur.
PPCM(nombre1;[nombre2]…)|Le plus petit commun multiple.
PAIR(nombre)|Arrondit au nombre pair suivant.
IMPAIR(nombre)|Arrondit au nombre impair suivant.
ALEA()|Un nombre au hasard entre 0 et 1.
ALEA.ENTRE.BORNES(min;max)|Un nombre entier au hasard entre deux bornes.
SOMME.CARRES(nombre1;[nombre2]…)|La somme des carrés.
ROMAIN(nombre;[type])|Écrit un nombre en chiffres romains.
CHIFFRE.ARABE(texte)|Relit un nombre écrit en chiffres romains.
BASE(nombre;base;[longueur])|Écrit un nombre dans une autre base.
DECIMAL(texte;base)|Relit un nombre écrit dans une autre base.
PRODUITMAT(matrice1;matrice2)|Le produit de deux matrices.
DETERMAT(matrice)|Le déterminant d’une matrice.
CONVERT(nombre;de_unité;vers_unité)|Convertit une mesure : "km" en "mi", "kg" en "lbm", "C" en "F"…
AGREGAT(no_fonction;options;plage;[k])|Un calcul qui ignore les erreurs de la plage.
Statistiques
NB.VIDE(plage)|Compte les cellules vides.
NB.SI.ENS(plage1;critère1;[plage2;critère2]…)|Compte les lignes qui répondent à plusieurs critères.
MOYENNE.SI(plage;critère;[plage_moyenne])|La moyenne des cellules qui répondent à un critère.
MOYENNE.SI.ENS(plage_moyenne;plage1;critère1;…)|La moyenne avec plusieurs critères.
MAX.SI.ENS(plage_max;plage1;critère1;…)|Le plus grand nombre parmi les lignes qui répondent aux critères.
MIN.SI.ENS(plage_min;plage1;critère1;…)|Le plus petit nombre parmi les lignes qui répondent aux critères.
MEDIANE(nombre1;[nombre2]…)|La valeur du milieu.
MODE(nombre1;[nombre2]…)|La valeur la plus fréquente.
RANG(nombre;plage;[ordre])|Le classement d’un nombre dans une liste (ordre 1 : du plus petit au plus grand).
GRANDE.VALEUR(plage;k)|La k-ième plus grande valeur.
PETITE.VALEUR(plage;k)|La k-ième plus petite valeur.
CENTILE(plage;k)|La valeur sous laquelle se trouve une part des données (0,9 pour 90 %).
QUARTILE(plage;quart)|Un quartile : 1, 2 ou 3.
RANG.POURCENTAGE(plage;x;[précision])|La place d’une valeur, en pourcentage.
ECARTYPE.STANDARD(nombre1;[nombre2]…)|L’écart-type d’un échantillon.
ECARTYPE.PEARSON(nombre1;[nombre2]…)|L’écart-type d’une population entière.
VAR.S(nombre1;[nombre2]…)|La variance d’un échantillon.
VAR.P.N(nombre1;[nombre2]…)|La variance d’une population entière.
COEFFICIENT.CORRELATION(matrice1;matrice2)|La corrélation entre deux séries.
PENTE(y_connus;x_connus)|La pente de la droite de tendance.
ORDONNEE.ORIGINE(y_connus;x_connus)|L’ordonnée à l’origine de la droite de tendance.
COEFFICIENT.DETERMINATION(y_connus;x_connus)|La qualité d’une droite de tendance (R²).
PREVISION.LINEAIRE(x;y_connus;x_connus)|Prolonge une tendance.
FREQUENCE(données;bornes)|Compte les valeurs par tranches ; le résultat s’étale vers le bas.
DROITEREG(y_connus;[x_connus];[ordonnée];[détails])|La pente et l’ordonnée à l’origine de la droite de tendance.
TENDANCE(y_connus;[x_connus];[nouveaux_x];[ordonnée])|Les valeurs prévues par la droite de tendance.
LOGREG(y_connus;[x_connus];[constante];[détails])|Les coefficients de la courbe exponentielle de tendance.
CROISSANCE(y_connus;[x_connus];[nouveaux_x];[constante])|Les valeurs prévues par une tendance exponentielle.
MOYENNE.REDUITE(plage;part)|La moyenne sans les valeurs extrêmes.
MOYENNE.GEOMETRIQUE(nombre1;[nombre2]…)|La moyenne géométrique.
LOI.NORMALE.N(x;moyenne;écart_type;cumulé)|La loi normale.
Texte
CONCAT(texte1;[texte2]…)|Colle des textes ou les cellules d’une zone.
CONCATENER(texte1;[texte2]…)|Colle plusieurs textes.
JOINDRE.TEXTE(séparateur;ignorer_vides;texte1;[texte2]…)|Colle des textes avec un séparateur entre eux.
GAUCHE(texte;[nombre])|Les premiers caractères.
DROITE(texte;[nombre])|Les derniers caractères.
STXT(texte;départ;nombre)|Des caractères pris au milieu.
NBCAR(texte)|Le nombre de caractères.
MAJUSCULE(texte)|Met en majuscules.
MINUSCULE(texte)|Met en minuscules.
NOMPROPRE(texte)|Met une majuscule à chaque mot.
SUPPRESPACE(texte)|Enlève les espaces en trop.
SUBSTITUE(texte;ancien;nouveau;[occurrence])|Remplace un texte par un autre.
REMPLACER(texte;départ;nombre;nouveau)|Remplace des caractères d’après leur position.
TROUVE(cherché;texte;[départ])|La position d’un texte, en respectant les majuscules.
CHERCHE(cherché;texte;[départ])|La position d’un texte, sans tenir compte des majuscules.
TEXTE(valeur;format)|Écrit un nombre ou une date avec un format : "# ##0,00", "jj/mm/aaaa".
CNUM(texte)|Transforme un texte en nombre.
VALEURNOMBRE(texte;[décimale];[groupe])|Transforme un texte en nombre avec ses propres séparateurs.
TEXTE.AVANT(texte;séparateur;[occurrence])|Ce qui vient avant un séparateur.
TEXTE.APRES(texte;séparateur;[occurrence])|Ce qui vient après un séparateur.
REPT(texte;fois)|Répète un texte.
EXACT(texte1;texte2)|Vrai si deux textes sont strictement identiques.
CAR(nombre)|Le caractère qui porte ce numéro.
CODE(texte)|Le numéro du premier caractère.
EPURAGE(texte)|Enlève les caractères qui ne s’impriment pas.
DEVISE(nombre;[décimales])|Écrit un montant en euros.
Dates
MAINTENANT()|La date et l’heure actuelles.
DATE(année;mois;jour)|Fabrique une date.
ANNEE(date)|L’année d’une date.
MOIS(date)|Le mois d’une date (1 à 12).
JOUR(date)|Le jour du mois.
JOURSEM(date;[type])|Le jour de la semaine ; mets 2 pour que lundi soit 1.
NO.SEMAINE.ISO(date)|Le numéro de semaine utilisé en France.
HEURE(heure)|L’heure (0 à 23).
MINUTE(heure)|Les minutes.
SECONDE(heure)|Les secondes.
TEMPS(heure;minute;seconde)|Fabrique une heure.
MOIS.DECALER(date;mois)|La même date, des mois plus tard ou plus tôt.
FIN.MOIS(date;mois)|Le dernier jour d’un mois.
JOURS(date_fin;date_début)|Le nombre de jours entre deux dates.
DATEDIF(date_début;date_fin;unité)|L’écart entre deux dates : "Y" en années, "M" en mois, "D" en jours.
NB.JOURS.OUVRES(date_début;date_fin;[fériés])|Le nombre de jours de travail entre deux dates.
SERIE.JOUR.OUVRE(date_début;jours;[fériés])|La date après un nombre de jours de travail.
DATEVAL(texte)|Transforme un texte en date.
FRACTION.ANNEE(date_début;date_fin;[base])|La part d’année entre deux dates.
Recherche
RECHERCHEH(valeur;table;no_ligne;[valeur_proche])|Comme RECHERCHEV, mais cherche dans la première ligne.
INDEX(matrice;no_ligne;[no_colonne])|La valeur à un croisement de ligne et de colonne.
EQUIV(valeur;plage;[type])|La position d’une valeur dans une plage ; mets 0 pour une recherche exacte.
EQUIVX(valeur;plage;[correspondance];[sens])|La position d’une valeur, exacte par défaut.
RECHERCHE(valeur;plage;[plage_résultat])|Cherche dans une liste triée.
DECALER(référence;lignes;colonnes;[hauteur];[largeur])|Une zone décalée par rapport à une autre.
CHOISIR(numéro;valeur1;[valeur2]…)|Choisit une valeur dans une liste d’après son numéro.
FILTRE(plage;condition1;[condition2]…)|Ne garde que les lignes qui répondent à des conditions ; le résultat s’étale.
TRIER(plage;[index];[ordre])|Trie une plage ; le résultat s’étale.
TRIERPAR(plage;par_plage;[ordre])|Trie une plage d’après une autre.
UNIQUE(plage)|Enlève les doublons ; le résultat s’étale.
SEQUENCE(lignes;[colonnes];[début];[pas])|Une suite de nombres qui s’étale.
TRANSPOSE(plage)|Échange les lignes et les colonnes.
PRENDRE(plage;lignes;[colonnes])|Les premières ou dernières lignes d’une plage.
EXCLURE(plage;lignes;[colonnes])|Une plage sans ses premières ou dernières lignes.
CHOISIRCOLS(plage;colonne1;[colonne2]…)|Certaines colonnes d’une plage.
ASSEMB.V(plage1;[plage2]…)|Empile des plages.
ASSEMB.H(plage1;[plage2]…)|Met des plages côte à côte.
LIGNE([référence])|Le numéro de ligne.
COLONNE([référence])|Le numéro de colonne.
LIGNES(plage)|Le nombre de lignes.
COLONNES(plage)|Le nombre de colonnes.
ADRESSE(ligne;colonne;[type])|Écrit l’adresse d’une cellule.
LIEN_HYPERTEXTE(adresse;[texte])|Un lien.
Finances
VPM(taux;périodes;emprunt;[valeur_future];[type])|Le remboursement régulier d’un emprunt. Taux par mois : taux annuel divisé par 12.
INTPER(taux;période;périodes;emprunt)|La part d’intérêts d’un remboursement.
PRINCPER(taux;période;périodes;emprunt)|La part de capital d’un remboursement.
VC(taux;périodes;versement;[départ])|La valeur future d’une épargne.
VA(taux;périodes;versement;[valeur_future])|La valeur actuelle d’une suite de versements.
NPM(taux;versement;emprunt;[valeur_future])|Le nombre de versements nécessaires.
TAUX(périodes;versement;emprunt;[valeur_future])|Le taux d’intérêt par période.
VAN(taux;valeur1;[valeur2]…)|La valeur actuelle nette.
TRI(valeurs;[estimation])|Le taux de rentabilité interne.
AMORLIN(coût;valeur_finale;durée)|L’amortissement linéaire d’un bien.
TAUX.EFFECTIF(taux_nominal;périodes)|Le taux annuel effectif.
Informations
ESTVIDE(valeur)|Vrai si la cellule est vide.
ESTNUM(valeur)|Vrai si c’est un nombre.
ESTTEXTE(valeur)|Vrai si c’est un texte.
ESTERREUR(valeur)|Vrai si c’est une erreur.
ESTNA(valeur)|Vrai si c’est l’erreur #N/A.
ESTFORMULE(référence)|Vrai si la cellule contient une formule.
EST.PAIR(nombre)|Vrai si le nombre est pair.
EST.IMPAIR(nombre)|Vrai si le nombre est impair.
FORMULETEXTE(référence)|La formule d’une cellule, en texte.
TYPE(valeur)|Le type d’une valeur : 1 nombre, 2 texte, 4 logique, 16 erreur.
NA()|L’erreur #N/A.`;

let fiches: FicheDeFonction[] | null = null;
/** Les fonctions expliquées en français, puis toutes les autres que le moteur connaît. */
export function catalogue(): FicheDeFonction[] {
  if (fiches) return fiches;
  installerFonctions();
  fiches = [];
  let catégorie = '';
  for (const ligne of FICHES.trim().split('\n')) {
    const m = /^([^(|]+)\((.*?)\)\|(.*)$/.exec(ligne);
    if (m) fiches.push({ nom: m[1], catégorie, arguments: m[2], aide: m[3] });
    else catégorie = ligne;
  }
  const connues = new Set(fiches.map((f) => f.nom));
  for (const nom of HyperFormula.getRegisteredFunctionNames('frFR').sort()) if (!connues.has(nom) && !/^(HF\.|TTO\.|VERSION$|ARRAYFORMULA|ARRAY_|.*POOL$|INTERVAL$)/.test(nom)) fiches.push({ nom, catégorie: 'Autres', arguments: '…', aide: '' });
  return fiches;
}
/** Toutes les fonctions que le moteur sait calculer, en français. */
export function fonctionsConnues(): Set<string> {
  installerFonctions();
  return new Set([...HyperFormula.getRegisteredFunctionNames('frFR').map((n) => n.toUpperCase()), 'LET']);
}
