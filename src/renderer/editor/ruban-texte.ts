import type { Editor } from '@tiptap/core';
import { CellSelection, selectedRect, isInTable } from '@tiptap/pm/tables';
import {
  AArrowDown, AArrowUp, AlignCenter, AlignHorizontalSpaceAround, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDownAZ, ArrowDownToLine, ArrowDownZA, ArrowLeftToLine, ArrowRightToLine, ArrowUpToLine,
  BarChart3, Baseline, Bold, BookOpenText, Captions, CaseSensitive, Check, CheckCheck, Columns2, Crosshair, Crop, Eraser, FileDiff, FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, SunMedium, FileText, Film, Frame, GitCompareArrows, Grid2x2, Grid2x2X, Heading, Highlighter, Image as IcôneImage, Indent, Italic, LayoutTemplate, Library, Link as IcôneLien, List,
  ListOrdered, ListTodo, ListTree, Maximize, MessageSquare, MessageSquarePlus, Minus, Omega, Outdent, PaintBucket, Paintbrush, Palette, PanelBottom, PanelLeft, PanelTop, Pencil, Pilcrow, Plus, Printer, Quote, RectangleHorizontal, RectangleVertical, RemoveFormatting, Replace, Ruler,
  Scaling, Search, SeparatorHorizontal, Settings2, Sigma, Shapes, SpellCheck, Square, Stamp, Strikethrough, Subscript, Superscript, Table as IcôneTableau, TableCellsMerge, TableCellsSplit, TableProperties, TextCursorInput, Trash2, Underline, Volume2, WholeWord, X, ZoomIn, ZoomOut, CalendarDays, Hash, BookMarked, PanelRight, Users, Eye, Files,
} from 'lucide';
import { MARGES, PAPIERS } from '../../shared/mise-en-page';
import { type SOULIGNEMENTS } from '../../shared/blocs-texte';
import { JEUX_DE_STYLES, STYLES, listeDesStyles, miseEnForme, pileDePolices } from '../../shared/styles-texte';
import type { Bridge } from '../../shared/bridge';
import { fr } from '../fr';
import { el, icône } from '../ui/dom';
import type { Entrée } from '../ui/menu';
import { TAILLES_DE_TEXTE, familleDe, lireTaille, optionsDePolices, chargerPolices } from '../ui/polices';
import { changerPréférences, préférences } from '../ui/preferences';
import type { DéfBouton, Icône, Onglet, ÉlémentDeRuban } from '../ui/ruban';
import { ouvrirThèmes } from '../ui/theme-dialog';
import { runAction, type EditorAction, type EditorUi } from './actions';
import { CASSES, appliquerStyle, changerCasse, changerNoeud, changerPage, changerStyles, changerTaille, formeDeLaSélection, insérerLégende, noeudAutour, pageDuDocument, policeCourante, styleCourant, stylesDuDocument, tailleCourante, type Pinceau } from './commandes-texte';
import { grilleDeSignes, numéroter, ouvrirImage, ouvrirMiseEnPage, ouvrirNote, ouvrirParagraphe, ouvrirPolice, ouvrirRenvoi, ouvrirSommaire, ouvrirStatistiques, ouvrirStyle, ouvrirZone, retirerNuméros, retoucherImage, tournerPage } from './fenetres-texte';
import { changerForme, dessinChoisi, formeChoisie, insérerForme, ouvrirForme, ouvrirGraphique } from './dessins';
import { estLigne } from '../../shared/formes';
import { galerieDeFormes } from '../ui/formes';
import { menuDesCitations, menuDesNormes, menuDesSources, ouvrirBibliographie } from './sources';
import type { Retouche } from '../ui/retouche';
import { basculerAperçu, changerDeLigne, choisirListe, enAperçu, listeChoisie, menuDesChamps, terminer } from './publipostage';
import { comparerAvec, enTableau, enTexte, trier } from './outils-texte';
import { listerCommentaires, listerRévisions } from './relecture';

export interface OutilsDuRuban {
  pinceau: Pinceau;
  commenter(): void;
  plan: { ouvert: boolean; basculer(): void };
  relecture: { ouvert: boolean; basculer(): void };
  vue: { web: boolean; basculer(): void };
  lecture: { active: boolean; basculer(): void };
  ajusterZoom(quoi: 'largeur' | 'page'): void;
  bridge: Bridge;
  /** Le nom du document, sans son extension. */
  nom(): string;
  /** Passe à cet onglet du ruban. */
  onglet(id: string): void;
}

const INTERLIGNES = [1, 1.15, 1.5, 2, 2.5, 3];
const NOMS_DE_PUCES: [string | null, string][] = [[null, '•  Rond plein'], ['cercle', '◦  Rond vide'], ['carre', '▪  Carré'], ['tiret', '–  Tiret'], ['coche', '✓  Coche'], ['fleche', '→  Flèche']];
const NUMÉROTATIONS: [string | null, string][] = [[null, '1. 2. 3.'], ['a', 'a. b. c.'], ['A', 'A. B. C.'], ['i', 'i. ii. iii.'], ['I', 'I. II. III.']];

/** Une grille pour choisir la taille du tableau, comme dans Word et Docs. */
function grilleDeTableau(insérer: (rangées: number, colonnes: number) => void): HTMLElement {
  const racine = el('div', 'grille-tableau');
  const légende = el('p', 'grille-légende', 'Insérer un tableau');
  const grille = el('div', 'grille-cases');
  const viser = (r: number, c: number) => {
    légende.textContent = r ? `${c} × ${r}` : 'Insérer un tableau';
    for (const b of grille.children as HTMLCollectionOf<HTMLElement>) b.classList.toggle('est-visée', Number(b.dataset.r) <= r && Number(b.dataset.c) <= c);
  };
  for (let r = 1; r <= 8; r++) for (let c = 1; c <= 10; c++) {
    const b = el('button', 'grille-case');
    b.type = 'button';
    b.dataset.r = String(r);
    b.dataset.c = String(c);
    b.setAttribute('aria-label', `Tableau de ${c} colonnes et ${r} lignes`);
    b.addEventListener('pointerenter', () => viser(r, c));
    b.addEventListener('focus', () => viser(r, c));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => insérer(r, c));
    grille.append(b);
  }
  grille.addEventListener('pointerleave', () => viser(0, 0));
  racine.append(légende, grille);
  return racine;
}

/** Les onglets du ruban du traitement de texte. */
export function ongletsTexte(éditeur: Editor, ui: EditorUi, outils: OutilsDuRuban): Onglet[] {
  void chargerPolices();
  const bouton = (action: EditorAction, icône: Icône, titre: string, actif?: () => boolean, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, action, actif, faire: () => void runAction(action, éditeur, ui), ...plus });
  const grand = (action: EditorAction, icône: Icône, titre: string, libellé: string): DéfBouton => bouton(action, icône, titre, undefined, { grand: true, libellé });
  const simple = (titre: string, icône: Icône, faire: () => void, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, faire, ...plus });
  const actif = (nom: string, attrs?: Record<string, unknown>) => () => éditeur.isActive(nom, attrs);
  const chaîne = () => éditeur.chain().focus();
  const paragraphe = () => éditeur.state.selection.$from.parent.attrs as Record<string, unknown>;

  // ---------- Galerie des styles ----------
  const tuile = (id: string, nom: string): HTMLButtonElement => {
    const b = el('button', 'style-tuile');
    b.type = 'button';
    b.dataset.style = id;
    b.title = nom;
    b.setAttribute('aria-label', `Style ${nom}`);
    const f = miseEnForme(id, stylesDuDocument(éditeur));
    const n = miseEnForme('normal', stylesDuDocument(éditeur));
    const aperçu = el('span', 'style-aperçu', 'AaBbCc');
    Object.assign(aperçu.style, { fontFamily: pileDePolices(f.police ?? n.police ?? 'Arial'), fontSize: `${Math.min(19, Math.max(10, (f.taille ?? n.taille ?? 12) * 0.95))}px`, fontWeight: f.gras ? '700' : '400', fontStyle: f.italique ? 'italic' : 'normal', textDecoration: f.souligne ? 'underline' : 'none', textTransform: f.majuscules ? 'uppercase' : 'none' });
    b.append(aperçu, el('span', 'style-nom', nom));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => appliquerStyle(éditeur, id));
    return b;
  };
  const galerie = el('div', 'galerie-styles');
  let galerieÉcrite = '';
  const EN_VUE = ['titre1', 'titre2', 'titre3', 'titre', 'soustitre', 'citation', 'sansinterligne'];
  const majGalerie = () => {
    const styles = stylesDuDocument(éditeur);
    const clé = JSON.stringify(styles);
    if (clé !== galerieÉcrite) {
      galerieÉcrite = clé;
      const tous = listeDesStyles(styles);
      galerie.replaceChildren(...[tous.find((s) => s.id === 'normal')!, ...tous.filter((s) => s.personnel), ...EN_VUE.map((id) => tous.find((s) => s.id === id)!)].slice(0, 14).map((s) => tuile(s.id, s.nom)));
    }
    const courant = styleCourant(éditeur);
    for (const t of galerie.children as HTMLCollectionOf<HTMLElement>) t.setAttribute('aria-pressed', String(t.dataset.style === courant));
  };
  const menuDesStyles = (fermer: () => void): HTMLElement => {
    const racine = el('div', 'styles-tous');
    const grille = el('div', 'styles-grille');
    for (const s of listeDesStyles(stylesDuDocument(éditeur))) {
      const t = tuile(s.id, s.nom);
      t.setAttribute('aria-pressed', String(s.id === styleCourant(éditeur)));
      t.addEventListener('click', fermer);
      grille.append(t);
    }
    const actions = el('div', 'styles-actions');
    const action = (nom: string, i: Icône, faire: () => void) => {
      const b = el('button', 'popup-item menu-item');
      b.type = 'button';
      b.append(icône(i, 15), el('span', undefined, nom));
      b.addEventListener('click', () => { fermer(); faire(); });
      actions.append(b);
    };
    const courant = styleCourant(éditeur);
    const nom = listeDesStyles(stylesDuDocument(éditeur)).find((s) => s.id === courant)?.nom ?? 'Normal';
    action(`Modifier « ${nom} »…`, Pencil, () => void ouvrirStyle(éditeur, courant));
    action(`Mettre « ${nom} » à jour d'après la sélection`, Check, () => {
      const forme = formeDeLaSélection(éditeur);
      changerStyles(éditeur, { ...stylesDuDocument(éditeur), [courant]: { ...forme, ...(stylesDuDocument(éditeur)[courant]?.nom ? { nom: stylesDuDocument(éditeur)[courant].nom } : {}) } });
    });
    action('Nouveau style…', Plus, () => void ouvrirStyle(éditeur, null, formeDeLaSélection(éditeur)).then((id) => { if (id) appliquerStyle(éditeur, id); }));
    racine.append(grille, actions);
    return racine;
  };
  const jeux = (): Entrée[] => JEUX_DE_STYLES.map((j) => ({
    libellé: j.nom,
    faire: () => {
      const personnels = Object.fromEntries(Object.entries(stylesDuDocument(éditeur)).filter(([id]) => !STYLES.some((s) => s.id === id)));
      changerStyles(éditeur, { ...personnels, ...j.styles });
    },
  }));

  // ---------- Menus ----------
  const interlignes = (): Entrée[] => {
    const a = paragraphe();
    return [
      ...INTERLIGNES.map((n): Entrée => ({ libellé: `${String(n).replace('.', ',')} ligne${n >= 2 ? 's' : ''}`, action: `interligne-${n}`, cochée: Number(a.lineHeight) === n, faire: () => chaîne().setLineHeight(String(n)).run() })),
      { libellé: 'Celui du style', cochée: !a.lineHeight, faire: () => chaîne().unsetLineHeight().run() },
      { séparateur: true },
      { libellé: "Ajouter un espace avant", faire: () => chaîne().setParagraphe({ avant: 12 }).run() },
      { libellé: "Ajouter un espace après", faire: () => chaîne().setParagraphe({ apres: 12 }).run() },
      { libellé: "Retirer les espaces avant et après", faire: () => chaîne().setParagraphe({ avant: 0, apres: 0 }).run() },
      { séparateur: true },
      { libellé: 'Tous les réglages…', faire: () => void ouvrirParagraphe(éditeur) },
    ];
  };
  const puces = (): Entrée[] => [
    ...NOMS_DE_PUCES.map(([puce, libellé]): Entrée => ({ libellé, cochée: éditeur.isActive('bulletList') && (éditeur.getAttributes('bulletList').puce ?? null) === puce, faire: () => { const c = chaîne(); if (!éditeur.isActive('bulletList')) c.toggleBulletList(); c.updateAttributes('bulletList', { puce }).run(); } })),
  ];
  const numéros = (): Entrée[] => [
    ...NUMÉROTATIONS.map(([type, libellé]): Entrée => ({ libellé, cochée: éditeur.isActive('orderedList') && (éditeur.getAttributes('orderedList').type ?? null) === type, faire: () => { const c = chaîne(); if (!éditeur.isActive('orderedList')) c.toggleOrderedList(); c.updateAttributes('orderedList', { type }).run(); } })),
    { séparateur: true },
    { libellé: 'Commencer à…', disponible: éditeur.isActive('orderedList'), faire: () => void ui.askText({ title: 'Commencer la liste à', label: 'Premier numéro', value: String(éditeur.getAttributes('orderedList').start ?? 1) }).then((v) => { const n = parseInt(v ?? '', 10); if (n >= 0) chaîne().updateAttributes('orderedList', { start: n }).run(); }) },
  ];
  const soulignements = (): Entrée[] => [
    ...([[null, 'Simple'], ['double', 'Double'], ['dotted', 'Pointillé'], ['dashed', 'Tirets'], ['wavy', 'Vagues']] as [typeof SOULIGNEMENTS[number] | null, string][]).map(([forme, libellé]): Entrée => ({ libellé, cochée: éditeur.isActive('underline') && (éditeur.getAttributes('underline').forme ?? null) === forme, faire: () => chaîne().unsetMark('underline').setMark('underline', { forme }).run() })),
    { séparateur: true },
    { libellé: 'Retirer', disponible: éditeur.isActive('underline'), faire: () => chaîne().unsetMark('underline').run() },
  ];
  const casses = (): Entrée[] => [
    ...CASSES.map(([id, libellé]): Entrée => ({ libellé, faire: () => { if (!changerCasse(éditeur, id)) ui.notify({ kind: 'info', text: "Sélectionne d'abord le texte à changer." }); } })),
    { séparateur: true },
    { libellé: 'Petites capitales', cochée: éditeur.getAttributes('textStyle').casse === 'petites-capitales', faire: () => chaîne().setMark('textStyle', { casse: éditeur.getAttributes('textStyle').casse === 'petites-capitales' ? null : 'petites-capitales' }).removeEmptyTextStyle().run() },
  ];
  const insérerTableau = (rows: number, cols: number) => chaîne().insertTable({ rows, cols, withHeaderRow: true }).run();
  const page = () => pageDuDocument(éditeur);
  const numérotation = (): Entrée[] => [
    { libellé: 'En bas au centre', faire: () => numéroter(éditeur, 'pied', 'centre') },
    { libellé: 'En bas à droite', faire: () => numéroter(éditeur, 'pied', 'droite') },
    { libellé: 'En bas au centre : « Page 1 sur 5 »', faire: () => numéroter(éditeur, 'pied', 'centre', 'Page {page} sur {pages}') },
    { libellé: 'En haut à droite', faire: () => numéroter(éditeur, 'entete', 'droite') },
    { séparateur: true },
    { libellé: 'Pas de numéro sur la première page', cochée: page().premiereDifferente, faire: () => changerPage(éditeur, { premiereDifferente: !page().premiereDifferente }) },
    { libellé: 'Retirer les numéros', faire: () => retirerNuméros(éditeur) },
    { séparateur: true },
    { libellé: 'Tous les réglages…', faire: () => void ouvrirMiseEnPage(éditeur, 'En-tête et pied') },
  ];
  const aller = (liste: { de: number; à: number; id?: string }[], sens: 1 | -1) => {
    const { from } = éditeur.state.selection;
    const suivant = sens > 0 ? (liste.find((x) => x.de > from) ?? liste[0]) : (liste.findLast((x) => x.de < from) ?? liste[liste.length - 1]);
    if (!suivant) return;
    if (suivant.id) { if (!outils.relecture.ouvert) outils.relecture.basculer(); éditeur.commands.choisirCommentaire(suivant.id); }
    chaîne().setTextSelection({ from: suivant.de, to: suivant.à }).scrollIntoView().run();
  };
  const trancher = (accepter: boolean) => {
    const { from, to, empty } = éditeur.state.selection;
    const liste = listerRévisions(éditeur.state.doc);
    const cible = empty ? liste.find((r) => r.de <= from && r.à >= from) : null;
    if (empty && !cible) return aller(liste, 1);
    éditeur.chain().focus().trancher(accepter, cible?.de ?? from, cible?.à ?? to).run();
    const reste = listerRévisions(éditeur.state.doc);
    if (reste.length) aller(reste, 1);
  };
  const alignerCellules = (vertical: string | null) => () => chaîne().setCellAttribute('vertical', vertical).run();
  const répartirColonnes = () => {
    const { state, view } = éditeur;
    if (!isInTable(state)) return;
    const { map, tableStart, table } = selectedRect(state);
    const tr = state.tr;
    const vues = new Set<number>();
    for (const pos of map.map) {
      if (vues.has(pos)) continue;
      vues.add(pos);
      tr.setNodeAttribute(tableStart + pos, 'colwidth', null);
    }
    if (table.childCount) view.dispatch(tr);
  };
  const couleurDeCellule = () => { const s = éditeur.state.selection; return (s instanceof CellSelection ? s.$anchorCell.nodeAfter?.attrs.fond : (éditeur.getAttributes('tableCell').fond ?? éditeur.getAttributes('tableHeader').fond)) ?? null; };
  const enImage = () => noeudAutour(éditeur, 'image') !== null;
  /** Après une insertion, les réglages du dessin sont sous la main. */
  const montrerDessin = () => { if (dessinChoisi(éditeur)) outils.onglet('image'); };
  const habiller = (type: 'image' | 'zoneTexte', habillage: string | null, titre: string, i: Icône): DéfBouton => simple(titre, i, () => changerNoeud(éditeur, type, { habillage }), { actif: () => (noeudAutour(éditeur, type)?.attrs.habillage ?? null) === habillage });
  const bordures = (valeur: string | null, titre: string, i: Icône): DéfBouton => simple(titre, i, () => changerNoeud(éditeur, 'table', { bordures: valeur }), { actif: () => (noeudAutour(éditeur, 'table')?.attrs.bordures ?? null) === valeur });
  const table = (titre: string, i: Icône, commande: 'addRowBefore' | 'addRowAfter' | 'deleteRow' | 'addColumnBefore' | 'addColumnAfter' | 'deleteColumn' | 'mergeCells' | 'splitCell' | 'toggleHeaderRow' | 'toggleHeaderColumn' | 'deleteTable', plus: Partial<DéfBouton> = {}): DéfBouton =>
    simple(titre, i, () => chaîne()[commande]().run(), { action: `table:${commande}`, disponible: () => éditeur.can()[commande](), ...plus });

  const alignements: ÉlémentDeRuban[] = [
    bouton('format:align-left', AlignLeft, fr.toolbar.alignLeft, () => éditeur.isActive({ textAlign: 'left' }), { raccourci: 'Ctrl+Maj+L' }),
    bouton('format:align-center', AlignCenter, fr.toolbar.alignCenter, () => éditeur.isActive({ textAlign: 'center' }), { raccourci: 'Ctrl+Maj+E' }),
    bouton('format:align-right', AlignRight, fr.toolbar.alignRight, () => éditeur.isActive({ textAlign: 'right' }), { raccourci: 'Ctrl+Maj+R' }),
    bouton('format:align-justify', AlignJustify, fr.toolbar.alignJustify, () => éditeur.isActive({ textAlign: 'justify' }), { raccourci: 'Ctrl+Maj+J' }),
  ];

  const menuDeTri = (): Entrée[] => [
    { libellé: 'De A à Z, du plus petit au plus grand', icône: ArrowDownAZ, action: 'format:sort-up', faire: () => trier(éditeur, 1, ui.notify) },
    { libellé: 'De Z à A, du plus grand au plus petit', icône: ArrowDownZA, action: 'format:sort-down', faire: () => trier(éditeur, -1, ui.notify) },
  ];
  return [
    {
      id: 'accueil',
      titre: 'Accueil',
      groupes: [
        {
          titre: 'Presse-papiers',
          icône: Paintbrush,
          contenu: [{ titre: 'Reproduire la mise en forme (double-clic : plusieurs fois)', libellé: 'Pinceau', icône: Paintbrush, grand: true, action: 'format:painter', actif: () => outils.pinceau.actif, faire: () => outils.pinceau.prendre(false) }],
        },
        {
          titre: 'Police',
          icône: Baseline,
          plus: { titre: 'Tous les réglages de police', faire: () => void ouvrirPolice(éditeur) },
          contenu: [
            {
              rangées: [
                [
                  { type: 'liste', titre: fr.toolbar.font, classe: 'tb-font', options: () => optionsDePolices(), valeur: () => policeCourante(éditeur), choisir: (nom) => chaîne().setFontFamily(familleDe(nom)).run(), libre: (saisie) => saisie || null },
                  { type: 'liste', titre: fr.toolbar.size, classe: 'tb-size', options: () => TAILLES_DE_TEXTE.map((t) => ({ valeur: `${t}pt`, libellé: String(t) })), valeur: () => `${tailleCourante(éditeur)}pt`, choisir: (taille) => chaîne().setFontSize(taille).run(), libre: (saisie) => { const t = lireTaille(saisie); return t === null ? null : `${t}pt`; }, écrire: (v) => v.replace(/pt$/, '').replace('.', ',') },
                  simple('Agrandir le texte', AArrowUp, () => changerTaille(éditeur, 1), { raccourci: 'Ctrl+]' }),
                  simple('Réduire le texte', AArrowDown, () => changerTaille(éditeur, -1), { raccourci: 'Ctrl+[' }),
                  { type: 'menu', titre: 'Majuscules et minuscules', icône: CaseSensitive, menu: casses },
                ],
                [
                  bouton('format:bold', Bold, fr.toolbar.bold, actif('bold'), { raccourci: 'Ctrl+G' }),
                  bouton('format:italic', Italic, fr.toolbar.italic, actif('italic'), { raccourci: 'Ctrl+I' }),
                  { type: 'menu', titre: fr.toolbar.underline, icône: Underline, action: 'format:underline', actif: actif('underline'), faire: () => void runAction('format:underline', éditeur, ui), menu: soulignements },
                  bouton('format:strike', Strikethrough, fr.toolbar.strike, actif('strike')),
                  bouton('format:subscript', Subscript, fr.toolbar.subscript, actif('subscript')),
                  bouton('format:superscript', Superscript, fr.toolbar.superscript, actif('superscript')),
                  { type: 'couleur', titre: fr.toolbar.textColor, icône: Baseline, classe: 'tb-text-color', aucune: fr.toolbar.noColor, courante: () => (éditeur.getAttributes('textStyle').color as string | undefined) ?? null, appliquer: (c) => (c ? chaîne().setColor(c).run() : chaîne().unsetColor().run()) },
                  { type: 'couleur', titre: fr.toolbar.highlight, icône: Highlighter, classe: 'tb-highlight', aucune: fr.toolbar.noColor, courante: () => (éditeur.getAttributes('highlight').color as string | undefined) ?? null, appliquer: (c) => (c ? chaîne().setHighlight({ color: c }).run() : chaîne().unsetHighlight().run()) },
                  bouton('format:clear', RemoveFormatting, fr.toolbar.clearFormat),
                ],
              ],
            },
          ],
        },
        {
          titre: 'Paragraphe',
          icône: AlignLeft,
          plus: { titre: 'Tous les réglages de paragraphe', faire: () => void ouvrirParagraphe(éditeur) },
          contenu: [
            {
              rangées: [
                [
                  { type: 'menu', titre: fr.toolbar.bulletList, icône: List, action: 'format:bullet-list', actif: actif('bulletList'), faire: () => void runAction('format:bullet-list', éditeur, ui), menu: puces },
                  { type: 'menu', titre: fr.toolbar.orderedList, icône: ListOrdered, action: 'format:ordered-list', actif: actif('orderedList'), faire: () => void runAction('format:ordered-list', éditeur, ui), menu: numéros },
                  bouton('format:task-list', ListTodo, fr.toolbar.taskList, actif('taskList')),
                  simple('Diminuer le retrait', Outdent, () => { if (!chaîne().liftListItem('listItem').run()) chaîne().décaler(-1).run(); }, { raccourci: 'Maj+Tab' }),
                  simple('Augmenter le retrait', Indent, () => { if (!chaîne().sinkListItem('listItem').run()) chaîne().décaler(1).run(); }, { raccourci: 'Ctrl+M' }),
                  bouton('format:blockquote', Quote, fr.toolbar.quote, actif('blockquote')),
                ],
                [
                  ...alignements,
                  { type: 'menu', titre: fr.toolbar.lineHeight, icône: Pilcrow, classe: 'tb-lineheight', menu: interlignes },
                  { type: 'couleur', titre: 'Couleur de fond du paragraphe', icône: PaintBucket, classe: 'tb-para-fond', aucune: 'Aucune', courante: () => (paragraphe().fond as string | null) ?? null, appliquer: (c) => chaîne().setParagraphe({ fond: c }).run() },
                  { type: 'menu', titre: 'Bordure du paragraphe', icône: Square, menu: () => [[null, 'Aucune'], ['cadre', 'Cadre'], ['bas', 'Trait en bas'], ['haut', 'Trait en haut'], ['gauche', 'Trait à gauche']].map(([b, libellé]): Entrée => ({ libellé: libellé!, cochée: (paragraphe().bordure ?? null) === b, faire: () => chaîne().setParagraphe({ bordure: b }).run() })) },
                  { type: 'menu', titre: 'Trier', icône: ArrowDownAZ, classe: 'tb-trier', menu: menuDeTri },
                ],
              ],
            },
          ],
        },
        {
          titre: 'Styles',
          icône: Heading,
          contenu: [{ type: 'libre', titre: 'Styles', element: galerie, refresh: majGalerie }, { type: 'menu', titre: 'Tous les styles', classe: 'tb-style', contenu: menuDesStyles }],
        },
        {
          titre: 'Édition',
          icône: Search,
          contenu: [{ rangées: [[bouton('edit:find', Search, 'Rechercher', undefined, { libellé: 'Rechercher', raccourci: 'Ctrl+F' })], [bouton('edit:replace', Replace, 'Remplacer', undefined, { libellé: 'Remplacer', raccourci: 'Ctrl+H' })]] }],
        },
      ],
    },
    {
      id: 'insertion',
      titre: 'Insertion',
      groupes: [
        { titre: 'Pages', contenu: [grand('insert:page-break', SeparatorHorizontal, `${fr.toolbar.pageBreak} (Ctrl+Entrée)`, 'Saut de page')] },
        { titre: 'Tableaux', contenu: [{ type: 'menu', titre: fr.toolbar.table, icône: IcôneTableau, libellé: 'Tableau', grand: true, classe: 'tb-table', contenu: (fermer) => grilleDeTableau((r, c) => { fermer(); insérerTableau(r, c); }) }, { titre: 'Faire un tableau avec les lignes choisies', libellé: 'Convertir en tableau', icône: TableProperties, grand: true, action: 'insert:text-to-table', faire: () => enTableau(éditeur, ui.notify) }] },
        { titre: 'Illustrations', contenu: [grand('insert:image', IcôneImage, fr.toolbar.image, 'Image'), { titre: 'Insérer un graphique', libellé: 'Graphique', icône: BarChart3, grand: true, action: 'insert:chart', faire: () => { if (dessinChoisi(éditeur)) éditeur.commands.setTextSelection(éditeur.state.selection.to); void ouvrirGraphique(éditeur).then(montrerDessin); } }, { type: 'menu', titre: 'Insérer une forme', libellé: 'Formes', icône: Shapes, grand: true, action: 'insert:shape', contenu: (fermer) => galerieDeFormes((c) => { insérerForme(éditeur, c); montrerDessin(); }, fermer, true, false) }, grand('insert:media', Film, fr.toolbar.media, 'Son ou vidéo'), { titre: 'Insérer une zone de texte', libellé: 'Zone de texte', icône: Frame, grand: true, action: 'insert:zone', faire: () => chaîne().insérerZone().run() }] },
        { titre: 'Liens', contenu: [{ ...grand('insert:link', IcôneLien, fr.toolbar.link, 'Lien'), actif: actif('link') }, { titre: 'Ajouter un commentaire', libellé: 'Commentaire', icône: MessageSquarePlus, grand: true, action: 'insert:comment', faire: () => outils.commenter() }] },
        {
          titre: 'En-tête et pied',
          contenu: [
            { titre: "Modifier l'en-tête et le pied de page", libellé: 'En-tête et pied', icône: PanelTop, grand: true, action: 'page:bandes', faire: () => void ouvrirMiseEnPage(éditeur, 'En-tête et pied') },
            { type: 'menu', titre: 'Numéros de page', libellé: 'Numéro de page', icône: Hash, grand: true, classe: 'tb-numeros', menu: numérotation },
          ],
        },
        {
          titre: 'Symboles',
          contenu: [
            grand('insert:math', Sigma, fr.toolbar.math, 'Formule'),
            { type: 'menu', titre: 'Caractères spéciaux', libellé: 'Symbole', icône: Omega, grand: true, classe: 'tb-signes', contenu: () => grilleDeSignes((s) => chaîne().insertContent({ type: 'text', text: s }).run()) },
            grand('insert:date', CalendarDays, fr.toolbar.date, 'Date'),
            grand('insert:hr', Minus, fr.toolbar.hr, 'Ligne'),
          ],
        },
      ],
    },
    {
      id: 'mise-en-page',
      titre: 'Mise en page',
      groupes: [
        {
          titre: 'Mise en page',
          icône: FileText,
          plus: { titre: 'Tous les réglages de la page', faire: () => void ouvrirMiseEnPage(éditeur) },
          contenu: [
            { type: 'menu', titre: 'Marges', libellé: 'Marges', icône: Scaling, grand: true, classe: 'tb-marges', menu: () => [...MARGES.map((m): Entrée => ({ libellé: m.nom, cochée: JSON.stringify(page().marges) === JSON.stringify(m.marges), faire: () => changerPage(éditeur, { marges: m.marges }) })), { séparateur: true }, { libellé: 'Marges personnalisées…', faire: () => void ouvrirMiseEnPage(éditeur) }] },
            { type: 'menu', titre: 'Orientation', libellé: 'Orientation', icône: RectangleVertical, grand: true, classe: 'tb-orientation', menu: () => [{ libellé: 'Portrait', icône: RectangleVertical, cochée: page().hauteur >= page().largeur, faire: () => tournerPage(éditeur, false) }, { libellé: 'Paysage', icône: RectangleHorizontal, cochée: page().largeur > page().hauteur, faire: () => tournerPage(éditeur, true) }] },
            { type: 'menu', titre: 'Format du papier', libellé: 'Format', icône: FileText, grand: true, classe: 'tb-papier', menu: () => [...PAPIERS.map((x): Entrée => ({ libellé: x.nom, cochée: Math.abs(Math.min(page().largeur, page().hauteur) - Math.min(x.largeur, x.hauteur)) < 1 && Math.abs(Math.max(page().largeur, page().hauteur) - Math.max(x.largeur, x.hauteur)) < 1, faire: () => { const paysage = page().largeur > page().hauteur && x.largeur < x.hauteur; changerPage(éditeur, paysage ? { largeur: x.hauteur, hauteur: x.largeur } : { largeur: x.largeur, hauteur: x.hauteur }); } })), { séparateur: true }, { libellé: 'Autres dimensions…', faire: () => void ouvrirMiseEnPage(éditeur) }] },
            { type: 'menu', titre: 'Colonnes', libellé: 'Colonnes', icône: Columns2, grand: true, classe: 'tb-colonnes', menu: () => [
              ...[[1, 'Une seule'], [2, 'Deux'], [3, 'Trois'], [4, 'Quatre']].map(([n, libellé]): Entrée => ({ libellé: String(libellé), cochée: (éditeur.isActive('colonnes') ? Number(éditeur.getAttributes('colonnes').nombre) : 1) === n, faire: () => chaîne().mettreEnColonnes(Number(n)).run() })),
              { séparateur: true },
              { libellé: 'Trait entre les colonnes', disponible: éditeur.isActive('colonnes'), cochée: !!éditeur.getAttributes('colonnes').filet, faire: () => chaîne().updateAttributes('colonnes', { filet: !éditeur.getAttributes('colonnes').filet }).run() },
            ] },
          ],
        },
        {
          titre: 'Fond de page',
          icône: Stamp,
          contenu: [
            { type: 'menu', titre: 'Filigrane', libellé: 'Filigrane', icône: Stamp, grand: true, classe: 'tb-filigrane', menu: () => [...['BROUILLON', 'CONFIDENTIEL', 'COPIE', 'URGENT'].map((f): Entrée => ({ libellé: f, cochée: page().filigrane === f, faire: () => changerPage(éditeur, { filigrane: f }) })), { séparateur: true }, { libellé: 'Autre texte…', faire: () => void ouvrirMiseEnPage(éditeur, 'Fond') }, { libellé: 'Retirer le filigrane', disponible: !!page().filigrane, faire: () => changerPage(éditeur, { filigrane: '' }) }] },
            {
              rangées: [
                [{ type: 'couleur', titre: 'Couleur de la page', icône: PaintBucket, libellé: 'Couleur', aucune: 'Blanc', courante: () => page().fond, appliquer: (c) => changerPage(éditeur, { fond: c }) }],
                [{ type: 'case', titre: 'Cadre autour de la page', cochée: () => page().bordure, basculer: () => changerPage(éditeur, { bordure: !page().bordure }) }],
              ],
            },
          ],
        },
        {
          titre: 'Styles du document',
          contenu: [{ type: 'menu', titre: 'Jeu de styles', libellé: 'Jeu de styles', icône: LayoutTemplate, grand: true, classe: 'tb-jeux', menu: jeux }],
        },
      ],
    },
    {
      id: 'references',
      titre: 'Références',
      groupes: [
        { titre: 'Sommaire', contenu: [grand('insert:toc', ListTree, fr.toolbar.toc, 'Sommaire'), simple('Réglages du sommaire', Settings2, () => void ouvrirSommaire(éditeur), { disponible: () => noeudAutour(éditeur, 'sommaire') !== null })] },
        { titre: 'Notes', contenu: [{ titre: 'Insérer une note de bas de page', libellé: 'Note de bas de page', icône: PanelBottom, grand: true, action: 'insert:note', raccourci: 'Ctrl+Alt+F', faire: () => void ouvrirNote(éditeur, null) }] },
        { titre: 'Légendes', contenu: [{ type: 'menu', titre: 'Insérer une légende', libellé: 'Légende', icône: Captions, grand: true, menu: () => [{ libellé: 'Légende de figure', faire: () => insérerLégende(éditeur, 'Figure') }, { libellé: 'Légende de tableau', faire: () => insérerLégende(éditeur, 'Tableau') }] },
          { type: 'menu', titre: 'Liste des figures ou des tableaux', libellé: 'Liste des figures', icône: ListOrdered, grand: true, classe: 'tb-figures', menu: () => [['Figure', 'Liste des figures'], ['Tableau', 'Liste des tableaux']].map(([genre, titre]) => ({ libellé: titre, faire: () => chaîne().insérerSommaire({ genre, titre }).run() })) }] },
        {
          titre: 'Citations et bibliographie',
          icône: Library,
          contenu: [
            { type: 'menu', titre: 'Insérer une citation', libellé: 'Citation', icône: Quote, grand: true, classe: 'tb-citation', menu: () => menuDesCitations(éditeur) },
            { titre: 'Insérer la bibliographie', libellé: 'Bibliographie', icône: Library, grand: true, action: 'insert:bibliography', faire: () => void ouvrirBibliographie(éditeur) },
            { rangées: [
              [{ type: 'menu', titre: 'Les sources du document', libellé: 'Sources', icône: BookMarked, classe: 'tb-sources', menu: () => menuDesSources(éditeur) }],
              [{ type: 'menu', titre: 'La norme des citations', libellé: 'Norme', icône: Settings2, classe: 'tb-norme', menu: () => menuDesNormes(éditeur) }],
            ] },
          ],
        },
        { titre: 'Renvois', contenu: [{ titre: 'Lien vers un titre ou une légende du document', libellé: 'Renvoi', icône: Crosshair, grand: true, action: 'insert:crossref', faire: () => void ouvrirRenvoi(éditeur, ui.notify) }] },
      ],
    },
    {
      id: 'publipostage',
      titre: 'Publipostage',
      groupes: [
        { titre: 'Liste', icône: Users, contenu: [{ titre: 'Choisir le tableau des noms, adresses… (Excel, Calc, CSV)', libellé: 'Choisir la liste', icône: Users, grand: true, action: 'merge:source', actif: () => listeChoisie(éditeur), faire: () => void choisirListe(éditeur, outils.bridge, ui.notify) }] },
        { titre: 'Champs', icône: TextCursorInput, contenu: [{ type: 'menu', titre: 'Insérer une colonne de la liste dans le texte', libellé: 'Insérer un champ', icône: TextCursorInput, grand: true, classe: 'tb-champ', disponible: () => listeChoisie(éditeur), menu: () => menuDesChamps(éditeur) }] },
        {
          titre: 'Aperçu',
          icône: Eye,
          contenu: [
            { titre: 'Voir le texte rempli', libellé: 'Aperçu', icône: Eye, grand: true, action: 'merge:preview', actif: () => enAperçu(éditeur), disponible: () => listeChoisie(éditeur), faire: () => basculerAperçu(éditeur) },
            { rangées: [[simple('Ligne précédente', ArrowLeftToLine, () => changerDeLigne(éditeur, -1), { libellé: 'Précédent', disponible: () => listeChoisie(éditeur) })], [simple('Ligne suivante', ArrowRightToLine, () => changerDeLigne(éditeur, 1), { libellé: 'Suivant', disponible: () => listeChoisie(éditeur), action: 'merge:next' })]] },
          ],
        },
        { titre: 'Terminer', contenu: [{ titre: 'Écrire un document avec un exemplaire par ligne', libellé: 'Fusionner', icône: Files, grand: true, action: 'merge:finish', disponible: () => listeChoisie(éditeur), faire: () => void terminer(éditeur, outils.bridge, outils.nom(), ui.notify) }] },
      ],
    },
    {
      id: 'revision',
      titre: 'Révision',
      groupes: [
        {
          titre: 'Vérification',
          icône: SpellCheck,
          contenu: [
            { titre: "Souligner les fautes d'orthographe", libellé: 'Orthographe', icône: SpellCheck, grand: true, actif: () => préférences().orthographe, faire: () => changerPréférences({ orthographe: !préférences().orthographe }) },
            { titre: 'Compter les mots', libellé: 'Statistiques', icône: BarChart3, grand: true, action: 'review:stats', faire: () => void ouvrirStatistiques(éditeur) },
            { titre: 'Corriger la typographie pendant la frappe', libellé: 'Typographie', icône: WholeWord, grand: true, actif: () => préférences().typographie, faire: () => changerPréférences({ typographie: !préférences().typographie }) },
          ],
        },
        { titre: 'Écouter', contenu: [{ titre: 'Lire le texte à voix haute', libellé: 'Lire à voix haute', icône: Volume2, grand: true, action: 'review:speak', actif: () => outils.lecture.active, faire: () => outils.lecture.basculer() }] },
        {
          titre: 'Commentaires',
          icône: MessageSquare,
          contenu: [
            { titre: 'Ajouter un commentaire', libellé: 'Nouveau', icône: MessageSquarePlus, grand: true, action: 'review:comment', raccourci: 'Ctrl+Alt+M', faire: () => outils.commenter() },
            {
              rangées: [
                [simple('Commentaire précédent', ArrowUpToLine, () => aller(listerCommentaires(éditeur.state.doc), -1)), simple('Commentaire suivant', ArrowDownToLine, () => aller(listerCommentaires(éditeur.state.doc), 1))],
                [simple('Afficher les commentaires et les modifications', PanelRight, () => outils.relecture.basculer(), { action: 'review:panel', actif: () => outils.relecture.ouvert })],
              ],
            },
          ],
        },
        {
          titre: 'Modifications',
          icône: GitCompareArrows,
          contenu: [
            { titre: 'Suivre les modifications', libellé: 'Suivi', icône: GitCompareArrows, grand: true, action: 'review:track', raccourci: 'Ctrl+Alt+R', actif: () => éditeur.state.doc.attrs.suivi === true, faire: () => chaîne().basculerSuivi().run() },
            { type: 'menu', titre: 'Accepter la modification', libellé: 'Accepter', icône: Check, grand: true, action: 'review:accept', faire: () => trancher(true), menu: () => [{ libellé: 'Accepter et passer à la suivante', icône: Check, faire: () => trancher(true) }, { libellé: 'Tout accepter', icône: CheckCheck, action: 'review:accept-all', faire: () => chaîne().trancher(true).run() }] },
            { type: 'menu', titre: 'Refuser la modification', libellé: 'Refuser', icône: X, grand: true, action: 'review:reject', faire: () => trancher(false), menu: () => [{ libellé: 'Refuser et passer à la suivante', icône: X, faire: () => trancher(false) }, { libellé: 'Tout refuser', action: 'review:reject-all', faire: () => chaîne().trancher(false).run() }] },
          ],
        },
        { titre: 'Comparer', contenu: [{ titre: 'Montrer les différences avec un autre document', libellé: 'Comparer', icône: FileDiff, grand: true, action: 'review:compare', faire: () => void comparerAvec(éditeur, outils.bridge, ui.notify) }] },
      ],
    },
    {
      id: 'affichage',
      titre: 'Affichage',
      groupes: [
        { titre: 'Affichages', contenu: [{ titre: 'Voir le texte sans les pages', libellé: 'Sans pages', icône: BookOpenText, grand: true, action: 'view:web', actif: () => outils.vue.web, faire: () => outils.vue.basculer() }, grand('view:focus', Maximize, 'Mode concentration', 'Concentration')] },
        { titre: 'Afficher', contenu: [{ titre: 'Le plan du document', libellé: 'Plan', icône: PanelLeft, grand: true, action: 'view:outline', actif: () => outils.plan.ouvert, faire: () => outils.plan.basculer() }, { titre: 'La règle', libellé: 'Règle', icône: Ruler, grand: true, action: 'view:ruler', actif: () => préférences().regle, faire: () => changerPréférences({ regle: !préférences().regle }) }] },
        { titre: 'Zoom', contenu: [grand('view:zoom-in', ZoomIn, 'Agrandir', 'Agrandir'), grand('view:zoom-out', ZoomOut, 'Réduire', 'Réduire'), { rangées: [[simple('À la largeur de la fenêtre', AlignHorizontalSpaceAround, () => outils.ajusterZoom('largeur'), { libellé: 'Largeur' })], [simple('Une page entière', FileText, () => outils.ajusterZoom('page'), { libellé: 'Page entière' })]] }] },
        { titre: 'Apparence', contenu: [{ titre: 'Choisir un thème', libellé: 'Thèmes', icône: Palette, grand: true, faire: () => void ouvrirThèmes() }] },
        { titre: 'Impression', contenu: [grand('file:print', Printer, fr.toolbar.print, 'Imprimer')] },
      ],
    },
    {
      id: 'tableau',
      titre: 'Tableau',
      visible: () => éditeur.isActive('table'),
      groupes: [
        {
          titre: 'Lignes et colonnes',
          icône: IcôneTableau,
          contenu: [
            { rangées: [[table(fr.table.rowBefore, ArrowUpToLine, 'addRowBefore', { libellé: 'Ligne au-dessus' })], [table(fr.table.rowAfter, ArrowDownToLine, 'addRowAfter', { libellé: 'Ligne en dessous' })]] },
            { rangées: [[table(fr.table.colBefore, ArrowLeftToLine, 'addColumnBefore', { libellé: 'Colonne à gauche' })], [table(fr.table.colAfter, ArrowRightToLine, 'addColumnAfter', { libellé: 'Colonne à droite' })]] },
            { type: 'menu', titre: 'Supprimer', libellé: 'Supprimer', icône: Trash2, grand: true, menu: () => [{ libellé: fr.table.deleteRow, faire: () => chaîne().deleteRow().run() }, { libellé: fr.table.deleteCol, faire: () => chaîne().deleteColumn().run() }, { libellé: fr.table.deleteTable, faire: () => chaîne().deleteTable().run() }] },
          ],
        },
        { titre: 'Fusionner', contenu: [table(fr.table.merge, TableCellsMerge, 'mergeCells', { libellé: 'Fusionner', grand: true }), table(fr.table.split, TableCellsSplit, 'splitCell', { libellé: 'Fractionner', grand: true })] },
        {
          titre: 'Cellules',
          icône: PaintBucket,
          contenu: [{
            rangées: [
              [{ type: 'couleur', titre: 'Couleur des cellules', icône: PaintBucket, classe: 'tb-cellule-fond', aucune: 'Aucune', courante: couleurDeCellule, appliquer: (c) => chaîne().setCellAttribute('fond', c).run() }, simple('En haut', AlignVerticalJustifyStart, alignerCellules(null)), simple('Au milieu', AlignVerticalJustifyCenter, alignerCellules('middle'), { action: 'table:middle' }), simple('En bas', AlignVerticalJustifyEnd, alignerCellules('bottom'))],
              alignements.map((a) => ({ ...(a as DéfBouton), action: undefined })),
            ],
          }],
        },
        {
          titre: 'Données',
          icône: ArrowDownAZ,
          contenu: [{ rangées: [[{ type: 'menu', titre: 'Trier les lignes d’après cette colonne', libellé: 'Trier', icône: ArrowDownAZ, menu: menuDeTri }], [simple('Remplacer le tableau par son texte', Pilcrow, () => enTexte(éditeur), { libellé: 'Convertir en texte', action: 'table:to-text' })]] }],
        },
        {
          titre: 'Bordures',
          icône: Grid2x2,
          contenu: [{ rangées: [[bordures(null, 'Toutes les bordures', Grid2x2), bordures('aucune', 'Sans bordure', Grid2x2X)], [bordures('exterieures', 'Bordure extérieure', Square), bordures('lignes', 'Entre les lignes seulement', Minus)]] }],
        },
        {
          titre: 'Options',
          icône: Settings2,
          contenu: [{ rangées: [[table(fr.table.header, Heading, 'toggleHeaderRow', { libellé: "Ligne d'en-tête" })], [simple('Même largeur pour toutes les colonnes', Columns2, répartirColonnes, { libellé: 'Répartir les colonnes' })]] }],
        },
      ],
    },
    {
      id: 'image',
      titre: 'Image',
      visible: enImage,
      groupes: [
        { titre: 'Graphique', visible: () => dessinChoisi(éditeur) === 'graphique', contenu: [{ titre: 'Données, type et aspect du graphique', libellé: 'Modifier', icône: BarChart3, grand: true, action: 'chart:edit', faire: () => void ouvrirGraphique(éditeur) }] },
        {
          titre: 'Forme',
          icône: Shapes,
          visible: () => dessinChoisi(éditeur) === 'forme',
          contenu: [
            { titre: 'Texte, couleurs et trait', libellé: 'Modifier', icône: Pencil, grand: true, action: 'shape:edit', faire: () => void ouvrirForme(éditeur) },
            { type: 'menu', titre: 'Changer la forme', libellé: 'Remplacer', icône: Replace, grand: true, action: 'shape:replace', disponible: () => !estLigne(formeChoisie(éditeur)?.id ?? 'line'), contenu: (fermer) => galerieDeFormes((c) => { if ('shape' in c) changerForme(éditeur, { id: c.shape }); }, fermer, false) },
            { rangées: [
              [{ type: 'couleur', titre: 'Fond de la forme', icône: PaintBucket, aucune: 'Aucun fond', courante: () => formeChoisie(éditeur)?.fond ?? null, appliquer: (fond) => changerForme(éditeur, { fond }) }],
              [{ type: 'couleur', titre: 'Contour de la forme', icône: Pencil, aucune: 'Aucun contour', courante: () => formeChoisie(éditeur)?.trait ?? null, appliquer: (trait) => changerForme(éditeur, { trait }) }],
            ] },
          ],
        },
        { titre: 'Place dans le texte', icône: IcôneImage, contenu: [{ rangées: [[habiller('image', null, 'Dans la ligne', TextCursorInput), habiller('image', 'gauche', 'À gauche du texte', AlignLeft)], [habiller('image', 'centre', 'Seule au centre', AlignCenter), habiller('image', 'droite', 'À droite du texte', AlignRight)]] }] },
        { titre: 'Taille', contenu: [{ titre: "Taille et description de l'image", libellé: 'Réglages', icône: Settings2, grand: true, action: 'image:settings', faire: () => void ouvrirImage(éditeur) }, { titre: "Reprendre la taille d'origine", libellé: "Taille d'origine", icône: Scaling, grand: true, faire: () => changerNoeud(éditeur, 'image', { width: null, height: null }) }] },
        {
          titre: 'Retouche',
          visible: () => dessinChoisi(éditeur) === null,
          icône: Crop,
          contenu: [
            { titre: "Garder une partie de l'image", libellé: 'Rogner', icône: Crop, grand: true, action: 'image:crop', faire: () => void retoucherImage(éditeur, 'rogner', ui.notify) },
            { titre: 'Lumière, contraste, couleurs, transparence', libellé: 'Corriger', icône: SunMedium, grand: true, action: 'image:adjust', faire: () => void retoucherImage(éditeur, 'corriger', ui.notify) },
            { type: 'menu', titre: "Pivoter ou retourner l'image", libellé: 'Pivoter', icône: RotateCw, grand: true, classe: 'tb-pivoter', menu: () => ([
              ['Vers la droite', RotateCw, { quart: 1 }], ['Vers la gauche', RotateCcw, { quart: 3 }], ['Retourner de gauche à droite', FlipHorizontal2, { miroir: 'h' }], ['Retourner de haut en bas', FlipVertical2, { miroir: 'v' }],
            ] as [string, Icône, Retouche][]).map(([libellé, icône, r]): Entrée => ({ libellé, icône, faire: () => void retoucherImage(éditeur, r, ui.notify) })) },
          ],
        },
        { titre: 'Légende', contenu: [{ titre: "Écrire une légende sous l'image", libellé: 'Légende', icône: Captions, grand: true, faire: () => insérerLégende(éditeur, 'Figure') }] },
        { titre: 'Supprimer', contenu: [{ titre: "Supprimer l'image", libellé: 'Supprimer', icône: Eraser, grand: true, faire: () => chaîne().deleteSelection().run() }] },
      ],
    },
    {
      id: 'zone',
      titre: 'Zone de texte',
      visible: () => noeudAutour(éditeur, 'zoneTexte') !== null,
      groupes: [
        { titre: 'Place dans la page', icône: Frame, contenu: [{ rangées: [[habiller('zoneTexte', null, 'Sur toute la largeur', TextCursorInput), habiller('zoneTexte', 'gauche', 'À gauche du texte', AlignLeft)], [habiller('zoneTexte', 'centre', 'Au centre', AlignCenter), habiller('zoneTexte', 'droite', 'À droite du texte', AlignRight)]] }] },
        { titre: 'Apparence', icône: PaintBucket, contenu: [
          { type: 'couleur', titre: 'Couleur de fond', icône: PaintBucket, aucune: 'Aucune', courante: () => (noeudAutour(éditeur, 'zoneTexte')?.attrs.fond as string | null) ?? null, appliquer: (c) => changerNoeud(éditeur, 'zoneTexte', { fond: c }) },
          { type: 'couleur', titre: 'Couleur du cadre', icône: Square, aucune: 'Sans cadre', courante: () => (noeudAutour(éditeur, 'zoneTexte')?.attrs.bordure as string | null) ?? null, appliquer: (c) => changerNoeud(éditeur, 'zoneTexte', { bordure: c }) },
          { titre: 'Réglages de la zone de texte', libellé: 'Réglages', icône: Settings2, grand: true, action: 'zone:settings', faire: () => void ouvrirZone(éditeur) },
        ] },
      ],
    },
    {
      id: 'sommaire',
      titre: 'Sommaire',
      visible: () => noeudAutour(éditeur, 'sommaire') !== null,
      groupes: [{ titre: 'Sommaire', contenu: [{ titre: 'Titre et niveaux du sommaire', libellé: 'Réglages', icône: BookMarked, grand: true, faire: () => void ouvrirSommaire(éditeur) }, { titre: 'Supprimer le sommaire', libellé: 'Supprimer', icône: Trash2, grand: true, faire: () => chaîne().deleteSelection().run() }] }],
    },
  ];
}

