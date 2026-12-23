import { FileText, Presentation, Search, Sheet } from 'lucide';
import type { AppKind } from '../../shared/kinds';
import type { DocState } from '../document-controller';
import { el, icône } from './dom';
import { dansLaPile, dépiler, empiler, placerPrès } from './popup';
import { changerPréférences, préférences, surPréférences } from './preferences';
import type { Commande, Icône } from './ruban';

export const ICÔNE_APP: Record<AppKind, Icône> = { text: FileText, sheet: Sheet, slides: Presentation };
export const NOM_APP: Record<AppKind, string> = { text: 'Texte', sheet: 'Tableur', slides: 'Présentations' };

/** Le petit logo de l'application : c'est la seule touche de couleur de la barre du haut. */
export function logoApp(app: AppKind, taille = 18): HTMLElement {
  const logo = el('span', `logo-app logo-${app}`);
  logo.style.width = logo.style.height = `${taille + 12}px`;
  logo.append(icône(ICÔNE_APP[app], taille));
  return logo;
}

export interface OptionsEntête {
  app: AppKind;
  /** Boutons d'accès rapide : enregistrer, annuler, rétablir… */
  accès: { titre: string; icône: Icône; action?: string; disponible?: () => boolean; faire: () => void }[];
  renommer: (nom: string) => Promise<boolean>;
  commandes: () => Commande[];
}

export interface Entête {
  element: HTMLElement;
  /** Reflète l'état du document (nom, modifié, enregistré). */
  montrer(état: DocState): void;
  refresh(): void;
  dispose(): void;
}

const simplifier = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** La barre du haut : logo, nom du document (modifiable sur place), accès rapide, recherche d'une commande. */
export function créerEntête(o: OptionsEntête): Entête {
  const element = el('header', 'entête');
  const nom = el('input', 'entête-nom');
  nom.type = 'text';
  nom.spellcheck = false;
  nom.title = 'Renommer le document';
  nom.setAttribute('aria-label', 'Nom du document');
  const état = el('span', 'entête-état');
  état.setAttribute('role', 'status');
  let courant = '';
  const largeur = () => {
    nom.style.width = `${Math.min(52, Math.max(6, nom.value.length * 1.12 + 3))}ch`;
  };
  const valider = async () => {
    const saisi = nom.value.trim();
    if (saisi && saisi !== courant && !(await o.renommer(saisi))) nom.value = courant;
    if (!saisi) nom.value = courant;
    largeur();
  };
  nom.addEventListener('input', largeur);
  nom.addEventListener('focus', () => nom.select());
  nom.addEventListener('blur', () => void valider());
  nom.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') nom.blur();
    if (e.key === 'Escape') {
      nom.value = courant;
      nom.blur();
    }
  });

  const rapides = el('div', 'entête-accès');
  const àActualiser: (() => void)[] = [];
  for (const a of o.accès) {
    const b = el('button', 'tb-btn');
    b.type = 'button';
    b.title = a.titre;
    b.setAttribute('aria-label', a.titre);
    if (a.action) b.dataset.action = a.action;
    b.append(icône(a.icône, 17));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', a.faire);
    if (a.disponible) àActualiser.push(() => (b.disabled = !a.disponible?.()));
    rapides.append(b);
  }

  // ---------- « Que veux-tu faire ? »
  const chercher = el('div', 'entête-chercher');
  const champ = el('input', 'entête-champ');
  champ.type = 'search';
  champ.placeholder = 'Que veux-tu faire ? (Alt+Q)';
  champ.setAttribute('aria-label', 'Chercher une commande');
  champ.spellcheck = false;
  chercher.append(icône(Search, 15), champ);
  let liste: HTMLElement | null = null;
  let retour: HTMLElement | null = null;
  const fermer = () => {
    if (!liste) return;
    dépiler(liste);
    liste.remove();
    liste = null;
  };
  const lancer = (c: Commande) => {
    champ.value = '';
    fermer();
    champ.blur();
    retour?.focus();
    c.faire();
  };
  const proposer = () => {
    fermer();
    const mots = simplifier(champ.value).split(/\s+/).filter(Boolean);
    if (!mots.length) return;
    const vues = new Set<string>();
    const trouvées = o
      .commandes()
      .filter((c) => {
        const texte = simplifier(`${c.titre} ${c.onglet}`);
        if (vues.has(c.titre) || !mots.every((m) => texte.includes(m))) return false;
        vues.add(c.titre);
        return true;
      })
      .slice(0, 9);
    liste = el('div', 'popup entête-résultats');
    liste.setAttribute('role', 'listbox');
    if (!trouvées.length) liste.append(el('div', 'menu-titre', 'Aucune commande ne correspond.'));
    for (const c of trouvées) {
      const b = el('button', 'popup-item menu-item');
      b.type = 'button';
      b.disabled = !c.disponible();
      const marge = el('span', 'menu-icone');
      if (c.icône) marge.append(icône(c.icône, 16));
      b.append(marge, el('span', 'menu-libelle', c.titre), el('span', 'menu-raccourci', c.onglet));
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => lancer(c));
      liste.append(b);
    }
    document.body.append(liste);
    empiler(liste);
    liste.style.minWidth = `${chercher.offsetWidth}px`;
    placerPrès(liste, chercher.getBoundingClientRect());
  };
  champ.addEventListener('focus', (e) => {
    retour = (e.relatedTarget as HTMLElement | null) ?? retour;
  });
  champ.addEventListener('input', proposer);
  champ.addEventListener('blur', () => setTimeout(() => liste && !dansLaPile(liste, document.activeElement ?? document.body) && fermer(), 120));
  champ.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const items = [...(liste?.querySelectorAll<HTMLButtonElement>('.menu-item:not(:disabled)') ?? [])];
    if (e.key === 'Enter') items[0]?.click();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'Escape') {
      champ.value = '';
      fermer();
      champ.blur();
      retour?.focus();
    }
  });
  const raccourci = (e: KeyboardEvent) => {
    if (e.altKey && e.key.toLowerCase() === 'q') {
      e.preventDefault();
      retour = document.activeElement as HTMLElement | null;
      champ.focus();
    }
  };
  document.addEventListener('keydown', raccourci);

  // ---------- Enregistrement automatique
  const auto = el('label', 'entête-auto');
  auto.title = 'Enregistre tout seul dans le fichier du document, toutes les 30 secondes';
  const interrupteur = el('input', 'interrupteur');
  interrupteur.type = 'checkbox';
  interrupteur.setAttribute('role', 'switch');
  interrupteur.addEventListener('change', () => changerPréférences({ enregistrementAuto: interrupteur.checked }));
  auto.append(interrupteur, el('span', undefined, 'Enregistrement auto'));
  const majAuto = () => {
    interrupteur.checked = préférences().enregistrementAuto;
  };
  majAuto();
  const désabonner = surPréférences(majAuto);

  element.append(logoApp(o.app), nom, état, rapides, chercher, auto);
  return {
    element,
    montrer(s) {
      courant = s.name;
      if (document.activeElement !== nom) nom.value = s.name;
      largeur();
      état.textContent = s.saving ? 'Enregistrement…' : s.dirty ? 'Modifié' : s.path ? 'Enregistré' : '';
      état.dataset.état = s.dirty ? 'modifié' : 'enregistré';
    },
    refresh: () => àActualiser.forEach((f) => f()),
    dispose() {
      désabonner();
      fermer();
      document.removeEventListener('keydown', raccourci);
    },
  };
}
