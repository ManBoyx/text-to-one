import { clé, type CellValue, type Classeur, type Feuille } from './classeur';
import { shiftReferences } from './formula';
import { contient, lireZones, type Borne, type Range, type RègleDeFormat, type Style, type Validation } from './model';
import { interpréter, numéroDeDate } from './nombres';

// Ce qui dépend d'une condition : mise en forme conditionnelle, validation des saisies, filtres.

const plat = (s: string): string => s.toLowerCase();
const nombreDe = (v: CellValue): number | null => (typeof v === 'number' ? v : null);
const estErreur = (v: CellValue): v is { error: string } => typeof v === 'object' && v !== null;
export const aujourdhui = (): number => { const d = new Date(); return numéroDeDate(d.getFullYear(), d.getMonth() + 1, d.getDate()); };

/** Compare une valeur à une ou deux autres : « entre 5 et 10 », « contient Paris »… */
export function répond(valeur: CellValue, texte: string, op: string, a: CellValue, b: CellValue): boolean {
  if (op === 'vide') return valeur === null || texte.trim() === '';
  if (op === 'nonvide') return valeur !== null && texte.trim() !== '';
  const t = plat(texte);
  const u = plat(a === null || typeof a === 'object' ? '' : String(typeof a === 'boolean' ? (a ? 'vrai' : 'faux') : a).replace('.', typeof a === 'number' ? ',' : '.'));
  if (op === 'contient') return t.includes(u);
  if (op === 'sans') return !t.includes(u);
  if (op === 'debut') return t.startsWith(u);
  if (op === 'fin') return t.endsWith(u);
  if (estErreur(valeur) || valeur === null) return op === '<>';
  if (typeof valeur === 'number' && typeof a === 'number') {
    const [bas, haut] = typeof b === 'number' ? [Math.min(a, b), Math.max(a, b)] : [a, a];
    switch (op) {
      case '>': return valeur > a;
      case '<': return valeur < a;
      case '>=': return valeur >= a;
      case '<=': return valeur <= a;
      case '=': return Math.abs(valeur - a) < 1e-9 * Math.max(1, Math.abs(a));
      case '<>': return Math.abs(valeur - a) >= 1e-9 * Math.max(1, Math.abs(a));
      case 'entre': return valeur >= bas && valeur <= haut;
      case 'horsde': return valeur < bas || valeur > haut;
    }
    return false;
  }
  if (op === '=' || op === '<>') return (t === u || (typeof valeur === typeof a && plat(String(valeur)) === plat(String(a)))) === (op === '=');
  if (typeof valeur === 'string' && typeof a === 'string') {
    const o = valeur.localeCompare(a, 'fr', { sensitivity: 'base' });
    if (op === '>') return o > 0;
    if (op === '<') return o < 0;
    if (op === '>=') return o >= 0;
    if (op === '<=') return o <= 0;
  }
  return false;
}

/** La valeur d'un champ « a » ou « b » : une formule est calculée pour cette cellule, le reste est lu comme une saisie. */
export function valeurDuChamp(c: Classeur, f: Feuille, texte: string | undefined, dr: number, dc: number): CellValue {
  if (texte === undefined || texte === '') return null;
  if (!texte.startsWith('=')) return interpréter(texte).valeur;
  const v = c.évaluer(shiftReferences(texte, dr, dc), f);
  return Array.isArray(v) ? v[0][0] : v;
}

export interface EffetDeRègle {
  style?: Style;
  /** Une barre dans la cellule : début et fin en parts de la largeur. */
  barre?: { de: number; a: number; couleur: string };
  icône?: { jeu: NonNullable<RègleDeFormat['jeu']>; rang: 0 | 1 | 2 };
}

interface Calculée {
  règle: RègleDeFormat;
  zones: Range[];
  nombres?: number[];
  compte?: Map<string, number>;
  bornes?: number[];
  cache: Map<number, EffetDeRègle | null>;
}

const mélanger = (a: string, b: string, part: number): string => `#${[1, 3, 5].map((i) => { const [x, y] = [parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16)]; return Math.round(x + (y - x) * part).toString(16).padStart(2, '0'); }).join('')}`;
const cléDeValeur = (v: CellValue): string => (v === null || typeof v === 'object' ? '' : `${typeof v}:${typeof v === 'string' ? plat(v) : v}`);

/** Calcule la mise en forme conditionnelle d'une feuille ; tout est gardé tant que le classeur ne change pas. */
export class MiseEnFormeConditionnelle {
  private version = -1;
  private feuille = -1;
  private règles: Calculée[] = [];
  constructor(private readonly c: Classeur) {}

  effet(r: number, col: number, f = this.c.f): EffetDeRègle | null {
    if (!f.regles.length) return null;
    if (this.version !== this.c.version || this.feuille !== f.id) {
      this.version = this.c.version;
      this.feuille = f.id;
      this.règles = f.regles.map((règle) => ({ règle, zones: lireZones(règle.zone), cache: new Map() }));
    }
    let total = null as EffetDeRègle | null;
    for (const x of this.règles) {
      if (!x.zones.some((z) => contient(z, r, col))) continue;
      const k = clé(r, col);
      let e = x.cache.get(k);
      if (e === undefined) x.cache.set(k, (e = this.calculer(x, r, col, f)));
      if (!e) continue;
      // La première règle qui répond l'emporte, propriété par propriété.
      total = { ...e, ...total, ...(e.style || total?.style ? { style: { ...e.style, ...total?.style } } : {}) };
      if (x.règle.stop) break;
    }
    return total;
  }

  private nombres(x: Calculée, f: Feuille): number[] {
    if (!x.nombres) {
      x.nombres = [];
      for (const brute of x.zones) { const z = this.c.borner(brute, f); for (let r = z.r1; r <= z.r2; r++) for (let c = z.c1; c <= z.c2; c++) { const v = this.c.valeur(r, c, f); if (typeof v === 'number') x.nombres.push(v); } }
      x.nombres.sort((a, b) => a - b);
    }
    return x.nombres;
  }
  private borne(b: Borne, l: number[]): number {
    const [min, max] = [l[0], l[l.length - 1]];
    if (b.t === 'min') return min;
    if (b.t === 'max') return max;
    if (b.t === 'num') return b.v ?? 0;
    if (b.t === 'pct') return min + ((max - min) * (b.v ?? 0)) / 100;
    const i = ((b.v ?? 0) / 100) * (l.length - 1);
    return l[Math.floor(i)] + (i % 1) * ((l[Math.floor(i) + 1] ?? max) - l[Math.floor(i)]);
  }

  private calculer(x: Calculée, r: number, col: number, f: Feuille): EffetDeRègle | null {
    const g = x.règle;
    const v = this.c.valeur(r, col, f);
    const n = nombreDe(v);
    const [dr, dc] = [r - x.zones[0].r1, col - x.zones[0].c1];
    const oui = (b: boolean): EffetDeRègle | null => (b && g.style ? { style: g.style } : null);
    switch (g.type) {
      case 'valeur':
      case 'texte':
        if (v === null && g.op !== '=' && g.op !== 'sans') return null;
        return oui(répond(v, this.c.texte(r, col, f), g.op ?? '=', valeurDuChamp(this.c, f, g.a, dr, dc), valeurDuChamp(this.c, f, g.b, dr, dc)));
      case 'vide':
        return oui(v === null || v === '');
      case 'nonvide':
        return oui(v !== null && v !== '');
      case 'formule': {
        const e = valeurDuChamp(this.c, f, g.a?.startsWith('=') ? g.a : `=${g.a ?? ''}`, dr, dc);
        return oui(e === true || (typeof e === 'number' && e !== 0));
      }
      case 'doublons':
      case 'uniques': {
        if (!x.compte) {
          x.compte = new Map();
          for (const brute of x.zones) { const z = this.c.borner(brute, f); for (let l = z.r1; l <= z.r2; l++) for (let c = z.c1; c <= z.c2; c++) { const k = cléDeValeur(this.c.valeur(l, c, f)); if (k) x.compte.set(k, (x.compte.get(k) ?? 0) + 1); } }
        }
        const k = cléDeValeur(v);
        return oui(!!k && (x.compte.get(k)! > 1) === (g.type === 'doublons'));
      }
      case 'rang': {
        const l = this.nombres(x, f);
        if (n === null || !l.length) return null;
        const combien = Math.max(1, Math.min(l.length, g.pct ? Math.floor((l.length * (g.n ?? 10)) / 100) : (g.n ?? 10)));
        return oui(g.op === 'bas' ? n <= l[combien - 1] : n >= l[l.length - combien]);
      }
      case 'moyenne': {
        const l = this.nombres(x, f);
        if (n === null || !l.length) return null;
        const m = l.reduce((a, b) => a + b, 0) / l.length;
        return oui(g.op === 'dessous' ? n < m : n > m);
      }
      case 'date': {
        if (n === null) return null;
        const [j, a] = [Math.floor(n), aujourdhui()];
        const lundi = a - ((a + 5) % 7); // le 1er janvier 1900 d'Excel tombe un dimanche
        const d = new Date();
        const mois = numéroDeDate(d.getFullYear(), d.getMonth() + 1, 1);
        const suivant = d.getMonth() === 11 ? numéroDeDate(d.getFullYear() + 1, 1, 1) : numéroDeDate(d.getFullYear(), d.getMonth() + 2, 1);
        return oui(g.op === 'hier' ? j === a - 1 : g.op === 'demain' ? j === a + 1 : g.op === 'semaine' ? j >= lundi && j < lundi + 7 : g.op === 'mois' ? j >= mois && j < suivant : j === a);
      }
      case 'echelle': {
        const l = this.nombres(x, f);
        const b = g.bornes ?? [];
        if (n === null || !l.length || b.length < 2) return null;
        x.bornes ??= b.map((y) => this.borne(y, l));
        const s = x.bornes;
        if (n <= s[0]) return { style: { f: b[0].c ?? '#ffffff' } };
        for (let i = 1; i < s.length; i++) if (n <= s[i] || i === s.length - 1) return { style: { f: mélanger(b[i - 1].c ?? '#ffffff', b[i].c ?? '#ffffff', Math.max(0, Math.min(1, (n - s[i - 1]) / (s[i] - s[i - 1] || 1)))) } };
        return null;
      }
      case 'barres': {
        const l = this.nombres(x, f);
        if (n === null || !l.length) return null;
        x.bornes ??= [this.borne(g.bornes?.[0] ?? { t: 'min' }, l), this.borne(g.bornes?.[1] ?? { t: 'max' }, l)];
        // La plus petite valeur garde un bout de barre ; zéro sert de départ quand tout est positif.
        const min = g.bornes?.[0] && g.bornes[0].t !== 'min' ? x.bornes[0] : Math.min(0, x.bornes[0]);
        const max = Math.max(g.bornes?.[1] && g.bornes[1].t !== 'max' ? x.bornes[1] : 0, x.bornes[1]);
        const part = (y: number) => Math.max(0, Math.min(1, (y - min) / (max - min || 1)));
        const zéro = part(0);
        return { barre: { de: Math.min(zéro, part(n)), a: Math.max(zéro, part(n)), couleur: n < 0 ? '#e5533d' : (g.couleur ?? '#5b9bd5') } };
      }
      case 'icones': {
        const l = this.nombres(x, f);
        if (n === null || !l.length) return null;
        x.bornes ??= [this.borne(g.bornes?.[0] ?? { t: 'pct', v: 33 }, l), this.borne(g.bornes?.[1] ?? { t: 'pct', v: 67 }, l)];
        return { icône: { jeu: g.jeu ?? 'fleches', rang: n >= x.bornes[1] ? 2 : n >= x.bornes[0] ? 1 : 0 } };
      }
    }
  }
}

/** Une phrase courte qui dit ce que fait une règle. */
export function décrireRègle(g: RègleDeFormat): string {
  const OP: Record<string, string> = { '>': 'supérieur à', '<': 'inférieur à', '>=': 'supérieur ou égal à', '<=': 'inférieur ou égal à', '=': 'égal à', '<>': 'différent de', entre: 'entre', horsde: 'hors de', contient: 'contient', sans: 'ne contient pas', debut: 'commence par', fin: 'finit par' };
  switch (g.type) {
    case 'valeur': case 'texte': return `${OP[g.op ?? '=']} ${g.a ?? ''}${g.op === 'entre' || g.op === 'horsde' ? ` et ${g.b ?? ''}` : ''}`.replace(/^./, (l) => l.toUpperCase());
    case 'doublons': return 'Valeurs en double';
    case 'uniques': return 'Valeurs uniques';
    case 'rang': return `${g.n ?? 10}${g.pct ? ' %' : ''} ${g.op === 'bas' ? 'plus petites' : 'plus grandes'} valeurs`;
    case 'moyenne': return g.op === 'dessous' ? 'Sous la moyenne' : 'Au-dessus de la moyenne';
    case 'formule': return `Formule : ${g.a ?? ''}`;
    case 'vide': return 'Cellules vides';
    case 'nonvide': return 'Cellules remplies';
    case 'date': return ({ hier: 'Date : hier', demain: 'Date : demain', semaine: 'Date : cette semaine', mois: 'Date : ce mois-ci' } as Record<string, string>)[g.op ?? ''] ?? 'Date : aujourd’hui';
    case 'echelle': return 'Échelle de couleurs';
    case 'barres': return 'Barres de données';
    case 'icones': return 'Jeu d’icônes';
  }
}

// ---------- Validation des saisies ----------

export const validationDe = (f: Feuille, r: number, c: number): Validation | undefined => f.validations.find((v) => lireZones(v.zone).some((z) => contient(z, r, c)));

/** Les choix d'une liste déroulante : écrits à la main, ou pris dans une zone. */
export function choixDeListe(c: Classeur, f: Feuille, v: Validation): string[] {
  if (!v.a) return [];
  if (!v.a.startsWith('=')) return v.a.split(/[;\n]/).map((s) => s.trim()).filter(Boolean);
  const e = c.évaluer(v.a, f);
  const l = (Array.isArray(e) ? e.flat() : [e]).filter((x) => x !== null && typeof x !== 'object');
  return [...new Set(l.map((x) => (typeof x === 'number' ? String(x).replace('.', ',') : typeof x === 'boolean' ? (x ? 'VRAI' : 'FAUX') : String(x))))];
}

/** Vrai si une valeur respecte la règle ; une cellule vide la respecte toujours. */
export function respecte(c: Classeur, f: Feuille, v: Validation, r: number, col: number): boolean {
  const valeur = c.valeur(r, col, f);
  if (valeur === null || valeur === '') return true;
  const origine = lireZones(v.zone)[0] ?? { r1: r, c1: col };
  const [dr, dc] = [r - origine.r1, col - origine.c1];
  const [a, b] = [valeurDuChamp(c, f, v.a, dr, dc), valeurDuChamp(c, f, v.b, dr, dc)];
  switch (v.type) {
    case 'case': return typeof valeur === 'boolean';
    case 'liste': { const t = plat(c.texte(r, col, f)); const brut = plat(typeof valeur === 'number' ? String(valeur).replace('.', ',') : String(valeur)); return choixDeListe(c, f, v).some((x) => plat(x) === t || plat(x) === brut); }
    case 'formule': { const e = valeurDuChamp(c, f, v.a?.startsWith('=') ? v.a : `=${v.a ?? ''}`, dr, dc); return e === true || (typeof e === 'number' && e !== 0); }
    case 'texte': return typeof valeur !== 'object' && répond(String(valeur).length, '', v.op ?? '<=', a, b);
    case 'entier': return typeof valeur === 'number' && Number.isInteger(valeur) && (a === null || répond(valeur, '', v.op ?? 'entre', a, b));
    default: return typeof valeur === 'number' && (a === null || répond(valeur, '', v.op ?? 'entre', a, b));
  }
}
