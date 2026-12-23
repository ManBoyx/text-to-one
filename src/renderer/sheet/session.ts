import { SheetEngine, formatNumber } from '../../formats/sheet/engine';
import { sheetCodec } from '../../formats/sheet';
import { MAX_MEDIA, parseAddress, type SheetDoc } from '../../formats/sheet/model';
import { créerLecteur } from '../../shared/media';
import { choisirMédia } from '../ui/media-picker';
import { kindDExport, type Bridge, type MenuAction, type OpenedFile } from '../../shared/bridge';
import type { Modèle } from '../../modeles';
import type { AppSession } from '../app-session';
import { DocumentController, type Notice } from '../document-controller';
import { fr } from '../fr';
import { créerCadre, type Cadre } from '../ui/cadre';
import { confirmerFormat } from '../ui/confirmer-format';
import { el } from '../ui/dom';
import { showNotice } from '../ui/toast';
import { Grille } from './grid';
import { ongletsTableur } from './ruban-tableur';

export interface SessionTableur extends AppSession {
  readonly moteur: SheetEngine;
  readonly grille: Grille;
  readonly controller: DocumentController<SheetDoc>;
}

export function créerSessionTableur(hôte: HTMLElement, bridge: Bridge, options: { id?: string } = {}): SessionTableur {
  hôte.replaceChildren();
  const notify = (notice: Notice) => showNotice(notice);
  const racine = el('div', 'sheet-app');
  const moteur = new SheetEngine();

  let cadre: Cadre | null = null;

  // La grille et ses rappels sont définis plus bas ; les boutons n'agissent qu'après la construction.
  // eslint-disable-next-line prefer-const
  let grille: Grille;
  const contrôleur = new DocumentController<SheetDoc>({
    bridge,
    codec: sheetCodec,
    getDoc: () => moteur.toDoc(),
    setDoc: (doc) => {
      moteur.reset(doc);
      grille.select({ r: 0, c: 0 });
      grille.actualiser();
    },
    notify,
    confirmerFormat,
    newId: options.id ? () => options.id as string : undefined,
    onState: (état) => {
      racine.dataset.dirty = String(état.dirty);
      racine.dataset.name = état.name;
      cadre?.montrer(état);
    },
  });

  // ----- Barre de formule
  const barreFormule = el('div', 'sh-formula');
  const nom = el('input', 'sh-name');
  nom.type = 'text';
  nom.setAttribute('aria-label', fr.sheet.nameBox);
  nom.spellcheck = false;
  const entrée = el('input', 'sh-input');
  entrée.type = 'text';
  entrée.setAttribute('aria-label', fr.sheet.formulaInput);
  entrée.spellcheck = false;
  barreFormule.append(nom, el('span', 'sh-fx', 'fx'), entrée);

  // ----- État
  const barreÉtat = el('div', 'statusbar');
  const stats = el('span', 'status-count', fr.sheet.ready);
  const taille = el('span', 'sh-size');
  barreÉtat.append(stats, taille);

  const actualiserTout = () => {
    const z = grille.range();
    const seule = z.r1 === z.r2 && z.c1 === z.c2;
    const { count, sum, average } = moteur.stats(z);
    stats.textContent = seule || count === 0 ? fr.sheet.ready : fr.sheet.stats(count, formatNumber(sum, 'general'), formatNumber(average, 'general'));
    taille.textContent = `${moteur.rows} × ${moteur.cols}`;
    cadre?.refresh();
  };

  grille = new Grille(moteur, {
    onChange: () => {
      moteur.commit();
      contrôleur.markDirty();
      grille.element.dispatchEvent(new CustomEvent('tto-change'));
      entrée.value = moteur.raw(grille.active.r, grille.active.c);
      actualiserTout();
    },
    onSelection: () => {
      if (lecteurOuvert && grille.nomDeLaSélection() !== cellulesDuLecteur) fermerLecteur(); // le lecteur suit sa cellule
      nom.value = grille.nomDeLaSélection();
      entrée.value = moteur.raw(grille.active.r, grille.active.c);
      actualiserTout();
    },
    onEditInput: (valeur) => {
      entrée.value = valeur ?? moteur.raw(grille.active.r, grille.active.c);
    },
    onMedia: () => ouvrirLecteur(),
  });

  // ----- Lecteur de son et de vidéo d'une cellule
  let lecteurOuvert: HTMLElement | null = null;
  let cellulesDuLecteur = '';
  const fermerLecteur = () => {
    lecteurOuvert?.remove(); // retirer un lecteur de la page interrompt aussi la lecture
    lecteurOuvert = null;
  };
  function ouvrirLecteur(): void {
    const média = grille.médiaActif();
    if (!média) return;
    fermerLecteur();
    cellulesDuLecteur = grille.nomDeLaSélection();
    const boîte = el('div', 'sh-player');
    boîte.setAttribute('role', 'dialog');
    boîte.setAttribute('aria-label', `${fr.sheet.media.player} ${cellulesDuLecteur}`);
    const titre = el('div', 'sh-player-title', `${cellulesDuLecteur} — ${média.title}`);
    const lecteur = créerLecteur(média.src, média.title);
    lecteur.classList.add('sh-player-media');
    const actions = el('div', 'sh-player-actions');
    const remplacer = el('button', 'btn', fr.sheet.media.replace);
    remplacer.type = 'button';
    remplacer.addEventListener('click', () => void gérerMenu('sheet:insert-media', true));
    const retirer = el('button', 'btn', fr.sheet.media.remove);
    retirer.type = 'button';
    retirer.addEventListener('click', () => {
      fermerLecteur();
      grille.définirMédia(null);
      grille.focaliser();
    });
    const fermer = el('button', 'btn btn-primary', fr.sheet.media.close);
    fermer.type = 'button';
    fermer.addEventListener('click', () => {
      fermerLecteur();
      grille.focaliser();
    });
    boîte.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') fermer.click();
    });
    actions.append(remplacer, retirer, fermer);
    boîte.append(titre, lecteur, actions);
    racine.append(boîte);
    lecteurOuvert = boîte;
    fermer.focus();
  }

  const imprimer = () => bridge.print();
  const barre = créerCadre({
    app: 'sheet',
    bridge,
    hôte,
    contrôleur,
    étiquette: fr.sheet.toolbar.label,
    onglets: ongletsTableur(() => grille, (action) => void gérerMenu(action)),
    annuler: { possible: () => moteur.canUndo(), faire: () => void gérerMenu('edit:undo') },
    rétablir: { possible: () => moteur.canRedo(), faire: () => void gérerMenu('edit:redo') },
    imprimer,
    exporterPdf: () => void contrôleur.exportPdf(),
    informations: () => [['Taille', `${moteur.rows} lignes × ${moteur.cols} colonnes`]],
    focaliser: () => grille.focaliser(),
  });
  cadre = barre;

  // Barre de formule : validation et saut vers une adresse
  entrée.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      grille.définirContenu(entrée.value);
      grille.focaliser();
    } else if (e.key === 'Escape') {
      entrée.value = moteur.raw(grille.active.r, grille.active.c);
      grille.focaliser();
    }
  });
  nom.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const a = parseAddress(nom.value);
      if (a) grille.select(a);
      else nom.value = grille.nomDeLaSélection();
      grille.focaliser();
    }
  });

  racine.append(barre.element, barreFormule, grille.element, barreÉtat);
  hôte.append(racine);
  grille.select({ r: 0, c: 0 }); // montre A1 dans la barre de formule
  contrôleur.startAutosave();
  grille.focaliser();

  async function gérerMenu(action: MenuAction, remplacer = false): Promise<void> {
    switch (action) {
      case 'sheet:insert-media': {
        // Sur une cellule qui a déjà un son ou une vidéo, le bouton ouvre le lecteur.
        if (grille.médiaActif() && !remplacer) return ouvrirLecteur();
        if (!grille.médiaActif() && moteur.nombreDeMédias >= MAX_MEDIA) {
          notify({ kind: 'error', text: fr.sheet.media.tooMany(MAX_MEDIA) });
          return;
        }
        const média = await choisirMédia(notify);
        if (!média) return;
        fermerLecteur();
        grille.définirMédia({ kind: média.genre, title: média.title, src: média.src });
        grille.focaliser();
        break;
      }
      case 'file:save':
        await contrôleur.save();
        break;
      case 'file:save-as':
        await contrôleur.saveAs();
        break;
      case 'app:save-and-close':
        if (await contrôleur.save()) bridge.closeWindow();
        break;
      case 'edit:undo':
        grille.annuler();
        break;
      case 'edit:redo':
        grille.rétablir();
        break;
      case 'format:bold':
        grille.basculerGras();
        break;
      case 'format:italic':
        grille.basculerItalique();
        break;
      case 'format:align-left':
        grille.aligner('left');
        break;
      case 'format:align-center':
        grille.aligner('center');
        break;
      case 'format:align-right':
        grille.aligner('right');
        break;
      case 'sheet:insert-row':
        grille.insérerLigne();
        break;
      case 'sheet:insert-col':
        grille.insérerColonne();
        break;
      case 'sheet:delete-row':
        grille.supprimerLigne();
        break;
      case 'sheet:delete-col':
        grille.supprimerColonne();
        break;
      case 'sheet:clear':
        grille.effacer();
        break;
      case 'sheet:format-general':
        grille.formater('general');
        break;
      case 'sheet:format-int':
        grille.formater('int');
        break;
      case 'sheet:format-dec2':
        grille.formater('dec2');
        break;
      case 'sheet:format-percent':
        grille.formater('percent');
        break;
      case 'sheet:format-eur':
        grille.formater('eur');
        break;
      default: {
        const kind = kindDExport(action);
        if (!kind) break;
        await contrôleur.exportAs(kind);
        if (moteur.nombreDeMédias) notify({ kind: 'warning', text: fr.sheet.media.notExported });
      }
    }
  }

  return {
    moteur,
    grille,
    controller: contrôleur,
    newDocument(modèle?: Modèle) {
      if (modèle) contrôleur.openTemplate(modèle);
      grille.focaliser();
    },
    async openFile(fichier: OpenedFile) {
      const ouvert = await contrôleur.open(fichier);
      grille.focaliser();
      return ouvert;
    },
    async openRecovered(_id: string, nomDuDocument: string, octets: Uint8Array) {
      const ouvert = await contrôleur.openRecovered(nomDuDocument, octets);
      grille.focaliser();
      return ouvert;
    },
    handleMenu: gérerMenu,
    dispose: () => {
      fermerLecteur();
      barre.dispose();
      contrôleur.dispose();
    },
  };
}
