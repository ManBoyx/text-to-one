import { estLigne, formeDe, proportions } from '../../shared/formes';
import { miseEnPage, origineDe, aspectDeCellule, styleDuParagraphe, retraitDeListe, type Origine } from '../../formats/slides/heritage';
import {
  cloner, estVideTexte, forme, ligne, nouvelId, sansVide, tousLesObjets, tousLesTextes, zoneDeTexte, type Cell, type GroupObject, type ImageObject, type LevelStyle, type Paragraph, type ParaStyle, type RunStyle, type ShapeObject, type Slide, type SlideObject, type SlidesDoc, type Stroke, type TableObject, type TextBody, type TextLayout,
} from '../../formats/slides/model';
import { détacher, dispositionDe, familleDePlace, nettoyerAnimations, placeDe } from '../../formats/slides/themes';
import { fr } from '../fr';
import { el } from '../ui/dom';
import { ÉditeurDeTexte } from './editeur-texte';
import { appliquerFond, contexteDeTexte, placerObjet, rendreDécor, rendreObjet, type Contexte } from './render';
import { fondDe } from '../../formats/slides/heritage';
import { aimanter, ancêtres, attaches, englobante, poseAbsolue, redimensionner, resserrer, tourner, trouver, versGroupe, type Boîte, type Pose, type Repère } from './reperes';

type Poignée = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const POIGNÉES: Poignée[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const TAILLE_MIN = 6;
const MARGE = 32;

export interface RappelsScène {
  doc(): SlidesDoc;
  diapo(): Slide;
  numéro(): number;
  /** Une action est terminée : à garder dans l'historique. */
  surChangement(): void;
  /** Le texte change sous les doigts : à enregistrer, sans étape d'historique par lettre. */
  surSaisie(): void;
  surSélection(): void;
  surZoom(pourcent: number): void;
  /** Un bouton d'un emplacement vide (« image », « tableau »…). */
  surOutil(id: string, objet: ShapeObject): void;
  surFichiers(fichiers: File[], point?: { x: number; y: number }): boolean;
}

/** Ce que la prochaine action de la souris va dessiner. */
export type Outil = { type: 'forme'; shape: string; bouts?: Pick<Stroke, 'head' | 'tail'> } | { type: 'texte' } | { type: 'libre' } | null;
export interface PlageDeCellules { r0: number; c0: number; r1: number; c1: number }
export type Alignement = 'gauche' | 'centre' | 'droite' | 'haut' | 'milieu' | 'bas';

interface Aspect { run: RunStyle; para: ParaStyle; mise: TextLayout; fill?: ShapeObject['fill']; stroke?: ShapeObject['stroke']; effets: Pick<SlideObject, 'shadow' | 'glow' | 'reflection' | 'opacity'> }

/** La zone d'édition d'une diapositive : sélection, déplacement, taille, rotation, texte en place, clavier. */
export class Scène {
  readonly element = el('div', 'stage');
  readonly cadre = el('div', 'stage-frame');
  readonly toile = el('div', 'stage-canvas');
  private readonly surcouche = el('div', 'stage-surcouche');
  private readonly cadreDeSélection = el('div', 'sel');
  private readonly bulle = el('div', 'stage-bulle');
  private ids: string[] = [];
  private groupeActif: string | null = null;
  private édition: { id: string; éditeur: ÉditeurDeTexte; cellule?: [number, number]; avant: string } | null = null;
  private plage: PlageDeCellules | null = null;
  private outil: Outil = null;
  private rognage: string | null = null;
  private pinceau: { aspect: Aspect; garder: boolean } | null = null;
  private échelle = 1;
  /** null : la diapositive entière tient dans la fenêtre. */
  private zoom: number | null = null;
  grille = false;
  aimant = true;
  repèresVisibles = true;

  constructor(private readonly r: RappelsScène) {
    this.element.tabIndex = 0;
    this.element.setAttribute('aria-label', fr.slides.stage);
    const bords = ['n', 'e', 's', 'w'].map((b) => el('div', `sel-bord sel-bord-${b}`));
    this.cadreDeSélection.append(...bords, ...POIGNÉES.map((p) => { const h = el('div', `handle handle-${p}`); h.dataset.h = p; return h; }), Object.assign(el('div', 'handle-rot'), { title: 'Faire pivoter' }));
    this.bulle.hidden = true;
    this.cadre.append(this.toile, this.bulle);
    this.element.append(this.cadre);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.ajuster()).observe(this.element);
    this.element.addEventListener('pointerdown', (e) => this.surPointeur(e));
    this.element.addEventListener('dblclick', (e) => this.surDoubleClic(e));
    this.element.addEventListener('keydown', (e) => this.surTouche(e));
    this.element.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
    this.element.addEventListener('drop', (e) => {
      const fichiers = [...(e.dataTransfer?.files ?? [])];
      if (!fichiers.length) return;
      const [x, y] = this.point(e);
      if (this.r.surFichiers(fichiers, { x, y })) { e.preventDefault(); e.stopPropagation(); }
    });
  }

  // ---------- Affichage ----------

  private get doc(): SlidesDoc { return this.r.doc(); }
  private get diapo(): Slide { return this.r.diapo(); }
  private contexte(): Contexte { return { doc: this.doc, diapo: this.diapo, numéro: this.r.numéro(), mode: 'édition' }; }

  /** Montre la diapositive courante ; la sélection ne garde que ce qui existe encore. */
  afficher(): void {
    this.terminerSaisie();
    this.rognage = null;
    this.ids = this.ids.filter((id) => trouver(this.diapo.objects, id));
    if (this.groupeActif && !trouver(this.diapo.objects, this.groupeActif)) this.groupeActif = null;
    this.dessiner();
    this.ajuster();
  }

  dessiner(): void {
    const c = this.contexte();
    this.toile.style.width = `${c.doc.width}px`;
    this.toile.style.height = `${c.doc.height}px`;
    appliquerFond(this.toile, fondDe(c.doc, c.diapo), c.doc.theme);
    const grille = el('div', 'stage-grille');
    grille.hidden = !this.grille;
    this.toile.replaceChildren(rendreDécor(c), grille, ...c.diapo.objects.map((o) => rendreObjet(o, c)), this.surcouche);
    this.dessinerSurcouche();
  }

  private dessinerObjet(id: string): void {
    const chemin = ancêtres(this.diapo.objects, id);
    const racine = chemin?.[0] ?? trouver(this.diapo.objects, id);
    const ancien = racine && this.élément(racine.id);
    if (racine && ancien) ancien.replaceWith(rendreObjet(racine, this.contexte()));
  }
  élément(id: string): HTMLElement | null { return this.toile.querySelector<HTMLElement>(`.obj[data-id="${id}"]`); }

  private ajuster(): void {
    const { width, height } = this.doc;
    const [largeur, hauteur] = [this.element.clientWidth - MARGE * 2, this.element.clientHeight - MARGE * 2];
    if (largeur <= 0 || hauteur <= 0) return;
    this.échelle = this.zoom ?? Math.max(0.1, Math.min(largeur / width, hauteur / height));
    this.cadre.style.width = `${width * this.échelle}px`;
    this.cadre.style.height = `${height * this.échelle}px`;
    this.toile.style.transform = `scale(${this.échelle})`;
    this.toile.style.setProperty('--inverse', String(1 / this.échelle));
    this.r.surZoom(Math.round(this.échelle * 100));
    this.element.dispatchEvent(new CustomEvent('zoom'));
  }
  zoomer(pourcent: number | null): void {
    this.zoom = pourcent === null ? null : Math.max(0.1, Math.min(4, pourcent / 100));
    this.ajuster();
  }
  get auto(): boolean { return this.zoom === null; }
  get échelleActuelle(): number { return this.échelle; }

  /** La position de la souris, en pixels de la diapositive. */
  point(e: { clientX: number; clientY: number }): [number, number] {
    const b = this.cadre.getBoundingClientRect();
    return [(e.clientX - b.left) / this.échelle, (e.clientY - b.top) / this.échelle];
  }

  // ---------- Sélection ----------

  sélection(): SlideObject[] { return this.ids.map((id) => trouver(this.diapo.objects, id)).filter((o): o is SlideObject => !!o); }
  objetSélectionné(): SlideObject | null { const s = this.sélection(); return s.length === 1 ? s[0] : null; }
  get enSaisie(): boolean { return !!this.édition; }
  get éditeur(): ÉditeurDeTexte | null { return this.édition?.éditeur ?? null; }
  get cellules(): PlageDeCellules | null { return this.édition?.cellule ? { r0: this.édition.cellule[0], c0: this.édition.cellule[1], r1: this.édition.cellule[0], c1: this.édition.cellule[1] } : this.plage; }
  get rogne(): boolean { return !!this.rognage; }
  get pinceauActif(): boolean { return !!this.pinceau; }
  get outilActif(): Outil { return this.outil; }
  /** Les objets du niveau où l'on travaille : la diapositive, ou le groupe ouvert. */
  frères(): SlideObject[] { const g = this.groupeActif ? trouver(this.diapo.objects, this.groupeActif) : null; return g?.type === 'group' ? g.children : this.diapo.objects; }
  parents(id: string): GroupObject[] { return ancêtres(this.diapo.objects, id) ?? []; }
  pose(o: SlideObject): Pose { return poseAbsolue(o, this.parents(o.id)); }

  sélectionner(ids: string[] | string | null, groupe: string | null = null): void {
    const liste = ids === null ? [] : typeof ids === 'string' ? [ids] : ids;
    if (JSON.stringify(liste) === JSON.stringify(this.ids) && groupe === this.groupeActif && !this.plage) return;
    this.terminerSaisie();
    this.rognage = null;
    this.plage = null;
    this.ids = liste;
    this.groupeActif = groupe;
    this.dessinerSurcouche();
    this.r.surSélection();
  }
  toutSélectionner(): void { this.sélectionner(this.frères().filter((o) => !o.hidden).map((o) => o.id), this.groupeActif); }

  /** Cadre, poignées, contours des membres d'une sélection multiple, repères de l'utilisateur. */
  dessinerSurcouche(): void {
    const s = this.sélection();
    const couche = this.surcouche;
    couche.replaceChildren();
    if (this.repèresVisibles) for (const [axe, liste] of [['v', this.doc.guides?.v ?? []], ['h', this.doc.guides?.h ?? []]] as const) liste.forEach((p, i) => { const g = el('div', `stage-guide stage-guide-${axe}`); g.dataset.guide = `${axe}${i}`; g.style[axe === 'v' ? 'left' : 'top'] = `${p}px`; couche.append(g); });
    if (this.groupeActif) { const g = trouver(this.diapo.objects, this.groupeActif); if (g) { const c = el('div', 'sel-groupe'); placerObjet(c, this.pose(g)); couche.append(c); } }
    this.cadreDeSélection.hidden = !s.length;
    if (!s.length) { this.cadreDeSélection.remove(); return; }
    const poses = s.map((o) => this.pose(o));
    const seul = s.length === 1 ? s[0] : null;
    if (!seul) for (const p of poses) { const c = el('div', 'sel-membre'); placerObjet(c, p); couche.append(c); }
    const boîte: Boîte & { rot?: number } = seul ? poses[0] : englobante(poses);
    placerObjet(this.cadreDeSélection, boîte as Pose);
    const c = this.cadreDeSélection;
    const uneLigne = seul?.type === 'shape' && estLigne(seul.shape) && !seul.path;
    c.classList.toggle('sel-ligne', uneLigne);
    c.classList.toggle('sel-saisie', !!this.édition);
    c.classList.toggle('sel-verrou', s.every((o) => o.locked));
    c.classList.toggle('sel-rogner', !!this.rognage);
    c.classList.toggle('sel-petite', Math.min(boîte.w, boîte.h) * this.échelle < 36);
    for (const x of c.querySelectorAll('.handle-adj, .handle-bout, .rogne-image')) x.remove();
    // Les curseurs des poignées suivent la rotation.
    const quart = Math.round(((boîte.rot ?? 0) % 180) / 45) % 4;
    const curseurs = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
    for (const h of c.querySelectorAll<HTMLElement>('.handle')) h.style.cursor = curseurs[({ n: 0, ne: 1, e: 2, se: 3, s: 0, sw: 1, w: 2, nw: 3 }[h.dataset.h as Poignée] + quart) % 4];
    if (uneLigne && seul) for (const [bout, fin] of [['from', false], ['to', true]] as const) {
      const h = el('div', `handle-bout${seul[bout] ? ' est-collé' : ''}`);
      h.dataset.bout = bout;
      h.style.left = (fin !== !!seul.flipH) ? '100%' : '0';
      h.style.top = (fin !== !!seul.flipV) ? '100%' : '0';
      c.append(h);
    }
    if (seul && (seul.type === 'shape' || seul.type === 'image') && !this.rognage && !(seul.type === 'shape' && seul.path)) {
      const f = formeDe(seul.shape ?? 'rect');
      const a = proportions(f, seul.adj);
      (f.id === (seul.shape ?? 'rect') ? (f.poignées ?? []) : []).forEach((p, i) => {
        const [x, y] = p.place(seul.w, seul.h, a);
        const h = el('div', 'handle-adj');
        h.dataset.adj = String(i);
        h.title = 'Régler la forme';
        h.style.left = `${seul.flipH ? seul.w - x : x}px`;
        h.style.top = `${seul.flipV ? seul.h - y : y}px`;
        c.append(h);
      });
    }
    if (this.rognage && seul?.type === 'image') {
      const [g, h, d, b] = seul.crop ?? [0, 0, 0, 0];
      const [W, H] = [seul.w / Math.max(0.01, 1 - g - d), seul.h / Math.max(0.01, 1 - h - b)];
      const image = el('img', 'rogne-image');
      image.src = seul.src;
      image.draggable = false;
      Object.assign(image.style, { left: `${-g * W}px`, top: `${-h * H}px`, width: `${W}px`, height: `${H}px`, transform: `scale(${seul.flipH ? -1 : 1}, ${seul.flipV ? -1 : 1})` });
      c.prepend(image);
    }
    couche.append(c);
    this.montrerCellules();
  }
  private montrerCellules(): void {
    for (const td of this.toile.querySelectorAll('td.est-choisie')) td.classList.remove('est-choisie');
    const o = this.objetSélectionné();
    if (!this.plage || o?.type !== 'table') return;
    const { r0, c0, r1, c1 } = this.plage;
    for (const td of this.élément(o.id)?.querySelectorAll<HTMLElement>('td') ?? []) { const [r, c] = [Number(td.dataset.r), Number(td.dataset.c)]; if (r >= r0 && r <= r1 && c >= c0 && c <= c1) td.classList.add('est-choisie'); }
  }

  // ---------- Souris ----------

  /** L'objet touché, au niveau où l'on travaille (dans le groupe ouvert, ses enfants). */
  private objetSous(cible: Element): string | null {
    const chaîne: string[] = [];
    for (let e = cible.closest<HTMLElement>('.stage-canvas .obj'); e; e = e.parentElement?.closest<HTMLElement>('.obj') ?? null) if (!e.closest('.slide-décor')) chaîne.unshift(e.dataset.id!);
    if (!chaîne.length) return null;
    if (this.groupeActif) { const i = chaîne.indexOf(this.groupeActif); return i >= 0 ? (chaîne[i + 1] ?? null) : chaîne[0]; }
    return chaîne[0];
  }

  private surPointeur(e: PointerEvent): void {
    const cible = e.target as HTMLElement;
    if (this.édition?.éditeur.vue.dom.contains(cible)) {
      // On place le curseur dans le texte ; dans un tableau, tirer jusqu'à une autre cellule choisit les cellules.
      const { id, cellule } = this.édition;
      if (cellule && e.button === 0) this.suivre(e, (m) => this.étendreCellules(id, cellule, m), () => undefined);
      return;
    }
    if (e.button === 2) {
      const id = this.objetSous(cible);
      const dansCellule = this.plage && cible.closest('td.est-choisie');
      if (id && !this.ids.includes(id)) this.sélectionner(id, this.parents(id).at(-1)?.id ?? null);
      else if (!id && !cible.closest('.sel')) this.sélectionner(null);
      if (!dansCellule) this.element.focus({ preventScroll: true });
      return;
    }
    if (e.button !== 0) return;
    // La barre de défilement n'est pas la diapositive.
    if (cible === this.element && (e.offsetX > this.element.clientWidth || e.offsetY > this.element.clientHeight)) return;
    const [x, y] = this.point(e);
    if (cible.closest('.ph-outil')) {
      const o = trouver(this.diapo.objects, this.objetSous(cible) ?? '');
      e.preventDefault();
      if (o?.type === 'shape') { this.sélectionner(o.id); this.r.surOutil(cible.closest<HTMLElement>('.ph-outil')!.dataset.inserer!, o); }
      return;
    }
    if (this.outil) { e.preventDefault(); this.terminerSaisie(); return this.tracer(e, x, y); }
    const poignée = cible.closest<HTMLElement>('.handle');
    if (cible.closest('.media-play')) {
      this.terminerSaisie();
      const id = this.objetSous(cible);
      if (id) this.sélectionner(id, this.groupeActif);
      this.element.focus({ preventScroll: true });
      return;
    }
    const saisie = this.édition?.id;
    this.terminerSaisie();
    e.preventDefault();
    this.element.focus({ preventScroll: true });
    if (cible.closest('.stage-guide')) return this.glisserGuide(e, cible.closest<HTMLElement>('.stage-guide')!.dataset.guide!);
    if (cible.closest('.handle-rot')) return this.tournerÀLaSouris(e);
    const adj = cible.closest<HTMLElement>('.handle-adj');
    if (adj) return this.réglerForme(e, Number(adj.dataset.adj));
    const bout = cible.closest<HTMLElement>('.handle-bout');
    if (bout) return this.déplacerBout(e, bout.dataset.bout as 'from' | 'to');
    if (poignée) return this.étirer(e, poignée.dataset.h as Poignée);
    if (cible.closest('.sel-bord')) return this.déplacer(e, null);
    if (this.rognage && cible.closest('.rogne-image')) return this.déplacerImageRognée(e);

    const id = this.objetSous(cible);
    const o = id ? trouver(this.diapo.objects, id) : null;
    if (!o || !id) {
      if (this.groupeActif && !cible.closest('.obj')) this.sélectionner(null);
      return this.encadrer(e, x, y);
    }
    if (this.pinceau) return this.peindre(id);
    const ajout = e.shiftKey || e.ctrlKey || e.metaKey;
    const déjà = this.ids.includes(id);
    // Dans un tableau déjà choisi, la souris travaille sur les cellules.
    const td = cible.closest<HTMLElement>('td');
    if (o.type === 'table' && déjà && this.ids.length === 1 && td && !ajout) return this.choisirCellules(e, o, td, saisie === o.id);
    if (ajout && !déjà) this.sélectionner([...this.ids, id], this.groupeActif);
    else if (!déjà) this.sélectionner(id, this.parents(id).at(-1)?.id ?? null);
    this.déplacer(e, déjà ? id : null, ajout);
  }

  private surDoubleClic(e: MouseEvent): void {
    const cible = e.target as HTMLElement;
    if (cible.closest('.media-play, .handle, .handle-rot') || this.outil) return;
    if (this.rognage) return this.rogner(false);
    if (this.édition) return;
    const id = this.objetSous(cible);
    const o = id ? trouver(this.diapo.objects, id) : null;
    if (!o || !id) return;
    if (o.type === 'group') {
      const dedans = [...(this.élément(id)?.querySelectorAll<HTMLElement>(':scope > .obj') ?? [])].find((x) => x.contains(cible));
      if (dedans?.dataset.id) this.sélectionner(dedans.dataset.id, id);
      return;
    }
    if (o.type === 'chart') { this.element.dispatchEvent(new CustomEvent('ouvrir-graphique')); return; }
    if (o.type === 'image') return this.rogner(true);
    if (o.type === 'shape') this.commencerSaisie(id, { x: e.clientX, y: e.clientY });
  }

  /** Suit la souris jusqu'à ce qu'on la relâche ; Échap ou la perte du pointeur annule. */
  private suivre(e: PointerEvent, bouger: (m: PointerEvent, dx: number, dy: number) => void, finir: (bougé: boolean, m: PointerEvent) => void): void {
    let bougé = false;
    const glisser = (m: PointerEvent) => {
      const [dx, dy] = [(m.clientX - e.clientX) / this.échelle, (m.clientY - e.clientY) / this.échelle];
      if (!bougé && Math.abs(m.clientX - e.clientX) + Math.abs(m.clientY - e.clientY) < 3) return;
      bougé = true;
      bouger(m, dx, dy);
    };
    const lâcher = (m: PointerEvent) => {
      window.removeEventListener('pointermove', glisser);
      window.removeEventListener('pointerup', lâcher);
      window.removeEventListener('pointercancel', lâcher);
      this.montrerRepères([]);
      this.bulle.hidden = true;
      finir(bougé, m);
    };
    window.addEventListener('pointermove', glisser);
    window.addEventListener('pointerup', lâcher);
    window.addEventListener('pointercancel', lâcher);
  }
  private dire(texte: string, m: PointerEvent): void {
    const b = this.cadre.getBoundingClientRect();
    this.bulle.textContent = texte;
    this.bulle.hidden = false;
    this.bulle.style.left = `${m.clientX - b.left + 16}px`;
    this.bulle.style.top = `${m.clientY - b.top + 18}px`;
  }
  private montrerRepères(liste: Repère[]): void {
    for (const x of this.surcouche.querySelectorAll('.repère')) x.remove();
    for (const r of liste) {
      const l = el('div', `repère repère-${r.axe}`);
      Object.assign(l.style, r.axe === 'x' ? { left: `${r.à}px`, top: `${r.de}px`, height: `${r.jusque - r.de}px` } : { top: `${r.à}px`, left: `${r.de}px`, width: `${r.jusque - r.de}px` });
      this.surcouche.append(l);
    }
  }
  private boîtesVoisines(): Boîte[] { return this.frères().filter((o) => !this.ids.includes(o.id) && !o.hidden).map((o) => englobante([this.pose(o)])); }
  private aimanterSur(b: Boîte, m: PointerEvent, bords?: Parameters<typeof aimanter>[5]): { dx: number; dy: number } {
    if (!this.aimant || m.altKey) { this.montrerRepères([]); return { dx: 0, dy: 0 }; }
    const a = aimanter(b, this.voisines, this.doc, this.doc.guides ?? { v: [], h: [] }, 6 / this.échelle, bords);
    this.montrerRepères(a.repères);
    if (this.grille) {
      const pas = PAS_DE_GRILLE;
      if (!a.repères.some((r) => r.axe === 'x')) a.dx = Math.round(b.x / pas) * pas - b.x;
      if (!a.repères.some((r) => r.axe === 'y')) a.dy = Math.round(b.y / pas) * pas - b.y;
    }
    return a;
  }
  private voisines: Boîte[] = [];

  private déplacer(e: PointerEvent, siClic: string | null, ajout = false): void {
    let objets = this.sélection().filter((o) => !o.locked);
    let départs = objets.map((o) => ({ o, x: o.x, y: o.y }));
    const boîte = objets.length ? englobante(objets.map((o) => this.pose(o))) : null;
    this.voisines = this.boîtesVoisines();
    let copié = false;
    this.suivre(e, (m, dx, dy) => {
      if (!boîte) return;
      if ((e.ctrlKey || e.metaKey) && !copié) {
        // Ctrl enfoncé au départ : on emporte une copie, l'original reste.
        copié = true;
        const copies = objets.map((o) => cloner(o));
        copies.forEach((c) => détacher(dispositionDe(this.doc, this.diapo.layout), c));
        this.frères().push(...copies);
        this.ids = copies.map((c) => c.id);
        objets = copies;
        départs = copies.map((o) => ({ o, x: o.x, y: o.y }));
        this.voisines = this.boîtesVoisines();
        this.dessiner();
      }
      if (m.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const a = this.aimanterSur({ ...boîte, x: boîte.x + dx, y: boîte.y + dy }, m);
      const [vx, vy] = [m.shiftKey && !dx ? 0 : dx + a.dx, m.shiftKey && !dy ? 0 : dy + a.dy];
      for (const d of départs) {
        const [gx, gy] = versGroupe(vx, vy, this.parents(d.o.id));
        d.o.x = d.x + gx;
        d.o.y = d.y + gy;
        const élément = this.élément(d.o.id);
        if (élément) { élément.style.left = `${d.o.x}px`; élément.style.top = `${d.o.y}px`; }
      }
      this.suivreConnecteurs(true);
      this.replacer();
      this.dire(`${enCm(boîte.x + vx)} ; ${enCm(boîte.y + vy)}`, m);
    }, (bougé, m) => {
      if (bougé) return this.valider();
      if (!siClic) return;
      if (ajout) return this.sélectionner(this.ids.filter((x) => x !== siClic), this.groupeActif);
      if (this.ids.length > 1) return this.sélectionner(siClic, this.groupeActif);
      const o = this.objetSélectionné();
      // Un second clic sur une forme déjà choisie : on écrit dedans.
      if (o?.type === 'shape' && !estLigne(o.shape) && m.detail < 2) this.commencerSaisie(o.id, { x: m.clientX, y: m.clientY });
    });
  }
  /** Replace le cadre de sélection pendant un geste, sans refaire toute la surcouche. */
  private replacer(): void {
    const s = this.sélection();
    const poses = s.map((o) => this.pose(o));
    if (poses.length) placerObjet(this.cadreDeSélection, poses.length === 1 ? poses[0] : { ...englobante(poses), rot: 0 });
    const membres = this.surcouche.querySelectorAll<HTMLElement>('.sel-membre');
    poses.forEach((p, i) => membres[i] && placerObjet(membres[i], p));
  }

  private étirer(e: PointerEvent, h: Poignée): void {
    const s = this.sélection().filter((o) => !o.locked);
    if (!s.length) return;
    const [hx, hy] = [h.includes('e') ? 1 : h.includes('w') ? -1 : 0, h.includes('s') ? 1 : h.includes('n') ? -1 : 0];
    const seul = s.length === 1 ? s[0] : null;
    const départ = s.map((o) => structuredClone(o));
    this.voisines = this.boîtesVoisines();
    const rogne = seul?.type === 'image' && this.rognage === seul.id;
    const poses = départ.map((o, i) => poseAbsolue(o, this.parents(s[i].id)));
    const b0: Boîte & { rot?: number } = seul ? poses[0] : englobante(poses);
    this.suivre(e, (m, dx, dy) => {
      let [lx, ly] = tourner(dx, dy, -(b0.rot ?? 0));
      const centre = m.ctrlKey || m.metaKey;
      const garder = !rogne && hx && hy ? (seul?.type === 'image' || seul?.type === 'media' ? !m.shiftKey : m.shiftKey) : false;
      if (!(b0.rot ?? 0) && !garder) {
        const a = this.aimanterSur({ x: hx < 0 ? b0.x + dx : b0.x, y: hy < 0 ? b0.y + dy : b0.y, w: Math.max(1, b0.w + dx * hx), h: Math.max(1, b0.h + dy * hy) }, m, { x: hx > 0 ? [1] : hx < 0 ? [0] : [], y: hy > 0 ? [1] : hy < 0 ? [0] : [] });
        lx += a.dx;
        ly += a.dy;
      }
      const facteur = centre ? 2 : 1;
      let w = Math.max(TAILLE_MIN, b0.w + lx * hx * facteur);
      let hh = Math.max(TAILLE_MIN, b0.h + ly * hy * facteur);
      if (garder && b0.w && b0.h) { const k = Math.max(w / b0.w, hh / b0.h); w = b0.w * k; hh = b0.h * k; }
      if (seul) {
        const d = départ[0];
        if (rogne && d.type === 'image') {
          const [g, t, dr, bs] = d.crop ?? [0, 0, 0, 0];
          const [W, H] = [d.w / (1 - g - dr), d.h / (1 - t - bs)];
          w = Math.min(w, hx < 0 ? d.w + g * W : hx > 0 ? d.w + dr * W : d.w);
          hh = Math.min(hh, hy < 0 ? d.h + t * H : hy > 0 ? d.h + bs * H : d.h);
          (seul as ImageObject).crop = [hx < 0 ? g - (w - d.w) / W : g, hy < 0 ? t - (hh - d.h) / H : t, hx > 0 ? dr - (w - d.w) / W : dr, hy > 0 ? bs - (hh - d.h) / H : bs];
        }
        Object.assign(seul, structuredClone(d), rogne ? { crop: (seul as ImageObject).crop } : {});
        if (rogne) { seul.w = w; seul.h = hh; } else redimensionner(seul, w, hh);
        const [ox, oy] = centre ? [0, 0] : tourner(((w - b0.w) / 2) * hx, ((hh - b0.h) / 2) * hy, b0.rot ?? 0);
        const [gx, gy] = versGroupe(ox, oy, this.parents(seul.id));
        seul.x = d.x + d.w / 2 + gx - w / 2;
        seul.y = d.y + d.h / 2 + gy - hh / 2;
      } else {
        const [kx, ky] = [b0.w ? w / b0.w : 1, b0.h ? hh / b0.h : 1];
        const [ax, ay] = centre ? [b0.x + b0.w / 2, b0.y + b0.h / 2] : [hx < 0 ? b0.x + b0.w : b0.x, hy < 0 ? b0.y + b0.h : b0.y];
        départ.forEach((d, i) => {
          const p = poses[i];
          const couché = Math.abs((p.rot % 180) - 90) < 45;
          Object.assign(s[i], structuredClone(d));
          redimensionner(s[i], d.w * (couché ? ky : kx), d.h * (couché ? kx : ky));
          const [cx, cy] = [p.x + p.w / 2, p.y + p.h / 2];
          const [gx, gy] = versGroupe(ax + (cx - ax) * kx - cx, ay + (cy - ay) * ky - cy, this.parents(d.id));
          s[i].x = d.x + d.w / 2 + gx - s[i].w / 2;
          s[i].y = d.y + d.h / 2 + gy - s[i].h / 2;
        });
      }
      for (const o of s) this.dessinerObjet(o.id);
      this.suivreConnecteurs(true);
      this.dessinerSurcouche();
      this.dire(`${enCm(w)} × ${enCm(hh)}`, m);
    }, (bougé) => { if (bougé) { for (const o of s) this.ajusterTexte(o); this.valider(); } });
  }

  private tournerÀLaSouris(e: PointerEvent): void {
    const s = this.sélection().filter((o) => !o.locked);
    if (!s.length) return;
    const poses = s.map((o) => this.pose(o));
    const b = s.length === 1 ? poses[0] : englobante(poses);
    const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2];
    const départ = s.map((o) => ({ x: o.x, y: o.y, rot: o.rot ?? 0 }));
    const angle = (m: PointerEvent): number => { const [x, y] = this.point(m); return (Math.atan2(y - cy, x - cx) * 180) / Math.PI; };
    const a0 = angle(e);
    this.suivre(e, (m) => {
      let d = angle(m) - a0;
      const base = s.length === 1 ? départ[0].rot : 0;
      let final = base + d;
      if (m.shiftKey) final = Math.round(final / 15) * 15;
      else if (Math.abs(final / 45 - Math.round(final / 45)) < 0.05 && !m.altKey) final = Math.round(final / 45) * 45;
      d = final - base;
      s.forEach((o, i) => {
        const p = poses[i];
        const [vx, vy] = tourner(p.x + p.w / 2 - cx, p.y + p.h / 2 - cy, d);
        const [gx, gy] = versGroupe(cx + vx - (p.x + p.w / 2), cy + vy - (p.y + p.h / 2), this.parents(o.id));
        const miroir = this.parents(o.id).reduce((n, g) => n * (!!g.flipH !== !!g.flipV ? -1 : 1), 1);
        Object.assign(o, { x: départ[i].x + gx, y: départ[i].y + gy });
        o.rot = Math.round((((départ[i].rot + d * miroir) % 360) + 360) % 360 * 10) / 10;
        if (!o.rot || o.rot === 360) delete o.rot;
        const élément = this.élément(o.id);
        if (élément) placerObjet(élément, o);
        if (o.type === 'group') this.dessinerObjet(o.id);
      });
      this.suivreConnecteurs(true);
      this.replacer();
      this.dire(`${Math.round((((final % 360) + 360) % 360))}°`, m);
    }, (bougé) => bougé && this.valider());
  }

  private réglerForme(e: PointerEvent, i: number): void {
    const o = this.objetSélectionné();
    if (o?.type !== 'shape' && o?.type !== 'image') return;
    const f = formeDe(o.shape ?? 'rect');
    const p = this.pose(o);
    this.suivre(e, (m) => {
      const [x, y] = this.point(m);
      let [lx, ly] = tourner(x - p.x - p.w / 2, y - p.y - p.h / 2, -p.rot);
      if (p.flipH) lx = -lx;
      if (p.flipV) ly = -ly;
      o.adj = f.poignées![i].régler(lx + o.w / 2, ly + o.h / 2, o.w, o.h, proportions(f, o.adj)).map(Math.round);
      this.dessinerObjet(o.id);
      this.dessinerSurcouche();
    }, (bougé) => bougé && this.valider());
  }

  // ---------- Lignes et connecteurs ----------

  private boutsDe(o: ShapeObject): [[number, number], [number, number]] {
    const p = this.pose(o);
    const [cx, cy] = [p.x + p.w / 2, p.y + p.h / 2];
    const à = (s: number): [number, number] => { const [x, y] = tourner(((p.flipH ? -s : s) * p.w) / 2, ((p.flipV ? -s : s) * p.h) / 2, p.rot); return [cx + x, cy + y]; };
    return [à(-1), à(1)];
  }
  private poserLigne(o: ShapeObject, [ax, ay]: [number, number], [bx, by]: [number, number]): void {
    delete o.rot;
    delete o.flipH;
    delete o.flipV;
    Object.assign(o, { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }, bx < ax ? { flipH: true } : {}, by < ay ? { flipV: true } : {});
  }
  private déplacerBout(e: PointerEvent, bout: 'from' | 'to'): void {
    const o = this.objetSélectionné();
    if (o?.type !== 'shape') return;
    const [a, b] = this.boutsDe(o);
    const fixe = bout === 'from' ? b : a;
    const auNiveau = !this.parents(o.id).length;
    this.suivre(e, (m) => {
      let [x, y] = this.point(m);
      if (m.shiftKey) { const d = Math.hypot(x - fixe[0], y - fixe[1]); const g = Math.round(Math.atan2(y - fixe[1], x - fixe[0]) / (Math.PI / 12)) * (Math.PI / 12); [x, y] = [fixe[0] + d * Math.cos(g), fixe[1] + d * Math.sin(g)]; }
      delete o[bout];
      if (auNiveau) { const s = this.siteProche(x, y, o.id); if (s) { [x, y] = s.point; o[bout] = { id: s.id, site: s.site }; } }
      this.poserLigne(o, bout === 'from' ? [x, y] : a, bout === 'from' ? b : [x, y]);
      this.dessinerObjet(o.id);
      this.dessinerSurcouche();
      this.montrerSites(auNiveau ? o.id : null);
      this.dire(`${enCm(Math.hypot(o.w, o.h))}`, m);
    }, (bougé) => { this.montrerSites(null); if (bougé) this.valider(); });
  }
  private collables(sauf: string): SlideObject[] { return this.diapo.objects.filter((o) => o.id !== sauf && !(o.type === 'shape' && estLigne(o.shape))); }
  private siteProche(x: number, y: number, sauf: string): { id: string; site: number; point: [number, number] } | null {
    let mieux: { id: string; site: number; point: [number, number]; d: number } | null = null;
    for (const o of this.collables(sauf)) attaches(this.pose(o)).forEach((point, site) => { const d = Math.hypot(point[0] - x, point[1] - y); if (d < 14 / this.échelle && (!mieux || d < mieux.d)) mieux = { id: o.id, site, point, d }; });
    return mieux;
  }
  private montrerSites(sauf: string | null): void {
    for (const x of this.surcouche.querySelectorAll('.site')) x.remove();
    if (sauf === null) return;
    for (const o of this.collables(sauf)) for (const [x, y] of attaches(this.pose(o))) { const s = el('div', 'site'); s.style.left = `${x}px`; s.style.top = `${y}px`; this.surcouche.append(s); }
  }
  /** Les connecteurs collés suivent les objets qui bougent. */
  private suivreConnecteurs(dessiner = false): void {
    for (const o of this.diapo.objects) {
      if (o.type !== 'shape' || (!o.from && !o.to)) continue;
      const [a, b] = this.boutsDe(o);
      const bout = (x: ShapeObject['from'], défaut: [number, number]): [number, number] => { const c = x && this.diapo.objects.find((y) => y.id === x.id); return c ? attaches(this.pose(c))[x!.site % 4] : défaut; };
      const [a2, b2] = [bout(o.from, a), bout(o.to, b)];
      if (Math.hypot(a2[0] - a[0], a2[1] - a[1]) + Math.hypot(b2[0] - b[0], b2[1] - b[1]) < 0.05) continue;
      this.poserLigne(o, a2, b2);
      if (dessiner) this.dessinerObjet(o.id);
    }
  }

  // ---------- Dessiner un objet neuf ----------

  choisirOutil(outil: Outil): void {
    this.terminerSaisie();
    this.outil = outil;
    this.element.classList.toggle('en-tracé', !!outil);
    if (outil) this.element.focus({ preventScroll: true });
    if (outil?.type === 'forme' && estLigne(outil.shape)) this.montrerSites('');
    else this.montrerSites(null);
    this.r.surSélection();
  }
  private tracer(e: PointerEvent, x0: number, y0: number): void {
    const outil = this.outil!;
    const uneLigne = outil.type === 'forme' && estLigne(outil.shape);
    const fabrique = (): ShapeObject => (outil.type === 'texte' ? zoneDeTexte(x0, y0, 10, 10) : outil.type === 'forme' && uneLigne ? ligne(outil.shape, x0, y0, 1, 1, outil.bouts) : forme(outil.type === 'forme' ? outil.shape : 'rect', x0, y0, 10, 10));
    const points: [number, number][] = [[x0, y0]];
    let o: ShapeObject | null = null;
    const départ = uneLigne ? this.siteProche(x0, y0, '') : null;
    this.voisines = this.boîtesVoisines();
    this.suivre(e, (m) => {
      let [x, y] = this.point(m);
      if (!o) { o = fabrique(); this.diapo.objects.push(o); this.dessiner(); }
      if (outil.type === 'libre') {
        points.push([x, y]);
        const b = englobante(points.map(([px, py]) => ({ x: px, y: py, w: 0, h: 0 })));
        Object.assign(o, { ...b, w: Math.max(1, b.w), h: Math.max(1, b.h), fill: null, stroke: { color: 'tx1', width: 3 }, path: { w: Math.max(1, b.w), h: Math.max(1, b.h), parts: [{ d: lisser(points.map(([px, py]) => [px - b.x, py - b.y])), fond: false }] } });
        delete o.text;
      } else if (uneLigne) {
        const de = départ?.point ?? [x0, y0];
        if (m.shiftKey) { const d = Math.hypot(x - x0, y - y0); const g = Math.round(Math.atan2(y - y0, x - x0) / (Math.PI / 4)) * (Math.PI / 4); [x, y] = [x0 + d * Math.cos(g), y0 + d * Math.sin(g)]; }
        const fin = this.siteProche(x, y, o.id);
        delete o.to;
        if (départ) o.from = { id: départ.id, site: départ.site };
        if (fin) { [x, y] = fin.point; o.to = { id: fin.id, site: fin.site }; }
        this.poserLigne(o, de as [number, number], [x, y]);
      } else {
        const a = this.aimanterSur({ x, y, w: 0, h: 0 }, m, { x: [0], y: [0] });
        [x, y] = [x + a.dx, y + a.dy];
        let [w, h] = [Math.abs(x - x0), Math.abs(y - y0)];
        if (m.shiftKey) w = h = Math.max(w, h);
        Object.assign(o, { x: x < x0 ? x0 - w : x0, y: y < y0 ? y0 - h : y0, w: Math.max(1, w), h: Math.max(1, h) });
      }
      this.dessinerObjet(o.id);
    }, (bougé) => {
      if (!bougé || !o) {
        if (outil.type === 'libre') return this.choisirOutil(null);
        // Un simple clic pose l'objet à sa taille habituelle.
        o = outil.type === 'texte' ? zoneDeTexte(x0, y0 - 16, 280, 36) : uneLigne && outil.type === 'forme' ? ligne(outil.shape, x0, y0, 180, 0, outil.bouts) : forme((outil as { shape: string }).shape, x0, y0, 160, 120);
        if (outil.type === 'forme' && !uneLigne && /^(ellipse|star\d+|smileyFace|heart|sun|octagon|pentagon|hexagon|plus|cube|donut)$/.test(outil.shape)) o.w = o.h = 130;
        this.diapo.objects.push(o);
      } else if (outil.type === 'texte') Object.assign(o, { w: Math.max(40, o.w), h: Math.max(30, o.h) });
      const id = o.id;
      this.choisirOutil(null);
      this.dessiner();
      this.groupeActif = null;
      this.sélectionner(id);
      this.valider();
      if (outil.type === 'texte') this.commencerSaisie(id);
    });
  }

  private encadrer(e: PointerEvent, x0: number, y0: number): void {
    const avant = e.shiftKey || e.ctrlKey || e.metaKey ? [...this.ids] : [];
    const cadre = el('div', 'stage-lasso');
    if (!avant.length) this.sélectionner(null);
    this.suivre(e, (m) => {
      const [x, y] = this.point(m);
      const b = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
      if (!cadre.isConnected) this.toile.append(cadre);
      placerObjet(cadre, b);
      const pris = this.frères().filter((o) => { const p = englobante([this.pose(o)]); return !o.hidden && p.x < b.x + b.w && p.x + p.w > b.x && p.y < b.y + b.h && p.y + p.h > b.y; }).map((o) => o.id);
      const ids = [...new Set([...avant, ...pris])];
      if (ids.join() !== this.ids.join()) this.sélectionner(ids, this.groupeActif);
    }, () => cadre.remove());
  }

  private glisserGuide(e: PointerEvent, nom: string): void {
    const axe = nom[0] as 'v' | 'h';
    const liste = [...(this.doc.guides?.[axe] ?? [])];
    const i = Number(nom.slice(1));
    this.placerGuide(e, axe, liste, i);
  }
  /** Tire un repère depuis la règle, ou en déplace un ; le sortir de la page l'enlève. */
  placerGuide(e: PointerEvent, axe: 'v' | 'h', liste: number[] = [...(this.doc.guides?.[axe] ?? [])], i = liste.length): void {
    const total = axe === 'v' ? this.doc.width : this.doc.height;
    const poser = (l: number[]): void => { const g = { v: this.doc.guides?.v ?? [], h: this.doc.guides?.h ?? [], [axe]: l }; if (g.v.length || g.h.length) this.doc.guides = g; else delete this.doc.guides; };
    this.suivre(e, (m) => {
      const p = this.point(m)[axe === 'v' ? 0 : 1];
      const à = Math.abs(p - total / 2) < 6 / this.échelle ? total / 2 : Math.round(p);
      liste[i] = à;
      poser(liste);
      this.dessinerSurcouche();
      this.dire(enCm(à), m);
    }, (bougé) => {
      if (!bougé) return;
      if (liste[i] < 0 || liste[i] > total) liste.splice(i, 1);
      poser(liste);
      this.dessinerSurcouche();
      this.r.surChangement();
    });
  }

  // ---------- Rogner une image ----------

  rogner(oui = !this.rognage): void {
    const o = this.objetSélectionné();
    this.rognage = oui && o?.type === 'image' ? o.id : null;
    this.dessinerSurcouche();
    this.r.surSélection();
  }
  private déplacerImageRognée(e: PointerEvent): void {
    const o = this.objetSélectionné();
    if (o?.type !== 'image') return;
    const [g, h, d, b] = o.crop ?? [0, 0, 0, 0];
    const [W, H] = [o.w / (1 - g - d), o.h / (1 - h - b)];
    this.suivre(e, (_m, dx, dy) => {
      const [lx, ly] = tourner(dx, dy, -this.pose(o).rot);
      const g2 = Math.max(0, Math.min(g + d, g - lx / W));
      const h2 = Math.max(0, Math.min(h + b, h - ly / H));
      o.crop = [g2, h2, g + d - g2, h + b - h2];
      this.dessinerObjet(o.id);
      this.dessinerSurcouche();
    }, (bougé) => bougé && this.valider());
  }

  // ---------- Tableaux ----------

  private choisirCellules(e: PointerEvent, o: TableObject, td: HTMLElement, enSaisie: boolean): void {
    const de: [number, number] = [Number(td.dataset.r), Number(td.dataset.c)];
    // Le bord droit d'une cellule (ou son bas) sert à changer la largeur de la colonne (ou la hauteur de la rangée).
    const b = td.getBoundingClientRect();
    if (b.right - e.clientX < 5) return this.étirerTableau(e, o, 'c', de[1] + (Number((td as HTMLTableCellElement).colSpan) || 1) - 1);
    if (b.bottom - e.clientY < 5) return this.étirerTableau(e, o, 'r', de[0] + (Number((td as HTMLTableCellElement).rowSpan) || 1) - 1);
    if (this.plage) { this.plage = null; this.dessinerSurcouche(); }
    this.suivre(e, (m) => this.étendreCellules(o.id, de, m), (bougé) => { if (!bougé) this.commencerSaisieDeCellule(o, de[0], de[1], enSaisie || !e.shiftKey ? { x: e.clientX, y: e.clientY } : 'fin'); });
  }
  private étendreCellules(id: string, de: [number, number], m: PointerEvent): void {
    const o = trouver(this.diapo.objects, id);
    const sous = (document.elementFromPoint(m.clientX, m.clientY) as HTMLElement | null)?.closest<HTMLElement>('td');
    if (o?.type !== 'table' || !sous || !this.élément(id)?.contains(sous)) return;
    const à = [Number(sous.dataset.r), Number(sous.dataset.c)];
    if (this.édition) {
      if (à[0] === de[0] && à[1] === de[1]) return; // encore dans la cellule : c'est son texte qu'on choisit
      this.terminerSaisie();
      window.getSelection()?.removeAllRanges();
    }
    this.plage = this.étendreAuxFusions(o, { r0: Math.min(de[0], à[0]), r1: Math.max(de[0], à[0]), c0: Math.min(de[1], à[1]), c1: Math.max(de[1], à[1]) });
    this.montrerCellules();
    this.r.surSélection();
  }
  private étendreAuxFusions(o: TableObject, p: PlageDeCellules): PlageDeCellules {
    for (let change = true; change; ) {
      change = false;
      o.rows.forEach((r, i) => r.cells.forEach((c, j) => {
        if (c.merged) return;
        const [i2, j2] = [i + (c.rowspan ?? 1) - 1, j + (c.colspan ?? 1) - 1];
        if (i <= p.r1 && i2 >= p.r0 && j <= p.c1 && j2 >= p.c0 && (i < p.r0 || i2 > p.r1 || j < p.c0 || j2 > p.c1)) { p = { r0: Math.min(p.r0, i), r1: Math.max(p.r1, i2), c0: Math.min(p.c0, j), c1: Math.max(p.c1, j2) }; change = true; }
      }));
    }
    return p;
  }
  private étirerTableau(e: PointerEvent, o: TableObject, sens: 'c' | 'r', i: number): void {
    const [cols, hauteurs, w, h] = [[...o.cols], o.rows.map((r) => r.h), o.w, o.h];
    this.suivre(e, (m, dx, dy) => {
      if (sens === 'c') {
        const d = Math.max(16 - cols[i], i + 1 < cols.length && !m.shiftKey ? Math.min(dx, cols[i + 1] - 16) : dx);
        o.cols[i] = cols[i] + d;
        if (i + 1 < cols.length && !m.shiftKey) o.cols[i + 1] = cols[i + 1] - d;
        else o.w = w + d;
      } else {
        const d = Math.max(12 - hauteurs[i], dy);
        o.rows[i].h = hauteurs[i] + d;
        o.h = h + d;
      }
      this.dessinerObjet(o.id);
      this.dessinerSurcouche();
    }, (bougé) => { if (bougé) { this.mesurerTableau(o); this.valider(); } });
  }
  /** Les rangées grandissent avec leur texte : on relit leurs vraies hauteurs. */
  mesurerTableau(o: TableObject): void {
    const table = this.élément(o.id)?.querySelector('table');
    if (!table) return;
    [...table.rows].forEach((r, i) => { if (o.rows[i] && r.offsetHeight > 0) o.rows[i].h = Math.max(o.rows[i].h, r.offsetHeight); });
    o.h = o.rows.reduce((s, r) => s + r.h, 0);
    const élément = this.élément(o.id);
    if (élément) élément.style.height = `${o.h}px`;
  }
  /** Les cellules touchées par une action : la sélection, celle qu'on édite, ou tout le tableau. */
  cellulesChoisies(o: TableObject): Cell[] {
    const p = this.cellules;
    return o.rows.flatMap((r, i) => r.cells.filter((c, j) => !c.merged && (!p || (i >= p.r0 && i <= p.r1 && j >= p.c0 && j <= p.c1))));
  }

  // ---------- Texte en place ----------

  commencerSaisie(id: string, où: { x: number; y: number } | 'tout' | 'fin' = 'fin'): void {
    const o = trouver(this.diapo.objects, id);
    if (o?.type === 'table') return this.commencerSaisieDeCellule(o, 0, 0, où);
    if (o?.type !== 'shape' || o.locked || (estLigne(o.shape) && !o.path)) return;
    this.terminerSaisie();
    this.ids = [id];
    const avant = JSON.stringify(o.text ?? null);
    o.text ??= { paragraphs: [{ runs: [] }], anchor: 'middle', levels: [{ align: 'center', color: o.fill ? 'bg1' : 'tx1' }] };
    // Sans l'invite d'un emplacement vide : on écrit à sa place.
    const parents = this.parents(id);
    if (!parents.length) this.élément(id)?.replaceWith(rendreObjet(o, { ...this.contexte(), mode: 'miniature' }));
    else this.dessinerObjet(id);
    const élément = this.élément(id)?.querySelector<HTMLElement>(':scope > .txt > .txt-corps');
    if (élément) this.ouvrirÉditeur(id, élément, o.text, origineDe(this.doc, this.diapo, o), où, avant);
  }
  private commencerSaisieDeCellule(o: TableObject, r: number, c: number, où: { x: number; y: number } | 'tout' | 'fin'): void {
    this.terminerSaisie();
    this.plage = null;
    this.ids = [o.id];
    const élément = this.élément(o.id)?.querySelector<HTMLElement>(`td[data-r="${r}"][data-c="${c}"] > .txt-corps`);
    const cellule = o.rows[r]?.cells[c];
    if (élément && cellule) this.ouvrirÉditeur(o.id, élément, cellule.text, { cellule: aspectDeCellule(o, r, c).style }, où, JSON.stringify(o.rows), [r, c]);
  }
  private ouvrirÉditeur(id: string, élément: HTMLElement, corps: TextBody, origine: Origine, où: { x: number; y: number } | 'tout' | 'fin', avant: string, cellule?: [number, number]): void {
    élément.replaceChildren();
    const éditeur = new ÉditeurDeTexte({
      élément, corps, contexte: contexteDeTexte(this.contexte(), origine),
      surTexte: (p) => {
        corps.paragraphs = p;
        const o = trouver(this.diapo.objects, id);
        if (o?.type === 'table') { const table = this.élément(id)?.querySelector('table'); if (table) this.cadreDeSélection.style.height = `${table.offsetHeight}px`; } else if (o) this.ajusterTexte(o);
        this.r.surSaisie();
      },
      surSélection: () => this.r.surSélection(),
      surFin: () => { this.terminerSaisie(); this.element.focus({ preventScroll: true }); },
      surTab: cellule ? (arrière) => (this.celluleSuivante(arrière), true) : undefined,
      surFichiers: (f) => this.r.surFichiers(f),
    }, où);
    this.édition = { id, éditeur, cellule, avant };
    éditeur.vue.dom.addEventListener('blur', () => setTimeout(() => {
      // La perte du clavier valide, sauf si c'est pour un menu ou un réglage du texte.
      const actif = document.activeElement;
      if (this.édition?.éditeur === éditeur && actif && actif !== document.body && !éditeur.vue.dom.contains(actif) && !actif.closest('.ruban, .popup, .liste, dialog, .volet, .statusbar, .findbar')) this.terminerSaisie();
    }));
    this.dessinerSurcouche();
    this.r.surSélection();
  }
  private celluleSuivante(arrière: boolean): void {
    const e = this.édition;
    const o = e && trouver(this.diapo.objects, e.id);
    if (!e?.cellule || o?.type !== 'table') return;
    const libres = o.rows.flatMap((r, i) => r.cells.flatMap((c, j) => (c.merged ? [] : [[i, j]])));
    const rang = libres.findIndex(([i, j]) => i === e.cellule![0] && j === e.cellule![1]) + (arrière ? -1 : 1);
    if (rang < 0) return;
    if (rang >= libres.length) {
      // Tab dans la dernière cellule ajoute une rangée, comme partout.
      this.terminerSaisie();
      const der = o.rows[o.rows.length - 1];
      o.rows.push({ h: der.h, cells: der.cells.map((c) => sansVide<Cell>({ text: { ...structuredClone(c.text), paragraphs: [{ runs: [] }] }, fill: c.fill, borders: c.borders })) });
      o.h += der.h;
      this.dessiner();
      this.valider();
      return this.commencerSaisieDeCellule(o, o.rows.length - 1, 0, 'fin');
    }
    this.commencerSaisieDeCellule(o, libres[rang][0], libres[rang][1], 'tout');
  }

  /** Ferme l'éditeur ; le texte est déjà dans le document, il reste à le garder dans l'historique. */
  terminerSaisie(): void {
    const e = this.édition;
    if (!e) return;
    this.édition = null;
    // Le clavier revient à la scène, sauf s'il est déjà ailleurs (un champ, une fenêtre).
    const actif = document.activeElement;
    const rendre = !actif || actif === document.body || e.éditeur.vue.dom.contains(actif);
    e.éditeur.détruire();
    if (rendre) this.element.focus({ preventScroll: true });
    const o = trouver(this.diapo.objects, e.id);
    if (!o) return;
    const change = JSON.stringify(o.type === 'table' ? o.rows : o.type === 'shape' ? (o.text ?? null) : null) !== e.avant;
    // Une zone de texte restée vide n'a rien à faire là.
    if (o.type === 'shape' && o.textBox && !o.ph && !o.fill && !o.stroke && estVideTexte(o.text)) {
      this.retirer([o.id]);
      this.ids = [];
      this.dessiner();
      if (change || e.avant !== 'null') this.valider();
      this.r.surSélection();
      return;
    }
    this.dessinerObjet(e.id);
    if (o.type === 'table') this.mesurerTableau(o);
    this.dessinerSurcouche();
    if (change) this.valider();
    else this.r.surSélection();
  }

  /** Réduit le texte qui déborde, ou agrandit la forme, selon son réglage. */
  ajusterTexte(o: SlideObject): void {
    if (o.type === 'group') { for (const c of o.children) this.ajusterTexte(c); return; }
    const élément = this.élément(o.id);
    if (o.type === 'table') return this.mesurerTableau(o);
    if (o.type !== 'shape' || !o.text || !élément) return;
    const cadre = élément.querySelector<HTMLElement>(':scope > .txt');
    const corps = cadre?.querySelector<HTMLElement>('.txt-corps');
    if (!cadre || !corps) return;
    const mise = miseEnPage(o.text, origineDe(this.doc, this.diapo, o));
    const dispo = cadre.clientHeight - mise.inset[1] - mise.inset[3];
    if (mise.fit === 'shrink') réduire(o.text, corps, dispo);
    else {
      delete o.text.scale;
      corps.style.removeProperty('--e');
    }
    if (mise.fit === 'grow' && !mise.vert) {
      const besoin = corps.offsetHeight + mise.inset[1] + mise.inset[3];
      const h = Math.max(TAILLE_MIN, o.textBox && !o.path ? besoin + (o.h - cadre.clientHeight) : Math.max(o.h, besoin * (o.h / Math.max(1, cadre.clientHeight))));
      if (Math.abs(h - o.h) > 0.6) {
        const d = h - o.h;
        // La zone grandit depuis son point d'ancrage, même tournée.
        const [ox, oy] = tourner(0, mise.anchor === 'top' ? d / 2 : mise.anchor === 'bottom' ? -d / 2 : 0, o.rot ?? 0);
        const [cx, cy] = [o.x + o.w / 2 + ox, o.y + o.h / 2 + oy];
        Object.assign(o, { h, x: cx - o.w / 2, y: cy - h / 2 });
        placerObjet(élément, o);
        const neuf = rendreObjet(o, this.contexte());
        const [svg, svg2] = [élément.querySelector(':scope > .obj-forme'), neuf.querySelector(':scope > .obj-forme')];
        if (svg && svg2) svg.replaceWith(svg2);
        const cadreNeuf = neuf.querySelector<HTMLElement>(':scope > .txt');
        if (cadreNeuf) Object.assign(cadre.style, { left: cadreNeuf.style.left, top: cadreNeuf.style.top, width: cadreNeuf.style.width, height: cadreNeuf.style.height });
        this.replacer();
      }
    }
  }

  /** Remesure les textes réductibles d'une diapositive dessinée hors de l'écran. */
  ajusterDans(rendu: HTMLElement, d: Slide): void {
    for (const o of tousLesObjets(d.objects)) {
      if (o.type !== 'shape' || !o.text) continue;
      const mise = miseEnPage(o.text, origineDe(this.doc, d, o));
      const cadre = mise.fit === 'shrink' ? rendu.querySelector<HTMLElement>(`.obj[data-id="${o.id}"] > .txt`) : null;
      const corps = cadre?.querySelector<HTMLElement>('.txt-corps');
      if (cadre && corps) réduire(o.text, corps, cadre.clientHeight - mise.inset[1] - mise.inset[3]);
    }
  }

  // ---------- Actions ----------

  /** Fin d'une action sur les objets : groupes resserrés, connecteurs suivis, historique. */
  valider(): void {
    const serrer = (l: SlideObject[]): void => { for (const o of l) if (o.type === 'group') { serrer(o.children); resserrer(o); } };
    serrer(this.diapo.objects);
    this.suivreConnecteurs();
    this.dessiner();
    this.r.surChangement();
  }
  /** Applique un changement à chaque objet choisi. */
  modifier(f: (o: SlideObject) => void, ajuster = false): void {
    const cellule = this.édition?.cellule;
    this.terminerSaisie();
    const s = this.sélection();
    if (!s.length) return;
    // La cellule où l'on écrivait reste choisie : l'action suivante la vise encore.
    if (cellule) this.plage = { r0: cellule[0], c0: cellule[1], r1: cellule[0], c1: cellule[1] };
    s.forEach(f);
    const [t, p] = [s[0], this.plage];
    if (p && t.type === 'table') { const [r, c] = [t.rows.length - 1, t.cols.length - 1]; this.plage = { r0: Math.min(p.r0, r), r1: Math.min(p.r1, r), c0: Math.min(p.c0, c), c1: Math.min(p.c1, c) }; }
    this.dessiner();
    if (ajuster) s.forEach((o) => this.ajusterTexte(o));
    this.valider();
  }
  /** Applique un changement à chaque forme ou image choisie, y compris dans les groupes. */
  modifierFeuilles(f: (o: SlideObject) => void): void {
    const descendre = (o: SlideObject): void => (o.type === 'group' ? o.children.forEach(descendre) : f(o));
    this.modifier(descendre);
  }
  ajouter(...objets: SlideObject[]): void {
    this.terminerSaisie();
    this.groupeActif = null;
    this.diapo.objects.push(...objets);
    this.dessiner();
    this.ids = objets.map((o) => o.id);
    objets.forEach((o) => this.ajusterTexte(o));
    this.valider();
    this.r.surSélection();
    this.element.focus({ preventScroll: true });
  }
  private retirer(ids: string[]): void {
    const filtrer = (l: SlideObject[]): SlideObject[] => l.filter((o) => !ids.includes(o.id)).flatMap((o): SlideObject[] => { if (o.type !== 'group') return [o]; o.children = filtrer(o.children); return o.children.length ? [o] : []; });
    this.diapo.objects = filtrer(this.diapo.objects);
    for (const o of this.diapo.objects) if (o.type === 'shape') for (const b of ['from', 'to'] as const) if (o[b] && ids.includes(o[b].id)) delete o[b];
    nettoyerAnimations(this.diapo);
  }
  supprimer(): void {
    this.terminerSaisie();
    const s = this.sélection().filter((o) => !o.locked);
    if (!s.length) return;
    // Vider un emplacement rempli le rend à la disposition ; vide, il disparaît.
    const vidés = s.filter((o) => o.type === 'shape' && o.ph && !estVideTexte(o.text) && familleDePlace(o.ph.type) !== 'sldNum');
    for (const o of vidés) if (o.type === 'shape') o.text = { paragraphs: [{ runs: [] }] };
    const partis = s.filter((o) => !vidés.includes(o)).map((o) => o.id);
    if (vidés.length && !partis.length && s.length === 1) { this.valider(); this.r.surSélection(); return; }
    this.retirer([...partis, ...vidés.map((o) => o.id)]);
    this.ids = [];
    if (this.groupeActif && !trouver(this.diapo.objects, this.groupeActif)) this.groupeActif = null;
    this.valider();
    this.r.surSélection();
  }
  dupliquer(dx = 20, dy = 20): void {
    this.terminerSaisie();
    const s = this.sélection();
    if (!s.length) return;
    const l = dispositionDe(this.doc, this.diapo.layout);
    const copies = s.map((o) => { const c = cloner(o); détacher(l, c); c.x += dx; c.y += dy; return c; });
    this.frères().push(...copies);
    this.ids = copies.map((o) => o.id);
    this.valider();
    this.r.surSélection();
  }
  ordonner(où: 'avant' | 'arrière' | 'monter' | 'descendre'): void {
    const frères = this.frères();
    const pris = new Set(this.ids);
    const s = frères.filter((o) => pris.has(o.id));
    if (!s.length) return;
    this.terminerSaisie();
    const reste = frères.filter((o) => !pris.has(o.id));
    let rang = où === 'avant' ? reste.length : 0;
    if (où === 'monter' || où === 'descendre') {
      const borne = où === 'monter' ? frères.lastIndexOf(s[s.length - 1]) : frères.indexOf(s[0]);
      rang = reste.filter((o) => frères.indexOf(o) < borne).length + (où === 'monter' ? 1 : -1);
    }
    reste.splice(Math.max(0, Math.min(reste.length, rang)), 0, ...s);
    frères.splice(0, frères.length, ...reste);
    this.valider();
  }
  grouper(): void {
    const frères = this.frères();
    const s = frères.filter((o) => this.ids.includes(o.id));
    if (s.length < 2) return;
    this.terminerSaisie();
    const l = dispositionDe(this.doc, this.diapo.layout);
    s.forEach((o) => détacher(l, o));
    const b = englobante(s);
    const g: GroupObject = { id: nouvelId(), type: 'group', ...b, children: s.map((o) => Object.assign(o, { x: o.x - b.x, y: o.y - b.y })) };
    const rang = frères.indexOf(s[s.length - 1]) - (s.length - 1);
    frères.splice(0, frères.length, ...frères.filter((o) => !s.includes(o)));
    frères.splice(rang, 0, g);
    nettoyerAnimations(this.diapo);
    this.ids = [g.id];
    this.valider();
    this.r.surSélection();
  }
  dégrouper(): void {
    this.terminerSaisie();
    const frères = this.frères();
    const sortis: string[] = [];
    for (const g of this.sélection()) {
      if (g.type !== 'group') { sortis.push(g.id); continue; }
      const enfants = g.children.map((o) => { const p = poseAbsolue(o, [g]); const neuf = Object.assign(o, { x: p.x, y: p.y }); for (const [k, v] of [['rot', p.rot || undefined], ['flipH', p.flipH || undefined], ['flipV', p.flipV || undefined]] as const) { if (v) (neuf as unknown as Record<string, unknown>)[k] = v; else delete neuf[k]; } if (g.opacity !== undefined) neuf.opacity = (neuf.opacity ?? 1) * g.opacity; return neuf; });
      frères.splice(frères.indexOf(g), 1, ...enfants);
      sortis.push(...enfants.map((o) => o.id));
    }
    nettoyerAnimations(this.diapo);
    this.ids = sortis;
    this.valider();
    this.r.surSélection();
  }
  aligner(où: Alignement): void {
    const s = this.sélection();
    const poses = s.map((o) => englobante([this.pose(o)]));
    const b = s.length > 1 ? englobante(poses) : { x: 0, y: 0, w: this.doc.width, h: this.doc.height };
    this.modifier((o) => {
      const p = poses[s.indexOf(o)];
      const dx = où === 'gauche' ? b.x - p.x : où === 'centre' ? b.x + b.w / 2 - p.x - p.w / 2 : où === 'droite' ? b.x + b.w - p.x - p.w : 0;
      const dy = où === 'haut' ? b.y - p.y : où === 'milieu' ? b.y + b.h / 2 - p.y - p.h / 2 : où === 'bas' ? b.y + b.h - p.y - p.h : 0;
      const [gx, gy] = versGroupe(dx, dy, this.parents(o.id));
      o.x += gx;
      o.y += gy;
    });
  }
  répartir(axe: 'x' | 'y'): void {
    const t = axe === 'x' ? 'w' : 'h';
    const liste = this.sélection().map((o) => ({ o, p: englobante([this.pose(o)]) })).sort((a, b) => a.p[axe] - b.p[axe]);
    if (liste.length < 3) return;
    const [premier, dernier] = [liste[0].p, liste[liste.length - 1].p];
    const libre = (dernier[axe] + dernier[t] - premier[axe] - liste.reduce((s, x) => s + x.p[t], 0)) / (liste.length - 1);
    let pos = premier[axe];
    const cibles = new Map(liste.map(({ o, p }) => { const c = pos; pos += p[t] + libre; return [o.id, c - p[axe]]; }));
    this.modifier((o) => { const d = cibles.get(o.id) ?? 0; const [gx, gy] = versGroupe(axe === 'x' ? d : 0, axe === 'y' ? d : 0, this.parents(o.id)); o.x += gx; o.y += gy; });
  }
  /** Change une dimension ; une image garde ses proportions. */
  dimensionner(o: SlideObject, axe: 'w' | 'h', px: number): void {
    const k = (o.type === 'image' || o.type === 'media') && o[axe] ? px / o[axe] : 0;
    redimensionner(o, axe === 'w' ? px : k ? o.w * k : o.w, axe === 'h' ? px : k ? o.h * k : o.h);
  }
  pivoter(degrés: number): void { this.modifier((o) => { o.rot = (((o.rot ?? 0) + degrés) % 360 + 360) % 360; if (!o.rot) delete o.rot; }); }
  retourner(axe: 'flipH' | 'flipV'): void { this.modifier((o) => { if (o[axe]) delete o[axe]; else o[axe] = true; }); }

  // ---------- Mise en forme du texte ----------

  /** Les textes touchés par une mise en forme quand on n'écrit pas. */
  private textes(): { corps: TextBody; origine: Origine }[] {
    return this.sélection().flatMap((o): { corps: TextBody; origine: Origine }[] => {
      if (o.type === 'table') return o.rows.flatMap((r, i) => r.cells.flatMap((c, j) => { const p = this.plage; return c.merged || (p && (i < p.r0 || i > p.r1 || j < p.c0 || j > p.c1)) ? [] : [{ corps: c.text, origine: { cellule: aspectDeCellule(o, i, j).style } }]; }));
      return [...tousLesTextes([o])].map(({ corps, objet }) => ({ corps, origine: origineDe(this.doc, this.diapo, objet) }));
    });
  }
  /** La mise en forme visible dans le ruban ; null si rien ne porte de texte. */
  étatDuTexte(): (LevelStyle & { level: number; anchor: TextLayout['anchor']; vert?: TextLayout['vert']; columns?: number }) | null {
    const o = this.objetSélectionné();
    if (this.édition) {
      const corps = this.corpsEnSaisie();
      return { ...this.édition.éditeur.style(), level: this.édition.éditeur.niveau, anchor: miseEnPage(corps, o ? origineDe(this.doc, this.diapo, o) : {}).anchor, vert: corps?.vert };
    }
    const t = this.textes()[0];
    if (!t) return null;
    const p = t.corps.paragraphs.find((x) => x.runs.length) ?? t.corps.paragraphs[0];
    const { text: _t, field: _f, ...run } = p.runs[0] ?? { text: '', ...p.end };
    const mise = miseEnPage(t.corps, t.origine);
    return { ...styleDuParagraphe(t.corps, p, t.origine), ...run, level: p.level ?? 0, anchor: mise.anchor, vert: mise.vert, columns: mise.columns };
  }
  private corpsEnSaisie(): TextBody | undefined {
    const e = this.édition;
    const o = e && trouver(this.diapo.objects, e.id);
    return o?.type === 'shape' ? o.text : o?.type === 'table' && e?.cellule ? o.rows[e.cellule[0]].cells[e.cellule[1]].text : undefined;
  }
  /** Vrai si la sélection peut recevoir du texte ou une mise en forme de texte. */
  aDuTexte(): boolean { return !!this.édition || this.textes().length > 0; }

  /** Change l'aspect des lettres ; null efface toute mise en forme. */
  styliser(patch: RunStyle | null): void {
    if (this.édition) return this.édition.éditeur.styliser(patch);
    const textes = this.textes();
    if (!textes.length) return;
    for (const { corps } of textes) {
      for (const p of corps.paragraphs) {
        p.runs = p.runs.map((r) => sansVide(patch ? { ...r, ...patch } : { text: r.text, field: r.field, link: r.link }));
        if (!p.runs.length) { p.end = sansVide(patch ? { ...p.end, ...patch } : {}); if (!Object.keys(p.end).length) delete p.end; }
      }
    }
    this.aprèsTexte();
  }
  /** Change les paragraphes : alignement, puces, espacement… */
  paragrapher(f: (p: { style: ParaStyle; level: number }) => { style?: ParaStyle; level?: number }): void {
    if (this.édition) return this.édition.éditeur.paragrapher(f);
    const textes = this.textes();
    if (!textes.length) return;
    for (const { corps } of textes) corps.paragraphs = corps.paragraphs.map((p) => {
      const { runs, end, level, ...style } = p;
      const neuf = f({ style, level: level ?? 0 });
      return sansVide<Paragraph>({ ...(neuf.style ?? style), level: (neuf.level ?? level) ? Math.max(0, Math.min(8, neuf.level ?? level ?? 0)) || undefined : undefined, runs, end });
    });
    this.aprèsTexte();
  }
  /** Puces ou numéros : la même commande les pose et les retire. */
  puces(b: NonNullable<ParaStyle['bullet']> | null): void {
    const e = this.étatDuTexte();
    if (!e) return;
    this.paragrapher(({ style, level }) => ({ style: { ...style, bullet: b, ...(b ? retraitDeListe(e.size ?? 18, level) : { margin: 0, indent: 0 }) } }));
  }
  /** Mise en page du texte dans sa forme : ancrage, marges, colonnes, ajustement. */
  disposerTexte(patch: Partial<TextLayout>): void {
    this.terminerSaisie();
    for (const { corps } of this.textes()) { Object.assign(corps, patch); for (const k of Object.keys(patch) as (keyof TextLayout)[]) if (patch[k] === undefined) delete corps[k]; }
    this.aprèsTexte();
  }
  private aprèsTexte(): void {
    this.dessiner();
    this.sélection().forEach((o) => this.ajusterTexte(o));
    this.valider();
  }

  // ---------- Reproduire la mise en forme ----------

  prendreAspect(garder = false): void {
    if (this.pinceau) { this.lâcherPinceau(); return; }
    const o = this.objetSélectionné();
    if (!o) return;
    const e = this.étatDuTexte();
    const aspect: Aspect = { run: {}, para: {}, mise: {}, effets: sansVide({ shadow: o.shadow, glow: o.glow, reflection: o.reflection, opacity: o.opacity }) };
    if (e) {
      aspect.run = sansVide({ font: e.font, size: e.size, bold: e.bold ?? false, italic: e.italic ?? false, underline: e.underline ?? false, strike: e.strike ?? false, color: e.color, highlight: e.highlight, caps: e.caps, spacing: e.spacing });
      aspect.para = sansVide({ align: e.align, line: e.line, before: e.before, after: e.after });
    }
    if (o.type === 'shape') Object.assign(aspect, { fill: o.fill, stroke: o.stroke, mise: sansVide({ anchor: o.text?.anchor, inset: o.text?.inset }) });
    if (o.type === 'image') aspect.stroke = o.stroke ?? null;
    this.pinceau = { aspect, garder };
    this.element.classList.add('en-pinceau');
    this.r.surSélection();
  }
  lâcherPinceau(): void { this.pinceau = null; this.element.classList.remove('en-pinceau'); this.r.surSélection(); }
  private peindre(id: string): void {
    const { aspect, garder } = this.pinceau!;
    this.sélectionner(id, this.groupeActif);
    this.modifierFeuilles((o) => {
      for (const k of ['shadow', 'glow', 'reflection', 'opacity'] as const) { delete o[k]; if (aspect.effets[k] !== undefined) (o as unknown as Record<string, unknown>)[k] = structuredClone(aspect.effets[k]); }
      if (o.type === 'shape' || o.type === 'image') { if (aspect.stroke !== undefined) o.stroke = structuredClone(aspect.stroke) as Stroke | null; if (o.type === 'shape' && aspect.fill !== undefined && !estLigne(o.shape)) o.fill = structuredClone(aspect.fill) ?? null; }
      if (o.type === 'shape' && o.text) Object.assign(o.text, structuredClone(aspect.mise));
      for (const { corps } of tousLesTextes([o])) for (const p of corps.paragraphs) { Object.assign(p, aspect.para); p.runs = p.runs.map((r) => ({ ...r, ...aspect.run })); }
    });
    if (!garder) this.lâcherPinceau();
  }

  // ---------- Clavier ----------

  private surTouche(e: KeyboardEvent): void {
    if (e.defaultPrevented || this.édition || (e.target as HTMLElement).closest('input, textarea, select')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const pas = e.shiftKey ? 10 : 1;
    const flèche = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] }[e.key];
    const s = this.sélection();
    const faire = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
    if (flèche && s.length && !ctrl && !e.altKey) return faire(() => this.modifier((o) => { if (o.locked) return; const [gx, gy] = versGroupe(flèche[0], flèche[1], this.parents(o.id)); o.x += gx; o.y += gy; }));
    if (flèche && s.length && e.altKey && !ctrl && flèche[0]) return faire(() => this.pivoter(flèche[0] > 0 ? 15 : -15));
    if (e.key === 'Delete' || e.key === 'Backspace') { if (s.length) return faire(() => this.supprimer()); return; }
    if (e.key === 'Escape') {
      if (this.outil) return faire(() => this.choisirOutil(null));
      if (this.pinceau) return faire(() => this.lâcherPinceau());
      if (this.rognage) return faire(() => this.rogner(false));
      if (this.groupeActif) { const g = this.groupeActif; return faire(() => this.sélectionner(g, this.parents(g).at(-1)?.id ?? null)); }
      if (s.length) return faire(() => this.sélectionner(null));
      return;
    }
    if (e.key === 'Tab' && !ctrl) {
      const l = this.frères().filter((o) => !o.hidden);
      if (!l.length) return;
      const i = l.findIndex((o) => o.id === this.ids[this.ids.length - 1]);
      return faire(() => this.sélectionner(l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].id, this.groupeActif));
    }
    if ((e.key === 'Enter' || e.key === 'F2') && s.length === 1) {
      if (this.rognage) return faire(() => this.rogner(false));
      if (s[0].type === 'group') { const g = s[0]; return faire(() => this.sélectionner(g.children[0].id, g.id)); }
      return faire(() => this.commencerSaisie(s[0].id, 'tout'));
    }
    if (ctrl && e.key.toLowerCase() === 'a') return faire(() => this.toutSélectionner());
    // Taper du texte sur une forme choisie remplace son contenu.
    if (!ctrl && !e.altKey && e.key.length === 1 && e.key !== ' ' && s.length === 1 && s[0].type === 'shape' && !estLigne(s[0].shape)) this.commencerSaisie(s[0].id, 'tout');
  }

  /** L'invite d'un emplacement, pour savoir s'il est vide. */
  placeVide(genres: RegExp): ShapeObject | null {
    const choisi = this.objetSélectionné();
    const vide = (o: SlideObject | null): o is ShapeObject => o?.type === 'shape' && !!o.ph && genres.test(o.ph.type) && estVideTexte(o.text) && !!placeDe(dispositionDe(this.doc, this.diapo.layout), o);
    return vide(choisi) ? choisi : (this.diapo.objects.find((o): o is ShapeObject => vide(o)) ?? null);
  }
}

/** Cherche la plus grande taille de texte qui tient dans la hauteur disponible, et la note dans le texte. */
function réduire(texte: TextBody, corps: HTMLElement, dispo: number): void {
  const tient = (k: number): boolean => { corps.style.setProperty('--e', String(k)); return corps.offsetHeight <= dispo + 1; };
  let k = 1;
  if (!tient(1)) {
    let [bas, haut] = [0.25, 1];
    for (let i = 0; i < 7; i++) { const mi = (bas + haut) / 2; if (tient(mi)) bas = mi; else haut = mi; }
    k = Math.floor(bas * 100) / 100;
    tient(k);
  }
  if (k < 1) texte.scale = k; else delete texte.scale;
}

export const PAS_DE_GRILLE = 24;
const enCm = (px: number): string => `${((px / 96) * 2.54).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} cm`;

/** Un trait à main levée, adouci. */
function lisser(p: number[][]): string {
  const f = (n: number): number => Math.round(n * 100) / 100;
  if (p.length < 3) return `M${f(p[0][0])} ${f(p[0][1])}L${f(p[p.length - 1][0])} ${f(p[p.length - 1][1])}`;
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [ax, ay] = i === 1 ? p[0] : [(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2];
    const [bx, by] = i === p.length - 2 ? p[i + 1] : [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2];
    d += `C${[ax + ((p[i][0] - ax) * 2) / 3, ay + ((p[i][1] - ay) * 2) / 3, bx + ((p[i][0] - bx) * 2) / 3, by + ((p[i][1] - by) * 2) / 3, bx, by].map(f).join(' ')}`;
  }
  return d;
}
