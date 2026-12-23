import { ArrowDown, ArrowUp, MousePointerClick, Play, Plus, Trash2 } from 'lucide';
import { nouvelId, tousLesObjets, type Anim, type AnimEffect, type Direction } from '../../formats/slides/model';
import { el, icône } from '../ui/dom';
import type { Entrée } from '../ui/menu';
import { créerMenu } from '../ui/menu';
import { attacherPopup } from '../ui/popup';
import { créerVolet, type Volet } from '../ui/volet';
import type { Atelier } from './atelier';
import { EFFETS_PAR_GENRE, NOMS_DE_GENRE, Projection, animAvecDirection, nomDEffet, transiter } from './animer';
import { nomDObjet } from './fenetres';
import { contexteDe, rendreDiapo } from './render';

export const CÔTÉS: [Direction, string][] = [['d', 'Le bas'], ['u', 'Le haut'], ['l', 'La gauche'], ['r', 'La droite']];
export const DÉCLENCHEURS: [Anim['trigger'], string][] = [['click', 'Au clic'], ['with', 'Avec la précédente'], ['after', 'Après la précédente']];

export interface VoletAnimations extends Volet {
  actualiser(): void;
  /** L'animation choisie dans la liste, ou la première de l'objet choisi. */
  courante(): Anim | null;
  modifier(f: (x: Anim) => void): void;
}

/** Donne une animation de plus à chaque objet choisi. */
export function ajouterAnimation(a: Atelier, kind: Anim['kind'], effect: AnimEffect): void {
  const s = a.scène.sélection();
  if (!s.length) { a.notifier({ kind: 'info', text: "Choisis d'abord l'objet à animer." }); return; }
  a.changer(() => {
    const neuves = s.map((o, i): Anim => ({ id: nouvelId(), target: o.id, kind, effect, trigger: i ? 'with' : 'click', duration: effect === 'appear' ? 0 : effect === 'bounce' ? 1200 : 500, ...(animAvecDirection({ kind, effect }) ? { dir: 'd' as const } : {}) }));
    a.diapo.anims = [...(a.diapo.anims ?? []), ...neuves];
  });
  aperçu(a, a.diapo.anims!.slice(-s.length));
}
export const menuDAnimations = (a: Atelier): Entrée[] => (['entr', 'emph', 'exit'] as const).flatMap((k, i): Entrée[] => [
  ...(i ? [{ séparateur: true as const }] : []), { titre: NOMS_DE_GENRE[k] },
  ...EFFETS_PAR_GENRE[k].map(([id, nom]): Entrée => ({ libellé: nom, action: `anim:${k}:${id}`, faire: () => ajouterAnimation(a, k, id) })),
]);

/** Rejoue la diapositive par-dessus la zone d'édition : ses animations, ou seulement celles données. */
export function aperçu(a: Atelier, anims?: Anim[]): void {
  const { cadre } = a.scène;
  cadre.querySelector('.stage-apercu')?.remove();
  const diapo = { ...a.diapo, anims: (anims ?? a.diapo.anims ?? []).map((x, i) => ({ ...x, trigger: x.trigger === 'click' ? (i ? 'after' : 'with') : x.trigger }) as Anim), transition: undefined };
  if (!diapo.anims.length) return;
  const doc = { ...a.doc, slides: a.doc.slides.map((d) => (d === a.diapo ? diapo : d)) };
  const p = new Projection(doc, 'miniature');
  poserAperçu(a, p.element);
  p.montrer(a.courante, { surFin: () => setTimeout(() => p.element.parentElement?.remove(), p.durée + 500) });
}
/** Rejoue la transition qui amène à la diapositive affichée. */
export function aperçuDeTransition(a: Atelier): void {
  const t = a.diapo.transition;
  a.scène.cadre.querySelector('.stage-apercu')?.remove();
  if (!t?.type || t.type === 'cut') return;
  const scène = el('div', 'present-stage');
  const avant = a.courante > 0 ? rendreDiapo(contexteDe(a.doc, a.courante - 1)) : Object.assign(el('div', 'slide'), { style: `width:${a.doc.width}px;height:${a.doc.height}px;background:#000` });
  const après = rendreDiapo(contexteDe(a.doc, a.courante));
  scène.append(avant, après);
  poserAperçu(a, scène);
  void Promise.all(transiter(avant, après, t).map((x) => x.finished.catch(() => undefined))).then(() => setTimeout(() => scène.parentElement?.remove(), 150));
}
function poserAperçu(a: Atelier, contenu: HTMLElement): void {
  const boîte = el('div', 'stage-apercu');
  contenu.style.width = `${a.doc.width}px`;
  contenu.style.height = `${a.doc.height}px`;
  contenu.style.transform = `scale(${a.scène.échelleActuelle})`;
  boîte.append(contenu);
  boîte.addEventListener('pointerdown', (e) => { e.stopPropagation(); boîte.remove(); });
  a.scène.cadre.append(boîte);
}

/** Le volet « Animations » : l'ordre, le départ et la durée de chaque effet. */
/** Les numéros d'ordre se voient sur la diapositive quand le volet ou l'onglet Animations est ouvert. */
export function créerVoletAnimations(a: Atelier, ongletOuvert: () => boolean): VoletAnimations {
  const volet = créerVolet({ titre: 'Animations', classe: 'volet-animations', surOuverture: () => actualiser(), surFermeture: () => { actualiser(); a.scène.element.focus(); } });
  let choisie: string | null = null;

  const courante = (): Anim | null => {
    const l = a.diapo.anims ?? [];
    const ids = a.scène.sélection().map((o) => o.id);
    const c = l.find((x) => x.id === choisie);
    return c && (!ids.length || ids.includes(c.target)) ? c : (l.find((x) => ids.includes(x.target)) ?? null);
  };
  const modifier = (f: (x: Anim) => void): void => { const c = courante(); if (c) a.changer(() => f(c)); };
  const déplacer = (id: string, pas: number): void => a.changer(() => {
    const l = a.diapo.anims!;
    const i = l.findIndex((x) => x.id === id);
    const j = i + pas;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
  });
  const outil = (titre: string, i: Parameters<typeof icône>[0], faire: () => void, disponible = true): HTMLButtonElement => {
    const b = el('button', 'tb-btn');
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.disabled = !disponible;
    b.append(icône(i, 15));
    b.addEventListener('click', (e) => { e.stopPropagation(); faire(); });
    return b;
  };
  const choix = <T extends string>(libellé: string, valeur: T, options: [T, string][], changer: (v: T) => void): HTMLElement => {
    const l = el('label', 'fmt-ligne');
    const s = el('select', 'dialog-input fmt-choix');
    for (const [v, t] of options) s.append(Object.assign(el('option', undefined, t), { value: v }));
    s.value = valeur;
    s.addEventListener('change', () => changer(s.value as T));
    l.append(el('span', 'fmt-libellé', libellé), s);
    return l;
  };
  const secondes = (libellé: string, ms: number, changer: (ms: number) => void): HTMLElement => {
    const l = el('label', 'fmt-ligne');
    const g = el('span', 'champ-nombre-groupe');
    const e = Object.assign(el('input', 'dialog-input fmt-nombre'), { type: 'number', min: '0', max: '60', step: '0.25', value: String(ms / 1000) });
    e.addEventListener('change', () => { if (Number.isFinite(e.valueAsNumber)) changer(Math.round(Math.max(0, Math.min(60, e.valueAsNumber)) * 1000)); });
    e.addEventListener('keydown', (k) => k.stopPropagation());
    g.append(e, el('span', 'champ-unité', 's'));
    l.append(el('span', 'fmt-libellé', libellé), g);
    return l;
  };

  const badges = (): void => {
    for (const x of a.scène.toile.querySelectorAll('.anim-badge')) x.remove();
    if (!volet.ouvert && !ongletOuvert()) return;
    let clic = 0;
    const parObjet = new Map<string, number[]>();
    for (const x of a.diapo.anims ?? []) { if (x.trigger === 'click') clic++; parObjet.set(x.target, [...new Set([...(parObjet.get(x.target) ?? []), clic])]); }
    const objets = new Map([...tousLesObjets(a.diapo.objects)].map((o) => [o.id, o]));
    for (const [id, numéros] of parObjet) {
      const o = objets.get(id);
      if (!o) continue;
      const p = a.scène.pose(o);
      const b = el('div', 'anim-badge', numéros.join(' '));
      b.style.left = `${p.x}px`;
      b.style.top = `${p.y}px`;
      a.scène.toile.append(b);
    }
  };

  const actualiser = (): void => {
    badges();
    if (!volet.ouvert) return;
    if (volet.corps.contains(document.activeElement) && document.activeElement?.matches('input:active')) return;
    const l = a.diapo.anims ?? [];
    const objets = new Map([...tousLesObjets(a.diapo.objects)].map((o) => [o.id, o]));
    const c = courante();
    const ajouter = el('button', 'btn fmt-bouton');
    ajouter.type = 'button';
    ajouter.disabled = !a.scène.sélection().length;
    ajouter.title = ajouter.disabled ? "Choisis d'abord un objet" : 'Ajouter une animation';
    ajouter.append(icône(Plus, 15), el('span', undefined, 'Ajouter'));
    attacherPopup(ajouter, (fermer) => créerMenu(menuDAnimations(a), fermer));
    const lire = el('button', 'btn fmt-bouton');
    lire.type = 'button';
    lire.disabled = !l.length;
    lire.append(icône(Play, 15), el('span', undefined, 'Lire'));
    lire.addEventListener('click', () => aperçu(a));
    const tête = el('div', 'fmt-boutons');
    tête.append(ajouter, lire);
    const liste = el('ol', 'anim-liste');
    let clic = 0;
    l.forEach((x, i) => {
      if (x.trigger === 'click') clic++;
      const ligne = el('li', `anim-ligne${x === c ? ' is-active' : ''}`);
      ligne.dataset.id = x.id;
      const b = el('button', 'anim-nom');
      b.type = 'button';
      const o = objets.get(x.target);
      const repère = el('span', 'anim-clic');
      if (x.trigger === 'click') repère.append(icône(MousePointerClick, 13), String(clic));
      b.append(repère, el('span', 'anim-objet', o ? nomDObjet(o) : 'Objet'), el('span', 'anim-effet', `${NOMS_DE_GENRE[x.kind]} · ${nomDEffet(x)}`));
      b.addEventListener('click', () => { choisie = x.id; if (o) { a.scène.sélectionner(o.id, a.scène.parents(o.id).at(-1)?.id ?? null); } actualiser(); });
      ligne.append(b, outil('Avancer', ArrowUp, () => déplacer(x.id, -1), i > 0), outil('Reculer', ArrowDown, () => déplacer(x.id, 1), i < l.length - 1), outil('Supprimer', Trash2, () => a.changer(() => { a.diapo.anims = l.filter((y) => y !== x); if (!a.diapo.anims.length) delete a.diapo.anims; })));
      liste.append(ligne);
    });
    const contenu: HTMLElement[] = [tête, l.length ? liste : el('p', 'volet-vide', 'Aucune animation sur cette diapositive. Choisis un objet, puis « Ajouter ».')];
    if (c) {
      const o = objets.get(c.target);
      const réglages = el('div', 'anim-réglages');
      réglages.append(
        choix('Effet', c.effect, EFFETS_PAR_GENRE[c.kind], (v) => { modifier((x) => { x.effect = v; if (animAvecDirection(x)) x.dir ??= 'd'; else delete x.dir; if (v === 'appear') x.duration = 0; else x.duration ||= 500; }); aperçu(a, [courante()!]); }),
        choix('Départ', c.trigger, DÉCLENCHEURS, (v) => modifier((x) => { x.trigger = v; })),
      );
      if (animAvecDirection(c)) réglages.append(choix(c.kind === 'exit' ? 'Vers' : 'Depuis', c.dir ?? 'd', CÔTÉS, (v) => modifier((x) => { x.dir = v; })));
      if (c.effect !== 'appear') réglages.append(secondes('Durée', c.duration, (ms) => modifier((x) => { x.duration = ms; })));
      réglages.append(secondes('Attente', c.delay ?? 0, (ms) => modifier((x) => { if (ms) x.delay = ms; else delete x.delay; })));
      if (o?.type === 'shape' && (o.text?.paragraphs.length ?? 0) > 1) {
        const l2 = el('label', 'fmt-case');
        const e = Object.assign(el('input'), { type: 'checkbox', checked: !!c.byParagraph });
        e.addEventListener('change', () => modifier((x) => { if (e.checked) x.byParagraph = true; else delete x.byParagraph; }));
        l2.append(e, el('span', undefined, 'Un paragraphe à la fois'));
        réglages.append(l2);
      }
      contenu.push(réglages);
    }
    volet.corps.replaceChildren(...contenu);
  };
  return Object.assign(volet, { actualiser, courante, modifier });
}
