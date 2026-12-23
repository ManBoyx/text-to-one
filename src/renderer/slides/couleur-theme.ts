import { ChevronDown } from 'lucide';
import { NOMS_DE_COULEUR, avecOpacité, enCss, enHex, lireCouleur, type CléDeCouleur, type Couleur, type Thème } from '../../formats/slides/couleurs';
import { créerPalette } from '../ui/color-button';
import { el, icône } from '../ui/dom';
import { attacherPopup } from '../ui/popup';
import type { DéfLibre, Icône } from '../ui/ruban';

export interface OptionsPaletteDeThème {
  /** Libellé de l'entrée qui retire la couleur ; null si une couleur est obligatoire. */
  aucune: string | null;
  thème: () => Thème;
  courante: () => Couleur | null;
  appliquer: (couleur: Couleur | null) => void;
  /** Un curseur de transparence sous les couleurs. */
  transparence?: boolean;
  /** Des entrées en plus (« Dégradé… », « Image… »). */
  plus?: { libellé: string; faire: () => void }[];
}

const COLONNES: CléDeCouleur[] = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
const NUANCES = [0, 80, 60, 40, -25, -50];

export const nomDeCouleur = (c: Couleur): string => {
  const { base, nuance } = lireCouleur(c);
  if (base.startsWith('#')) return base;
  return `${NOMS_DE_COULEUR[base as CléDeCouleur]}${nuance ? `, ${nuance > 0 ? 'plus clair' : 'plus foncé'} de ${Math.abs(nuance)} %` : ''}`;
};

/** La palette commune, précédée des couleurs du thème : elles suivent quand on change de thème. */
export function créerPaletteDeThème(o: OptionsPaletteDeThème, fermer: () => void): HTMLElement {
  const thème = o.thème();
  const courante = o.courante();
  const lue = courante ? lireCouleur(courante) : null;
  const garder = (c: Couleur | null): Couleur | null => (c && o.transparence && lue && lue.opacité < 100 ? avecOpacité(c, lue.opacité) : c);
  const palette = créerPalette({ aucune: o.aucune, courante: () => (courante ? enHex(courante, thème) : null), appliquer: (c) => o.appliquer(garder(c)) }, fermer);
  const grille = el('div', 'swatches swatches-theme');
  for (const n of NUANCES) for (const clé of COLONNES) {
    const couleur = n ? `${clé}:${n}` : clé;
    const b = el('button', `swatch${lue && couleur === `${lue.base}${lue.nuance ? `${lue.mélange ? '~' : ':'}${lue.nuance}` : ''}` ? ' is-current' : ''}`);
    b.type = 'button';
    b.dataset.couleur = couleur;
    b.title = nomDeCouleur(couleur);
    b.setAttribute('aria-label', b.title);
    b.style.background = enCss(couleur, thème);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { o.appliquer(garder(couleur)); fermer(); });
    grille.append(b);
  }
  const base = palette.querySelector('.swatches-base')!;
  base.before(el('div', 'menu-titre', 'Couleurs du thème'), grille, el('div', 'menu-titre', 'Couleurs courantes'));
  if (o.transparence && courante) {
    const ligne = el('label', 'palette-transparence');
    const curseur = Object.assign(el('input'), { type: 'range', min: '0', max: '100', step: '5', value: String(100 - (lue?.opacité ?? 100)) });
    const valeur = el('span', undefined, `${curseur.value} %`);
    curseur.addEventListener('input', () => { valeur.textContent = `${curseur.value} %`; });
    curseur.addEventListener('change', () => o.appliquer(avecOpacité(courante, 100 - Number(curseur.value))));
    ligne.append(el('span', undefined, 'Transparence'), curseur, valeur);
    palette.append(ligne);
  }
  for (const p of o.plus ?? []) {
    const b = el('button', 'popup-item', p.libellé);
    b.type = 'button';
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { fermer(); p.faire(); });
    palette.append(b);
  }
  return palette;
}

/** Le bouton de couleur du ruban : l'icône réapplique la dernière couleur, la flèche ouvre la palette du thème. */
export function boutonCouleur(o: OptionsPaletteDeThème & { icône: Icône; titre: string; classe: string; disponible?: () => boolean }): DéfLibre {
  const divisé = el('div', `rb-divisé tb-couleur-divisé ${o.classe}`);
  const b = el('button', 'tb-btn tb-color');
  const flèche = el('button', 'tb-btn rb-flèche');
  b.type = flèche.type = 'button';
  b.title = o.titre;
  b.setAttribute('aria-label', o.titre);
  flèche.title = `${o.titre} : choisir`;
  flèche.setAttribute('aria-label', flèche.title);
  b.append(icône(o.icône));
  flèche.append(icône(ChevronDown, 12));
  for (const x of [b, flèche]) x.addEventListener('mousedown', (e) => e.preventDefault());
  let dernière: Couleur | null = null;
  const refresh = (): void => {
    const c = dernière ?? o.courante();
    b.style.setProperty('--tb-couleur', c ? enCss(c, o.thème()) : 'transparent');
    const oui = o.disponible?.() ?? true;
    b.disabled = flèche.disabled = !oui;
  };
  const popup = attacherPopup(flèche, (fermer) => créerPaletteDeThème({ ...o, appliquer: (c) => { dernière = c; o.appliquer(c); refresh(); } }, fermer));
  b.addEventListener('click', () => (dernière ? o.appliquer(dernière) : popup.toggle()));
  divisé.append(b, flèche);
  return { type: 'libre', titre: o.titre, element: divisé, refresh };
}

/** Une pastille de couleur pour les volets : un clic ouvre la palette. */
export function pastille(o: OptionsPaletteDeThème & { titre: string }): HTMLButtonElement {
  const b = el('button', 'champ-pastille');
  b.type = 'button';
  const c = o.courante();
  b.title = c ? `${o.titre} : ${nomDeCouleur(c)}` : `${o.titre} : ${o.aucune ?? 'à choisir'}`;
  b.setAttribute('aria-label', b.title);
  b.style.setProperty('--pastille', c ? enCss(c, o.thème()) : 'transparent');
  b.classList.toggle('is-vide', !c);
  attacherPopup(b, (fermer) => créerPaletteDeThème(o, fermer));
  return b;
}
