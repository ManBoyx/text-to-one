import { slidesCodec } from '../../formats/slides';
import { Historique, aDuTexte, cloner, forme, nouvelleDiapo, présentationParDéfaut, zoneDeTexte, SLIDE_H, SLIDE_W, type Layout, type SlidesDoc, type TextStyle } from '../../formats/slides/model';
import { kindDExport, type Bridge, type MenuAction, type OpenedFile } from '../../shared/bridge';
import type { Modèle } from '../../modeles';
import type { AppSession } from '../app-session';
import { choisirMédia } from '../ui/media-picker';
import { DocumentController, type Notice } from '../document-controller';
import { IMAGE_MAX_BYTES, lireEnAdresse } from '../editor/create-editor';
import { fr } from '../fr';
import { créerCadre, type Cadre } from '../ui/cadre';
import { confirmerFormat } from '../ui/confirmer-format';
import { el } from '../ui/dom';
import { showNotice } from '../ui/toast';
import { miniature, rendreDiapo } from './render';
import { ongletsPrésentation } from './ruban-presentations';
import { Scène } from './scene';

const LARGEUR_MINIATURE = 168;

export interface SessionPrésentation extends AppSession {
  readonly controller: DocumentController<SlidesDoc>;
  readonly scène: Scène;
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

function tailleNaturelle(adresse: string): Promise<{ w: number; h: number }> {
  return new Promise((résoudre) => {
    const image = new Image();
    image.onload = () => résoudre({ w: image.naturalWidth || 300, h: image.naturalHeight || 200 });
    image.onerror = () => résoudre({ w: 300, h: 200 });
    image.src = adresse;
  });
}

export function créerSessionPrésentation(hôte: HTMLElement, bridge: Bridge, options: { id?: string } = {}): SessionPrésentation {
  hôte.replaceChildren();
  const notify = (notice: Notice) => showNotice(notice);
  const racine = el('div', 'slides-app');
  const impression = el('div', 'print-slides');
  let cadre: Cadre | null = null;
  let disposition: Layout = 'content';
  let doc: SlidesDoc = présentationParDéfaut();
  let courante = 0;
  const historique = new Historique<SlidesDoc>(doc);
  const diapo = () => doc.slides[courante];

  const contrôleur = new DocumentController<SlidesDoc>({
    bridge,
    codec: slidesCodec,
    getDoc: () => doc,
    setDoc: (nouveau) => {
      doc = nouveau;
      courante = 0;
      historique.reset(doc);
      rafraîchir();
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

  const scène = new Scène({
    onChange: () => valider(),
    onSelect: () => actualiserOutils(),
  });

  // ----- Volet des miniatures
  const panneau = el('div', 'sl-panel');
  panneau.setAttribute('role', 'listbox');
  panneau.setAttribute('aria-label', fr.slides.panel);
  const dessinerMiniatures = () => {
    panneau.replaceChildren(
      ...doc.slides.map((d, i) => {
        const b = el('button', `thumb${i === courante ? ' is-current' : ''}`);
        b.type = 'button';
        b.dataset.index = String(i);
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', String(i === courante));
        b.setAttribute('aria-label', fr.slides.thumb(i + 1));
        b.append(miniature(d, LARGEUR_MINIATURE), el('span', 'thumb-number', String(i + 1)));
        b.addEventListener('click', () => aller(i));
        return b;
      }),
    );
  };

  // ----- Barre d'état
  const barreÉtat = el('div', 'statusbar');
  const statut = el('span', 'status-count');
  barreÉtat.append(statut);

  // ----- Enchaînement des changements
  const rafraîchir = () => {
    courante = Math.max(0, Math.min(courante, doc.slides.length - 1));
    scène.afficher(diapo());
    dessinerMiniatures();
    actualiserOutils();
  };
  /** Une action de l'utilisateur est terminée : historique, marque « modifié », miniatures. */
  const valider = () => {
    historique.commit(doc);
    contrôleur.markDirty();
    dessinerMiniatures();
    actualiserOutils();
  };
  const aller = (i: number) => {
    if (i < 0 || i >= doc.slides.length || i === courante) return;
    courante = i;
    rafraîchir();
  };
  const restaurer = (précédent: SlidesDoc | null) => {
    if (!précédent) return;
    doc = précédent;
    rafraîchir();
    contrôleur.markDirty();
  };

  // ----- En-tête et ruban
  const objet = () => scène.objetSélectionné();
  const style = (): TextStyle | null => {
    const o = objet();
    return o && aDuTexte(o) ? o.style : null;
  };
  const styliser = (patch: Partial<TextStyle>) =>
    scène.modifier((o) => {
      if (aDuTexte(o)) Object.assign(o.style, patch);
    });
  const barre = créerCadre({
    app: 'slides',
    bridge,
    hôte,
    contrôleur,
    étiquette: fr.slides.label,
    onglets: ongletsPrésentation({
      objet,
      styliser(patch) {
        styliser(patch);
        scène.element.focus();
      },
      modifier: (f) => scène.modifier(f),
      fond: () => diapo().background,
      changerFond(couleur) {
        diapo().background = couleur;
        scène.dessiner();
        valider();
      },
      disposition: () => disposition,
      choisirDisposition: (l) => {
        disposition = l;
      },
      rang: () => ({ courante, total: doc.slides.length }),
      faire: (action) => void gérerMenu(action),
    }),
    annuler: { possible: () => historique.canUndo(), faire: () => void gérerMenu('edit:undo') },
    rétablir: { possible: () => historique.canRedo(), faire: () => void gérerMenu('edit:redo') },
    imprimer: () => void gérerMenu('file:print'),
    exporterPdf: () => void gérerMenu('file:export-pdf'),
    informations: () => [['Diapositives', String(doc.slides.length)]],
    focaliser: () => scène.element.focus(),
  });
  cadre = barre;

  function actualiserOutils(): void {
    cadre?.refresh();
    statut.textContent = fr.slides.status(courante + 1, doc.slides.length, diapo().objects.length);
  }

  // ----- Mode présentation
  function présenter(départ = courante): void {
    let i = départ;
    const surcouche = el('div', 'present');
    surcouche.tabIndex = -1;
    surcouche.setAttribute('role', 'dialog');
    surcouche.setAttribute('aria-label', fr.slides.present.label);
    const zone = el('div', 'present-stage');
    const compteur = el('div', 'present-count');
    const aide = el('div', 'present-hint', fr.slides.present.hint);
    surcouche.append(zone, compteur, aide);
    let plein = false;
    // Changer la taille de la fenêtre ne redessine pas la diapositive : un son ou une vidéo en cours ne doit pas repartir de zéro.
    const ajuster = () => {
      const échelle = Math.min(window.innerWidth / SLIDE_W, window.innerHeight / SLIDE_H);
      const rendu = zone.firstElementChild as HTMLElement | null;
      if (rendu) rendu.style.transform = `scale(${échelle})`;
      zone.style.width = `${SLIDE_W * échelle}px`;
      zone.style.height = `${SLIDE_H * échelle}px`;
    };
    const afficher = () => {
      zone.replaceChildren(rendreDiapo(doc.slides[i], 'présentation'));
      ajuster();
      compteur.textContent = fr.slides.present.position(i + 1, doc.slides.length);
    };
    const quitter = () => {
      window.removeEventListener('resize', ajuster);
      document.removeEventListener('fullscreenchange', surChangementDePleinÉcran);
      surcouche.remove();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      scène.element.focus();
    };
    const suivante = () => (i < doc.slides.length - 1 ? (i++, afficher()) : quitter());
    const précédente = () => {
      if (i > 0) {
        i--;
        afficher();
      }
    };
    // On ne sait qu'on est en plein écran qu'en voyant NOTRE élément le devenir : un événement de sortie venu
    // d'une présentation précédente, juste quittée, ne doit pas fermer celle-ci.
    function surChangementDePleinÉcran(): void {
      if (document.fullscreenElement === surcouche) {
        plein = true;
        return;
      }
      if (!plein) return;
      // Le navigateur enchaîne parfois une sortie et une entrée : on confirme l'état une fois qu'il s'est stabilisé.
      setTimeout(() => {
        if (surcouche.isConnected && document.fullscreenElement !== surcouche) quitter();
      }, 150);
    }
    surcouche.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // Les touches d'un lecteur (espace, flèches) sont à lui ; seule Échap quitte toujours la présentation.
      if ((e.target as HTMLElement).closest('audio, video') && e.key !== 'Escape') return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) suivante();
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) précédente();
      else if (e.key === 'Home') {
        i = 0;
        afficher();
      } else if (e.key === 'End') {
        i = doc.slides.length - 1;
        afficher();
      } else if (e.key === 'Escape') quitter();
      else return;
      e.preventDefault();
    });
    surcouche.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('audio, video')) return; // un clic sur un lecteur ne change pas de diapositive
      suivante();
    });
    window.addEventListener('resize', ajuster);
    document.addEventListener('fullscreenchange', surChangementDePleinÉcran);
    document.body.append(surcouche);
    afficher();
    surcouche.focus();
    surcouche.requestFullscreen?.().catch(() => undefined);
  }

  // ----- Actions
  async function insérerImage(): Promise<void> {
    const adresse = await choisirImage(notify);
    if (!adresse) return;
    const { w, h } = await tailleNaturelle(adresse);
    const réduction = Math.min(1, 560 / w, 380 / h);
    const largeur = Math.round(w * réduction);
    const hauteur = Math.round(h * réduction);
    scène.ajouter({ id: cloner(zoneDeTexte(0, 0, 1, 1, '')).id, type: 'image', x: Math.round((SLIDE_W - largeur) / 2), y: Math.round((SLIDE_H - hauteur) / 2), w: largeur, h: hauteur, src: adresse, alt: '' });
  }

  async function insérerMédia(): Promise<void> {
    const média = await choisirMédia(notify);
    if (!média) return;
    const vidéo = média.genre === 'video';
    const largeur = vidéo ? 560 : 420;
    const hauteur = vidéo ? 315 : 90;
    scène.ajouter({ id: cloner(zoneDeTexte(0, 0, 1, 1, '')).id, type: 'media', kind: média.genre, x: Math.round((SLIDE_W - largeur) / 2), y: Math.round((SLIDE_H - hauteur) / 2), w: largeur, h: hauteur, src: média.src, title: média.title });
  }

  async function gérerMenu(action: MenuAction): Promise<void> {
    switch (action) {
      case 'file:save':
        await contrôleur.save();
        break;
      case 'file:save-as':
        await contrôleur.saveAs();
        break;
      case 'file:print':
      case 'file:export-pdf': {
        // Chaque diapositive devient une page : le conteneur n'existe à l'écran que pour l'impression.
        impression.replaceChildren(
          ...doc.slides.map((d) => {
            const page = el('div', 'print-slide');
            page.append(rendreDiapo(d));
            return page;
          }),
        );
        await Promise.all([...impression.querySelectorAll('img')].map((image) => image.decode().catch(() => undefined)));
        if (action === 'file:print') {
          bridge.print();
          break; // les pages restent en place : la boîte d'impression les lit après ce retour
        }
        await contrôleur.exportPdf();
        impression.replaceChildren();
        break;
      }
      case 'app:save-and-close':
        if (await contrôleur.save()) bridge.closeWindow();
        break;
      case 'edit:undo':
        scène.terminerSaisie();
        restaurer(historique.undo());
        break;
      case 'edit:redo':
        restaurer(historique.redo());
        break;
      case 'format:bold':
        styliser({ bold: !style()?.bold });
        break;
      case 'format:italic':
        styliser({ italic: !style()?.italic });
        break;
      case 'format:underline':
        styliser({ underline: !style()?.underline });
        break;
      case 'format:align-left':
        styliser({ align: 'left' });
        break;
      case 'format:align-center':
        styliser({ align: 'center' });
        break;
      case 'format:align-right':
        styliser({ align: 'right' });
        break;
      case 'slides:new-slide':
        doc.slides.splice(courante + 1, 0, nouvelleDiapo(disposition));
        courante++;
        rafraîchir();
        valider();
        break;
      case 'slides:duplicate-slide':
        doc.slides.splice(courante + 1, 0, cloner(diapo()));
        courante++;
        rafraîchir();
        valider();
        break;
      case 'slides:delete-slide':
        if (doc.slides.length === 1) doc.slides = [nouvelleDiapo('blank')];
        else doc.slides.splice(courante, 1);
        rafraîchir();
        valider();
        break;
      case 'slides:move-up':
      case 'slides:move-down': {
        const vers = action === 'slides:move-up' ? courante - 1 : courante + 1;
        if (vers < 0 || vers >= doc.slides.length) break;
        [doc.slides[courante], doc.slides[vers]] = [doc.slides[vers], doc.slides[courante]];
        courante = vers;
        rafraîchir();
        valider();
        break;
      }
      case 'slides:insert-text':
        scène.ajouter(zoneDeTexte(300, 220, 360, 80, 'Texte', { size: 32 }));
        break;
      case 'slides:insert-rect':
        scène.ajouter(forme('rect', 380, 200, 200, 140));
        break;
      case 'slides:insert-ellipse':
        scène.ajouter(forme('ellipse', 380, 200, 200, 140));
        break;
      case 'slides:insert-image':
        await insérerImage();
        break;
      case 'slides:insert-media':
        await insérerMédia();
        break;
      case 'slides:bring-front':
        scène.ordonner(true);
        break;
      case 'slides:send-back':
        scène.ordonner(false);
        break;
      case 'slides:duplicate-object':
        scène.dupliquer();
        break;
      case 'slides:delete-object':
        scène.supprimer();
        break;
      case 'slides:present':
        présenter();
        break;
      default: {
        const kind = kindDExport(action);
        if (kind) await contrôleur.exportAs(kind);
      }
    }
  }

  // Raccourcis clavier : les menus natifs ne les enregistrent pas (ils s'afficheraient deux fois).
  racine.addEventListener('keydown', (e) => {
    const cible = e.target as HTMLElement;
    if (cible.closest('input, select, [contenteditable="plaintext-only"]')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const touche = e.key.toLowerCase();
    const faire = (action: MenuAction) => {
      e.preventDefault();
      void gérerMenu(action);
    };
    if (ctrl && touche === 'z') return faire(e.shiftKey ? 'edit:redo' : 'edit:undo');
    if (ctrl && touche === 'y') return faire('edit:redo');
    if (ctrl && touche === 'd') return faire('slides:duplicate-object');
    if (ctrl && touche === 'b') return faire('format:bold');
    if (ctrl && touche === 'i') return faire('format:italic');
    if (ctrl && touche === 'm') return faire('slides:new-slide');
    if (e.key === 'F5') return faire('slides:present');
    if (e.key === 'PageDown' && !scène.enSaisie) {
      e.preventDefault();
      aller(courante + 1);
    }
    if (e.key === 'PageUp' && !scène.enSaisie) {
      e.preventDefault();
      aller(courante - 1);
    }
  });

  const principal = el('div', 'sl-main');
  principal.append(panneau, scène.element);
  racine.append(barre.element, principal, barreÉtat);
  hôte.append(racine, impression);
  rafraîchir();
  contrôleur.startAutosave();
  scène.element.focus();

  return {
    controller: contrôleur,
    scène,
    newDocument(modèle?: Modèle) {
      if (modèle) contrôleur.openTemplate(modèle);
      scène.element.focus();
    },
    async openFile(fichier: OpenedFile) {
      const ouvert = await contrôleur.open(fichier);
      scène.element.focus();
      return ouvert;
    },
    async openRecovered(_id: string, nom: string, octets: Uint8Array) {
      const ouvert = await contrôleur.openRecovered(nom, octets);
      scène.element.focus();
      return ouvert;
    },
    handleMenu: gérerMenu,
    dispose: () => {
      barre.dispose();
      contrôleur.dispose();
    },
  };
}
