import { PAPIERS, bandeVide, type Bande } from '../../shared/mise-en-page';
import { couleurDeRang, dessinerGraphique } from '../../shared/graphiques';
import { FormatError } from '../errors';
import { lireGraphiqueOdf } from '../odf/graphique';
import { lireFormatOdf } from '../odf/nombres';
import { enPixels, enPoints, ouvrirOdf } from '../odf/paquet';
import { attr, attrNombre, descendants, enfants, premier } from '../xml';
import { vérifierCalculs, type FormuleLue } from './calculs';
import { shiftReferences } from './formula';
import { Axe } from './geometrie';
import { MAX_COLS, MAX_ROWS, POLICE, TAILLE, address, contient, impressionParDéfaut, nomLibre, écrireRéférence, écrireZone, type Bord, type Borne, type Comparaison, type ConditionDeFiltre, type Contenu, type FeuilleDoc, type Filtre, type Impression, type InfosDeColonne, type InfosDeLigne, type Nom, type Objet, type Range, type RègleDeFormat, type SheetDoc, type Style, type Validation } from './model';
import { enSaisie, estFormatDeDate, formater, numéroDeDate } from './nombres';
import { depuisOdf, lireAdresseOdf, lireAdressesOdf } from './ods-formules';

const INVALIDE = "Ce fichier n'est pas un classeur OpenDocument valide.";
const CÔTÉS = { h: 'top', d: 'right', b: 'bottom', g: 'left' } as const;
const vrai = (e: Element | undefined, n: string): boolean => attr(e, n) === 'true';

function lireBord(t: string | null): Bord | undefined {
  const m = /^([\d.]+(?:cm|mm|pt|in|px))\s+([\w-]+)\s+(#[0-9a-f]{6})/i.exec(t ?? '');
  if (!m || m[2] === 'none' || m[2] === 'hidden') return undefined;
  const pt = enPoints(m[1]) ?? 0;
  const c = m[3].toLowerCase();
  return { t: /double/.test(m[2]) ? 'double' : /dash/.test(m[2]) ? 'dashed' : /dot/.test(m[2]) ? 'dotted' : pt >= 2.2 ? 'thick' : pt >= 1.3 ? 'medium' : 'thin', ...(c === '#000000' ? {} : { c }) };
}

function lireStyle(e: Element): Style {
  const [c, p, t] = [premier(e, 'table-cell-properties'), premier(e, 'paragraph-properties'), premier(e, 'text-properties')];
  const s: Style = {};
  const couleur = (v: string | null) => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v!.toLowerCase() : undefined);
  const g: NonNullable<Style['g']> = {};
  for (const [k, nom] of Object.entries(CÔTÉS) as [keyof typeof CÔTÉS, string][]) { const b = lireBord(attr(c, `border-${nom}`) ?? attr(c, 'border')); if (b) g[k] = b; }
  if (Object.keys(g).length) s.g = g;
  const angle = attrNombre(c, 'rotation-angle');
  const v = attr(c, 'vertical-align');
  const a = attr(p, 'text-align');
  const retrait = enPixels(attr(p, 'margin-left'));
  const poids = attr(t, 'font-weight');
  const police = (attr(t, 'font-name') ?? attr(t, 'font-family'))?.replace(/^'|'$/g, '');
  const taille = attr(t, 'font-size')?.endsWith('pt') ? parseFloat(attr(t, 'font-size')!) : undefined;
  const [fond, encre] = [couleur(attr(c, 'background-color')), couleur(attr(t, 'color'))];
  const souligné = attr(t, 'text-underline-style');
  const barré = attr(t, 'text-line-through-style') ?? attr(t, 'text-line-through-type');
  if (fond) s.f = fond;
  if (v === 'top' || v === 'middle') s.v = v;
  if (attr(c, 'wrap-option') === 'wrap') s.w = true;
  if (angle) s.r = Math.max(-90, Math.min(90, angle > 180 ? angle - 360 : angle));
  if (a && attr(c, 'text-align-source') !== 'value-type') s.a = ({ start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' } as const)[a as 'start'];
  if (retrait && retrait > 4) s.d = Math.max(1, Math.round((retrait * 3) / 40));
  if (poids === 'bold' || Number(poids) >= 600) s.b = true;
  if (attr(t, 'font-style') === 'italic') s.i = true;
  if (souligné && souligné !== 'none') s.u = attr(t, 'text-underline-type') === 'double' ? 'double' : 'simple';
  if (barré && barré !== 'none') s.s = true;
  if (encre && encre !== '#000000') s.c = encre;
  if (police) s.p = police;
  if (taille) s.t = taille;
  return s;
}

/** Le texte d'une cellule : paragraphes, espaces répétées et tabulations. */
function texteDe(e: Element): string {
  const lire = (n: Node): string => {
    if (n.nodeType === 3) return (n.nodeValue ?? '').replace(/[\t\r\n ]+/g, ' ');
    if (n.nodeType !== 1) return '';
    const x = n as Element;
    if (x.localName === 's') return ' '.repeat(attrNombre(x, 'c') ?? 1);
    if (x.localName === 'tab') return '\t';
    if (x.localName === 'line-break') return '\n';
    if (x.localName === 'annotation' || x.localName === 'frame') return '';
    return Array.from(x.childNodes).map(lire).join('');
  };
  return enfants(e, 'p').map(lire).join('\n');
}

/** Découpe « 1,"a,b",f(2,3) » en trois. */
function arguments_(t: string): string[] {
  const l = [''];
  let niveau = 0;
  for (const m of t.match(/"(?:[^"]|"")*"|\[[^\]]*\]|[\s\S]/g) ?? []) {
    if (m === '(' || m === '{') niveau++;
    if (m === ')' || m === '}') niveau--;
    if ((m === ',' || m === ';') && !niveau) l.push('');
    else l[l.length - 1] += m;
  }
  return l.map((x) => x.trim());
}

/** Lit un classeur OpenDocument (.ods, .ots) ou sa version en un seul fichier (.fods). */
export function importerOds(octets: Uint8Array): { doc: SheetDoc; warnings: string[] } {
  const odf = ouvrirOdf(octets, INVALIDE);
  const corps = premier(odf.contenu, 'body', 'spreadsheet');
  if (!corps) throw new FormatError(INVALIDE);
  const manques = new Set<string>();

  // ----- Styles -----
  const racines = [...new Set([odf.styles, odf.contenu])].filter((x): x is Element => !!x);
  const styles = new Map<string, Element>();
  const nombres = new Map<string, Element>();
  const tousLesStyles = racines.flatMap((x) => [...enfants(premier(x, 'styles')), ...enfants(premier(x, 'automatic-styles'))]);
  for (const s of tousLesStyles) {
    const nom = attr(s, 'name') ?? '';
    if (s.localName === 'style') {
      styles.set(`${attr(s, 'family')}/${nom}`, s);
      // Les règles citent un style par le nom montré à l'écran, pas par celui du fichier.
      const montré = attr(s, 'display-name');
      if (montré && !styles.has(`${attr(s, 'family')}/${montré}`)) styles.set(`${attr(s, 'family')}/${montré}`, s);
    }
    else if (/-style$/.test(s.localName) && s.namespaceURI?.includes('datastyle')) nombres.set(nom, s);
  }
  const défaut = tousLesStyles.find((s) => s.localName === 'default-style' && attr(s, 'family') === 'table-cell');
  const base: Style = { ...(défaut ? lireStyle(défaut) : {}), ...(styles.has('table-cell/Default') ? lireStyle(styles.get('table-cell/Default')!) : {}) };
  const doc: SheetDoc = { styles: [{}], feuilles: [], active: 0, ...(base.p && base.p !== POLICE ? { police: base.p } : {}), ...(base.t && base.t !== TAILLE ? { taille: base.t } : {}) };
  const rangs = new Map<string, number>([['{}', 0]]);
  const rangDe = (s: Style): number => { const k = JSON.stringify(s); let r = rangs.get(k); if (r === undefined) rangs.set(k, (r = doc.styles.push(s) - 1)); return r; };
  const complets = new Map<string, Style>();
  const styleDe = (nom: string, profondeur = 0): Style => {
    let s = complets.get(nom);
    if (s) return s;
    const e = styles.get(`table-cell/${nom}`);
    if (!e || nom === 'Default') s = {};
    else {
      const parent = attr(e, 'parent-style-name');
      s = { ...(parent && profondeur < 10 ? styleDe(parent, profondeur + 1) : {}), ...lireStyle(e) };
      const données = nombres.get(attr(e, 'data-style-name') ?? '');
      if (données) { const code = lireFormatOdf(données, (n) => nombres.get(n)); if (code !== 'General') s.n = code; else delete s.n; }
    }
    if (s.p === (base.p ?? POLICE)) delete s.p;
    if (s.t === (base.t ?? TAILLE)) delete s.t;
    complets.set(nom, s);
    return s;
  };
  const rangDuStyle = (nom: string | null): number => (nom ? rangDe(styleDe(nom)) : 0);
  const taille = (famille: 'column' | 'row', nom: string | null) => premier(styles.get(`table-${famille}/${nom ?? ''}`), `table-${famille}-properties`);

  // ----- Conditions des règles et des validations -----
  const enChamp = (t: string, date = false): string => {
    const x = t.trim();
    const texte = /^"([^"]*(?:""?[^"()]+)*)"$/.exec(x);
    if (texte) return texte[1].replace(/""/g, '"');
    if (/^-?[\d.]+(e[+-]?\d+)?$/i.test(x)) return date ? formater(Number(x), 'dd/mm/yyyy').texte : enSaisie(Number(x));
    return depuisOdf(`of:=${x}`);
  };
  /** La formule est écrite pour une cellule de base ; la nôtre part de la première cellule de la zone. */
  const recaler = (t: string, départ: string | null, zone: Range): string => { const b = départ ? lireAdresseOdf(départ)?.zone : null; return b && t.startsWith('=') ? shiftReferences(t, zone.r1 - b.r1, zone.c1 - b.c1) : t; };
  const comparer = (t: string): { op: Comparaison; a: string } | null => { const m = /^(<=|>=|!=|<>|<|>|=)\s*([\s\S]+)$/.exec(t); return m ? { op: (m[1] === '!=' ? '<>' : m[1]) as Comparaison, a: m[2] } : null; };
  const mettre = (s: Style): { style?: Style } => (Object.keys(s).length ? { style: s } : {});

  function règleDe(condition: string, zone: string, première: Range, style: Style, départ: string | null): RègleDeFormat | null {
    const f = (t: string) => recaler(enChamp(t), départ, première);
    const c = condition.trim().replace(/^(?:of:)?cell-content\(\)\s*/, '').replace(/^cell-content-is-(?=(not-)?between)/, '');
    const appel = /^([\w-]+)\(([\s\S]*)\)$/.exec(c);
    const fin = mettre(style);
    if (appel) {
      const [nom, l] = [appel[1], arguments_(appel[2])];
      const texte = { 'contains-text': 'contient', 'not-contains-text': 'sans', 'begins-with': 'debut', 'ends-with': 'fin' }[nom] as RègleDeFormat['op'];
      if (texte) return { zone, type: 'texte', op: texte, a: /^\s*"[\s\S]*"\s*$/.test(appel[2]) ? appel[2].trim().slice(1, -1).replace(/""/g, '"') : f(appel[2]), ...fin };
      if (nom === 'between' || nom === 'not-between') return { zone, type: 'valeur', op: nom === 'between' ? 'entre' : 'horsde', a: f(l[0]), b: f(l[1] ?? '0'), ...fin };
      if (nom === 'formula-is' || nom === 'is-true-formula') { const t = f(appel[2]); return { zone, type: 'formule', a: t.startsWith('=') ? t : `=${t}`, ...fin }; }
      const rang = /^(top|bottom)-(elements|percent)$/.exec(nom);
      if (rang) return { zone, type: 'rang', op: rang[1] === 'top' ? 'haut' : 'bas', n: Number(l[0]) || 10, ...(rang[2] === 'percent' ? { pct: true as const } : {}), ...fin };
    }
    if (c === 'duplicate') return { zone, type: 'doublons', ...fin };
    if (c === 'unique') return { zone, type: 'uniques', ...fin };
    if (/^(above|below)(-equal)?-average$/.test(c)) return { zone, type: 'moyenne', op: c.startsWith('above') ? 'dessus' : 'dessous', ...fin };
    const x = comparer(c);
    if (!x) return null;
    if (x.a.trim() === '""') return { zone, type: x.op === '<>' ? 'nonvide' : 'vide', ...fin };
    return { zone, type: 'valeur', op: x.op, a: f(x.a), ...fin };
  }

  function règlesCalc(t: Element): RègleDeFormat[] {
    const borne = (x: Element | undefined, couleur = false): Borne => {
      const type = attr(x, 'type') ?? '';
      const t1: Borne['t'] = /minimum/.test(type) ? 'min' : /maximum/.test(type) ? 'max' : type === 'percent' ? 'pct' : type === 'percentile' ? 'centile' : 'num';
      return { t: t1, ...(t1 === 'min' || t1 === 'max' ? {} : { v: attrNombre(x, 'value') ?? 0 }), ...(couleur ? { c: (attr(x, 'color') ?? '#ffffff').toLowerCase() } : {}) };
    };
    return enfants(premier(t, 'conditional-formats'), 'conditional-format').flatMap((e): RègleDeFormat[] => {
      const zones = lireAdressesOdf(attr(e, 'target-range-address'));
      if (!zones.length) return [];
      const zone = zones.map((z) => écrireZone(z.zone)).join(' ');
      return enfants(e).flatMap((x): RègleDeFormat[] => {
        const nom = x.localName;
        if (nom === 'condition') return [règleDe(attr(x, 'value') ?? '', zone, zones[0].zone, styleDe(attr(x, 'apply-style-name') ?? ''), attr(x, 'base-cell-address'))].flatMap((g) => g ?? []);
        if (nom === 'date-is') return [{ zone, type: 'date', op: ({ yesterday: 'hier', tomorrow: 'demain', 'this-week': 'semaine', 'this-month': 'mois' } as const)[attr(x, 'date') as 'yesterday'] ?? 'aujourdhui', ...mettre(styleDe(attr(x, 'style') ?? '')) }];
        if (nom === 'color-scale') return [{ zone, type: 'echelle', bornes: enfants(x).map((b) => borne(b, true)) }];
        if (nom === 'data-bar') { const [a, b] = enfants(x); return [{ zone, type: 'barres', bornes: [borne(a), borne(b)], couleur: (attr(x, 'positive-color') ?? '#5b9bd5').toLowerCase() }]; }
        if (nom === 'icon-set') {
          const type = attr(x, 'icon-set-type') ?? '';
          const l = enfants(x);
          return [{ zone, type: 'icones', jeu: /Traffic|Signs/.test(type) ? 'feux' : /Symbols|Flags/.test(type) ? 'signes' : /Star|Rating/.test(type) ? 'etoiles' : 'fleches', bornes: [borne(l[1]), borne(l[l.length - 1])] }];
        }
        return [];
      });
    });
  }

  const validations = new Map(enfants(premier(corps, 'content-validations'), 'content-validation').map((v): [string, Element] => [attr(v, 'name') ?? '', v]));
  function validationDe(e: Element, zones: Range[]): Validation | null {
    const brut = (attr(e, 'condition') ?? '').replace(/^\w+:/, '');
    const texte = (n: string) => texteDe(premier(e, n) ?? e).trim();
    const commun = { zone: zones.map(écrireZone).join(' '), ...(premier(e, 'help-message') && texte('help-message') ? { aide: texte('help-message') } : {}), ...(premier(e, 'error-message') && texte('error-message') ? { erreur: texte('error-message') } : {}), ...(/warning|information/.test(attr(premier(e, 'error-message'), 'message-type') ?? '') || attr(premier(e, 'error-message'), 'display') === 'false' ? { souple: true as const } : {}) };
    const f = (t: string, date = false) => recaler(enChamp(t, date), attr(e, 'base-cell-address'), zones[0]);
    const liste = /^cell-content-is-in-list\(([\s\S]*)\)$/.exec(brut);
    if (liste) {
      const l = arguments_(liste[1]);
      if (l.length === 1 && !l[0].startsWith('"')) return { ...commun, type: 'liste', a: f(l[0]) };
      const choix = l.map((x) => enChamp(x));
      return /^(VRAI;FAUX|TRUE;FALSE)$/i.test(choix.join(';')) ? { ...commun, type: 'case' } : { ...commun, type: 'liste', a: choix.join(';') };
    }
    const formule = /^is-true-formula\(([\s\S]*)\)$/.exec(brut);
    if (formule) return { ...commun, type: 'formule', a: f(formule[1]) };
    const type: Validation['type'] = /whole-number/.test(brut) ? 'entier' : /is-date/.test(brut) ? 'date' : /text-length/.test(brut) ? 'texte' : 'nombre';
    const entre = /-is-(not-)?between\(([\s\S]*)\)$/.exec(brut);
    if (entre) { const [a, b = '0'] = arguments_(entre[2]); return { ...commun, type, op: entre[1] ? 'horsde' : 'entre', a: f(a, type === 'date'), b: f(b, type === 'date') }; }
    const x = comparer(brut.replace(/^[\s\S]*(?:cell-content|cell-content-text-length)\(\)\s*(?=[<>=!])/, ''));
    return x ? { ...commun, type, op: x.op, a: f(x.a, type === 'date') } : null;
  }

  // ----- Feuilles -----
  const formules: FormuleLue[] = [];
  const tables = enfants(corps, 'table');
  const nomRéel = new Map<string, string>();
  const noms: string[] = [];
  for (const t of tables) { const brut = attr(t, 'name') ?? `Feuille ${noms.length + 1}`; const n = nomLibre(brut, noms); noms.push(n); nomRéel.set(brut, n); }
  tables.forEach((t, i) => { doc.feuilles.push(lireFeuille(t, i, noms[i])); });
  if (!doc.feuilles.length) throw new FormatError(INVALIDE);

  function lireFeuille(t: Element, rang: number, nom: string): FeuilleDoc {
    const f: FeuilleDoc = { nom, cellules: {} };
    const formats: Record<string, number> = {};
    const lignes: Record<string, InfosDeLigne> = {};
    const colonnes: Record<string, InfosDeColonne> = {};
    const notes: NonNullable<FeuilleDoc['notes']> = {};
    const liens: Record<string, string> = {};
    const fusions: string[] = [];
    const cadres: { e: Element; r: number; c: number }[] = [];
    const matrices: { zone: Range; valeurs: [string, Contenu][] }[] = [];

    // Colonnes : la largeur la plus répandue devient celle de la feuille.
    const déplier = (e: Element, genre: 'column' | 'row'): Element[] => enfants(e).flatMap((x) => (x.localName === `table-${genre}` ? [x] : new RegExp(`^table-(header-${genre}s|${genre}s|${genre}-group)$`).test(x.localName) ? déplier(x, genre) : []));
    const cs = déplier(t, 'column').map((e) => ({ l: Math.round(enPixels(attr(taille('column', attr(e, 'style-name')), 'column-width')) ?? 90), n: attrNombre(e, 'number-columns-repeated') ?? 1, s: rangDuStyle(attr(e, 'default-cell-style-name')), m: /collapse|filter/.test(attr(e, 'visibility') ?? '') }));
    const fréquence = (l: { v: number; n: number }[]): number | undefined => { const m = new Map<number, number>(); for (const x of l) m.set(x.v, (m.get(x.v) ?? 0) + x.n); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };
    f.largeurDefaut = fréquence(cs.map((x) => ({ v: x.l, n: x.n }))) ?? 90;
    let c0 = 0;
    for (const x of cs) {
      const infos: InfosDeColonne = { ...(x.l !== f.largeurDefaut ? { l: Math.max(8, x.l) } : {}), ...(x.s ? { s: x.s } : {}), ...(x.m ? { m: true as const } : {}) };
      // Un style posé jusqu'au bout de la feuille ne vaut que pour les premières colonnes.
      if (Object.keys(infos).length) for (let k = c0; k < Math.min(MAX_COLS, c0 + x.n, x.n > 500 ? c0 + 100 : Infinity); k++) colonnes[k] = infos;
      c0 += x.n;
    }

    const rs = déplier(t, 'row');
    const hauteurDe = (e: Element) => Math.round(enPixels(attr(taille('row', attr(e, 'style-name')), 'row-height')) ?? 21);
    f.hauteurDefaut = fréquence(rs.map((e) => ({ v: hauteurDe(e), n: attrNombre(e, 'number-rows-repeated') ?? 1 }))) ?? 21;
    const zonesDe = new Map<string, Range[]>();
    /** Range une zone, en la collant à la précédente quand elle la prolonge vers le bas. */
    const étendre = (k: string, z: Range) => {
      const l = zonesDe.get(k) ?? [];
      const avant = l.find((x) => x.c1 === z.c1 && x.c2 === z.c2 && x.r2 + 1 === z.r1);
      if (avant) avant.r2 = z.r2; else l.push(z);
      zonesDe.set(k, l);
    };
    const avecCartes = (n: string | null): boolean => !!n && enfants(styles.get(`table-cell/${n}`), 'map').length > 0;
    const enteteDebut = rs.find((e) => e.parentElement?.localName === 'table-header-rows');
    let répétées: [number, number] | null = null;
    let r = 0;
    for (const e of rs) {
      const n = attrNombre(e, 'number-rows-repeated') ?? 1;
      if (r >= MAX_ROWS) break;
      if (enteteDebut && e.parentElement?.localName === 'table-header-rows') répétées = [répétées?.[0] ?? r, r + n - 1];
      const visible = attr(e, 'visibility');
      const h = hauteurDe(e);
      const fixe = attr(taille('row', attr(e, 'style-name')), 'use-optimal-row-height') === 'false' && h !== f.hauteurDefaut;
      const infos: InfosDeLigne = { ...(fixe ? { h: Math.max(4, h) } : {}), ...(visible === 'filter' ? { f: true as const } : visible === 'collapse' ? { m: true as const } : {}) };
      const parLigne = attr(e, 'default-cell-style-name');
      if (parLigne && rangDuStyle(parLigne)) infos.s = rangDuStyle(parLigne);
      const cellules = enfants(e).filter((x) => x.localName === 'table-cell' || x.localName === 'covered-table-cell');
      const pleine = cellules.some((x) => x.childElementCount > 0 || attr(x, 'formula') !== null || attr(x, 'value-type') !== null);
      const copies = Math.min(n, MAX_ROWS - r, pleine ? 5000 : n > 1000 ? 0 : n);
      let c = 0;
      for (const x of cellules) {
        const m = Math.min(attrNombre(x, 'number-columns-repeated') ?? 1, MAX_COLS - c);
        const style = attr(x, 'style-name');
        const s = rangDuStyle(style);
        const validation = attr(x, 'content-validation-name');
        if (validation) étendre(`v/${validation}`, { r1: r, c1: c, r2: Math.min(MAX_ROWS, r + n) - 1, c2: c + m - 1 });
        if (avecCartes(style)) étendre(`s/${style}`, { r1: r, c1: c, r2: Math.min(MAX_ROWS, r + n) - 1, c2: c + m - 1 });
        if (style && m > 500 && s) infos.s = s;
        const vide = !x.childElementCount && ['formula', 'value-type', 'number-columns-spanned', 'number-rows-spanned'].every((n1) => attr(x, n1) === null);
        if (vide && (!style || m > 500)) { c += m; continue; }
        for (let copie = 0; copie < copies; copie++) for (let k = 0; k < m; k++) lireCellule(x, r + copie, c + k, s, !!style);
        c += m;
      }
      if (Object.keys(infos).length) for (let copie = 0; copie < Math.min(n, 1000); copie++) lignes[r + copie] = infos;
      r += n;
    }

    function lireCellule(x: Element, ligne: number, c: number, s: number, stylée: boolean): void {
      const a = address(ligne, c);
      const hérité = colonnes[c]?.s ?? 0;
      if (stylée && s !== hérité) formats[a] = s;
      let code = doc.styles[stylée ? s : hérité]?.n;
      const imposer = (n: string) => { if (!code || code === 'General') { code = n; formats[a] = rangDe({ ...doc.styles[stylée ? s : hérité], n }); } };
      const [large, haut] = [attrNombre(x, 'number-columns-spanned') ?? 1, attrNombre(x, 'number-rows-spanned') ?? 1];
      if (large > 1 || haut > 1) fusions.push(écrireZone({ r1: ligne, c1: c, r2: ligne + haut - 1, c2: c + large - 1 }));
      const type = attr(x, 'value-type');
      const texte = texteDe(x);
      let v: Contenu | undefined;
      if (type === 'float' || type === 'percentage' || type === 'currency') { v = Number(attr(x, 'value')); if (!Number.isFinite(v)) v = texte; if (type === 'percentage') imposer('0.00%'); if (type === 'currency' && attr(x, 'currency') === 'EUR') imposer('#,##0.00 "€"'); }
      else if (type === 'boolean') v = attr(x, 'boolean-value') === 'true';
      else if (type === 'date') {
        const d = /^(-?\d+)-(\d+)-(\d+)(?:T(\d+):(\d+):([\d.]+))?/.exec(attr(x, 'date-value') ?? '');
        v = d ? numéroDeDate(Number(d[1]), Number(d[2]), Number(d[3]), Number(d[4] ?? 0), Number(d[5] ?? 0), Number(d[6] ?? 0)) : texte;
        if (!estFormatDeDate(code)) imposer(d?.[4] ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy');
      } else if (type === 'time') {
        const d = /^(-?)P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.,]+)S)?$/.exec(attr(x, 'time-value') ?? '');
        v = d ? ((d[1] ? -1 : 1) * (Number(d[2] ?? 0) * 86400 + Number(d[3] ?? 0) * 3600 + Number(d[4] ?? 0) * 60 + Number((d[5] ?? '0').replace(',', '.')))) / 86400 : texte;
        if (!estFormatDeDate(code)) imposer('hh:mm:ss');
      } else if (type === 'string' || texte) v = texte || attr(x, 'string-value') || undefined;
      const formule = attr(x, 'formula');
      const [ml, mh] = [attrNombre(x, 'number-matrix-columns-spanned'), attrNombre(x, 'number-matrix-rows-spanned')];
      const dedans = matrices.find((m) => contient(m.zone, ligne, c));
      if (formule) {
        f.cellules[a] = depuisOdf(formule);
        const erreur = typeof v === 'string' && attr(x, 'value-type') === 'string' && /^(#|Err:|Erreur\s?:)/.test(v) ? '#VALEUR!' : v;
        let matrice: { zone: Range; valeurs: [string, Contenu][] } | undefined;
        if (ml && mh && ml * mh > 1) { matrice = { zone: { r1: ligne, c1: c, r2: ligne + mh - 1, c2: c + ml - 1 }, valeurs: [] }; matrices.push(matrice); }
        formules.push({ f: rang, a, v: erreur ?? '', ...(ml ? { dynamique: true } : {}), ...(matrice ? { matrice } : {}) });
      } else if (v !== undefined && v !== '') {
        const net = typeof v === 'string' && v.startsWith('=') ? `'${v}` : v;
        if (dedans) dedans.valeurs.push([a, net]);
        else f.cellules[a] = net;
        const l = x.getElementsByTagNameNS('*', 'a')[0];
        const adresse = attr(l, 'href');
        if (adresse?.startsWith('#')) { const y = lireAdresseOdf(adresse.slice(1)); if (y) liens[a] = `#${y.feuille ? écrireRéférence(nomRéel.get(y.feuille) ?? y.feuille, y.zone) : écrireZone(y.zone)}`; } else if (adresse && /^(https?|mailto|ftp|file|tel):/i.test(adresse)) liens[a] = adresse;
      }
      for (const y of enfants(x)) {
        if (y.localName === 'annotation') { const t1 = texteDe(y).trim(); if (t1) notes[a] = { auteur: premier(y, 'creator')?.textContent ?? '', texte: t1 }; } else if (y.localName !== 'p') cadres.push({ e: y, r: ligne, c });
      }
    }

    // Images, graphiques et zones de texte : dans leur cellule, ou posés sur la feuille.
    const axes = {
      c: new Axe(f.largeurDefaut, new Map(Object.entries(colonnes).flatMap(([k, x]) => (x.m ? [[Number(k), 0]] : x.l ? [[Number(k), x.l]] : []) as [number, number][])), MAX_COLS),
      r: new Axe(f.hauteurDefaut, new Map(Object.entries(lignes).flatMap(([k, x]) => (x.m || x.f ? [[Number(k), 0]] : x.h ? [[Number(k), x.h]] : []) as [number, number][])), MAX_ROWS),
    };
    const objets: Objet[] = [];
    const poser = (e: Element, cellule: { r: number; c: number } | null): void => {
      if (e.localName === 'g') { enfants(e).forEach((x) => poser(x, cellule)); return; }
      const [x, y, l, h] = ['x', 'y', 'width', 'height'].map((k) => enPixels(attr(e, k)));
      if (!l || !h) { if (!['desc', 'title'].includes(e.localName)) manques.add('des dessins et des formes'); return; }
      const [px, py] = [Math.max(0, (cellule ? axes.c.position(cellule.c) : 0) + (x ?? 0)), Math.max(0, (cellule ? axes.r.position(cellule.r) : 0) + (y ?? 0))];
      const [c, ligne] = [axes.c.à(px), axes.r.à(py)];
      const commun = { id: `o${rang}_${objets.length}`, r: ligne, c, dx: Math.round(px - axes.c.position(c)), dy: Math.round(py - axes.r.position(ligne)), l: Math.round(l), h: Math.round(h) };
      const alt = (premier(e, 'desc') ?? premier(e, 'title'))?.textContent?.trim();
      const objet = premier(e, 'object');
      if (objet) {
        const lu = lireGraphiqueOdf(premier(objet, 'document') ?? odf.partie(`${(attr(objet, 'href') ?? '').replace(/^\.\//, '')}/content.xml`));
        if (lu) {
          const { graphique: g, refs } = lu;
          const zone = (t1: string | undefined) => { const z = lireAdressesOdf(t1 ?? '')[0]; const n = z && (z.feuille === null ? nom : nomRéel.get(z.feuille)); return z && n ? écrireRéférence(n, z.zone) : undefined; };
          const series = refs.séries.flatMap((s, i) => { const [valeurs, titre, abscisses] = [zone(s.valeurs), zone(s.nom), zone(s.x)]; const couleur = g.séries[i]?.couleur; return valeurs ? [{ valeurs, ...(titre ? { nom: `=${titre}` } : g.séries[i]?.nom && !/^Série \d+$/.test(g.séries[i].nom) ? { nom: g.séries[i].nom } : {}), ...(abscisses ? { x: abscisses } : {}), ...(couleur && couleur !== couleurDeRang(i) ? { couleur } : {}) }] : []; });
          const catégories = zone(refs.catégories);
          if (series.length) { objets.push({ ...commun, graphique: { type: g.type, ...(g.titre ? { titre: g.titre } : {}), ...(catégories ? { categories: catégories } : {}), series, ...(g.légende ? { legende: g.légende } : {}), ...(g.étiquettes ? { etiquettes: true as const } : {}), ...(g.titreX ? { titreX: g.titreX } : {}), ...(g.titreY ? { titreY: g.titreY } : {}), ...(g.grille === false ? { sansGrille: true as const } : {}), ...(g.min !== undefined ? { min: g.min } : {}), ...(g.max !== undefined ? { max: g.max } : {}) } }); return; }
          if (g.séries.length) { objets.push({ ...commun, image: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(dessinerGraphique(g, commun.l, commun.h))))}`, ...(g.titre ? { alt: g.titre } : {}) }); return; }
        }
      }
      const image = enfants(e, 'image').map((y1) => odf.image(y1)).find(Boolean);
      const texte = [premier(e, 'text-box') ?? e].map(texteDe).join('').trim();
      if (image) objets.push({ ...commun, image, ...(alt ? { alt } : {}) });
      else if (texte) {
        const g = premier(styles.get(`graphic/${attr(e, 'style-name') ?? ''}`), 'graphic-properties');
        const [fond, bord] = [attr(g, 'fill') === 'none' ? null : attr(g, 'fill-color'), attr(g, 'stroke') === 'none' ? null : attr(g, 'stroke-color')];
        objets.push({ ...commun, texte, ...(fond ? { fond: fond.toLowerCase() } : {}), ...(bord ? { bord: bord.toLowerCase() } : {}) });
      } else if (e.localName !== 'desc' && e.localName !== 'title') manques.add('des dessins et des formes');
    };
    for (const e of enfants(premier(t, 'shapes'))) poser(e, null);
    for (const x of cadres) poser(x.e, x);

    let règles = règlesCalc(t);
    if (!règles.length) règles = [...zonesDe].filter(([k]) => k.startsWith('s/')).flatMap(([k, zones]) => enfants(styles.get(`table-cell/${k.slice(2)}`), 'map').flatMap((m) => règleDe(attr(m, 'condition') ?? '', zones.map(écrireZone).join(' '), zones[0], styleDe(attr(m, 'apply-style-name') ?? ''), attr(m, 'base-cell-address')) ?? []));
    const contrôles = [...validations].flatMap(([k, e]) => { const zones = zonesDe.get(`v/${k}`); return (zones && validationDe(e, zones)) ?? []; });

    const style = premier(styles.get(`table/${attr(t, 'style-name') ?? ''}`), 'table-properties');
    if (attr(style, 'display') === 'false') f.cachee = true;
    const onglet = attr(style, 'tab-color');
    if (onglet && onglet !== 'transparent') f.couleur = onglet.toLowerCase();
    if (Object.keys(formats).length) f.formats = formats;
    if (Object.keys(colonnes).length) f.colonnes = colonnes;
    if (Object.keys(lignes).length) f.lignes = lignes;
    if (Object.keys(notes).length) f.notes = notes;
    if (Object.keys(liens).length) f.liens = liens;
    if (fusions.length) f.fusions = fusions;
    if (objets.length) f.objets = objets;
    if (règles.length) f.regles = règles;
    if (contrôles.length) f.validations = contrôles;
    const impression = lireImpression(attr(styles.get(`table/${attr(t, 'style-name') ?? ''}`), 'master-page-name'));
    const zones = lireAdressesOdf(attr(t, 'print-ranges')).map((z) => écrireZone(z.zone)).join(' ');
    const habituelle = !impression || JSON.stringify(impression) === JSON.stringify(impressionParDéfaut());
    if (!habituelle || zones || répétées) f.impression = { ...(impression ?? impressionParDéfaut()), ...(zones ? { zone: zones } : {}), ...(répétées ? { repeter: `${répétées[0] + 1}:${répétées[1] + 1}` } : {}) };
    return f;
  }

  function lireImpression(maîtresse: string | null): Impression | null {
    const page = racines.flatMap((x) => enfants(premier(x, 'master-styles'), 'master-page')).find((m) => attr(m, 'name') === maîtresse);
    const mise = page && tousLesStyles.find((s) => s.localName === 'page-layout' && attr(s, 'name') === attr(page, 'page-layout-name'));
    const p = premier(mise, 'page-layout-properties');
    if (!p) return null;
    const mm = (n: string, sinon: number) => { const v = enPixels(attr(p, n)); return v === undefined ? sinon : Math.round((v * 254) / 96) / 10; };
    const [l, h] = [mm('page-width', 210), mm('page-height', 297)];
    const d = impressionParDéfaut();
    const imprimer = attr(p, 'print') ?? '';
    const lireNœud = (n: Node): string => (n.nodeType !== 1 ? (n.nodeValue ?? '') : CHAMPS[(n as Element).localName] ?? Array.from(n.childNodes).map(lireNœud).join(''));
    const texte = (e: Element | undefined): string => enfants(e, 'p').map(lireNœud).join(' ').trim();
    // Ici la marge comprend la bande d'en-tête, comme dans Excel ; dans ce format elles s'ajoutent.
    const bandeau = (n: 'header' | 'footer'): number => { const b = premier(page, n); const h1 = premier(mise, `${n}-style`, 'header-footer-properties'); return b && attr(b, 'display') !== 'false' ? (((enPixels(attr(h1, 'height')) ?? enPixels(attr(h1, 'min-height')) ?? 0) * 25.4) / 96) : 0; };
    const arrondi = (v: number) => Math.round(v * 10) / 10;
    const bande = (n: 'header' | 'footer'): Bande => {
      const e = premier(page, n);
      if (!e || attr(e, 'display') === 'false') return bandeVide();
      const régions = ['region-left', 'region-center', 'region-right'].map((x) => premier(e, x));
      return régions.some(Boolean) ? { gauche: texte(régions[0]), centre: texte(régions[1]), droite: texte(régions[2]) } : { gauche: '', centre: texte(e), droite: '' };
    };
    const [sx, sy, pages] = [attr(p, 'scale-to-X'), attr(p, 'scale-to-Y'), attr(p, 'scale-to-pages')];
    return {
      ...d,
      papier: PAPIERS.find((x) => Math.abs(x.largeur - Math.min(l, h)) < 3 && Math.abs(x.hauteur - Math.max(l, h)) < 3)?.id ?? 'a4',
      paysage: attr(p, 'print-orientation') === 'landscape' || l > h,
      marges: { haut: arrondi(mm('margin-top', mm('margin', d.marges.haut)) + bandeau('header')), droite: mm('margin-right', mm('margin', d.marges.droite)), bas: arrondi(mm('margin-bottom', mm('margin', d.marges.bas)) + bandeau('footer')), gauche: mm('margin-left', mm('margin', d.marges.gauche)) },
      ajuster: sx === '1' && (sy === '0' || sy === null) ? 'largeur' : (sx === '1' && sy === '1') || pages === '1' ? 'page' : null,
      echelle: parseInt(attr(p, 'scale-to') ?? '100', 10) || 100, quadrillage: /\bgrid\b/.test(imprimer), entetes: /\bheaders\b/.test(imprimer), centrer: /horizontal|both/.test(attr(p, 'table-centering') ?? ''),
      entete: bande('header'), pied: bande('footer'),
    };
  }

  // ----- Noms, filtres, vue -----
  const déclarés: Nom[] = [];
  for (const e of [corps, ...tables].flatMap((x) => enfants(premier(x, 'named-expressions')))) {
    const n = attr(e, 'name') ?? '';
    const z = lireAdressesOdf(attr(e, 'cell-range-address'))[0];
    const ref = z?.feuille ? écrireRéférence(nomRéel.get(z.feuille) ?? z.feuille, z.zone, true) : attr(e, 'expression') ? depuisOdf(attr(e, 'expression')!).slice(1) : '';
    if (n && ref && !/^(Excel_BuiltIn|_xlnm|__Anonymous)/.test(n) && !déclarés.some((x) => x.nom === n)) déclarés.push({ nom: n, ref });
  }
  if (déclarés.length) doc.noms = déclarés;
  for (const e of enfants(premier(corps, 'database-ranges'), 'database-range')) {
    const z = lireAdressesOdf(attr(e, 'target-range-address'))[0];
    const f = z && doc.feuilles.find((x) => x.nom === nomRéel.get(z.feuille ?? ''));
    if (!f || f.filtre || (!vrai(e, 'display-filter-buttons') && !premier(e, 'filter'))) continue;
    const colonnes: Filtre['colonnes'] = {};
    for (const x of descendants(premier(e, 'filter'), 'filter-condition')) {
      const [k, op, v] = [attr(x, 'field-number') ?? '0', attr(x, 'operator') ?? '=', attr(x, 'value') ?? ''];
      const valeurs = enfants(x, 'filter-set-item').map((y) => attr(y, 'value') ?? '');
      const deux = colonnes[k]?.cond;
      const déjà = colonnes[k]?.valeurs;
      if (déjà && (op === '=' || op === 'empty')) déjà.push(op === 'empty' ? '' : v);
      else if (valeurs.length) colonnes[k] = { valeurs };
      else if (deux && deux.op === '>=' && op === '<=') colonnes[k] = { cond: { op: 'entre', a: deux.a, b: enSaisie(Number(v)) } };
      else if (deux && deux.op === '<' && op === '>') colonnes[k] = { cond: { op: 'horsde', a: deux.a, b: enSaisie(Number(v)) } };
      else if (op === '=') colonnes[k] = { valeurs: [v] };
      else {
        const nôtre = ({ contains: 'contient', '!contains': 'sans', begins: 'debut', ends: 'fin', empty: 'vide', '!empty': 'nonvide', '!=': '<>' } as Record<string, ConditionDeFiltre['op']>)[op] ?? (/^[<>]=?$/.test(op) ? (op as Comparaison) : null);
        if (nôtre) colonnes[k] = { cond: { op: nôtre, ...(v ? { a: Number.isFinite(Number(v)) ? enSaisie(Number(v)) : v } : {}) } };
      }
    }
    f.filtre = { zone: écrireZone(z!.zone), colonnes };
  }
  const réglages = odf.partie('settings.xml') ?? odf.contenu;
  const lire = (e: Element | undefined, n: string) => enfants(e, 'config-item').find((x) => attr(x, 'name') === n)?.textContent ?? null;
  for (const e of descendants(réglages, 'config-item-map-named').filter((x) => attr(x, 'name') === 'Tables').flatMap((x) => enfants(x))) {
    const f = doc.feuilles.find((x) => x.nom === nomRéel.get(attr(e, 'name') ?? ''));
    if (!f) continue;
    const figer = { l: lire(e, 'VerticalSplitMode') === '2' ? Number(lire(e, 'VerticalSplitPosition')) : 0, c: lire(e, 'HorizontalSplitMode') === '2' ? Number(lire(e, 'HorizontalSplitPosition')) : 0 };
    if (figer.l || figer.c) f.figer = figer;
    if (lire(e, 'ShowGrid') === 'false') f.sansQuadrillage = true;
    const zoom = Number(lire(e, 'ZoomValue'));
    if (zoom && zoom !== 100) f.zoom = Math.max(10, Math.min(400, zoom));
  }
  const active = descendants(réglages, 'config-item').find((x) => attr(x, 'name') === 'ActiveTable')?.textContent;
  doc.active = Math.max(0, doc.feuilles.findIndex((f) => f.nom === nomRéel.get(active ?? '')));
  if (doc.feuilles[doc.active].cachee) doc.active = Math.max(0, doc.feuilles.findIndex((f) => !f.cachee));

  vérifierCalculs(doc, formules);
  return { doc, warnings: manques.size ? [`Ce fichier contient des éléments que Text to One ne reprend pas : ${[...manques].join(', ')}.`] : [] };
}
const CHAMPS: Record<string, string> = { s: ' ', tab: ' ', 'page-number': '{page}', 'page-count': '{pages}', date: '{date}', time: '{heure}', title: '{titre}', 'file-name': '{titre}', 'sheet-name': '{feuille}' };
