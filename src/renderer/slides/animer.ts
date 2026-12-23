import { enHex } from '../../formats/slides/couleurs';
import type { Anim, AnimEffect, Direction, Slide, SlidesDoc, Transition, TransitionType } from '../../formats/slides/model';
import { contexteDe, rendreDiapo, type ModeDeRendu } from './render';
import { el } from '../ui/dom';

/** Le jeu des transitions et des animations, avec les animations du navigateur. */

export const NOMS_DE_TRANSITION: [TransitionType | null, string][] = [
  [null, 'Aucune'], ['fade', 'Fondu'], ['push', 'Pousser'], ['wipe', 'Balayer'], ['split', 'Diviser'], ['cover', 'Recouvrir'], ['uncover', 'Découvrir'], ['zoom', 'Zoom'], ['circle', 'Cercle'], ['blinds', 'Stores'], ['dissolve', 'Dissoudre'], ['flip', 'Retourner'], ['cut', 'Couper'], ['random', 'Au hasard'],
];
export const avecDirection = (t: TransitionType | null | undefined): boolean => !!t && /^(push|wipe|cover|uncover|flip)$/.test(t);
export const NOMS_DE_GENRE: Record<Anim['kind'], string> = { entr: 'Entrée', emph: 'Accentuation', exit: 'Sortie' };
const ENTRÉES: [AnimEffect, string][] = [['appear', 'Apparaître'], ['fade', 'Fondu'], ['fly', 'Entrer depuis un bord'], ['float', 'Flotter'], ['wipe', 'Balayer'], ['split', 'Diviser'], ['zoom', 'Zoom'], ['spin', 'Tourner'], ['bounce', 'Rebondir']];
export const EFFETS_PAR_GENRE: Record<Anim['kind'], [AnimEffect, string][]> = {
  entr: ENTRÉES,
  emph: [['pulse', 'Impulsion'], ['grow', 'Agrandir'], ['spin', 'Tourner'], ['teeter', 'Balancer'], ['color', 'Changer de couleur'], ['blink', 'Clignoter']],
  exit: ENTRÉES.map(([id, nom]) => [id, { appear: 'Disparaître', fly: 'Sortir vers un bord' }[id as string] ?? nom]),
};
export const nomDEffet = (a: Pick<Anim, 'kind' | 'effect'>): string => EFFETS_PAR_GENRE[a.kind].find(([id]) => id === a.effect)?.[1] ?? 'Fondu';
export const animAvecDirection = (a: Pick<Anim, 'kind' | 'effect'>): boolean => a.kind !== 'emph' && /^(fly|float|wipe)$/.test(a.effect);

const CACHÉ: Record<Direction, string> = { l: 'inset(0 100% 0 0)', r: 'inset(0 0 0 100%)', u: 'inset(0 0 100% 0)', d: 'inset(100% 0 0 0)' };
const ENTIER = 'inset(-5%)';

/** Les images clés d'un effet ; celles d'une sortie se lisent à l'envers. */
function imagesClés(a: Anim, e: HTMLElement, doc: SlidesDoc): { clés: Keyframe[]; easing: string } {
  const côté = a.dir ?? 'd';
  if (a.kind === 'emph') {
    switch (a.effect) {
      case 'grow': return { clés: [{ scale: '1' }, { scale: '1.5' }], easing: 'ease-in-out' };
      case 'spin': return { clés: [{ rotate: '0deg' }, { rotate: '360deg' }], easing: 'ease-in-out' };
      case 'teeter': return { clés: [0, 3, 0, -3, 0, 3, 0, -3, 0].map((d) => ({ rotate: `${d}deg` })), easing: 'linear' };
      case 'color': return { clés: [{}, { color: enHex('accent2', doc.theme) }], easing: 'ease' };
      case 'blink': return { clés: [{ opacity: 1 }, { opacity: 0, offset: 0.25 }, { opacity: 0, offset: 0.75 }, { opacity: 1 }], easing: 'linear' };
      default: return { clés: [{ scale: '1' }, { scale: '1.06' }, { scale: '1' }], easing: 'ease-in-out' };
    }
  }
  const zone = e.closest<HTMLElement>('.slide');
  const k = zone && zone.offsetWidth ? zone.getBoundingClientRect().width / zone.offsetWidth || 1 : 1;
  const [bz, be] = [zone?.getBoundingClientRect(), e.getBoundingClientRect()];
  const loin = { l: bz ? -(be.right - bz.left) / k : -doc.width, r: bz ? (bz.right - be.left) / k : doc.width, u: bz ? -(be.bottom - bz.top) / k : -doc.height, d: bz ? (bz.bottom - be.top) / k : doc.height };
  switch (a.effect) {
    case 'appear': return { clés: [], easing: 'linear' };
    case 'fly': return { clés: [{ translate: /[lr]/.test(côté) ? `${loin[côté]}px 0` : `0 ${loin[côté]}px` }, { translate: '0 0' }], easing: 'cubic-bezier(.2,.7,.3,1)' };
    case 'float': return { clés: [{ opacity: 0, translate: { l: '-60px 0', r: '60px 0', u: '0 -60px', d: '0 60px' }[côté] }, { translate: '0 0' }], easing: 'ease-out' };
    case 'wipe': return { clés: [{ clipPath: CACHÉ[côté] }, { clipPath: ENTIER }], easing: 'ease-in-out' };
    case 'split': return { clés: [{ clipPath: 'inset(0 50%)' }, { clipPath: ENTIER }], easing: 'ease-in-out' };
    case 'zoom': return { clés: [{ opacity: 0, scale: '0' }, { scale: '1' }], easing: 'ease-out' };
    case 'spin': return { clés: [{ opacity: 0, rotate: '-360deg', scale: '.2' }, { rotate: '0deg', scale: '1' }], easing: 'ease-out' };
    case 'bounce': return { clés: [{ opacity: 0, translate: '0 -140px', easing: 'ease-in' }, { opacity: 1, translate: '0 0', offset: 0.4, easing: 'ease-out' }, { translate: '0 -46px', offset: 0.6, easing: 'ease-in' }, { translate: '0 0', offset: 0.78, easing: 'ease-out' }, { translate: '0 -14px', offset: 0.89, easing: 'ease-in' }, { translate: '0 0' }], easing: 'linear' };
    default: return { clés: [{ opacity: 0 }, {}], easing: 'ease' };
  }
}

/** Joue un effet ; à la fin d'une sortie, l'objet disparaît. */
function jouer(a: Anim, e: HTMLElement, doc: SlidesDoc, délai: number, instantané: boolean): Animation[] {
  const { clés, easing } = imagesClés(a, e, doc);
  const cibles = a.effect === 'color' ? [e, ...e.querySelectorAll<HTMLElement>('.par, .par span')] : [e];
  const finir = (): void => { if (a.kind === 'exit') e.style.visibility = 'hidden'; };
  const montrer = (): void => { if (a.kind === 'entr') e.style.visibility = ''; };
  if (instantané || !clés.length) {
    if (instantané) {
      montrer();
      finir();
      return a.kind === 'emph' && /^(grow|color)$/.test(a.effect) ? cibles.map((c) => { const x = c.animate(clés, { duration: 1, fill: 'forwards' }); x.finish(); return x; }) : [];
    }
    const attente = e.animate([], { duration: Math.max(1, délai) });
    attente.onfinish = () => { montrer(); finir(); };
    return [attente];
  }
  const animations = cibles.map((c) => c.animate(clés, { duration: Math.max(1, a.duration), delay: délai, easing, fill: a.kind === 'emph' ? 'forwards' : a.kind === 'entr' ? 'backwards' : 'none', direction: a.kind === 'exit' ? 'reverse' : 'normal' }));
  montrer();
  animations[0].onfinish = finir;
  return animations;
}

interface Départ { a: Anim; e: HTMLElement; délai: number }

/** Une diapositive affichée dans une fenêtre, qui sait jouer ses transitions et ses animations étape par étape. */
export class Projection {
  readonly element = el('div', 'present-stage');
  private diapo: HTMLElement | null = null;
  private étapes: Départ[][] = [];
  private position = 0;
  private enCours: Animation[] = [];
  private jeton = 0;
  rang = 0;

  constructor(private readonly doc: SlidesDoc, private readonly mode: ModeDeRendu = 'présentation') {}

  get étape(): number { return this.position; }
  /** Combien de clics avant la diapositive suivante. */
  get restantes(): number { return this.étapes.length - 1 - this.position; }
  get contenu(): HTMLElement | null { return this.diapo; }

  /** Affiche une diapositive ; « fin » la montre avec toutes ses animations déjà jouées. */
  montrer(rang: number, options: { étape?: number | 'fin'; transition?: boolean; surFin?: () => void } = {}): void {
    this.finir();
    const jeton = ++this.jeton;
    const avant = this.diapo;
    this.rang = rang;
    const d = this.doc.slides[rang];
    const neuve = (this.diapo = rendreDiapo(contexteDe(this.doc, rang, this.mode)));
    const t = d.transition;
    this.element.replaceChildren(...(options.transition && avant && t?.type && t.type !== 'cut' ? [avant, neuve] : [neuve]));
    this.préparer(d);
    const n = options.étape === 'fin' ? this.étapes.length - 1 : Math.min(options.étape ?? 0, this.étapes.length - 1);
    this.position = n;
    if (options.étape !== undefined && options.étape !== 0) for (const x of this.étapes.slice(0, n + 1).flat()) jouer(x.a, x.e, this.doc, 0, true);
    const lancer = (): void => {
      if (jeton !== this.jeton) return;
      avant?.remove();
      if (!options.étape) this.lancer(0);
      for (const m of neuve.querySelectorAll<HTMLMediaElement>('[data-auto]')) void m.play().catch(() => undefined);
      options.surFin?.();
    };
    if (options.transition && avant && t?.type && t.type !== 'cut') {
      this.enCours = transiter(avant, neuve, t);
      void Promise.all(this.enCours.map((x) => x.finished.catch(() => undefined))).then(lancer);
    } else lancer();
  }

  private préparer(d: Slide): void {
    this.étapes = [[]];
    const vus = new Set<string>();
    let fin = 0;
    let début = 0;
    const ajouter = (a: Anim, e: HTMLElement, déclenche: Anim['trigger']): void => {
      if (déclenche === 'click') { this.étapes.push([]); début = fin = 0; }
      if (déclenche === 'after') début = fin;
      const délai = début + (a.delay ?? 0);
      this.étapes[this.étapes.length - 1].push({ a, e, délai });
      fin = Math.max(fin, délai + (a.effect === 'appear' ? 0 : a.duration));
    };
    for (const a of d.anims ?? []) {
      const e = this.diapo!.querySelector<HTMLElement>(`.obj[data-id="${CSS.escape(a.target)}"]`);
      if (!e) continue;
      const pars = a.byParagraph ? [...e.querySelectorAll<HTMLElement>('.par')].filter((p) => p.textContent!.trim()) : [];
      if (a.kind === 'entr' && !vus.has(a.target)) for (const x of pars.length ? pars : [e]) x.style.visibility = 'hidden';
      vus.add(a.target);
      if (pars.length > 1) pars.forEach((p, i) => ajouter(a, p, i ? (a.trigger === 'click' ? 'click' : 'after') : a.trigger));
      else ajouter(a, pars[0] ?? e, a.trigger);
    }
  }
  private lancer(n: number): void { this.enCours = (this.étapes[n] ?? []).flatMap((x) => jouer(x.a, x.e, this.doc, x.délai, false)); }

  /** Joue l'étape suivante ; faux s'il n'y en a plus : c'est le moment de changer de diapositive. */
  avancer(): boolean {
    if (this.position >= this.étapes.length - 1) return false;
    this.finir();
    this.lancer(++this.position);
    return true;
  }
  /** Revient à l'étape d'avant ; faux au début de la diapositive. */
  reculer(): boolean {
    if (this.position <= 0) return false;
    this.montrer(this.rang, { étape: this.position - 1 || undefined });
    if (!this.position) { this.finir(); }
    return true;
  }
  /** Termine tout de suite ce qui bouge. */
  finir(): void {
    for (const x of this.enCours) { try { x.finish(); } catch { x.cancel(); } }
    this.enCours = [];
  }
  /** Le temps que prend l'étape en cours, en millisecondes. */
  get durée(): number { return Math.max(0, ...(this.étapes[this.position] ?? []).map((x) => x.délai + x.a.duration)); }
}

/** Passe d'une diapositive à la suivante. */
export function transiter(avant: HTMLElement, après: HTMLElement, t: Transition): Animation[] {
  const types = NOMS_DE_TRANSITION.map(([id]) => id).filter((x): x is TransitionType => !!x && x !== 'random' && x !== 'cut');
  const type = t.type === 'random' ? types[Math.floor(Math.random() * types.length)] : t.type;
  // Une direction est un sens de mouvement : « l » vient de la droite et va vers la gauche.
  const dir = t.dir ?? 'l';
  const [dx, dy] = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] }[dir];
  const o: KeyframeAnimationOptions = { duration: Math.max(1, t.duration), easing: 'ease-in-out', fill: 'backwards' };
  const vers = (x: number, y: number): string => `${x * 100}% ${y * 100}%`;
  for (const e of [avant, après]) { e.style.position = 'absolute'; e.style.inset = '0 auto auto 0'; }
  switch (type) {
    case 'push': return [avant.animate([{ translate: '0 0' }, { translate: vers(dx, dy) }], { ...o, fill: 'both' }), après.animate([{ translate: vers(-dx, -dy) }, { translate: '0 0' }], o)];
    case 'cover': return [après.animate([{ translate: vers(-dx, -dy) }, { translate: '0 0' }], o)];
    case 'uncover': avant.style.zIndex = '1'; return [avant.animate([{ translate: '0 0' }, { translate: vers(dx, dy) }], { ...o, fill: 'both' })];
    case 'wipe': return [après.animate([{ clipPath: CACHÉ[({ l: 'r', r: 'l', u: 'd', d: 'u' } as const)[dir]] }, { clipPath: 'inset(0)' }], o)];
    case 'split': return [après.animate([{ clipPath: 'inset(0 50%)' }, { clipPath: 'inset(0)' }], o)];
    case 'zoom': return [après.animate([{ opacity: 0, scale: '.4' }, { opacity: 1, scale: '1' }], o)];
    case 'circle': return [après.animate([{ clipPath: 'circle(0)' }, { clipPath: 'circle(75%)' }], o)];
    case 'dissolve': return [après.animate([{ opacity: 0, filter: 'blur(14px)' }, { opacity: 1, filter: 'blur(0)' }], o)];
    case 'flip': {
      const sens = dir === 'r' ? 1 : -1;
      const moitié = { ...o, duration: Math.max(1, t.duration / 2) };
      const p = 'perspective(1800px)';
      const [a0, b0] = [avant.style.transform, après.style.transform];
      return [avant.animate([{ transform: `${a0} ${p} rotateY(0)` }, { transform: `${a0} ${p} rotateY(${90 * sens}deg)` }], { ...moitié, easing: 'ease-in', fill: 'both' }), après.animate([{ transform: `${b0} ${p} rotateY(${-90 * sens}deg)` }, { transform: `${b0} ${p} rotateY(0)` }], { ...moitié, delay: t.duration / 2, easing: 'ease-out' })];
    }
    case 'blinds': {
      const n = 8;
      const bandes = (l: number): Keyframe => ({ maskImage: Array.from({ length: n }, () => 'linear-gradient(#000,#000)').join(','), maskRepeat: 'no-repeat', maskPosition: Array.from({ length: n }, (_, i) => `0 ${(i * 100) / (n - 1)}%`).join(','), maskSize: Array.from({ length: n }, () => `100% ${l}%`).join(',') });
      return [après.animate([bandes(0), bandes(100 / n + 0.3)], o)];
    }
    default: return [après.animate([{ opacity: 0 }, { opacity: 1 }], o)];
  }
}
