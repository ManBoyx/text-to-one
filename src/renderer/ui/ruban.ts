import { ChevronDown, ChevronLeft, ChevronRight, PanelTopClose, PanelTopOpen } from 'lucide';
import { créerBoutonCouleur } from './color-button';
import { el, icône } from './dom';
import { créerListe, type DéfListe } from './liste';
import { créerMenu, type Entrée } from './menu';
import { attacherPopup } from './popup';
import { changerPréférences, préférences, surPréférences } from './preferences';

export type Icône = Parameters<typeof icône>[0];

interface Commun {
  titre: string;
  /** Texte court écrit à côté (ou au-dessous) de l'icône ; sans lui, seule l'icône est montrée. */
  libellé?: string;
  icône?: Icône;
  /** Grand bouton : occupe toute la hauteur du ruban, libellé dessous. */
  grand?: boolean;
  classe?: string;
  /** Nom de l'action, écrit dans `data-action`. */
  action?: string;
  raccourci?: string;
  actif?: () => boolean;
  disponible?: () => boolean;
}

export interface DéfBouton extends Commun {
  type?: 'bouton';
  faire: () => void;
}
/** Un bouton qui ouvre un menu. Avec `faire`, il est coupé en deux : l'icône agit, la flèche ouvre le menu. */
export interface DéfMenu extends Commun {
  type: 'menu';
  menu?: () => Entrée[];
  /** Un contenu libre à la place des entrées (grille de tableau, galerie, palette…). */
  contenu?: (fermer: () => void) => HTMLElement;
  faire?: () => void;
}
export interface DéfListeRuban extends DéfListe {
  type: 'liste';
}
export interface DéfCouleur extends Commun {
  type: 'couleur';
  icône: Icône;
  /** Libellé de l'entrée qui retire la couleur ; null si une couleur est obligatoire. */
  aucune: string | null;
  courante: () => string | null;
  appliquer: (couleur: string | null) => void;
}
export interface DéfCase {
  type: 'case';
  titre: string;
  action?: string;
  cochée: () => boolean;
  basculer: () => void;
  disponible?: () => boolean;
}
export interface DéfLibre {
  type: 'libre';
  titre?: string;
  element: HTMLElement;
  refresh?: () => void;
}
export type ÉlémentDeRuban = DéfBouton | DéfMenu | DéfListeRuban | DéfCouleur | DéfCase | DéfLibre;

export interface Groupe {
  titre: string;
  /** De gauche à droite : un élément seul prend toute la hauteur, `{ rangées }` empile deux ou trois rangées de petits éléments. */
  contenu: (ÉlémentDeRuban | { rangées: ÉlémentDeRuban[][] })[];
  /** Le petit bouton en bas à droite du groupe, qui ouvre la fenêtre de tous les réglages. */
  plus?: { titre: string; faire: () => void };
  /** L'icône du groupe quand il est replié faute de place. */
  icône?: Icône;
  /** Montré seulement quand la fonction répond vrai (les réglages d'une forme, d'un graphique…). */
  visible?: () => boolean;
}

export interface Onglet {
  id: string;
  titre: string;
  groupes: Groupe[];
  /** Onglet contextuel (Tableau, Image…) : montré seulement quand la fonction répond vrai. */
  visible?: () => boolean;
}

export interface Commande {
  titre: string;
  onglet: string;
  icône?: Icône;
  raccourci?: string;
  disponible: () => boolean;
  faire: () => void;
}

export interface Ruban {
  element: HTMLElement;
  /** À appeler quand la sélection ou le contenu change. */
  refresh(): void;
  activer(id: string): void;
  readonly onglet: string;
  /** Toutes les actions du ruban, pour la recherche « Que veux-tu faire ? ». */
  commandes(): Commande[];
  dispose(): void;
}

const estRangées = (c: Groupe['contenu'][number]): c is { rangées: ÉlémentDeRuban[][] } => 'rangées' in c;

export function créerRuban(options: { onglets: Onglet[]; étiquette: string; surFichier?: () => void; àDroite?: HTMLElement[] }): Ruban {
  const racine = el('div', 'ruban toolbar');
  const barre = el('div', 'rb-onglets');
  const listeOnglets = el('div', 'rb-liste-onglets');
  listeOnglets.setAttribute('role', 'tablist');
  listeOnglets.setAttribute('aria-label', options.étiquette);
  const zone = el('div', 'rb-zone');
  const reculer = el('button', 'rb-défiler rb-reculer');
  const avancer = el('button', 'rb-défiler rb-avancer');
  for (const [b, icon, titre] of [[reculer, ChevronLeft, 'Voir le début du ruban'], [avancer, ChevronRight, 'Voir la suite du ruban']] as const) {
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(icône(icon, 16));
    b.hidden = true;
    b.addEventListener('mousedown', (e) => e.preventDefault());
  }

  const àActualiser: Array<() => void> = [];
  const commandes: Commande[] = [];
  let courant = options.onglets[0]?.id ?? '';
  let précédent = courant;

  // ---------- Éléments

  function habiller(b: HTMLButtonElement, d: Commun): void {
    b.type = 'button';
    b.title = d.raccourci ? `${d.titre} (${d.raccourci})` : d.titre;
    b.setAttribute('aria-label', d.titre);
    if (d.action) b.dataset.action = d.action;
    b.addEventListener('mousedown', (e) => e.preventDefault()); // garde la sélection dans le document
    if (d.actif || d.disponible) {
      àActualiser.push(() => {
        if (d.actif) {
          const état = d.actif();
          b.classList.toggle('is-active', état);
          b.setAttribute('aria-pressed', String(état));
        }
        if (d.disponible) b.disabled = !d.disponible();
      });
    }
  }

  function garnir(b: HTMLElement, d: Commun, chevron: boolean): void {
    if (d.icône) b.append(icône(d.icône, d.grand ? 26 : 18));
    if (d.libellé) {
      const texte = el('span', 'rb-libellé', d.libellé);
      if (chevron) texte.append(icône(ChevronDown, 12));
      b.append(texte);
    } else if (chevron) b.append(icône(ChevronDown, 12));
  }

  const classes = (d: Commun): string => `tb-btn rb-btn${d.grand ? ' rb-grand' : ''}${d.libellé ? ' rb-avec-libellé' : ''}${d.classe ? ` ${d.classe}` : ''}`;

  function rendre(d: ÉlémentDeRuban, onglet: string): HTMLElement {
    const inscrire = (faire: () => void, disponible: () => boolean = () => true, icon?: Icône, raccourci?: string) =>
      d.titre && commandes.push({ titre: d.titre, onglet, icône: icon, raccourci, disponible, faire });
    switch (d.type) {
      case undefined:
      case 'bouton': {
        const b = el('button', classes(d));
        habiller(b, d);
        garnir(b, d, false);
        b.addEventListener('click', () => d.faire());
        inscrire(d.faire, d.disponible, d.icône, d.raccourci);
        return b;
      }
      case 'menu': {
        const construire = (fermer: () => void) => (d.contenu ? d.contenu(fermer) : créerMenu(d.menu?.() ?? [], fermer));
        if (!d.faire) {
          const b = el('button', `${classes(d)} rb-menu`);
          habiller(b, d);
          garnir(b, d, true);
          attacherPopup(b, construire);
          inscrire(() => (ouvrirOnglet(options.onglets.find((o) => o.titre === onglet)?.id ?? courant), b.click()), d.disponible, d.icône);
          return b;
        }
        const divisé = el('div', `rb-divisé${d.grand ? ' rb-divisé-grand' : ''}`);
        const faire = d.faire;
        const b = el('button', classes(d));
        habiller(b, d);
        garnir(b, d, false);
        b.addEventListener('click', () => faire());
        const flèche = el('button', 'tb-btn rb-flèche');
        habiller(flèche, { titre: `${d.titre} : plus de choix`, disponible: d.disponible });
        flèche.append(icône(ChevronDown, 12));
        attacherPopup(flèche, construire);
        divisé.append(b, flèche);
        inscrire(faire, d.disponible, d.icône, d.raccourci);
        return divisé;
      }
      case 'liste': {
        const liste = créerListe(d);
        àActualiser.push(liste.refresh);
        return liste.element;
      }
      case 'couleur': {
        const c = créerBoutonCouleur({ icône: d.icône, titre: d.titre, classe: d.classe ?? '', aucune: d.aucune, courante: d.courante, appliquer: d.appliquer });
        if (d.action) c.element.dataset.action = d.action;
        àActualiser.push(() => {
          c.refresh();
          if (d.disponible) for (const b of c.element.querySelectorAll('button')) b.disabled = !d.disponible();
        });
        return c.element;
      }
      case 'case': {
        const étiquette = el('label', 'rb-case');
        const case_ = el('input');
        case_.type = 'checkbox';
        if (d.action) case_.dataset.action = d.action;
        case_.addEventListener('change', () => d.basculer());
        étiquette.append(case_, el('span', undefined, d.titre));
        àActualiser.push(() => {
          case_.checked = d.cochée();
          case_.disabled = d.disponible ? !d.disponible() : false;
        });
        inscrire(d.basculer, d.disponible);
        return étiquette;
      }
      case 'libre':
        if (d.refresh) àActualiser.push(d.refresh);
        return d.element;
    }
  }

  // ---------- Groupes et onglets

  const panneaux = new Map<string, HTMLElement>();
  const boutons = new Map<string, HTMLButtonElement>();

  let replacer = false;
  function rendreGroupe(g: Groupe, onglet: string): HTMLElement {
    const groupe = el('div', 'rb-groupe tb-group');
    groupe.setAttribute('role', 'group');
    groupe.setAttribute('aria-label', g.titre);
    const dès = commandes.length;
    const contenu = el('div', 'rb-contenu');
    for (const bloc of g.contenu) {
      if (!estRangées(bloc)) {
        contenu.append(rendre(bloc, onglet));
        continue;
      }
      const colonnes = el('div', `rb-rangées rb-rangées-${bloc.rangées.length}`);
      for (const rangée of bloc.rangées) {
        const ligne = el('div', 'rb-rangée');
        ligne.append(...rangée.map((e) => rendre(e, onglet)));
        colonnes.append(ligne);
      }
      contenu.append(colonnes);
    }
    const pied = el('div', 'rb-pied');
    pied.append(el('span', 'rb-titre', g.titre));
    if (g.plus) {
      const plus = el('button', 'rb-plus');
      plus.type = 'button';
      plus.title = g.plus.titre;
      plus.setAttribute('aria-label', g.plus.titre);
      plus.append(icône(ChevronDown, 11));
      plus.addEventListener('mousedown', (e) => e.preventDefault());
      plus.addEventListener('click', g.plus.faire);
      pied.append(plus);
      commandes.push({ titre: g.plus.titre, onglet, disponible: () => true, faire: g.plus.faire });
    }
    // Faute de place, le groupe entier se range derrière ce bouton.
    const premier = g.contenu.flatMap((c) => (estRangées(c) ? c.rangées.flat() : [c])).find((e): e is DéfBouton => 'icône' in e && !!e.icône);
    const réduit = el('button', 'tb-btn rb-btn rb-grand rb-avec-libellé rb-réduit');
    réduit.type = 'button';
    réduit.title = g.titre;
    réduit.setAttribute('aria-label', `Groupe ${g.titre}`);
    réduit.addEventListener('mousedown', (e) => e.preventDefault());
    const image = g.icône ?? premier?.icône;
    if (image) réduit.append(icône(image, 26));
    const libellé = el('span', 'rb-libellé', g.titre);
    libellé.append(icône(ChevronDown, 12));
    réduit.append(libellé);
    attacherPopup(
      réduit,
      () => {
        const boîte = el('div', 'rb-groupe-ouvert');
        boîte.append(contenu); // les boutons gardent leur état : on déplace le contenu au lieu de le recopier
        return boîte;
      },
      { surFermeture: () => groupe.prepend(contenu) },
    );
    groupe.append(contenu, réduit, pied);
    const { visible } = g;
    if (visible) {
      for (const c of commandes.slice(dès)) { const libre = c.disponible; c.disponible = () => visible() && libre(); }
      groupe.hidden = !visible();
      àActualiser.push(() => {
        if (groupe.hidden !== visible()) return;
        groupe.hidden = !groupe.hidden;
        replacer = true;
      });
    }
    return groupe;
  }

  if (options.surFichier) {
    const fichier = el('button', 'rb-onglet rb-fichier', 'Fichier');
    fichier.type = 'button';
    fichier.addEventListener('mousedown', (e) => e.preventDefault());
    fichier.addEventListener('click', options.surFichier);
    barre.append(fichier);
  }
  for (const o of options.onglets) {
    const b = el('button', `rb-onglet${o.visible ? ' rb-contextuel' : ''}`, o.titre);
    b.type = 'button';
    b.id = `onglet-${o.id}`;
    b.dataset.onglet = o.id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', `panneau-${o.id}`);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (racine.classList.contains('is-replié')) replier(false);
      ouvrirOnglet(o.id);
    });
    b.addEventListener('dblclick', () => replier(true));
    boutons.set(o.id, b);
    listeOnglets.append(b);
    const panneau = el('div', 'rb-panneau');
    panneau.id = `panneau-${o.id}`;
    panneau.setAttribute('role', 'tabpanel');
    panneau.setAttribute('aria-labelledby', b.id);
    panneau.append(...o.groupes.map((g) => rendreGroupe(g, o.titre)));
    panneaux.set(o.id, panneau);
    zone.append(panneau);
  }
  listeOnglets.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const visibles = options.onglets.filter((o) => !boutons.get(o.id)?.hidden);
    const rang = visibles.findIndex((o) => o.id === courant);
    const suivant = visibles[(rang + (e.key === 'ArrowRight' ? 1 : -1) + visibles.length) % visibles.length];
    e.preventDefault();
    ouvrirOnglet(suivant.id);
    boutons.get(suivant.id)?.focus();
  });

  const compact = el('button', 'tb-btn rb-compact');
  compact.type = 'button';
  compact.addEventListener('mousedown', (e) => e.preventDefault());
  compact.addEventListener('click', () => changerPréférences({ rubanCompact: !préférences().rubanCompact }));
  barre.append(listeOnglets, el('span', 'rb-ressort'), ...(options.àDroite ?? []), compact);
  racine.append(barre, zone, reculer, avancer);

  function ouvrirOnglet(id: string): void {
    if (!panneaux.has(id)) return;
    if (id !== courant && !options.onglets.find((o) => o.id === courant)?.visible) précédent = courant;
    courant = id;
    for (const [i, p] of panneaux) p.hidden = i !== id;
    for (const [i, b] of boutons) {
      b.classList.toggle('is-active', i === id);
      b.setAttribute('aria-selected', String(i === id));
      b.tabIndex = i === id ? 0 : -1;
    }
    ajuster();
  }

  /** Double-clic sur un onglet : ne garde que les onglets, comme dans Office ; un clic les rouvre. */
  function replier(oui: boolean): void {
    racine.classList.toggle('is-replié', oui);
    if (!oui) ajuster();
  }

  // ---------- Largeur : on replie les derniers groupes tant que tout ne tient pas

  function ajuster(): void {
    const panneau = panneaux.get(courant);
    if (!panneau || !panneau.clientWidth) return;
    const groupes = [...panneau.children] as HTMLElement[];
    for (const g of groupes) g.classList.remove('is-réduit');
    for (let i = groupes.length - 1; i > 0 && panneau.scrollWidth > panneau.clientWidth + 1; i--) groupes[i].classList.add('is-réduit');
    majDéfilement();
  }
  function majDéfilement(): void {
    const panneau = panneaux.get(courant);
    const déborde = !!panneau && panneau.scrollWidth > panneau.clientWidth + 1;
    reculer.hidden = !déborde || panneau.scrollLeft <= 0;
    avancer.hidden = !déborde || panneau.scrollLeft + panneau.clientWidth >= panneau.scrollWidth - 1;
  }
  for (const [b, sens] of [[reculer, -1], [avancer, 1]] as const) {
    b.addEventListener('click', () => {
      panneaux.get(courant)?.scrollBy({ left: sens * 240 });
      requestAnimationFrame(majDéfilement);
    });
  }
  const observateur = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => ajuster());
  observateur?.observe(zone);

  function appliquerForme(): void {
    const oui = préférences().rubanCompact;
    racine.classList.toggle('is-compact', oui);
    const titre = oui ? 'Afficher le grand ruban' : 'Réduire le ruban à une ligne';
    compact.title = titre;
    compact.setAttribute('aria-label', titre);
    compact.replaceChildren(icône(oui ? PanelTopOpen : PanelTopClose, 16));
    ajuster();
  }
  const désabonner = surPréférences(appliquerForme);

  function refresh(): void {
    for (const o of options.onglets) {
      if (!o.visible) continue;
      const visible = o.visible();
      const b = boutons.get(o.id);
      if (b) b.hidden = !visible;
      if (!visible && courant === o.id) ouvrirOnglet(précédent);
    }
    for (const f of àActualiser) f();
    // Un groupe de plus ou de moins : la place se partage autrement.
    if (replacer) ajuster();
    replacer = false;
  }

  ouvrirOnglet(courant);
  appliquerForme();
  return {
    element: racine,
    refresh,
    activer: ouvrirOnglet,
    get onglet() {
      return courant;
    },
    commandes: () => commandes,
    dispose: () => {
      désabonner();
      observateur?.disconnect();
    },
  };
}
