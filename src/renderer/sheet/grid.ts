import { ChevronDown, Funnel, Square, SquareCheck } from 'lucide';
import { bordEnCss, texteEnCss } from '../../formats/sheet/css';
import { clé, type CellValue, type Classeur, type Feuille } from '../../formats/sheet/classeur';
import { Axe } from '../../formats/sheet/geometrie';
import { alignementDe } from '../../formats/sheet/html';
import { MAX_COLS, MAX_ROWS, ROW_HEIGHT, DEFAULT_COLS, DEFAULT_ROWS, address, colName, contient, lireZone, normaliserRange, uneSeule, écrireZone, type Range, type Style } from '../../formats/sheet/model';
import { général } from '../../formats/sheet/nombres';
import { recopier, zoneAutour } from '../../formats/sheet/outils';
import { MiseEnFormeConditionnelle, validationDe, type EffetDeRègle } from '../../formats/sheet/regles';
import { couleurDeRang } from '../../shared/graphiques';
import { el, icône } from '../ui/dom';
import { familleDe } from '../ui/polices';
import { hauteursAutomatiques, largeurDe, largeurVoulue, policeDe } from './mesure';

export interface Cellule { r: number; c: number }

export interface RappelsGrille {
  /** Le classeur a changé : à garder dans l'historique et à marquer « modifié ». */
  surChangement(): void;
  surSélection(): void;
  /** Avant d'agir ailleurs : la saisie en cours se termine. Faux si elle est refusée. */
  finirSaisie(): boolean;
  /** Pendant l'écriture d'une formule, un clic désigne une cellule au lieu de la sélectionner. */
  désigner(z: Range, début: boolean): boolean;
  surTouche(e: KeyboardEvent): void;
  écrire(c: Cellule): void;
  surAction(quoi: 'media' | 'filtre' | 'liste' | 'lien', c: Cellule, ancre: HTMLElement): void;
  /** Dessine les images et les graphiques d'un quart de la grille. */
  objets(q: Quart): void;
}

/** Un des quatre morceaux de la grille : lignes et colonnes figées d'un côté, ce qui défile de l'autre. */
export interface Quart {
  element: HTMLElement;
  couche: HTMLElement;
  sélection: HTMLElement;
  objets: HTMLElement;
  haut: boolean;
  gauche: boolean;
  /** Le point de la feuille placé en haut à gauche du quart, et la taille visible. */
  x: number;
  y: number;
  l: number;
  h: number;
}

const TÊTE = 24;
const entre = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const même = (a: Range, b: Range): boolean => a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;

/** La grille : n'affiche que les cellules visibles, gère la sélection, la souris, le défilement et la recopie. */
export class Grille {
  readonly element = el('div', 'sg');
  readonly corps = el('div', 'sg-body');
  /** Ce qui reste en place pendant le défilement ; la saisie s'y pose. */
  readonly vue = el('div', 'sg-vue');
  active: Cellule = { r: 0, c: 0 };
  zones: Range[] = [{ r1: 0, c1: 0, r2: 0, c2: 0 }];
  /** Références de la formule en cours d'écriture, entourées de leur couleur. */
  repères: { zone: Range; rang: number }[] = [];
  /** Montre les formules à la place de leurs résultats. */
  formules = false;
  /** La zone copiée, entourée de pointillés. */
  copiée: { feuille: number; zone: Range } | null = null;
  private tête: Cellule = { r: 0, c: 0 };
  private readonly toile = el('div', 'sg-canvas');
  private readonly têtesC = el('div', 'sg-colheads');
  private readonly têtesL = el('div', 'sg-rowheads');
  private readonly coin = el('div', 'sg-corner');
  private readonly quarts: Quart[];
  private x = new Axe(90, new Map(), 26);
  private y = new Axe(ROW_HEIGHT, new Map(), 200);
  private lignes = DEFAULT_ROWS;
  private colonnes = DEFAULT_COLS;
  private préparée = '';
  private image = 0;
  private zoomé = 1;
  private pointillé: Range | null = null;
  private readonly règles: MiseEnFormeConditionnelle;
  private readonly positions = new Map<number, { zones: Range[]; active: Cellule; x: number; y: number }>();

  constructor(readonly c: Classeur, private readonly rappels: RappelsGrille) {
    this.règles = new MiseEnFormeConditionnelle(c);
    this.element.setAttribute('role', 'grid');
    this.element.setAttribute('aria-label', 'Feuille de calcul');
    this.corps.tabIndex = 0;
    this.quarts = [[false, false], [false, true], [true, false], [true, true]].map(([haut, gauche]) => {
      const [element, couche, sélection, objets] = [el('div', `sg-quart${haut ? ' est-haut' : ''}${gauche ? ' est-gauche' : ''}`), el('div', 'sg-cells'), el('div', 'sg-selection'), el('div', 'sg-objets')];
      element.append(couche, objets, sélection);
      this.vue.append(element);
      return { element, couche, sélection, objets, haut, gauche, x: 0, y: 0, l: 0, h: 0 };
    });
    this.toile.append(this.vue);
    this.corps.append(this.toile);
    this.element.append(this.coin, this.têtesC, this.têtesL, this.corps);
    this.coin.title = 'Tout sélectionner';
    this.coin.addEventListener('mousedown', (e) => { e.preventDefault(); if (this.rappels.finirSaisie()) this.toutSélectionner(); this.focaliser(); });
    this.corps.addEventListener('scroll', () => this.programmer(), { passive: true });
    new ResizeObserver(() => this.programmer()).observe(this.corps);
    this.corps.addEventListener('mousedown', (e) => this.surSouris(e));
    this.corps.addEventListener('mousemove', (e) => { this.corps.style.cursor = this.surLeBord(e) ? 'move' : ''; });
    this.corps.addEventListener('dblclick', (e) => this.surDoubleClic(e));
    this.corps.addEventListener('keydown', (e) => this.rappels.surTouche(e));
    this.têtesC.addEventListener('mousedown', (e) => this.surTête(e, 'c'));
    this.têtesL.addEventListener('mousedown', (e) => this.surTête(e, 'r'));
    for (const t of [this.têtesC, this.têtesL]) t.addEventListener('dblclick', (e) => this.surDoubleClicTête(e));
    this.rendre();
  }

  get f(): Feuille { return this.c.f; }
  get zoom(): number { return this.zoomé; }
  set zoom(z: number) {
    if (z === this.zoomé) return;
    const [x, y] = [this.corps.scrollLeft / this.zoomé, this.corps.scrollTop / this.zoomé];
    this.zoomé = z;
    this.rendre();
    [this.corps.scrollLeft, this.corps.scrollTop] = [x * z, y * z];
    this.rendre();
  }

  focaliser(): void { this.corps.focus({ preventScroll: true }); }

  // ---------- Sélection ----------

  /** La dernière zone sélectionnée. */
  range(): Range { return this.zones[this.zones.length - 1]; }
  /** Vrai si la sélection n'est qu'une cellule (ou une cellule fusionnée). */
  seule(): boolean {
    if (this.zones.length > 1) return false;
    const z = this.range();
    const m = this.c.fusionDe(z.r1, z.c1);
    return uneSeule(z) || (!!m && même(m, z));
  }
  /** « B2 », « B2:D5 », « B:C »… */
  nomDeLaSélection(): string {
    if (this.seule()) return address(this.active.r, this.active.c);
    return this.zones.map(écrireZone).join(';');
  }

  select(active: Cellule, focus: Cellule = active, montrer = true): void {
    const [r, c] = [entre(active.r, 0, MAX_ROWS - 1), entre(active.c, 0, MAX_COLS - 1)];
    this.tête = { r: entre(focus.r, 0, MAX_ROWS - 1), c: entre(focus.c, 0, MAX_COLS - 1) };
    const m = this.c.fusionDe(r, c);
    this.active = m ? { r: m.r1, c: m.c1 } : { r, c };
    this.zones = [this.c.élargir(normaliserRange(r, c, this.tête.r, this.tête.c))];
    if (montrer) this.montrer(this.tête);
    this.aprèsSélection();
  }
  /** Choisit des zones entières ; la cellule active est la première de la dernière. */
  choisir(zones: Range[], active?: Cellule, montrer = true): void {
    if (!zones.length) return;
    this.zones = zones.map((z) => this.c.élargir(z));
    const z = this.range();
    this.active = active ?? { r: z.r1, c: z.c1 };
    this.tête = { r: z.r2, c: z.c2 };
    if (montrer) this.montrer(this.active);
    this.aprèsSélection();
  }
  private ajouter(z: Range, active: Cellule): void {
    this.zones = [...this.zones.slice(0, -1), this.c.élargir(z)];
    this.active = active;
    this.aprèsSélection();
  }
  toutSélectionner(): void {
    this.choisir([{ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }], this.active, false);
  }
  private aprèsSélection(): void {
    this.agrandir(this.tête);
    this.programmer();
    this.placerSélection();
    this.rappels.surSélection();
  }
  /** La feuille s'agrandit quand on s'approche de son bord. */
  private agrandir({ r, c }: Cellule): void {
    if (r < MAX_ROWS - 1 && r >= this.lignes - 2) { this.lignes = Math.min(MAX_ROWS, r + 60); this.préparée = ''; }
    if (c < MAX_COLS - 1 && c >= this.colonnes - 2) { this.colonnes = Math.min(MAX_COLS, c + 12); this.préparée = ''; }
  }

  private masquée(axe: 'r' | 'c', i: number): boolean {
    return axe === 'r' ? !!(this.f.lignes[i]?.m || this.f.lignes[i]?.f) : !!this.f.colonnes[i]?.m;
  }
  private suivante(axe: 'r' | 'c', de: number, sens: number): number {
    const max = (axe === 'r' ? MAX_ROWS : MAX_COLS) - 1;
    let i = de + sens;
    while (i > 0 && i < max && this.masquée(axe, i)) i += sens;
    return i < 0 || i > max || this.masquée(axe, i) ? de : i;
  }
  déplacer(dr: number, dc: number, étendre = false): void {
    const base = étendre ? this.tête : this.active;
    const m = étendre ? null : this.c.fusionDe(base.r, base.c);
    let { r, c } = base;
    for (let n = Math.abs(dr); n > 0; n--) r = this.suivante('r', m && dr > 0 && r === base.r ? m.r2 : r, Math.sign(dr));
    for (let n = Math.abs(dc); n > 0; n--) c = this.suivante('c', m && dc > 0 && c === base.c ? m.c2 : c, Math.sign(dc));
    if (étendre) this.select(this.active, { r, c });
    else this.select({ r, c });
  }
  /** Entrée et Tab : la cellule active avance ; dans une sélection de plusieurs cellules, elle y reste. */
  avancer(dr: number, dc: number): void {
    const z = this.c.borner(this.range());
    if (this.seule() || this.zones.length > 1) { this.déplacer(dr, dc); return; }
    let { r, c } = this.active;
    do {
      r += dr;
      c += dc;
      if (r > z.r2) { r = z.r1; c = c >= z.c2 ? z.c1 : c + 1; }
      if (r < z.r1) { r = z.r2; c = c <= z.c1 ? z.c2 : c - 1; }
      if (c > z.c2) { c = z.c1; r = r >= z.r2 ? z.r1 : r + 1; }
      if (c < z.c1) { c = z.c2; r = r <= z.r1 ? z.r2 : r - 1; }
    } while ((this.masquée('r', r) || this.masquée('c', c)) && (r !== this.active.r || c !== this.active.c));
    this.active = { r, c };
    this.montrer(this.active);
    this.aprèsSélection();
  }
  /** Ctrl + flèche : jusqu'au bout du bloc de cellules remplies. */
  sauter(dr: number, dc: number, étendre: boolean): void {
    const base = étendre ? this.tête : this.active;
    const plein = (r: number, c: number) => this.c.contenu(r, c) !== undefined || this.c.valeur(r, c) !== null;
    const { r: R, c: C } = this.c.étendue();
    let { r, c } = base;
    const [maxR, maxC] = [MAX_ROWS - 1, MAX_COLS - 1];
    const dedans = () => r + dr >= 0 && c + dc >= 0 && r + dr <= maxR && c + dc <= maxC;
    if (dedans()) {
      if (plein(r, c) && plein(r + dr, c + dc)) while (dedans() && plein(r + dr, c + dc)) { r += dr; c += dc; }
      else {
        do { r += dr; c += dc; } while (dedans() && !plein(r, c) && (dr > 0 ? r <= R : dc > 0 ? c <= C : true));
        // Plus rien de ce côté : le bord des cellules affichées, plutôt que la ligne 1 048 576.
        if (!plein(r, c)) { if (dr > 0) r = Math.max(base.r, this.lignes - 3); else if (dc > 0) c = Math.max(base.c, this.colonnes - 3); }
      }
    }
    if (étendre) this.select(this.active, { r, c });
    else this.select({ r, c });
  }
  /** Le nombre de lignes visibles, pour Page suivante. */
  get page(): number { return Math.max(1, Math.floor((this.corps.clientHeight / this.zoomé - this.y.position(this.f.figer?.l ?? 0)) / this.y.défaut) - 1); }

  // ---------- Géométrie ----------

  private préparer(): void {
    const { f, c } = this;
    const e = c.étendue();
    const objets = f.objets.reduce((m, o) => ({ r: Math.max(m.r, o.r + Math.ceil(o.h / 15)), c: Math.max(m.c, o.c + Math.ceil(o.l / 50)) }), { r: 0, c: 0 });
    const lignes = Math.min(MAX_ROWS, Math.max(this.lignes, DEFAULT_ROWS, e.r + 100, objets.r));
    const colonnes = Math.min(MAX_COLS, Math.max(this.colonnes, DEFAULT_COLS, e.c + 10, objets.c));
    const marque = `${f.id}:${c.version}:${lignes}:${colonnes}`;
    if (marque === this.préparée) return;
    this.préparée = marque;
    [this.lignes, this.colonnes] = [lignes, colonnes];
    this.mesurer();
  }
  /** Refait les positions des lignes et des colonnes. */
  private mesurer(): void {
    const { f, c } = this;
    const x = new Map<number, number>();
    for (const k of Object.keys(f.colonnes)) x.set(Number(k), c.largeur(Number(k)));
    const y = new Map(hauteursAutomatiques(c, f));
    for (const [k, i] of Object.entries(f.lignes)) if (i.m || i.f) y.set(Number(k), 0); else if (i.h) y.set(Number(k), i.h);
    this.x = new Axe(c.largeurDéfaut(), x, this.colonnes);
    this.y = new Axe(f.hauteurDefaut ?? ROW_HEIGHT, y, this.lignes);
  }
  hauteur(r: number): number { this.préparer(); return this.y.taille(r); }
  /** La place d'une zone sur la feuille. */
  boîte(z: Range): { x: number; y: number; l: number; h: number } {
    this.préparer();
    const [x, y] = [this.x.position(z.c1), this.y.position(z.r1)];
    return { x, y, l: this.x.position(Math.min(z.c2, MAX_COLS - 1) + 1) - x, h: this.y.position(Math.min(z.r2, MAX_ROWS - 1) + 1) - y };
  }
  /** Le défilement, en pixels de la feuille. */
  private get défilé(): { x: number; y: number } { return { x: this.corps.scrollLeft / this.zoomé, y: this.corps.scrollTop / this.zoomé }; }
  private get figé(): { x: number; y: number } { return { x: this.x.position(this.f.figer?.c ?? 0), y: this.y.position(this.f.figer?.l ?? 0) }; }
  /** Un point de l'écran → un point de la feuille. */
  point(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const b = this.corps.getBoundingClientRect();
    const [px, py] = [(e.clientX - b.left) / this.zoomé, (e.clientY - b.top) / this.zoomé];
    const [d, f] = [this.défilé, this.figé];
    return { x: px < f.x ? px : px + d.x, y: py < f.y ? py : py + d.y };
  }
  viser(e: { clientX: number; clientY: number }): Cellule {
    const p = this.point(e);
    return { r: this.y.à(p.y), c: this.x.à(p.x) };
  }
  /** Un point de la feuille → la cellule qui le contient et l'écart avec son coin. */
  ancrer(x: number, y: number): { r: number; c: number; dx: number; dy: number } {
    const [r, c] = [this.y.à(Math.max(0, y)), this.x.à(Math.max(0, x))];
    return { r, c, dx: Math.round(Math.max(0, x) - this.x.position(c)), dy: Math.round(Math.max(0, y) - this.y.position(r)) };
  }
  /** La place d'une cellule dans la vue (pour y poser la saisie ou un menu). */
  dansLaVue(z: Range): { x: number; y: number; l: number; h: number } {
    const b = this.boîte(z);
    const [d, f] = [this.défilé, this.figer()];
    return { ...b, x: z.c1 < f.c ? b.x : b.x - d.x, y: z.r1 < f.l ? b.y : b.y - d.y };
  }
  private figer(): { l: number; c: number } { return this.f.figer ?? { l: 0, c: 0 }; }

  montrer({ r, c }: Cellule): void {
    this.agrandir({ r, c });
    this.préparer();
    this.dimensionner();
    const { l: L, c: C } = this.figer();
    const [d, f, z] = [this.défilé, this.figé, this.zoomé];
    const [W, H] = [this.corps.clientWidth / z, this.corps.clientHeight / z];
    const b = this.boîte(this.c.fusionDe(r, c) ?? { r1: r, c1: c, r2: r, c2: c });
    if (c >= C) {
      if (b.x < d.x + f.x) this.corps.scrollLeft = (b.x - f.x) * z;
      else if (b.x + b.l > d.x + W) this.corps.scrollLeft = Math.min(b.x - f.x, b.x + b.l - W + 2) * z;
    }
    if (r >= L) {
      if (b.y < d.y + f.y) this.corps.scrollTop = (b.y - f.y) * z;
      else if (b.y + b.h > d.y + H) this.corps.scrollTop = Math.min(b.y - f.y, b.y + b.h - H + 2) * z;
    }
  }

  /** À appeler quand on change de feuille : chacune garde sa sélection et son défilement. */
  changerDeFeuille(i: number): void {
    this.mémoriser();
    this.c.active = i;
    this.retrouver();
  }
  /** Retient la sélection et le défilement de la feuille montrée. */
  mémoriser(): void {
    this.positions.set(this.f.id, { zones: this.zones, active: this.active, x: this.corps.scrollLeft, y: this.corps.scrollTop });
  }
  /** Remet la sélection et le défilement de la feuille montrée. */
  retrouver(): void {
    const p = this.positions.get(this.f.id);
    [this.lignes, this.colonnes, this.préparée] = [DEFAULT_ROWS, DEFAULT_COLS, ''];
    this.zones = p?.zones ?? [{ r1: 0, c1: 0, r2: 0, c2: 0 }];
    this.active = p?.active ?? { r: 0, c: 0 };
    this.tête = { r: this.range().r2, c: this.range().c2 };
    this.agrandir({ r: Math.min(this.active.r, MAX_ROWS), c: this.active.c });
    this.rendre();
    [this.corps.scrollLeft, this.corps.scrollTop] = [p?.x ?? 0, p?.y ?? 0];
    this.rendre();
    this.rappels.surSélection();
  }
  oublierPositions(): void { this.positions.clear(); }

  // ---------- Affichage ----------

  programmer(): void {
    this.image ||= requestAnimationFrame(() => { this.image = 0; this.rendre(); });
  }
  /** Après un changement du classeur : tout est redessiné. */
  actualiser(): void {
    if (this.image) { cancelAnimationFrame(this.image); this.image = 0; }
    this.rendre();
  }
  private dimensionner(): void {
    const z = this.zoomé;
    this.toile.style.width = `${this.x.position(this.colonnes) * z}px`;
    this.toile.style.height = `${this.y.position(this.lignes) * z}px`;
  }

  private rendre(): void {
    this.préparer();
    const z = this.zoomé;
    const [W, H] = [this.corps.clientWidth / z, this.corps.clientHeight / z];
    // La feuille continue tant qu'on avance, et remplit toujours la fenêtre.
    const { x, y } = this.défilé;
    const [plusC, plusL] = [x + W - this.x.position(this.colonnes), y + H - this.y.position(this.lignes)];
    if ((plusC >= -1 && this.colonnes < MAX_COLS) || (plusL >= -1 && this.lignes < MAX_ROWS)) {
      if (plusC >= -1) this.colonnes = Math.min(MAX_COLS, this.colonnes + Math.ceil(Math.max(0, plusC) / this.x.défaut) + 8);
      if (plusL >= -1) this.lignes = Math.min(MAX_ROWS, this.lignes + Math.ceil(Math.max(0, plusL) / this.y.défaut) + 50);
      this.préparer();
    }
    this.dimensionner();
    const [d, f, { l: L, c: C }] = [this.défilé, this.figé, this.figer()];
    Object.assign(this.vue.style, { width: `${W}px`, height: `${H}px`, zoom: String(z), fontFamily: familleDe(this.c.police), fontSize: `${this.c.taille}pt` });
    for (const q of this.quarts) {
      const visible = (!q.haut || L > 0) && (!q.gauche || C > 0);
      q.element.hidden = !visible;
      if (!visible) { q.couche.replaceChildren(); q.objets.replaceChildren(); q.sélection.replaceChildren(); continue; }
      Object.assign(q, { x: q.gauche ? 0 : f.x + d.x, y: q.haut ? 0 : f.y + d.y, l: Math.max(0, q.gauche ? f.x : W - f.x), h: Math.max(0, q.haut ? f.y : H - f.y) });
      Object.assign(q.element.style, { left: `${q.gauche ? 0 : f.x}px`, top: `${q.haut ? 0 : f.y}px`, width: `${q.l}px`, height: `${q.h}px` });
      const [r0, c0] = [q.haut ? 0 : Math.max(L, this.y.à(q.y)), q.gauche ? 0 : Math.max(C, this.x.à(q.x))];
      const [r1, c1] = [q.haut ? L - 1 : Math.min(this.lignes - 1, this.y.à(q.y + q.h)), q.gauche ? C - 1 : Math.min(this.colonnes - 1, this.x.à(q.x + q.l))];
      q.couche.replaceChildren(this.cellules(q, { r1: r0, c1: c0, r2: r1, c2: c1 }));
      this.rappels.objets(q);
    }
    this.rendreTêtes(W, H);
    this.placerSélection();
  }

  /** Les cellules visibles d'un quart. */
  private cellules(q: Quart, z: Range): DocumentFragment {
    const { c: cl, f } = this;
    const morceau = document.createDocumentFragment();
    const bordures = cl.styles.some((s) => s.g);
    const filtre = f.filtre ? lireZone(f.filtre.zone) : null;
    const quadrillage = !f.sansQuadrillage;
    const vide = (r: number, c: number) => cl.contenu(r, c) === undefined && cl.valeur(r, c) === null && !cl.fusionDe(r, c);
    const colonnes: number[] = [];
    for (let c = z.c1; c <= z.c2; c++) if (this.x.taille(c)) colonnes.push(c);
    const faites = new Set<string>();
    for (let r = z.r1; r <= z.r2; r++) {
      if (!this.y.taille(r)) continue;
      const effacés = new Set<number>(); // traits cachés sous un texte qui déborde
      const ligne: { d: HTMLElement; c2: number }[] = [];
      const poser = (rr: number, c: number, horsVue = false) => {
        const m = f.fusions.length ? cl.fusionDe(rr, c) : null;
        if (m) {
          const k = `${m.r1}:${m.c1}`;
          if (faites.has(k)) return;
          faites.add(k);
        }
        const zone = m ?? { r1: rr, c1: c, r2: rr, c2: c };
        const [r0, c0] = [zone.r1, zone.c1];
        const b = m ? this.boîte(m) : { x: this.x.position(c), y: this.y.position(rr), l: this.x.taille(c), h: this.y.taille(rr) };
        const base = cl.style(r0, c0);
        const effet = f.regles.length ? this.règles.effet(r0, c0) : null;
        const lue = cl.affiché(r0, c0);
        const brut = this.formules ? cl.contenu(r0, c0) : undefined;
        const { texte, couleur, valeur } = typeof brut === 'string' && brut.startsWith('=') ? { texte: cl.saisie(r0, c0), couleur: undefined, valeur: brut } : lue;
        const s: Style = couleur || effet?.style ? { ...base, ...(couleur ? { c: couleur } : {}), ...effet?.style } : base;
        const d = document.createElement('div');
        d.className = 'sg-cell';
        d.dataset.r = String(r0);
        d.dataset.c = String(c0);
        let css = `left:${b.x - q.x}px;top:${b.y - q.y}px;width:${b.l}px;height:${b.h}px;${texteEnCss({ ...s, p: undefined })}${s.p ? `font-family:${familleDe(s.p)};` : ''}`;
        const alignement = s.a ?? alignementDe(valeur);
        css += `text-align:${alignement};`;
        if (s.v) css += `align-items:${s.v === 'top' ? 'flex-start' : 'center'};`;
        // Chaque cellule dessine son bord droit et son bord bas ; le premier rang et la première colonne ferment la feuille.
        const g = s.g;
        if (bordures) {
          const droite = cl.style(r0, zone.c2).g?.d ?? cl.style(r0, zone.c2 + 1).g?.g;
          const bas = cl.style(zone.r2, c0).g?.b ?? cl.style(zone.r2 + 1, c0).g?.h;
          if (droite) css += `border-right:${bordEnCss(droite)};`;
          if (bas) css += `border-bottom:${bordEnCss(bas)};`;
          if (g?.h && r0 === 0) css += `border-top:${bordEnCss(g.h)};`;
          if (g?.g && c0 === 0) css += `border-left:${bordEnCss(g.g)};`;
        }
        if (!quadrillage) d.classList.add('sans-trait');
        else if (s.f) d.classList.add('est-remplie');
        const erreur = typeof valeur === 'object' && valeur !== null;
        if (erreur) { d.classList.add('sg-error'); d.title = cl.explication(r0, c0) ?? ''; }
        const ajouts = this.décorer(d, r0, c0, effet, filtre, base, valeur);
        css += ajouts.css;
        if (texte && !ajouts.sansTexte) {
          const t = el('span', 'sg-texte');
          let affiché = texte;
          const gauche = (s.d ?? 0) * 9;
          if (gauche) css += `padding-${alignement === 'right' ? 'right' : 'left'}:${3 + gauche}px;`;
          if (s.w) t.classList.add('renvoi');
          if (s.r) { t.classList.add('tournée'); t.style.transform = `rotate(${-s.r}deg)`; css += 'overflow:visible;z-index:1;'; }
          const place = b.l - 7 - gauche - ajouts.place;
          if (!s.w && !s.r) {
            const police = policeDe(s, cl);
            const voulue = largeurDe(texte, police);
            if (voulue > place) {
              if (typeof valeur === 'number') affiché = this.tasser(valeur, base.n, police, place);
              else if (typeof valeur === 'string' && !m && !texte.includes('\n')) {
                const manque = voulue + 6 - b.l + gauche;
                const chercher = (sens: number, besoin: number): { l: number; k: number } => {
                  let [l, k] = [0, c];
                  while (l < besoin && k + sens >= 0 && k + sens < this.colonnes && Math.abs(k - c) < 60 && vide(rr, k + sens)) { k += sens; l += this.x.taille(k); }
                  return { l, k };
                };
                const [dr, ga] = [alignement === 'left' || alignement === 'justify' ? chercher(1, manque) : alignement === 'center' ? chercher(1, manque / 2) : null, alignement === 'right' ? chercher(-1, manque) : alignement === 'center' ? chercher(-1, manque / 2) : null];
                const plus = dr && ga ? 2 * Math.min(dr.l, ga.l) : (dr?.l ?? 0) + (ga?.l ?? 0);
                if (plus) {
                  d.classList.add('déborde');
                  t.style.width = `${b.l + plus - 6}px`;
                  css += `justify-content:${dr && ga ? 'center' : ga ? 'flex-end' : 'flex-start'};`;
                  for (let k = Math.min(c, ga?.k ?? c); k < Math.max(c, dr?.k ?? c); k++) effacés.add(k);
                }
              }
            }
          }
          t.textContent = affiché;
          d.append(t);
        }
        d.style.cssText = css;
        if (horsVue && !d.classList.contains('déborde')) return;
        morceau.append(d);
        ligne.push({ d, c2: zone.c2 });
      };
      // Un texte qui commence hors de la vue peut déborder dedans.
      if (colonnes.length && !q.gauche && vide(r, colonnes[0])) for (let k = colonnes[0] - 1, n = 0; k >= 0 && n < 60; k--, n++) if (!vide(r, k)) { poser(r, k, true); break; }
      for (const c of colonnes) poser(r, c);
      const dernière = colonnes[colonnes.length - 1];
      if (dernière !== undefined && vide(r, dernière)) for (let k = dernière + 1, n = 0; k < this.colonnes && n < 60; k++, n++) if (!vide(r, k)) { if ((cl.style(r, k).a ?? 'left') !== 'left') poser(r, k, true); break; }
      for (const x of ligne) if (effacés.has(x.c2)) x.d.classList.add('sans-trait-droit');
    }
    return morceau;
  }

  /** Un nombre trop large : moins de décimales s'il n'a pas de format, sinon des dièses. */
  private tasser(v: number, code: string | undefined, police: string, place: number): string {
    if (!code || code === 'General') {
      for (let p = 10; p >= 1; p--) {
        const t = général(Number(v.toPrecision(p)));
        if (largeurDe(t, police) <= place && (Math.abs(v) < 1 || p >= String(Math.trunc(Math.abs(v))).length || t.includes('E'))) return t;
      }
    }
    return '#'.repeat(Math.max(1, Math.floor(place / largeurDe('#', police))));
  }

  /** Case à cocher, flèche de filtre, note, son, barre et icône de mise en forme conditionnelle. */
  private décorer(d: HTMLElement, r: number, c: number, effet: EffetDeRègle | null, filtre: Range | null, s: Style, valeur: CellValue): { css: string; place: number; sansTexte?: true } {
    const { f } = this;
    const k = clé(r, c);
    let [css, place] = ['', 0];
    if (effet?.barre) {
      const { de, a, couleur } = effet.barre;
      const barre = el('span', 'sg-barre');
      barre.style.cssText = `left:${Math.min(de, a) * 100}%;width:${Math.abs(a - de) * 100}%;background:${couleur};`;
      d.append(barre);
    }
    if (effet?.icône) { d.append(iconeDeRègle(effet.icône.jeu, effet.icône.rang)); place += 18; }
    if (f.validations.length && (valeur === null || typeof valeur === 'boolean') && validationDe(f, r, c)?.type === 'case') {
      const b = el('span', 'sg-case');
      b.dataset.quoi = 'case';
      b.setAttribute('role', 'checkbox');
      b.setAttribute('aria-checked', String(valeur === true));
      b.append(icône(valeur === true ? SquareCheck : Square, 16));
      css += `justify-content:${s.a === 'left' ? 'flex-start' : s.a === 'right' ? 'flex-end' : 'center'};`;
      d.append(b);
      return { css, place, sansTexte: true };
    }
    if (filtre && r === filtre.r1 && c >= filtre.c1 && c <= filtre.c2) {
      const b = el('span', 'sg-filtre');
      const actif = !!f.filtre!.colonnes[c - filtre.c1];
      b.dataset.quoi = 'filtre';
      b.classList.toggle('est-actif', actif);
      b.title = 'Trier et filtrer';
      b.append(icône(actif ? Funnel : ChevronDown, 12));
      d.append(b);
      place += 18;
      css += 'padding-right:20px;';
    }
    if (f.notes.has(k)) { const n = el('span', 'sg-note'); n.dataset.quoi = 'note'; d.append(n); }
    const média = f.media.get(k);
    if (média) {
      d.classList.add('sg-has-media');
      const p = el('span', 'sg-media');
      p.dataset.quoi = 'media';
      p.title = média.title;
      p.setAttribute('role', 'img');
      p.setAttribute('aria-label', `${média.kind === 'video' ? 'Vidéo' : 'Son'} : ${média.title}`);
      d.append(p);
      place += 18;
      css += 'padding-right:24px;';
    }
    return { css, place };
  }

  private rendreTêtes(W: number, H: number): void {
    const [d, f, { l: L, c: C }, z] = [this.défilé, this.figé, this.figer(), this.zoomé];
    const large = Math.max(48, 20 + String(this.lignes).length * 8);
    this.element.style.setProperty('--tete-l', `${large}px`);
    const partie = (axe: Axe, sorte: 'c' | 'r', de: number, à: number, décalage: number, début: number, fin: number): HTMLElement => {
      const p = el('div', `sg-heads sg-heads-${sorte}`);
      p.style.cssText = sorte === 'c' ? `left:${début * z}px;width:${Math.max(0, fin - début) * z}px;` : `top:${début * z}px;height:${Math.max(0, fin - début) * z}px;`;
      for (let i = de; i <= à; i++) {
        const t = axe.taille(i);
        if (!t) continue;
        const h = el('div', 'sg-head', sorte === 'c' ? colName(i) : String(i + 1));
        h.dataset[sorte] = String(i);
        const pos = (axe.position(i) - décalage) * z;
        h.style.cssText = sorte === 'c' ? `left:${pos}px;width:${t * z}px;` : `top:${pos}px;height:${t * z}px;line-height:${t * z - 1}px;`;
        if (i > 0 && !axe.taille(i - 1)) h.classList.add('après-masquée');
        const poignée = el('span', 'sg-resize');
        poignée.dataset[sorte] = String(i);
        h.append(poignée);
        p.append(h);
      }
      return p;
    };
    const fin = (axe: Axe, max: number, pos: number) => Math.min(max - 1, axe.à(pos));
    this.têtesC.replaceChildren(
      ...(C ? [partie(this.x, 'c', 0, C - 1, 0, 0, f.x)] : []),
      partie(this.x, 'c', Math.max(C, this.x.à(f.x + d.x)), fin(this.x, this.colonnes, d.x + W), f.x + d.x, f.x, W),
    );
    this.têtesL.replaceChildren(
      ...(L ? [partie(this.y, 'r', 0, L - 1, 0, 0, f.y)] : []),
      partie(this.y, 'r', Math.max(L, this.y.à(f.y + d.y)), fin(this.y, this.lignes, d.y + H), f.y + d.y, f.y, H),
    );
  }

  /** Dessine la sélection, la poignée de recopie, la zone copiée et les repères de formule. */
  placerSélection(): void {
    const z = this.range();
    for (const q of this.quarts) {
      if (q.element.hidden) continue;
      const enfants: HTMLElement[] = [];
      const cadre = (zone: Range, classe: string): HTMLElement | null => {
        const b = this.boîte(zone);
        const [x1, y1, x2, y2] = [Math.max(b.x - q.x, -20), Math.max(b.y - q.y, -20), Math.min(b.x + b.l - q.x, q.l + 20), Math.min(b.y + b.h - q.y, q.h + 20)];
        if (x2 < 0 || y2 < 0 || x1 > q.l || y1 > q.h || x2 < x1 || y2 < y1) return null;
        const d = el('div', classe);
        d.style.cssText = `left:${x1 - 1}px;top:${y1 - 1}px;width:${x2 - x1 + 1}px;height:${y2 - y1 + 1}px;`;
        enfants.push(d);
        return d;
      };
      const seule = this.seule();
      if (!seule) for (const x of this.zones) cadre(x, 'sg-range');
      const active = cadre(this.c.fusionDe(this.active.r, this.active.c) ?? { r1: this.active.r, c1: this.active.c, r2: this.active.r, c2: this.active.c }, 'sg-active');
      if (active) active.dataset.address = address(this.active.r, this.active.c);
      if (this.zones.length === 1 && z.r2 < MAX_ROWS - 1 && z.c2 < MAX_COLS - 1) {
        const b = this.boîte(z);
        const [x, y] = [b.x + b.l - q.x, b.y + b.h - q.y];
        if (x > 0 && y > 0 && x <= q.l + 4 && y <= q.h + 4) {
          const p = el('div', 'sg-poignee');
          p.dataset.quoi = 'poignee';
          p.style.cssText = `left:${x - 4}px;top:${y - 4}px;`;
          enfants.push(p);
        }
      }
      if (active && seule && validationDe(this.f, this.active.r, this.active.c)?.type === 'liste') {
        const b = this.boîte(this.c.fusionDe(this.active.r, this.active.c) ?? { r1: this.active.r, c1: this.active.c, r2: this.active.r, c2: this.active.c });
        const fl = el('div', 'sg-fleche');
        fl.dataset.quoi = 'liste';
        fl.title = 'Choisir dans la liste';
        fl.append(icône(ChevronDown, 13));
        fl.style.cssText = `left:${b.x + b.l - q.x + 1}px;top:${b.y + b.h - q.y - 19}px;`;
        enfants.push(fl);
      }
      if (this.copiée?.feuille === this.f.id) cadre(this.copiée.zone, 'sg-copie');
      if (this.pointillé) cadre(this.pointillé, 'sg-apercu');
      for (const x of this.repères) { const d = cadre(x.zone, 'sg-repere'); d?.style.setProperty('--teinte', couleurDeRang(x.rang % 8)); }
      q.sélection.replaceChildren(...enfants);
    }
    const teinter = (hôte: HTMLElement, sorte: 'c' | 'r') => {
      for (const h of hôte.querySelectorAll<HTMLElement>('.sg-head')) {
        const i = Number(h.dataset[sorte]);
        h.classList.toggle('is-selected', this.zones.some((x) => (sorte === 'c' ? i >= x.c1 && i <= x.c2 : i >= x.r1 && i <= x.r2)));
        h.classList.toggle('is-full', this.zones.some((x) => (sorte === 'c' ? i >= x.c1 && i <= x.c2 && x.r1 === 0 && x.r2 >= MAX_ROWS - 1 : i >= x.r1 && i <= x.r2 && x.c1 === 0 && x.c2 >= MAX_COLS - 1)));
      }
    };
    teinter(this.têtesC, 'c');
    teinter(this.têtesL, 'r');
  }

  // ---------- Souris ----------

  /** Suit la souris jusqu'au relâchement ; la grille défile quand on dépasse ses bords. */
  private suivre(bouger: (e: MouseEvent) => void, finir: (e: MouseEvent | null) => void): void {
    let dernier: MouseEvent | null = null;
    const défiler = setInterval(() => {
      if (!dernier) return;
      const b = this.corps.getBoundingClientRect();
      const [f, z] = [this.figé, this.zoomé];
      const [dx, dy] = [dernier.clientX < b.left + f.x * z ? dernier.clientX - b.left - f.x * z : dernier.clientX > b.right - 16 ? dernier.clientX - b.right + 16 : 0, dernier.clientY < b.top + f.y * z ? dernier.clientY - b.top - f.y * z : dernier.clientY > b.bottom - 16 ? dernier.clientY - b.bottom + 16 : 0];
      // Une zone figée ne fait défiler que si l'on vient déjà de la partie qui défile.
      if (dx < 0 && this.corps.scrollLeft === 0 && dy === 0) return;
      if (!dx && !dy) return;
      if (dx > 0 || dy > 0) { const p = this.viser(dernier); this.agrandir(p); this.préparer(); this.dimensionner(); }
      this.corps.scrollBy(dx, dy);
      bouger(dernier);
    }, 50);
    const mouvement = (e: MouseEvent) => { dernier = e; bouger(e); };
    const fin = (e: MouseEvent | null) => {
      clearInterval(défiler);
      document.removeEventListener('mousemove', mouvement);
      document.removeEventListener('mouseup', fin);
      document.removeEventListener('keydown', touche, true);
      finir(e);
    };
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(null); } };
    document.addEventListener('mousemove', mouvement);
    document.addEventListener('mouseup', fin);
    document.addEventListener('keydown', touche, true);
  }

  /** Vrai si la souris est sur le trait qui entoure la sélection : elle se déplace alors en la tirant. */
  private surLeBord(e: MouseEvent): boolean {
    if (this.zones.length > 1 || (e.target as HTMLElement).closest('[data-quoi], .sg-objet, .sg-saisie')) return false;
    const z = this.range();
    if (z.r2 >= MAX_ROWS - 1 || z.c2 >= MAX_COLS - 1) return false;
    const [p, b] = [this.point(e), this.boîte(z)];
    const t = 3 / this.zoomé;
    const dans = p.x > b.x - t && p.x < b.x + b.l + t && p.y > b.y - t && p.y < b.y + b.h + t;
    return dans && !(p.x > b.x + t && p.x < b.x + b.l - t && p.y > b.y + t && p.y < b.y + b.h - t);
  }

  private surSouris(e: MouseEvent): void {
    const cible = e.target as HTMLElement;
    if (cible.closest('.sg-saisie, .sg-objet')) return;
    const b = this.corps.getBoundingClientRect();
    if (e.clientX - b.left >= this.corps.clientWidth || e.clientY - b.top >= this.corps.clientHeight) return; // barre de défilement
    const quoi = cible.closest<HTMLElement>('[data-quoi]')?.dataset.quoi;
    const visée = this.viser(e);
    if (e.button === 2) {
      if (!this.zones.some((z) => contient(z, visée.r, visée.c)) && this.rappels.finirSaisie()) this.select(visée, visée, false);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    if (this.rappels.désigner(normaliserRange(visée.r, visée.c, visée.r, visée.c), true)) {
      this.suivre((m) => { const p = this.viser(m); this.rappels.désigner(normaliserRange(visée.r, visée.c, p.r, p.c), false); }, () => {});
      return;
    }
    if (!this.rappels.finirSaisie()) return;
    this.focaliser();
    if (quoi === 'poignee') return this.tirerPoignée();
    if (quoi === 'liste') return this.rappels.surAction('liste', this.active, cible.closest<HTMLElement>('[data-quoi]')!);
    if (!e.shiftKey && !e.ctrlKey && this.surLeBord(e)) return this.tirerZone(visée, e);
    const cellule = cible.closest<HTMLElement>('.sg-cell');
    const place = cellule && quoi ? { r: Number(cellule.dataset.r), c: Number(cellule.dataset.c) } : visée;
    if (quoi === 'filtre' || quoi === 'media' || quoi === 'case') {
      this.select(place, place, false);
      if (quoi === 'case') { this.basculerCase(); return; }
      const ancre = this.vue.querySelector<HTMLElement>(`.sg-cell[data-r="${place.r}"][data-c="${place.c}"] [data-quoi="${quoi}"]`) ?? cible;
      return this.rappels.surAction(quoi, place, ancre);
    }
    if (e.ctrlKey && !e.shiftKey && this.f.liens.has(clé(visée.r, visée.c))) return this.rappels.surAction('lien', visée, cible);
    if (e.shiftKey) this.select(this.active, visée, false);
    else if (e.ctrlKey || e.metaKey) { this.zones = [...this.zones, normaliserRange(visée.r, visée.c, visée.r, visée.c)]; this.ajouter(this.range(), visée); }
    else this.select(visée, visée, false);
    const plusieurs = this.zones.length > 1;
    const départ = e.shiftKey ? this.active : visée;
    let avant = visée;
    this.suivre((m) => {
      const p = this.viser(m);
      if (p.r === avant.r && p.c === avant.c) return;
      avant = p;
      if (plusieurs) { this.tête = p; this.ajouter(normaliserRange(départ.r, départ.c, p.r, p.c), départ); }
      else this.select(départ, p, false);
    }, () => {});
  }

  basculerCase(): void {
    const { c, f } = this;
    const cases = c.borner(this.range());
    const valeur = c.valeur(this.active.r, this.active.c) !== true;
    c.enBloc(() => { for (let r = cases.r1; r <= cases.r2; r++) for (let k = cases.c1; k <= cases.c2; k++) if (validationDe(f, r, k)?.type === 'case') c.poser(r, k, valeur); });
    if (uneSeule(this.range())) c.poser(this.active.r, this.active.c, valeur);
    this.rappels.surChangement();
  }

  /** La poignée de recopie : tirée d'un côté, elle recopie ou continue la série. */
  private tirerPoignée(): void {
    const source = this.range();
    let cible: Range | null = null;
    this.suivre((m) => {
      const p = this.viser(m);
      const [bas, droite, haut, gauche] = [p.r - source.r2, p.c - source.c2, source.r1 - p.r, source.c1 - p.c];
      const plus = Math.max(bas, droite, haut, gauche);
      cible = plus <= 0 ? null : plus === bas ? { ...source, r2: p.r } : plus === droite ? { ...source, c2: p.c } : plus === haut ? { ...source, r1: p.r } : { ...source, c1: p.c };
      this.pointillé = cible;
      this.placerSélection();
    }, (e) => {
      this.pointillé = null;
      if (cible && e) this.recopierVers(cible, e.ctrlKey ? 'copie' : 'auto');
      else this.placerSélection();
    });
  }
  recopierVers(cible: Range, mode: 'auto' | 'copie' | 'série' = 'auto'): void {
    recopier(this.c, this.range(), cible, mode);
    this.zones = [cible];
    this.tête = { r: cible.r2, c: cible.c2 };
    this.rappels.surChangement();
  }

  private tirerZone(départ: Cellule, _e: MouseEvent): void {
    const z = this.range();
    let vers: Range | null = null;
    this.suivre((m) => {
      const p = this.viser(m);
      const [r, c] = [entre(z.r1 + p.r - départ.r, 0, MAX_ROWS - 1 - (z.r2 - z.r1)), entre(z.c1 + p.c - départ.c, 0, MAX_COLS - 1 - (z.c2 - z.c1))];
      vers = r === z.r1 && c === z.c1 ? null : { r1: r, c1: c, r2: r + z.r2 - z.r1, c2: c + z.c2 - z.c1 };
      this.pointillé = vers;
      this.placerSélection();
    }, (e) => {
      this.pointillé = null;
      if (vers && e) {
        if (this.c.déplacer(z, vers.r1, vers.c1)) { this.choisir([vers], undefined, false); this.rappels.surChangement(); }
      } else {
        this.placerSélection();
        // Un simple clic sur le bord choisit la cellule visée.
        if (e && !uneSeule(z)) this.select(départ, départ, false);
      }
    });
  }

  private surDoubleClic(e: MouseEvent): void {
    const cible = e.target as HTMLElement;
    if (cible.closest('.sg-saisie, .sg-objet')) return;
    const quoi = cible.closest<HTMLElement>('[data-quoi]')?.dataset.quoi;
    if (quoi === 'poignee') {
      // Recopie jusqu'en bas du tableau voisin, comme Excel.
      const z = this.range();
      const voisin = [z.c1 - 1, z.c2 + 1].find((c) => c >= 0 && c < MAX_COLS && this.c.valeur(z.r2, c) !== null);
      if (voisin === undefined) return;
      let bas = z.r2;
      while (bas < MAX_ROWS - 1 && this.c.valeur(bas + 1, voisin) !== null) bas++;
      if (bas > z.r2) this.recopierVers({ ...z, r2: bas });
      return;
    }
    if (quoi && quoi !== 'note') return;
    this.rappels.écrire(this.active);
  }

  private surTête(e: MouseEvent, sorte: 'c' | 'r'): void {
    const cible = e.target as HTMLElement;
    const i = Number(cible.closest<HTMLElement>('.sg-head')?.dataset[sorte]);
    if (Number.isNaN(i)) return;
    const [axe, colonne] = [sorte === 'c' ? this.x : this.y, sorte === 'c'];
    const entière = (a: number, b: number): Range => (colonne ? { r1: 0, c1: Math.min(a, b), r2: MAX_ROWS - 1, c2: Math.max(a, b) } : { r1: Math.min(a, b), c1: 0, r2: Math.max(a, b), c2: MAX_COLS - 1 });
    const dans = this.zones.some((z) => (colonne ? z.r1 === 0 && z.r2 >= MAX_ROWS - 1 && i >= z.c1 && i <= z.c2 : z.c1 === 0 && z.c2 >= MAX_COLS - 1 && i >= z.r1 && i <= z.r2));
    if (e.button === 2) { if (!dans && this.rappels.finirSaisie()) this.choisir([entière(i, i)], undefined, false); return; }
    if (e.button !== 0) return;
    e.preventDefault();
    if (cible.classList.contains('sg-resize')) {
      if (!this.rappels.finirSaisie()) return;
      const départ = colonne ? e.clientX : e.clientY;
      const avant = axe.taille(i);
      const cibles = dans ? this.zones.filter((z) => (colonne ? z.r2 >= MAX_ROWS - 1 : z.c2 >= MAX_COLS - 1)) : [entière(i, i)];
      let taille = avant;
      this.suivre((m) => {
        taille = Math.round(entre(avant + ((colonne ? m.clientX : m.clientY) - départ) / this.zoomé, 0, 1500));
        if (colonne) this.c.réglerColonnes(i, i, taille < 4 ? { m: true } : { l: taille, m: undefined });
        else this.c.réglerLignes(i, i, taille < 4 ? { m: true } : { h: taille, m: undefined });
        this.préparée = '';
        this.actualiser();
      }, (fin) => {
        if (taille === avant) return;
        if (!fin) { this.c.abandonner(); this.préparée = ''; this.actualiser(); return; }
        for (const z of cibles) {
          if (colonne) this.c.réglerColonnes(z.c1, z.c2, taille < 4 ? { m: true } : { l: taille, m: undefined });
          else this.c.réglerLignes(z.r1, z.r2, taille < 4 ? { m: true } : { h: taille, m: undefined });
        }
        this.préparée = '';
        this.rappels.surChangement();
      });
      return;
    }
    const visée = (m: MouseEvent) => (colonne ? this.viser({ clientX: m.clientX, clientY: 0 }).c : this.viser({ clientX: 0, clientY: m.clientY }).r);
    if (this.rappels.désigner(entière(i, i), true)) { this.suivre((m) => this.rappels.désigner(entière(i, visée(m)), false), () => {}); return; }
    if (!this.rappels.finirSaisie()) return;
    this.focaliser();
    const ancre = e.shiftKey ? (colonne ? this.active.c : this.active.r) : i;
    const premier = (): Cellule => { const v = this.viser({ clientX: this.corps.getBoundingClientRect().left + 1, clientY: this.corps.getBoundingClientRect().top + 1 }); return colonne ? { r: this.f.figer?.l ? 0 : v.r, c: ancre } : { r: ancre, c: this.f.figer?.c ? 0 : v.c }; };
    const avant = e.ctrlKey ? this.zones : [];
    const choisir = (à: number) => { this.zones = [...avant, entière(ancre, à)]; this.active = premier(); this.tête = colonne ? { r: this.active.r, c: à } : { r: à, c: this.active.c }; this.aprèsSélection(); };
    choisir(i);
    this.suivre((m) => choisir(visée(m)), () => {});
  }
  private surDoubleClicTête(e: MouseEvent): void {
    const cible = e.target as HTMLElement;
    if (!cible.classList.contains('sg-resize')) return;
    this.ajuster(cible.dataset.c !== undefined ? 'c' : 'r', Number(cible.dataset.c ?? cible.dataset.r));
  }
  /** Taille automatique des colonnes ou des lignes sélectionnées (ou d'une seule). */
  ajuster(sorte: 'c' | 'r', i?: number): void {
    const z = this.zones.find((x) => i === undefined || (sorte === 'c' ? x.r2 >= MAX_ROWS - 1 && i >= x.c1 && i <= x.c2 : x.c2 >= MAX_COLS - 1 && i >= x.r1 && i <= x.r2));
    const e = this.c.étendue();
    const [de, à] = z ? (sorte === 'c' ? [z.c1, Math.min(z.c2, e.c)] : [z.r1, Math.min(z.r2, e.r)]) : [i!, i!];
    if (sorte === 'r') this.c.réglerLignes(de, Math.max(de, à), { h: undefined, m: undefined });
    else for (let k = de; k <= à; k++) { const l = largeurVoulue(this.c, k, this.f); if (l) this.c.réglerColonnes(k, k, { l, m: undefined }); }
    this.préparée = '';
    this.rappels.surChangement();
  }

  /** Le tableau autour de la cellule active, puis toute la feuille. */
  sélectionnerTableau(): void {
    const t = zoneAutour(this.c, this.active.r, this.active.c);
    if (uneSeule(t) || même(t, this.range())) this.toutSélectionner();
    else this.choisir([t], this.active, false);
  }
}

/** Les icônes de la mise en forme conditionnelle : la forme compte autant que la couleur. */
export function iconeDeRègle(jeu: string, rang: 0 | 1 | 2): HTMLElement {
  const s = el('span', 'sg-icone');
  const [vert, jaune, rouge] = ['#2f9e44', '#e8a400', '#d92d20'];
  const teinte = [rouge, jaune, vert][rang];
  const svg = (corps: string) => { s.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">${corps}</svg>`; };
  if (jeu === 'fleches') svg(`<path d="M8 2l6 6h-3.5v6h-5V8H2z" fill="${teinte}" transform="rotate(${[180, 90, 0][rang]} 8 8)"/>`);
  else if (jeu === 'signes') svg(`<circle cx="8" cy="8" r="7" fill="${teinte}"/><path d="${['M5.5 5.5l5 5M10.5 5.5l-5 5', 'M8 4v5M8 11.2v.4', 'M4.8 8.3l2.2 2.2 4.2-4.6'][rang]}" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>`);
  else if (jeu === 'etoiles') svg(`<path d="M8 1.6l1.9 4 4.4.6-3.2 3 .8 4.3L8 11.4l-3.9 2.1.8-4.3-3.2-3 4.4-.6z" fill="${rang === 2 ? jaune : rang === 1 ? '#f6dc94' : 'none'}" stroke="${jaune}"/>`);
  else svg(`<circle cx="8" cy="8" r="6.5" fill="${teinte}"/>`);
  return s;
}
