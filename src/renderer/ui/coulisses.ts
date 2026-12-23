import { ArrowLeft, Download, FilePlus2, FileText, FolderOpen, History, Info, Printer, Save, Settings2, X } from 'lucide';
import type { Modèle } from '../../modeles';
import { modèlesDe } from '../../modeles';
import type { Bridge } from '../../shared/bridge';
import { EXPORT_KINDS, KIND_INFO, SAVE_KINDS, type AppKind, type SaveKind } from '../../shared/kinds';
import type { DocumentController } from '../document-controller';
import { el, icône } from './dom';
import { réglerMotDePasse } from './mot-de-passe';
import { carteVierge, galerieDeModèles, listeDesRécents } from './depart';
import { changerPréférences, préférences } from './preferences';
import type { Icône } from './ruban';
import { ouvrirThèmes } from './theme-dialog';

export interface OptionsCoulisses {
  bridge: Bridge;
  app: AppKind;
  hôte: HTMLElement;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  contrôleur: DocumentController<any>;
  /** Statistiques et réglages du document, montrés dans « Informations ». */
  informations: () => [string, string][];
  imprimer: () => void;
  exporterPdf: () => void;
  exporter: (kind: SaveKind) => void;
  /** Actions propres à l'application dans « Informations » (protéger, réglages de page…). */
  actions?: { titre: string; détail: string; faire: () => void }[];
  surFermeture?: () => void;
}

export type SectionDesCoulisses = 'nouveau' | 'ouvrir' | 'informations' | 'enregistrer-sous' | 'exporter' | 'historique' | 'options';

const dateLisible = (date: number): string => new Date(date).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
const tailleLisible = (octets: number): string => (octets < 1024 * 1024 ? `${Math.max(1, Math.round(octets / 1024))} Ko` : `${(octets / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`);

/** La page « Fichier » : tout ce qui concerne le document entier, en plein écran, avec ses rubriques à gauche. */
export function ouvrirCoulisses(o: OptionsCoulisses, départ: SectionDesCoulisses = 'informations'): void {
  document.querySelector('.coulisses')?.remove();
  const page = el('section', 'coulisses');
  page.setAttribute('role', 'dialog');
  page.setAttribute('aria-label', 'Fichier');
  page.tabIndex = -1;
  const nav = el('nav', 'coulisses-nav');
  const corps = el('div', 'coulisses-corps');
  const boutons = new Map<string, HTMLButtonElement>();

  const fermer = () => {
    if (!page.isConnected) return;
    page.remove();
    document.removeEventListener('keydown', touche, true);
    o.surFermeture?.();
  };
  const touche = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      e.stopPropagation();
      fermer();
    }
  };
  const puis = (f: () => void) => () => {
    fermer();
    f();
  };

  const ligne = (icon: Icône, titre: string, faire: () => void, section?: SectionDesCoulisses): HTMLButtonElement => {
    const b = el('button', 'coulisses-lien');
    b.type = 'button';
    b.append(icône(icon, 18), el('span', undefined, titre));
    b.addEventListener('click', faire);
    if (section) {
      b.dataset.section = section;
      boutons.set(section, b);
    }
    return b;
  };
  const aller = (section: SectionDesCoulisses) => () => montrer(section);
  nav.append(
    ligne(ArrowLeft, 'Retour au document', fermer),
    ligne(FilePlus2, 'Nouveau', aller('nouveau'), 'nouveau'),
    ligne(FolderOpen, 'Ouvrir', aller('ouvrir'), 'ouvrir'),
    ligne(Info, 'Informations', aller('informations'), 'informations'),
    ligne(Save, 'Enregistrer', puis(() => void o.contrôleur.save())),
    ligne(Save, 'Enregistrer sous', aller('enregistrer-sous'), 'enregistrer-sous'),
    ligne(Download, 'Exporter', aller('exporter'), 'exporter'),
    ligne(Printer, 'Imprimer', puis(o.imprimer)),
    ligne(History, 'Versions précédentes', aller('historique'), 'historique'),
    ligne(Settings2, 'Options', aller('options'), 'options'),
    ligne(X, 'Fermer la fenêtre', () => window.close()),
  );

  const carte = (titre: string, détail: string, faire: () => void, action?: string): HTMLElement => {
    const b = el('button', 'coulisses-carte');
    b.type = 'button';
    if (action) b.dataset.action = action;
    b.append(el('span', 'coulisses-carte-titre', titre), el('span', 'coulisses-carte-détail', détail));
    b.addEventListener('click', faire);
    return b;
  };
  const grille = (...éléments: HTMLElement[]): HTMLElement => {
    const g = el('div', 'coulisses-grille');
    g.append(...éléments);
    return g;
  };

  const sections: Record<SectionDesCoulisses, () => (HTMLElement | Promise<HTMLElement>)[]> = {
    nouveau: () => [
      titre('Nouveau'),
      modèlesDe(o.app).then((liste: Modèle[]) => {
        const nouveau = (template?: string) => puis(() => o.bridge.request({ type: 'new', app: o.app, ...(template ? { template } : {}) }));
        const g = galerieDeModèles(liste, (m) => nouveau(m.id)());
        g.prepend(carteVierge(o.app, nouveau()));
        return g;
      }),
    ],
    ouvrir: () => [
      titre('Ouvrir'),
      grille(carte('Parcourir…', 'Word, Excel, PowerPoint, OpenDocument, PDF et bien d’autres', puis(() => o.bridge.request({ type: 'open' })))),
      sousTitre('Documents récents'),
      listeDesRécents(o.bridge, (r) => puis(() => o.bridge.request({ type: 'recent', path: r.path }))()),
    ],
    informations: () => {
      const { name, path, dirty, kind } = o.contrôleur.state;
      const table = el('dl', 'coulisses-infos');
      const infos: [string, string][] = [
        ['Format', KIND_INFO[kind].label],
        ['Emplacement', path ?? 'Pas encore enregistré'],
        ['État', dirty ? 'Des modifications ne sont pas enregistrées' : path ? 'Enregistré' : 'Document neuf'],
        ...o.informations(),
      ];
      for (const [nom, valeur] of infos) table.append(el('dt', undefined, nom), el('dd', undefined, valeur));
      const actions = [
        carte(o.contrôleur.state.protégé ? 'Changer ou retirer le mot de passe' : 'Protéger par mot de passe', o.contrôleur.state.protégé ? 'Ce document s’enregistre chiffré' : 'Personne ne pourra ouvrir le fichier sans lui', puis(() => void réglerMotDePasse(o.contrôleur)), 'mot-de-passe'),
        ...(o.actions ?? []).map((a) => carte(a.titre, a.détail, puis(a.faire))),
      ];
      if (path) actions.push(carte('Montrer dans le dossier', 'Ouvre le dossier du fichier', () => o.bridge.reveal(path)));
      return [titre(name), table, ...(actions.length ? [grille(...actions)] : [])];
    },
    'enregistrer-sous': () => [
      titre('Enregistrer sous'),
      texte('Choisis un format, puis un emplacement. Le document continue ensuite dans ce fichier.'),
      grille(...SAVE_KINDS[o.app].map((k) => carte(`${KIND_INFO[k].label} (.${KIND_INFO[k].extension})`, KIND_INFO[k].détail, puis(() => void o.contrôleur.saveAs([k])), `save-as-${k}`))),
    ],
    exporter: () => [
      titre('Exporter'),
      texte('Crée une copie dans un autre format ; le document ouvert ne change pas de fichier.'),
      grille(
        carte('PDF (.pdf)', 'Pour partager ou imprimer, la mise en page est figée', puis(o.exporterPdf), 'export-pdf'),
        ...[...SAVE_KINDS[o.app], ...EXPORT_KINDS[o.app]].map((k) => carte(`${KIND_INFO[k].label} (.${KIND_INFO[k].extension})`, KIND_INFO[k].détail, puis(() => o.exporter(k)), `export-${k}`)),
      ),
    ],
    historique: () => [
      titre('Versions précédentes'),
      texte('Avant chaque enregistrement, l’ancien contenu du fichier est gardé ici. Rouvrir une version ne touche pas au fichier tant que tu n’enregistres pas.'),
      (async () => {
        const chemin = o.contrôleur.state.path;
        const versions = chemin ? await o.bridge.listVersions(chemin).catch(() => []) : [];
        if (!versions.length) return texte(chemin ? 'Aucune version précédente pour le moment.' : 'Enregistre d’abord le document pour garder ses versions.');
        const liste = el('ul', 'recent-list');
        for (const v of versions) {
          const item = el('li');
          const b = el('button', 'recent-item');
          b.type = 'button';
          b.append(el('span', 'recent-name', dateLisible(v.date)), el('span', 'recent-path', tailleLisible(v.size)));
          b.addEventListener('click', puis(() => void o.contrôleur.openVersion(v.id)));
          item.append(b);
          liste.append(item);
        }
        return liste;
      })(),
    ],
    options: () => {
      const réglage = (libellé: string, détail: string, champ: HTMLElement): HTMLElement => {
        const l = el('label', 'coulisses-réglage');
        const textes = el('span');
        textes.append(el('span', 'coulisses-carte-titre', libellé), el('span', 'coulisses-carte-détail', détail));
        l.append(textes, champ);
        return l;
      };
      const interrupteur = (clé: 'rubanCompact' | 'enregistrementAuto' | 'orthographe'): HTMLInputElement => {
        const i = el('input', 'interrupteur');
        i.type = 'checkbox';
        i.setAttribute('role', 'switch');
        i.checked = préférences()[clé];
        i.addEventListener('change', () => changerPréférences({ [clé]: i.checked }));
        return i;
      };
      const auteur = el('input', 'dialog-input');
      auteur.type = 'text';
      auteur.value = préférences().auteur;
      auteur.addEventListener('change', () => changerPréférences({ auteur: auteur.value.trim() || 'Moi' }));
      return [
        titre('Options'),
        réglage('Ruban sur une ligne', 'Une barre fine d’icônes au lieu du grand ruban', interrupteur('rubanCompact')),
        réglage('Enregistrement automatique', 'Enregistre dans le fichier du document toutes les 30 secondes', interrupteur('enregistrementAuto')),
        réglage('Orthographe', 'Souligne les fautes pendant la frappe', interrupteur('orthographe')),
        réglage('Ton nom', 'Il signe tes commentaires et tes suggestions', auteur),
        grille(
          carte('Thèmes…', 'Clair, sombre, couleurs, ou ton propre thème', () => void ouvrirThèmes()),
          carte('Rechercher des mises à jour', 'Regarde si une version plus récente existe', () => o.bridge.request({ type: 'updates' })),
          carte('À propos', 'Version, licence et code source', () => o.bridge.request({ type: 'about' })),
        ),
      ];
    },
  };
  function titre(t: string): HTMLElement {
    return el('h1', 'coulisses-titre', t);
  }
  function sousTitre(t: string): HTMLElement {
    return el('h2', 'home-subtitle', t);
  }
  function texte(t: string): HTMLElement {
    return el('p', 'coulisses-texte', t);
  }

  function montrer(section: SectionDesCoulisses): void {
    for (const [id, b] of boutons) {
      b.classList.toggle('is-active', id === section);
      if (id === section) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    page.dataset.section = section;
    corps.replaceChildren(
      ...sections[section]().map((e) => {
        if (e instanceof HTMLElement) return e;
        const place = el('div', 'coulisses-attente');
        void e.then((réel) => place.replaceWith(réel)).catch(() => place.replaceWith(texte('Impossible d’afficher cette partie.')));
        return place;
      }),
    );
    corps.scrollTop = 0;
  }

  page.append(nav, corps);
  o.hôte.append(page);
  document.addEventListener('keydown', touche, true);
  montrer(départ);
  page.focus();
}

/** Icône du menu Fichier, pour les barres compactes. */
export const ICÔNE_FICHIER = FileText;
