import { ChevronDown } from 'lucide';
import { Classeur, clé } from '../../formats/sheet/classeur';
import { sheetCodec } from '../../formats/sheet';
import { MAX_MEDIA, écrireRéférence, type SheetDoc } from '../../formats/sheet/model';
import { général } from '../../formats/sheet/nombres';
import { validationDe } from '../../formats/sheet/regles';
import { créerLecteur } from '../../shared/media';
import { kindDExport, type Bridge, type MenuAction, type OpenedFile } from '../../shared/bridge';
import type { Modèle } from '../../modeles';
import type { AppSession } from '../app-session';
import { DocumentController, type Notice } from '../document-controller';
import { fr } from '../fr';
import { créerCadre, type Cadre } from '../ui/cadre';
import { confirmerFormat } from '../ui/confirmer-format';
import { el, icône } from '../ui/dom';
import { choisirImage, lireImage, tailleDImage } from '../ui/image-picker';
import { choisirMédia, fichiersMédia, lireMédia, type MédiaChoisi } from '../ui/media-picker';
import { showNotice } from '../ui/toast';
import { créerZoom, zoomerÀLaMolette } from '../ui/zoom';
import { Pinceau, aligner, basculer, effacer, formaterEn, insérer, ouvrirLien, souligner, supprimer } from './actions';
import type { Atelier } from './atelier';
import { surTouche } from './clavier';
import { brancherClicDroit } from './contexte-tableur';
import { lireAdresse, ouvrirChoix, ouvrirFiltre, ouvrirFonctions, ouvrirObjet } from './fenetres-tableur';
import { Grille } from './grid';
import { préparerPages } from './impression';
import { ObjetsDeFeuille } from './objets';
import { créerOnglets } from './onglets';
import { PressePapiers } from './presse-papiers';
import { créerRecherche } from './recherche';
import { ongletsTableur } from './ruban-tableur';
import { Saisie } from './saisie';

export interface SessionTableur extends AppSession {
  readonly moteur: Classeur;
  readonly grille: Grille;
  readonly controller: DocumentController<SheetDoc>;
}

const FORMATS_DU_MENU: Partial<Record<MenuAction, string>> = { 'sheet:format-general': 'General', 'sheet:format-int': '#,##0', 'sheet:format-dec2': '#,##0.00', 'sheet:format-percent': '0.00%', 'sheet:format-eur': '#,##0.00 "€"' };

export function créerSessionTableur(hôte: HTMLElement, bridge: Bridge, options: { id?: string } = {}): SessionTableur {
  hôte.replaceChildren();
  const notify = (notice: Notice) => showNotice(notice);
  const racine = el('div', 'sheet-app');
  const c = new Classeur();
  let cadre: Cadre | null = null;
  let sansForme = false;

  // Ces morceaux se citent les uns les autres : chacun n'utilise l'atelier qu'après la construction.
  let atelier: Atelier;
  const a = () => atelier;
  const saisie = new Saisie(c, () => grille, { surChangement: () => a().changé(), montrerFeuille: (i) => a().montrerFeuille(i), surMode: () => majÉtat() });
  const objets = new ObjetsDeFeuille(c, () => grille, { changé: () => a().changé(), surChoix: () => { cadre?.refresh(); if (objets.courant) cadre?.ruban.activer('objet'); }, modifier: (o) => void ouvrirObjet(a(), o), finirSaisie: () => saisie.terminer(true) });
  const pinceau = new Pinceau(a, (actif) => { racine.classList.toggle('avec-pinceau', actif); cadre?.refresh(); });
  const grille: Grille = new Grille(c, {
    surChangement: () => a().changé(),
    surSélection: () => surSélection(),
    finirSaisie: () => { objets.choisir(null); return saisie.terminer(true); },
    désigner: (z, début) => saisie.désigner(z, début),
    surTouche: (e) => { sansForme = e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'v'; surTouche(a(), e, () => void gérerMenu('edit:undo'), () => void gérerMenu('edit:redo')); },
    écrire: () => saisie.commencer(),
    surAction: (quoi, x, ancre) => {
      if (quoi === 'media') ouvrirLecteur();
      else if (quoi === 'filtre') ouvrirFiltre(a(), x.r, x.c, ancre);
      else if (quoi === 'liste') ouvrirChoix(a(), ancre);
      else ouvrirLien(a(), x.r, x.c);
    },
    objets: (q) => objets.dessiner(q),
  });
  const poserImage = async (fichier: File | null) => {
    const src = fichier ? await lireImage(fichier, notify) : await choisirImage(notify);
    if (src) objets.ajouter({ ...(await tailleDImage(src)), image: src });
  };
  const presse = new PressePapiers(c, grille, { changé: () => a().changé(), image: (f) => void poserImage(f), média: (f) => void lireMédia(f, notify).then((m) => m && rattacher(m)), prévenir: (text) => notify({ kind: 'info', text }) });
  const onglets = créerOnglets(a);
  const recherche = créerRecherche(a);

  const contrôleur = new DocumentController<SheetDoc>({
    bridge,
    codec: sheetCodec,
    getDoc: () => c.versDoc(),
    setDoc: (doc) => {
      saisie.terminer(false);
      fermerLecteur();
      objets.choisir(null);
      c.charger(doc);
      grille.oublierPositions();
      grille.retrouver();
      zoom.changer({ exact: c.f.zoom ?? 100 });
      onglets.actualiser();
      majÉtat();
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
  const petit = (classe: string, titre: string, contenu: Node | string, faire: () => void): HTMLButtonElement => {
    const b = el('button', `tb-btn ${classe}`);
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(contenu);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', faire);
    return b;
  };
  barreFormule.append(nom, petit('sh-fx', 'Insérer une fonction (Maj+F3)', 'fx', () => void ouvrirFonctions(a())), saisie.barre.element, petit('sh-agrandir', 'Agrandir la barre de formule', icône(ChevronDown, 14), () => barreFormule.classList.toggle('est-grande')));
  nom.addEventListener('focus', () => nom.select());
  nom.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { nom.value = nomDeLaZone(); grille.focaliser(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const t = nom.value.trim();
    const x = lireAdresse(a(), t);
    if (x) { if (x.feuille !== c.active) a().montrerFeuille(x.feuille); grille.choisir(x.zones); }
    else if (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(t)) {
      // Comme dans Excel, un nom nouveau désigne la sélection.
      const message = c.nommer(t, écrireRéférence(c.f.nom, grille.range(), true));
      if (message) notify({ kind: 'info', text: message });
      else a().changé();
    }
    nom.value = nomDeLaZone();
    grille.focaliser();
  });
  /** Le nom donné à la sélection s'il existe, sinon son adresse. */
  const nomDeLaZone = (): string => {
    const z = grille.nomDeLaSélection();
    const connu = c.noms.find((n) => { const x = /^[=\d"]/.test(n.ref) ? null : lireAdresse(a(), n.nom); return x?.feuille === c.active && x.zones.length === 1 && JSON.stringify(x.zones[0]) === JSON.stringify(grille.range()); });
    return connu?.nom ?? z;
  };

  // ----- État
  const barreÉtat = el('div', 'statusbar');
  const gauche = el('div', 'status-gauche');
  const stats = el('span', 'status-count', fr.sheet.ready);
  const taille = el('span', 'sh-size');
  gauche.append(stats, taille);
  const zoom = créerZoom({
    min: 25,
    max: 400,
    appliquer: (pourcent) => {
      grille.zoom = pourcent / 100;
      c.f.zoom = pourcent === 100 ? undefined : pourcent;
      saisie.replacer();
    },
  });
  barreÉtat.append(gauche, zoom.element);
  zoomerÀLaMolette(grille.element, () => zoom);

  function majÉtat(): void {
    if (saisie.active || grille.seule()) {
      stats.textContent = saisie.libellé === 'Prêt' ? fr.sheet.ready : saisie.libellé;
      taille.textContent = '';
      return;
    }
    const { count, sum, average, min, max, cellules } = c.stats(grille.zones);
    stats.textContent = count ? fr.sheet.stats(count, général(Number(sum.toPrecision(12))), général(Number(average.toPrecision(10)))) : cellules ? `Cellules remplies : ${cellules}` : fr.sheet.ready;
    taille.textContent = count > 1 ? `Min : ${général(min)} · Max : ${général(max)}` : '';
  }

  let sélectionVue = '';
  function surSélection(): void {
    if (!cadre) return;
    if (lecteurOuvert && grille.nomDeLaSélection() !== celluleDuLecteur) fermerLecteur(); // le lecteur suit sa cellule
    nom.value = nomDeLaZone();
    saisie.refléter();
    majÉtat();
    const z = `${c.active}:${grille.nomDeLaSélection()}`;
    if (z !== sélectionVue) { sélectionVue = z; cadre.refresh(); montrerAide(); }
  }

  // ----- Bulles : les notes au survol, l'aide d'une cellule à sa sélection
  const bulle = el('div', 'sh-bulle');
  bulle.hidden = true;
  const montrerBulle = (r: number, k: number, titre: string, texte: string) => {
    const m = c.fusionDe(r, k) ?? { r1: r, c1: k, r2: r, c2: k };
    const b = grille.dansLaVue(m);
    const [z, corps] = [grille.zoom, grille.corps.getBoundingClientRect()];
    bulle.replaceChildren(...(titre ? [el('strong', '', titre)] : []), el('div', '', texte));
    bulle.hidden = false;
    const x = corps.left + (b.x + b.l) * z + 8;
    bulle.style.left = `${x + bulle.offsetWidth > window.innerWidth - 8 ? Math.max(8, corps.left + b.x * z - bulle.offsetWidth - 8) : x}px`;
    bulle.style.top = `${Math.max(corps.top, Math.min(corps.top + b.y * z, window.innerHeight - bulle.offsetHeight - 8))}px`;
  };
  let survolée = -1;
  const montrerAide = () => {
    survolée = -1;
    const v = c.f.validations.length ? validationDe(c.f, grille.active.r, grille.active.c) : undefined;
    if (v?.aide && grille.seule()) montrerBulle(grille.active.r, grille.active.c, '', v.aide);
    else bulle.hidden = true;
  };
  grille.corps.addEventListener('mousemove', (e) => {
    const d = c.f.notes.size && !e.buttons ? (e.target as HTMLElement).closest<HTMLElement>('.sg-cell') : null;
    const k = d ? clé(Number(d.dataset.r), Number(d.dataset.c)) : -1;
    if (k === survolée) return;
    const note = k >= 0 ? c.f.notes.get(k) : undefined;
    if (note) { survolée = k; montrerBulle(Number(d!.dataset.r), Number(d!.dataset.c), note.auteur, note.texte); } else if (survolée >= 0) montrerAide();
  });
  grille.corps.addEventListener('mouseleave', () => { if (survolée >= 0) montrerAide(); });
  grille.corps.addEventListener('scroll', () => { bulle.hidden = true; saisie.replacer(); }, { passive: true });

  // ----- Lecteur de son et de vidéo d'une cellule
  let lecteurOuvert: HTMLElement | null = null;
  let celluleDuLecteur = '';
  function fermerLecteur(): void {
    lecteurOuvert?.remove(); // retirer un lecteur de la page interrompt aussi la lecture
    lecteurOuvert = null;
  }
  const médiaActif = () => c.f.media.get(clé(grille.active.r, grille.active.c)) ?? null;
  const rattacher = (m: MédiaChoisi | null) => {
    if (m && !médiaActif() && c.nombreDeMédias() >= MAX_MEDIA) { notify({ kind: 'error', text: fr.sheet.media.tooMany(MAX_MEDIA) }); return; }
    fermerLecteur();
    c.rattacherMédia(grille.active.r, grille.active.c, m && { kind: m.genre, title: m.title, src: m.src });
    a().changé();
    grille.focaliser();
  };
  function ouvrirLecteur(): void {
    const média = médiaActif();
    if (!média) return;
    fermerLecteur();
    celluleDuLecteur = grille.nomDeLaSélection();
    const boîte = el('div', 'sh-player');
    boîte.setAttribute('role', 'dialog');
    boîte.setAttribute('aria-label', `${fr.sheet.media.player} ${celluleDuLecteur}`);
    const lecteur = créerLecteur(média.src, média.title);
    lecteur.classList.add('sh-player-media');
    const actions = el('div', 'sh-player-actions');
    const bouton = (classe: string, texte: string, faire: () => void): HTMLButtonElement => { const b = el('button', classe, texte); b.type = 'button'; b.addEventListener('click', faire); return b; };
    const fermer = bouton('btn btn-primary', fr.sheet.media.close, () => { fermerLecteur(); grille.focaliser(); });
    actions.append(bouton('btn', fr.sheet.media.replace, () => void gérerMenu('sheet:insert-media', true)), bouton('btn', fr.sheet.media.remove, () => rattacher(null)), fermer);
    boîte.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') fermer.click(); });
    boîte.append(el('div', 'sh-player-title', `${celluleDuLecteur} — ${média.title}`), lecteur, actions);
    racine.append(boîte);
    lecteurOuvert = boîte;
    fermer.focus();
  }

  // ----- Impression
  const styleDImpression = new CSSStyleSheet();
  let pages: HTMLElement | null = null;
  const avantImpression = () => {
    if (pages) return;
    saisie.terminer(true);
    const p = préparerPages(c, racine.dataset.name ?? '');
    styleDImpression.replaceSync(p.css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, styleDImpression];
    document.body.append((pages = p.element));
  };
  const aprèsImpression = () => {
    pages?.remove();
    pages = null;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== styleDImpression);
  };
  window.addEventListener('beforeprint', avantImpression);
  window.addEventListener('afterprint', aprèsImpression);
  const exporterPdf = async () => {
    avantImpression();
    try {
      await contrôleur.exportPdf();
    } finally {
      aprèsImpression();
    }
  };

  const basculerBarre = () => { barreFormule.hidden = !barreFormule.hidden; grille.programmer(); cadre?.refresh(); };
  atelier = {
    c, grille, saisie, presse, objets, bridge, notify,
    changé: () => {
      if (c.valider()) {
        contrôleur.markDirty();
        grille.element.dispatchEvent(new CustomEvent('tto-change'));
      }
      atelier.rafraîchir();
    },
    rafraîchir: () => {
      grille.actualiser();
      saisie.refléter();
      nom.value = nomDeLaZone();
      onglets.actualiser();
      majÉtat();
      cadre?.refresh();
    },
    montrerFeuille: (i) => {
      if (!c.feuilles[i]) return;
      // Pendant l'écriture d'une formule, on change de feuille sans la terminer : elle peut citer une cellule d'ailleurs.
      if (!saisie.estFormule && !saisie.terminer(true)) return;
      objets.choisir(null);
      fermerLecteur();
      grille.changerDeFeuille(i);
      zoom.changer({ exact: c.f.zoom ?? 100 });
      saisie.replacer();
      onglets.actualiser();
      cadre?.refresh();
      if (!saisie.active) grille.focaliser();
    },
    chercher: (remplacer) => { if (saisie.terminer(true)) recherche.ouvrir(remplacer); },
    imprimer: () => { avantImpression(); bridge.print(); },
    zoom: (quoi) => zoom.changer(quoi),
    titre: () => racine.dataset.name ?? '',
  };
  const revenir = (faire: () => boolean) => {
    if (!saisie.terminer(false)) return;
    grille.mémoriser();
    const [avant, id] = [c.active, c.f.id];
    if (!faire()) return;
    contrôleur.markDirty();
    objets.choisir(null);
    if (c.active !== avant || c.f.id !== id) grille.retrouver();
    atelier.rafraîchir();
  };

  const barre = créerCadre({
    app: 'sheet',
    bridge,
    hôte,
    contrôleur,
    étiquette: fr.sheet.toolbar.label,
    onglets: ongletsTableur(a, {
      pinceau,
      menu: (action) => void gérerMenu(action),
      image: () => void poserImage(null),
      texte: () => objets.ajouter({ l: 220, h: 90, texte: 'Texte', fond: '#ffffff', bord: '#7f7f7f' }),
      barreDeFormule: { get visible() { return !barreFormule.hidden; }, basculer: basculerBarre },
      ajusterZoom: () => {
        const b = grille.boîte(c.borner(grille.range()));
        zoom.changer({ exact: Math.max(25, Math.min(400, Math.floor(Math.min((grille.corps.clientWidth - 20) / b.l, (grille.corps.clientHeight - 20) / b.h) * 100))) });
        grille.montrer(grille.active);
      },
    }),
    annuler: { possible: () => c.peutAnnuler(), faire: () => void gérerMenu('edit:undo') },
    rétablir: { possible: () => c.peutRétablir(), faire: () => void gérerMenu('edit:redo') },
    imprimer: () => atelier.imprimer(),
    exporterPdf: () => void exporterPdf(),
    informations: () => {
      const n = (x: number) => x.toLocaleString('fr-FR');
      const cellules = c.feuilles.reduce((s, f) => s + f.cellules.size, 0);
      const formules = c.feuilles.reduce((s, f) => { let k = s; for (const v of f.cellules.values()) if (typeof v === 'string' && v.startsWith('=')) k++; return k; }, 0);
      return [['Feuilles', n(c.feuilles.length)], ['Cellules remplies', n(cellules)], ['Formules', n(formules)], ['Graphiques et images', n(c.feuilles.reduce((s, f) => s + f.objets.length, 0))]];
    },
    focaliser: () => grille.focaliser(),
  });
  cadre = barre;
  barre.element.querySelector('[data-action="format:painter"]')?.addEventListener('dblclick', () => { if (!pinceau.actif) pinceau.basculer(); });
  brancherClicDroit(atelier);

  grille.corps.addEventListener('copy', (e) => presse.surCopie(e, false));
  grille.corps.addEventListener('cut', (e) => presse.surCopie(e, true));
  grille.corps.addEventListener('paste', (e) => { presse.surCollage(e, sansForme); sansForme = false; });
  grille.corps.addEventListener('mouseup', () => { if (pinceau.actif) setTimeout(() => pinceau.appliquer()); });
  grille.corps.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pinceau.actif) pinceau.poser(); });
  grille.element.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  grille.element.addEventListener('drop', (e) => {
    const fichiers = [...(e.dataTransfer?.files ?? [])];
    const [image, média] = [fichiers.find((f) => f.type.startsWith('image/')), fichiersMédia(e.dataTransfer?.files)[0]];
    if (!image && !média) return;
    e.preventDefault();
    e.stopPropagation();
    grille.select(grille.viser(e), undefined, false);
    if (image) void poserImage(image);
    else void lireMédia(média, notify).then((m) => m && rattacher(m));
  });

  const centre = el('div', 'sh-centre');
  centre.append(recherche.element, grille.element);
  const bas = el('div', 'sh-bas');
  bas.append(onglets.element);
  racine.append(barre.element, barreFormule, centre, bas, barreÉtat, bulle);
  hôte.append(racine);
  onglets.actualiser();
  grille.select({ r: 0, c: 0 }); // montre A1 dans la barre de formule
  contrôleur.startAutosave();
  grille.focaliser();

  async function gérerMenu(action: MenuAction, remplacer = false): Promise<void> {
    const code = FORMATS_DU_MENU[action];
    if (code) return formaterEn(atelier, code);
    switch (action) {
      case 'sheet:insert-media': {
        // Sur une cellule qui a déjà un son ou une vidéo, le bouton ouvre le lecteur.
        if (médiaActif() && !remplacer) return ouvrirLecteur();
        if (!médiaActif() && c.nombreDeMédias() >= MAX_MEDIA) return notify({ kind: 'error', text: fr.sheet.media.tooMany(MAX_MEDIA) });
        const média = await choisirMédia(notify);
        if (média) rattacher(média);
        break;
      }
      case 'file:save': saisie.terminer(true); await contrôleur.save(); break;
      case 'file:save-as': saisie.terminer(true); await contrôleur.saveAs(); break;
      case 'app:save-and-close': saisie.terminer(true); if (await contrôleur.save()) bridge.closeWindow(); break;
      case 'file:print': atelier.imprimer(); break;
      case 'file:export-pdf': await exporterPdf(); break;
      case 'edit:undo': if (saisie.active) document.execCommand('undo'); else revenir(() => c.annuler()); break;
      case 'edit:redo': if (saisie.active) document.execCommand('redo'); else revenir(() => c.rétablir()); break;
      case 'edit:find': atelier.chercher(false); break;
      case 'edit:replace': atelier.chercher(true); break;
      case 'insert:image': await poserImage(null); break;
      case 'format:bold': basculer(atelier, 'b'); break;
      case 'format:italic': basculer(atelier, 'i'); break;
      case 'format:underline': souligner(atelier); break;
      case 'format:strike': basculer(atelier, 's'); break;
      case 'format:clear': effacer(atelier, 'formats'); break;
      case 'format:align-left': aligner(atelier, 'left'); break;
      case 'format:align-center': aligner(atelier, 'center'); break;
      case 'format:align-right': aligner(atelier, 'right'); break;
      case 'view:zoom-in': zoom.changer(10); break;
      case 'view:zoom-out': zoom.changer(-10); break;
      case 'view:zoom-reset': zoom.changer('reset'); break;
      case 'sheet:insert-row': insérer(atelier, 'ligne'); break;
      case 'sheet:insert-col': insérer(atelier, 'colonne'); break;
      case 'sheet:delete-row': supprimer(atelier, 'ligne'); break;
      case 'sheet:delete-col': supprimer(atelier, 'colonne'); break;
      case 'sheet:clear': effacer(atelier); break;
      default: {
        const kind = kindDExport(action);
        if (!kind) break;
        saisie.terminer(true);
        await contrôleur.exportAs(kind);
      }
    }
  }

  const prête = () => { grille.focaliser(); };
  return {
    moteur: c,
    grille,
    controller: contrôleur,
    newDocument(modèle?: Modèle) {
      if (modèle) contrôleur.openTemplate(modèle);
      prête();
    },
    async openFile(fichier: OpenedFile) {
      const ouvert = await contrôleur.open(fichier);
      prête();
      return ouvert;
    },
    async openRecovered(_id: string, nomDuDocument: string, octets: Uint8Array) {
      const ouvert = await contrôleur.openRecovered(nomDuDocument, octets);
      prête();
      return ouvert;
    },
    handleMenu: gérerMenu,
    dispose: () => {
      window.removeEventListener('beforeprint', avantImpression);
      window.removeEventListener('afterprint', aprèsImpression);
      aprèsImpression();
      fermerLecteur();
      saisie.dispose();
      barre.dispose();
      contrôleur.dispose();
    },
  };
}
