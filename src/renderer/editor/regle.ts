import type { Editor } from '@tiptap/core';
import { MM_PAR_PX, nettoyerPage } from '../../shared/mise-en-page';
import { el } from '../ui/dom';
import { moteurDe } from './pages';

/** La règle : marges de la page (bords gris) et retraits du paragraphe (repères), à faire glisser. */
export function créerRègle(éditeur: Editor, feuille: HTMLElement): { element: HTMLElement; actualiser(): void } {
  const element = el('div', 'regle');
  element.setAttribute('aria-hidden', 'true');
  const bande = el('div', 'regle-bande');
  const graduations = el('div', 'regle-graduations');
  const texte = el('div', 'regle-texte');
  const repères = {
    margeGauche: el('div', 'regle-marge regle-marge-gauche'), margeDroite: el('div', 'regle-marge regle-marge-droite'),
    premiere: el('div', 'regle-repère regle-premiere'), retrait: el('div', 'regle-repère regle-retrait'), retraitDroit: el('div', 'regle-repère regle-droit'),
  };
  repères.margeGauche.title = 'Marge de gauche';
  repères.margeDroite.title = 'Marge de droite';
  repères.premiere.title = 'Retrait de la première ligne';
  repères.retrait.title = 'Retrait à gauche';
  repères.retraitDroit.title = 'Retrait à droite';
  bande.append(texte, graduations, ...Object.values(repères));
  element.append(bande);

  let tracées = '';
  const attributs = () => {
    const { $from } = éditeur.state.selection;
    const a = $from.parent.attrs as { retrait?: number; retraitDroit?: number; premiere?: number };
    return { retrait: a.retrait ?? 0, retraitDroit: a.retraitDroit ?? 0, premiere: a.premiere ?? 0 };
  };
  const placer = (valeurs = { ...attributs(), page: nettoyerPage(éditeur.state.doc.attrs.page) }) => {
    if (element.hidden || !element.isConnected) return;
    const { page } = valeurs;
    const px = moteurDe(éditeur).zoom / MM_PAR_PX;
    const [f, r] = [feuille.getBoundingClientRect(), element.getBoundingClientRect()];
    bande.style.left = `${f.left - r.left}px`;
    bande.style.width = `${page.largeur * px}px`;
    const { gauche, droite } = page.marges;
    texte.style.left = `${gauche * px}px`;
    texte.style.right = `${droite * px}px`;
    repères.margeGauche.style.left = `${gauche * px}px`;
    repères.margeDroite.style.left = `${(page.largeur - droite) * px}px`;
    repères.retrait.style.left = `${(gauche + valeurs.retrait) * px}px`;
    repères.premiere.style.left = `${(gauche + valeurs.retrait + valeurs.premiere) * px}px`;
    repères.retraitDroit.style.left = `${(page.largeur - droite - valeurs.retraitDroit) * px}px`;
    const clé = `${page.largeur}/${gauche}/${px.toFixed(3)}`;
    if (clé === tracées) return;
    tracées = clé;
    graduations.replaceChildren();
    for (let cm = -Math.floor(gauche / 10); cm * 10 + gauche <= page.largeur; cm++) {
      const g = el('span', undefined, cm ? String(Math.abs(cm)) : '');
      g.style.left = `${(gauche + cm * 10) * px}px`;
      graduations.append(g);
    }
  };

  const glisser = (repère: HTMLElement, calculer: (mm: number, départ: ReturnType<typeof attributs>, page: ReturnType<typeof nettoyerPage>) => { retrait?: number; retraitDroit?: number; premiere?: number; gauche?: number; droite?: number }) => {
    repère.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      repère.setPointerCapture(e.pointerId);
      const départ = attributs();
      const page = nettoyerPage(éditeur.state.doc.attrs.page);
      let résultat: ReturnType<typeof calculer> = {};
      const bouger = (m: PointerEvent) => {
        const mm = Math.round((((m.clientX - bande.getBoundingClientRect().left) * MM_PAR_PX) / moteurDe(éditeur).zoom) * (m.altKey ? 10 : 0.4)) / (m.altKey ? 10 : 0.4);
        résultat = calculer(mm, départ, page);
        placer({ ...départ, ...résultat, page: { ...page, marges: { ...page.marges, ...(résultat.gauche !== undefined ? { gauche: résultat.gauche } : {}), ...(résultat.droite !== undefined ? { droite: résultat.droite } : {}) } } });
      };
      const finir = () => {
        repère.removeEventListener('pointermove', bouger);
        const { gauche, droite, ...retraits } = résultat;
        if (gauche !== undefined || droite !== undefined) {
          const marges = { ...page.marges, ...(gauche !== undefined ? { gauche } : {}), ...(droite !== undefined ? { droite } : {}) };
          éditeur.view.dispatch(éditeur.state.tr.setDocAttribute('page', nettoyerPage({ ...page, marges })));
        } else if (Object.keys(retraits).length) éditeur.commands.setParagraphe(Object.fromEntries(Object.entries(retraits).map(([k, v]) => [k, v || null])));
        éditeur.view.focus();
        placer();
      };
      repère.addEventListener('pointermove', bouger);
      repère.addEventListener('pointerup', finir, { once: true });
      repère.addEventListener('pointercancel', () => { repère.removeEventListener('pointermove', bouger); placer(); }, { once: true });
    });
  };
  const borner = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  glisser(repères.margeGauche, (mm, _d, p) => ({ gauche: borner(mm, 0, p.largeur * 0.45) }));
  glisser(repères.margeDroite, (mm, _d, p) => ({ droite: borner(p.largeur - mm, 0, p.largeur * 0.45) }));
  glisser(repères.retrait, (mm, _d, p) => ({ retrait: borner(mm - p.marges.gauche, 0, p.largeur * 0.6) }));
  glisser(repères.premiere, (mm, d, p) => ({ premiere: borner(mm - p.marges.gauche - d.retrait, -d.retrait - p.marges.gauche, p.largeur * 0.6) }));
  glisser(repères.retraitDroit, (mm, _d, p) => ({ retraitDroit: borner(p.largeur - p.marges.droite - mm, 0, p.largeur * 0.6) }));
  return { element, actualiser: () => placer() };
}
