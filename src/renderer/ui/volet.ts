import { X } from 'lucide';
import { el, icône } from './dom';

export interface Volet {
  element: HTMLElement;
  corps: HTMLElement;
  readonly ouvert: boolean;
  ouvrir(): void;
  fermer(): void;
  basculer(): void;
}

/** Un volet à gauche ou à droite du document (plan, commentaires, styles, animations…), avec son titre et sa croix. */
export function créerVolet(o: { titre: string; classe?: string; côté?: 'gauche' | 'droite'; surOuverture?: () => void; surFermeture?: () => void }): Volet {
  const element = el('aside', `volet volet-${o.côté ?? 'droite'} ${o.classe ?? ''}`.trim());
  element.setAttribute('aria-label', o.titre);
  element.hidden = true;
  const tête = el('header', 'volet-tête');
  const croix = el('button', 'tb-btn');
  croix.type = 'button';
  croix.title = 'Fermer le volet';
  croix.setAttribute('aria-label', `Fermer le volet ${o.titre}`);
  croix.append(icône(X, 16));
  tête.append(el('h2', 'volet-titre', o.titre), croix);
  const corps = el('div', 'volet-corps');
  element.append(tête, corps);
  const volet: Volet = {
    element,
    corps,
    get ouvert() {
      return !element.hidden;
    },
    ouvrir() {
      if (!element.hidden) return;
      element.hidden = false;
      o.surOuverture?.();
    },
    fermer() {
      if (element.hidden) return;
      element.hidden = true;
      o.surFermeture?.();
    },
    basculer() {
      if (element.hidden) volet.ouvrir();
      else volet.fermer();
    },
  };
  croix.addEventListener('click', () => volet.fermer());
  return volet;
}
