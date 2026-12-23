/** Les nombres et les dates : comment ils s'écrivent (codes de format d'Excel) et comment on les lit quand l'utilisateur les tape. */

export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const JOUR = 86400000;
const ORIGINE = Date.UTC(1899, 11, 30);
const ESPACE = '\u202f';

/** Le numéro de jour d'Excel (1 = 1er janvier 1900) ; les heures sont la partie après la virgule. */
// Excel croit que 1900 était bissextile : ses deux premiers mois sont décalés d'un jour.
export const numéroDeDate = (année: number, mois: number, jour: number, h = 0, m = 0, s = 0): number => {
  const n = (Date.UTC(année, mois - 1, jour) - ORIGINE) / JOUR;
  return (n > 0 && n <= 60 ? n - 1 : n) + (h * 3600 + m * 60 + s) / 86400;
};
export const dateDeNuméro = (n: number): Date => new Date(ORIGINE + Math.round((n >= 0 && n < 60 ? n + 1 : n) * JOUR));

export const FORMATS_COURANTS: { id: string; nom: string; code: string }[] = [
  { id: 'general', nom: 'Standard', code: 'General' },
  { id: 'nombre', nom: 'Nombre', code: '#,##0.00' },
  { id: 'entier', nom: 'Nombre entier', code: '#,##0' },
  { id: 'monnaie', nom: 'Monétaire', code: '#,##0.00 "€"' },
  { id: 'compta', nom: 'Comptabilité', code: '_-* #,##0.00 "€"_-;-* #,##0.00 "€"_-;_-* "-"?? "€"_-;_-@_-' },
  { id: 'date', nom: 'Date courte', code: 'dd/mm/yyyy' },
  { id: 'datelongue', nom: 'Date longue', code: 'dddd d mmmm yyyy' },
  { id: 'heure', nom: 'Heure', code: 'hh:mm' },
  { id: 'dateheure', nom: 'Date et heure', code: 'dd/mm/yyyy hh:mm' },
  { id: 'duree', nom: 'Durée', code: '[h]:mm:ss' },
  { id: 'pourcentage', nom: 'Pourcentage', code: '0.00%' },
  { id: 'fraction', nom: 'Fraction', code: '# ??/??' },
  { id: 'scientifique', nom: 'Scientifique', code: '0.00E+00' },
  { id: 'telephone', nom: 'Téléphone', code: '00 00 00 00 00' },
  { id: 'texte', nom: 'Texte', code: '@' },
];

// ---------- Lecture d'un code ----------

export type JetonDeFormat =
  | { t: 'mot'; v: string }
  | { t: 'chiffre'; v: '0' | '#' | '?' }
  | { t: 'virgule' | 'point' | 'pourcent' | 'exposant' | 'texte' | 'standard' | 'ampm' | 'barre' }
  | { t: 'date'; v: string }
  | { t: 'duree'; v: string };
export interface SectionDeFormat { jetons: JetonDeFormat[]; couleur?: string; condition?: { op: string; v: number }; date: boolean }

const COULEURS: Record<string, string> = { black: '#000000', noir: '#000000', blue: '#0000ff', bleu: '#0000ff', cyan: '#00a5a5', green: '#008000', vert: '#008000', magenta: '#c000c0', red: '#ff0000', rouge: '#ff0000', white: '#ffffff', blanc: '#ffffff', yellow: '#b59b00', jaune: '#b59b00' };

function lireSection(code: string): SectionDeFormat {
  const s: SectionDeFormat = { jetons: [], date: false };
  const mot = (v: string) => {
    const d = s.jetons[s.jetons.length - 1];
    if (d?.t === 'mot') d.v += v;
    else s.jetons.push({ t: 'mot', v });
  };
  for (let i = 0; i < code.length; ) {
    const c = code[i];
    const reste = code.slice(i);
    if (/^(general|standard)/i.test(reste)) { s.jetons.push({ t: 'standard' }); i += /^general/i.test(reste) ? 7 : 8; continue; }
    if (c === '"') {
      const fin = code.indexOf('"', i + 1);
      mot(code.slice(i + 1, fin < 0 ? undefined : fin));
      i = fin < 0 ? code.length : fin + 1;
      continue;
    }
    if (c === '\\') { mot(code[i + 1] ?? ''); i += 2; continue; }
    if (c === '_') { mot('\u00a0'); i += 2; continue; }
    if (c === '*') { i += 2; continue; }
    if (c === '[') {
      const fin = code.indexOf(']', i);
      const d = code.slice(i + 1, fin < 0 ? undefined : fin);
      i = fin < 0 ? code.length : fin + 1;
      const condition = /^(<=|>=|<>|<|>|=)\s*(-?[\d.,]+)$/.exec(d);
      if (condition) s.condition = { op: condition[1], v: Number(condition[2].replace(',', '.')) };
      else if (/^(h+|m+|s+)$/i.test(d)) { s.jetons.push({ t: 'duree', v: d.toLowerCase() }); s.date = true; }
      else if (d.startsWith('$')) mot(d.slice(1).split('-')[0]);
      else if (COULEURS[d.toLowerCase()]) s.couleur = COULEURS[d.toLowerCase()];
      continue;
    }
    if (/^(am\/pm|a\/p)/i.test(reste)) { s.jetons.push({ t: 'ampm' }); s.date = true; i += /^am/i.test(reste) ? 5 : 3; continue; }
    if (c === '0' || c === '#' || c === '?') s.jetons.push({ t: 'chiffre', v: c });
    else if (c === ',') s.jetons.push({ t: 'virgule' });
    else if (c === '.') s.jetons.push({ t: 'point' });
    else if (c === '%') s.jetons.push({ t: 'pourcent' });
    else if (c === '@') s.jetons.push({ t: 'texte' });
    else if (c === '/') s.jetons.push({ t: 'barre' });
    else if (/^e[+-]/i.test(reste) && s.jetons.some((j) => j.t === 'chiffre')) { s.jetons.push({ t: 'exposant' }); i += 2; continue; }
    else if (/[ymdhs]/i.test(c)) {
      const suite = new RegExp(`^${c}+`, 'i').exec(reste)![0];
      s.jetons.push({ t: 'date', v: suite.toLowerCase() });
      s.date = true;
      i += suite.length;
      continue;
    } else mot(c);
    i++;
  }
  // « m » juste après des heures ou juste avant des secondes : des minutes.
  const temps = s.jetons.filter((j): j is Extract<JetonDeFormat, { t: 'date' | 'duree' }> => j.t === 'date' || j.t === 'duree');
  temps.forEach((j, i) => {
    if (j.t !== 'date' || !/^m{1,2}$/.test(j.v)) return;
    if (/^h/.test(temps[i - 1]?.v ?? '') || /^s/.test(temps[i + 1]?.v ?? '')) j.v = j.v.replace(/m/g, 'n');
  });
  return s;
}

const codes = new Map<string, SectionDeFormat[]>();
export function sectionsDe(code: string): SectionDeFormat[] {
  let s = codes.get(code);
  if (!s) {
    const morceaux: string[] = [''];
    let texte = false;
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if (c === '\\' && !texte) { morceaux[morceaux.length - 1] += c + (code[++i] ?? ''); continue; }
      if (c === '"') texte = !texte;
      if (c === ';' && !texte) morceaux.push('');
      else morceaux[morceaux.length - 1] += c;
    }
    s = morceaux.slice(0, 4).map(lireSection);
    if (codes.size > 2000) codes.clear();
    codes.set(code, s);
  }
  return s;
}
/** Vrai si ce code écrit une date, une heure ou une durée. */
export const estFormatDeDate = (code: string | undefined): boolean => !!code && code !== 'General' && sectionsDe(code)[0].date;

// ---------- Écriture ----------

export function général(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a && (a >= 1e15 || a < 1e-6)) return v.toExponential(5).replace(/\.?0+e/, 'e').replace('.', ',').replace('e', 'E');
  // Onze caractères au plus, virgule comprise, comme Excel ; et 0,1 + 0,2 s'affiche 0,3.
  const entiers = a >= 1 ? Math.floor(Math.log10(a)) + 1 : 1;
  return String(Number(entiers >= 11 ? v.toPrecision(15) : v.toFixed(Math.max(0, 10 - entiers)))).replace('.', ',');
}

const comparer = (v: number, op: string, x: number): boolean => ({ '<': v < x, '>': v > x, '<=': v <= x, '>=': v >= x, '=': v === x, '<>': v !== x })[op] ?? false;

/** Écrit une valeur avec un code de format. */
export function formater(v: number | string | boolean | null, code = 'General'): { texte: string; couleur?: string } {
  if (v === null) return { texte: '' };
  if (typeof v === 'boolean') return { texte: v ? 'VRAI' : 'FAUX' };
  if (typeof v === 'string') {
    if (code === 'General' || code === '@') return { texte: v };
    const s = sectionsDe(code);
    const section = s[3] ?? (s[s.length - 1].jetons.some((j) => j.t === 'texte') ? s[s.length - 1] : null);
    return section ? { texte: section.jetons.map((j) => (j.t === 'texte' ? v : j.t === 'mot' ? j.v : '')).join(''), ...(section.couleur ? { couleur: section.couleur } : {}) } : { texte: v };
  }
  if (code === 'General' || code === '@' || !Number.isFinite(v)) return { texte: général(v) };
  const s = sectionsDe(code);
  let section: SectionDeFormat;
  let valeur = v;
  if (s.some((x) => x.condition)) {
    const trouvée = s.find((x) => (x.condition ? comparer(v, x.condition.op, x.condition.v) : true));
    if (!trouvée) return { texte: général(v) };
    section = trouvée;
  }
  else if (v < 0 && s.length > 1) { section = s[1]; valeur = -v; }
  else if (v === 0 && s.length > 2) section = s[2];
  else section = s[0];
  if (section.date) return { texte: écrireDate(v, section), ...(section.couleur ? { couleur: section.couleur } : {}) };
  return { texte: écrireNombre(valeur, section), ...(section.couleur ? { couleur: section.couleur } : {}) };
}

function écrireNombre(v: number, s: SectionDeFormat): string {
  const { jetons } = s;
  if (jetons.some((j) => j.t === 'standard')) return jetons.map((j) => (j.t === 'mot' ? j.v : j.t === 'standard' ? général(v) : j.t === 'pourcent' ? '%' : '')).join('');
  if (!jetons.some((j) => j.t === 'chiffre')) return jetons.map((j) => (j.t === 'mot' ? j.v : j.t === 'texte' ? général(v) : j.t === 'pourcent' ? '%' : j.t === 'barre' ? '/' : j.t === 'point' ? ',' : '')).join('');
  if (jetons.some((j) => j.t === 'barre')) {
    const f = écrireFraction(v, jetons);
    if (f !== null) return f;
  }
  const signe = v < 0;
  let a = Math.abs(v) * 100 ** jetons.filter((j) => j.t === 'pourcent').length;
  const exposant = jetons.findIndex((j) => j.t === 'exposant');
  const mantisse = exposant < 0 ? jetons : jetons.slice(0, exposant);
  const point = mantisse.findIndex((j) => j.t === 'point');
  const dernier = mantisse.findLastIndex((j) => j.t === 'chiffre');
  // Des virgules après le dernier chiffre : en milliers, en millions…
  for (let i = dernier + 1; mantisse[i]?.t === 'virgule'; i++) a /= 1000;
  const entiers = mantisse.slice(0, point < 0 ? undefined : point).filter((j) => j.t === 'chiffre') as { t: 'chiffre'; v: string }[];
  const décimales = point < 0 ? [] : (mantisse.slice(point).filter((j) => j.t === 'chiffre') as { t: 'chiffre'; v: string }[]);
  const premierChiffre = mantisse.findIndex((j) => j.t === 'chiffre');
  const milliers = mantisse.some((j, i) => j.t === 'virgule' && i > premierChiffre && i < (point < 0 ? dernier : point) && mantisse.slice(i + 1, point < 0 ? undefined : point).some((x) => x.t === 'chiffre'));
  let puissance = 0;
  if (exposant >= 0 && a) {
    puissance = Math.floor(Math.log10(a) + 1e-12);
    if (entiers.length > 1) puissance = Math.floor(puissance / entiers.length) * entiers.length;
    a /= 10 ** puissance;
    if (Number(a.toFixed(Math.min(20, décimales.length))) >= 10 ** Math.max(1, entiers.length)) { a /= 10; puissance++; }
  }
  // L'arrondi se fait sur l'écriture à 15 chiffres : 1,005 donne bien 1,01.
  const juste = Number(a.toPrecision(15));
  const fixe = juste >= 1e21 ? juste.toLocaleString('en', { useGrouping: false, maximumFractionDigits: 0 }) : arrondir(juste, décimales.length);
  const [partieEntière, partieDécimale = ''] = fixe.split('.');
  const chiffres = partieEntière === '0' ? '' : partieEntière;

  // Les chiffres se rangent de droite à gauche dans les emplacements ; ce qui reste va devant le premier.
  const places: string[] = entiers.map(() => '');
  let k = chiffres.length;
  for (let i = entiers.length - 1; i >= 0; i--) {
    if (k > 0) places[i] = chiffres[--k];
    else places[i] = entiers[i].v === '0' ? '0' : entiers[i].v === '?' ? '\u2007' : '';
  }
  if (k > 0 && places.length) places[0] = chiffres.slice(0, k) + places[0];
  if (milliers) {
    let rang = 0;
    for (let i = places.length - 1; i >= 0; i--) {
      let sortie = '';
      for (const c of [...places[i]].reverse()) {
        if (/\d/.test(c)) {
          if (rang && rang % 3 === 0) sortie = ESPACE + sortie;
          rang++;
        }
        sortie = c + sortie;
      }
      places[i] = sortie;
    }
  }
  let fin = partieDécimale.length;
  while (fin > 0 && partieDécimale[fin - 1] === '0' && décimales[fin - 1].v !== '0') fin--;
  let [e, d] = [0, 0];
  let sortie = '';
  mantisse.forEach((j, i) => {
    if (j.t === 'mot') sortie += j.v;
    else if (j.t === 'pourcent') sortie += '%';
    else if (j.t === 'barre') sortie += '/';
    else if (j.t === 'point') sortie += fin > 0 || décimales.length === 0 || décimales.some((x) => x.v === '0') ? ',' : '';
    else if (j.t === 'chiffre') {
      if (point < 0 || i < point) sortie += places[e++];
      else { sortie += d < fin ? partieDécimale[d] : décimales[d].v === '?' ? '\u2007' : ''; d++; }
    }
  });
  if (exposant >= 0) {
    const cases = jetons.slice(exposant).filter((j) => j.t === 'chiffre').length;
    sortie += `E${puissance < 0 ? '-' : '+'}${String(Math.abs(puissance)).padStart(cases, '0')}`;
  }
  const nul = !/[1-9]/.test(fixe);
  return signe && !nul ? `-${sortie}` : sortie;
}

/** Arrondi « à l'école » : 2,5 → 3, sans les surprises des nombres binaires. */
function arrondir(v: number, décimales: number): string {
  const n = Math.min(20, décimales);
  const brut = v.toFixed(n);
  const texte = String(v);
  const m = /^(\d+)\.(\d+)$/.exec(texte);
  if (!m || m[2].length <= n || m[2][n] !== '5') return brut;
  const plancher = BigInt(m[1] + m[2].slice(0, n));
  const haut = String(plancher + 1n).padStart(n + 1, '0');
  return n ? `${haut.slice(0, -n)}.${haut.slice(-n)}` : haut;
}

function écrireFraction(v: number, jetons: JetonDeFormat[]): string | null {
  const barre = jetons.findIndex((j) => j.t === 'barre');
  let début = barre;
  while (début > 0 && jetons[début - 1].t === 'chiffre') début--;
  if (début === barre) return null;
  const suite = jetons.slice(barre + 1);
  const cases = suite.findIndex((j) => j.t !== 'chiffre');
  const n = cases < 0 ? suite.length : cases;
  const fixe = /^\s*(\d+)/.exec(suite.map((j) => (j.t === 'mot' ? j.v : '')).join(''));
  const avecEntier = jetons.slice(0, début).some((j) => j.t === 'chiffre');
  const a = Math.abs(v);
  let entier = avecEntier ? Math.floor(a) : 0;
  const reste = a - entier;
  let [num, den] = [0, 1];
  if (!n && fixe) { den = Number(fixe[1]); num = Math.round(reste * den); }
  else {
    const max = 10 ** Math.max(1, n) - 1;
    let écart = Infinity;
    for (let q = 1; q <= Math.min(max, 999); q++) {
      const p = Math.round(reste * q);
      const e = Math.abs(reste - p / q);
      if (e < écart - 1e-12) { écart = e; num = p; den = q; }
    }
  }
  if (avecEntier && num === den) { entier++; num = 0; }
  const texte = num ? `${avecEntier && entier ? `${entier} ` : ''}${num}/${den}` : String(entier);
  return (v < 0 ? '-' : '') + texte;
}

function écrireDate(v: number, s: SectionDeFormat): string {
  if (v < 0 && !s.jetons.some((j) => j.t === 'duree')) return '########';
  // Les fractions de seconde affichées décident de l'arrondi.
  const point = s.jetons.findIndex((j, i) => j.t === 'point' && s.jetons[i + 1]?.t === 'chiffre');
  let décimales = 0;
  if (point >= 0) while (s.jetons[point + 1 + décimales]?.t === 'chiffre') décimales++;
  const unité = 10 ** décimales;
  const total = Math.round(Math.abs(v) * 86400 * unité) / unité;
  const jours = Math.floor(total / 86400 + 1e-9);
  const secondes = Math.max(0, total - jours * 86400);
  // Le jour zéro d'Excel s'écrit « 00/01/1900 ».
  const d = jours === 0 ? { getUTCFullYear: () => 1900, getUTCMonth: () => 0, getUTCDate: () => 0, getUTCDay: () => 6 } : dateDeNuméro(jours);
  const [h, m, sec] = [Math.floor(secondes / 3600), Math.floor(secondes / 60) % 60, secondes % 60];
  const douze = s.jetons.some((j) => j.t === 'ampm');
  const deux = (n: number, l = 2) => String(n).padStart(l, '0');
  let sortie = v < 0 ? '-' : '';
  let aprèsPoint = false;
  for (const j of s.jetons) {
    switch (j.t) {
      case 'mot': sortie += j.v; break;
      case 'barre': sortie += '/'; break;
      case 'virgule': sortie += ','; break;
      case 'point': if (décimales) { aprèsPoint = true; sortie += `,${sec.toFixed(décimales).split('.')[1]}`; } else sortie += '.'; break;
      case 'chiffre': if (!aprèsPoint) sortie += j.v === '0' ? '0' : ''; break;
      case 'ampm': sortie += h < 12 ? 'AM' : 'PM'; break;
      case 'duree': {
        const n = j.v[0] === 'h' ? Math.floor(total / 3600) : j.v[0] === 'm' ? Math.floor(total / 60) : Math.floor(total);
        sortie += deux(n, j.v.length);
        break;
      }
      case 'date': {
        const n = j.v.length;
        const heure = douze ? h % 12 || 12 : h;
        if (j.v[0] === 'y') sortie += n <= 2 ? deux(d.getUTCFullYear() % 100) : deux(d.getUTCFullYear(), 4);
        else if (j.v[0] === 'm') sortie += n === 1 ? d.getUTCMonth() + 1 : n === 2 ? deux(d.getUTCMonth() + 1) : n === 3 ? MOIS_COURTS[d.getUTCMonth()] : n === 5 ? MOIS[d.getUTCMonth()][0].toUpperCase() : MOIS[d.getUTCMonth()];
        else if (j.v[0] === 'd') sortie += n === 1 ? d.getUTCDate() : n === 2 ? deux(d.getUTCDate()) : n === 3 ? `${JOURS[d.getUTCDay()].slice(0, 3)}.` : JOURS[d.getUTCDay()];
        else if (j.v[0] === 'h') sortie += n === 1 ? heure : deux(heure);
        else if (j.v[0] === 'n') sortie += n === 1 ? m : deux(m);
        else sortie += n === 1 ? Math.floor(sec + 1e-9) : deux(Math.floor(sec + 1e-9));
        break;
      }
    }
  }
  return sortie;
}

// ---------- Codes à la française ----------

/** « jj/mm/aaaa » → « dd/mm/yyyy », « 0,00 » → « 0.00 » : ce que l'utilisateur écrit dans la fenêtre des formats. */
export function codeDepuisFrançais(code: string): string {
  if (/#,##0|0\.0|yy|dd/i.test(code) && !/[ \u00a0\u202f]##0|0,0|aa|jj/i.test(code)) return code; // déjà un code d'Excel
  const date = /(^|[^a-z])(j{1,4}|a{2,4})([^a-z]|$)/i.test(code.replace(/"[^"]*"/g, ''));
  return code
    .split(/("[^"]*"|\[[^\]]*\]|\\.)/)
    .map((m, i) => {
      if (i % 2) return m;
      const s = m.replace(/standard/gi, 'General');
      return date ? s.replace(/j/gi, 'd').replace(/a/gi, (l) => (/AM/.test(s) ? l : 'y')) : s.replace(/[,. \u202f\u00a0]/g, (c, k: number) => (c === ',' ? '.' : c === '.' ? '.' : /[#0?]/.test(s[k - 1] ?? '') && /[#0?]/.test(s[k + 1] ?? '') && /#[ \u202f\u00a0]##0/.test(s) ? ',' : c));
    })
    .join('');
}
export function codeEnFrançais(code: string): string {
  const date = estFormatDeDate(code);
  return code
    .split(/("[^"]*"|\[[^\]]*\]|\\.)/)
    .map((m, i) => (i % 2 ? m : date ? m.replace(/General/gi, 'Standard').replace(/d/g, 'j').replace(/y/g, 'a') : m.replace(/General/gi, 'Standard').replace(/[,.]/g, (c) => (c === ',' ? ' ' : ','))))
    .join('');
}

// ---------- Lecture d'une saisie ----------

const NOMBRE = /^([-+]?)\s*(?:(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)?(?:[,.](\d+))?)(?:[eE]([-+]?\d+))?$/;
/** « 1 234,5 », « -12.5 », « 3e8 » → le nombre ; null sinon. */
export function lireNombre(texte: string): number | null {
  const t = texte.trim();
  const m = NOMBRE.exec(t);
  if (!m || (m[2] === undefined && m[3] === undefined)) return null;
  return Number(`${m[1] === '-' ? '-' : ''}${(m[2] ?? '0').replace(/\D/g, '')}.${m[3] ?? '0'}${m[4] ? `e${m[4]}` : ''}`);
}
const sansAccents = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const rangDuMois = (mot: string): number => {
  const m = sansAccents(mot).replace(/\.$/, '');
  if (m.length < 3) return -1;
  const i = MOIS.findIndex((x) => sansAccents(x) === m);
  return i >= 0 ? i : MOIS_COURTS.findIndex((x) => sansAccents(x).replace(/\.$/, '') === m);
};

function lireHeure(t: string): { n: number; code: string } | null {
  const m = /^(\d{1,3})\s*(?::|h)\s*(\d{2})?(?::(\d{2})(?:[,.](\d{1,3}))?)?$/i.exec(t);
  if (!m || (m[2] === undefined && !/h$/i.test(t))) return null;
  const [h, min, s] = [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
  if (min > 59 || s > 59) return null;
  return { n: (h * 3600 + min * 60 + s + Number(`0.${m[4] ?? 0}`)) / 86400, code: h > 23 ? '[h]:mm:ss' : m[3] ? 'hh:mm:ss' : 'hh:mm' };
}
function lireDate(t: string): { n: number; code: string } | null {
  const composer = (a: number, m: number, j: number, code: string) => {
    if (a < 100) a += a < 30 ? 2000 : 1900;
    const d = new Date(Date.UTC(a, m - 1, j));
    return a >= 1900 && a <= 9999 && d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? { n: numéroDeDate(a, m, j), code } : null;
  };
  const cetteAnnée = new Date().getFullYear();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return composer(Number(m[1]), Number(m[2]), Number(m[3]), 'dd/mm/yyyy');
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t);
  if (m) return composer(Number(m[3]), Number(m[2]), Number(m[1]), 'dd/mm/yyyy');
  m = /^(\d{1,2})\/(\d{1,2})$/.exec(t);
  if (m) return composer(cetteAnnée, Number(m[2]), Number(m[1]), 'dd/mm/yyyy');
  m = /^(?:(?:lun|mar|mer|jeu|ven|sam|dim)[a-z]*\.?\s+)?(\d{1,2}|1er)\s+([a-zà-ÿ]+\.?)(?:\s+(\d{4}))?$/i.exec(t);
  if (m && rangDuMois(m[2]) >= 0) return composer(m[3] ? Number(m[3]) : cetteAnnée, rangDuMois(m[2]) + 1, parseInt(m[1], 10), m[3] ? 'd mmmm yyyy' : 'd mmmm');
  m = /^([a-zà-ÿ]+\.?)\s+(\d{4})$/i.exec(t);
  if (m && rangDuMois(m[1]) >= 0) return composer(Number(m[2]), rangDuMois(m[1]) + 1, 1, 'mmmm yyyy');
  return null;
}

const MOIS_ANGLAIS: Record<string, string> = { jan: 'janvier', feb: 'février', mar: 'mars', apr: 'avril', may: 'mai', jun: 'juin', jul: 'juillet', aug: 'août', sep: 'septembre', oct: 'octobre', nov: 'novembre', dec: 'décembre' };
/** « 01-FEB-2020 » → « 01 février 2020 » : les classeurs anglais écrivent ainsi leurs dates dans les formules. */
export const enDateFrançaise = (t: string): string =>
  t.trim().replace(/^(\d{1,4})[- ]([a-z]{3,9})\.?(?:[- ,]+(\d{1,4}))?(?=$|\s)/i, (tout, a, m, b) => {
    const mois = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/i.test(m) ? MOIS_ANGLAIS[m.slice(0, 3).toLowerCase()] : m;
    return a.length === 4 && b ? `${b} ${mois} ${a}` : mois === m && !tout.includes('-') ? tout : `${a} ${mois}${b ? ` ${b}` : ''}`;
  });

/** Comprend ce que l'utilisateur a tapé, comme Excel : nombre, date, heure, pourcentage, montant, vrai/faux, formule ou texte. */
export function interpréter(saisie: string): { valeur: number | boolean | string | null; format?: string } {
  if (saisie === '') return { valeur: null };
  if (saisie.startsWith('=') && saisie.length > 1) return { valeur: saisie };
  if (saisie.startsWith("'")) return { valeur: /^'['=]/.test(saisie) ? saisie : saisie.slice(1) };
  const t = saisie.trim().replace(/[\u00a0\u202f]/g, ' ');
  if (/^vrai$|^true$/i.test(t)) return { valeur: true };
  if (/^faux$|^false$/i.test(t)) return { valeur: false };
  if (!/\d/.test(t)) return { valeur: saisie };
  // Un code postal, un numéro de téléphone : le zéro de tête compte.
  if (/^0\d+$/.test(t)) return { valeur: t };
  const n = lireNombre(t);
  if (n !== null) return { valeur: n, ...(/^[-+]?\d{1,3}( \d{3})+/.test(t) ? { format: /[,.]\d/.test(t) ? '#,##0.00' : '#,##0' } : {}) };
  const pourcent = /^(.+?)\s*%$/.exec(t);
  if (pourcent && lireNombre(pourcent[1]) !== null) return { valeur: Number((lireNombre(pourcent[1])! / 100).toPrecision(15)), format: /[,.]\d/.test(pourcent[1]) ? '0.00%' : '0%' };
  const montant = /^([-+]?)\s*([€$£])?\s*([\d ,.]+?)\s*([€$£]|euros?)?$/i.exec(t);
  if (montant && (montant[2] || montant[4])) {
    const v = lireNombre(montant[3]);
    const symbole = montant[2] ?? (montant[4].length > 1 ? '€' : montant[4]);
    if (v !== null) return { valeur: montant[1] === '-' ? -v : v, format: symbole === '€' ? (/[,.]\d/.test(montant[3]) ? '#,##0.00 "€"' : '#,##0 "€"') : `"${symbole}"#,##0.00` };
  }
  const d = lireDate(t);
  if (d) return { valeur: d.n, format: d.code };
  const h = lireHeure(t);
  if (h) return { valeur: h.n, format: h.code };
  const [, jour, heure] = /^(.+?)(?:\s+à)?\s+(\d{1,2}(?::|h).*)$/i.exec(t) ?? [];
  if (jour) {
    const [a, b] = [lireDate(jour), lireHeure(heure)];
    if (a && b && b.n < 1) return { valeur: a.n + b.n, format: `${a.code} ${b.code}` };
  }
  return { valeur: saisie };
}

/** Ce qui s'écrit dans la barre de formule pour une valeur déjà saisie. */
export function enSaisie(v: number | boolean | string | undefined, code?: string): string {
  if (v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'VRAI' : 'FAUX';
  if (typeof v === 'string') return !v.startsWith('=') && typeof interpréter(v).valeur !== 'string' ? `'${v}` : v;
  if (estFormatDeDate(code) && v >= 0) {
    if (/\[/.test(code!.replace(/\[\$[^\]]*\]/g, ''))) return formater(v, '[h]:mm:ss').texte;
    const heures = Math.abs(v - Math.round(v)) > 1e-9;
    const secondes = heures && Math.round(v * 86400) % 60 !== 0;
    const heure = heures ? (secondes ? 'hh:mm:ss' : 'hh:mm') : '';
    return formater(v, v < 1 ? heure || 'hh:mm' : `dd/mm/yyyy${heure ? ` ${heure}` : ''}`).texte;
  }
  if (code && /%/.test(code)) return `${String(Number((v * 100).toPrecision(14))).replace('.', ',')}%`;
  return String(Number(v.toPrecision(15))).replace('.', ',').replace('e', 'E');
}

const CODES_ANCIENS: Record<string, string> = { int: '#,##0', dec2: '#,##0.00', percent: '0.##%', eur: '#,##0.00 "€"' };
/** Les formats des classeurs enregistrés avant la version 2. */
export const codeAncien = (n: unknown): string | undefined => (typeof n === 'string' ? CODES_ANCIENS[n] : undefined);

/** Une décimale de plus ou de moins. */
export function changerDécimales(code: string | undefined, sens: 1 | -1, valeur?: number): string {
  let c = code && code !== 'General' ? code : null;
  if (!c) {
    const d = valeur === undefined ? 0 : (String(Number(valeur.toPrecision(12))).split('.')[1]?.length ?? 0);
    c = d ? `0.${'0'.repeat(Math.min(10, d))}` : '0';
  }
  if (estFormatDeDate(c)) return c;
  return c
    .split(/("[^"]*"|\[[^\]]*\]|\\.|;)/)
    .map((m, i) => {
      if (i % 2) return m;
      if (/\.[0#?]+/.test(m)) return m.replace(/\.([0#?]+)/, (_t, d: string) => (sens > 0 ? `.${d}0` : d.length > 1 ? `.${d.slice(0, -1)}` : ''));
      return sens > 0 ? m.replace(/([0#?])(?![0#?,])/, '$1.0') : m;
    })
    .join('');
}
