import { Grid2x2, Maximize, NotebookText, Play, Square } from 'lucide';
import { slidesCodec } from '../../formats/slides';
import { Historique, cloner, enInstantané, forme, ligne, nouvelId, tableau, tousLesTextes, zoneDeTexte, type ShapeObject, type Slide, type SlidesDoc } from '../../formats/slides/model';
import { nouvelleDiapo, présentationParDéfaut } from '../../formats/slides/themes';
import { kindDExport, type Bridge, type MenuAction, type OpenedFile } from '../../shared/bridge';
import type { Modèle } from '../../modeles';
import type { AppSession } from '../app-session';
import { DocumentController, type Notice } from '../document-controller';
import { fr } from '../fr';
import { créerCadre, type Cadre } from '../ui/cadre';
import { confirmerFormat } from '../ui/confirmer-format';
import { el, icône } from '../ui/dom';
import { choisirMédia, fichiersMédia, lireMédia, type MédiaChoisi } from '../ui/media-picker';
import { préférences, surPréférences } from '../ui/preferences';
import { showNotice } from '../ui/toast';
import { créerZoom, zoomerÀLaMolette } from '../ui/zoom';
import type { Atelier, Étendue } from './atelier';
import { brancherClicDroit } from './contexte-presentations';
import { présenter } from './diaporama';
import { demanderLien, demanderNom, ouvrirGraphique } from './fenetres';
import { choisirImages, fichiersImage } from './images';
import { brancherPressePapiers, poserImage, remplacer } from './presse-papiers';
import { créerRecherche } from './recherche';
import { créerRègles } from './regles';
import { contexteDe, rendreDiapo } from './render';
import { modifierGraphique, ongletsPrésentation, type OutilsPrésentation } from './ruban-presentations';
import { Scène } from './scene';
import { Vignettes } from './vignettes';
import { créerVoletAnimations } from './volet-animations';
import { créerVoletFormat } from './volet-format';

export interface SessionPrésentation extends AppSession {
  readonly controller: DocumentController<SlidesDoc>;
  readonly scène: Scène;
}

export function créerSessionPrésentation(hôte: HTMLElement, bridge: Bridge, options: { id?: string } = {}): SessionPrésentation {
  hôte.replaceChildren();
  const notify = (notice: Notice): void => showNotice(notice);
  const racine = el('div', 'slides-app');
  const impression = el('div', 'print-slides');
  let cadre: Cadre | null = null;
  let disposition = 'content';
  let doc: SlidesDoc = présentationParDéfaut();
  let courante = 0;
  let choisies: number[] = [0];
  const historique = new Historique<SlidesDoc>(doc);

  // ----- Le document
  const contrôleur = new DocumentController<SlidesDoc>({
    bridge,
    // Les images demandent le rendu de l'écran : elles sont faites ici, le reste par le codec.
    codec: {
      ...slidesCodec,
      async encode(kind, d, titre) {
        if (kind !== 'png' && kind !== 'zip') return slidesCodec.encode(kind, d, titre);
        const m = await import('./images-diapos');
        return kind === 'png' ? m.diapoEnPng(d, courante) : m.diaposEnZip(d);
      },
    },
    getDoc: () => doc,
    setDoc: (nouveau) => {
      doc = nouveau;
      courante = 0;
      choisies = [0];
      const àMesurer = doc.slides.filter((d) => [...tousLesTextes(d.objects)].some(({ corps }) => corps.scale === 1));
      réajuster(àMesurer.splice(0, 12));
      historique.reset(doc);
      rafraîchir(true);
      if (àMesurer.length) mesurerPeuÀPeu(doc, àMesurer);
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
    doc: () => doc,
    diapo: () => doc.slides[courante],
    numéro: () => courante + 1,
    surChangement: () => garder(),
    surSaisie: () => { contrôleur.markDirty(); clearTimeout(attente); attente = window.setTimeout(() => vignettes.actualiser(), 250); },
    surSélection: () => actualiserOutils(),
    surZoom: (p) => { if (!scèneAuto()) return; muet = true; zoom.changer({ exact: p }); muet = false; },
    surOutil: (id, o) => void remplirPlace(id, o),
    surFichiers: (fichiers, point) => poserFichiers(fichiers, point),
  });
  const scèneAuto = (): boolean => scène.auto;
  let attente = 0;
  let muet = true;

  const a: Atelier = {
    get doc() { return doc; }, get diapo() { return doc.slides[courante]; }, get courante() { return courante; }, scène, bridge,
    choisies: () => [...choisies],
    choisir(rangs, cible) {
      const total = doc.slides.length;
      choisies = [...new Set(rangs.filter((i) => i >= 0 && i < total))].sort((x, y) => x - y);
      const vers = Math.max(0, Math.min(total - 1, cible ?? choisies[0] ?? 0));
      if (!choisies.includes(vers)) choisies = [...choisies, vers].sort((x, y) => x - y);
      if (vers !== courante) { scène.terminerSaisie(); courante = vers; scène.sélectionner(null); scène.afficher(); }
      vignettes.actualiser(true);
      actualiserOutils();
      montrerNotes();
    },
    aller(rang) { if (rang >= 0 && rang < doc.slides.length) a.choisir([rang], rang); },
    changer(f, étendue: Étendue = 'diapo') {
      scène.terminerSaisie();
      f();
      if (étendue === 'textes') réajuster();
      rafraîchir();
      garder();
    },
    notifier: notify,
    faire: (action) => void gérerMenu(action),
  };

  // ----- Autour de la scène
  const vignettes = new Vignettes(a, {
    déplacer(rangs, vers) {
      const partants = rangs.map((i) => doc.slides[i]);
      const cible = doc.slides.slice(vers).find((d) => !partants.includes(d));
      if (rangs.length === doc.slides.length) return;
      const actuelle = doc.slides[courante];
      a.changer(() => {
        // Une section reste accrochée à sa place, pas à la diapositive qui l'ouvrait.
        for (const d of partants) if (d.section !== undefined) { const suite = doc.slides[doc.slides.indexOf(d) + 1]; if (suite && suite.section === undefined && !partants.includes(suite)) { suite.section = d.section; delete d.section; } }
        doc.slides = doc.slides.filter((d) => !partants.includes(d));
        const rang = cible ? doc.slides.indexOf(cible) : doc.slides.length;
        if (cible?.section !== undefined && rang === 0) { partants[0].section = cible.section; delete cible.section; }
        doc.slides.splice(rang, 0, ...partants);
        courante = Math.max(0, doc.slides.indexOf(actuelle));
        choisies = partants.map((d) => doc.slides.indexOf(d));
      }, 'tout');
    },
    supprimer: () => void gérerMenu('slides:delete-slide'),
    dupliquer: () => void gérerMenu('slides:duplicate-slide'),
    ajouter: (après) => { a.aller(après); void gérerMenu('slides:new-slide'); },
    renommerSection: (rang) => void renommerSection(rang),
    ouvrir: (rang) => { a.aller(rang); if (vue.trieuse) outils.changerVue('trieuse'); scène.element.focus(); },
  });
  const recherche = créerRecherche(a);
  const format = créerVoletFormat(a);
  const animations = créerVoletAnimations(a, () => cadre?.ruban.onglet === 'animations');
  const règles = créerRègles(a);
  scène.element.addEventListener('zoom', () => { règles.actualiser(); animations.actualiser(); });
  scène.element.addEventListener('scroll', () => règles.actualiser(), { passive: true });
  scène.element.addEventListener('ouvrir-graphique', () => void modifierGraphique(a));

  const notes = el('textarea', 'sl-notes');
  notes.placeholder = 'Notes de l’orateur';
  notes.setAttribute('aria-label', 'Notes de l’orateur');
  let notesDe = doc.slides[0];
  const validerNotes = (): void => {
    if ((notesDe.notes ?? '') === notes.value) return;
    if (notes.value) notesDe.notes = notes.value; else delete notesDe.notes;
    garder();
  };
  notes.addEventListener('input', () => contrôleur.markDirty());
  notes.addEventListener('blur', validerNotes);
  notes.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') scène.element.focus(); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { validerNotes(); void gérerMenu('file:save'); e.preventDefault(); } });
  function montrerNotes(): void {
    if (document.activeElement === notes && notesDe === doc.slides[courante]) return;
    if (document.activeElement === notes && doc.slides.includes(notesDe)) validerNotes();
    notesDe = doc.slides[courante];
    notes.value = notesDe.notes ?? '';
  }

  // ----- Barre d'état
  const barreÉtat = el('div', 'statusbar');
  const gauche = el('div', 'status-gauche');
  const statut = el('span', 'status-count');
  const alerte = el('span', 'status-aide');
  gauche.append(statut, alerte);
  const boutonDÉtat = (titre: string, i: Parameters<typeof icône>[0], faire: () => void): HTMLButtonElement => {
    const b = el('button', 'tb-btn');
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(icône(i, 15));
    b.addEventListener('click', faire);
    return b;
  };
  const zoom = créerZoom({ min: 10, max: 400, appliquer: (p) => { if (!muet) scène.zoomer(p); } });
  const [bNotes, bNormal, bTrieuse] = [boutonDÉtat('Notes de l’orateur', NotebookText, () => outils.changerVue('notes')), boutonDÉtat('Affichage normal', Square, () => { if (vue.trieuse) outils.changerVue('trieuse'); }), boutonDÉtat('Trieuse de diapositives', Grid2x2, () => { if (!vue.trieuse) outils.changerVue('trieuse'); })];
  const vuesDÉtat = el('div', 'status-vues');
  vuesDÉtat.append(bNotes, bNormal, bTrieuse, boutonDÉtat('Présenter à partir de cette diapositive (Maj+F5)', Play, () => void gérerMenu('slides:present')));
  zoom.element.append(boutonDÉtat('Ajuster à la fenêtre', Maximize, () => scène.zoomer(null)));
  barreÉtat.append(gauche, vuesDÉtat, zoom.element);
  zoomerÀLaMolette(scène.element, () => zoom);

  // ----- Enchaînement des changements
  function rafraîchir(montrer = false): void {
    courante = Math.max(0, Math.min(courante, doc.slides.length - 1));
    choisies = choisies.filter((i) => i < doc.slides.length);
    if (!choisies.includes(courante)) choisies = [courante];
    scène.afficher();
    vignettes.actualiser(montrer);
    actualiserOutils();
    montrerNotes();
  }
  /** Une action de l'utilisateur est terminée : historique, marque « modifié », vignettes. */
  function garder(): void {
    clearTimeout(attente);
    if (historique.commit(doc)) contrôleur.markDirty();
    vignettes.actualiser();
    actualiserOutils();
  }
  let demandé = false;
  function actualiserOutils(): void {
    statut.textContent = fr.slides.status(courante + 1, doc.slides.length, doc.slides[courante].objects.length);
    alerte.textContent = scène.pinceauActif ? 'Clique l’objet qui doit prendre cette mise en forme.' : scène.outilActif ? 'Trace la forme sur la diapositive ; Échap pour renoncer.' : scène.rogne ? 'Tire les poignées pour rogner ; Entrée pour finir.' : '';
    if (demandé) return;
    demandé = true;
    // Une frappe, un glisser : beaucoup de signaux, une seule mise à jour du ruban par image.
    queueMicrotask(() => { demandé = false; cadre?.refresh(); format.actualiser(); animations.actualiser(); règles.actualiser(); recherche.surligner(); });
  }
  function restaurer(précédent: SlidesDoc | null): void {
    if (!précédent) return;
    // On va là où quelque chose a changé, comme dans PowerPoint.
    const avant = doc.slides.map((d) => enInstantané(d));
    const après = précédent.slides.map((d) => enInstantané(d));
    const rang = après.findIndex((d, i) => d !== avant[i]);
    doc = précédent;
    if (rang >= 0 && (après.length !== avant.length || après[courante] === avant[courante])) { courante = Math.min(rang, après.length - 1); choisies = [courante]; }
    rafraîchir(true);
    contrôleur.markDirty();
  }
  /** Après un changement de thème ou de taille : les textes trop longs de toutes les diapositives sont remesurés. */
  function réajuster(diapos = doc.slides): void {
    const mesure = el('div', 'sl-mesure');
    racine.append(mesure);
    for (const d of diapos) {
      const rendu = rendreDiapo(contexteDe(doc, doc.slides.indexOf(d)));
      mesure.replaceChildren(rendu);
      scène.ajusterDans(rendu, d);
    }
    mesure.remove();
  }
  /** Un fichier .odp ou .ppt ne dit pas de combien réduire ses textes : la suite est mesurée sans bloquer l'écran. */
  function mesurerPeuÀPeu(de: SlidesDoc, diapos: Slide[]): void {
    window.setTimeout(() => {
      if (doc !== de) return;
      réajuster(diapos.splice(0, 6).filter((d) => doc.slides.includes(d)));
      if (diapos.length) return mesurerPeuÀPeu(de, diapos);
      if (!historique.canUndo()) historique.reset(doc);
      vignettes.actualiser();
    }, 30);
  }

  // ----- Insertions
  const centrer = (w: number, h: number): { x: number; y: number; w: number; h: number } => ({ x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h });
  async function insérerImages(place: ShapeObject | null = scène.placeVide(/^(pic|obj)$/)): Promise<void> {
    const liste = await choisirImages(notify);
    for (const [i, src] of liste.entries()) await poserImage(a, src, i ? null : place);
  }
  function poserMédia(m: MédiaChoisi, place: ShapeObject | null = null, point?: { x: number; y: number }): void {
    const vidéo = m.genre === 'video';
    const k = doc.width / 960;
    const [w, h] = vidéo ? [560 * k, 315 * k] : [420 * k, 90 * k];
    const boîte = place ? { x: place.x + Math.max(0, (place.w - w) / 2), y: place.y + Math.max(0, (place.h - h) / 2), w: Math.min(w, place.w), h: Math.min(h, place.h) } : point ? { x: point.x - w / 2, y: point.y - h / 2, w, h } : centrer(w, h);
    const objet = { id: nouvelId(), type: 'media' as const, kind: m.genre, ...boîte, src: m.src, title: m.title };
    if (place) remplacer(a, place, { ...objet, ph: place.ph }); else scène.ajouter(objet);
  }
  function poserFichiers(fichiers: File[], point?: { x: number; y: number }): boolean {
    const [images, médias] = [fichiersImage(fichiers), fichiersMédia(fichiers as unknown as FileList)];
    if (!images.length && !médias.length) return false;
    void presse.poserImages(images, point);
    void (async () => { for (const f of médias) { const m = await lireMédia(f, notify); if (m) poserMédia(m, null, point); } })();
    return true;
  }
  async function insérerGraphique(place: ShapeObject | null = scène.placeVide(/^(chart|obj)$/)): Promise<void> {
    const g = await ouvrirGraphique(a, null);
    if (!g) return;
    const boîte = place ? { x: place.x, y: place.y, w: place.w, h: place.h, ph: place.ph } : centrer(doc.width * 0.62, doc.height * 0.62);
    const objet = { id: nouvelId(), type: 'chart' as const, ...boîte, chart: g };
    if (place) remplacer(a, place, objet); else scène.ajouter(objet);
  }
  function insérerTableau(rangées: number, colonnes: number, place: ShapeObject | null = scène.placeVide(/^(tbl|obj)$/)): void {
    const h = Math.min(place?.h ?? doc.height * 0.7, rangées * 38 * (doc.width / 960));
    const b = place ? { x: place.x, y: place.y, w: place.w, h } : centrer(Math.min(doc.width * 0.8, colonnes * 170), h);
    const t = tableau(rangées, colonnes, b.x, b.y, b.w, b.h);
    if (place) remplacer(a, place, { ...t, ph: place.ph }); else scène.ajouter(t);
  }
  async function remplirPlace(id: string, o: ShapeObject): Promise<void> {
    if (id === 'image') await insérerImages(o);
    else if (id === 'media') { const m = await choisirMédia(notify); if (m) poserMédia(m, o); } else if (id === 'graphique') await insérerGraphique(o);
    else if (id === 'tableau') insérerTableau(3, 3, o);
  }
  async function renommerSection(rang: number): Promise<void> {
    const nom = await demanderNom('Section', 'Nom de la section', doc.slides[rang].section ?? '');
    if (nom !== null) a.changer(() => { doc.slides[rang].section = nom || 'Section sans titre'; }, 'tout');
  }

  // ----- Ce que le ruban et les menus utilisent
  const vue: OutilsPrésentation['vue'] = { trieuse: false, notes: true, grille: false, repères: true, aimant: true };
  const presse = brancherPressePapiers(a, () => vue.trieuse || vignettes.element.contains(document.activeElement), () => void gérerMenu('slides:delete-slide'));
  const outils: OutilsPrésentation = {
    presse, format, animations, vue,
    chercher: (r) => recherche.ouvrir(r),
    nouvelle: (id) => ajouterDiapo(id ?? disposition),
    disposition: { lire: () => disposition, choisir: (id) => { disposition = id; } },
    section(quoi) {
      if (quoi === 'ajouter') return void (async () => { const nom = await demanderNom('Nouvelle section', 'Nom de la section', ''); if (nom !== null) a.changer(() => { doc.slides[0].section ??= courante ? 'Début' : undefined; if (doc.slides[0].section === undefined) delete doc.slides[0].section; doc.slides[courante].section = nom || 'Section sans titre'; }, 'tout'); })();
      let rang = courante;
      while (rang >= 0 && doc.slides[rang].section === undefined) rang--;
      if (rang < 0) return;
      if (quoi === 'renommer') return void renommerSection(rang);
      a.changer(() => { delete doc.slides[rang].section; }, 'tout');
    },
    masquer: () => { const masquer = !doc.slides[courante].hidden; a.changer(() => { for (const i of choisies) { if (masquer) doc.slides[i].hidden = true; else delete doc.slides[i].hidden; } }, 'tout'); },
    insérerTableau, insérerGraphique: () => void insérerGraphique(),
    insérerForme: (c) => scène.choisirOutil('libre' in c ? { type: 'libre' } : { type: 'forme', shape: c.shape, bouts: c.bouts ? { ...(c.bouts === 'deux' ? { head: { type: 'triangle' as const } } : {}), tail: { type: 'triangle' } } : undefined }),
    lien: () => void (async () => {
      const éditeur = scène.éditeur;
      const o = scène.objetSélectionné();
      const lien = await demanderLien(a, éditeur ? éditeur.style().link : o?.link);
      if (lien === null) return;
      if (éditeur && scène.éditeur === éditeur) { if (!éditeur.texteSélectionné() && lien) { éditeur.écrire(lien.startsWith('#') ? 'Lien' : lien); } éditeur.styliser({ link: lien || undefined }); éditeur.vue.focus(); } else scène.modifier((x) => { if (lien) x.link = lien; else delete x.link; });
    })(),
    présenter: (depuis, présentateur) => { validerNotes(); présenter(a, depuis === 'début' ? 0 : courante, { présentateur }); },
    changerVue(quoi) {
      vue[quoi] = !vue[quoi];
      scène.grille = vue.grille;
      scène.aimant = vue.aimant;
      scène.repèresVisibles = vue.repères;
      notes.hidden = !vue.notes;
      if (quoi === 'trieuse') { scène.terminerSaisie(); racine.classList.toggle('en-trieuse', vue.trieuse); vignettes.taille = vue.trieuse ? 224 : 168; vignettes.grille = vue.trieuse; (vue.trieuse ? vignettes.element : scène.element).focus(); }
      scène.dessiner();
      actualiserOutils();
      for (const [b, oui] of [[bNotes, vue.notes], [bNormal, !vue.trieuse], [bTrieuse, vue.trieuse]] as const) b.classList.toggle('is-active', oui);
    },
    zoomer: (p) => (p === null ? scène.zoomer(null) : zoom.changer({ exact: p })),
  };

  const barre = créerCadre({
    app: 'slides', bridge, hôte, contrôleur, étiquette: fr.slides.label,
    onglets: ongletsPrésentation(a, outils),
    annuler: { possible: () => historique.canUndo(), faire: () => void gérerMenu('edit:undo') },
    rétablir: { possible: () => historique.canRedo(), faire: () => void gérerMenu('edit:redo') },
    imprimer: () => void gérerMenu('file:print'),
    exporterPdf: () => void gérerMenu('file:export-pdf'),
    informations: () => {
      const mots = doc.slides.reduce((n, d) => n + (enInstantané(d.objects).match(/"text":"[^"]+"/g) ?? []).join(' ').split(/\s+/).filter(Boolean).length, 0);
      return [['Diapositives', String(doc.slides.length)], ['Masquées', String(doc.slides.filter((d) => d.hidden).length)], ['Mots', mots.toLocaleString('fr-FR')], ['Taille', `${(doc.width / 96 * 2.54).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} × ${(doc.height / 96 * 2.54).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} cm`], ['Thème', doc.theme.name]];
    },
    focaliser: () => scène.element.focus(),
  });
  cadre = barre;
  barre.element.querySelector('[data-action="format:painter"]')?.addEventListener('dblclick', () => { if (!scène.pinceauActif) scène.prendreAspect(true); });
  barre.ruban.element.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.rb-onglet')) actualiserOutils(); });
  brancherClicDroit(a, outils, vignettes.element, scène.element);

  // ----- Actions
  function ajouterDiapo(genre: string): void {
    const neuve = nouvelleDiapo(genre, doc);
    a.changer(() => { doc.slides.splice(Math.max(...choisies) + 1, 0, neuve); courante = doc.slides.indexOf(neuve); choisies = [courante]; scène.sélectionner(null); }, 'tout');
    vignettes.montrer(courante);
  }
  const lettres = (clé: 'bold' | 'italic' | 'underline' | 'strike'): void => scène.styliser({ [clé]: !scène.étatDuTexte()?.[clé] });

  async function gérerMenu(action: MenuAction): Promise<void> {
    switch (action) {
      case 'file:save': case 'file:save-as': case 'app:save-and-close': {
        scène.terminerSaisie();
        validerNotes();
        if (action === 'file:save-as') await contrôleur.saveAs();
        else if (await contrôleur.save() && action === 'app:save-and-close') bridge.closeWindow();
        break;
      }
      case 'file:print': case 'file:export-pdf': await imprimer(action === 'file:print'); break;
      case 'edit:undo':
        if (scène.éditeur?.annuler()) break;
        scène.terminerSaisie();
        validerNotes();
        restaurer(historique.undo());
        break;
      case 'edit:redo':
        if (scène.éditeur?.rétablir()) break;
        scène.terminerSaisie();
        restaurer(historique.redo());
        break;
      case 'edit:find': recherche.ouvrir(false); break;
      case 'edit:replace': recherche.ouvrir(true); break;
      case 'format:bold': lettres('bold'); break;
      case 'format:italic': lettres('italic'); break;
      case 'format:underline': lettres('underline'); break;
      case 'format:strike': lettres('strike'); break;
      case 'format:superscript': scène.styliser({ script: scène.étatDuTexte()?.script === 'super' ? undefined : 'super' }); break;
      case 'format:subscript': scène.styliser({ script: scène.étatDuTexte()?.script === 'sub' ? undefined : 'sub' }); break;
      case 'format:clear': scène.styliser(null); break;
      case 'format:align-left': case 'format:align-center': case 'format:align-right': case 'format:align-justify':
        scène.paragrapher(({ style }) => ({ style: { ...style, align: action.slice(13) as 'left' } }));
        break;
      case 'format:bullet-list': scène.puces(scène.étatDuTexte()?.bullet?.char ? null : { char: '•' }); break;
      case 'format:ordered-list': scène.puces(scène.étatDuTexte()?.bullet?.num ? null : { num: 'arabicPeriod' }); break;
      case 'slides:new-slide': ajouterDiapo(disposition); break;
      case 'slides:duplicate-slide':
        a.changer(() => { const copies = choisies.map((i) => cloner(doc.slides[i])); const après = Math.max(...choisies) + 1; doc.slides.splice(après, 0, ...copies); courante = après; choisies = copies.map((_, i) => après + i); }, 'tout');
        break;
      case 'slides:delete-slide':
        a.changer(() => {
          const partants = new Set(choisies);
          // La section d'une diapositive supprimée passe à la suivante.
          for (const i of [...choisies].reverse()) { const suite = doc.slides[i + 1]; if (doc.slides[i].section !== undefined && suite && suite.section === undefined) suite.section = doc.slides[i].section; }
          doc.slides = doc.slides.filter((_, i) => !partants.has(i));
          if (!doc.slides.length) doc.slides = [nouvelleDiapo('blank', doc)];
          courante = Math.min(Math.min(...choisies), doc.slides.length - 1);
          choisies = [courante];
          scène.sélectionner(null);
        }, 'tout');
        break;
      case 'slides:move-up': case 'slides:move-down': {
        const vers = action === 'slides:move-up' ? courante - 1 : courante + 1;
        if (vers < 0 || vers >= doc.slides.length) break;
        a.changer(() => { [doc.slides[courante], doc.slides[vers]] = [doc.slides[vers], doc.slides[courante]]; courante = vers; choisies = [vers]; }, 'tout');
        break;
      }
      case 'slides:insert-text': {
        const k = doc.width / 960;
        const z = zoneDeTexte(300 * k, 220 * k, 360 * k, 50 * k, 'Texte', { size: Math.round(24 * k) });
        scène.ajouter(z);
        break;
      }
      case 'slides:insert-rect': scène.ajouter(forme('rect', ...boîteDeForme())); break;
      case 'slides:insert-ellipse': scène.ajouter(forme('ellipse', ...boîteDeForme())); break;
      case 'slides:insert-image': case 'insert:image': await insérerImages(); break;
      case 'slides:insert-media': case 'insert:media': { const m = await choisirMédia(notify); if (m) poserMédia(m, scène.objetSélectionné() ? scène.placeVide(/^(media|obj)$/) : null); break; }
      case 'insert:table': insérerTableau(3, 3); break;
      case 'insert:link': outils.lien(); break;
      case 'insert:hr': scène.ajouter(ligne('line', doc.width * 0.1, doc.height / 2, doc.width * 0.8, 0)); break;
      case 'insert:date': scène.éditeur?.insérerChamp('date'); break;
      case 'slides:bring-front': scène.ordonner('avant'); break;
      case 'slides:send-back': scène.ordonner('arrière'); break;
      case 'slides:duplicate-object': scène.dupliquer(); break;
      case 'slides:delete-object': scène.supprimer(); break;
      case 'slides:present': outils.présenter('ici'); break;
      case 'view:zoom-in': zoom.changer(10); break;
      case 'view:zoom-out': zoom.changer(-10); break;
      case 'view:zoom-reset': scène.zoomer(null); break;
      default: {
        const kind = kindDExport(action);
        if (kind) { scène.terminerSaisie(); validerNotes(); await contrôleur.exportAs(kind); }
      }
    }
  }
  const boîteDeForme = (): [number, number, number, number] => { const k = doc.width / 960; return [380 * k, 200 * k, 200 * k, 140 * k]; };

  async function imprimer(papier: boolean): Promise<void> {
    scène.terminerSaisie();
    // Chaque diapositive devient une page à sa taille exacte : le conteneur n'existe à l'écran que pour l'impression.
    const page = el('style', undefined, `@page slides{size:${doc.width}px ${doc.height}px;margin:0}`);
    impression.style.setProperty('--w', `${doc.width}px`);
    impression.style.setProperty('--h', `${doc.height}px`);
    impression.replaceChildren(page, ...doc.slides.flatMap((d, i) => { if (d.hidden) return []; const p = el('div', 'print-slide'); p.append(rendreDiapo(contexteDe(doc, i))); return [p]; }));
    await Promise.all([...impression.querySelectorAll('img')].map((image) => image.decode().catch(() => undefined)));
    if (papier) return bridge.print(); // les pages restent en place : la boîte d'impression les lit après ce retour
    await contrôleur.exportPdf();
    impression.replaceChildren();
  }

  // Raccourcis clavier : les menus natifs ne les enregistrent pas (ils s'afficheraient deux fois).
  racine.addEventListener('keydown', (e) => {
    const cible = e.target as HTMLElement;
    if (cible.closest('input, select, textarea')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const touche = e.key.toLowerCase();
    const faire = (f: MenuAction | (() => void)): void => { e.preventDefault(); if (typeof f === 'function') f(); else void gérerMenu(f); };
    if (e.key === 'F5') return faire(() => outils.présenter(e.shiftKey || e.altKey ? 'ici' : 'début', e.altKey));
    if (ctrl && !e.altKey) {
      if (touche === 'z') return faire(e.shiftKey ? 'edit:redo' : 'edit:undo');
      if (touche === 'y') return faire('edit:redo');
      if (touche === 'b') return faire('format:bold');
      if (touche === 'i') return faire('format:italic');
      if (touche === 'u') return faire('format:underline');
      if (touche === 'm') return faire('slides:new-slide');
      if (touche === 'k') return faire(() => outils.lien());
      if (touche === 'f') return faire('edit:find');
      if (touche === 'h') return faire('edit:replace');
      if (touche === 'l') return faire('format:align-left');
      if (touche === 'e') return faire('format:align-center');
      if (touche === 'r') return faire('format:align-right');
      if (touche === 'j') return faire('format:align-justify');
      if (e.shiftKey && (e.key === '>' || e.key === '<' || e.code === 'Period' || e.code === 'Comma')) return faire(() => { const t = scène.étatDuTexte()?.size; if (t) scène.styliser({ size: Math.max(4, Math.round(t * (e.key === '<' || e.code === 'Comma' ? 0.9 : 1.1))) }); });
      if (!scène.enSaisie) {
        if (touche === 'd') return faire('slides:duplicate-object');
        if (touche === 'g') return faire(() => (e.shiftKey ? scène.dégrouper() : scène.grouper()));
        if (e.key === 'ArrowUp') return faire(() => scène.ordonner(e.shiftKey ? 'avant' : 'monter'));
        if (e.key === 'ArrowDown') return faire(() => scène.ordonner(e.shiftKey ? 'arrière' : 'descendre'));
      }
      if (touche === '0') return faire('view:zoom-reset');
      if (touche === '+' || touche === '=') return faire('view:zoom-in');
      if (touche === '-') return faire('view:zoom-out');
    }
    if (scène.enSaisie) return;
    if (e.key === 'PageDown') return faire(() => a.aller(courante + 1));
    if (e.key === 'PageUp') return faire(() => a.aller(courante - 1));
    if (!ctrl && !scène.sélection().length && scène.element.contains(cible)) {
      const pas = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (pas) return faire(() => a.aller(courante + pas));
    }
  });

  // ----- Assemblage
  const zone = el('div', 'sl-zone');
  zone.append(règles.coin, règles.horizontale, règles.verticale, scène.element);
  const poignée = el('div', 'sl-poignée');
  poignée.title = 'Tirer pour changer la hauteur des notes';
  poignée.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const h0 = notes.offsetHeight;
    const bouger = (m: PointerEvent): void => { notes.style.height = `${Math.max(34, Math.min(420, h0 + e.clientY - m.clientY))}px`; };
    const lâcher = (): void => { window.removeEventListener('pointermove', bouger); window.removeEventListener('pointerup', lâcher); };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lâcher);
  });
  const centre = el('div', 'sl-centre');
  centre.append(zone, poignée, notes);
  const principal = el('div', 'sl-main');
  principal.append(vignettes.element, centre, format.element, animations.element);
  racine.append(barre.element, recherche.element, principal, barreÉtat);
  hôte.append(racine, impression);
  const appliquerPréférences = (): void => { zone.classList.toggle('sans-règle', !préférences().regle); notes.spellcheck = préférences().orthographe; règles.actualiser(); barre.refresh(); };
  const désabonner = surPréférences(appliquerPréférences);
  const taille = new ResizeObserver(() => règles.actualiser());
  taille.observe(zone);
  appliquerPréférences();
  for (const [b, oui] of [[bNotes, vue.notes], [bNormal, true]] as const) b.classList.toggle('is-active', oui);
  rafraîchir();
  scène.zoomer(null);
  muet = false;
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
      clearTimeout(attente);
      désabonner();
      taille.disconnect();
      presse.dispose();
      barre.dispose();
      contrôleur.dispose();
    },
  };
}
