import { FolderOpen } from 'lucide';
import { modèlesDe, type Modèle } from '../modeles';
import type { Bridge, RecentEntry } from '../shared/bridge';
import type { AppKind } from '../shared/kinds';
import { fr } from './fr';
import { carteVierge, galerieDeModèles, listeDesRécents } from './ui/depart';
import { el, icône } from './ui/dom';

export interface GestionnairesAccueil {
  onNew(app: AppKind, modèle?: Modèle): void;
  onOpen(): void;
  onOpenRecent(entrée: RecentEntry): void;
}

const FILTRES: [AppKind | 'tout', string][] = [['tout', 'Tous'], ['text', fr.home.text], ['sheet', fr.home.sheet], ['slides', fr.home.slides]];

/** L'accueil : créer un document vierge ou à partir d'un modèle, et retrouver les documents récents. */
export async function montrerAccueil(hôte: HTMLElement, bridge: Bridge, gestionnaires: GestionnairesAccueil): Promise<void> {
  const racine = el('main', 'home');
  const entête = el('header', 'home-header');
  const titres = el('div');
  titres.append(el('h1', 'home-title', fr.app), el('p', 'home-tagline', fr.home.tagline));
  const ouvrir = el('button', 'btn home-open');
  ouvrir.type = 'button';
  ouvrir.append(icône(FolderOpen, 16), document.createTextNode(` ${fr.home.open}`));
  ouvrir.addEventListener('click', () => gestionnaires.onOpen());
  entête.append(titres, ouvrir);

  const cartes = el('div', 'home-cards home-vierges');
  for (const app of ['text', 'sheet', 'slides'] as const) cartes.append(carteVierge(app, () => gestionnaires.onNew(app)));

  const modèles = el('section', 'home-modeles');
  const têteModèles = el('div', 'home-ligne');
  const onglets = el('div', 'home-filtres');
  onglets.setAttribute('role', 'tablist');
  têteModèles.append(el('h2', 'home-subtitle', fr.home.templates), onglets);
  const galerie = el('div', 'home-galerie');
  modèles.append(têteModèles, galerie);

  const récents = el('section', 'home-recent');
  récents.append(el('h2', 'home-subtitle', fr.home.recent));
  racine.append(entête, el('h2', 'home-subtitle', fr.home.create), cartes, modèles, récents);
  hôte.replaceChildren(racine);

  const liste = listeDesRécents(bridge, (e) => gestionnaires.onOpenRecent(e)).then((l) => récents.append(l));
  const tous = (await Promise.all((['text', 'sheet', 'slides'] as const).map((a) => modèlesDe(a).catch((): Modèle[] => [])))).flat();
  const montrer = (filtre: AppKind | 'tout') => {
    for (const b of onglets.children) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.filtre === filtre));
    galerie.replaceChildren(galerieDeModèles(tous.filter((m) => filtre === 'tout' || m.app === filtre), (m) => gestionnaires.onNew(m.app, m)));
  };
  for (const [filtre, libellé] of FILTRES) {
    const b = el('button', 'home-filtre', libellé);
    b.type = 'button';
    b.dataset.filtre = filtre;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => montrer(filtre));
    onglets.append(b);
  }
  montrer('tout');
  await liste;
}
