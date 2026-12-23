import { Check, ChevronRight } from 'lucide';
import { el, icône } from './dom';
import { dansLaPile, dépiler, empiler, estAuDessus, hôteDesMenus, placerPrès } from './popup';

type Icône = Parameters<typeof icône>[0];

/** Une ligne de menu ; `{ séparateur: true }` trace un trait, `{ titre }` seul écrit un intertitre. */
export interface Entrée {
  libellé?: string;
  titre?: string;
  séparateur?: true;
  icône?: Icône;
  raccourci?: string;
  /** Le nom de l'action, repris dans `data-action` (pour les tests et les raccourcis). */
  action?: string;
  cochée?: boolean;
  disponible?: boolean;
  faire?: () => void;
  sous?: Entrée[] | (() => Entrée[]);
}

/** Fabrique le contenu d'un menu ; `fermer` est appelé quand une entrée a été choisie. */
export function créerMenu(entrées: Entrée[], fermer: () => void): HTMLElement {
  const menu = el('div', 'menu');
  menu.setAttribute('role', 'menu');
  let sousMenu: HTMLElement | null = null;
  const fermerSous = () => {
    if (!sousMenu) return;
    dépiler(sousMenu);
    sousMenu.remove();
    sousMenu = null;
    for (const b of menu.querySelectorAll('[aria-expanded="true"]')) b.setAttribute('aria-expanded', 'false');
  };
  const avecCoches = entrées.some((e) => e.cochée !== undefined || e.icône);

  for (const e of entrées) {
    if (e.séparateur) {
      menu.append(el('div', 'popup-separator'));
      continue;
    }
    if (e.titre !== undefined) {
      menu.append(el('div', 'menu-titre', e.titre));
      continue;
    }
    const item = el('button', 'popup-item menu-item');
    item.type = 'button';
    item.setAttribute('role', e.cochée === undefined ? 'menuitem' : 'menuitemcheckbox');
    if (e.cochée !== undefined) item.setAttribute('aria-checked', String(e.cochée));
    if (e.action) item.dataset.action = e.action;
    item.disabled = e.disponible === false;
    if (avecCoches) {
      const marge = el('span', 'menu-icone');
      if (e.cochée) marge.append(icône(Check, 16));
      else if (e.icône) marge.append(icône(e.icône, 16));
      item.append(marge);
    }
    item.append(el('span', 'menu-libelle', e.libellé ?? ''));
    if (e.raccourci) {
      const r = el('span', 'menu-raccourci', e.raccourci);
      r.setAttribute('aria-hidden', 'true');
      item.append(r);
    }
    item.addEventListener('mousedown', (m) => m.preventDefault()); // garde la sélection dans le document
    if (e.sous) {
      item.append(icône(ChevronRight, 14));
      item.setAttribute('aria-haspopup', 'true');
      item.setAttribute('aria-expanded', 'false');
      const ouvrirSous = () => {
        if (item.getAttribute('aria-expanded') === 'true') return;
        fermerSous();
        const sous = typeof e.sous === 'function' ? e.sous() : (e.sous ?? []);
        sousMenu = créerMenu(sous, () => {
          fermerSous();
          fermer();
        });
        sousMenu.classList.add('popup');
        hôteDesMenus(item).append(sousMenu);
        empiler(sousMenu);
        placerPrès(sousMenu, item.getBoundingClientRect(), 'droite');
        item.setAttribute('aria-expanded', 'true');
      };
      item.addEventListener('mouseenter', ouvrirSous);
      item.addEventListener('click', ouvrirSous);
      item.addEventListener('keydown', (k) => {
        if (k.key !== 'ArrowRight') return;
        k.stopPropagation();
        ouvrirSous();
        sousMenu?.querySelector<HTMLElement>('.menu-item:not(:disabled)')?.focus();
      });
    } else {
      item.addEventListener('mouseenter', fermerSous);
      item.addEventListener('click', () => {
        fermerSous();
        fermer();
        e.faire?.();
      });
    }
    menu.append(item);
  }

  menu.addEventListener('keydown', (k) => {
    const items = [...menu.querySelectorAll<HTMLElement>(':scope > .menu-item:not(:disabled)')];
    const rang = items.indexOf(document.activeElement as HTMLElement);
    const aller = (i: number) => {
      k.preventDefault();
      k.stopPropagation();
      items[(i + items.length) % items.length]?.focus();
    };
    if (k.key === 'ArrowDown') aller(rang + 1);
    else if (k.key === 'ArrowUp') aller(rang <= 0 ? items.length - 1 : rang - 1);
    else if (k.key === 'Home') aller(0);
    else if (k.key === 'End') aller(items.length - 1);
  });
  // Le menu disparaît avec son bouton : son sous-menu, accroché ailleurs dans la page, doit partir avec lui.
  new MutationObserver((_, observateur) => {
    if (menu.isConnected) return;
    fermerSous();
    observateur.disconnect();
  }).observe(document.body, { childList: true, subtree: true });
  return menu;
}

let contextuel: (() => void) | null = null;

/** Ouvre un menu à l'endroit de la souris (clic droit). Un seul à la fois. */
export function ouvrirMenuContextuel(x: number, y: number, entrées: Entrée[], depuis: Element = document.body): void {
  contextuel?.();
  if (!entrées.length) return;
  const retour = document.activeElement as HTMLElement | null;
  const fermer = () => {
    if (!menu.isConnected) return;
    contextuel = null;
    dépiler(menu);
    menu.remove();
    document.removeEventListener('pointerdown', dehors, true);
    document.removeEventListener('keydown', touche, true);
    window.removeEventListener('blur', fermer);
  };
  const dehors = (e: Event) => {
    if (!dansLaPile(menu, e.target as Node)) fermer();
  };
  const touche = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && estAuDessus(menu)) {
      e.preventDefault();
      e.stopPropagation();
      fermer();
      retour?.focus();
    }
  };
  const menu = créerMenu(entrées, fermer);
  menu.classList.add('popup', 'menu-contextuel');
  hôteDesMenus(depuis).append(menu);
  empiler(menu);
  placerPrès(menu, { left: x, right: x, top: y, bottom: y - 4 });
  document.addEventListener('pointerdown', dehors, true);
  document.addEventListener('keydown', touche, true);
  window.addEventListener('blur', fermer);
  contextuel = fermer;
  menu.querySelector<HTMLElement>('.menu-item:not(:disabled)')?.focus();
}
