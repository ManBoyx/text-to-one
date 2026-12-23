import {
  AArrowDown, AArrowUp, AlignCenter, AlignHorizontalJustifyStart, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDownAZ, ArrowDownToLine, ArrowRightToLine, ArrowUpZA, Banknote,
  BarChart3, Baseline, BetweenHorizontalStart, BetweenVerticalStart, Bold, BookType, BringToFront, Calculator, CalendarDays, ChartArea, ChartColumnStacked, ChartLine, ChartNoAxesColumn, ChartPie, ChartScatter, CheckSquare, Clipboard, ClipboardPaste, Columns3,
  Combine, Copy, CopyMinus, CopyPlus, Crosshair, DecimalsArrowLeft, DecimalsArrowRight, Donut, Eraser, Eye, FileSpreadsheet, Film, FunctionSquare, Funnel, FunnelX, Grid3x3, Image as IcôneImage, IndentDecrease, IndentIncrease, Italic, LayoutTemplate,
  Link, ListChecks, ListFilter, Maximize, MessageSquare, MessageSquarePlus, PaintBucket, Paintbrush, Palette, PanelTop, PanelsTopLeft, Pencil, Percent, Pin, Printer, Proportions, Radar, RectangleHorizontal, RectangleVertical, RefreshCw, RotateCw, Rows3, Scissors, Search,
  SendToBack, Settings2, Sigma, SlidersHorizontal, SplitSquareHorizontal, Square, Strikethrough, Table2, TableProperties, Tag, Tags, Target, Trash2, Type, Underline, WrapText, ZoomIn,
} from 'lucide';
import type { Bordures } from '../../formats/sheet/classeur';
import { catalogue } from '../../formats/sheet/fonctions';
import type { Bord, GraphiqueDeFeuille, RègleDeFormat, Style } from '../../formats/sheet/model';
import { écrireZone } from '../../formats/sheet/model';
import { FORMATS_COURANTS } from '../../formats/sheet/nombres';
import { texteEnCss } from '../../formats/sheet/css';
import type { MenuAction } from '../../shared/bridge';
import { TYPES_DE_GRAPHIQUE } from '../../shared/graphiques';
import { MARGES, PAPIERS } from '../../shared/mise-en-page';
import { fr } from '../fr';
import { créerPalette } from '../ui/color-button';
import { el, icône } from '../ui/dom';
import type { Entrée } from '../ui/menu';
import { TAILLES_DE_TEXTE, chargerPolices, familleDe, lireTaille, optionsDePolices } from '../ui/polices';
import type { DéfBouton, DéfMenu, Icône, Onglet } from '../ui/ruban';
import { ouvrirThèmes } from '../ui/theme-dialog';
import {
  STYLES_DE_CELLULE, TEINTES_DE_TABLEAU, aligner, alignerHauteur, basculer, border, décimales, décalerCellules, effacer, estFusionnée, exempleDeFormat, figer, filtrer, formatActif, formaterEn, fusionner, grandir, habillerTableau, masquer, nomDuFormat,
  remplir, retrait, réappliquerFiltre, somme, souligner, styleActif, styler, trierPar, type Pinceau,
} from './actions';
import type { Atelier } from './atelier';
import {
  APPARENCES, NOMS_DE_TRAIT, ajouterNom, gérerNoms, gérerRègles, impressionDe, insérerGraphique, noteSuivante, ouvrirCollageSpécial, ouvrirCroisé, ouvrirDoublons, ouvrirDécoupage, ouvrirFonctions, ouvrirFormatDeCellule, ouvrirLienDeCellule,
  ouvrirMiseEnPage, ouvrirNoteDeCellule, ouvrirObjet, ouvrirRègle, ouvrirTaille, ouvrirTri, ouvrirValeurCible, ouvrirValidation, poserCases, poserRègle, retirerRègles, réglerImpression,
} from './fenetres-tableur';

export interface OutilsDuRuban {
  pinceau: Pinceau;
  /** Les actions qui existent aussi dans les menus du système. */
  menu(action: MenuAction): void;
  image(): void;
  texte(): void;
  barreDeFormule: { visible: boolean; basculer(): void };
  ajusterZoom(): void;
}

/** De petites icônes de bordures : le contour en pointillés, les traits posés en plein. */
const bordure = (d: string): Icône => [['path', { d: 'M4 4h16v16H4zM12 4v16M4 12h16', 'stroke-dasharray': '1 3', 'stroke-width': '1.2' }], ['path', { d, 'stroke-width': '2.2' }]] as unknown as Icône;
const BORDURES: [Bordures, string, Icône][] = [
  ['bas', 'Bordure du bas', bordure('M4 20h16')], ['haut', 'Bordure du haut', bordure('M4 4h16')], ['gauche', 'Bordure de gauche', bordure('M4 4v16')], ['droite', 'Bordure de droite', bordure('M20 4v16')],
  ['aucune', 'Aucune bordure', bordure('')], ['toutes', 'Toutes les bordures', bordure('M4 4h16v16H4zM12 4v16M4 12h16')], ['exterieur', 'Contour', bordure('M4 4h16v16H4z')], ['interieur', 'Bordures intérieures', bordure('M12 4v16M4 12h16')],
  ['horizontales', 'Traits horizontaux', bordure('M4 12h16')], ['verticales', 'Traits verticaux', bordure('M12 4v16')],
];
const ICÔNES_DE_GRAPHIQUE: Record<GraphiqueDeFeuille['type'], Icône> = { colonnes: ChartNoAxesColumn, 'colonnes-empilées': ChartColumnStacked, barres: BarChart3, 'barres-empilées': BarChart3, lignes: ChartLine, aires: ChartArea, secteurs: ChartPie, anneau: Donut, nuage: ChartScatter, radar: Radar };
const NUANCES: [string, string[]][] = [['Rouge, jaune, vert', ['#f8696b', '#ffeb84', '#63be7b']], ['Vert, jaune, rouge', ['#63be7b', '#ffeb84', '#f8696b']], ['Blanc vers bleu', ['#ffffff', '#5b9bd5']], ['Blanc vers rouge', ['#ffffff', '#f8696b']], ['Bleu, blanc, rouge', ['#5b9bd5', '#ffffff', '#f8696b']]];

/** Les onglets du ruban du tableur. */
export function ongletsTableur(atelier: () => Atelier, outils: OutilsDuRuban): Onglet[] {
  void chargerPolices();
  const t = fr.sheet.toolbar;
  const a = atelier;
  const s = (): Style => styleActif(a());
  const feuille = () => a().c.f;
  let trait: Bord = { t: 'thin', c: '#000000' };
  let dernière: Bordures = 'bas';
  const b = (titre: string, icône: Icône, faire: () => void, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, faire, ...plus });
  const grand = (titre: string, icône: Icône, libellé: string, faire: () => void, plus: Partial<DéfBouton> = {}): DéfBouton => b(titre, icône, faire, { grand: true, libellé, ...plus });
  const menu = (titre: string, icône: Icône, entrées: () => Entrée[], plus: Partial<DéfMenu> = {}): DéfMenu => ({ type: 'menu', titre, icône, menu: entrées, ...plus });
  const natif = (action: MenuAction, icône: Icône, titre: string, plus: Partial<DéfBouton> = {}): DéfBouton => b(titre, icône, () => outils.menu(action), { action, ...plus });
  const zone = () => a().grille.zones.map(écrireZone).join(' ');
  const règle = (g: Omit<RègleDeFormat, 'zone'>) => poserRègle(a(), { zone: zone(), ...g });

  /** Les bordures : la grille des côtés, le trait et sa couleur. */
  const menuDesBordures = (fermer: () => void): HTMLElement => {
    const boîte = el('div', 'bordures');
    const grille = el('div', 'bordures-grille');
    for (const [quoi, nom, icon] of BORDURES) {
      const x = el('button', 'tb-btn');
      x.type = 'button';
      x.title = nom;
      x.dataset.bordure = quoi;
      x.setAttribute('aria-label', nom);
      x.append(icône(icon, 18));
      x.addEventListener('click', () => { fermer(); dernière = quoi; border(a(), quoi, trait); });
      grille.append(x);
    }
    const choix = el('select', 'dialog-input');
    choix.setAttribute('aria-label', 'Trait');
    for (const [v, nom] of NOMS_DE_TRAIT) { const o = el('option', '', nom); o.value = v; choix.append(o); }
    choix.value = trait.t;
    choix.addEventListener('change', () => { trait = { ...trait, t: choix.value as Bord['t'] }; });
    boîte.append(grille, choix, el('div', 'menu-titre', 'Couleur du trait'), créerPalette({ aucune: null, courante: () => trait.c ?? '#000000', appliquer: (c) => { trait = { ...trait, c: c ?? '#000000' }; } }, () => {}));
    return boîte;
  };
  const styles = (fermer: () => void): HTMLElement => {
    const boîte = el('div', 'styles-de-cellule');
    for (const x of STYLES_DE_CELLULE) {
      const e = el('button', 'style-de-cellule', x.nom);
      e.type = 'button';
      e.style.cssText = texteEnCss({ ...x.style, t: x.style.t ? 13 : undefined });
      e.addEventListener('click', () => { fermer(); styler(a(), x.style); });
      boîte.append(e);
    }
    return boîte;
  };
  const tableaux = (fermer: () => void): HTMLElement => {
    const boîte = el('div', 'tableaux-tout-faits');
    for (const x of TEINTES_DE_TABLEAU) {
      const e = el('button', 'tableau-tout-fait');
      e.type = 'button';
      e.title = x.nom;
      e.setAttribute('aria-label', `Tableau ${x.nom.toLowerCase()}`);
      for (let i = 0; i < 5; i++) { const l = el('span'); l.style.background = i === 0 ? x.tête : i % 2 ? '#ffffff' : x.bande; l.style.borderColor = x.trait; e.append(l); }
      e.addEventListener('click', () => { fermer(); habillerTableau(a(), x); });
      boîte.append(e);
    }
    return boîte;
  };
  const conditions = (): Entrée[] => [
    { libellé: 'Règles de surbrillance', sous: [
      { libellé: 'Supérieur à…', faire: () => void ouvrirRègle(a(), { type: 'valeur', op: '>' }) }, { libellé: 'Inférieur à…', faire: () => void ouvrirRègle(a(), { type: 'valeur', op: '<' }) }, { libellé: 'Entre…', faire: () => void ouvrirRègle(a(), { type: 'valeur', op: 'entre' }) }, { libellé: 'Égal à…', faire: () => void ouvrirRègle(a(), { type: 'valeur', op: '=' }) },
      { libellé: 'Texte qui contient…', faire: () => void ouvrirRègle(a(), { type: 'texte', op: 'contient' }) }, { libellé: 'Date…', faire: () => void ouvrirRègle(a(), { type: 'date', op: 'aujourdhui' }) }, { libellé: 'Valeurs en double', faire: () => règle({ type: 'doublons', style: APPARENCES[0][2] }) },
    ] },
    { libellé: 'Plus grandes et plus petites', sous: [
      { libellé: 'Les 10 plus grandes', faire: () => règle({ type: 'rang', op: 'haut', n: 10, style: APPARENCES[2][2] }) }, { libellé: 'Les 10 plus petites', faire: () => règle({ type: 'rang', op: 'bas', n: 10, style: APPARENCES[0][2] }) },
      { libellé: 'Au-dessus de la moyenne', faire: () => règle({ type: 'moyenne', op: 'dessus', style: APPARENCES[2][2] }) }, { libellé: 'Sous la moyenne', faire: () => règle({ type: 'moyenne', op: 'dessous', style: APPARENCES[0][2] }) },
    ] },
    { libellé: 'Barres de données', sous: [['Bleu', '#5b9bd5'], ['Vert', '#63be7b'], ['Orange', '#f4b183'], ['Rouge', '#f8696b'], ['Gris', '#a6a6a6']].map(([nom, couleur]) => ({ libellé: nom, faire: () => règle({ type: 'barres', couleur }) })) },
    { libellé: 'Nuances de couleurs', sous: NUANCES.map(([nom, c]) => ({ libellé: nom, faire: () => règle({ type: 'echelle', bornes: c.length === 3 ? [{ t: 'min', c: c[0] }, { t: 'centile', v: 50, c: c[1] }, { t: 'max', c: c[2] }] : [{ t: 'min', c: c[0] }, { t: 'max', c: c[1] }] }) })) },
    { libellé: 'Jeux d’icônes', sous: ([['Flèches', 'fleches'], ['Feux', 'feux'], ['Signes', 'signes'], ['Étoiles', 'etoiles']] as const).map(([nom, jeu]) => ({ libellé: nom, faire: () => règle({ type: 'icones', jeu }) })) },
    { séparateur: true },
    { libellé: 'Nouvelle règle…', faire: () => void ouvrirRègle(a()) },
    { libellé: 'Gérer les règles…', faire: () => void gérerRègles(a()) },
    { libellé: 'Effacer les règles', sous: [{ libellé: 'De la sélection', faire: () => retirerRègles(a(), false) }, { libellé: 'De toute la feuille', faire: () => retirerRègles(a(), true) }] },
  ];
  const sommes = (): Entrée[] => [...([['Somme', 'SOMME'], ['Moyenne', 'MOYENNE'], ['Nombre', 'NB'], ['Plus grande valeur', 'MAX'], ['Plus petite valeur', 'MIN']] as const).map(([libellé, f]) => ({ libellé, faire: () => somme(a(), f) })), { séparateur: true as const }, { libellé: 'Autres fonctions…', faire: () => void ouvrirFonctions(a()) }];
  const graphique = (type: GraphiqueDeFeuille['type']): DéfBouton => b(TYPES_DE_GRAPHIQUE.find(([x]) => x === type)![1], ICÔNES_DE_GRAPHIQUE[type], () => insérerGraphique(a(), type), { action: `sheet:chart-${type.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}` });
  const fonctionsDe = (catégories: string[]): Entrée[] => catalogue().filter((f) => catégories.includes(f.catégorie)).map((f) => ({ libellé: f.nom, titre: f.aide, faire: () => a().saisie.insérerFonction(f.nom) }));
  const catégories = () => [...new Set(catalogue().map((f) => f.catégorie))];
  const objet = () => a().objets.courant;

  return [
    {
      id: 'accueil', titre: 'Accueil',
      groupes: [
        {
          titre: 'Presse-papiers', icône: Clipboard, plus: { titre: 'Collage spécial', faire: () => void ouvrirCollageSpécial(a()) },
          contenu: [
            menu('Coller (Ctrl+V)', ClipboardPaste, () => [
              { libellé: 'Coller', faire: () => void a().presse.demanderCollage() }, { libellé: 'Les valeurs', faire: () => void a().presse.demanderCollage(true) }, { libellé: 'Les formules', disponible: a().presse.plein, faire: () => void a().presse.coller({ quoi: 'formules' }) }, { libellé: 'La mise en forme', disponible: a().presse.plein, faire: () => void a().presse.coller({ quoi: 'formats' }) },
              { libellé: 'Échanger lignes et colonnes', disponible: a().presse.plein, faire: () => void a().presse.coller({ transposer: true }) }, { séparateur: true }, { libellé: 'Collage spécial…', disponible: a().presse.plein, faire: () => void ouvrirCollageSpécial(a()) },
            ], { grand: true, libellé: 'Coller', action: 'edit:paste', faire: () => void a().presse.demanderCollage() }),
            { rangées: [[b('Couper (Ctrl+X)', Scissors, () => a().presse.demander('cut'), { action: 'edit:cut' }), b('Copier (Ctrl+C)', Copy, () => a().presse.demander('copy'), { action: 'edit:copy' })], [b('Reproduire la mise en forme', Paintbrush, () => outils.pinceau.basculer(), { action: 'format:painter', actif: () => outils.pinceau.actif })]] },
          ],
        },
        {
          titre: 'Police', icône: Bold, plus: { titre: 'Format de cellule (Ctrl+1)', faire: () => void ouvrirFormatDeCellule(a()) },
          contenu: [{
            rangées: [
              [
                { type: 'liste', titre: 'Police', classe: 'tb-font', largeur: 138, options: optionsDePolices, valeur: () => s().p ?? a().c.police, choisir: (p) => styler(a(), { p: p === a().c.police ? undefined : p }), libre: (x) => x.trim() || null },
                { type: 'liste', titre: 'Taille', classe: 'tb-size', largeur: 58, options: () => TAILLES_DE_TEXTE.map((n) => ({ valeur: String(n), libellé: String(n) })), valeur: () => String(s().t ?? a().c.taille).replace('.', ','), choisir: (x) => { const n = lireTaille(x); if (n) styler(a(), { t: n === a().c.taille ? undefined : n }); }, libre: (x) => { const n = lireTaille(x); return n ? String(n) : null; } },
                b('Agrandir le texte', AArrowUp, () => grandir(a(), 1), { action: 'format:grow' }), b('Réduire le texte', AArrowDown, () => grandir(a(), -1), { action: 'format:shrink' }),
              ],
              [
                natif('format:bold', Bold, t.bold, { actif: () => !!s().b }), natif('format:italic', Italic, t.italic, { actif: () => !!s().i }),
                menu('Souligner (Ctrl+U)', Underline, () => [{ libellé: 'Simple', cochée: s().u === 'simple', faire: () => souligner(a()) }, { libellé: 'Double', cochée: s().u === 'double', faire: () => souligner(a(), 'double') }], { action: 'format:underline', faire: () => souligner(a()), actif: () => !!s().u }),
                b('Barrer (Ctrl+5)', Strikethrough, () => basculer(a(), 's'), { action: 'format:strike', actif: () => !!s().s }),
                { type: 'menu', titre: 'Bordures', icône: bordure('M4 20h16'), action: 'sheet:borders', contenu: menuDesBordures, faire: () => border(a(), dernière, trait) },
                { type: 'couleur', icône: PaintBucket, titre: t.fillColor, classe: 'tb-fill-color', aucune: t.noColor, courante: () => s().f ?? null, appliquer: (c) => styler(a(), { f: c ?? undefined }) },
                { type: 'couleur', icône: Baseline, titre: t.textColor, classe: 'tb-text-color', aucune: 'Automatique', courante: () => s().c ?? null, appliquer: (c) => styler(a(), { c: c ?? undefined }) },
              ],
            ],
          }],
        },
        {
          titre: 'Alignement', icône: AlignLeft, plus: { titre: 'Format de cellule (Ctrl+1)', faire: () => void ouvrirFormatDeCellule(a()) },
          contenu: [{
            rangées: [
              [
                b('Aligner en haut', AlignVerticalJustifyStart, () => alignerHauteur(a(), 'top'), { actif: () => s().v === 'top', action: 'sheet:top' }), b('Aligner au milieu', AlignVerticalJustifyCenter, () => alignerHauteur(a(), 'middle'), { actif: () => s().v === 'middle', action: 'sheet:middle' }), b('Aligner en bas', AlignVerticalJustifyEnd, () => alignerHauteur(a(), undefined), { actif: () => !s().v, action: 'sheet:bottom' }),
                menu('Orientation du texte', RotateCw, () => ([['Horizontal', 0], ['Incliné vers le haut', 45], ['Incliné vers le bas', -45], ['Vertical vers le haut', 90], ['Vertical vers le bas', -90]] as const).map(([libellé, r]) => ({ libellé, cochée: (s().r ?? 0) === r, faire: () => styler(a(), { r: r || undefined }) }))),
                b('Renvoyer à la ligne', WrapText, () => basculer(a(), 'w'), { actif: () => !!s().w, action: 'sheet:wrap' }),
              ],
              [
                natif('format:align-left', AlignLeft, t.alignLeft, { actif: () => s().a === 'left' }), natif('format:align-center', AlignCenter, t.alignCenter, { actif: () => s().a === 'center' }), natif('format:align-right', AlignRight, t.alignRight, { actif: () => s().a === 'right' }),
                b('Diminuer le retrait', IndentDecrease, () => retrait(a(), -1)), b('Augmenter le retrait', IndentIncrease, () => retrait(a(), 1)),
                menu('Fusionner et centrer', Combine, () => [{ libellé: 'Fusionner et centrer', faire: () => fusionner(a(), 'centrer') }, { libellé: 'Fusionner', faire: () => fusionner(a(), 'tout') }, { libellé: 'Fusionner chaque ligne', faire: () => fusionner(a(), 'lignes') }, { libellé: 'Annuler la fusion', disponible: estFusionnée(a()), faire: () => fusionner(a(), 'défaire') }], { action: 'sheet:merge', faire: () => fusionner(a(), 'centrer'), actif: () => estFusionnée(a()) }),
              ],
            ],
          }],
        },
        {
          titre: 'Nombre', icône: Percent, plus: { titre: 'Format de cellule (Ctrl+1)', faire: () => void ouvrirFormatDeCellule(a()) },
          contenu: [{
            rangées: [
              [{
                type: 'liste', titre: t.format, classe: 'sh-format', largeur: 150, valeur: () => formatActif(a()), écrire: nomDuFormat,
                options: () => FORMATS_COURANTS.map((f) => ({ valeur: f.id, libellé: f.nom, détail: f.id === 'general' ? '' : exempleDeFormat(a(), f.code) })),
                choisir: (v) => formaterEn(a(), FORMATS_COURANTS.find((f) => f.id === v)?.code ?? v),
              }],
              [
                b('Monétaire', Banknote, () => formaterEn(a(), FORMATS_COURANTS.find((f) => f.id === 'compta')!.code), { action: 'sheet:currency' }), b('Pourcentage', Percent, () => formaterEn(a(), '0%'), { action: 'sheet:percent' }), b('Séparateur de milliers', Tag, () => formaterEn(a(), '#,##0.00'), { action: 'sheet:thousands' }),
                b('Ajouter une décimale', DecimalsArrowRight, () => décimales(a(), 1), { action: 'sheet:more-decimals' }), b('Retirer une décimale', DecimalsArrowLeft, () => décimales(a(), -1), { action: 'sheet:less-decimals' }),
              ],
            ],
          }],
        },
        {
          titre: 'Style', icône: Palette,
          contenu: [menu('Mise en forme conditionnelle', TableProperties, conditions, { grand: true, libellé: 'Conditions', action: 'sheet:conditions' }), { type: 'menu', titre: 'Mettre sous forme de tableau', icône: Table2, grand: true, libellé: 'Tableau', action: 'sheet:table', contenu: tableaux }, { type: 'menu', titre: 'Styles de cellule', icône: LayoutTemplate, grand: true, libellé: 'Styles', action: 'sheet:styles', contenu: styles }],
        },
        {
          titre: 'Cellules', icône: Rows3,
          contenu: [{
            rangées: [
              [natif('sheet:insert-row', BetweenHorizontalStart, t.insertRow), natif('sheet:insert-col', BetweenVerticalStart, t.insertCol)],
              [natif('sheet:delete-row', Rows3, t.deleteRow), natif('sheet:delete-col', Columns3, t.deleteCol)],
            ],
          }, menu('Taille, masquer, cellules', SlidersHorizontal, () => [
            { libellé: 'Hauteur de ligne…', faire: () => void ouvrirTaille(a(), 'ligne') }, { libellé: 'Hauteur automatique', faire: () => { const z = a().grille.range(); a().grille.ajuster('r', z.r1); } }, { libellé: 'Largeur de colonne…', faire: () => void ouvrirTaille(a(), 'colonne') },
            { libellé: 'Largeur automatique', faire: () => { const z = a().c.borner(a().grille.range()); for (let k = z.c1; k <= z.c2; k++) a().grille.ajuster('c', k); } },
            { séparateur: true },
            { libellé: 'Masquer les lignes', faire: () => masquer(a(), 'ligne', true) }, { libellé: 'Masquer les colonnes', faire: () => masquer(a(), 'colonne', true) }, { libellé: 'Afficher les lignes masquées', faire: () => masquer(a(), 'ligne', false) }, { libellé: 'Afficher les colonnes masquées', faire: () => masquer(a(), 'colonne', false) },
            { séparateur: true },
            { libellé: 'Insérer des cellules vers le bas', faire: () => décalerCellules(a(), 'bas') }, { libellé: 'Insérer des cellules vers la droite', faire: () => décalerCellules(a(), 'droite') }, { libellé: 'Supprimer et remonter', faire: () => décalerCellules(a(), 'haut') }, { libellé: 'Supprimer et ramener à gauche', faire: () => décalerCellules(a(), 'gauche') },
          ], { grand: true, libellé: 'Format', action: 'sheet:cells' })],
        },
        {
          titre: 'Édition', icône: Sigma,
          contenu: [
            menu('Somme automatique (Alt+=)', Sigma, sommes, { grand: true, libellé: 'Somme', action: 'sheet:sum', faire: () => somme(a()) }),
            { rangées: [
              [b(t.fillDown, ArrowDownToLine, () => remplir(a(), 'bas'), { action: 'sheet:fill-down' }), b('Recopier vers la droite (Ctrl+R)', ArrowRightToLine, () => remplir(a(), 'droite'), { action: 'sheet:fill-right' }), menu('Effacer', Eraser, () => [{ libellé: 'Le contenu', raccourci: 'Suppr', faire: () => outils.menu('sheet:clear') }, { libellé: 'La mise en forme', faire: () => effacer(a(), 'formats') }, { libellé: 'Les notes', faire: () => effacer(a(), 'notes') }, { libellé: 'Les liens', faire: () => effacer(a(), 'liens') }, { libellé: 'Tout', faire: () => effacer(a(), 'tout') }], { action: 'sheet:clear', faire: () => outils.menu('sheet:clear') })],
              [menu('Trier et filtrer', ListFilter, () => [{ libellé: 'Du plus petit au plus grand', icône: ArrowDownAZ, faire: () => trierPar(a(), 1) }, { libellé: 'Du plus grand au plus petit', icône: ArrowUpZA, faire: () => trierPar(a(), -1) }, { libellé: 'Tri personnalisé…', faire: () => void ouvrirTri(a()) }, { séparateur: true }, { libellé: 'Filtrer', raccourci: 'Ctrl+Maj+L', cochée: !!feuille().filtre, faire: () => filtrer(a()) }], { action: 'sheet:sort' }), b('Rechercher et remplacer (Ctrl+F)', Search, () => a().chercher(true), { action: 'edit:find' })],
            ] },
          ],
        },
      ],
    },
    {
      id: 'insertion', titre: 'Insertion',
      groupes: [
        { titre: 'Tableaux', icône: Table2, contenu: [grand('Résumer un tableau dans une nouvelle feuille', Grid3x3, 'Tableau croisé', () => void ouvrirCroisé(a()), { action: 'sheet:pivot' }), { type: 'menu', titre: 'Mettre sous forme de tableau', icône: Table2, grand: true, libellé: 'Tableau', contenu: tableaux }] },
        { titre: 'Graphiques', icône: ChartNoAxesColumn, contenu: [{ rangées: [[graphique('colonnes'), graphique('colonnes-empilées'), graphique('lignes'), graphique('aires'), graphique('secteurs')], [graphique('barres'), graphique('barres-empilées'), graphique('nuage'), graphique('radar'), graphique('anneau')]] }] },
        { titre: 'Illustrations', icône: IcôneImage, contenu: [grand('Image', IcôneImage, 'Image', () => outils.image(), { action: 'sheet:image' }), grand('Zone de texte', Type, 'Zone de texte', () => outils.texte(), { action: 'sheet:textbox' }), natif('sheet:insert-media', Film, t.media, { grand: true, libellé: 'Son ou vidéo' })] },
        { titre: 'Cellule', icône: Link, contenu: [grand('Lien (Ctrl+K)', Link, 'Lien', () => void ouvrirLienDeCellule(a()), { action: 'sheet:link' }), grand('Note (Maj+F2)', MessageSquarePlus, 'Note', () => void ouvrirNoteDeCellule(a()), { action: 'sheet:note' }), grand('Cases à cocher', CheckSquare, 'Case', () => poserCases(a()), { action: 'sheet:checkbox' })] },
      ],
    },
    {
      id: 'mise-en-page', titre: 'Mise en page',
      groupes: [
        {
          titre: 'Page', icône: RectangleVertical, plus: { titre: 'Mise en page', faire: () => void ouvrirMiseEnPage(a()) },
          contenu: [
            menu('Marges', PanelTop, () => [...MARGES.map((m) => ({ libellé: m.nom, faire: () => réglerImpression(a(), { marges: m.marges }) })), { séparateur: true as const }, { libellé: 'Autres marges…', faire: () => void ouvrirMiseEnPage(a()) }], { grand: true, libellé: 'Marges' }),
            menu('Orientation', RectangleHorizontal, () => [{ libellé: 'Portrait', icône: RectangleVertical, cochée: !impressionDe(a()).paysage, faire: () => réglerImpression(a(), { paysage: false }) }, { libellé: 'Paysage', icône: RectangleHorizontal, cochée: impressionDe(a()).paysage, faire: () => réglerImpression(a(), { paysage: true }) }], { grand: true, libellé: 'Orientation', action: 'sheet:orientation' }),
            menu('Papier', Proportions, () => PAPIERS.map((p) => ({ libellé: p.nom, cochée: impressionDe(a()).papier === p.id, faire: () => réglerImpression(a(), { papier: p.id }) })), { grand: true, libellé: 'Papier' }),
            menu('Zone d’impression', Crosshair, () => [{ libellé: 'Imprimer seulement la sélection', faire: () => réglerImpression(a(), { zone: écrireZone(a().c.borner(a().grille.range())) }) }, { libellé: 'Tout imprimer', disponible: !!impressionDe(a()).zone, faire: () => réglerImpression(a(), { zone: undefined }) }], { grand: true, libellé: 'Zone' }),
          ],
        },
        {
          titre: 'Échelle', icône: Maximize,
          contenu: [menu('Mise à l’échelle', Maximize, () => [{ libellé: 'Toutes les colonnes sur une page', cochée: impressionDe(a()).ajuster === 'largeur', faire: () => réglerImpression(a(), { ajuster: 'largeur' }) }, { libellé: 'Toute la feuille sur une page', cochée: impressionDe(a()).ajuster === 'page', faire: () => réglerImpression(a(), { ajuster: 'page' }) }, { libellé: 'Taille réelle', cochée: impressionDe(a()).ajuster === null, faire: () => réglerImpression(a(), { ajuster: null, echelle: 100 }) }], { grand: true, libellé: 'Ajuster' })],
        },
        {
          titre: 'Options de la feuille', icône: Settings2,
          contenu: [
            { rangées: [[{ type: 'case', titre: 'Imprimer le quadrillage', cochée: () => impressionDe(a()).quadrillage, basculer: () => réglerImpression(a(), { quadrillage: !impressionDe(a()).quadrillage }) }], [{ type: 'case', titre: 'Imprimer les en-têtes', cochée: () => impressionDe(a()).entetes, basculer: () => réglerImpression(a(), { entetes: !impressionDe(a()).entetes }) }]] },
            grand('En-tête, pied de page et lignes répétées', PanelsTopLeft, 'En-tête et titres', () => void ouvrirMiseEnPage(a())), grand('Imprimer (Ctrl+P)', Printer, 'Imprimer', () => a().imprimer()),
          ],
        },
        { titre: 'Thème', icône: Palette, contenu: [grand('Thèmes de l’application', Palette, 'Thèmes', () => void ouvrirThèmes())] },
      ],
    },
    {
      id: 'formules', titre: 'Formules',
      groupes: [
        {
          titre: 'Fonctions', icône: FunctionSquare,
          contenu: [
            grand('Insérer une fonction (Maj+F3)', FunctionSquare, 'Insérer une fonction', () => void ouvrirFonctions(a()), { action: 'sheet:function' }), menu('Somme automatique (Alt+=)', Sigma, sommes, { grand: true, libellé: 'Somme', faire: () => somme(a()) }),
            menu('Fonctions par catégorie', BookType, () => catégories().map((c) => ({ libellé: c, sous: () => fonctionsDe([c]) })), { grand: true, libellé: 'Bibliothèque', action: 'sheet:library' }),
            b('Date du jour (Ctrl+;)', CalendarDays, () => a().saisie.insérerFonction('AUJOURDHUI'), { grand: true, libellé: 'Aujourd’hui' }),
          ],
        },
        { titre: 'Noms', icône: Tags, contenu: [grand('Donner un nom à la sélection', Tag, 'Nommer', () => void ajouterNom(a()), { action: 'sheet:name' }), grand('Gestionnaire de noms (Ctrl+F3)', Tags, 'Gérer les noms', () => void gérerNoms(a()), { action: 'sheet:names' })] },
        { titre: 'Affichage et calcul', icône: Calculator, contenu: [grand('Afficher les formules', Eye, 'Formules visibles', () => { a().grille.formules = !a().grille.formules; a().rafraîchir(); }, { actif: () => a().grille.formules, action: 'sheet:show-formulas' }), grand('Valeur cible', Target, 'Valeur cible', () => void ouvrirValeurCible(a()), { action: 'sheet:goal' })] },
      ],
    },
    {
      id: 'données', titre: 'Données',
      groupes: [
        {
          titre: 'Trier et filtrer', icône: ListFilter,
          contenu: [
            { rangées: [[b('Du plus petit au plus grand', ArrowDownAZ, () => trierPar(a(), 1), { action: 'sheet:sort-asc' })], [b('Du plus grand au plus petit', ArrowUpZA, () => trierPar(a(), -1), { action: 'sheet:sort-desc' })]] }, grand('Tri personnalisé', AlignHorizontalJustifyStart, 'Trier', () => void ouvrirTri(a()), { action: 'sheet:sort-dialog' }),
            grand('Filtrer (Ctrl+Maj+L)', Funnel, 'Filtrer', () => filtrer(a()), { action: 'sheet:filter', actif: () => !!feuille().filtre }),
            { rangées: [[b('Effacer les filtres', FunnelX, () => réappliquerFiltre(a(), true), { disponible: () => !!feuille().filtre && Object.keys(feuille().filtre!.colonnes).length > 0 })], [b('Appliquer de nouveau le filtre', RefreshCw, () => réappliquerFiltre(a()), { disponible: () => !!feuille().filtre })]] },
          ],
        },
        {
          titre: 'Outils', icône: ListChecks,
          contenu: [
            grand('Validation des données', ListChecks, 'Validation', () => void ouvrirValidation(a()), { action: 'sheet:validation' }), grand('Supprimer les doublons', CopyMinus, 'Doublons', () => void ouvrirDoublons(a()), { action: 'sheet:duplicates' }), grand('Répartir un texte en colonnes', SplitSquareHorizontal, 'Convertir', () => void ouvrirDécoupage(a()), { action: 'sheet:split' }),
            grand('Tableau croisé', Grid3x3, 'Tableau croisé', () => void ouvrirCroisé(a())), grand('Valeur cible', Target, 'Valeur cible', () => void ouvrirValeurCible(a())),
          ],
        },
      ],
    },
    {
      id: 'révision', titre: 'Révision',
      groupes: [{ titre: 'Notes', icône: MessageSquare, contenu: [grand('Ajouter ou modifier la note', MessageSquarePlus, 'Note', () => void ouvrirNoteDeCellule(a())), grand('Note précédente', MessageSquare, 'Précédente', () => noteSuivante(a(), -1)), grand('Note suivante', MessageSquare, 'Suivante', () => noteSuivante(a(), 1)), grand('Supprimer les notes de la sélection', Trash2, 'Supprimer', () => effacer(a(), 'notes'))] }],
    },
    {
      id: 'affichage', titre: 'Affichage',
      groupes: [
        {
          titre: 'Fenêtre', icône: Pin,
          contenu: [menu('Figer les volets', Pin, () => [{ libellé: 'Figer jusqu’à la cellule choisie', faire: () => figer(a(), 'sélection') }, { libellé: 'Figer la première ligne', faire: () => figer(a(), 'ligne') }, { libellé: 'Figer la première colonne', faire: () => figer(a(), 'colonne') }, { séparateur: true }, { libellé: 'Libérer les volets', disponible: !!feuille().figer, faire: () => figer(a(), 'rien') }], { grand: true, libellé: 'Figer', action: 'sheet:freeze', actif: () => !!feuille().figer })],
        },
        {
          titre: 'Afficher', icône: Eye,
          contenu: [{ rangées: [
            [{ type: 'case', titre: 'Quadrillage', action: 'sheet:gridlines', cochée: () => !feuille().sansQuadrillage, basculer: () => { a().c.changer({ sansQuadrillage: feuille().sansQuadrillage ? undefined : true }); a().changé(); } }, { type: 'case', titre: 'Barre de formule', cochée: () => outils.barreDeFormule.visible, basculer: () => outils.barreDeFormule.basculer() }],
            [{ type: 'case', titre: 'Formules', cochée: () => a().grille.formules, basculer: () => { a().grille.formules = !a().grille.formules; a().rafraîchir(); } }],
          ] }],
        },
        { titre: 'Zoom', icône: ZoomIn, contenu: [grand('Revenir à 100 %', FileSpreadsheet, '100 %', () => a().zoom('reset')), grand('Zoom sur la sélection', ZoomIn, 'Sélection', () => outils.ajusterZoom())] },
        { titre: 'Thème', icône: Palette, contenu: [grand('Thèmes de l’application', Palette, 'Thèmes', () => void ouvrirThèmes())] },
      ],
    },
    {
      id: 'objet', titre: 'Objet', visible: () => !!objet(),
      groupes: [
        {
          titre: 'Graphique', icône: ChartNoAxesColumn,
          contenu: [
            menu('Type de graphique', ChartNoAxesColumn, () => TYPES_DE_GRAPHIQUE.map(([type, libellé]) => ({ libellé, icône: ICÔNES_DE_GRAPHIQUE[type], cochée: objet()?.graphique?.type === type, faire: () => { const o = objet(); if (o?.graphique) a().objets.régler(o.id, { graphique: { ...o.graphique, type } }); } })), { grand: true, libellé: 'Type', action: 'sheet:chart-type', disponible: () => !!objet()?.graphique }),
            menu('Légende', AlignJustify, () => ([['Aucune', 'aucune'], ['En bas', 'bas'], ['À droite', 'droite'], ['En haut', 'haut']] as const).map(([libellé, legende]) => ({ libellé, cochée: (objet()?.graphique?.legende ?? 'bas') === legende, faire: () => { const o = objet(); if (o?.graphique) a().objets.régler(o.id, { graphique: { ...o.graphique, legende } }); } })), { grand: true, libellé: 'Légende', disponible: () => !!objet()?.graphique }),
            grand('Écrire les valeurs sur le graphique', Tag, 'Valeurs', () => { const o = objet(); if (!o?.graphique) return; const { etiquettes, ...reste } = o.graphique; a().objets.régler(o.id, { graphique: etiquettes ? reste : { ...reste, etiquettes: true } }); }, { actif: () => !!objet()?.graphique?.etiquettes, disponible: () => !!objet()?.graphique }),
          ],
        },
        {
          titre: 'Objet', icône: Square,
          contenu: [grand('Modifier (Entrée)', Pencil, 'Modifier', () => { const o = objet(); if (o) void ouvrirObjet(a(), o); }, { action: 'sheet:edit-object' }), { rangées: [[b('Mettre devant', BringToFront, () => a().objets.ordonner(true)), b('Mettre derrière', SendToBack, () => a().objets.ordonner(false))], [b('Dupliquer (Ctrl+D)', CopyPlus, () => a().objets.dupliquer()), b('Supprimer (Suppr)', Trash2, () => a().objets.supprimer(), { action: 'sheet:delete-object' })]] }],
        },
      ],
    },
  ];
}
