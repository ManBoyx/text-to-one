import { nouvelId, type Classeur } from '../../formats/sheet/classeur';
import { résoudreGraphique } from '../../formats/sheet/graphique';
import type { Objet } from '../../formats/sheet/model';
import { dessinerGraphique } from '../../shared/graphiques';
import { el } from '../ui/dom';
import type { Grille, Quart } from './grid';

const POIGNÉES = ['hg', 'h', 'hd', 'd', 'bd', 'b', 'bg', 'g'] as const;
const MIN = 24;

export interface RappelsObjets {
  changé(): void;
  /** L'objet choisi change : le ruban suit. */
  surChoix(): void;
  modifier(o: Objet): void;
  finirSaisie(): boolean;
}

/** Les images, graphiques et zones de texte posés sur la feuille. */
export class ObjetsDeFeuille {
  private choisi: string | null = null;
  private geste: Objet | null = null;
  private readonly vues = new WeakMap<HTMLElement, Map<string, { signe: string; element: HTMLElement }>>();

  constructor(private readonly c: Classeur, private readonly grille: () => Grille, private readonly rappels: RappelsObjets) {}

  get courant(): Objet | null { return this.c.f.objets.find((o) => o.id === this.choisi) ?? null; }
  choisir(id: string | null): void {
    if (id === this.choisi) return;
    this.choisi = id;
    this.grille().programmer();
    this.rappels.surChoix();
  }

  private boîte(o: Objet): { x: number; y: number } {
    const b = this.grille().boîte({ r1: o.r, c1: o.c, r2: o.r, c2: o.c });
    return { x: b.x + o.dx, y: b.y + o.dy };
  }

  /** Dessine les objets d'un quart de la grille ; ceux qui n'ont pas changé sont seulement replacés. */
  dessiner(q: Quart): void {
    let connus = this.vues.get(q.objets);
    if (!connus) this.vues.set(q.objets, (connus = new Map()));
    const gardés = new Set<string>();
    const ordre: HTMLElement[] = [];
    for (const brut of this.c.f.objets) {
      const o = this.geste?.id === brut.id ? this.geste : brut;
      const { x, y } = this.boîte(o);
      const [gauche, haut] = [x - q.x, y - q.y];
      if (gauche > q.l || haut > q.h || gauche + o.l < 0 || haut + o.h < 0) continue;
      gardés.add(o.id);
      const actif = o.id === this.choisi;
      const signe = `${actif}|${o.graphique ? `${this.c.version}|${o.l}|${o.h}|${JSON.stringify(o.graphique)}` : `${o.image?.length}|${o.image?.slice(-40)}|${o.alt}|${o.texte}|${o.fond}|${o.bord}`}`;
      let vue = connus.get(o.id);
      if (vue?.signe !== signe) { vue = { signe, element: this.fabriquer(o, actif) }; connus.set(o.id, vue); }
      vue.element.style.cssText = `left:${gauche}px;top:${haut}px;width:${o.l}px;height:${o.h}px;`;
      ordre.push(vue.element);
    }
    for (const id of connus.keys()) if (!gardés.has(id)) connus.delete(id);
    const enPlace = q.objets.children;
    if (enPlace.length !== ordre.length || ordre.some((e, i) => enPlace[i] !== e)) q.objets.replaceChildren(...ordre);
  }

  private fabriquer(o: Objet, actif: boolean): HTMLElement {
    const d = el('div', `sg-objet${actif ? ' est-choisi' : ''}`);
    d.dataset.id = o.id;
    d.tabIndex = -1;
    if (o.graphique) {
      d.classList.add('est-graphique');
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', o.graphique.titre ? `Graphique : ${o.graphique.titre}` : 'Graphique');
      const dessin = el('div', 'sg-objet-corps');
      dessin.innerHTML = dessinerGraphique(résoudreGraphique(this.c, o.graphique).graphique, o.l, o.h);
      d.append(dessin);
    } else if (o.image) {
      const i = el('img', 'sg-objet-corps');
      i.src = o.image;
      i.alt = o.alt ?? '';
      i.draggable = false;
      d.append(i);
    } else {
      const t = el('div', 'sg-objet-corps sg-objet-texte', o.texte ?? '');
      if (o.fond) t.style.background = o.fond;
      if (o.bord) t.style.border = `1px solid ${o.bord}`;
      d.append(t);
    }
    if (actif) for (const p of POIGNÉES) { const e = el('span', `sg-coin sg-coin-${p}`); e.dataset.coin = p; d.append(e); }
    d.addEventListener('mousedown', (e) => this.saisir(e, o.id));
    d.addEventListener('dblclick', (e) => { e.stopPropagation(); if (this.courant) this.rappels.modifier(this.courant); });
    return d;
  }

  /** Déplacer l'objet, ou changer sa taille par un coin (Maj ou une image : proportions gardées). */
  private saisir(e: MouseEvent, id: string): void {
    e.stopPropagation();
    if (!this.rappels.finirSaisie()) return;
    const coin = (e.target as HTMLElement).dataset.coin;
    this.choisir(id);
    this.grille().focaliser();
    if (e.button !== 0) return;
    e.preventDefault();
    const o = this.courant!;
    const départ = this.boîte(o);
    const [x0, y0] = [e.clientX, e.clientY];
    const z = this.grille().zoom;
    const bouger = (m: MouseEvent) => {
      const [dx, dy] = [(m.clientX - x0) / z, (m.clientY - y0) / z];
      if (!this.geste && Math.hypot(dx, dy) < 3) return;
      let [x, y, l, h] = [départ.x, départ.y, o.l, o.h];
      if (!coin) { x += dx; y += dy; } else {
        if (coin.includes('d')) l = Math.max(MIN, o.l + dx);
        if (coin.includes('g')) l = Math.max(MIN, o.l - dx);
        if (coin.startsWith('b')) h = Math.max(MIN, o.h + dy);
        if (coin.startsWith('h')) h = Math.max(MIN, o.h - dy);
        if (coin.length === 2 && (o.image ? !m.shiftKey : m.shiftKey)) { const k = Math.max(l / o.l, h / o.h); [l, h] = [o.l * k, o.h * k]; }
        if (coin.includes('g')) x = départ.x + o.l - l;
        if (coin.startsWith('h')) y = départ.y + o.h - h;
      }
      this.geste = { ...o, ...this.grille().ancrer(x, y), l: Math.round(l), h: Math.round(h) };
      this.grille().programmer();
    };
    const finir = () => {
      document.removeEventListener('mousemove', bouger);
      document.removeEventListener('mouseup', finir);
      const g = this.geste;
      this.geste = null;
      if (g) this.régler(g.id, g);
    };
    document.addEventListener('mousemove', bouger);
    document.addEventListener('mouseup', finir);
  }

  régler(id: string, patch: Partial<Objet>): void {
    this.c.changer({ objets: this.c.f.objets.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
    this.rappels.changé();
  }
  /** Pose un objet à côté de la sélection, ou au milieu de ce qui est visible. */
  ajouter(o: Omit<Objet, 'id' | 'r' | 'c' | 'dx' | 'dy'>, place?: { x: number; y: number }): void {
    const g = this.grille();
    const z = this.c.borner(g.range());
    const b = g.boîte(z);
    const id = nouvelId();
    this.c.changer({ objets: [...this.c.f.objets, { ...o, id, ...g.ancrer(place?.x ?? b.x + b.l + 24, place?.y ?? b.y) }] });
    this.choisi = id;
    this.rappels.changé();
    g.montrer({ r: z.r1, c: Math.min(z.c2 + 1 + Math.ceil(o.l / 90), z.c2 + 6) });
    this.rappels.surChoix();
  }
  supprimer(): void {
    if (!this.courant) return;
    this.c.changer({ objets: this.c.f.objets.filter((o) => o.id !== this.choisi) });
    this.choisi = null;
    this.rappels.changé();
    this.rappels.surChoix();
  }
  dupliquer(): void {
    const o = this.courant;
    if (!o) return;
    const { x, y } = this.boîte(o);
    const { id: _id, r: _r, c: _c, dx: _dx, dy: _dy, ...reste } = o;
    this.ajouter(reste, { x: x + 20, y: y + 20 });
  }
  ordonner(devant: boolean): void {
    const o = this.courant;
    if (!o) return;
    const autres = this.c.f.objets.filter((x) => x !== o);
    this.c.changer({ objets: devant ? [...autres, o] : [o, ...autres] });
    this.rappels.changé();
  }
  /** Les touches quand un objet est choisi ; vrai si l'une d'elles a servi. */
  surTouche(e: KeyboardEvent): boolean {
    const o = this.courant;
    if (!o) return false;
    const pas = e.shiftKey ? 10 : 1;
    const sens = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
    if (sens && !e.ctrlKey) { const { x, y } = this.boîte(o); this.régler(o.id, this.grille().ancrer(x + sens[0] * pas, y + sens[1] * pas)); }
    else if (e.key === 'Delete' || e.key === 'Backspace') this.supprimer();
    else if (e.key === 'Escape') this.choisir(null);
    else if (e.key === 'Enter') this.rappels.modifier(o);
    else if (e.key.toLowerCase() === 'd' && e.ctrlKey) this.dupliquer();
    else return false;
    return true;
  }
}
