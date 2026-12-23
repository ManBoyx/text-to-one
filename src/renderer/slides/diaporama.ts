import { ChevronLeft, ChevronRight, Eraser, Grid2x2, Highlighter, MonitorX, Moon, Pause, Pen, Play, Pointer, RotateCcw, X } from 'lucide';
import { nouvelId, type ShapeObject } from '../../formats/slides/model';
import { fr } from '../fr';
import { el, icône } from '../ui/dom';
import { demander } from '../ui/formulaire';
import { Projection } from './animer';
import type { Atelier } from './atelier';
import { englobante } from './reperes';
import { miniature } from './render';

const SVG = 'http://www.w3.org/2000/svg';
type Outil = 'aucun' | 'laser' | 'stylo' | 'surligneur' | 'gomme';
interface Trait { points: [number, number][]; couleur: string; largeur: number; opacité: number }

/** Une vue du diaporama : la projection, l'encre, le pointeur et le voile noir, dans une fenêtre donnée. */
interface Vue { projection: Projection; cadre: HTMLElement; encre: SVGSVGElement; laser: HTMLElement; voile: HTMLElement; fenêtre: Window; ajuster(): void }

/** Lance le diaporama en plein écran ; avec `présentateur`, le public a sa propre fenêtre et l'orateur garde ses notes. */
export function présenter(a: Atelier, départ: number, options: { présentateur?: boolean } = {}): void {
  a.scène.terminerSaisie();
  const doc = a.doc;
  const total = doc.slides.length;
  const visibles = doc.slides.map((d, i) => (d.hidden && i !== départ ? -1 : i)).filter((i) => i >= 0);
  let i = visibles.includes(départ) ? départ : (visibles[0] ?? 0);
  let outil: Outil = 'aucun';
  let couleurDuStylo = '#e03131';
  let fini = false;
  let voile: '' | 'noir' | 'blanc' = '';
  let minuterie = 0;
  const encre = new Map<number, Trait[]>();
  const suivantes = (n: number): number | undefined => visibles.find((x) => x > n) ?? (doc.loop && visibles.length > 1 ? visibles[0] : undefined);
  const précédentes = (n: number): number | undefined => [...visibles].reverse().find((x) => x < n);

  // ---------- Vues
  const créerVue = (fenêtre: Window, mode: 'présentation' | 'miniature', place: () => [number, number]): Vue => {
    const projection = new Projection(doc, mode);
    const cadre = el('div', 'present-cadre');
    const dessin = document.createElementNS(SVG, 'svg');
    dessin.setAttribute('class', 'present-encre');
    dessin.setAttribute('viewBox', `0 0 ${doc.width} ${doc.height}`);
    const laser = el('div', 'present-laser');
    laser.hidden = true;
    const ombre = el('div', 'present-voile');
    ombre.hidden = true;
    cadre.append(projection.element, dessin, laser, ombre);
    const vue: Vue = {
      projection, cadre, encre: dessin, laser, voile: ombre, fenêtre,
      // Changer la taille de la fenêtre ne redessine pas la diapositive : une vidéo en cours ne doit pas repartir de zéro.
      ajuster: () => {
        const [l, h] = place();
        const k = Math.max(0.01, Math.min(l / doc.width, h / doc.height));
        cadre.style.width = `${doc.width * k}px`;
        cadre.style.height = `${doc.height * k}px`;
        projection.element.style.width = `${doc.width}px`;
        projection.element.style.height = `${doc.height}px`;
        projection.element.style.transform = `scale(${k})`;
        cadre.style.setProperty('--k', String(k));
      },
    };
    cadre.addEventListener('pointerdown', (e) => dessiner(vue, e));
    cadre.addEventListener('pointermove', (e) => { if (outil === 'laser') pointer(position(vue, e)); });
    cadre.addEventListener('pointerleave', () => pointer(null));
    return vue;
  };
  const position = (v: Vue, e: { clientX: number; clientY: number }): [number, number] => { const b = v.cadre.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * doc.width, ((e.clientY - b.top) / b.height) * doc.height]; };
  const pointer = (p: [number, number] | null): void => {
    for (const v of vues) { v.laser.hidden = !p || outil !== 'laser'; if (p) { v.laser.style.left = `${(p[0] / doc.width) * 100}%`; v.laser.style.top = `${(p[1] / doc.height) * 100}%`; } }
  };
  const montrerEncre = (): void => {
    for (const v of vues) v.encre.replaceChildren(...(encre.get(i) ?? []).map((t) => {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', `M${t.points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${t.points.length < 2 ? 'h.1' : ''}`);
      for (const [k, x] of Object.entries({ fill: 'none', stroke: t.couleur, 'stroke-width': t.largeur, 'stroke-opacity': t.opacité, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, String(x));
      return p;
    }));
  };
  const dessiner = (v: Vue, e: PointerEvent): void => {
    if (e.button !== 0 || !/^(stylo|surligneur|gomme)$/.test(outil)) return;
    e.preventDefault();
    e.stopPropagation();
    const liste = encre.get(i) ?? [];
    encre.set(i, liste);
    const k = doc.width / 960;
    const trait: Trait = { points: [position(v, e)], couleur: outil === 'surligneur' ? '#ffe066' : couleurDuStylo, largeur: (outil === 'surligneur' ? 18 : 3.2) * k, opacité: outil === 'surligneur' ? 0.5 : 1 };
    const effacer = ([x, y]: [number, number]): void => { encre.set(i, encre.get(i)!.filter((t) => !t.points.some(([a1, b1]) => Math.hypot(a1 - x, b1 - y) < 14 * k))); };
    if (outil === 'gomme') effacer(trait.points[0]); else liste.push(trait);
    montrerEncre();
    const bouger = (m: PointerEvent): void => { const p = position(v, m); if (outil === 'gomme') effacer(p); else trait.points.push(p); montrerEncre(); };
    const lâcher = (): void => { v.fenêtre.removeEventListener('pointermove', bouger); v.fenêtre.removeEventListener('pointerup', lâcher); };
    v.fenêtre.addEventListener('pointermove', bouger);
    v.fenêtre.addEventListener('pointerup', lâcher);
  };

  // ---------- Fenêtre de l'orateur, ou plein écran
  const surcouche = el('div', 'present');
  surcouche.tabIndex = -1;
  surcouche.setAttribute('role', 'dialog');
  surcouche.setAttribute('aria-label', fr.slides.present.label);
  const compteur = el('div', 'present-count');
  const public_ = options.présentateur ? ouvrirPublic() : null;
  if (options.présentateur && !public_) a.notifier({ kind: 'info', text: "La fenêtre du public n'a pas pu s'ouvrir : le diaporama se joue dans cette fenêtre." });
  const vues: Vue[] = [];
  const bouton = (titre: string, i2: Parameters<typeof icône>[0], faire: () => void, id = ''): HTMLButtonElement => {
    const b = el('button', 'present-bouton');
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    if (id) b.dataset.outil = id;
    b.append(icône(i2, 18));
    b.addEventListener('click', (e) => { e.stopPropagation(); faire(); surcouche.focus(); });
    return b;
  };
  const prendre = (o: Outil): void => {
    outil = outil === o ? 'aucun' : o;
    for (const v of vues) v.cadre.dataset.outil = outil;
    for (const b of surcouche.querySelectorAll<HTMLElement>('[data-outil]')) b.classList.toggle('is-active', b.dataset.outil === outil);
    pointer(null);
  };
  const barre = el('div', 'present-barre');
  const couleur = Object.assign(el('input', 'present-couleur'), { type: 'color', value: couleurDuStylo, title: 'Couleur du stylo' });
  couleur.setAttribute('aria-label', 'Couleur du stylo');
  couleur.addEventListener('input', () => { couleurDuStylo = couleur.value; if (outil !== 'stylo') prendre('stylo'); });
  barre.append(
    bouton('Précédente', ChevronLeft, () => reculer()), bouton('Suivante', ChevronRight, () => avancer()), bouton('Toutes les diapositives (G)', Grid2x2, () => montrerToutes()),
    bouton('Pointeur laser (L)', Pointer, () => prendre('laser'), 'laser'), bouton('Stylo (S)', Pen, () => prendre('stylo'), 'stylo'), couleur, bouton('Surligneur (H)', Highlighter, () => prendre('surligneur'), 'surligneur'), bouton('Gomme (E)', Eraser, () => prendre('gomme'), 'gomme'),
    bouton('Écran noir (N)', Moon, () => voiler('noir')), ...(document.fullscreenEnabled || public_ ? [bouton('Quitter (Échap)', public_ ? MonitorX : X, () => quitter())] : [bouton('Quitter (Échap)', X, () => quitter())]),
  );
  barre.addEventListener('click', (e) => e.stopPropagation());

  let principale: Vue;
  let suivante: HTMLElement | null = null;
  let notes: HTMLElement | null = null;
  let horloge = 0;
  if (public_) {
    surcouche.classList.add('présentateur');
    principale = créerVue(public_, 'présentation', () => [public_.innerWidth, public_.innerHeight]);
    public_.document.body.append(principale.cadre);
    const gauche = el('div', 'orateur-gauche');
    const scène = el('div', 'orateur-scene');
    const miroir = créerVue(window, 'miniature', () => [scène.clientWidth, scène.clientHeight]);
    scène.append(miroir.cadre);
    const temps = el('div', 'orateur-temps');
    const chrono = el('span', 'orateur-chrono', '0:00:00');
    const heure = el('span', 'orateur-heure');
    let cumul = 0;
    let depuis: number | null = Date.now();
    const écouler = (): void => {
      const s = Math.floor((cumul + (depuis ? Date.now() - depuis : 0)) / 1000);
      chrono.textContent = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      heure.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      if (public_.closed) quitter();
    };
    const pause = bouton('Arrêter ou reprendre le chronomètre', Pause, () => { if (depuis) { cumul += Date.now() - depuis; depuis = null; } else depuis = Date.now(); pause.replaceChildren(icône(depuis ? Pause : Play, 18)); });
    temps.append(chrono, pause, bouton('Remettre le chronomètre à zéro', RotateCcw, () => { cumul = 0; if (depuis) depuis = Date.now(); écouler(); }), heure);
    gauche.append(temps, scène, barre);
    const droite = el('div', 'orateur-droite');
    suivante = el('div', 'orateur-suivante');
    notes = el('div', 'orateur-notes');
    notes.tabIndex = 0;
    droite.append(el('h2', 'orateur-titre', 'Diapositive suivante'), suivante, el('h2', 'orateur-titre', 'Notes'), notes);
    surcouche.append(gauche, droite, compteur);
    vues.push(principale, miroir);
    écouler();
    horloge = window.setInterval(écouler, 500);
    public_.addEventListener('keydown', (e) => surTouche(e));
    public_.addEventListener('click', (e) => surClic(e));
    public_.addEventListener('resize', () => principale.ajuster());
    public_.addEventListener('pagehide', () => setTimeout(() => public_.closed && quitter(), 60));
  } else {
    principale = créerVue(window, 'présentation', () => [window.innerWidth, window.innerHeight]);
    vues.push(principale);
    surcouche.append(principale.cadre, compteur, el('div', 'present-hint', fr.slides.present.hint), barre);
  }

  // ---------- Avancer
  const maj = (): void => {
    compteur.textContent = fr.slides.present.position(i + 1, total);
    montrerEncre();
    clearTimeout(minuterie);
    const après = doc.slides[i].transition?.after;
    if (après !== undefined && !principale.projection.restantes) minuterie = window.setTimeout(() => avancer(), après + principale.projection.durée);
    if (!suivante || !notes) return;
    const s = suivantes(i);
    suivante.replaceChildren(s === undefined ? el('p', 'orateur-fin', 'Fin du diaporama') : miniature(doc, s, Math.min(520, Math.max(160, suivante.clientWidth || 320))));
    notes.textContent = doc.slides[i].notes?.trim() || '';
    notes.classList.toggle('est-vide', !doc.slides[i].notes?.trim());
  };
  const aller = (n: number, étape: number | 'fin' = 0, transition = false): void => {
    i = n;
    voiler('');
    for (const v of vues) { v.projection.montrer(n, { étape, transition }); v.ajuster(); }
    maj();
  };
  const avancer = (): void => {
    if (voile) return voiler('');
    let bougé = false;
    for (const v of vues) bougé = v.projection.avancer() || bougé;
    if (bougé) return maj();
    const s = suivantes(i);
    if (s === undefined) quitter(); else aller(s, 0, true);
  };
  const reculer = (): void => {
    if (voile) return voiler('');
    let bougé = false;
    for (const v of vues) bougé = v.projection.reculer() || bougé;
    if (bougé) return maj();
    const p = précédentes(i);
    if (p !== undefined) aller(p, 'fin');
  };
  function voiler(v: typeof voile): void {
    voile = voile === v ? '' : v;
    for (const x of vues) { x.voile.hidden = !voile; x.voile.dataset.teinte = voile; }
  }
  const suivreLien = (lien: string): void => {
    const vers = { '#suivante': suivantes(i), '#precedente': précédentes(i), '#premiere': visibles[0], '#derniere': visibles[visibles.length - 1] }[lien];
    if (lien === '#fin') return quitter();
    if (lien.startsWith('#')) { const n = vers ?? doc.slides.findIndex((d) => `#${d.id}` === lien); if (n >= 0) aller(n, 0, true); return; }
    a.bridge.openExternal(lien);
  };
  function montrerToutes(): void {
    const déjà = surcouche.querySelector('.present-toutes');
    if (déjà) return déjà.remove();
    const grille = el('div', 'present-toutes');
    doc.slides.forEach((d, n) => {
      const b = el('button', `present-vignette${n === i ? ' is-current' : ''}${d.hidden ? ' est-masquée' : ''}`);
      b.type = 'button';
      b.setAttribute('aria-label', fr.slides.thumb(n + 1));
      b.append(miniature(doc, n, 200), el('span', undefined, String(n + 1)));
      b.addEventListener('click', () => { grille.remove(); aller(n); surcouche.focus(); });
      grille.append(b);
    });
    grille.addEventListener('click', (e) => e.stopPropagation());
    surcouche.append(grille);
    grille.querySelector<HTMLElement>('.is-current')?.scrollIntoView({ block: 'center' });
  }

  // ---------- Clavier et souris
  let nombre = '';
  function surTouche(e: KeyboardEvent): void {
    e.stopPropagation();
    // Les touches d'un lecteur (espace, flèches) sont à lui ; seule Échap quitte toujours le diaporama.
    if ((e.target as HTMLElement).closest?.('audio, video') && e.key !== 'Escape') return;
    const t = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.ctrlKey || e.altKey || e.metaKey) {
      // Les raccourcis de PowerPoint : Ctrl+P stylo, Ctrl+L pointeur, Ctrl+I surligneur, Ctrl+E gomme, Ctrl+A flèche.
      const choix = ({ p: 'stylo', l: 'laser', i: 'surligneur', e: 'gomme' } as const)[t as 'p'];
      if (e.ctrlKey && (choix || t === 'a')) { e.preventDefault(); if (choix ? outil !== choix : outil !== 'aucun') prendre(choix ?? outil); }
      return;
    }
    if (/^\d$/.test(t)) { nombre = (nombre + t).slice(-4); return; }
    const n = Number(nombre);
    nombre = '';
    if (t === 'Enter' && n) aller(Math.min(total, n) - 1);
    else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(t)) avancer();
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(t)) reculer();
    else if (t === 'Home') aller(visibles[0]);
    else if (t === 'End') aller(visibles[visibles.length - 1]);
    else if (t === 'n' || t === '.' || t === 'b') voiler('noir');
    else if (t === 'w' || t === ',') voiler('blanc');
    else if (t === 'l') prendre('laser');
    else if (t === 's' || t === 'p') prendre('stylo');
    else if (t === 'h') prendre('surligneur');
    else if (t === 'e') prendre('gomme');
    else if (t === 'g') montrerToutes();
    else if (t === 'Escape') { if (outil !== 'aucun') prendre(outil); else if (surcouche.querySelector('.present-toutes')) montrerToutes(); else quitter(); } else return;
    e.preventDefault();
  }
  function surClic(e: MouseEvent): void {
    const cible = e.target as HTMLElement;
    if (cible.closest('audio, video, .present-barre, .orateur-notes, .present-toutes')) return; // un clic sur un lecteur ne change pas de diapositive
    if (/^(stylo|surligneur|gomme)$/.test(outil)) return;
    const lien = cible.closest<HTMLElement>('[data-lien]')?.dataset.lien;
    if (lien && !voile) return suivreLien(lien);
    if (public_ && !cible.closest('.present-cadre')) return;
    if (doc.slides[i].transition?.noClick && !principale.projection.restantes && !voile) return;
    avancer();
  }
  let repos = 0;
  const surMouvement = (): void => {
    surcouche.classList.add('est-actif');
    clearTimeout(repos);
    repos = window.setTimeout(() => surcouche.classList.remove('est-actif'), 2200);
  };

  // ---------- Début et fin
  let plein = false;
  const ajuster = (): void => { for (const v of vues) v.ajuster(); };
  function quitter(): void {
    if (fini) return;
    fini = true;
    clearInterval(horloge);
    clearTimeout(minuterie);
    clearTimeout(repos);
    window.removeEventListener('resize', ajuster);
    document.removeEventListener('fullscreenchange', surPleinÉcran);
    surcouche.remove();
    if (public_ && !public_.closed) public_.close();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    a.aller(i);
    a.scène.element.focus();
    if ([...encre.values()].some((l) => l.length)) void garderEncre();
  }
  async function garderEncre(): Promise<void> {
    if (await demander({ titre: 'Garder tes annotations ?', texte: 'Tu as dessiné pendant le diaporama. Les traits peuvent être ajoutés aux diapositives.', boutons: [{ id: 'non', libellé: 'Jeter' }, { id: 'oui', libellé: 'Garder', principal: true }] }) !== 'oui') return;
    a.changer(() => {
      for (const [n, traits] of encre) for (const t of traits) {
        const b = englobante(t.points.map(([x, y]) => ({ x, y, w: 0, h: 0 })));
        const [w, h] = [Math.max(1, b.w), Math.max(1, b.h)];
        const d = `M${t.points.map(([x, y]) => `${Math.round((x - b.x) * 10) / 10} ${Math.round((y - b.y) * 10) / 10}`).join('L')}`;
        doc.slides[n].objects.push({ id: nouvelId(), type: 'shape', shape: 'rect', x: b.x, y: b.y, w, h, fill: null, stroke: { color: t.opacité < 1 ? `${t.couleur}/${Math.round(t.opacité * 100)}` : t.couleur, width: t.largeur }, path: { w, h, parts: [{ d, fond: false }] } } satisfies ShapeObject);
      }
    }, 'tout');
  }
  // On ne sait qu'on est en plein écran qu'en voyant NOTRE élément le devenir : un évènement de sortie venu
  // d'un diaporama précédent, juste quitté, ne doit pas fermer celui-ci.
  function surPleinÉcran(): void {
    if (document.fullscreenElement === surcouche) { plein = true; return; }
    if (!plein) return;
    // Le navigateur enchaîne parfois une sortie et une entrée : on confirme l'état une fois qu'il s'est stabilisé.
    setTimeout(() => { if (surcouche.isConnected && document.fullscreenElement !== surcouche) quitter(); }, 150);
  }
  surcouche.addEventListener('keydown', surTouche);
  surcouche.addEventListener('click', surClic);
  surcouche.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); surMouvement(); });
  surcouche.addEventListener('pointermove', surMouvement);
  let roulette = 0;
  surcouche.addEventListener('wheel', (e) => {
    if ((e.target as HTMLElement).closest('.orateur-notes, .present-toutes') || Math.abs(e.deltaY) < 20 || e.timeStamp - roulette < 350) return;
    roulette = e.timeStamp;
    if (e.deltaY > 0) avancer(); else reculer();
  }, { passive: true });
  window.addEventListener('resize', ajuster);
  document.addEventListener('fullscreenchange', surPleinÉcran);
  document.body.append(surcouche);
  ajuster();
  aller(i);
  surcouche.focus();
  if (!public_) surcouche.requestFullscreen?.().catch(() => undefined);
}

/** La fenêtre montrée au public, avec les mêmes styles que celle-ci ; null si le système la refuse. */
function ouvrirPublic(): Window | null {
  const w = window.open('about:blank', 'tto-public');
  if (!w) return null;
  const d = w.document;
  d.title = 'Diaporama';
  d.documentElement.lang = 'fr';
  d.head.replaceChildren(...[...document.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')].map((s) => {
    const copie = d.importNode(s, true);
    if (copie.tagName === 'LINK') (copie as HTMLLinkElement).href = (s as HTMLLinkElement).href;
    return copie;
  }));
  d.body.replaceChildren();
  d.body.className = 'present-public';
  return w;
}
