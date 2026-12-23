import { Clock3, X } from 'lucide';
import type { Modèle } from '../../modeles';
import type { Bridge, RecentEntry } from '../../shared/bridge';
import { appForFileName, type AppKind } from '../../shared/kinds';
import { fr } from '../fr';
import { el, icône } from './dom';
import { ICÔNE_APP, logoApp } from './entete';

/** « il y a 5 min », « hier », « 12 mars » : la date d'un document récent, comme on la dirait. */
export function dateRelative(date: number | undefined, maintenant = Date.now()): string {
  if (!date) return '';
  const minutes = Math.floor((maintenant - date) / 60_000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const [jour, aujourdhui] = [date, maintenant].map((d) => new Date(d).setHours(0, 0, 0, 0));
  const jours = Math.round((aujourdhui - jour) / 86_400_000);
  if (jours === 0) return `aujourd’hui à ${new Date(date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  if (jours === 1) return 'hier';
  if (jours < 7) return `il y a ${jours} jours`;
  const memeAnnee = new Date(date).getFullYear() === new Date(maintenant).getFullYear();
  return new Date(date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(memeAnnee ? {} : { year: 'numeric' }) });
}

/** La carte « document vierge » d'une application. */
export function carteVierge(app: AppKind, faire: () => void): HTMLElement {
  const b = el('button', 'card card-active');
  b.type = 'button';
  b.dataset.app = app;
  const cadre = el('span', 'aperçu aperçu-vierge');
  const pastille = el('span', 'card-icon');
  pastille.append(icône(ICÔNE_APP[app], 30));
  cadre.append(pastille);
  const [titre, indice] = app === 'text' ? [fr.home.text, fr.home.textHint] : app === 'sheet' ? [fr.home.sheet, fr.home.sheetHint] : [fr.home.slides, fr.home.slidesHint];
  b.append(cadre, el('span', 'card-title', titre), el('span', 'card-hint', indice));
  b.addEventListener('click', faire);
  return b;
}

export function galerieDeModèles(modèles: Modèle[], choisir: (m: Modèle) => void): HTMLElement {
  const galerie = el('div', 'home-cards');
  for (const m of modèles) {
    const b = el('button', 'modele');
    b.type = 'button';
    b.dataset.modele = m.id;
    try {
      b.append(m.aperçu());
    } catch {
      b.append(el('span', 'aperçu')); // une vignette ratée ne doit pas empêcher d'utiliser le modèle
    }
    b.append(el('span', 'card-title', m.titre), el('span', 'card-hint', m.catégorie));
    b.addEventListener('click', () => choisir(m));
    galerie.append(b);
  }
  return galerie;
}

/** Les documents récents, avec un champ pour les filtrer et une croix pour en retirer un de la liste. */
export async function listeDesRécents(bridge: Bridge, ouvrir: (r: RecentEntry) => void): Promise<HTMLElement> {
  const boîte = el('div', 'recents');
  const entrées = await bridge.listRecents().catch((): RecentEntry[] => []);
  if (!entrées.length) {
    boîte.append(el('p', 'recent-empty', fr.home.noRecent));
    return boîte;
  }
  const filtre = el('input', 'dialog-input recent-filtre');
  filtre.type = 'search';
  filtre.placeholder = 'Chercher dans les documents récents';
  filtre.setAttribute('aria-label', 'Chercher dans les documents récents');
  const liste = el('ul', 'recent-list');
  const simplifier = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const dessiner = () => {
    const cherché = simplifier(filtre.value);
    liste.replaceChildren(
      ...entrées
        .filter((e) => simplifier(`${e.name} ${e.path}`).includes(cherché))
        .map((e) => {
          const item = el('li', 'recent-ligne');
          const b = el('button', 'recent-item');
          b.type = 'button';
          b.title = e.path;
          const app = appForFileName(e.name);
          const textes = el('span', 'recent-textes');
          textes.append(el('span', 'recent-name', e.name), el('span', 'recent-path', e.path));
          b.append(app ? logoApp(app, 16) : icône(Clock3, 18), textes, el('span', 'recent-date', dateRelative(e.date)));
          b.addEventListener('click', () => ouvrir(e));
          const croix = el('button', 'tb-btn recent-oublier');
          croix.type = 'button';
          croix.title = 'Retirer de la liste (le fichier n’est pas supprimé)';
          croix.setAttribute('aria-label', `Retirer ${e.name} de la liste`);
          croix.append(icône(X, 14));
          croix.addEventListener('click', () => {
            entrées.splice(entrées.indexOf(e), 1);
            void bridge.forgetRecent(e.path);
            dessiner();
          });
          item.append(b, croix);
          return item;
        }),
    );
  };
  filtre.addEventListener('input', dessiner);
  if (entrées.length > 5) boîte.append(filtre);
  boîte.append(liste);
  dessiner();
  return boîte;
}
