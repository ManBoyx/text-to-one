import { clé, colonneDe, estFormule, ligneDe, propre, type CellValue, type Classeur, type Feuille, type Note } from './classeur';
import { MAX_COLS, MAX_ROWS, address, contient, lireZone, seCroisent, uneSeule, écrireZone, type Contenu, type Filtre, type Range, type Style } from './model';
import { JOURS, MOIS, MOIS_COURTS, estFormatDeDate, interpréter } from './nombres';
import { répond } from './regles';
import { nettoyerStyle } from './tts';

// Les outils du tableur : copier-coller, recopie, tri, filtre, doublons, recherche, sommes, tableau croisé.

// ---------- Presse-papiers ----------

export interface Charge {
  feuille: string;
  zone: Range;
  lignes: number;
  colonnes: number;
  /** Rang dans la copie (ligne × colonnes + colonne) → contenu, valeur affichée, style… */
  contenus: Record<number, Contenu>;
  valeurs: Record<number, Contenu>;
  styles: Record<number, Style>;
  notes?: Record<number, Note>;
  liens?: Record<number, string>;
  fusions?: Range[];
  largeurs: number[];
  /** Lignes d'origine : les lignes masquées par un filtre ne sont pas copiées. */
  origines: number[];
}

export function copier(c: Classeur, brute: Range, f = c.f): Charge {
  const z = c.borner(brute, f);
  const origines: number[] = [];
  for (let r = z.r1; r <= z.r2; r++) if (!f.lignes[r]?.f) origines.push(r);
  const colonnes = z.c2 - z.c1 + 1;
  const o: Charge = { feuille: f.nom, zone: z, lignes: origines.length, colonnes, contenus: {}, valeurs: {}, styles: {}, largeurs: Array.from({ length: colonnes }, (_, i) => c.largeur(z.c1 + i, f)), origines };
  const [notes, liens]: [Record<number, Note>, Record<number, string>] = [{}, {}];
  origines.forEach((r, i) => {
    for (let k = 0; k < colonnes; k++) {
      const n = i * colonnes + k;
      const v = c.contenu(r, z.c1 + k, f);
      if (v !== undefined) o.contenus[n] = v;
      const w = c.valeur(r, z.c1 + k, f);
      if (w !== null) o.valeurs[n] = typeof w === 'object' ? w.error : w;
      const s = c.style(r, z.c1 + k, f);
      if (Object.keys(s).length) o.styles[n] = s;
      const q = clé(r, z.c1 + k);
      if (f.notes.has(q)) notes[n] = f.notes.get(q)!;
      if (f.liens.has(q)) liens[n] = f.liens.get(q)!;
    }
  });
  if (Object.keys(notes).length) o.notes = notes;
  if (Object.keys(liens).length) o.liens = liens;
  if (origines.length === z.r2 - z.r1 + 1) {
    const fusions = f.fusions.filter((m) => contient(z, m.r1, m.c1) && contient(z, m.r2, m.c2));
    if (fusions.length) o.fusions = fusions.map((m) => ({ r1: m.r1 - z.r1, c1: m.c1 - z.c1, r2: m.r2 - z.r1, c2: m.c2 - z.c1 }));
  }
  return o;
}

/** Au-delà, une copie voyage vers les autres fenêtres sans ses formules ni ses formats. */
export const COPIE_MAX = 20000;

/**
 * Une copie faite dans une autre fenêtre de Text to One. Le presse-papiers est à tout le monde : chaque champ est vérifié.
 * Une formule qui cite une autre feuille ne garde que son résultat, puisque cette feuille n'est pas dans ce classeur.
 */
export function lireCharge(brut: unknown): Charge | null {
  const objet = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const b = objet(brut);
  const entier = (v: unknown, max: number): number => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : NaN);
  const [zb, lignes, colonnes] = [objet(b.zone), entier(b.lignes, MAX_ROWS), entier(b.colonnes, MAX_COLS)];
  const zone: Range = { r1: entier(zb.r1, MAX_ROWS - 1), c1: entier(zb.c1, MAX_COLS - 1), r2: entier(zb.r2, MAX_ROWS - 1), c2: entier(zb.c2, MAX_COLS - 1) };
  if (!(lignes * colonnes >= 1 && lignes * colonnes <= COPIE_MAX) || !(zone.r2 >= zone.r1 && zone.c2 - zone.c1 + 1 === colonnes)) return null;
  const origines = Array.isArray(b.origines) ? b.origines.map((x) => entier(x, MAX_ROWS - 1)) : [];
  if (origines.length !== lignes || origines.some(Number.isNaN)) return null;
  const table = <T>(v: unknown, lire: (x: unknown) => T | undefined): Record<number, T> =>
    Object.fromEntries(Object.entries(objet(v)).flatMap(([k, x]) => { const y = lire(x); return /^\d{1,5}$/.test(k) && Number(k) < lignes * colonnes && y !== undefined ? [[k, y]] : []; }));
  const contenu = (x: unknown): Contenu | undefined => ((typeof x === 'number' && Number.isFinite(x)) || typeof x === 'boolean' ? x : typeof x === 'string' ? x.slice(0, 32767) : undefined);
  const valeurs = table(b.valeurs, contenu);
  const contenus = table(b.contenus, contenu);
  for (const [k, v] of Object.entries(contenus)) if (estFormule(v) && String(v).includes('!')) { const w = valeurs[Number(k)]; if (w === undefined) delete contenus[Number(k)]; else contenus[Number(k)] = w; }
  const notes = table(b.notes, (x): Note | undefined => { const n = objet(x); return typeof n.texte === 'string' ? { ...(typeof n.auteur === 'string' ? { auteur: n.auteur.slice(0, 200) } : {}), texte: n.texte.slice(0, 32767) } as Note : undefined; });
  const liens = table(b.liens, (x) => (typeof x === 'string' && /^(https?:|mailto:|#)/i.test(x) ? x.slice(0, 2000) : undefined));
  const fusions = (Array.isArray(b.fusions) ? b.fusions.slice(0, 5000) : []).map(objet).map((m) => ({ r1: entier(m.r1, lignes - 1), c1: entier(m.c1, colonnes - 1), r2: entier(m.r2, lignes - 1), c2: entier(m.c2, colonnes - 1) })).filter((m) => m.r2 >= m.r1 && m.c2 >= m.c1 && !uneSeule(m));
  return {
    feuille: '', zone, lignes, colonnes, contenus, valeurs, origines, styles: table(b.styles, (x) => nettoyerStyle(x)),
    largeurs: Array.from({ length: colonnes }, (_, i) => entier(Array.isArray(b.largeurs) ? b.largeurs[i] : 0, 1500) || 0),
    ...(Object.keys(notes).length ? { notes } : {}), ...(Object.keys(liens).length ? { liens } : {}), ...(fusions.length ? { fusions } : {}),
  };
}

export interface OptionsDeCollage {
  quoi?: 'tout' | 'valeurs' | 'formules' | 'formats' | 'largeurs' | 'sansbordures' | 'valeursformats' | 'liaison' | 'notes';
  transposer?: boolean;
  ignorerVides?: boolean;
  operation?: '+' | '-' | '*' | '/';
}

/** Colle une copie ; elle se répète si la sélection est un multiple de sa taille. Renvoie la zone couverte. */
export function coller(c: Classeur, o: Charge, sélection: Range, options: OptionsDeCollage = {}, f = c.f): Range {
  const { quoi = 'tout', transposer = false } = options;
  const [h, l] = transposer ? [o.colonnes, o.lignes] : [o.lignes, o.colonnes];
  const [r0, c0] = [sélection.r1, sélection.c1];
  const s = c.borner(sélection, f);
  const fois = (taille: number, pas: number) => (taille % pas === 0 ? taille / pas : 1);
  const entière = sélection.r2 >= MAX_ROWS - 1 || sélection.c2 >= MAX_COLS - 1;
  const [nv, nh] = entière ? [1, 1] : [fois(s.r2 - s.r1 + 1, h), fois(s.c2 - s.c1 + 1, l)];
  const cible: Range = { r1: r0, c1: c0, r2: Math.min(MAX_ROWS - 1, r0 + h * nv - 1), c2: Math.min(MAX_COLS - 1, c0 + l * nh - 1) };
  const contenu = ['tout', 'valeurs', 'formules', 'sansbordures', 'valeursformats', 'liaison'].includes(quoi);
  const forme = ['tout', 'formats', 'sansbordures', 'valeursformats'].includes(quoi);
  if (quoi === 'tout' && !options.operation) c.changer({ fusions: f.fusions.filter((m) => !seCroisent(m, cible)) }, f);
  const place = (n: number): [number, number] => { const [i, j] = [Math.floor(n / o.colonnes), n % o.colonnes]; return transposer ? [j, i] : [i, j]; };
  const rang = (i: number, j: number): number => (transposer ? j * o.colonnes + i : i * o.colonnes + j);
  c.enBloc(() => {
    if (contenu) {
      for (let r = cible.r1; r <= cible.r2; r++) for (let k = cible.c1; k <= cible.c2; k++) {
        const [i, j] = [(r - r0) % h, (k - c0) % l];
        const n = rang(i, j);
        const [oi, oj] = transposer ? [j, i] : [i, j];
        const [dr, dc] = [r - o.origines[oi], k - (o.zone.c1 + oj)];
        let v: Contenu | undefined = quoi === 'liaison' ? `='${o.feuille.replace(/'/g, "''")}'!${address(o.origines[oi], o.zone.c1 + oj)}` : quoi === 'valeurs' || quoi === 'valeursformats' ? valeurEnContenu(o.valeurs[n]) : c.copierCellule(o.contenus[n], dr, dc);
        if (v === undefined && options.ignorerVides) continue;
        if (options.operation) {
          const [avant, x] = [c.valeur(r, k, f), o.valeurs[n]];
          if (typeof x !== 'number' || (avant !== null && typeof avant !== 'number')) continue;
          const a = (avant as number | null) ?? 0;
          v = options.operation === '+' ? a + x : options.operation === '-' ? a - x : options.operation === '*' ? a * x : x ? a / x : undefined;
          if (v === undefined) continue;
        }
        c.poser(r, k, v, f);
      }
    }
    if (forme && !options.operation) {
      c.styler([cible], (_s, r, k) => {
        const st = o.styles[rang((r - r0) % h, (k - c0) % l)] ?? {};
        if (quoi !== 'sansbordures') return transposer && st.g ? { ...st, g: { h: st.g.g, g: st.g.h, b: st.g.d, d: st.g.b } } : st;
        const { g: _g, ...reste } = st;
        return reste;
      }, f);
    }
    if (quoi === 'tout' || quoi === 'notes') for (const [n, note] of Object.entries(o.notes ?? {})) { const [i, j] = place(Number(n)); c.noter(r0 + i, c0 + j, note, f); }
    if (quoi === 'tout') for (const [n, lien] of Object.entries(o.liens ?? {})) { const [i, j] = place(Number(n)); c.lier(r0 + i, c0 + j, lien, f); }
  });
  if (quoi === 'tout' && o.fusions && !options.operation) {
    const ajout: Range[] = [];
    for (let v = 0; v < nv; v++) for (let w = 0; w < nh; w++) for (const m of o.fusions) {
      const t = transposer ? { r1: m.c1, c1: m.r1, r2: m.c2, c2: m.r2 } : m;
      ajout.push({ r1: r0 + v * h + t.r1, c1: c0 + w * l + t.c1, r2: r0 + v * h + t.r2, c2: c0 + w * l + t.c2 });
    }
    c.changer({ fusions: [...f.fusions, ...ajout] }, f);
  }
  if (quoi === 'largeurs' && !transposer) o.largeurs.forEach((x, i) => x && c.réglerColonnes(c0 + i, c0 + i, { l: x }, f));
  return cible;
}
/** Une valeur calculée devient un contenu : un texte qui commence par « = » ne doit pas se changer en formule. */
const valeurEnContenu = (v: Contenu | undefined): Contenu | undefined => (typeof v === 'string' && v.startsWith('=') ? `'${v}` : v);

/** Colle du texte venu d'ailleurs, colonnes séparées par des tabulations ; chaque morceau est compris comme une saisie. */
export function collerTexte(c: Classeur, texte: string, r: number, k: number, f = c.f): Range {
  const lignes = lireTabulations(texte);
  c.enBloc(() => lignes.forEach((ligne, i) => ligne.forEach((brut, j) => c.saisir(r + i, k + j, brut, f))));
  return { r1: r, c1: k, r2: r + lignes.length - 1, c2: k + Math.max(...lignes.map((l) => l.length)) - 1 };
}
/** Les logiciels de tableur entourent de guillemets une cellule qui contient un retour à la ligne ou une tabulation. */
function lireTabulations(texte: string): string[][] {
  const t = texte.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const lignes: string[][] = [[]];
  for (let i = 0; i <= t.length; ) {
    let champ = '';
    const fin = t[i] === '"' ? /^"((?:[^"]|"")*)"(?=[\t\n]|$)/.exec(t.slice(i)) : null;
    if (fin && /[\t\n"]/.test(fin[1])) { champ = fin[1].replace(/""/g, '"'); i += fin[0].length; }
    else while (i < t.length && t[i] !== '\t' && t[i] !== '\n') champ += t[i++];
    lignes[lignes.length - 1].push(champ);
    if (t[i] === '\n') lignes.push([]);
    i++;
  }
  return lignes;
}

/** Ce qui s'affiche dans une zone, en texte à tabulations. */
export function enTabulations(c: Classeur, brute: Range, f = c.f): string {
  const z = c.borner(brute, f);
  const lignes: string[] = [];
  for (let r = z.r1; r <= z.r2; r++) {
    if (f.lignes[r]?.f) continue;
    const cellules: string[] = [];
    for (let k = z.c1; k <= z.c2; k++) { const t = c.texte(r, k, f).replace(/[\u202f\u2007]/g, ' ').trim(); cellules.push(/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t); }
    lignes.push(cellules.join('\t'));
  }
  return lignes.join('\n');
}

// ---------- Recopie ----------

const LISTES = [JOURS, JOURS.map((j) => `${j.slice(0, 3)}.`), JOURS.map((j) => j.slice(0, 3)), MOIS, MOIS_COURTS, MOIS.map((m) => m.slice(0, 3))];

/** Prolonge une suite : nombres, dates, jours, mois, « Semaine 1 »… ; `rang` part de 0 juste après la source, et devient négatif vers l'arrière. */
function prolonger(source: { v: Contenu | undefined; date: boolean }[], série: boolean): ((rang: number) => Contenu) | null {
  const n = source.length;
  const valeurs = source.map((s) => s.v);
  if (valeurs.every((v): v is number => typeof v === 'number')) {
    const dates = source.every((s) => s.date);
    if (n === 1) return dates || série ? (i) => valeurs[0] + (dates && valeurs[0] < 1 ? 1 / 24 : 1) * (i < 0 ? i : i + 1) : null;
    if (dates) {
      // Le même jour de chaque mois : on avance de mois en mois.
      const d = valeurs.map((v) => new Date(Date.UTC(1899, 11, 30) + v * 86400000));
      const mois = d.map((x) => x.getUTCFullYear() * 12 + x.getUTCMonth());
      const pas = mois[1] - mois[0];
      if (pas && d.every((x) => x.getUTCDate() === d[0].getUTCDate()) && mois.every((m, i) => m === mois[0] + i * pas)) {
        return (i) => { const m = mois[0] + (i < 0 ? i : n + i) * pas; const a = Math.floor(m / 12); const fin = new Date(Date.UTC(a, (m % 12) + 1, 0)).getUTCDate(); return (Date.UTC(a, m % 12, Math.min(fin, d[0].getUTCDate())) - Date.UTC(1899, 11, 30)) / 86400000; };
      }
    }
    // Droite de tendance : une suite régulière se prolonge exactement.
    const [mx, my] = [(n - 1) / 2, valeurs.reduce((a, b) => a + b, 0) / n];
    const pente = valeurs.reduce((s, v, i) => s + (i - mx) * (v - my), 0) / valeurs.reduce((s, _v, i) => s + (i - mx) ** 2, 0);
    return (i) => Number((my + pente * ((i < 0 ? i : n + i) - mx)).toPrecision(14));
  }
  if (!valeurs.every((v): v is string => typeof v === 'string' && !estFormule(v))) return null;
  const casse = (modèle: string, mot: string) => (modèle === modèle.toUpperCase() && modèle.length > 1 ? mot.toUpperCase() : /^\p{Lu}/u.test(modèle) ? mot[0].toUpperCase() + mot.slice(1) : mot);
  for (const liste of LISTES) {
    const rangs = valeurs.map((v) => liste.indexOf(v.toLowerCase()));
    if (rangs.some((x) => x < 0)) continue;
    const pas = n > 1 ? (rangs[1] - rangs[0] + liste.length) % liste.length || 1 : 1;
    if (!rangs.every((x, i) => x === (rangs[0] + i * pas) % liste.length)) continue;
    return (i) => casse(valeurs[0], liste[(((rangs[0] + (i < 0 ? i : n + i) * pas) % liste.length) + liste.length) % liste.length]);
  }
  const m = valeurs.map((v) => /^(.*?)(\d+)(\D*)$/.exec(v));
  if (m.every((x) => x && x[1] === m[0]![1] && x[3] === m[0]![3])) {
    const nombres = m.map((x) => Number(x![2]));
    const pas = n > 1 ? nombres[1] - nombres[0] : 1;
    if (nombres.every((x, i) => x === nombres[0] + i * pas)) {
      const zéros = m[0]![2].startsWith('0') ? m[0]![2].length : 0;
      return (i) => `${m[0]![1]}${String(Math.abs(nombres[0] + (i < 0 ? i : n + i) * pas)).padStart(zéros, '0')}${m[0]![3]}`;
    }
  }
  return null;
}

/** Recopie une zone jusqu'à une zone plus grande (poignée de recopie) : les suites se prolongent, les formules se décalent. */
export function recopier(c: Classeur, source: Range, cible: Range, mode: 'auto' | 'copie' | 'série' = 'auto', f = c.f): void {
  const vertical = cible.c1 === source.c1 && cible.c2 === source.c2;
  const n = vertical ? source.r2 - source.r1 + 1 : source.c2 - source.c1 + 1;
  const [voies, départ] = vertical ? [[source.c1, source.c2], source.r1] : [[source.r1, source.r2], source.c1];
  const [de, à] = vertical ? [cible.r1, cible.r2] : [cible.c1, cible.c2];
  const styles: [Range, number][] = [];
  c.enBloc(() => {
    for (let voie = voies[0]; voie <= voies[1]; voie++) {
      const à2 = (i: number): [number, number] => (vertical ? [i, voie] : [voie, i]);
      const sources = Array.from({ length: n }, (_, i) => { const [r, k] = à2(départ + i); return { v: c.contenu(r, k, f), date: estFormatDeDate(c.style(r, k, f).n) }; });
      const suite = mode === 'copie' || (mode === 'auto' && n > 1 && sources.every((s) => s.v === sources[0].v)) ? null : prolonger(sources, mode === 'série');
      for (let i = de; i <= à; i++) {
        if (i >= départ && i < départ + n) continue;
        const [r, k] = à2(i);
        if (f.lignes[r]?.f) continue;
        const rang = i - départ;
        const j = ((rang % n) + n) % n;
        const [r0, k0] = à2(départ + j);
        c.poser(r, k, suite ? suite(rang < 0 ? rang : rang - n) : c.copierCellule(sources[j].v, r - r0, k - k0), f);
        const s = c.rangDe(r0, k0, f);
        if (s !== c.rangDe(r, k, f)) styles.push([{ r1: r, c1: k, r2: r, c2: k }, s]);
      }
    }
  });
  for (const [z, s] of styles) c.styler([z], () => c.styles[s], f);
}

// ---------- Tri ----------

/** Le même ordre qu'Excel : nombres, textes, vrai/faux, erreurs, puis les vides toujours à la fin. */
export function comparerValeurs(a: CellValue, b: CellValue, sens: 1 | -1 = 1): number {
  const famille = (v: CellValue) => (v === null || v === '' ? 4 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  const [x, y] = [famille(a), famille(b)];
  if (x === 4 || y === 4) return x - y;
  if (x !== y) return (x - y) * sens;
  return (x === 1 ? (a as string).localeCompare(b as string, 'fr', { sensitivity: 'base' }) || (a as string).localeCompare(b as string, 'fr') : Number(a) - Number(b) || 0) * sens;
}
export interface CléDeTri { colonne: number; sens: 1 | -1 }

/** Trie les lignes d'une zone ; renvoie un message si c'est impossible. */
export function trier(c: Classeur, brute: Range, clés: CléDeTri[], entête: boolean, f = c.f): string | null {
  const z = { ...c.borner(brute, f) };
  if (entête) z.r1++;
  if (z.r1 >= z.r2) return null;
  if (f.fusions.some((m) => seCroisent(m, z))) return 'Cette zone contient des cellules fusionnées : annule leur fusion avant de trier.';
  const lignes = Array.from({ length: z.r2 - z.r1 + 1 }, (_, i) => z.r1 + i);
  const valeurs = new Map(lignes.map((r) => [r, clés.map((k) => c.valeur(r, k.colonne, f))]));
  const ordre = [...lignes].sort((a, b) => {
    for (let i = 0; i < clés.length; i++) { const o = comparerValeurs(valeurs.get(a)![i], valeurs.get(b)![i], clés[i].sens); if (o) return o; }
    return a - b;
  });
  réordonner(c, z, ordre, f);
  return null;
}
/** Remet les lignes d'une zone dans un autre ordre, avec tout ce que portent leurs cellules. */
function réordonner(c: Classeur, z: Range, ordre: (number | null)[], f: Feuille): void {
  const largeur = z.c2 - z.c1 + 1;
  const lues = ordre.map((r) => (r === null ? null : Array.from({ length: largeur }, (_, j) => { const k = clé(r, z.c1 + j); return { r, v: f.cellules.get(k), s: c.rangDe(r, z.c1 + j, f), figée: f.figées.get(k), note: f.notes.get(k), lien: f.liens.get(k), média: f.media.get(k) }; })));
  const styles = new Map<number, number>();
  c.enBloc(() => lues.forEach((ligne, i) => {
    const r = z.r1 + i;
    for (let j = 0; j < largeur; j++) {
      const [x, k] = [ligne?.[j], z.c1 + j];
      const v = x && c.copierCellule(x.v, r - x.r, 0);
      if (v !== f.cellules.get(clé(r, k))) c.poser(r, k, v, f, x?.figée);
      if (x && x.s !== c.rangDe(r, k, f)) styles.set(clé(r, k), x.s);
      if (x?.note !== f.notes.get(clé(r, k))) c.noter(r, k, x?.note ?? null, f);
      if (x?.média !== f.media.get(clé(r, k))) c.rattacherMédia(r, k, x?.média ?? null, f);
      if (x?.lien !== f.liens.get(clé(r, k))) c.lier(r, k, x?.lien ?? null, f);
    }
  }));
  if (styles.size) c.styler([z], (s, r, k) => { const n = styles.get(clé(r, k)); return n === undefined ? s : c.styles[n]; }, f);
}

/** La zone remplie autour d'une cellule, comme Excel la devine avant un tri ou un filtre. */
export function zoneAutour(c: Classeur, r: number, k: number, f = c.f): Range {
  const plein = (l: number, m: number) => c.valeur(l, m, f) !== null;
  const e = c.étendueVisible(f);
  let z: Range = { r1: r, c1: k, r2: r, c2: k };
  for (let encore = true; encore; ) {
    encore = false;
    const ligne = (l: number) => { for (let m = Math.max(0, z.c1 - 1); m <= Math.min(z.c2 + 1, e.c); m++) if (plein(l, m)) return true; return false; };
    const colonne = (m: number) => { for (let l = Math.max(0, z.r1 - 1); l <= Math.min(z.r2 + 1, e.r); l++) if (plein(l, m)) return true; return false; };
    if (z.r1 > 0 && ligne(z.r1 - 1)) { z = { ...z, r1: z.r1 - 1 }; encore = true; }
    if (z.r2 < e.r && ligne(z.r2 + 1)) { z = { ...z, r2: z.r2 + 1 }; encore = true; }
    if (z.c1 > 0 && colonne(z.c1 - 1)) { z = { ...z, c1: z.c1 - 1 }; encore = true; }
    if (z.c2 < e.c && colonne(z.c2 + 1)) { z = { ...z, c2: z.c2 + 1 }; encore = true; }
  }
  return z;
}
/** Vrai si la première ligne d'une zone ressemble à des titres : du texte au-dessus d'autre chose, ou une mise en valeur. */
export function aDesTitres(c: Classeur, z: Range, f = c.f): boolean {
  if (z.r1 >= z.r2) return false;
  let [textes, nombres, différents, gras] = [0, 0, 0, 0];
  for (let k = z.c1; k <= Math.min(z.c2, z.c1 + 50); k++) {
    const [a, b] = [c.valeur(z.r1, k, f), c.valeur(z.r1 + 1, k, f)];
    if (typeof a === 'number') nombres++;
    if (typeof a === 'string') textes++;
    if (typeof a === 'string' && typeof b === 'number') différents++;
    if (c.style(z.r1, k, f).b && !c.style(z.r1 + 1, k, f).b) gras++;
  }
  return !nombres && textes > 0 && (différents > 0 || gras > 0);
}

// ---------- Filtre ----------

/** Pose ou retire un filtre sur une zone. */
export function basculerFiltre(c: Classeur, z: Range, f = c.f): void {
  if (f.filtre) {
    c.changer({ filtre: undefined }, f);
    masquerLignes(c, () => false, f);
  } else c.changer({ filtre: { zone: écrireZone(c.borner(z, f)), colonnes: {} } }, f);
}
function masquerLignes(c: Classeur, masquer: (r: number) => boolean, f: Feuille, z?: Range): void {
  const suite = { ...f.lignes };
  for (const r of Object.keys(suite)) if (suite[Number(r)].f) { const { f: _f, ...reste } = suite[Number(r)]; if (Object.keys(reste).length) suite[Number(r)] = reste; else delete suite[Number(r)]; }
  if (z) for (let r = z.r1 + 1; r <= z.r2; r++) if (masquer(r)) suite[r] = { ...suite[r], f: true };
  c.changer({ lignes: suite }, f);
}
const passe = (c: Classeur, f: Feuille, r: number, k: number, x: Filtre['colonnes'][string]): boolean => {
  const texte = c.texte(r, k, f);
  if (x.valeurs && !x.valeurs.includes(texte)) return false;
  return !x.cond || répond(c.valeur(r, k, f), texte, x.cond.op, x.cond.a === undefined ? null : interpréter(x.cond.a).valeur, x.cond.b === undefined ? null : interpréter(x.cond.b).valeur);
};
/** Masque les lignes que le filtre écarte. */
export function appliquerFiltre(c: Classeur, f = c.f): void {
  const z = f.filtre && lireZone(f.filtre.zone);
  if (!z) return;
  const actives = Object.entries(f.filtre!.colonnes);
  masquerLignes(c, (r) => actives.some(([k, x]) => !passe(c, f, r, z.c1 + Number(k), x)), f, z);
}
/** Les valeurs d'une colonne filtrée, parmi les lignes que les autres colonnes laissent passer. */
export function valeursDuFiltre(c: Classeur, colonne: number, f = c.f): { texte: string; nombre: number }[] {
  const z = f.filtre && lireZone(f.filtre.zone);
  if (!z) return [];
  const autres = Object.entries(f.filtre!.colonnes).filter(([k]) => Number(k) !== colonne);
  const compte = new Map<string, { nombre: number; v: CellValue }>();
  for (let r = z.r1 + 1; r <= z.r2; r++) {
    if (autres.some(([k, x]) => !passe(c, f, r, z.c1 + Number(k), x))) continue;
    const t = c.texte(r, z.c1 + colonne, f);
    const x = compte.get(t);
    if (x) x.nombre++;
    else compte.set(t, { nombre: 1, v: c.valeur(r, z.c1 + colonne, f) });
  }
  return [...compte].sort((a, b) => comparerValeurs(a[1].v, b[1].v)).map(([texte, x]) => ({ texte, nombre: x.nombre }));
}

// ---------- Doublons, colonnes ----------

/** Retire les lignes en double d'une zone, d'après les colonnes choisies ; renvoie leur nombre. */
export function supprimerDoublons(c: Classeur, brute: Range, colonnes: number[], entête: boolean, f = c.f): number {
  const z = { ...c.borner(brute, f) };
  if (entête) z.r1++;
  const vues = new Set<string>();
  const gardées: number[] = [];
  for (let r = z.r1; r <= z.r2; r++) {
    const k = JSON.stringify(colonnes.map((x) => { const v = c.valeur(r, x, f); return typeof v === 'string' ? v.toLowerCase() : v; }));
    if (vues.has(k)) continue;
    vues.add(k);
    gardées.push(r);
  }
  const retirées = z.r2 - z.r1 + 1 - gardées.length;
  if (retirées) réordonner(c, z, [...gardées, ...Array<null>(retirées).fill(null)], f);
  return retirées;
}

/** Découpe les textes d'une colonne en plusieurs colonnes ; renvoie leur nombre. */
export function découper(c: Classeur, brute: Range, séparateur: string | RegExp, f = c.f): number {
  const z = c.borner(brute, f);
  let max = 1;
  c.enBloc(() => {
    for (let r = z.r1; r <= z.r2; r++) {
      const v = c.contenu(r, z.c1, f);
      if (typeof v !== 'string' || estFormule(v)) continue;
      const parts = v.split(séparateur).map((s) => s.trim());
      if (parts.length < 2) continue;
      max = Math.max(max, parts.length);
      parts.forEach((p, i) => c.saisir(r, z.c1 + i, p, f));
    }
  });
  return max;
}

// ---------- Recherche ----------

export interface OptionsDeRecherche { casse?: boolean; entier?: boolean; formules?: boolean; partout?: boolean }
export interface Trouvé { feuille: number; r: number; c: number }
const motif = (texte: string, o: OptionsDeRecherche): RegExp => {
  const e = texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(o.entier ? `^${e}$` : e, o.casse ? 'gu' : 'giu');
};
export function rechercher(c: Classeur, texte: string, o: OptionsDeRecherche = {}): Trouvé[] {
  if (!texte) return [];
  const m = motif(texte, o);
  const trouvés: Trouvé[] = [];
  c.feuilles.forEach((f, i) => {
    if (o.partout ? f.cachee : i !== c.active) return;
    for (const k of [...f.cellules.keys()].sort((a, b) => a - b)) {
      const [r, col] = [ligneDe(k), colonneDe(k)];
      if (f.lignes[r]?.f || f.lignes[r]?.m || f.colonnes[col]?.m) continue;
      m.lastIndex = 0;
      const t = o.formules ? c.saisie(r, col, f) : c.texte(r, col, f).replace(/[\u202f\u00a0]/g, ' ');
      if (m.test(t)) trouvés.push({ feuille: i, r, c: col });
    }
  });
  return trouvés;
}
/** Remplace dans ce qui a été saisi (et dans les formules) ; renvoie le nombre de cellules changées. */
export function remplacer(c: Classeur, cellules: Trouvé[], texte: string, par: string, o: OptionsDeRecherche = {}): number {
  const m = motif(texte, o);
  let n = 0;
  c.enBloc(() => {
    for (const x of cellules) {
      const f = c.feuilles[x.feuille];
      const avant = c.saisie(x.r, x.c, f);
      m.lastIndex = 0;
      const après = avant.replace(m, () => par);
      if (après === avant) continue;
      c.saisir(x.r, x.c, après, f);
      n++;
    }
  });
  return n;
}

// ---------- Somme automatique ----------

/** Pose une fonction (SOMME, MOYENNE…) sous ou à côté des nombres sélectionnés, ou devine la zone au-dessus de la cellule. Renvoie la cellule à modifier, s'il y en a une. */
export function sommeAuto(c: Classeur, sélection: Range, fonction = 'SOMME', f = c.f): { r: number; c: number; formule: string } | null {
  const nombre = (r: number, k: number) => typeof c.valeur(r, k, f) === 'number';
  const z = c.borner(sélection, f);
  if (uneSeule(z)) {
    const { r1: r, c1: k } = z;
    let zone: Range | null = null;
    if (r > 0 && nombre(r - 1, k)) { let h = r - 1; while (h > 0 && nombre(h - 1, k)) h--; zone = { r1: h, c1: k, r2: r - 1, c2: k }; }
    else if (k > 0 && nombre(r, k - 1)) { let g = k - 1; while (g > 0 && nombre(r, g - 1)) g--; zone = { r1: r, c1: g, r2: r, c2: k - 1 }; }
    return { r, c: k, formule: `=${fonction}(${zone ? écrireZone(zone) : ''})` };
  }
  const vide = (r: number, k: number) => c.valeur(r, k, f) === null;
  const poser = (r: number, k: number, x: Range) => { c.saisir(r, k, `=${fonction}(${écrireZone(x)})`, f); };
  const [h, l] = [z.r2 - z.r1 + 1, z.c2 - z.c1 + 1];
  const colonnes = Array.from({ length: l }, (_, i) => z.c1 + i);
  const lignes = Array.from({ length: h }, (_, i) => z.r1 + i);
  const derniereLigneVide = h > 1 && colonnes.every((k) => vide(z.r2, k));
  const derniereColonneVide = l > 1 && lignes.every((r) => vide(r, z.c2));
  c.enBloc(() => {
    if (h === 1) { poser(z.r1, derniereColonneVide || vide(z.r1, z.c2) ? z.c2 : z.c2 + 1, { ...z, c2: vide(z.r1, z.c2) ? z.c2 - 1 : z.c2 }); return; }
    const bas = derniereLigneVide ? z.r2 : z.r2 + 1;
    for (const k of colonnes) if (!(derniereColonneVide && k === z.c2)) poser(bas, k, { r1: z.r1, c1: k, r2: bas - 1, c2: k });
    if (derniereColonneVide) for (const r of lignes) if (!(derniereLigneVide && r === z.r2)) poser(r, z.c2, { r1: r, c1: z.c1, r2: r, c2: z.c2 - 1 });
  });
  return null;
}

// ---------- Tableau croisé ----------

export type FonctionCroisée = 'somme' | 'nombre' | 'moyenne' | 'min' | 'max';
export interface TableauCroisé { source: string; lignes: number[]; colonnes: number | null; valeur: number; fonction: FonctionCroisée }
const NOMS_CROISÉS: Record<FonctionCroisée, string> = { somme: 'Somme de', nombre: 'Nombre de', moyenne: 'Moyenne de', min: 'Plus petit de', max: 'Plus grand de' };

/** Résume un tableau dans une nouvelle feuille : une ligne par valeur, une colonne par valeur, les totaux au bout. */
export function croiser(c: Classeur, z: Range, o: Omit<TableauCroisé, 'source'>, f = c.f): Feuille {
  const titre = (k: number) => c.texte(z.r1, z.c1 + k, f) || `Colonne ${k + 1}`;
  const nom = (t: string) => t || '(vide)';
  type Groupe = number[];
  const cumul = new Map<string, Groupe>();
  const [clésL, clésC] = [new Map<string, CellValue[]>(), new Map<string, CellValue>()];
  const ajouter = (k: string, v: number) => { const g = cumul.get(k); if (g) g.push(v); else cumul.set(k, [v]); };
  for (let r = z.r1 + 1; r <= z.r2; r++) {
    const l = o.lignes.map((k) => c.valeur(r, z.c1 + k, f));
    const kl = JSON.stringify(o.lignes.map((k) => c.texte(r, z.c1 + k, f)));
    const kc = o.colonnes === null ? '' : c.texte(r, z.c1 + o.colonnes, f);
    clésL.set(kl, l);
    clésC.set(kc, o.colonnes === null ? null : c.valeur(r, z.c1 + o.colonnes, f));
    const v = c.valeur(r, z.c1 + o.valeur, f);
    const n = o.fonction === 'nombre' ? (v === null ? null : 1) : typeof v === 'number' ? v : null;
    if (n === null) continue;
    for (const k of [`${kl}|${kc}`, `${kl}|*`, `*|${kc}`, '*|*']) ajouter(k, n);
  }
  const calcul = (l: Groupe | undefined): Contenu | undefined => {
    if (!l) return undefined;
    const s = l.reduce((a, b) => a + b, 0);
    return Number((o.fonction === 'moyenne' ? s / l.length : o.fonction === 'min' ? l.reduce((a, b) => Math.min(a, b)) : o.fonction === 'max' ? l.reduce((a, b) => Math.max(a, b)) : s).toPrecision(14));
  };
  const triL = [...clésL].sort((a, b) => { for (let i = 0; i < a[1].length; i++) { const x = comparerValeurs(a[1][i], b[1][i]); if (x) return x; } return 0; }).map(([k]) => k);
  const triC = [...clésC].sort((a, b) => comparerValeurs(a[1], b[1])).map(([k]) => k);
  const code = c.style(z.r1 + 1, z.c1 + o.valeur, f).n;
  const g = c.ajouterFeuille(c.active, `Croisé ${f.nom}`);
  const large = o.lignes.length;
  c.enBloc(() => {
    c.poser(0, 0, `${NOMS_CROISÉS[o.fonction]} ${titre(o.valeur)}${o.colonnes === null ? '' : `, par ${titre(o.colonnes)}`}`, g);
    o.lignes.forEach((k, i) => c.poser(2, i, titre(k), g));
    const têtes = o.colonnes === null ? ['Total'] : [...triC.map(nom), 'Total'];
    têtes.forEach((t, i) => c.poser(2, large + i, t, g));
    triL.forEach((kl, i) => {
      (JSON.parse(kl) as string[]).forEach((t, j) => { const v = clésL.get(kl)![j]; c.poser(3 + i, j, v !== null && typeof v !== 'object' ? valeurEnContenu(v) : nom(t), g); });
      (o.colonnes === null ? ['*'] : [...triC, '*']).forEach((kc, j) => c.poser(3 + i, large + j, calcul(cumul.get(`${kl}|${kc}`)), g));
    });
    c.poser(3 + triL.length, 0, 'Total', g);
    (o.colonnes === null ? ['*'] : [...triC, '*']).forEach((kc, j) => c.poser(3 + triL.length, large + j, calcul(cumul.get(`*|${kc}`)), g));
  });
  const [r2, c2] = [3 + triL.length, large + (o.colonnes === null ? 0 : triC.length)];
  c.styler([{ r1: 0, c1: 0, r2: 0, c2: 0 }], { b: true, t: 14 }, g);
  c.styler([{ r1: 2, c1: 0, r2: 2, c2 }], { b: true, f: '#e9edf3', g: { b: { t: 'thin' } } }, g);
  c.styler([{ r1: r2, c1: 0, r2, c2 }], { b: true, g: { h: { t: 'thin' } } }, g);
  o.lignes.forEach((k, i) => { const n = c.style(z.r1 + 1, z.c1 + k, f).n; if (n) c.styler([{ r1: 3, c1: i, r2: r2 - 1, c2: i }], { n }, g); });
  if (o.fonction !== 'nombre') c.styler([{ r1: 3, c1: large, r2, c2 }], (s) => propre({ ...s, n: code ?? (o.fonction === 'moyenne' ? '#,##0.00' : undefined) }), g);
  c.réglerColonnes(0, 0, { l: 160 }, g);
  c.changer({ figer: { l: 3, c: large } }, g);
  return g;
}
