import { ChevronDown, ChevronRight, EyeOff, Sparkles } from 'lucide';
import { enInstantané, titreDe } from '../../formats/slides/model';
import { fr } from '../fr';
import { el, icône } from '../ui/dom';
import type { Atelier } from './atelier';
import { miniature } from './render';

const LARGEUR = 168;

export interface RappelsVignettes {
  /** Déplace les diapositives données devant celle de rang `vers` (ou à la fin). */
  déplacer(rangs: number[], vers: number): void;
  supprimer(): void;
  dupliquer(): void;
  ajouter(après: number): void;
  renommerSection(rang: number): void;
  /** Un double-clic dans la trieuse, ou Entrée : retour à la diapositive. */
  ouvrir(rang: number): void;
}
interface Vignette { b: HTMLButtonElement; numéro: HTMLElement; clé: string; vue: boolean; rang: number }

/** Les diapositives en petit : la colonne de gauche, ou toute la largeur dans la trieuse. */
export class Vignettes {
  readonly element = el('div', 'sl-panel');
  private readonly cartes = new Map<string, Vignette>();
  private readonly repliées = new Set<string>();
  private readonly observateur: IntersectionObserver | null;
  private clés = new WeakMap<HTMLElement, string>();
  private communs = '';
  private readonly titres = new Map<string, { clé: string; e: HTMLElement }>();
  private ancre = 0;
  taille = LARGEUR;

  constructor(private readonly a: Atelier, private readonly r: RappelsVignettes) {
    const e = this.element;
    e.tabIndex = 0;
    e.setAttribute('role', 'listbox');
    e.setAttribute('aria-multiselectable', 'true');
    e.setAttribute('aria-label', fr.slides.panel);
    this.observateur = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((liste) => {
      for (const x of liste) { const v = this.cartes.get((x.target as HTMLElement).dataset.id!); if (v) { v.vue = x.isIntersecting; if (v.vue) this.peindre(v); } }
    }, { root: e, rootMargin: '300px' });
    e.addEventListener('pointerdown', (p) => this.surPointeur(p));
    e.addEventListener('keydown', (k) => this.surTouche(k));
    e.addEventListener('dblclick', (d) => {
      // La cible de l'évènement est le panneau (il retient la souris) : on cherche ce qui est vraiment dessous.
      const b = document.elementFromPoint(d.clientX, d.clientY)?.closest<HTMLElement>('.thumb');
      if (b) this.r.ouvrir(Number(b.dataset.index));
      else if (!(d.target as HTMLElement).closest('.sl-section')) this.r.ajouter(this.a.doc.slides.length - 1);
    });
  }

  get grille(): boolean { return this.element.classList.contains('est-trieuse'); }
  set grille(oui: boolean) { this.element.classList.toggle('est-trieuse', oui); this.actualiser(true); }

  /** Remet la liste en accord avec le document ; seules les diapositives changées et visibles sont redessinées. */
  actualiser(montrer = false): void {
    const { doc, courante } = this.a;
    const choisies = new Set(this.a.choisies());
    this.communs = enInstantané([doc.theme, doc.background, doc.layouts, doc.width, doc.height, this.taille]);
    const vues = new Set<string>();
    const contenu: HTMLElement[] = [];
    let repliée = false;
    doc.slides.forEach((d, i) => {
      if (d.section !== undefined) {
        repliée = this.repliées.has(d.id);
        // Un titre inchangé garde son élément : le remplacer entre deux clics ferait perdre le double-clic.
        const clé = `${i} ${repliée} ${d.section}`;
        let t = this.titres.get(d.id);
        if (t?.clé !== clé) this.titres.set(d.id, (t = { clé, e: this.titreDeSection(i, d.section, d.id, repliée) }));
        contenu.push(t.e);
      }
      const v = this.cartes.get(d.id) ?? this.créer(d.id);
      vues.add(d.id);
      v.rang = i;
      const { b } = v;
      b.dataset.index = String(i);
      b.classList.toggle('is-current', i === courante);
      b.classList.toggle('est-choisie', choisies.has(i));
      b.classList.toggle('est-masquée', !!d.hidden);
      b.setAttribute('aria-selected', String(choisies.has(i)));
      const titre = titreDe(d);
      b.setAttribute('aria-label', `${fr.slides.thumb(i + 1)}${titre ? ` : ${titre}` : ''}${d.hidden ? ' (masquée)' : ''}`);
      v.numéro.textContent = String(i + 1);
      b.querySelector<HTMLElement>('.thumb-masquée')!.hidden = !d.hidden;
      b.querySelector<HTMLElement>('.thumb-animée')!.hidden = !d.transition?.type && !d.anims?.length;
      b.hidden = repliée;
      contenu.push(b);
      if (v.vue || !this.observateur) this.peindre(v);
    });
    for (const [id, v] of this.cartes) if (!vues.has(id)) { this.observateur?.unobserve(v.b); this.cartes.delete(id); }
    const actuels = [...this.element.children];
    if (actuels.length !== contenu.length || contenu.some((x, i) => x !== actuels[i])) {
      const y = this.element.scrollTop;
      this.element.replaceChildren(...contenu);
      this.element.scrollTop = y;
    }
    if (montrer) this.montrer(courante);
  }
  montrer(rang: number): void { this.element.querySelector(`.thumb[data-index="${rang}"]`)?.scrollIntoView({ block: 'nearest' }); }

  private créer(id: string): Vignette {
    const b = el('button', 'thumb');
    b.type = 'button';
    b.tabIndex = -1;
    b.dataset.id = id;
    b.setAttribute('role', 'option');
    const numéro = el('span', 'thumb-number');
    const marge = el('span', 'thumb-marge');
    const masquée = el('span', 'thumb-masquée');
    masquée.title = 'Diapositive masquée';
    masquée.append(icône(EyeOff, 13));
    const animée = el('span', 'thumb-animée');
    animée.title = 'Transition ou animation';
    animée.append(icône(Sparkles, 13));
    marge.append(numéro, animée, masquée);
    const place = el('span', 'thumb-place');
    b.append(marge, place);
    const v: Vignette = { b, numéro, clé: '', vue: !this.observateur, rang: 0 };
    this.cartes.set(id, v);
    this.observateur?.observe(b);
    return v;
  }
  private peindre(v: Vignette): void {
    const { doc } = this.a;
    const d = doc.slides[v.rang];
    if (!d) return;
    const place = v.b.querySelector<HTMLElement>('.thumb-place')!;
    const clé = `${v.rang}|${enInstantané(d)}|${this.communs}`;
    if (this.clés.get(place) === clé) return;
    this.clés.set(place, clé);
    place.replaceChildren(miniature(doc, v.rang, this.taille));
  }

  private titreDeSection(rang: number, nom: string, id: string, repliée: boolean): HTMLElement {
    const t = el('div', 'sl-section');
    t.dataset.rang = String(rang);
    const b = el('button', 'tb-btn');
    b.type = 'button';
    b.title = repliée ? 'Déplier la section' : 'Replier la section';
    b.setAttribute('aria-label', b.title);
    b.append(icône(repliée ? ChevronRight : ChevronDown, 14));
    b.addEventListener('click', () => { if (repliée) this.repliées.delete(id); else this.repliées.add(id); this.actualiser(); });
    const texte = el('span', 'sl-section-nom', nom || 'Section sans titre');
    texte.title = 'Double-clic pour renommer';
    texte.addEventListener('dblclick', () => this.r.renommerSection(rang));
    texte.addEventListener('click', () => { const l = this.a.doc.slides; let fin = rang + 1; while (fin < l.length && l[fin].section === undefined) fin++; this.a.choisir(Array.from({ length: fin - rang }, (_, i) => rang + i), rang); });
    t.append(b, texte);
    return t;
  }

  // ---------- Souris ----------

  private surPointeur(e: PointerEvent): void {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.thumb');
    if (!b) return;
    const rang = Number(b.dataset.index);
    const choisies = this.a.choisies();
    if (e.button === 2) { if (!choisies.includes(rang)) this.a.choisir([rang], rang); return; }
    if (e.button !== 0) return;
    e.preventDefault();
    this.element.focus({ preventScroll: true });
    if (e.shiftKey) { const [x, y] = [Math.min(this.ancre, rang), Math.max(this.ancre, rang)]; this.a.choisir(Array.from({ length: y - x + 1 }, (_, i) => x + i), rang); return; }
    if (e.ctrlKey || e.metaKey) {
      const reste = choisies.includes(rang) && choisies.length > 1 ? choisies.filter((x) => x !== rang) : [...choisies, rang];
      this.ancre = rang;
      this.a.choisir(reste, reste.includes(rang) ? rang : reste[0]);
      return;
    }
    const déjà = choisies.includes(rang) && choisies.length > 1;
    this.ancre = rang;
    if (!déjà) this.a.choisir([rang], rang);
    this.glisser(e, déjà ? choisies : [rang], () => { if (déjà) this.a.choisir([rang], rang); });
  }

  /** Glisse des diapositives : un trait montre où elles vont tomber, la liste défile près des bords. */
  private glisser(e: PointerEvent, rangs: number[], siClic: () => void): void {
    const trait = el('div', 'sl-insertion');
    let vers: number | null = null;
    let bougé = false;
    let vitesse = 0;
    let boucle = 0;
    const défiler = (): void => { if (vitesse) this.element.scrollTop += vitesse; boucle = requestAnimationFrame(défiler); };
    const viser = (x: number, y: number): void => {
      const cartes = [...this.element.querySelectorAll<HTMLElement>('.thumb:not([hidden])')];
      const cadre = this.element.getBoundingClientRect();
      vers = null;
      for (const c of cartes) {
        const r = c.getBoundingClientRect();
        const avant = this.grille ? (y < r.bottom && x < r.left + r.width / 2) || y < r.top : y < r.top + r.height / 2;
        if (avant) { vers = Number(c.dataset.index); break; }
      }
      const cible = cartes.find((c) => Number(c.dataset.index) === vers);
      vers ??= this.a.doc.slides.length;
      const r = (cible ?? cartes[cartes.length - 1])?.getBoundingClientRect();
      if (!r) return;
      const [gx, gy] = [r.left - cadre.left + this.element.scrollLeft, r.top - cadre.top + this.element.scrollTop];
      Object.assign(trait.style, this.grille
        ? { left: `${cible ? gx - 7 : gx + r.width + 5}px`, top: `${gy}px`, width: '3px', height: `${r.height}px` }
        : { left: '8px', right: '8px', top: `${cible ? gy - 4 : gy + r.height + 1}px`, width: 'auto', height: '3px' });
      if (!trait.isConnected) this.element.append(trait);
      vitesse = y < cadre.top + 36 ? -10 : y > cadre.bottom - 36 ? 10 : 0;
    };
    const bouger = (m: PointerEvent): void => {
      if (!bougé && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 6) return;
      if (!bougé) { bougé = true; this.element.classList.add('en-glisser'); boucle = requestAnimationFrame(défiler); }
      viser(m.clientX, m.clientY);
    };
    const finir = (m: PointerEvent): void => {
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', finir);
      window.removeEventListener('pointercancel', finir);
      cancelAnimationFrame(boucle);
      trait.remove();
      this.element.classList.remove('en-glisser');
      if (!bougé) return siClic();
      if (m.type === 'pointerup' && vers !== null) this.r.déplacer(rangs, vers);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', finir);
    window.addEventListener('pointercancel', finir);
  }

  // ---------- Clavier ----------

  private surTouche(e: KeyboardEvent): void {
    const { courante, doc } = this.a;
    const ctrl = e.ctrlKey || e.metaKey;
    const total = doc.slides.length;
    const parRangée = this.grille ? Math.max(1, Math.round((this.element.clientWidth - 24) / (this.taille + 46))) : 1;
    const pas = { ArrowUp: -parRangée, ArrowDown: parRangée, ArrowLeft: -1, ArrowRight: 1, Home: -total, End: total }[e.key];
    const faire = (f: () => void): void => { e.preventDefault(); e.stopPropagation(); f(); };
    if (pas !== undefined && ctrl && Math.abs(pas) < total) return faire(() => { const l = this.a.choisies(); const vers = pas < 0 ? Math.max(0, l[0] - 1) : Math.min(total, l[l.length - 1] + 2); this.r.déplacer(l, vers); });
    if (pas !== undefined) {
      const vers = Math.max(0, Math.min(total - 1, courante + pas));
      return faire(() => {
        if (e.shiftKey) { const [x, y] = [Math.min(this.ancre, vers), Math.max(this.ancre, vers)]; this.a.choisir(Array.from({ length: y - x + 1 }, (_, i) => x + i), vers); } else { this.ancre = vers; this.a.choisir([vers], vers); }
      });
    }
    if (e.key === 'Delete' || e.key === 'Backspace') return faire(() => this.r.supprimer());
    if (ctrl && e.key.toLowerCase() === 'd') return faire(() => this.r.dupliquer());
    if (ctrl && e.key.toLowerCase() === 'a') return faire(() => this.a.choisir(doc.slides.map((_, i) => i), courante));
    if (e.key === 'Enter') return faire(() => (this.grille ? this.r.ouvrir(courante) : this.r.ajouter(courante)));
  }
}
