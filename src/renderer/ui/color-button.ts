import { ChevronDown } from 'lucide';
import { mixer } from '../../shared/themes';
import { el, icône } from './dom';
import { attacherPopup } from './popup';

type Icône = Parameters<typeof icône>[0];

/** Les couleurs courantes : quatorze teintes franches. */
export const PALETTE = ['#000000', '#434343', '#666666', '#999999', '#cccccc', '#ffffff', '#e03131', '#f76707', '#f59f00', '#2f9e44', '#1971c2', '#7048e8', '#c2255c', '#0c8599'];

/** Les colonnes de la grille des nuances : chaque teinte, du plus clair au plus foncé. */
const TEINTES = ['#1d2330', '#2456d6', '#0c8599', '#2f9e44', '#f59f00', '#f76707', '#e03131', '#c2255c', '#7048e8', '#8a5a2b'];
const NUANCES: string[] = [
  ...TEINTES.map((t) => mixer(t, '#ffffff', 0.82)),
  ...TEINTES.map((t) => mixer(t, '#ffffff', 0.6)),
  ...TEINTES.map((t) => mixer(t, '#ffffff', 0.35)),
  ...TEINTES.map((t) => mixer(t, '#000000', 0.25)),
  ...TEINTES.map((t) => mixer(t, '#000000', 0.5)),
];

const CLÉ_RÉCENTES = 'tto.couleurs';
function récentes(): string[] {
  try {
    const lues = JSON.parse(localStorage.getItem(CLÉ_RÉCENTES) ?? '[]') as unknown[];
    return lues.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)).slice(0, 10);
  } catch {
    return [];
  }
}
function retenir(couleur: string): void {
  if (PALETTE.includes(couleur) || NUANCES.includes(couleur)) return;
  try {
    localStorage.setItem(CLÉ_RÉCENTES, JSON.stringify([couleur, ...récentes().filter((c) => c !== couleur)].slice(0, 10)));
  } catch {
    // Sans stockage, on se passe des couleurs récentes.
  }
}

export interface OptionsPalette {
  /** Libellé de l'entrée qui retire la couleur ; null si une couleur est obligatoire. */
  aucune: string | null;
  courante(): string | null;
  appliquer(couleur: string | null): void;
}

/** La palette : couleurs courantes, nuances, couleurs récentes, « aucune » et le sélecteur du système. */
export function créerPalette(o: OptionsPalette, fermer: () => void): HTMLElement {
  const menu = el('div', 'color-popup');
  const choisir = (couleur: string | null) => {
    if (couleur) retenir(couleur);
    o.appliquer(couleur);
    fermer();
  };
  const grille = (couleurs: string[], classe: string): HTMLElement => {
    const g = el('div', `swatches ${classe}`);
    for (const couleur of couleurs) {
      const pastille = el('button', `swatch${couleur === o.courante()?.toLowerCase() ? ' is-current' : ''}`);
      pastille.type = 'button';
      pastille.title = couleur;
      pastille.setAttribute('aria-label', couleur);
      pastille.style.background = couleur;
      pastille.addEventListener('mousedown', (e) => e.preventDefault());
      pastille.addEventListener('click', () => choisir(couleur));
      g.append(pastille);
    }
    return g;
  };
  if (o.aucune !== null) {
    const aucune = el('button', 'popup-item', o.aucune);
    aucune.type = 'button';
    aucune.addEventListener('mousedown', (e) => e.preventDefault());
    aucune.addEventListener('click', () => choisir(null));
    menu.append(aucune);
  }
  menu.append(grille(PALETTE, 'swatches-base'), el('div', 'menu-titre', 'Nuances'), grille(NUANCES, 'swatches-nuances'));
  const dernières = récentes();
  if (dernières.length) menu.append(el('div', 'menu-titre', 'Récentes'), grille(dernières, 'swatches-nuances'));
  const autre = el('label', 'popup-item', 'Autre couleur…');
  const entrée = el('input');
  entrée.type = 'color';
  entrée.value = o.courante() ?? '#000000';
  entrée.addEventListener('change', () => choisir(entrée.value));
  autre.append(entrée);
  menu.append(autre);
  return menu;
}

export interface OptionsBoutonCouleur extends OptionsPalette {
  icône: Icône;
  titre: string;
  classe: string;
}

/**
 * Un bouton de couleur coupé en deux, comme dans les suites bureautiques : l'icône réapplique la dernière couleur
 * choisie (une première fois, elle ouvre la palette), la flèche ouvre toujours la palette.
 */
export function créerBoutonCouleur(o: OptionsBoutonCouleur): { element: HTMLElement; refresh(): void } {
  const divisé = el('div', `rb-divisé tb-couleur-divisé ${o.classe}`.trim());
  let dernière: string | null = null;
  const b = el('button', 'tb-btn tb-color');
  const flèche = el('button', 'tb-btn rb-flèche');
  b.type = flèche.type = 'button';
  b.title = o.titre;
  b.setAttribute('aria-label', o.titre);
  flèche.title = `${o.titre} : choisir`;
  flèche.setAttribute('aria-label', `${o.titre} : choisir`);
  b.append(icône(o.icône));
  flèche.append(icône(ChevronDown, 12));
  for (const x of [b, flèche]) x.addEventListener('mousedown', (e) => e.preventDefault());
  const refresh = () => b.style.setProperty('--tb-couleur', dernière ?? o.courante() ?? 'transparent');
  const popup = attacherPopup(flèche, (fermer) =>
    créerPalette(
      {
        aucune: o.aucune,
        courante: o.courante,
        appliquer: (couleur) => {
          dernière = couleur;
          o.appliquer(couleur);
          refresh();
        },
      },
      fermer,
    ),
  );
  b.addEventListener('click', () => (dernière ? o.appliquer(dernière) : popup.toggle()));
  divisé.append(b, flèche);
  return { element: divisé, refresh };
}
