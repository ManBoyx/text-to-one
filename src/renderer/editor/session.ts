import type { Editor, JSONContent } from '@tiptap/core';
import type { Modèle } from '../../modeles';
import type { Bridge, MenuAction, OpenedFile } from '../../shared/bridge';
import { MM_PAR_PX, nettoyerCommentaires, nettoyerPage } from '../../shared/mise-en-page';
import { nettoyerStyles } from '../../shared/styles-texte';
import { DocumentController, type Notice } from '../document-controller';
import { fr } from '../fr';
import { askText } from '../ui/dialog';
import { choisirMédia } from '../ui/media-picker';
import { ouvrirFormule } from './math-dialog';
import { créerCadre, type Cadre } from '../ui/cadre';
import { confirmerFormat } from '../ui/confirmer-format';
import { el } from '../ui/dom';
import { préférences, surPréférences } from '../ui/preferences';
import { créerZoom, zoomerÀLaMolette } from '../ui/zoom';
import { kindDExport } from '../../shared/bridge';
import { setTheme } from '../ui/theme';
import { showNotice } from '../ui/toast';
import { Frappe, Pinceau, statistiques } from './commandes-texte';
import { brancherClicDroit } from './contexte-texte';
import { ouvrirMiseEnPage, ouvrirNote } from './fenetres-texte';
import { Lecture } from './lecture';
import { ouvrirFormulaire } from '../ui/formulaire';
import { isEditorAction, runAction, type EditorUi } from './actions';
import { IMAGE_MAX_BYTES, créerÉditeur, lireEnAdresse } from './create-editor';
import { créerBarreRecherche } from './find-bar';
import { cléPages, moteurDe } from './pages';
import { créerPoignées } from './poignees';
import { créerRègle } from './regle';
import { Relecture, listerCommentaires, listerRévisions } from './relecture';
import { ongletsTexte } from './ruban-texte';
import { créerPlan, créerVoletRelecture } from './volets-texte';

export interface EditorSession {
  readonly editor: Editor;
  readonly controller: DocumentController;
  newDocument(modèle?: Modèle): void;
  openFile(fichier: OpenedFile): Promise<boolean>;
  openRecovered(id: string, nom: string, octets: Uint8Array): Promise<boolean>;
  handleMenu(action: MenuAction): Promise<void>;
  dispose(): void;
}

/** Remplace tout le contenu sans l'ajouter à l'historique « annuler » ni le compter comme une modification. */
function remplacerContenu(éditeur: Editor, doc: JSONContent): void {
  const { page, styles, commentaires, suivi } = doc.attrs ?? {};
  const noeud = éditeur.schema.nodeFromJSON({ ...doc, attrs: {} });
  noeud.check(); // lève une erreur si le document ne respecte pas le schéma
  const tr = éditeur.state.tr
    .replaceWith(0, éditeur.state.doc.content.size, noeud.content)
    .setDocAttribute('page', page ? nettoyerPage(page) : null)
    .setDocAttribute('styles', nettoyerStyles(styles))
    .setDocAttribute('commentaires', nettoyerCommentaires(commentaires))
    .setDocAttribute('suivi', suivi === true)
    .setMeta('addToHistory', false)
    .setMeta('preventUpdate', true);
  éditeur.view.dispatch(tr);
}

function choisirImage(notify: (notice: Notice) => void): Promise<string | null> {
  return new Promise((résoudre) => {
    const champ = document.createElement('input');
    champ.type = 'file';
    champ.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp';
    champ.hidden = true;
    const finir = (valeur: string | null) => {
      champ.remove();
      résoudre(valeur);
    };
    champ.addEventListener('change', async () => {
      const fichier = champ.files?.[0];
      if (!fichier) return finir(null);
      if (fichier.size > IMAGE_MAX_BYTES) {
        notify({ kind: 'error', text: fr.notice.imageTooBig });
        return finir(null);
      }
      finir(await lireEnAdresse(fichier));
    });
    champ.addEventListener('cancel', () => finir(null));
    document.body.append(champ);
    champ.click();
  });
}

/** Le document tel qu'il part dans un fichier : les sommaires emportent leurs entrées, pour les logiciels qui ne les calculent pas. */
function documentComplet(éditeur: Editor): JSONContent {
  const doc = éditeur.getJSON();
  const moteur = moteurDe(éditeur);
  let calculé = false;
  const visiter = (n: JSONContent): void => {
    if (n.type === 'sommaire') {
      if (!calculé) moteur.calculer();
      calculé = true;
      const décalage = moteur.page.premierNumero - 1;
      n.attrs = { ...n.attrs, entrees: moteur.titres(Number(n.attrs?.niveaux) || 3).map((t) => ({ titre: t.texte, niveau: t.niveau, page: t.page + décalage })) };
    } else n.content?.forEach(visiter);
  };
  visiter(doc);
  return doc;
}

export function créerSession(hôte: HTMLElement, bridge: Bridge, options: { id?: string } = {}): EditorSession {
  hôte.replaceChildren();
  const notify = (notice: Notice) => showNotice(notice);

  const racine = el('div', 'editor-view');
  const plan = el('div', 'plan-de-travail');
  const colonne = el('div', 'colonne-document');
  const espace = el('div', 'workspace');
  const feuille = el('div', 'sheet');
  const zoneÉditeur = el('div', 'sheet-content');
  feuille.append(zoneÉditeur);
  espace.append(feuille);

  let modifierFormule: (position: number) => void = () => {};
  let surPages: () => void = () => {};
  const éditeur = créerÉditeur(zoneÉditeur, {
    notify,
    surFormule: (position) => modifierFormule(position),
    feuille,
    pages: {
      titre: () => racine.dataset.name ?? '',
      surPages: () => surPages(),
      modifierBande: () => void ouvrirMiseEnPage(éditeur, 'En-tête et pied'),
      modifierNote: (pos) => void ouvrirNote(éditeur, pos),
    },
    extensions: [Relecture, Frappe],
  });
  const moteur = moteurDe(éditeur);
  const recherche = créerBarreRecherche(éditeur);
  const voletPlan = créerPlan(éditeur);
  const voletRelecture = créerVoletRelecture(éditeur);
  const règle = créerRègle(éditeur, feuille);
  const poignées = créerPoignées(éditeur, feuille);
  colonne.append(règle.element, espace);
  plan.append(voletPlan.element, colonne, voletRelecture.element);
  espace.addEventListener('scroll', () => règle.actualiser(), { passive: true });
  // Un volet qui s'ouvre, une fenêtre redimensionnée : la règle suit la feuille.
  const observateur = new ResizeObserver(() => { règle.actualiser(); poignées.actualiser(); });
  observateur.observe(espace);

  // Barre d'état : page, compteurs et zoom
  const barreÉtat = el('div', 'statusbar');
  const gauche = el('div', 'status-gauche');
  const pageCourante = el('span', 'status-page');
  const compteur = el('span', 'status-count');
  const étatSuivi = el('button', 'status-suivi', 'Suivi des modifications activé');
  étatSuivi.type = 'button';
  étatSuivi.title = 'Cliquer pour arrêter le suivi';
  étatSuivi.addEventListener('click', () => éditeur.chain().focus().basculerSuivi().run());
  gauche.append(pageCourante, compteur, étatSuivi);
  const zoom = créerZoom({
    min: 25,
    max: 400,
    appliquer: (pourcent) => {
      feuille.style.setProperty('--zoom', String(pourcent / 100));
      moteur.zoom = pourcent / 100;
      moteur.demander();
      règle.actualiser();
    },
  });
  barreÉtat.append(gauche, zoom.element);
  zoomerÀLaMolette(espace, () => zoom);

  const PX = 1 / MM_PAR_PX;
  /** Le zoom qui montre toute la largeur de la page, ou la page entière. */
  const ajusterZoom = (quoi: 'largeur' | 'page') => {
    const { largeur, hauteur } = moteur.page;
    const l = (espace.clientWidth - 40) / (largeur * PX);
    const h = (espace.clientHeight - 48) / (hauteur * PX);
    zoom.changer({ exact: Math.floor((quoi === 'largeur' ? l : Math.min(l, h)) * 100) });
  };

  const majCompteur = () => {
    const stockage = éditeur.storage.characterCount as { words(): number; characters(): number };
    compteur.textContent = `${fr.status.words(stockage.words())} · ${fr.status.chars(stockage.characters())}`;
  };
  surPages = () => {
    pageCourante.hidden = !moteur.actif;
    pageCourante.textContent = `Page ${moteur.pageDe(éditeur.state.selection.head)} sur ${moteur.nombre}`;
    voletPlan.actualiser();
    règle.actualiser();
    poignées.actualiser();
  };

  let enImpression: { zoom: number; web: boolean } | null = null;
  const basculerVue = (web: boolean) => {
    racine.classList.toggle('vue-web', web);
    éditeur.view.dispatch(éditeur.state.tr.setMeta(cléPages, { actif: !web }).setMeta('addToHistory', false));
    moteur.calculer();
  };
  /** Les pages imprimées sont celles de l'écran à 100 % : on s'y met juste avant, et on revient ensuite. */
  const avantImpression = () => {
    if (enImpression) return;
    recherche.clear(); // les surlignages de recherche ne doivent pas se retrouver sur le papier
    enImpression = { zoom: zoom.valeur, web: !moteur.actif };
    if (enImpression.web) basculerVue(false);
    if (zoom.valeur !== 100) zoom.changer('reset');
    moteur.calculer();
  };
  const aprèsImpression = () => {
    if (!enImpression) return;
    const { zoom: z, web } = enImpression;
    enImpression = null;
    if (web) basculerVue(true);
    if (z !== 100) zoom.changer({ exact: z });
    moteur.demander();
  };
  window.addEventListener('beforeprint', avantImpression);
  window.addEventListener('afterprint', aprèsImpression);

  const ui: EditorUi = {
    askText: (o) => askText({ ...o, confirm: fr.dialog.ok, cancel: fr.dialog.cancel }),
    pickImage: () => choisirImage(notify),
    openFind: (remplacer) => recherche.open(remplacer),
    zoom: (changement) => zoom.changer(changement),
    setTheme,
    notify,
    askMath: ouvrirFormule,
    toggleFocus: () => basculerConcentration(),
    pickMedia: () => choisirMédia(notify),
    print: () => {
      recherche.clear();
      bridge.print();
    },
  };
  // Un double-clic sur une formule la sélectionne et rouvre la fenêtre de saisie.
  modifierFormule = (position) => {
    éditeur.chain().focus().setNodeSelection(position).run();
    void runAction('insert:math', éditeur, ui);
  };

  const commenter = async () => {
    const { from, to } = éditeur.state.selection;
    const r = await ouvrirFormulaire({ titre: 'Nouveau commentaire', champs: [{ id: 'texte', libellé: 'Commentaire', type: 'zone', valeur: '', lignes: 3 }], valider: 'Commenter' });
    const texte = String(r?.valeurs.texte ?? '').trim();
    if (!texte) return;
    if (éditeur.chain().focus().setTextSelection({ from, to }).ajouterCommentaire(texte).run()) voletRelecture.ouvrir();
    else notify({ kind: 'info', text: "Sélectionne d'abord le texte à commenter." });
  };

  // Mode concentration : plus que la feuille ; Échap ou le bouton flottant en sortent.
  const sortieConcentration = el('button', 'focus-exit', fr.editor.focusExit);
  sortieConcentration.type = 'button';
  sortieConcentration.addEventListener('click', () => basculerConcentration());
  function basculerConcentration(): void {
    const actif = racine.classList.toggle('is-focus');
    sortieConcentration.hidden = !actif;
    éditeur.commands.focus();
  }
  sortieConcentration.hidden = true;

  let cadre: Cadre | null = null;
  const contrôleur = new DocumentController<JSONContent>({
    bridge,
    getDoc: () => documentComplet(éditeur),
    setDoc: (doc) => remplacerContenu(éditeur, doc),
    notify,
    confirmerFormat,
    newId: options.id ? () => options.id as string : undefined,
    onState: (état) => {
      const renommé = racine.dataset.name !== état.name;
      racine.dataset.dirty = String(état.dirty);
      racine.dataset.name = état.name;
      if (renommé) moteur.demander(); // le titre peut être dans l'en-tête
      cadre?.montrer(état);
    },
  });
  const exporterPdf = async () => {
    avantImpression();
    try {
      await contrôleur.exportPdf();
    } finally {
      aprèsImpression();
    }
  };
  const pinceau = new Pinceau(éditeur, (actif) => {
    racine.classList.toggle('avec-pinceau', actif);
    cadre?.refresh();
  });
  const lecture = new Lecture(éditeur, notify, () => cadre?.refresh());
  const barre = créerCadre({
    app: 'text',
    bridge,
    hôte,
    contrôleur,
    étiquette: fr.editor.toolbar,
    onglets: ongletsTexte(éditeur, ui, {
      pinceau,
      commenter: () => void commenter(),
      plan: voletPlan,
      relecture: voletRelecture,
      vue: { get web() { return !moteur.actif; }, basculer: () => basculerVue(moteur.actif) },
      lecture,
      ajusterZoom,
    }),
    annuler: { possible: () => éditeur.can().undo(), faire: () => void runAction('edit:undo', éditeur, ui) },
    rétablir: { possible: () => éditeur.can().redo(), faire: () => void runAction('edit:redo', éditeur, ui) },
    imprimer: ui.print,
    exporterPdf: () => void exporterPdf(),
    informations: () => {
      const s = statistiques(éditeur, moteur.nombre);
      const nombre = (n: number) => n.toLocaleString('fr-FR');
      return [['Pages', nombre(s.pages)], ['Mots', nombre(s.mots)], ['Signes', nombre(s.signes)], ['Temps de lecture', `environ ${s.minutes} min`]];
    },
    focaliser: () => éditeur.commands.focus(),
  });
  cadre = barre;
  brancherClicDroit(éditeur, zoneÉditeur, bridge, ui, () => void commenter());
  // Un double-clic sur le pinceau le garde en main pour plusieurs endroits.
  barre.element.querySelector('[data-action="format:painter"]')?.addEventListener('dblclick', () => pinceau.prendre(true));

  éditeur.on('transaction', () => {
    barre.refresh();
    étatSuivi.hidden = éditeur.state.doc.attrs.suivi !== true;
  });
  éditeur.on('selectionUpdate', () => {
    voletRelecture.actualiser();
    poignées.actualiser();
  });
  étatSuivi.hidden = true;
  const appliquerPréférences = () => {
    éditeur.view.dom.setAttribute('spellcheck', String(préférences().orthographe));
    règle.element.hidden = !préférences().regle;
    règle.actualiser();
    barre.refresh();
  };
  const désabonner = surPréférences(appliquerPréférences);

  racine.append(barre.element, recherche.element, plan, barreÉtat, sortieConcentration);
  hôte.append(racine);
  appliquerPréférences();

  racine.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (pinceau.actif) pinceau.poser();
      else if (lecture.active) lecture.arrêter();
      else if (racine.classList.contains('is-focus') && !recherche.element.contains(e.target as Node)) basculerConcentration();
    } else if (mod && e.altKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      void commenter();
    } else if (mod && e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      void ouvrirNote(éditeur, null);
    }
  });

  éditeur.on('update', () => {
    contrôleur.markDirty();
    majCompteur();
    voletRelecture.actualiser();
  });
  // Après le geste, pas pendant : la sélection doit être finie pour recevoir la mise en forme.
  zoneÉditeur.addEventListener('mouseup', () => { if (pinceau.actif) setTimeout(() => pinceau.appliquer()); });
  zoneÉditeur.addEventListener('click', (événement) => {
    const cible = événement.target as HTMLElement;
    const commentaire = cible.closest<HTMLElement>('.commentaire[data-commentaire]');
    if (commentaire && événement.button === 0) {
      voletRelecture.ouvrir();
      éditeur.commands.choisirCommentaire(commentaire.dataset.commentaire!);
      voletRelecture.actualiser();
    }
    // Un clic sur un lien ne quitte jamais la fenêtre : Ctrl + clic l'ouvre dans le navigateur du système.
    const lien = cible.closest('a[href]');
    if (!lien) return;
    événement.preventDefault();
    if (événement.ctrlKey || événement.metaKey) bridge.openExternal((lien as HTMLAnchorElement).href);
  });
  zoneÉditeur.addEventListener('dblclick', (événement) => {
    const cible = événement.target as HTMLElement;
    if (cible.closest('sup.note')) void ouvrirNote(éditeur, éditeur.state.selection.from);
  });
  // Un clic sous la dernière ligne, ou dans le gris à côté de la page, garde le clavier dans le document.
  espace.addEventListener('mousedown', (e) => {
    if (e.target !== espace) return;
    const r = espace.getBoundingClientRect();
    if (e.clientX > r.left + espace.clientWidth || e.clientY > r.top + espace.clientHeight) return; // la barre de défilement
    e.preventDefault();
    éditeur.view.focus();
  });

  const rafraîchir = () => {
    majCompteur();
    moteur.calculer();
    barre.refresh();
    // Une page plus large que la fenêtre s'affiche tout de suite en entier.
    if (moteur.page.largeur * PX * (zoom.valeur / 100) > espace.clientWidth && espace.clientWidth > 200) ajusterZoom('largeur');
    if (listerCommentaires(éditeur.state.doc).some((c) => !c.resolu) || listerRévisions(éditeur.state.doc).length) voletRelecture.ouvrir();
    voletRelecture.actualiser();
    éditeur.commands.focus('start');
  };
  rafraîchir();
  contrôleur.startAutosave();

  return {
    editor: éditeur,
    controller: contrôleur,
    newDocument(modèle) {
      if (modèle) contrôleur.openTemplate(modèle);
      rafraîchir();
    },
    async openFile(fichier) {
      const ouvert = await contrôleur.open(fichier);
      rafraîchir();
      return ouvert;
    },
    async openRecovered(_id, nom, octets) {
      const ouvert = await contrôleur.openRecovered(nom, octets);
      rafraîchir();
      return ouvert;
    },
    async handleMenu(action) {
      switch (action) {
        case 'file:save':
          await contrôleur.save();
          break;
        case 'file:save-as':
          await contrôleur.saveAs();
          break;
        case 'file:export-pdf':
          await exporterPdf();
          break;
        case 'app:save-and-close':
          if (await contrôleur.save()) bridge.closeWindow();
          break;
        default: {
          const kind = kindDExport(action);
          if (kind) await contrôleur.exportAs(kind);
          else if (isEditorAction(action)) await runAction(action, éditeur, ui);
        }
      }
    },
    dispose() {
      window.removeEventListener('beforeprint', avantImpression);
      window.removeEventListener('afterprint', aprèsImpression);
      lecture.arrêter();
      observateur.disconnect();
      désabonner();
      barre.dispose();
      contrôleur.dispose();
      éditeur.destroy();
    },
  };
}
