import { DetailedCellError, HyperFormula, type RawCellContent } from 'hyperformula';
import { fonctionsConnues, installerFonctions, suivre } from './fonctions';
import { bornerZones, décalerZone, fonctionsDe, estRéécrite, mettreAuPropre, nomPourMoteur, pourMoteur, références, shiftReferences, transformerRéférences } from './formula';
import {
  DEFAULT_COL_WIDTH, MAX_COLS, MAX_ROWS, POLICE, TAILLE, address, contient, emptySheet, feuilleVide, lireZone, lireZones, nomLibre, parseAddress, seCroisent, uneSeule, écrireZone,
  type Bord, type Contenu, type Côté, type FeuilleDoc, type Filtre, type Impression, type InfosDeColonne, type InfosDeLigne, type MediaCell, type Nom, type Objet, type Range, type RègleDeFormat, type SheetDoc, type Style, type Validation,
} from './model';
import { enSaisie, estFormatDeDate, formater, interpréter } from './nombres';

/** Formules et nombres à la française : « =SOMME(A1;B1) », « 12,5 ». La licence est celle des logiciels libres (GPL). */
const CONFIGURATION = {
  licenseKey: 'gpl-v3', language: 'frFR', functionArgSeparator: ';', decimalSeparator: ',', arrayColumnSeparator: ';', arrayRowSeparator: '|', maxRows: MAX_ROWS, maxColumns: MAX_COLS,
  useArrayArithmetic: true, accentSensitive: true, localeLang: 'fr', evaluateNullToZero: true,
} as const;
/** VRAI et FAUX s'écrivent sans parenthèses, comme dans Excel. */
const PASSE = 'TTO_PASSE';
const LOGIQUES = [{ name: 'VRAI', expression: '=VRAI()' }, { name: 'FAUX', expression: '=FAUX()' }, { name: PASSE, expression: '=0' }];
const HISTORIQUE_MAX = 100;

export type CellValue = number | string | boolean | null | { error: string };
export interface Note { auteur: string; texte: string }

/** Une feuille ouverte. Ses tables sont copiées avant d'être changées quand l'historique s'en sert encore. */
export interface Feuille {
  id: number;
  nom: string;
  cellules: Map<number, Contenu>;
  formats: Map<number, number>;
  /** Résultats gardés du fichier, pour les formules qu'on ne sait pas calculer. */
  figées: Map<number, Contenu>;
  colonnes: Readonly<Record<number, InfosDeColonne>>;
  lignes: Readonly<Record<number, InfosDeLigne>>;
  fusions: readonly Range[];
  figer?: { l: number; c: number };
  largeurDefaut?: number;
  hauteurDefaut?: number;
  sansQuadrillage?: true;
  couleur?: string;
  cachee?: true;
  zoom?: number;
  filtre?: Filtre;
  regles: readonly RègleDeFormat[];
  validations: readonly Validation[];
  notes: Map<number, Note>;
  liens: Map<number, string>;
  objets: readonly Objet[];
  media: Map<number, MediaCell>;
  impression?: Impression;
}
type Table = 'cellules' | 'formats' | 'figées' | 'notes' | 'liens' | 'media';
const TABLES: Table[] = ['cellules', 'formats', 'figées', 'notes', 'liens', 'media'];

interface Instantané { feuilles: Feuille[]; active: number; noms: readonly Nom[] }

export const clé = (r: number, c: number): number => r * MAX_COLS + c;
export const ligneDe = (k: number): number => Math.floor(k / MAX_COLS);
export const colonneDe = (k: number): number => k % MAX_COLS;
export const estFormule = (v: Contenu | undefined): v is `=${string}` => typeof v === 'string' && v.length > 1 && v.startsWith('=');
/** Le texte que contient une cellule (« '=ceci » est du texte qui commence par « = »). */
const texteNu = (v: string): string => (v.startsWith("'=") ? v.slice(1) : v);
const opposé: Record<Côté, Côté> = { h: 'b', b: 'h', g: 'd', d: 'g' };
export type Bordures = 'toutes' | 'exterieur' | 'interieur' | 'horizontales' | 'verticales' | 'haut' | 'bas' | 'gauche' | 'droite' | 'aucune';

/** Un style sans valeurs vides, prêt à être comparé. */
export function propre(s: Style): Style {
  const n: Record<string, unknown> = {};
  for (const k of Object.keys(s).sort()) {
    const v = s[k as keyof Style] as unknown;
    if (v === undefined || v === false || v === '' || v === null || (k === 'n' && v === 'General') || (k === 'r' && !v) || (k === 'd' && !v)) continue;
    if (k === 'g') {
      const g: Record<string, Bord> = {};
      for (const côté of ['h', 'd', 'b', 'g'] as const) if (s.g?.[côté]) g[côté] = s.g[côté]!;
      if (Object.keys(g).length) n.g = g;
    } else n[k] = v;
  }
  return n as Style;
}

/** Le classeur ouvert : contenu, calculs, styles, structure et historique « annuler ». */
export class Classeur {
  feuilles: Feuille[] = [];
  active = 0;
  /** Police et taille des cellules qui n'en choisissent pas. */
  police = POLICE;
  taille = TAILLE;
  noms: readonly Nom[] = [];
  readonly styles: Style[] = [{}];
  /** Change à chaque modification : les vues savent ainsi quand se redessiner. */
  version = 0;
  private rangs = new Map<string, number>([['{}', 0]]);
  private hf!: HyperFormula;
  private gelés = new WeakSet<object>();
  private historique: Instantané[] = [];
  private position = -1;
  private prochainId = 1;
  private libérée = false;
  private suivi!: ReturnType<typeof suivre>;
  private passe = 0;
  /** Où s'arrêtent, pour le moteur, les zones démesurées ; toujours au-delà du contenu. */
  private limite = { r: 0, c: 0 };
  private débordé = false;
  private étendues = new WeakMap<Feuille, { version: number; r: number; c: number }>();
  private index = new WeakMap<readonly Range[], Map<number, Range[]>>();

  constructor(doc: SheetDoc = emptySheet()) {
    installerFonctions();
    this.charger(doc);
  }

  /** La feuille affichée. */
  get f(): Feuille {
    return this.feuilles[this.active];
  }

  // ---------- Ouverture et enregistrement ----------

  /** Remplace tout le classeur ; l'historique repart de zéro. */
  charger(doc: SheetDoc): void {
    this.police = doc.police ?? POLICE;
    this.taille = doc.taille ?? TAILLE;
    this.styles.length = 1;
    this.rangs = new Map([['{}', 0]]);
    const rangs = doc.styles.map((s) => this.rang(s));
    this.feuilles = (doc.feuilles.length ? doc.feuilles : [feuilleVide()]).map((f) => this.lireFeuille(f, rangs));
    this.active = Math.max(0, Math.min(doc.active, this.feuilles.length - 1));
    if (this.f.cachee) this.active = Math.max(0, this.feuilles.findIndex((f) => !f.cachee));
    this.noms = doc.noms ?? [];
    this.reconstruire();
    this.historique = [];
    this.position = -1;
    this.valider();
  }

  private lireFeuille(d: FeuilleDoc, rangs: number[]): Feuille {
    const table = <V,>(source: Record<string, V> | undefined, garder: (v: V) => V | undefined = (v) => v): Map<number, V> => {
      const m = new Map<number, V>();
      for (const adresse in source) {
        const a = parseAddress(adresse);
        const v = garder(source[adresse]);
        if (a && v !== undefined) m.set(clé(a.r, a.c), v);
      }
      return m;
    };
    const style = <V extends { s?: number }>(source: Record<string, V> | undefined): Record<number, V> =>
      Object.fromEntries(Object.entries(source ?? {}).map(([k, v]) => [k, v.s === undefined ? v : { ...v, s: rangs[v.s] ?? 0 }]));
    return {
      id: this.prochainId++,
      nom: d.nom,
      cellules: table(d.cellules, (v) => (v === '' ? undefined : v)),
      // Un style vide compte : il efface celui de la ligne ou de la colonne.
      formats: table(d.formats, (v) => rangs[v] ?? 0),
      figées: table(d.resultats),
      colonnes: style(d.colonnes),
      lignes: style(d.lignes),
      fusions: (d.fusions ?? []).flatMap((z) => lireZone(z) ?? []),
      regles: d.regles ?? [],
      validations: d.validations ?? [],
      notes: table(d.notes),
      liens: table(d.liens),
      objets: d.objets ?? [],
      media: table(d.media),
      ...(d.figer ? { figer: d.figer } : {}),
      ...(d.largeurDefaut ? { largeurDefaut: d.largeurDefaut } : {}),
      ...(d.hauteurDefaut ? { hauteurDefaut: d.hauteurDefaut } : {}),
      ...(d.sansQuadrillage ? { sansQuadrillage: true } : {}),
      ...(d.couleur ? { couleur: d.couleur } : {}),
      ...(d.cachee ? { cachee: true } : {}),
      ...(d.zoom ? { zoom: d.zoom } : {}),
      ...(d.filtre ? { filtre: d.filtre } : {}),
      ...(d.impression ? { impression: d.impression } : {}),
    };
  }

  versDoc(): SheetDoc {
    // Seuls les styles encore utilisés sont écrits.
    const utilisés = new Map<number, number>([[0, 0]]);
    const styles: Style[] = [{}];
    const écrit = (r: number): number => {
      let n = utilisés.get(r);
      if (n === undefined) {
        n = styles.push(this.styles[r]) - 1;
        utilisés.set(r, n);
      }
      return n;
    };
    const table = <V,>(m: Map<number, V>): Record<string, V> => {
      const o: Record<string, V> = {};
      for (const [k, v] of m) o[address(ligneDe(k), colonneDe(k))] = v;
      return o;
    };
    const infos = <V extends { s?: number }>(source: Readonly<Record<number, V>>): Record<string, V> => Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v.s ? { ...v, s: écrit(v.s) } : v]));
    const siPlein = <K extends string, V extends object>(k: K, v: V): Record<K, V> | object => (Object.keys(v).length ? { [k]: v } : {});
    return {
      ...(this.police === POLICE ? {} : { police: this.police }),
      ...(this.taille === TAILLE ? {} : { taille: this.taille }),
      styles,
      active: this.active,
      feuilles: this.feuilles.map((f): FeuilleDoc => {
        const formats: Record<string, number> = {};
        for (const [k, s] of f.formats) formats[address(ligneDe(k), colonneDe(k))] = écrit(s);
        return {
          nom: f.nom,
          cellules: table(f.cellules),
          ...siPlein('formats', formats),
          ...siPlein('resultats', table(f.figées)),
          ...siPlein('colonnes', infos(f.colonnes)),
          ...siPlein('lignes', infos(f.lignes)),
          ...siPlein('fusions', f.fusions.map(écrireZone)),
          ...(f.figer ? { figer: f.figer } : {}),
          ...(f.largeurDefaut ? { largeurDefaut: f.largeurDefaut } : {}),
          ...(f.hauteurDefaut ? { hauteurDefaut: f.hauteurDefaut } : {}),
          ...(f.sansQuadrillage ? { sansQuadrillage: true as const } : {}),
          ...(f.couleur ? { couleur: f.couleur } : {}),
          ...(f.cachee ? { cachee: true as const } : {}),
          ...(f.zoom && f.zoom !== 100 ? { zoom: f.zoom } : {}),
          ...(f.filtre ? { filtre: f.filtre } : {}),
          ...siPlein('regles', [...f.regles]),
          ...siPlein('validations', [...f.validations]),
          ...siPlein('notes', table(f.notes)),
          ...siPlein('liens', table(f.liens)),
          ...siPlein('objets', [...f.objets]),
          ...siPlein('media', table(f.media)),
          ...(f.impression ? { impression: f.impression } : {}),
        };
      }),
      ...(this.noms.length ? { noms: [...this.noms] } : {}),
    };
  }

  /** Donne tout le classeur au moteur de calcul. */
  private reconstruire(): void {
    this.hf?.destroy();
    this.débordé = false;
    const { r: bas, c: droite } = this.feuilles.map((f) => this.étendue(f)).reduce((a, b) => ({ r: Math.max(a.r, b.r), c: Math.max(a.c, b.c) }), { r: 0, c: 0 });
    if (bas >= this.limite.r || droite >= this.limite.c) this.limite = { r: Math.min(MAX_ROWS, Math.ceil(bas * 1.5 + 5000)), c: Math.min(MAX_COLS, Math.ceil(droite * 1.5 + 30)) };
    const vide: RawCellContent[] = [];
    const feuilles = Object.fromEntries(
      this.feuilles.map((f) => {
        const { r, c } = this.étendue(f);
        const lignes: RawCellContent[][] = Array(Math.max(0, r + 1)).fill(vide);
        for (const [k, v] of f.cellules) {
          const l = ligneDe(k);
          if (lignes[l] === vide) lignes[l] = Array<RawCellContent>(c + 1).fill(null);
          lignes[l][colonneDe(k)] = this.versMoteur(f.figées.get(k) ?? v);
        }
        return [f.nom, lignes];
      }),
    );
    const noms = this.noms.filter((n) => nomValide(n.nom)).map((n) => ({ name: nomPourMoteur(n.nom), expression: pourMoteur(bornerZones(n.ref.startsWith('=') ? n.ref : `=${n.ref}`, this.limite), true) }));
    try {
      this.hf = HyperFormula.buildFromSheets(feuilles, CONFIGURATION, [...LOGIQUES, ...noms]);
    } catch {
      // Un seul nom refusé ferait perdre tous les autres : ils sont donnés un par un.
      const essai = HyperFormula.buildFromSheets(Object.fromEntries(this.feuilles.map((f) => [f.nom, []])), CONFIGURATION, LOGIQUES);
      const bons = noms.filter((n) => { try { essai.addNamedExpression(n.name, n.expression); return true; } catch { return false; } });
      essai.destroy();
      this.hf = HyperFormula.buildFromSheets(feuilles, CONFIGURATION, [...LOGIQUES, ...bons]);
    }
    const moteur = this.hf;
    const parId = (id: number) => { const nom = moteur.getSheetName(id); return this.feuilles.find((f) => f.nom === nom); };
    this.suivi = suivre(this.hf, {
      noms: () => this.noms,
      ligne: (id, r) => { const l = parId(id)?.lignes[r]; return l?.f ? 'f' : l?.m ? 'm' : null; },
      total: (id, r, c) => { const v = parId(id)?.cellules.get(clé(r, c)); return typeof v === 'string' && /^=.*\b(SOUS\.TOTAL|AGREGAT)\(/.test(v); },
    });
    // Les premiers calculs se font avant le suivi : une deuxième passe les reprend s'il y a des zones indirectes.
    this.suivi.utilisé = this.suivi.changé = this.feuilles.some((f) => { for (const v of f.cellules.values()) if (estFormule(v) && /INDIRECT|DECALER|SOUS\.TOTAL|AGREGAT/.test(v)) return true; return false; });
    this.stabiliser();
    this.version++;
  }
  /** INDIRECT et DECALER peuvent lire une cellule pas encore recalculée : on repasse jusqu'à ce que plus rien ne bouge. */
  private stabiliser(): void {
    if (this.débordé && !this.hf.isEvaluationSuspended()) return this.reconstruire();
    for (let i = 1; i < 40 && this.suivi.utilisé && this.suivi.changé && !this.hf.isEvaluationSuspended(); i++) {
      this.suivi.changé = false;
      this.hf.changeNamedExpression(PASSE, `=${(this.passe = (this.passe + 1) % 1000)}`);
    }
  }

  private idMoteur(f: Feuille): number {
    return this.hf.getSheetId(f.nom) ?? 0;
  }

  // ---------- Historique ----------

  /** Garde un point de retour pour « annuler » ; à appeler après chaque action. Renvoie vrai si quelque chose a changé. */
  valider(): boolean {
    this.réétaler();
    this.stabiliser();
    const dernier = this.historique[this.position];
    const pareil = dernier && dernier.noms === this.noms && dernier.feuilles.length === this.feuilles.length && dernier.feuilles.every((a, i) => (Object.keys({ ...a, ...this.feuilles[i] }) as (keyof Feuille)[]).every((k) => a[k] === this.feuilles[i][k]));
    if (pareil) return false;
    for (const f of this.feuilles) for (const t of TABLES) this.gelés.add(f[t]);
    this.historique = [...this.historique.slice(0, this.position + 1), { feuilles: this.feuilles.map((f) => ({ ...f })), active: this.active, noms: this.noms }];
    // Un très gros classeur garde moins d'étapes, pour la mémoire.
    const cellules = this.feuilles.reduce((s, f) => s + f.cellules.size, 0);
    this.historique = this.historique.slice(-(cellules > 200_000 ? 8 : cellules > 50_000 ? 25 : HISTORIQUE_MAX));
    this.position = this.historique.length - 1;
    return true;
  }
  /** Une cellule vidée peut libérer la place qui manquait à un résultat étalé. */
  private réétaler(): void {
    if (!this.libérée) return;
    this.libérée = false;
    for (const f of this.feuilles) for (const [k, v] of f.cellules) {
      if (!estFormule(v) || f.figées.has(k)) continue;
      const m = this.hf.getCellValue({ sheet: this.idMoteur(f), row: ligneDe(k), col: colonneDe(k) });
      if (m instanceof DetailedCellError && m.type === 'SPILL') { this.donner(f, k); this.version++; }
    }
  }
  /** Oublie ce qui a changé depuis le dernier point de retour (aperçu abandonné, erreur). */
  abandonner(): void {
    this.restaurer(this.historique[this.position]);
  }
  peutAnnuler(): boolean {
    return this.position > 0;
  }
  peutRétablir(): boolean {
    return this.position < this.historique.length - 1;
  }
  annuler(): boolean {
    if (!this.peutAnnuler()) return false;
    const active = this.historique[this.position].active;
    this.restaurer(this.historique[--this.position], active);
    return true;
  }
  rétablir(): boolean {
    if (!this.peutRétablir()) return false;
    this.restaurer(this.historique[++this.position]);
    return true;
  }

  private restaurer(e: Instantané, active = e.active): void {
    const avant = this.feuilles;
    const mêmesFeuilles = avant.length === e.feuilles.length && avant.every((f, i) => f.id === e.feuilles[i].id && f.nom === e.feuilles[i].nom) && e.noms === this.noms;
    this.feuilles = e.feuilles.map((f) => ({ ...f }));
    this.noms = e.noms;
    this.active = Math.max(0, Math.min(active, this.feuilles.length - 1));
    if (this.f.cachee) this.active = Math.max(0, this.feuilles.findIndex((f) => !f.cachee));
    this.version++;
    if (!mêmesFeuilles) return this.reconstruire();
    // Seules les cellules qui diffèrent sont rendues au moteur, sauf s'il y en a trop.
    const différences: [Feuille, number][] = [];
    for (const [i, f] of this.feuilles.entries()) {
      const g = avant[i];
      if (g.cellules === f.cellules && g.figées === f.figées) continue;
      for (const [k, v] of f.cellules) if (g.cellules.get(k) !== v || g.figées.get(k) !== f.figées.get(k)) différences.push([f, k]);
      for (const k of g.cellules.keys()) if (!f.cellules.has(k)) différences.push([f, k]);
      if (différences.length > 3000) return this.reconstruire();
    }
    try {
      this.hf.batch(() => différences.forEach(([f, k]) => this.donner(f, k)));
      this.libérée = true;
      this.réétaler();
      if (this.débordé) this.reconstruire();
    } catch {
      this.reconstruire();
    }
  }

  // ---------- Modification des tables ----------

  private table<T extends Table>(f: Feuille, t: T): Feuille[T] {
    if (this.gelés.has(f[t])) f[t] = new Map(f[t] as Map<number, never>) as unknown as Feuille[T];
    this.version++;
    return f[t];
  }
  /** Change des propriétés simples de la feuille (règles, objets, volets figés…) ; `undefined` retire la propriété. */
  changer(champs: Partial<Omit<Feuille, 'id' | 'nom' | Table>>, f = this.f): void {
    Object.assign(f, champs);
    if (champs.lignes && this.suivi.utilisé) this.suivi.changé = true; // des lignes masquées changent les sous-totaux
    for (const k of Object.keys(champs) as (keyof typeof champs)[]) if (champs[k] === undefined) delete f[k];
    this.version++;
  }
  private versMoteur(v: Contenu | undefined): RawCellContent {
    return v === undefined ? null : typeof v !== 'string' ? v : estFormule(v) ? pourMoteur(bornerZones(v, this.limite)) : `'${texteNu(v)}`;
  }
  private donner(f: Feuille, k: number): void {
    // Une cellule écrite plus loin que la limite : les zones démesurées doivent être reprises avec elle.
    if (ligneDe(k) >= this.limite.r || colonneDe(k) >= this.limite.c) this.débordé = true;
    this.hf.setCellContents({ sheet: this.idMoteur(f), row: ligneDe(k), col: colonneDe(k) }, [[this.versMoteur(f.figées.get(k) ?? f.cellules.get(k))]]);
  }
  /** Regroupe des modifications : les calculs ne se refont qu'à la fin. */
  enBloc(action: () => void): void {
    if (this.hf.isEvaluationSuspended()) return action();
    this.hf.suspendEvaluation();
    try {
      action();
    } finally {
      this.hf.resumeEvaluation();
      this.stabiliser();
    }
  }

  // ---------- Lecture ----------

  contenu(r: number, c: number, f = this.f): Contenu | undefined {
    return f.cellules.get(clé(r, c));
  }
  largeurDéfaut(f = this.f): number {
    return f.largeurDefaut ?? DEFAULT_COL_WIDTH;
  }
  /** Ce que montre la barre de formule. */
  saisie(r: number, c: number, f = this.f): string {
    const v = this.contenu(r, c, f);
    return typeof v === 'string' ? (estFormule(v) || v.startsWith("'=") ? v : enSaisie(v)) : enSaisie(v, this.style(r, c, f).n);
  }
  valeur(r: number, c: number, f = this.f): CellValue {
    const k = clé(r, c);
    const v = f.figées.get(k) ?? f.cellules.get(k);
    if (v !== undefined && !estFormule(v)) return typeof v === 'string' ? texteNu(v) : v;
    const m = this.hf.getCellValue({ sheet: this.idMoteur(f), row: r, col: c });
    return m instanceof DetailedCellError ? { error: m.value } : m === undefined || typeof m === 'symbol' ? null : (m as CellValue);
  }
  /** Pourquoi une formule donne une erreur, en français ; null si tout va bien. */
  explication(r: number, c: number, f = this.f): string | null {
    const v = this.valeur(r, c, f);
    if (v === null || typeof v !== 'object') return null;
    return EXPLICATIONS[v.error] ?? 'Cette formule donne une erreur.';
  }
  /** Le code de format d'une cellule ; une formule qui donne une date sans format en reçoit un. */
  code(r: number, c: number, f = this.f): string | undefined {
    const n = this.style(r, c, f).n;
    if (n || !estFormule(this.contenu(r, c, f))) return n;
    const type = this.hf.getCellValueDetailedType({ sheet: this.idMoteur(f), row: r, col: c }) as string;
    return ({ NUMBER_DATE: 'dd/mm/yyyy', NUMBER_DATETIME: 'dd/mm/yyyy hh:mm', NUMBER_TIME: 'hh:mm' } as Record<string, string>)[type];
  }
  /** Ce que montre la cellule, et la couleur que son format impose. */
  affiché(r: number, c: number, f = this.f): { texte: string; couleur?: string; valeur: CellValue } {
    const valeur = this.valeur(r, c, f);
    if (valeur === null) return { texte: '', valeur };
    if (typeof valeur === 'object') return { texte: valeur.error, valeur };
    return { ...formater(valeur, this.code(r, c, f)), valeur };
  }
  texte(r: number, c: number, f = this.f): string {
    return this.affiché(r, c, f).texte;
  }
  /** Le résultat d'une formule qui n'est dans aucune cellule (règles, listes, aperçus). */
  évaluer(formule: string, f = this.f): CellValue | CellValue[][] {
    try {
      const v = this.hf.calculateFormula(pourMoteur(bornerZones(formule.startsWith('=') ? formule : `=${formule}`, this.limite)), this.idMoteur(f));
      const net = (x: unknown): CellValue => (x instanceof DetailedCellError ? { error: x.value } : ((x ?? null) as CellValue));
      return Array.isArray(v) ? v.map((l) => (Array.isArray(l) ? l.map(net) : [net(l)])) : net(v);
    } catch {
      return { error: '#ERROR!' };
    }
  }
  /** La zone couverte par une formule dont le résultat s'étale ; null si elle ne remplit que sa cellule. */
  étalement(r: number, c: number, f = this.f): Range | null {
    const sheet = this.idMoteur(f);
    if (!estFormule(this.contenu(r, c, f)) || !this.hf.isCellPartOfArray({ sheet, row: r, col: c })) return null;
    const dans = (l: number, k: number) => (l !== r || k !== c ? !f.cellules.has(clé(l, k)) : true) && this.hf.isCellPartOfArray({ sheet, row: l, col: k });
    let [r2, c2] = [r, c];
    while (dans(r2 + 1, c)) r2++;
    while (dans(r, c2 + 1)) c2++;
    return r2 === r && c2 === c ? null : { r1: r, c1: c, r2, c2 };
  }

  /** La dernière ligne et la dernière colonne qui contiennent quelque chose (-1 si la feuille est vide). */
  étendue(f = this.f): { r: number; c: number } {
    const connue = this.étendues.get(f);
    if (connue?.version === this.version) return connue;
    let [r, c] = [-1, -1];
    for (const k of f.cellules.keys()) {
      const l = ligneDe(k);
      const m = colonneDe(k);
      if (l > r) r = l;
      if (m > c) c = m;
    }
    const e = { version: this.version, r, c };
    this.étendues.set(f, e);
    return e;
  }
  /** Comme `étendue`, avec les fonds, les bordures, les fusions, les objets et les résultats étalés : ce qu'il faut imprimer. */
  étendueVisible(f = this.f): { r: number; c: number } {
    let { r, c } = this.étendue(f);
    for (const [k, s] of f.formats) if (this.styles[s].f || this.styles[s].g) { r = Math.max(r, ligneDe(k)); c = Math.max(c, colonneDe(k)); }
    for (const z of f.fusions) { r = Math.max(r, z.r2); c = Math.max(c, z.c2); }
    if (this.hf.doesSheetExist(f.nom)) { const d = this.hf.getSheetDimensions(this.idMoteur(f)); r = Math.max(r, d.height - 1); c = Math.max(c, d.width - 1); }
    return { r: Math.min(r, MAX_ROWS - 1), c: Math.min(c, MAX_COLS - 1) };
  }
  /** Coupe une zone de colonnes ou de lignes entières à la partie utilisée de la feuille. */
  borner(z: Range, f = this.f): Range {
    if (z.r2 < MAX_ROWS - 1 && z.c2 < MAX_COLS - 1) return z;
    const e = this.étendueVisible(f);
    return { r1: z.r1, c1: z.c1, r2: z.r2 >= MAX_ROWS - 1 ? Math.max(z.r1, e.r) : z.r2, c2: z.c2 >= MAX_COLS - 1 ? Math.max(z.c1, e.c) : z.c2 };
  }

  /** Somme, moyenne, nombre, plus petit et plus grand des nombres de la sélection (barre d'état). Les lignes masquées ne comptent pas. */
  stats(zones: Range[], f = this.f): { cellules: number; count: number; sum: number; average: number; min: number; max: number } {
    let [cellules, count, sum, min, max] = [0, 0, 0, Infinity, -Infinity];
    const vues = new Set<number>();
    for (const brute of zones) {
      const z = this.borner(brute, f);
      for (let r = z.r1; r <= z.r2; r++) {
        if (f.lignes[r]?.m || f.lignes[r]?.f) continue;
        for (let c = z.c1; c <= z.c2; c++) {
          const k = clé(r, c);
          if (zones.length > 1) {
            if (vues.has(k)) continue;
            vues.add(k);
          }
          const v = this.valeur(r, c, f);
          if (v === null) continue;
          cellules++;
          if (typeof v !== 'number') continue;
          count++;
          sum += v;
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
    }
    return { cellules, count, sum, average: count ? sum / count : 0, min, max };
  }

  // ---------- Styles ----------

  /** Le rang d'un style dans le classeur ; il y est ajouté s'il est nouveau. */
  rang(s: Style): number {
    const net = propre(s);
    const texte = JSON.stringify(net);
    let i = this.rangs.get(texte);
    if (i === undefined) {
      i = this.styles.push(net) - 1;
      this.rangs.set(texte, i);
    }
    return i;
  }
  rangDe(r: number, c: number, f = this.f): number {
    return f.formats.get(clé(r, c)) ?? f.lignes[r]?.s ?? f.colonnes[c]?.s ?? 0;
  }
  style(r: number, c: number, f = this.f): Style {
    return this.styles[this.rangDe(r, c, f)];
  }
  private poserRang(formats: Map<number, number>, r: number, c: number, s: number, f: Feuille): void {
    if (s === (f.lignes[r]?.s ?? f.colonnes[c]?.s ?? 0)) formats.delete(clé(r, c));
    else formats.set(clé(r, c), s);
  }

  /** Change le style de zones ; `undefined` retire une propriété. Des colonnes ou des lignes entières gardent le style pour la suite. */
  styler(zones: Range[], patch: Partial<Style> | ((s: Style, r: number, c: number) => Style), f = this.f): void {
    const formats = this.table(f, 'formats');
    const fixe = typeof patch !== 'function';
    const connus = new Map<number, number>();
    const nouveau = (ancien: number, r: number, c: number): number => {
      if (!fixe) return this.rang(patch(this.styles[ancien], r, c));
      let n = connus.get(ancien);
      if (n === undefined) connus.set(ancien, (n = this.rang({ ...this.styles[ancien], ...patch })));
      return n;
    };
    for (const z of zones) {
      const colonnes = z.r1 === 0 && z.r2 >= MAX_ROWS - 1;
      const lignes = z.c1 === 0 && z.c2 >= MAX_COLS - 1;
      if (!colonnes && !lignes) {
        const b = this.borner(z, f);
        for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) this.poserRang(formats, r, c, nouveau(this.rangDe(r, c, f), r, c), f);
        continue;
      }
      // Les cellules qui ont leur propre style sont changées une à une, puis la colonne ou la ligne elle-même.
      const propres = [...formats].filter(([k]) => contient(z, ligneDe(k), colonneDe(k))).map(([k, s]): [number, number] => [k, nouveau(s, ligneDe(k), colonneDe(k))]);
      if (colonnes) {
        for (const [r, l] of Object.entries(f.lignes)) if (l.s !== undefined && !lignes) for (let c = z.c1; c <= Math.min(z.c2, this.étendueVisible(f).c); c++) if (!formats.has(clé(Number(r), c))) propres.push([clé(Number(r), c), nouveau(l.s, Number(r), c)]);
        const suite: Record<number, InfosDeColonne> = { ...f.colonnes };
        for (let c = z.c1; c <= z.c2; c++) suite[c] = { ...suite[c], s: nouveau(suite[c]?.s ?? 0, 1, c) };
        f.colonnes = suite;
        if (lignes) f.lignes = Object.fromEntries(Object.entries(f.lignes).map(([r, l]) => [r, l.s === undefined ? l : { ...l, s: nouveau(l.s, Number(r), 1) }]));
      } else {
        const suite: Record<number, InfosDeLigne> = { ...f.lignes };
        for (let r = z.r1; r <= z.r2; r++) {
          for (const [c, k] of Object.entries(f.colonnes)) if (k.s && suite[r]?.s === undefined && !formats.has(clé(r, Number(c)))) propres.push([clé(r, Number(c)), nouveau(k.s, r, Number(c))]);
          suite[r] = { ...suite[r], s: nouveau(suite[r]?.s ?? 0, r, 1) };
        }
        f.lignes = suite;
      }
      for (const [k, s] of propres) this.poserRang(formats, ligneDe(k), colonneDe(k), s, f);
    }
  }

  /** Trace ou retire des bordures ; le bord d'à côté est accordé pour qu'il n'y en ait jamais deux. */
  border(zones: Range[], quoi: Bordures, bord: Bord, f = this.f): void {
    for (const z of zones) {
      const côtés = (r: number, c: number): Côté[] => {
        const [h, b, g, d] = [r === z.r1, r === z.r2, c === z.c1, c === z.c2];
        switch (quoi) {
          case 'toutes': case 'aucune': return ['h', 'd', 'b', 'g'];
          case 'exterieur': return [h && 'h', d && 'd', b && 'b', g && 'g'].filter(Boolean) as Côté[];
          case 'interieur': return [!h && 'h', !d && 'd', !b && 'b', !g && 'g'].filter(Boolean) as Côté[];
          case 'horizontales': return [!h && 'h', !b && 'b'].filter(Boolean) as Côté[];
          case 'verticales': return [!d && 'd', !g && 'g'].filter(Boolean) as Côté[];
          case 'haut': return h ? ['h'] : [];
          case 'bas': return b ? ['b'] : [];
          case 'gauche': return g ? ['g'] : [];
          case 'droite': return d ? ['d'] : [];
        }
      };
      this.styler([z], (s, r, c) => {
        const g = { ...s.g };
        for (const k of côtés(r, c)) if (quoi === 'aucune') delete g[k]; else g[k] = bord;
        return { ...s, g };
      }, f);
      const voisin = (zone: Range, côté: Côté) => this.styler([zone], (s) => { const g = { ...s.g }; delete g[opposé[côté]]; return { ...s, g }; }, f);
      const touche = (k: Côté): boolean => quoi === 'toutes' || quoi === 'aucune' || quoi === 'exterieur' || quoi === ({ h: 'haut', b: 'bas', g: 'gauche', d: 'droite' } as const)[k];
      if (touche('h') && z.r1 > 0) voisin({ ...z, r1: z.r1 - 1, r2: z.r1 - 1 }, 'h');
      if (touche('b') && z.r2 < MAX_ROWS - 1) voisin({ ...z, r1: z.r2 + 1, r2: z.r2 + 1 }, 'b');
      if (touche('g') && z.c1 > 0) voisin({ ...z, c1: z.c1 - 1, c2: z.c1 - 1 }, 'g');
      if (touche('d') && z.c2 < MAX_COLS - 1) voisin({ ...z, c1: z.c2 + 1, c2: z.c2 + 1 }, 'd');
    }
  }

  // ---------- Contenu ----------

  /** Pose un contenu déjà compris (nombre, texte, formule) ; undefined vide la cellule. */
  poser(r: number, c: number, v: Contenu | undefined, f = this.f, résultat?: Contenu): void {
    if (r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS) return;
    const k = clé(r, c);
    const cellules = this.table(f, 'cellules');
    if (f.figées.has(k) || résultat !== undefined) {
      const figées = this.table(f, 'figées');
      if (résultat === undefined) figées.delete(k);
      else figées.set(k, résultat);
    }
    if (v === undefined || v === '') {
      cellules.delete(k);
      this.libérée = true;
    } else cellules.set(k, v);
    try {
      this.donner(f, k);
    } catch {
      return this.reconstruire(); // la cellule fait partie d'un résultat étalé : tout est recalculé avec le nouveau contenu
    }
    if (estFormule(v) && !estRéécrite(v)) {
      const net = this.hf.getCellFormula({ sheet: this.idMoteur(f), row: r, col: c });
      if (net) cellules.set(k, net);
    }
  }

  /** Écrit ce que l'utilisateur a tapé : nombre, date, montant, formule… et donne à la cellule le format qui va avec. */
  saisir(r: number, c: number, texte: string, f = this.f): void {
    const style = this.style(r, c, f);
    if (style.n === '@') return this.poser(r, c, texte.startsWith('=') ? `'${texte}` : texte.replace(/^'/, ''), f);
    let { valeur, format } = interpréter(texte);
    if (estFormule(valeur ?? undefined)) {
      valeur = mettreAuPropre(valeur as string);
      if (!style.n) format = this.formatHérité(valeur, f);
    } else if (typeof valeur === 'number' && !format && style.n && /%/.test(style.n)) valeur = Number((valeur / 100).toPrecision(15));
    this.poser(r, c, valeur ?? undefined, f);
    if (format && !style.n) this.styler([{ r1: r, c1: c, r2: r, c2: c }], { n: format }, f);
    if (typeof valeur === 'string' && !estFormule(valeur) && /^(https?:\/\/|www\.)\S+\.\S+$|^mailto:\S+@\S+$/i.test(valeur)) this.lier(r, c, valeur, f);
    else if (f.liens.has(clé(r, c)) && valeur === null) this.lier(r, c, null, f);
    // « Alt+Entrée » : une cellule sur plusieurs lignes les montre toutes.
    if (typeof valeur === 'string' && valeur.includes('\n') && !style.w) this.styler([{ r1: r, c1: c, r2: r, c2: c }], { w: true }, f);
  }
  /** Une somme de montants est un montant, une date plus des jours est une date. */
  private formatHérité(formule: string, f: Feuille): string | undefined {
    const fonctions = fonctionsDe(formule);
    if (fonctions.some((n) => !/^(SOMME|MOYENNE|MAX|MIN|MEDIANE|SOMME\.SI|SOMME\.SI\.ENS|SI|ARRONDI(\.SUP|\.INF)?|SIERREUR|ABS|MOIS\.DECALER|FIN\.MOIS)$/.test(n))) return undefined;
    const codes = références(formule).flatMap((x) => {
      const g = x.feuille === null ? f : this.parNom(x.feuille);
      return g && x.zone.r1 < MAX_ROWS ? [this.code(x.zone.r1, x.zone.c1, g)] : [];
    });
    const dates = codes.filter((n) => estFormatDeDate(n));
    if (dates.length) return dates.length === 1 && /[+]|MOIS|MAX|MIN|SI/.test(formule) ? dates[0] : dates.length > 1 && /^=(MAX|MIN|SI)/.test(formule) ? dates[0] : undefined;
    const premier = codes.find(Boolean);
    if (!premier || premier === '@') return undefined;
    // Un rapport entre deux montants n'est plus un montant.
    if (/\//.test(formule) && codes.filter(Boolean).length > 1) return undefined;
    if (/%/.test(premier) && /\*/.test(formule)) return codes.find((n) => n && !/%/.test(n));
    return premier;
  }

  lier(r: number, c: number, adresse: string | null, f = this.f): void {
    const liens = this.table(f, 'liens');
    if (adresse) liens.set(clé(r, c), adresse);
    else liens.delete(clé(r, c));
    if (adresse && !this.style(r, c, f).c) this.styler([{ r1: r, c1: c, r2: r, c2: c }], { c: '#0563c1', u: 'simple' }, f);
  }
  noter(r: number, c: number, note: Note | null, f = this.f): void {
    const notes = this.table(f, 'notes');
    if (note?.texte.trim()) notes.set(clé(r, c), note);
    else notes.delete(clé(r, c));
  }
  rattacherMédia(r: number, c: number, m: MediaCell | null, f = this.f): void {
    const media = this.table(f, 'media');
    if (m) media.set(clé(r, c), m);
    else media.delete(clé(r, c));
  }
  nombreDeMédias(): number {
    return this.feuilles.reduce((s, f) => s + f.media.size, 0);
  }

  effacer(zones: Range[], quoi: 'contenu' | 'formats' | 'notes' | 'liens' | 'tout' = 'contenu', f = this.f): void {
    const clés = <V,>(m: Map<number, V>): number[] => {
      // Une petite zone se parcourt cellule par cellule, une grande par ce que contient la feuille.
      const taille = zones.reduce((s, z) => s + (z.r2 - z.r1 + 1) * (z.c2 - z.c1 + 1), 0);
      if (taille > m.size) return [...m.keys()].filter((k) => zones.some((z) => contient(z, ligneDe(k), colonneDe(k))));
      return zones.flatMap((z) => { const l: number[] = []; for (let r = z.r1; r <= z.r2; r++) for (let c = z.c1; c <= z.c2; c++) if (m.has(clé(r, c))) l.push(clé(r, c)); return l; });
    };
    if (quoi === 'contenu' || quoi === 'tout') this.enBloc(() => clés(f.cellules).forEach((k) => this.poser(ligneDe(k), colonneDe(k), undefined, f)));
    if (quoi === 'formats' || quoi === 'tout') {
      this.styler(zones, () => ({}), f);
      const reste = f.regles.filter((g) => !lireZones(g.zone).every((z) => zones.some((x) => contient(x, z.r1, z.c1) && contient(x, z.r2, z.c2))));
      if (reste.length !== f.regles.length) f.regles = reste;
    }
    const vider = (t: 'notes' | 'liens' | 'media') => { const l = clés(f[t] as Map<number, unknown>); if (l.length) { const m = this.table(f, t); l.forEach((k) => m.delete(k)); } };
    if (quoi === 'notes' || quoi === 'tout') vider('notes');
    if (quoi === 'liens' || quoi === 'tout') vider('liens');
    if (quoi === 'tout') vider('media');
  }

  // ---------- Fusions ----------

  /** La cellule fusionnée qui couvre cette place, s'il y en a une. */
  fusionDe(r: number, c: number, f = this.f): Range | null {
    if (!f.fusions.length) return null;
    let index = this.index.get(f.fusions);
    if (!index) {
      index = new Map();
      for (const z of f.fusions) for (let l = z.r1; l <= Math.min(z.r2, z.r1 + 5000); l++) { const liste = index.get(l); if (liste) liste.push(z); else index.set(l, [z]); }
      this.index.set(f.fusions, index);
    }
    return index.get(r)?.find((z) => c >= z.c1 && c <= z.c2) ?? null;
  }
  /** Agrandit une zone pour ne couper aucune cellule fusionnée. */
  élargir(z: Range, f = this.f): Range {
    let e = z;
    for (let encore = f.fusions.length > 0; encore; ) {
      encore = false;
      for (const m of f.fusions) {
        if (!seCroisent(e, m) || (m.r1 >= e.r1 && m.r2 <= e.r2 && m.c1 >= e.c1 && m.c2 <= e.c2)) continue;
        e = { r1: Math.min(e.r1, m.r1), c1: Math.min(e.c1, m.c1), r2: Math.max(e.r2, m.r2), c2: Math.max(e.c2, m.c2) };
        encore = true;
      }
    }
    return e;
  }
  /** Fusionne ; seul le contenu de la première cellule remplie est gardé. Renvoie vrai si d'autres ont été perdus. */
  fusionner(zone: Range, mode: 'tout' | 'lignes' | 'colonnes' = 'tout', f = this.f): boolean {
    const z = this.borner(zone, f);
    const zones: Range[] = [];
    if (mode === 'lignes') for (let r = z.r1; r <= z.r2; r++) zones.push({ ...z, r1: r, r2: r });
    else if (mode === 'colonnes') for (let c = z.c1; c <= z.c2; c++) zones.push({ ...z, c1: c, c2: c });
    else zones.push(z);
    let perdu = false;
    this.enBloc(() => {
      for (const x of zones.filter((q) => !uneSeule(q))) {
        let premier: Contenu | undefined;
        for (let r = x.r1; r <= x.r2; r++) for (let c = x.c1; c <= x.c2; c++) {
          const v = this.contenu(r, c, f);
          if (v === undefined) continue;
          if (premier === undefined) premier = v;
          else perdu = true;
          if (r !== x.r1 || c !== x.c1) this.poser(r, c, undefined, f);
        }
        if (premier !== undefined) this.poser(x.r1, x.c1, premier, f);
      }
    });
    this.changer({ fusions: [...f.fusions.filter((m) => !seCroisent(m, z)), ...zones.filter((q) => !uneSeule(q))] }, f);
    return perdu;
  }
  défusionner(zones: Range[], f = this.f): void {
    this.changer({ fusions: f.fusions.filter((m) => !zones.some((z) => seCroisent(m, z))) }, f);
  }

  // ---------- Lignes et colonnes ----------

  /** 0 pour une colonne masquée. */
  largeur(c: number, f = this.f): number {
    if (f.colonnes[c]?.m) return 0;
    return f.colonnes[c]?.l ?? f.largeurDefaut ?? DEFAULT_COL_WIDTH;
  }
  réglerColonnes(c1: number, c2: number, patch: Partial<InfosDeColonne>, f = this.f): void {
    const suite: Record<number, InfosDeColonne> = { ...f.colonnes };
    for (let c = c1; c <= Math.min(c2, MAX_COLS - 1); c++) suite[c] = net({ ...suite[c], ...patch, ...(patch.l !== undefined ? { l: Math.max(8, Math.min(1500, Math.round(patch.l))) } : {}) });
    this.changer({ colonnes: suite }, f);
  }
  réglerLignes(r1: number, r2: number, patch: Partial<InfosDeLigne>, f = this.f): void {
    const suite: Record<number, InfosDeLigne> = { ...f.lignes };
    for (let r = r1; r <= Math.min(r2, MAX_ROWS - 1); r++) suite[r] = net({ ...suite[r], ...patch, ...(patch.h !== undefined ? { h: Math.max(4, Math.min(1000, Math.round(patch.h))) } : {}) });
    this.changer({ lignes: suite }, f);
  }

  /** Insère (n > 0) ou supprime (n < 0) des lignes ou des colonnes ; tout ce qui s'y rattache suit. */
  décaler(axe: 'ligne' | 'colonne', à: number, n: number, f = this.f): boolean {
    const sheet = this.idMoteur(f);
    const [dernier, max] = axe === 'ligne' ? [this.étendue(f).r, MAX_ROWS] : [this.étendue(f).c, MAX_COLS];
    if (n > 0 && dernier + n >= max) return false; // des données sortiraient de la feuille
    const pousser = (z: Range) => décalerZone(z, axe, à, n);
    const table = <V,>(m: Map<number, V>): Map<number, V> => {
      const suite = new Map<number, V>();
      for (const [k, v] of m) {
        const z = pousser({ r1: ligneDe(k), c1: colonneDe(k), r2: ligneDe(k), c2: colonneDe(k) });
        if (z) suite.set(clé(z.r1, z.c1), v);
      }
      return suite;
    };
    for (const t of TABLES) (f[t] as Map<number, unknown>) = table(f[t] as Map<number, unknown>);
    const infos = <V,>(o: Readonly<Record<number, V>>): Record<number, V> => {
      const suite: Record<number, V> = {};
      for (const [k, v] of Object.entries(o)) {
        const i = Number(k);
        if (n < 0 && i >= à && i < à - n) continue;
        const j = i >= à ? i + n : i;
        if (j < max) suite[j] = v;
      }
      // Les nouvelles lignes prennent la mise en forme de celle du dessus, comme dans Excel.
      if (n > 0 && à > 0 && o[à - 1]) for (let i = à; i < à + n; i++) suite[i] = net({ ...(o[à - 1] as object), h: undefined, m: undefined, f: undefined }) as V;
      return suite;
    };
    if (axe === 'ligne') f.lignes = infos(f.lignes);
    else f.colonnes = infos(f.colonnes);
    if (n > 0 && à > 0) {
      const formats = f.formats;
      for (const [k, s] of [...formats]) {
        const [r, c] = [ligneDe(k), colonneDe(k)];
        if (axe === 'ligne' ? r === à - 1 : c === à - 1) for (let i = 0; i < n; i++) formats.set(axe === 'ligne' ? clé(à + i, c) : clé(r, à + i), s);
      }
    }
    const zones = (t: string): string => lireZones(t).flatMap((z) => { const x = pousser(z); return x ? [écrireZone(x)] : []; }).join(' ');
    this.changer({
      fusions: f.fusions.flatMap((z) => { const x = pousser(z); return x && !uneSeule(x) ? [x] : []; }),
      regles: f.regles.map((g) => ({ ...g, zone: zones(g.zone) })).filter((g) => g.zone),
      validations: f.validations.map((v) => ({ ...v, zone: zones(v.zone) })).filter((v) => v.zone),
      objets: f.objets.map((o) => {
        const i = axe === 'ligne' ? o.r : o.c;
        const j = n > 0 ? (i >= à ? i + n : i) : i >= à - n ? i + n : Math.min(i, à);
        return axe === 'ligne' ? { ...o, r: j } : { ...o, c: j };
      }),
      ...(f.filtre ? { filtre: this.décalerFiltre(f.filtre, axe, à, n) } : {}),
      ...(f.impression?.zone ? { impression: { ...f.impression, zone: zones(f.impression.zone) || undefined } } : {}),
    }, f);
    // Les formules des règles, des validations et des graphiques, dans toutes les feuilles.
    this.réécrireRéférences((nom, z) => (nom === f.nom ? pousser(z) : z));
    try {
      if (axe === 'ligne') { if (n > 0) this.hf.addRows(sheet, [à, n]); else this.hf.removeRows(sheet, [à, -n]); }
      else if (n > 0) this.hf.addColumns(sheet, [à, n]);
      else this.hf.removeColumns(sheet, [à, -n]);
      this.relireFormules((nom, z) => (nom === f.nom ? pousser(z) : z));
    } catch {
      // Le moteur refuse de couper un résultat étalé : les formules sont décalées ici, puis tout est recalculé.
      for (const g of this.feuilles) {
        const cellules = this.table(g, 'cellules');
        for (const [k, v] of cellules) if (estFormule(v)) cellules.set(k, this.déplacerRéférences(v, g, (nom, z) => (nom === f.nom ? pousser(z) : z)));
      }
      this.reconstruire();
    }
    return true;
  }
  private décalerFiltre(x: Filtre, axe: 'ligne' | 'colonne', à: number, n: number): Filtre | undefined {
    const z = lireZone(x.zone);
    const s = z && décalerZone(z, axe, à, n);
    if (!z || !s) return undefined;
    if (axe === 'ligne') return { ...x, zone: écrireZone(s) };
    const colonnes: Filtre['colonnes'] = {};
    for (const [k, v] of Object.entries(x.colonnes)) {
      const c = z.c1 + Number(k);
      const d = décalerZone({ r1: 0, r2: 0, c1: c, c2: c }, 'colonne', à, n);
      if (d) colonnes[d.c1 - s.c1] = v;
    }
    return { zone: écrireZone(s), colonnes };
  }

  /** Reprend du moteur le texte des formules après un changement de structure ; il a mis leurs références à jour. */
  private relireFormules(changer: (feuille: string, z: Range) => Range | null, renommer?: (nom: string) => string): void {
    for (const f of this.feuilles) {
      const sheet = this.idMoteur(f);
      let cellules: Map<number, Contenu> | null = null;
      for (const [k, v] of f.cellules) {
        if (!estFormule(v) || f.figées.has(k)) continue;
        const net = estRéécrite(v) ? this.déplacerRéférences(v, f, changer, renommer) : this.hf.getCellFormula({ sheet, row: ligneDe(k), col: colonneDe(k) });
        if (net && net !== v) (cellules ??= this.table(f, 'cellules')).set(k, net);
      }
    }
    const noms = this.noms.map((n) => { const ref = this.hf.getNamedExpressionFormula(n.nom); return ref && ref.replace(/^=/, '') !== n.ref ? { ...n, ref: ref.replace(/^=/, '') } : n; });
    if (noms.some((n, i) => n !== this.noms[i])) this.noms = noms;
    this.version++;
  }
  private déplacerRéférences(formule: string, f: Feuille, changer: (feuille: string, z: Range) => Range | null, renommer: (nom: string) => string = (n) => n): string {
    return transformerRéférences(formule, (r) => {
      const nom = r.feuille ?? f.nom;
      const réelle = this.parNom(nom)?.nom ?? nom;
      const z = changer(réelle, r.zone);
      const feuille = r.feuille === null ? null : renommer(réelle);
      if (z === r.zone && feuille === r.feuille) return r;
      return z ? { ...r, zone: z, feuille } : null;
    });
  }
  /** Met à jour les références écrites hors des cellules : graphiques, règles, validations. */
  private réécrireRéférences(changer: (feuille: string, z: Range) => Range | null, renommer?: (nom: string) => string): void {
    for (const f of this.feuilles) {
      const refaire = (t: string | undefined): string | undefined => (t && !t.includes('#REF!') ? this.déplacerRéférences(t.startsWith('=') ? t : `=${t}`, f, changer, renommer).slice(t.startsWith('=') ? 0 : 1) : t);
      const formule = (t: string | undefined): string | undefined => (t?.startsWith('=') ? refaire(t) : t);
      if (f.objets.some((o) => o.graphique)) {
        f.objets = f.objets.map((o) => (o.graphique ? { ...o, graphique: { ...o.graphique, ...(o.graphique.categories ? { categories: refaire(o.graphique.categories) } : {}), series: o.graphique.series.map((s) => ({ ...s, valeurs: refaire(s.valeurs)!, ...(s.nom ? { nom: formule(s.nom) } : {}), ...(s.x ? { x: refaire(s.x) } : {}) })) } } : o));
      }
      if (f.regles.some((g) => g.a?.startsWith('=') || g.b?.startsWith('='))) f.regles = f.regles.map((g) => ({ ...g, ...(g.a ? { a: formule(g.a) } : {}), ...(g.b ? { b: formule(g.b) } : {}) }));
      if (f.validations.some((v) => v.a?.startsWith('=') || v.b?.startsWith('='))) f.validations = f.validations.map((v) => ({ ...v, ...(v.a ? { a: formule(v.a) } : {}), ...(v.b ? { b: formule(v.b) } : {}) }));
    }
    this.version++;
  }

  /** Déplace des cellules (couper-coller, glisser) : les formules qui les citent les suivent. */
  déplacer(z: Range, r: number, c: number, source = this.f, cible = this.f): Range | null {
    const [dr, dc] = [r - z.r1, c - z.c1];
    const vers: Range = { r1: r, c1: c, r2: z.r2 + dr, c2: z.c2 + dc };
    if (vers.r2 >= MAX_ROWS || vers.c2 >= MAX_COLS || r < 0 || c < 0) return null;
    if (source === cible && !dr && !dc) return vers;
    const fusions = source.fusions.filter((m) => contient(z, m.r1, m.c1) && contient(z, m.r2, m.c2));
    const prises = TABLES.map((t) => {
      const m = this.table(source, t) as Map<number, unknown>;
      const l: [number, unknown][] = [];
      for (const k of [...m.keys()]) if (contient(z, ligneDe(k), colonneDe(k))) { l.push([k + dr * MAX_COLS + dc, m.get(k)]); m.delete(k); }
      return l;
    });
    TABLES.forEach((t, i) => {
      const m = this.table(cible, t) as Map<number, unknown>;
      for (const k of [...m.keys()]) if (contient(vers, ligneDe(k), colonneDe(k))) m.delete(k);
      prises[i].forEach(([k, v]) => m.set(k, v));
    });
    if (fusions.length) {
      this.changer({ fusions: source.fusions.filter((m) => !fusions.includes(m)) }, source);
      this.changer({ fusions: [...cible.fusions.filter((m) => !seCroisent(m, vers)), ...fusions.map((m) => ({ r1: m.r1 + dr, c1: m.c1 + dc, r2: m.r2 + dr, c2: m.c2 + dc }))] }, cible);
    }
    const dansLaZone = (nom: string, x: Range) => nom === source.nom && contient(z, x.r1, x.c1) && contient(z, x.r2, x.c2);
    const suivre = (nom: string, x: Range) => (dansLaZone(nom, x) && source === cible ? { r1: x.r1 + dr, c1: x.c1 + dc, r2: x.r2 + dr, c2: x.c2 + dc } : x);
    this.réécrireRéférences(suivre);
    const [s, d] = [this.idMoteur(source), this.idMoteur(cible)];
    try {
      this.hf.moveCells({ start: { sheet: s, row: z.r1, col: z.c1 }, end: { sheet: s, row: z.r2, col: z.c2 } }, { sheet: d, row: r, col: c });
      this.relireFormules(suivre);
    } catch {
      this.reconstruire();
    }
    return vers;
  }

  // ---------- Feuilles ----------

  parNom(nom: string): Feuille | undefined {
    return this.feuilles.find((f) => f.nom.toLowerCase() === nom.toLowerCase());
  }
  ajouterFeuille(après = this.active, nom?: string, doc?: FeuilleDoc): Feuille {
    const f = this.lireFeuille({ ...(doc ?? feuilleVide()), nom: nomLibre(nom ?? `Feuille ${this.feuilles.length + 1}`, this.feuilles.map((x) => x.nom)) }, this.styles.map((_, i) => i));
    this.feuilles = [...this.feuilles.slice(0, après + 1), f, ...this.feuilles.slice(après + 1)];
    this.active = après + 1;
    this.accueillir(f);
    return f;
  }
  private accueillir(f: Feuille): void {
    if (!f.cellules.size) {
      this.hf.addSheet(f.nom);
      this.version++;
    } else this.reconstruire();
  }
  dupliquerFeuille(i = this.active): Feuille {
    const source = this.feuilles[i];
    const nom = nomLibre(`Copie de ${source.nom}`, this.feuilles.map((x) => x.nom));
    for (const t of TABLES) this.gelés.add(source[t]);
    const f: Feuille = { ...source, id: this.prochainId++, nom, objets: source.objets.map((o) => ({ ...o, id: nouvelId() })) };
    // Les graphiques de la copie montrent les données de la copie.
    f.objets = f.objets.map((o) => (o.graphique ? { ...o, graphique: JSON.parse(JSON.stringify(o.graphique), (k, v) => (['valeurs', 'x', 'categories'].includes(k) && typeof v === 'string' ? transformerRéférences(`=${v}`, (r) => (r.feuille?.toLowerCase() === source.nom.toLowerCase() ? { ...r, feuille: nom } : r)).slice(1) : v)) } : o));
    this.feuilles = [...this.feuilles.slice(0, i + 1), f, ...this.feuilles.slice(i + 1)];
    this.active = i + 1;
    this.accueillir(f);
    return f;
  }
  supprimerFeuille(i = this.active): boolean {
    const visibles = this.feuilles.filter((f) => !f.cachee);
    if (visibles.length === 1 && visibles[0] === this.feuilles[i]) return false;
    const [f] = this.feuilles.slice(i, i + 1);
    this.hf.removeSheet(this.idMoteur(f));
    this.feuilles = this.feuilles.filter((_, k) => k !== i);
    this.active = Math.min(this.active > i ? this.active - 1 : this.active, this.feuilles.length - 1);
    while (this.f.cachee && this.active > 0) this.active--;
    if (this.f.cachee) this.active = this.feuilles.findIndex((x) => !x.cachee);
    this.version++;
    return true;
  }
  renommerFeuille(nom: string, i = this.active): string {
    const f = this.feuilles[i];
    const libre = nomLibre(nom, this.feuilles.filter((x) => x !== f).map((x) => x.nom));
    if (libre === f.nom) return libre;
    const ancien = f.nom;
    this.réécrireRéférences((_n, z) => z, (n) => (n === ancien ? libre : n));
    const id = this.idMoteur(f);
    f.nom = libre;
    try {
      this.hf.renameSheet(id, libre);
      this.relireFormules((_n, z) => z, (n) => (n.toLowerCase() === ancien.toLowerCase() ? libre : n));
    } catch {
      this.reconstruire();
    }
    return libre;
  }
  déplacerFeuille(de: number, vers: number): void {
    const l = [...this.feuilles];
    const [f] = l.splice(de, 1);
    l.splice(Math.max(0, Math.min(vers, l.length)), 0, f);
    const active = this.f;
    this.feuilles = l;
    this.active = l.indexOf(active);
    this.version++;
  }

  // ---------- Noms ----------

  /** Donne un nom à une zone ; renvoie un message si le nom ne convient pas. */
  nommer(nom: string, ref: string | null, ancien?: string): string | null {
    if (ref !== null && !nomValide(nom)) return 'Un nom commence par une lettre, sans espace, et ne ressemble pas à une adresse de cellule.';
    if (ref !== null && nom.toLowerCase() !== ancien?.toLowerCase() && this.noms.some((n) => n.nom.toLowerCase() === nom.toLowerCase())) return 'Ce nom existe déjà.';
    const cible = (ancien ?? nom).toLowerCase();
    const reste = this.noms.filter((n) => n.nom.toLowerCase() !== cible);
    this.noms = ref === null ? reste : [...reste, { nom, ref: ref.replace(/^=/, '') }].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    this.reconstruire();
    return null;
  }

  // ---------- Recopie d'une cellule ----------

  /** Pose la copie d'une cellule ailleurs, avec ses références décalées. */
  copierCellule(v: Contenu | undefined, dr: number, dc: number): Contenu | undefined {
    return estFormule(v) ? shiftReferences(v, dr, dc) : v;
  }
}

const net = <V extends object>(o: V): V => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false)) as V;
export const nouvelId = (): string => Math.random().toString(36).slice(2, 10);
export const nomValide = (nom: string): boolean => /^[A-Za-zÀ-ÿ_][A-Za-z0-9À-ÿ._]*$/.test(nom) && !parseAddress(nom) && !/^(r|c|l|vrai|faux|true|false)$/i.test(nom) && !/^r\d+c\d+$/i.test(nom) && nom.length < 200;

const EXPLICATIONS: Record<string, string> = {
  '#DIV/0!': 'Une division par zéro, ou par une cellule vide.',
  '#NOM?': 'Une fonction ou un nom inconnu. Vérifie l’orthographe, et mets les textes entre guillemets.',
  '#VALEUR!': 'Une valeur du mauvais type : un texte là où il faut un nombre, par exemple.',
  '#REF!': 'Une cellule citée dans la formule n’existe plus.',
  '#N/A': 'La valeur cherchée n’a pas été trouvée.',
  '#NOMBRE!': 'Un nombre impossible à calculer, ou trop grand.',
  '#CYCLE!': 'La formule dépend d’elle-même : elle tourne en rond.',
  '#EPARS!': 'Le résultat a besoin de place : vide les cellules à côté ou en dessous.',
  '#ERROR!': 'La formule est mal écrite : vérifie les parenthèses et les points-virgules.',
};
/** Vrai si le moteur sait calculer cette formule (en français). */
export function saitCalculer(formule: string): boolean {
  const connues = fonctionsConnues();
  return !/[[\]]/.test(formule.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, '')) && fonctionsDe(formule).every((n) => connues.has(n));
}
