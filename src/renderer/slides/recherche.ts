import { CaseSensitive, ChevronDown, ChevronUp, X } from 'lucide';
import { sansVide, tousLesTextes, type Paragraph, type SlidesDoc } from '../../formats/slides/model';
import { fr } from '../fr';
import { el, icône } from '../ui/dom';
import type { Atelier } from './atelier';

export interface Occurrence {
  diapo: number;
  objet: string;
  /** Rang du paragraphe parmi ceux de l'objet (cellules à la suite). */
  corps: number;
  paragraphe: number;
  de: number;
  à: number;
}

const texteDuParagraphe = (p: Paragraph): string => p.runs.map((r) => r.text).join('');
const sansAccents = (s: string): string => [...s].map((c) => c.normalize('NFD')[0]).join('');

/** Toutes les occurrences d'un texte dans les diapositives, dans l'ordre de lecture. */
export function chercher(doc: SlidesDoc, quoi: string, casse = false): Occurrence[] {
  if (!quoi) return [];
  const net = (s: string): string => (casse ? s : sansAccents(s).toLowerCase());
  const cible = net(quoi);
  const trouvés: Occurrence[] = [];
  doc.slides.forEach((d, diapo) => {
    const rangs = new Map<string, number>();
    for (const { corps, objet } of tousLesTextes(d.objects)) {
      const rang = rangs.get(objet.id) ?? 0;
      rangs.set(objet.id, rang + 1);
      corps.paragraphs.forEach((p, paragraphe) => {
        const texte = net(texteDuParagraphe(p));
        for (let i = texte.indexOf(cible); i >= 0; i = texte.indexOf(cible, i + cible.length)) trouvés.push({ diapo, objet: objet.id, corps: rang, paragraphe, de: i, à: i + cible.length });
      });
    }
  });
  return trouvés;
}

/** Remplace une partie d'un paragraphe ; le nouveau texte prend l'aspect du premier morceau touché. */
export function remplacerDans(p: Paragraph, de: number, à: number, texte: string): void {
  let pos = 0;
  let posé = false;
  p.runs = p.runs.flatMap((r) => {
    const [a, b] = [pos, pos + r.text.length];
    pos = b;
    if (r.field || b <= de || a >= à) return [r];
    const neuf = r.text.slice(0, Math.max(0, de - a)) + (posé ? '' : texte) + r.text.slice(Math.max(0, à - a));
    posé = true;
    return neuf ? [sansVide({ ...r, text: neuf })] : [];
  });
}
function paragrapheDe(doc: SlidesDoc, o: Occurrence): Paragraph | undefined {
  const corps = [...tousLesTextes(doc.slides[o.diapo]?.objects ?? [])].filter((t) => t.objet.id === o.objet)[o.corps]?.corps;
  return corps?.paragraphs[o.paragraphe];
}

export interface BarreDeRecherche { element: HTMLElement; ouvrir(remplacer: boolean): void; fermer(): void; /** Remet les surlignages après un nouveau dessin. */ surligner(): void }

export function créerRecherche(a: Atelier): BarreDeRecherche {
  const barre = el('div', 'findbar');
  barre.hidden = true;
  barre.setAttribute('role', 'search');
  const bouton = (classe: string, titre: string, contenu: SVGElement | string): HTMLButtonElement => {
    const b = el('button', classe);
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(contenu);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    return b;
  };
  const champ = (titre: string): HTMLInputElement => {
    const c = el('input', 'find-input');
    c.type = 'text';
    c.placeholder = titre;
    c.setAttribute('aria-label', titre);
    c.spellcheck = false;
    return c;
  };
  const quoi = champ(fr.find.label);
  const casse = bouton('tb-btn find-case', fr.find.matchCase, icône(CaseSensitive));
  casse.setAttribute('aria-pressed', 'false');
  const précédent = bouton('tb-btn', fr.find.previous, icône(ChevronUp));
  const suivant = bouton('tb-btn', fr.find.next, icône(ChevronDown));
  const compteur = el('span', 'find-count');
  compteur.setAttribute('aria-live', 'polite');
  const croix = bouton('tb-btn', fr.find.close, icône(X));
  const rangée = el('div', 'find-row');
  rangée.append(quoi, casse, précédent, suivant, compteur, croix);
  const par = champ(fr.find.replaceWith);
  const un = bouton('btn', fr.find.replaceOne, fr.find.replaceOne);
  const tout = bouton('btn', fr.find.replaceAll, fr.find.replaceAll);
  const remplacement = el('div', 'find-row');
  remplacement.hidden = true;
  remplacement.append(par, un, tout);
  barre.append(rangée, remplacement);

  let liste: Occurrence[] = [];
  let rang = -1;
  const surligner = (): void => {
    const registre = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    if (!registre) return;
    registre.delete('tto-trouve');
    registre.delete('tto-courant');
    if (barre.hidden || !liste.length || a.scène.enSaisie) return;
    const plages: Range[] = [];
    let courante: Range | null = null;
    liste.forEach((o, i) => {
      if (o.diapo !== a.courante) return;
      const corps = a.scène.élément(o.objet)?.querySelectorAll('.txt-corps')[o.corps];
      const p = corps?.querySelectorAll('.par')[o.paragraphe];
      if (!p) return;
      const plage = document.createRange();
      let pos = 0;
      const marcheur = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let n = marcheur.nextNode(); n; n = marcheur.nextNode()) {
        const l = n.textContent!.length;
        if (o.de >= pos && o.de <= pos + l) plage.setStart(n, o.de - pos);
        if (o.à > pos && o.à <= pos + l) { plage.setEnd(n, o.à - pos); break; }
        pos += l;
      }
      plages.push(plage);
      if (i === rang) courante = plage;
    });
    const Surlignage = (globalThis as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
    if (plages.length) registre.set('tto-trouve', new Surlignage(...plages));
    if (courante) registre.set('tto-courant', new Surlignage(courante));
  };
  const montrer = (): void => {
    const aucun = !liste.length;
    compteur.textContent = !quoi.value ? '' : aucun ? fr.find.none : fr.find.count(rang + 1, liste.length);
    for (const b of [précédent, suivant, un, tout]) b.disabled = aucun;
    const o = liste[rang];
    if (o && o.diapo !== a.courante) a.aller(o.diapo);
    surligner();
  };
  const relancer = (depuis?: Occurrence): void => {
    liste = chercher(a.doc, quoi.value, casse.getAttribute('aria-pressed') === 'true');
    const après = (o: Occurrence): boolean => (depuis ? o.diapo > depuis.diapo || (o.diapo === depuis.diapo && (o.objet !== depuis.objet || o.corps > depuis.corps || o.paragraphe > depuis.paragraphe || (o.paragraphe === depuis.paragraphe && o.de >= depuis.de))) : o.diapo >= a.courante);
    rang = liste.length ? Math.max(0, liste.findIndex(après)) : -1;
    montrer();
  };
  const bouger = (pas: number): void => { if (liste.length) { rang = (rang + pas + liste.length) % liste.length; montrer(); } };
  quoi.addEventListener('input', () => relancer());
  casse.addEventListener('click', () => {
    const oui = casse.getAttribute('aria-pressed') !== 'true';
    casse.setAttribute('aria-pressed', String(oui));
    casse.classList.toggle('is-active', oui);
    relancer();
  });
  suivant.addEventListener('click', () => bouger(1));
  précédent.addEventListener('click', () => bouger(-1));
  un.addEventListener('click', () => {
    const o = liste[rang];
    const p = o && paragrapheDe(a.doc, o);
    if (!p) return;
    a.changer(() => remplacerDans(p, o.de, o.à, par.value));
    relancer({ ...o, de: o.de + par.value.length });
  });
  tout.addEventListener('click', () => {
    const n = liste.length;
    if (!n) return;
    a.changer(() => { for (const o of [...liste].reverse()) { const p = paragrapheDe(a.doc, o); if (p) remplacerDans(p, o.de, o.à, par.value); } }, 'textes');
    relancer();
    compteur.textContent = `${n} remplacement${n > 1 ? 's' : ''}`;
  });
  quoi.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); bouger(e.shiftKey ? -1 : 1); } });
  par.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); un.click(); } });
  barre.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') fermer(); });
  const fermer = (): void => { if (barre.hidden) return; barre.hidden = true; liste = []; surligner(); a.scène.element.focus(); };
  croix.addEventListener('click', fermer);
  return {
    element: barre,
    ouvrir(remplacer) {
      const choisi = a.scène.éditeur?.texteSélectionné().split('\n')[0];
      a.scène.terminerSaisie();
      barre.hidden = false;
      remplacement.hidden = !remplacer;
      if (choisi) quoi.value = choisi;
      quoi.focus();
      quoi.select();
      relancer();
    },
    fermer,
    surligner,
  };
}
