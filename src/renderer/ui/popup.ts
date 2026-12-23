export interface Popup {
  toggle(): void;
  close(): void;
}

export interface OptionsPopup {
  /** Appelé après la fermeture, quelle qu'en soit la cause. */
  surFermeture?: () => void;
  /** Ne branche pas le clic du bouton : l'appelant ouvre lui-même (bouton divisé, zone de saisie…). */
  sansClic?: boolean;
  /** Largeur minimale : celle du bouton. */
  largeurDuBouton?: boolean;
}

/** Les menus ouverts, du plus ancien au plus récent : un sous-menu ne doit pas fermer celui qui l'a ouvert. */
const pile: HTMLElement[] = [];

/** Vrai si l'élément est dans ce menu, ou dans un menu ouvert depuis lui. */
export function dansLaPile(menu: HTMLElement, cible: Node): boolean {
  const rang = pile.indexOf(menu);
  return rang >= 0 && pile.slice(rang).some((m) => m.contains(cible));
}

export function empiler(menu: HTMLElement): void {
  pile.push(menu);
}
export function dépiler(menu: HTMLElement): void {
  const rang = pile.indexOf(menu);
  if (rang >= 0) pile.splice(rang, 1);
}
/** Vrai si ce menu est le dernier ouvert : lui seul répond à Échap. */
export const estAuDessus = (menu: HTMLElement): boolean => pile[pile.length - 1] === menu;

/** Place un menu flottant près d'une boîte, sans jamais le laisser sortir de la fenêtre. */
export function placerPrès(menu: HTMLElement, boîte: { left: number; right: number; top: number; bottom: number }, côté: 'dessous' | 'droite' = 'dessous'): void {
  const marge = 8;
  menu.style.maxHeight = `${window.innerHeight - marge * 2}px`;
  const { offsetWidth: l, offsetHeight: h } = menu;
  let x = côté === 'droite' ? boîte.right - 2 : boîte.left;
  let y = côté === 'droite' ? boîte.top - 6 : boîte.bottom + 4;
  if (côté === 'droite' && x + l > window.innerWidth - marge) x = boîte.left - l + 2;
  if (côté === 'dessous' && y + h > window.innerHeight - marge && boîte.top - h - 4 >= marge) y = boîte.top - h - 4;
  menu.style.left = `${Math.max(marge, Math.min(x, window.innerWidth - l - marge))}px`;
  menu.style.top = `${Math.max(marge, Math.min(y, window.innerHeight - h - marge))}px`;
}

/** Où accrocher un menu : dans la fenêtre modale ouverte s'il y en a une, sinon il serait caché derrière elle. */
export const hôteDesMenus = (depuis: Element): HTMLElement => depuis.closest<HTMLElement>('dialog[open]') ?? document.body;

/**
 * Attache un petit menu flottant à un bouton. `construire` fabrique le contenu à chaque ouverture
 * (pour refléter l'état actuel) et reçoit la fonction qui referme le menu.
 */
export function attacherPopup(bouton: HTMLElement, construire: (fermer: () => void) => HTMLElement, options: OptionsPopup = {}): Popup {
  let ouvert: HTMLElement | null = null;

  function dehors(événement: Event): void {
    const cible = événement.target as Node;
    if (ouvert && !dansLaPile(ouvert, cible) && !bouton.contains(cible)) fermer();
  }

  function touche(événement: KeyboardEvent): void {
    if (événement.key === 'Escape' && ouvert && estAuDessus(ouvert)) {
      événement.stopPropagation();
      événement.preventDefault();
      fermer();
      bouton.focus();
    }
  }

  function fermer(): void {
    if (!ouvert) return;
    dépiler(ouvert);
    ouvert.remove();
    ouvert = null;
    bouton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', dehors, true);
    document.removeEventListener('keydown', touche, true);
    options.surFermeture?.();
  }

  function ouvrir(): void {
    ouvert = construire(fermer);
    ouvert.classList.add('popup');
    hôteDesMenus(bouton).append(ouvert);
    empiler(ouvert);
    const boîte = bouton.getBoundingClientRect();
    if (options.largeurDuBouton) ouvert.style.minWidth = `${boîte.width}px`;
    placerPrès(ouvert, boîte);
    bouton.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', dehors, true);
    document.addEventListener('keydown', touche, true);
  }

  bouton.setAttribute('aria-haspopup', 'true');
  bouton.setAttribute('aria-expanded', 'false');
  if (!options.sansClic) bouton.addEventListener('click', () => (ouvert ? fermer() : ouvrir()));
  return { toggle: () => (ouvert ? fermer() : ouvrir()), close: fermer };
}
