import {
  AArrowDown, AArrowUp, AlignCenter, AlignHorizontalDistributeCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart, AlignJustify, AlignLeft, AlignRight, AlignVerticalDistributeCenter, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, ArrowUpToLine,
  BarChart3, Baseline, Bold, BringToFront, CalendarDays, CaseSensitive, ChevronDown as Bas, ChevronUp as Haut, Circle, ClipboardPaste, Columns2, Combine, Contrast, Copy, CopyPlus, Crop, Eraser, EyeOff, FilePlus2, Film, FlipHorizontal2, FlipVertical2, Grid2x2, Group, Hash, Highlighter, Image as IcôneImage, Images, Indent, Italic, LayoutTemplate, Link as IcôneLien, List, ListOrdered, Magnet,
  Maximize, MonitorPlay, MoveHorizontal, MoveVertical, NotebookText, Omega, Outdent, PaintBucket, Paintbrush, Palette, PanelBottom, PanelRight, PenLine, Play, Plus, Presentation, Repeat, Replace, RotateCw, Ruler, Scaling, Scissors, Search, SendToBack, Settings2, Shapes, Sparkles, SplitSquareHorizontal, Square, SquareDashedMousePointer, Strikethrough, Subscript, Sun, Superscript, Table as IcôneTableau, TableCellsMerge, TableCellsSplit, TextCursorInput, Trash2, Type, Underline, Ungroup, UnfoldVertical, ZoomIn,
} from 'lucide';
import { type AnimEffect, type Dash, type NumStyle, type ParaStyle, type RunStyle, type SlideObject, type Stroke, type TableLook, type TransitionType } from '../../formats/slides/model';
import { FORMATS, PALETTES_DE_THÈME, THÈMES, appliquerDisposition, appliquerThème, changerTaille, réinitialiser } from '../../formats/slides/themes';
import { fondDe } from '../../formats/slides/heritage';
import { estLigne } from '../../shared/formes';
import { TYPES_DE_GRAPHIQUE } from '../../shared/graphiques';
import type { MenuAction } from '../../shared/bridge';
import { fr } from '../fr';
import { el } from '../ui/dom';
import type { Entrée } from '../ui/menu';
import { TAILLES_DE_TEXTE, chargerPolices, lireTaille, optionsDePolices } from '../ui/polices';
import { changerPréférences, préférences } from '../ui/preferences';
import type { DéfBouton, DéfMenu, Icône, Onglet, ÉlémentDeRuban } from '../ui/ruban';
import type { Atelier } from './atelier';
import { NOMS_DE_TRANSITION, animAvecDirection, avecDirection } from './animer';
import { boutonCouleur } from './couleur-theme';
import { grilleDeSignes, ouvrirDescription, ouvrirGraphique, ouvrirNuméroDeDépart, ouvrirParagraphe, ouvrirPied, ouvrirTaille, ouvrirThèmePersonnalisé } from './fenetres';
import { galerieDeCouleurs, galerieDeDispositions, galerieDePolices, galerieDeThèmes, grilleDeTableau, tuileDeThème } from './galeries';
import { galerieDeFormes, type ChoixDeForme } from '../ui/formes';
import { choisirImage } from './images';
import type { PressePapiers } from './presse-papiers';
import { agirSurTableau, border, plageDe, type GenreDeBordure } from './tableaux';
import { CÔTÉS, DÉCLENCHEURS, aperçu, aperçuDeTransition, menuDAnimations, type VoletAnimations } from './volet-animations';
import { NOMS_DE_TIRETS, type VoletFormat } from './volet-format';

/** Ce que la session fournit en plus de l'atelier. */
export interface OutilsPrésentation {
  presse: PressePapiers;
  format: VoletFormat;
  animations: VoletAnimations;
  chercher(remplacer: boolean): void;
  nouvelle(disposition?: string): void;
  disposition: { lire(): string; choisir(id: string): void };
  section(quoi: 'ajouter' | 'renommer' | 'retirer'): void;
  masquer(): void;
  insérerTableau(rangées: number, colonnes: number): void;
  insérerGraphique(): void;
  insérerForme(c: ChoixDeForme): void;
  lien(): void;
  présenter(depuis: 'début' | 'ici', présentateur?: boolean): void;
  vue: { trieuse: boolean; notes: boolean; grille: boolean; repères: boolean; aimant: boolean };
  changerVue(quoi: keyof OutilsPrésentation['vue']): void;
  zoomer(pourcent: number | null): void;
}

const PUCES: [string, string][] = [['•', 'Rond plein'], ['◦', 'Rond vide'], ['▪', 'Carré plein'], ['–', 'Tiret'], ['✓', 'Coche'], ['→', 'Flèche'], ['★', 'Étoile'], ['❖', 'Losange']];
const NUMÉROS: [NumStyle, string][] = [['arabicPeriod', '1. 2. 3.'], ['arabicParenR', '1) 2) 3)'], ['alphaUcPeriod', 'A. B. C.'], ['alphaLcParenR', 'a) b) c)'], ['alphaLcPeriod', 'a. b. c.'], ['romanUcPeriod', 'I. II. III.'], ['romanLcPeriod', 'i. ii. iii.']];
const INTERLIGNES = [0.9, 1, 1.15, 1.5, 2, 2.5, 3];
const ÉPAISSEURS = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6];
const STYLES_DE_TABLEAU: [TableLook['style'], string][] = [['aucun', 'Sans style'], ['grille', 'Grille'], ['clair', 'Clair'], ['moyen', 'Moyen'], ['fonce', 'Foncé']];

/** Les onglets du ruban des présentations. */
export function ongletsPrésentation(a: Atelier, o: OutilsPrésentation): Onglet[] {
  void chargerPolices();
  const { scène } = a;
  const b = (titre: string, icône: Icône, faire: () => void, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, faire, ...plus });
  const action = (nom: MenuAction, icône: Icône, titre: string, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, action: nom, faire: () => a.faire(nom), ...plus });
  const menu = (titre: string, icône: Icône, m: () => Entrée[], plus: Partial<DéfMenu> = {}): DéfMenu => ({ type: 'menu', titre, icône, menu: m, ...plus });
  const galerie = (titre: string, icône: Icône, contenu: (fermer: () => void) => HTMLElement, plus: Partial<DéfMenu> = {}): DéfMenu => ({ type: 'menu', titre, icône, contenu, ...plus });

  // L'état du texte est relu une fois par actualisation, pas une fois par bouton.
  let état: ReturnType<typeof scène.étatDuTexte> = null;
  let frais = false;
  const texte = (): typeof état => { if (!frais) { état = scène.étatDuTexte(); frais = true; queueMicrotask(() => { frais = false; }); } return état; };
  const objet = (): SlideObject | null => scène.objetSélectionné();
  const quelque = (): boolean => scène.sélection().length > 0;
  const duTexte = (): boolean => !!texte();
  const styliser = (p: RunStyle | null): void => { scène.styliser(p); if (scène.éditeur) scène.éditeur.vue.focus(); else scène.element.focus(); };
  const para = (p: ParaStyle): void => { scène.paragrapher(({ style }) => ({ style: { ...style, ...p } })); if (scène.éditeur) scène.éditeur.vue.focus(); };
  const bascule = (clé: 'bold' | 'italic' | 'underline' | 'strike') => () => !!texte()?.[clé];
  const thème = () => a.doc.theme;
  const forme = () => { const x = scène.sélection().find((y) => y.type === 'shape' || y.type === 'image'); return x?.type === 'shape' || x?.type === 'image' ? x : null; };

  const tailleTexte = (pas: 1 | -1): void => {
    const t = texte()?.size ?? 18;
    styliser({ size: pas > 0 ? (TAILLES_DE_TEXTE.find((x) => x > t) ?? Math.round(t * 1.15)) : ([...TAILLES_DE_TEXTE].reverse().find((x) => x < t) ?? Math.max(4, t - 1)) });
  };
  const changerCasse = (f: (s: string) => string): void => {
    scène.terminerSaisie();
    scène.modifier((x) => { if (x.type === 'shape') for (const p of x.text?.paragraphs ?? []) for (const r of p.runs) r.text = f(r.text); }, true);
  };
  const contour = (f: (s: Stroke) => void): void => scène.modifierFeuilles((x) => { if (x.type === 'shape' || x.type === 'image') { const s: Stroke = x.stroke ? { ...x.stroke } : { color: 'tx1', width: 1.33 }; f(s); x.stroke = s; } });

  // ---------- Éléments partagés ----------
  const libellé = (texte: string): ÉlémentDeRuban => ({ type: 'libre', element: el('span', 'rb-texte', texte) });
  const remplissage = (classe: string) => boutonCouleur({
    icône: PaintBucket, titre: fr.slides.toolbar.fillColor, classe, aucune: fr.slides.toolbar.noColor, thème, transparence: true, disponible: () => scène.sélection().some((x) => x.type === 'group' || x.type === 'table' || (x.type === 'shape' && !estLigne(x.shape))),
    courante: () => { const x = objet(); const f = x?.type === 'shape' ? x.fill : x?.type === 'table' ? scène.cellulesChoisies(x)[0]?.fill : null; return typeof f === 'string' ? f : null; },
    appliquer: (c) => scène.modifierFeuilles((x) => { if (x.type === 'shape' && !estLigne(x.shape)) x.fill = c; else if (x.type === 'table') for (const y of scène.cellulesChoisies(x)) y.fill = c; }),
    plus: [{ libellé: 'Dégradé ou image…', faire: () => o.format.montrerSection('remplissage') }],
  });
  const contourCouleur = (classe: string) => boutonCouleur({
    icône: PenLine, titre: fr.slides.toolbar.strokeColor, classe, aucune: fr.slides.toolbar.noColor, thème, transparence: true, disponible: () => scène.sélection().some((x) => x.type === 'shape' || x.type === 'image' || x.type === 'group'),
    courante: () => forme()?.stroke?.color ?? null,
    appliquer: (c) => scène.modifierFeuilles((x) => { if (x.type !== 'shape' && x.type !== 'image') return; x.stroke = c ? { width: 1.33, ...x.stroke, color: c } : null; }),
    plus: [{ libellé: 'Tous les réglages…', faire: () => o.format.montrerSection('contour') }],
  });
  const épaisseur = (): Entrée[] => [
    ...ÉPAISSEURS.map((e): Entrée => ({ libellé: `${String(e).replace('.', ',')} pt`, cochée: Math.abs((forme()?.stroke?.width ?? 0) * 0.75 - e) < 0.05, faire: () => contour((s) => { s.width = e / 0.75; }) })),
    { séparateur: true }, { libellé: 'Style du trait', sous: NOMS_DE_TIRETS.map(([d, nom]): Entrée => ({ libellé: nom, cochée: (forme()?.stroke?.dash ?? 'solid') === d, faire: () => contour((s) => { if (d === 'solid') delete s.dash; else s.dash = d as Dash; }) })) },
  ];
  const effets = (): Entrée[] => {
    const ombre = (nom: string, s: SlideObject['shadow']): Entrée => ({ libellé: nom, faire: () => scène.modifierFeuilles((x) => { if (s) x.shadow = { ...s }; else delete x.shadow; }) });
    return [
      { titre: 'Ombre' }, ombre('Aucune', undefined), ombre('Douce', { color: '#000000/30', blur: 14, distance: 4, angle: 90 }), ombre('En bas à droite', { color: '#000000/40', blur: 6, distance: 5, angle: 45 }), ombre('Nette', { color: '#000000/35', blur: 0, distance: 6, angle: 45 }),
      { séparateur: true }, { libellé: 'Halo', cochée: !!objet()?.glow, faire: () => scène.modifierFeuilles((x) => { if (x.glow) delete x.glow; else x.glow = { color: 'accent1/60', size: 10 }; }) }, { libellé: 'Reflet', cochée: !!objet()?.reflection, faire: () => scène.modifierFeuilles((x) => { if (x.reflection) delete x.reflection; else x.reflection = true; }) },
      { séparateur: true }, { libellé: 'Tous les réglages…', faire: () => o.format.montrerSection('effets') },
    ];
  };
  const plusieurs = (): boolean => scène.sélection().length > 1;
  const aligner = (): Entrée[] => [
    { titre: plusieurs() ? 'Entre eux' : 'Sur la diapositive' },
    { libellé: 'À gauche', icône: AlignHorizontalJustifyStart, faire: () => scène.aligner('gauche') }, { libellé: 'Au centre', icône: AlignHorizontalJustifyCenter, faire: () => scène.aligner('centre') }, { libellé: 'À droite', icône: AlignHorizontalJustifyEnd, faire: () => scène.aligner('droite') },
    { séparateur: true }, { libellé: 'En haut', icône: AlignVerticalJustifyStart, faire: () => scène.aligner('haut') }, { libellé: 'Au milieu', icône: AlignVerticalJustifyCenter, faire: () => scène.aligner('milieu') }, { libellé: 'En bas', icône: AlignVerticalJustifyEnd, faire: () => scène.aligner('bas') },
    { séparateur: true }, { libellé: 'Répartir horizontalement', icône: AlignHorizontalDistributeCenter, disponible: scène.sélection().length > 2, faire: () => scène.répartir('x') }, { libellé: 'Répartir verticalement', icône: AlignVerticalDistributeCenter, disponible: scène.sélection().length > 2, faire: () => scène.répartir('y') },
  ];
  const pivoter = (): Entrée[] => [
    { libellé: "D'un quart de tour à droite", icône: RotateCw, faire: () => scène.pivoter(90) }, { libellé: "D'un quart de tour à gauche", faire: () => scène.pivoter(-90) }, { séparateur: true },
    { libellé: 'Retourner horizontalement', icône: FlipHorizontal2, faire: () => scène.retourner('flipH') }, { libellé: 'Retourner verticalement', icône: FlipVertical2, faire: () => scène.retourner('flipV') }, { séparateur: true }, { libellé: "Remettre à l'endroit", faire: () => scène.modifier((x) => { delete x.rot; delete x.flipH; delete x.flipV; }) },
  ];
  const organiser = (): Entrée[] => [
    { titre: 'Ordre' }, { libellé: 'Premier plan', icône: BringToFront, raccourci: 'Ctrl+Maj+↑', faire: () => scène.ordonner('avant') }, { libellé: 'Avancer', raccourci: 'Ctrl+↑', faire: () => scène.ordonner('monter') }, { libellé: 'Reculer', raccourci: 'Ctrl+↓', faire: () => scène.ordonner('descendre') }, { libellé: 'Arrière-plan', icône: SendToBack, raccourci: 'Ctrl+Maj+↓', faire: () => scène.ordonner('arrière') },
    { séparateur: true }, { libellé: 'Grouper', icône: Group, raccourci: 'Ctrl+G', disponible: plusieurs(), faire: () => scène.grouper() }, { libellé: 'Dissocier', icône: Ungroup, raccourci: 'Ctrl+Maj+G', disponible: scène.sélection().some((x) => x.type === 'group'), faire: () => scène.dégrouper() },
    { séparateur: true }, { libellé: 'Aligner', sous: aligner }, { libellé: 'Pivoter', sous: pivoter },
  ];
  const groupeOrganiser = (): Onglet['groupes'][number] => ({
    titre: 'Organiser', icône: Combine,
    contenu: [{ rangées: [
      [action('slides:bring-front', BringToFront, fr.slides.toolbar.bringFront, { disponible: quelque }), action('slides:send-back', SendToBack, fr.slides.toolbar.sendBack, { disponible: quelque }), menu('Aligner', AlignHorizontalJustifyCenter, aligner, { disponible: quelque })],
      [b('Grouper', Group, () => scène.grouper(), { raccourci: 'Ctrl+G', disponible: plusieurs }), b('Dissocier', Ungroup, () => scène.dégrouper(), { raccourci: 'Ctrl+Maj+G', disponible: () => scène.sélection().some((x) => x.type === 'group') }), menu('Pivoter', RotateCw, pivoter, { disponible: quelque })],
    ] }],
    plus: { titre: 'Taille et position', faire: () => o.format.montrerSection('taille') },
  });
  const formes = (plus: Partial<DéfMenu> = {}): DéfMenu => galerie('Formes', Shapes, (fermer) => galerieDeFormes((c) => o.insérerForme(c), fermer), { action: 'slides:shapes', ...plus });
  const nouvelle = (): DéfMenu => galerie(fr.slides.toolbar.newSlide, FilePlus2, (fermer) => galerieDeDispositions(a.doc, undefined, (id) => o.nouvelle(id), fermer), { grand: true, libellé: 'Nouvelle', action: 'slides:new-slide', raccourci: 'Ctrl+M', faire: () => a.faire('slides:new-slide') });

  // ---------- Accueil ----------
  const accueil: Onglet = {
    id: 'accueil', titre: 'Accueil',
    groupes: [
      { titre: 'Presse-papiers', icône: ClipboardPaste, contenu: [b('Coller', ClipboardPaste, () => void o.presse.coller(), { grand: true, libellé: 'Coller', raccourci: 'Ctrl+V' }), { rangées: [
        [b('Couper', Scissors, () => o.presse.couper(), { raccourci: 'Ctrl+X' }), b('Copier', Copy, () => o.presse.copier(), { raccourci: 'Ctrl+C' })],
        [b('Reproduire la mise en forme', Paintbrush, () => scène.prendreAspect(), { action: 'format:painter', actif: () => scène.pinceauActif, disponible: () => scène.pinceauActif || !!objet() }), action('slides:duplicate-object', CopyPlus, fr.slides.toolbar.duplicateObject, { disponible: quelque }), action('slides:delete-object', Trash2, fr.slides.toolbar.deleteObject, { disponible: quelque })],
      ] }] },
      { titre: 'Diapositives', icône: FilePlus2, contenu: [nouvelle(), { rangées: [
        [galerie('Disposition de la diapositive', LayoutTemplate, (fermer) => galerieDeDispositions(a.doc, a.diapo.layout, (id) => a.changer(() => { for (const i of a.choisies()) appliquerDisposition(a.doc, a.doc.slides[i], id); }, 'textes'), fermer), { libellé: 'Disposition', action: 'slides:layout' }), { type: 'liste', titre: fr.slides.toolbar.layout, classe: 'sl-layout', largeur: 132, options: () => [...new Map(a.doc.layouts.map((l) => [COURTS[l.kind] ?? l.id, { valeur: COURTS[l.kind] ?? l.id, libellé: l.name }])).values()], valeur: () => o.disposition.lire(), choisir: (v) => o.disposition.choisir(v) }],
        [b('Réinitialiser la mise en page', Repeat, () => a.changer(() => { for (const i of a.choisies()) réinitialiser(a.doc, a.doc.slides[i]); }, 'textes')), action('slides:duplicate-slide', CopyPlus, fr.slides.toolbar.duplicateSlide), action('slides:delete-slide', Trash2, fr.slides.toolbar.deleteSlide), action('slides:move-up', Haut, fr.slides.toolbar.moveUp, { disponible: () => a.courante > 0 }), action('slides:move-down', Bas, fr.slides.toolbar.moveDown, { disponible: () => a.courante < a.doc.slides.length - 1 }), menu('Section', SplitSquareHorizontal, () => [{ libellé: 'Commencer une section ici…', faire: () => o.section('ajouter') }, { libellé: 'Renommer la section…', disponible: a.doc.slides.slice(0, a.courante + 1).some((d) => d.section !== undefined), faire: () => o.section('renommer') }, { libellé: 'Retirer la section', disponible: a.doc.slides.slice(0, a.courante + 1).some((d) => d.section !== undefined), faire: () => o.section('retirer') }])],
      ] }] },
      { titre: 'Police', icône: Type, contenu: [{ rangées: [
        [
          { type: 'liste', titre: 'Police', classe: 'tb-font', largeur: 138, disponible: duTexte, options: () => [{ valeur: '+titre', libellé: `${thème().titleFont} (titres)`, groupe: 'Thème' }, { valeur: '+texte', libellé: `${thème().bodyFont} (texte)`, groupe: 'Thème' }, ...optionsDePolices().map((x) => ({ ...x, valeur: x.libellé, groupe: 'Toutes' }))], valeur: () => texte()?.font ?? '', écrire: (v) => v, libre: (s) => s || null, choisir: (v) => styliser({ font: v }) },
          { type: 'liste', titre: fr.slides.toolbar.size, classe: 'sl-size', largeur: 58, disponible: duTexte, options: () => TAILLES_DE_TEXTE.map((n) => ({ valeur: String(n), libellé: String(n) })), valeur: () => { const t = texte()?.size; return t ? String(Math.round(t * 10) / 10) : ''; }, écrire: (v) => v.replace('.', ','), libre: (s) => { const n = lireTaille(s); return n ? String(n) : null; }, choisir: (v) => styliser({ size: Number(v) }) },
          b('Agrandir le texte', AArrowUp, () => tailleTexte(1), { disponible: duTexte, raccourci: 'Ctrl+Maj+>' }), b('Réduire le texte', AArrowDown, () => tailleTexte(-1), { disponible: duTexte, raccourci: 'Ctrl+Maj+<' }), action('format:clear', Eraser, 'Effacer la mise en forme', { disponible: duTexte }),
        ],
        [
          action('format:bold', Bold, 'Gras', { raccourci: 'Ctrl+B', actif: bascule('bold'), disponible: duTexte }), action('format:italic', Italic, 'Italique', { raccourci: 'Ctrl+I', actif: bascule('italic'), disponible: duTexte }), action('format:underline', Underline, 'Souligné', { raccourci: 'Ctrl+U', actif: bascule('underline'), disponible: duTexte }), action('format:strike', Strikethrough, 'Barré', { actif: bascule('strike'), disponible: duTexte }),
          menu('Exposant, indice, espacement et casse', CaseSensitive, () => [
            { libellé: 'Exposant', icône: Superscript, cochée: texte()?.script === 'super', faire: () => a.faire('format:superscript') }, { libellé: 'Indice', icône: Subscript, cochée: texte()?.script === 'sub', faire: () => a.faire('format:subscript') }, { séparateur: true },
            { libellé: 'Tout en majuscules', cochée: texte()?.caps === 'all', faire: () => styliser({ caps: texte()?.caps === 'all' ? undefined : 'all' }) }, { libellé: 'Petites capitales', cochée: texte()?.caps === 'small', faire: () => styliser({ caps: texte()?.caps === 'small' ? undefined : 'small' }) },
            { libellé: 'Changer la casse', sous: [{ libellé: 'majuscules → minuscules', faire: () => changerCasse((s) => s.toLocaleLowerCase('fr')) }, { libellé: 'minuscules → MAJUSCULES', faire: () => changerCasse((s) => s.toLocaleUpperCase('fr')) }, { libellé: 'Une Majuscule Par Mot', faire: () => changerCasse((s) => s.replace(/\p{L}[\p{L}'’]*/gu, (m) => m[0].toLocaleUpperCase('fr') + m.slice(1).toLocaleLowerCase('fr'))) }] },
            { séparateur: true }, { titre: 'Espacement des lettres' }, ...([[-1.5, 'Très serré'], [-0.75, 'Serré'], [0, 'Normal'], [1.5, 'Large'], [3, 'Très large']] as const).map(([v, nom]): Entrée => ({ libellé: nom, cochée: (texte()?.spacing ?? 0) === v, faire: () => styliser({ spacing: v || undefined }) })),
          ], { disponible: duTexte }),
          boutonCouleur({ icône: Baseline, titre: fr.slides.toolbar.textColor, classe: 'tb-text-color', aucune: null, thème, disponible: duTexte, courante: () => texte()?.color ?? null, appliquer: (c) => styliser({ color: c ?? undefined }) }),
          boutonCouleur({ icône: Highlighter, titre: 'Surlignage', classe: 'tb-highlight', aucune: 'Aucun surlignage', thème, disponible: duTexte, courante: () => texte()?.highlight ?? null, appliquer: (c) => styliser({ highlight: c ?? undefined }) }),
        ],
      ] }] },
      { titre: 'Paragraphe', icône: AlignLeft, plus: { titre: 'Tous les réglages du paragraphe', faire: () => void ouvrirParagraphe(a) }, contenu: [{ rangées: [
        [
          menu('Puces', List, () => [{ libellé: 'Aucune', faire: () => scène.puces(null) }, ...PUCES.map(([c, nom]): Entrée => ({ libellé: `${c}   ${nom}`, cochée: texte()?.bullet?.char === c, faire: () => scène.puces({ char: c }) }))], { action: 'format:bullet-list', faire: () => a.faire('format:bullet-list'), actif: () => !!texte()?.bullet?.char, disponible: duTexte }),
          menu('Numéros', ListOrdered, () => [{ libellé: 'Aucun', faire: () => scène.puces(null) }, ...NUMÉROS.map(([n, nom]): Entrée => ({ libellé: nom, cochée: texte()?.bullet?.num === n, faire: () => scène.puces({ num: n }) })), { séparateur: true }, { libellé: 'Commencer à…', faire: () => void ouvrirNuméroDeDépart(a) }], { action: 'format:ordered-list', faire: () => a.faire('format:ordered-list'), actif: () => !!texte()?.bullet?.num, disponible: duTexte }),
          b('Diminuer le niveau', Outdent, () => scène.paragrapher(({ level }) => ({ level: level - 1 })), { disponible: () => (texte()?.level ?? 0) > 0 }), b('Augmenter le niveau', Indent, () => scène.paragrapher(({ level }) => ({ level: level + 1 })), { disponible: () => duTexte() && (texte()?.level ?? 0) < 8 }),
          menu('Interligne', UnfoldVertical, () => [...INTERLIGNES.map((n): Entrée => ({ libellé: String(n).replace('.', ','), cochée: Math.abs((texte()?.line ?? 1) - n) < 0.01, faire: () => para({ line: n, lineExact: undefined }) })), { séparateur: true }, { libellé: 'Espace avant et après…', faire: () => void ouvrirParagraphe(a) }], { disponible: duTexte }),
        ],
        [
          ...([['left', AlignLeft, 'Aligner à gauche'], ['center', AlignCenter, 'Centrer'], ['right', AlignRight, 'Aligner à droite'], ['justify', AlignJustify, 'Justifier']] as const).map(([v, i, titre]) => action(`format:align-${v}`, i, titre, { actif: () => texte()?.align === v, disponible: duTexte })),
          menu('Position du texte dans la forme', AlignVerticalJustifyCenter, () => [
            ...([['top', 'En haut', AlignVerticalJustifyStart], ['middle', 'Au milieu', AlignVerticalJustifyCenter], ['bottom', 'En bas', AlignVerticalJustifyEnd]] as const).map(([v, nom, i]): Entrée => ({ libellé: nom, icône: i, cochée: texte()?.anchor === v, faire: () => scène.disposerTexte({ anchor: v }) })),
            { séparateur: true }, { libellé: 'Colonnes', icône: Columns2, sous: [1, 2, 3].map((n): Entrée => ({ libellé: n === 1 ? 'Une colonne' : `${n} colonnes`, cochée: (texte()?.columns ?? 1) === n, faire: () => scène.disposerTexte({ columns: n > 1 ? n : undefined }) })) },
            { libellé: 'Sens du texte', sous: ([[undefined, 'Horizontal'], ['vert', 'Pivoté à droite'], ['vert270', 'Pivoté à gauche']] as const).map(([v, nom]): Entrée => ({ libellé: nom, cochée: texte()?.vert === v, faire: () => scène.disposerTexte({ vert: v }) })) },
          ], { disponible: duTexte }),
        ],
      ] }] },
      { titre: 'Dessin', icône: Shapes, contenu: [formes({ grand: true, libellé: 'Formes' }), { rangées: [
        [remplissage('tb-fill-color'), contourCouleur('tb-stroke-color')],
        [menu('Organiser', Combine, organiser, { disponible: quelque }), menu('Effets', Sparkles, effets, { disponible: quelque })],
      ] }], plus: { titre: 'Volet Format', faire: () => o.format.basculer() } },
      { titre: 'Édition', icône: Search, contenu: [{ rangées: [
        [b('Rechercher', Search, () => o.chercher(false), { action: 'edit:find', raccourci: 'Ctrl+F' }), b('Remplacer', Replace, () => o.chercher(true), { action: 'edit:replace', raccourci: 'Ctrl+H' })],
        [b('Tout sélectionner', SquareDashedMousePointer, () => { scène.toutSélectionner(); scène.element.focus(); }, { raccourci: 'Ctrl+A' })],
      ] }] },
    ],
  };

  // ---------- Insertion ----------
  const insertion: Onglet = {
    id: 'insertion', titre: 'Insertion',
    groupes: [
      { titre: 'Diapositives', icône: FilePlus2, contenu: [galerie(fr.slides.toolbar.newSlide, FilePlus2, (fermer) => galerieDeDispositions(a.doc, undefined, (id) => o.nouvelle(id), fermer), { grand: true, libellé: 'Nouvelle' })] },
      { titre: 'Contenu', icône: IcôneTableau, contenu: [
        galerie('Tableau', IcôneTableau, (fermer) => grilleDeTableau((r, c) => o.insérerTableau(r, c), fermer), { grand: true, libellé: 'Tableau', action: 'insert:table' }), action('slides:insert-image', IcôneImage, fr.slides.toolbar.insertImage, { grand: true, libellé: 'Image' }), b('Insérer un graphique', BarChart3, () => o.insérerGraphique(), { grand: true, libellé: 'Graphique', action: 'slides:insert-chart' }), action('slides:insert-media', Film, fr.slides.toolbar.insertMedia, { grand: true, libellé: 'Son, vidéo' }),
      ] },
      { titre: 'Formes', icône: Shapes, contenu: [formes({ grand: true, libellé: 'Formes' }), { rangées: [
        [action('slides:insert-rect', Square, fr.slides.toolbar.insertRect), action('slides:insert-ellipse', Circle, fr.slides.toolbar.insertEllipse)],
        [b('Trait', MoveHorizontal, () => o.insérerForme({ shape: 'line' }), { actif: () => scène.outilActif?.type === 'forme' && scène.outilActif.shape === 'line' }), b('Dessin à main levée', PenLine, () => o.insérerForme({ libre: true }), { actif: () => scène.outilActif?.type === 'libre' })],
      ] }] },
      { titre: 'Texte', icône: TextCursorInput, contenu: [action('slides:insert-text', TextCursorInput, fr.slides.toolbar.insertText, { grand: true, libellé: 'Zone de texte' }), b('En-tête et pied de page', PanelBottom, () => void ouvrirPied(a), { grand: true, libellé: 'Pied de page' }), { rangées: [
        [b('Numéro de diapositive', Hash, () => (scène.éditeur ? scène.éditeur.insérerChamp('slidenum') : void ouvrirPied(a))), b('Date', CalendarDays, () => (scène.éditeur ? scène.éditeur.insérerChamp('date') : void ouvrirPied(a)), { action: 'insert:date' })],
        [galerie('Caractère spécial', Omega, () => grilleDeSignes((s) => { if (scène.éditeur) { scène.éditeur.écrire(s); scène.éditeur.vue.focus(); } else a.notifier({ kind: 'info', text: "Place d'abord le curseur dans un texte." }); })), b('Lien', IcôneLien, () => o.lien(), { action: 'insert:link', raccourci: 'Ctrl+K', disponible: quelque })],
      ] }] },
    ],
  };

  // ---------- Conception ----------
  const bande = el('div', 'galerie-themes');
  for (const t of THÈMES) bande.append(tuileDeThème(t.id, t.name, 88, () => changerThème(t.id)));
  const changerThème = (id: string): void => a.changer(() => appliquerThème(a.doc, id), 'textes');
  const conception: Onglet = {
    id: 'conception', titre: 'Conception',
    groupes: [
      { titre: 'Thèmes', icône: Palette, contenu: [{ type: 'libre', titre: 'Thèmes', element: bande, refresh: () => { for (const t of bande.children as HTMLCollectionOf<HTMLElement>) t.setAttribute('aria-pressed', String(t.dataset.theme === a.doc.theme.id)); } }, galerie('Tous les thèmes', Palette, (fermer) => galerieDeThèmes(a.doc.theme.id, changerThème, fermer), { grand: true, libellé: 'Tous' })] },
      { titre: 'Variantes', icône: Settings2, contenu: [{ rangées: [
        [galerie('Couleurs du thème', Palette, (fermer) => galerieDeCouleurs((i) => a.changer(() => { a.doc.theme = { ...a.doc.theme, colors: { ...PALETTES_DE_THÈME[i].colors } }; }, 'tout'), fermer), { libellé: 'Couleurs' })],
        [galerie('Polices du thème', Type, (fermer) => galerieDePolices((titleFont, bodyFont) => a.changer(() => { a.doc.theme = { ...a.doc.theme, titleFont, bodyFont }; }, 'textes'), fermer), { libellé: 'Polices' })],
      ] }, b('Personnaliser le thème', Settings2, () => void ouvrirThèmePersonnalisé(a), { grand: true, libellé: 'Personnaliser' })] },
      { titre: 'Diapositive', icône: Scaling, contenu: [
        menu('Taille des diapositives', Scaling, () => [...FORMATS.map((f): Entrée => ({ libellé: f.nom, cochée: Math.abs(f.w - a.doc.width) < 2 && Math.abs(f.h - a.doc.height) < 2, faire: () => a.changer(() => changerTaille(a.doc, f.w, f.h), 'textes') })), { séparateur: true }, { libellé: 'Personnalisée…', faire: () => void ouvrirTaille(a) }], { grand: true, libellé: 'Taille' }),
        { rangées: [[libellé('Arrière-plan')], [boutonCouleur({ icône: PaintBucket, titre: fr.slides.toolbar.background, classe: 'tb-background', aucune: 'Fond du thème', thème, courante: () => { const f = fondDe(a.doc, a.diapo); return typeof f === 'string' ? f : null; }, appliquer: (c) => a.changer(() => { for (const i of a.choisies()) { if (c) a.doc.slides[i].background = c; else delete a.doc.slides[i].background; } }, 'tout'), plus: [{ libellé: 'Dégradé ou image…', faire: () => { scène.sélectionner(null); o.format.montrerSection('fond'); } }] })]] },
      ] },
    ],
  };

  // ---------- Transitions ----------
  const transition = () => a.diapo.transition;
  const transiter = (f: (t: NonNullable<ReturnType<typeof transition>>) => void, voir = true): void => {
    a.changer(() => {
      for (const i of a.choisies()) {
        const d = a.doc.slides[i];
        const t = { type: null, duration: 600, ...d.transition } as NonNullable<ReturnType<typeof transition>>;
        f(t);
        if (!t.type && t.after === undefined && !t.noClick) delete d.transition; else d.transition = t;
      }
    }, 'tout');
    if (voir) aperçuDeTransition(a);
  };
  const secondes = (classe: string, titre: string, valeur: () => number | undefined, changer: (ms: number | null) => void, disponible: () => boolean): ÉlémentDeRuban => ({
    type: 'liste', titre, classe, largeur: 78, disponible, options: () => [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10].map((s) => ({ valeur: String(s), libellé: `${String(s).replace('.', ',')} s` })), valeur: () => { const v = valeur(); return v === undefined ? '' : String(Math.round(v / 10) / 100); }, écrire: (v) => (v ? `${v.replace('.', ',')} s` : ''), libre: (s) => { const n = Number(s.replace(',', '.').replace(/\s*s$/, '')); return s && Number.isFinite(n) && n >= 0 && n <= 3600 ? String(n) : null; }, choisir: (v) => changer(v === '' ? null : Number(v) * 1000),
  });
  const animée = (): boolean => !!transition()?.type;
  const transitions: Onglet = {
    id: 'transitions', titre: 'Transitions',
    groupes: [
      { titre: 'Aperçu', icône: Play, contenu: [b("Lire l'aperçu", Play, () => aperçuDeTransition(a), { grand: true, libellé: 'Aperçu', disponible: animée })] },
      { titre: 'Vers cette diapositive', icône: Sparkles, contenu: [
        { rangées: [NOMS_DE_TRANSITION.slice(0, 7), NOMS_DE_TRANSITION.slice(7)].map((l) => l.map(([id, nom]): DéfBouton => ({ titre: `Transition : ${nom}`, libellé: nom, action: `transition:${id ?? 'aucune'}`, classe: 'rb-choix', actif: () => (transition()?.type ?? null) === id, faire: () => transiter((t) => { t.type = id as TransitionType | null; if (avecDirection(id)) t.dir ??= 'l'; else delete t.dir; }) }))) },
        menu('Direction', MoveHorizontal, () => ([['l', 'Vers la gauche'], ['r', 'Vers la droite'], ['u', 'Vers le haut'], ['d', 'Vers le bas']] as const).map(([d, nom]): Entrée => ({ libellé: nom, cochée: (transition()?.dir ?? 'l') === d, faire: () => transiter((t) => { t.dir = d; }) })), { grand: true, libellé: 'Direction', disponible: () => avecDirection(transition()?.type) }),
      ] },
      { titre: 'Minutage', icône: Settings2, contenu: [
        { rangées: [
          [libellé('Durée'), secondes('sl-duree', 'Durée de la transition', () => (animée() ? transition()!.duration : undefined), (ms) => transiter((t) => { t.duration = ms ?? 600; }), animée)],
          [{ type: 'case', titre: 'Avancer au clic', cochée: () => !transition()?.noClick, basculer: () => transiter((t) => { if (t.noClick) delete t.noClick; else t.noClick = true; }, false) }],
        ] },
        { rangées: [
          [{ type: 'case', titre: 'Avancer après', cochée: () => transition()?.after !== undefined, basculer: () => transiter((t) => { if (t.after === undefined) t.after = 5000; else delete t.after; }, false) }],
          [secondes('sl-apres', 'Passer seule à la suivante après', () => transition()?.after, (ms) => transiter((t) => { if (ms === null) delete t.after; else t.after = ms; }, false), () => transition()?.after !== undefined)],
        ] },
        b('Appliquer cette transition à toutes les diapositives', Copy, () => { const t = transition(); a.changer(() => { for (const d of a.doc.slides) { if (t) d.transition = { ...t }; else delete d.transition; } }, 'tout'); a.notifier({ kind: 'info', text: t?.type ? 'Transition appliquée à toutes les diapositives.' : 'Transitions retirées de toutes les diapositives.' }); }, { grand: true, libellé: 'Appliquer partout' }),
      ] },
    ],
  };

  // ---------- Animations ----------
  const anim = () => o.animations.courante();
  const effet = (k: 'entr' | 'emph' | 'exit', e: AnimEffect): (() => void) => () => { menuDAnimations(a).find((x) => x.action === `anim:${k}:${e}`)?.faire?.(); };
  const animations: Onglet = {
    id: 'animations', titre: 'Animations',
    groupes: [
      { titre: 'Aperçu', icône: Play, contenu: [b('Lire les animations', Play, () => aperçu(a), { grand: true, libellé: 'Aperçu', disponible: () => !!a.diapo.anims?.length })] },
      { titre: 'Animation', icône: Sparkles, contenu: [
        menu('Ajouter une animation', Plus, () => menuDAnimations(a), { grand: true, libellé: 'Ajouter', action: 'slides:add-animation', disponible: quelque }),
        { rangées: [
          (['appear', 'fade', 'fly', 'wipe'] as const).map((e): DéfBouton => ({ titre: `Entrée : ${NOMS_COURTS[e]}`, libellé: NOMS_COURTS[e], classe: 'rb-choix', disponible: quelque, actif: () => anim()?.kind === 'entr' && anim()?.effect === e, faire: effet('entr', e) })),
          (['zoom', 'float', 'split', 'bounce'] as const).map((e): DéfBouton => ({ titre: `Entrée : ${NOMS_COURTS[e]}`, libellé: NOMS_COURTS[e], classe: 'rb-choix', disponible: quelque, actif: () => anim()?.kind === 'entr' && anim()?.effect === e, faire: effet('entr', e) })),
        ] },
        menu("Direction de l'effet", MoveVertical, () => CÔTÉS.map(([d, nom]): Entrée => ({ libellé: `Depuis ${nom.toLowerCase()}`, cochée: (anim()?.dir ?? 'd') === d, faire: () => { o.animations.modifier((x) => { x.dir = d; }); aperçu(a, [anim()!]); } })), { grand: true, libellé: 'Direction', disponible: () => !!anim() && animAvecDirection(anim()!) }),
      ] },
      { titre: 'Minutage', icône: Settings2, contenu: [{ rangées: [
        [libellé('Départ'), { type: 'liste', titre: "Départ de l'animation", classe: 'sl-depart', largeur: 156, disponible: () => !!anim(), options: () => DÉCLENCHEURS.map(([valeur, l]) => ({ valeur, libellé: l })), valeur: () => anim()?.trigger ?? '', choisir: (v) => o.animations.modifier((x) => { x.trigger = v as 'click'; }) }],
        [libellé('Durée'), secondes('sl-duree-anim', "Durée de l'animation", () => anim()?.duration, (ms) => o.animations.modifier((x) => { x.duration = ms ?? 500; }), () => !!anim() && anim()!.effect !== 'appear'), libellé('Attente'), secondes('sl-attente', "Attente avant l'animation", () => (anim() ? (anim()!.delay ?? 0) : undefined), (ms) => o.animations.modifier((x) => { if (ms) x.delay = ms; else delete x.delay; }), () => !!anim())],
      ] }] },
      { titre: 'Avancé', icône: PanelRight, contenu: [b('Volet Animations', PanelRight, () => o.animations.basculer(), { grand: true, libellé: 'Volet', action: 'slides:animations-pane', actif: () => o.animations.ouvert }), b("Retirer les animations de l'objet", Trash2, () => a.changer(() => { const ids = new Set(scène.sélection().map((x) => x.id)); a.diapo.anims = (a.diapo.anims ?? []).filter((x) => !ids.has(x.target)); if (!a.diapo.anims.length) delete a.diapo.anims; }), { grand: true, libellé: 'Retirer', disponible: () => !!anim() })] },
    ],
  };

  // ---------- Diaporama et affichage ----------
  const diaporama: Onglet = {
    id: 'diaporama', titre: 'Diaporama',
    groupes: [
      { titre: 'Lancer', icône: Presentation, contenu: [
        b('Présenter depuis le début', Presentation, () => o.présenter('début'), { grand: true, libellé: 'Depuis le début', raccourci: 'F5', action: 'slides:present-start' }), action('slides:present', Play, 'Présenter à partir de cette diapositive', { grand: true, libellé: "D'ici", raccourci: 'Maj+F5' }),
        b('Mode présentateur : notes et chronomètre pour toi, diapositives dans une autre fenêtre', MonitorPlay, () => o.présenter('ici', true), { grand: true, libellé: 'Présentateur', action: 'slides:presenter', raccourci: 'Alt+F5' }),
      ] },
      { titre: 'Réglages', icône: Settings2, contenu: [b('Masquer la diapositive pendant le diaporama', EyeOff, () => o.masquer(), { grand: true, libellé: 'Masquer', actif: () => !!a.diapo.hidden }), { rangées: [[{ type: 'case', titre: 'Recommencer à la fin', cochée: () => !!a.doc.loop, basculer: () => a.changer(() => { if (a.doc.loop) delete a.doc.loop; else a.doc.loop = true; }) }]] }] },
    ],
  };
  const vue = (id: keyof OutilsPrésentation['vue'], titre: string, nom: string): ÉlémentDeRuban => ({ type: 'case', titre, action: `slides:view-${nom}`, cochée: () => o.vue[id], basculer: () => o.changerVue(id) });
  const affichage: Onglet = {
    id: 'affichage', titre: 'Affichage',
    groupes: [
      { titre: 'Vues', icône: Images, contenu: [b('Affichage normal', PanelRight, () => { if (o.vue.trieuse) o.changerVue('trieuse'); }, { grand: true, libellé: 'Normal', actif: () => !o.vue.trieuse }), b('Trieuse de diapositives', Grid2x2, () => { if (!o.vue.trieuse) o.changerVue('trieuse'); }, { grand: true, libellé: 'Trieuse', action: 'slides:sorter', actif: () => o.vue.trieuse }), b("Notes de l'orateur", NotebookText, () => o.changerVue('notes'), { grand: true, libellé: 'Notes', action: 'slides:notes', actif: () => o.vue.notes })] },
      { titre: 'Afficher', icône: Ruler, contenu: [{ rangées: [
        [{ type: 'case', titre: 'Règle', action: 'slides:view-ruler', cochée: () => préférences().regle, basculer: () => changerPréférences({ regle: !préférences().regle }) }, vue('grille', 'Quadrillage', 'grid')], [vue('repères', 'Repères', 'guides'), vue('aimant', 'Aimanter', 'snap')],
      ] }, menu('Repères', Magnet, () => [{ libellé: 'Ajouter un repère vertical', faire: () => a.changer(() => { a.doc.guides = { v: [...(a.doc.guides?.v ?? []), a.doc.width / 2], h: a.doc.guides?.h ?? [] }; }) }, { libellé: 'Ajouter un repère horizontal', faire: () => a.changer(() => { a.doc.guides = { v: a.doc.guides?.v ?? [], h: [...(a.doc.guides?.h ?? []), a.doc.height / 2] }; }) }, { séparateur: true }, { libellé: 'Effacer les repères', disponible: !!a.doc.guides, faire: () => a.changer(() => { delete a.doc.guides; }) }], { grand: true, libellé: 'Repères' })] },
      { titre: 'Zoom', icône: ZoomIn, contenu: [b('Ajuster à la fenêtre', Maximize, () => o.zoomer(null), { grand: true, libellé: 'Ajuster', actif: () => scène.auto }), b('Taille réelle', ZoomIn, () => o.zoomer(100), { grand: true, libellé: '100 %' })] },
      { titre: 'Volets', icône: PanelRight, contenu: [b('Volet Format', PanelRight, () => o.format.basculer(), { grand: true, libellé: 'Format', action: 'slides:format-pane', actif: () => o.format.ouvert }), b('Volet Animations', Sparkles, () => o.animations.basculer(), { grand: true, libellé: 'Animations', actif: () => o.animations.ouvert })] },
    ],
  };

  // ---------- Onglets contextuels ----------
  const taille = (axe: 'w' | 'h'): ÉlémentDeRuban => ({
    type: 'liste', titre: axe === 'w' ? 'Largeur' : 'Hauteur', classe: `sl-taille sl-taille-${axe}`, largeur: 78, options: () => [], valeur: () => { const x = objet(); return x ? String(Math.round((x[axe] / 96) * 254) / 100) : ''; }, écrire: (v) => (v ? `${v.replace('.', ',')} cm` : ''), libre: (s) => { const n = Number(s.replace(',', '.').replace(/\s*cm$/i, '')); return Number.isFinite(n) && n >= 0 && n < 500 ? String(n) : null; }, choisir: (v) => scène.modifier((x) => scène.dimensionner(x, axe, (Number(v) / 2.54) * 96), true),
  });
  const groupeTaille = (): Onglet['groupes'][number] => ({ titre: 'Taille', icône: Scaling, contenu: [{ rangées: [[libellé('Haut.'), taille('h')], [libellé('Larg.'), taille('w')]] }], plus: { titre: 'Taille et position', faire: () => o.format.montrerSection('taille') } });
  const formeOnglet: Onglet = {
    id: 'forme', titre: 'Forme', visible: () => scène.sélection().some((x) => x.type === 'shape' || x.type === 'group'),
    groupes: [
      { titre: 'Forme', icône: Shapes, contenu: [formes({ grand: true, libellé: 'Insérer' }), galerie('Changer la forme', Replace, (fermer) => galerieDeFormes((c) => { if ('shape' in c) scène.modifierFeuilles((x) => { if (x.type === 'shape' && !estLigne(x.shape)) { x.shape = c.shape; delete x.adj; delete x.path; } }); }, fermer, false), { grand: true, libellé: 'Remplacer', disponible: () => scène.sélection().some((x) => x.type === 'shape' && !estLigne(x.shape)) })] },
      { titre: 'Style', icône: PaintBucket, contenu: [{ rangées: [[remplissage('sl-forme-fond'), menu('Effets', Sparkles, effets)], [contourCouleur('sl-forme-contour'), menu('Épaisseur et style du trait', MoveHorizontal, épaisseur)]] }, menu('Flèches', MoveHorizontal, () => ([['', '', 'Aucune'], ['', 'triangle', 'À la fin'], ['triangle', '', 'Au début'], ['triangle', 'triangle', 'Aux deux bouts'], ['oval', 'triangle', 'Rond, puis flèche'], ['oval', 'oval', 'Ronds']] as const).map(([t, q, nom]): Entrée => ({ libellé: nom, faire: () => contour((s) => { if (t) s.head = { type: t }; else delete s.head; if (q) s.tail = { type: q }; else delete s.tail; }) })), { grand: true, libellé: 'Flèches', disponible: () => scène.sélection().some((x) => x.type === 'shape' && (estLigne(x.shape) || (!!x.path && !x.fill))) })], plus: { titre: 'Volet Format', faire: () => o.format.montrerSection('remplissage') } },
      groupeOrganiser(), groupeTaille(),
      { titre: 'Accessibilité', icône: Type, contenu: [b('Nom et texte de remplacement', Type, () => void ouvrirDescription(a), { grand: true, libellé: 'Description', disponible: () => !!objet() })] },
    ],
  };
  const image = () => { const x = objet(); return x?.type === 'image' ? x : null; };
  const réglage = (clé: 'brightness' | 'contrast') => (): Entrée[] => [-60, -40, -20, 0, 20, 40, 60].map((n): Entrée => ({ libellé: n ? `${n > 0 ? '+' : ''}${n} %` : 'Normal', cochée: (image()?.[clé] ?? 0) === n, faire: () => scène.modifierFeuilles((x) => { if (x.type === 'image') { if (n) x[clé] = n; else delete x[clé]; } }) }));
  const imageOnglet: Onglet = {
    id: 'image', titre: 'Image', visible: () => scène.sélection().some((x) => x.type === 'image'),
    groupes: [
      { titre: 'Rogner', icône: Crop, contenu: [b("Rogner l'image", Crop, () => scène.rogner(), { grand: true, libellé: 'Rogner', action: 'slides:crop', actif: () => scène.rogne, disponible: () => !!image() }), galerie('Rogner à la forme', Shapes, (fermer) => galerieDeFormes((c) => { if ('shape' in c) scène.modifierFeuilles((x) => { if (x.type === 'image') { x.shape = c.shape; delete x.adj; } }); }, fermer, false), { grand: true, libellé: 'Découper' })] },
      { titre: 'Réglages', icône: Sun, contenu: [menu('Luminosité', Sun, réglage('brightness'), { grand: true, libellé: 'Luminosité' }), menu('Contraste', Contrast, réglage('contrast'), { grand: true, libellé: 'Contraste' }), { rangées: [
        [{ type: 'case', titre: 'Niveaux de gris', cochée: () => !!image()?.gray, basculer: () => { const n = !image()?.gray; scène.modifierFeuilles((x) => { if (x.type === 'image') { if (n) x.gray = true; else delete x.gray; } }); } }],
        [menu('Transparence', Palette, () => [0, 15, 30, 50, 65, 80].map((n): Entrée => ({ libellé: `${n} %`, cochée: Math.round((1 - (image()?.opacity ?? 1)) * 100) === n, faire: () => scène.modifierFeuilles((x) => { if (n) x.opacity = 1 - n / 100; else delete x.opacity; }) })), { libellé: 'Transparence' })],
      ] }], plus: { titre: 'Volet Format', faire: () => o.format.montrerSection('image') } },
      { titre: 'Style', icône: PenLine, contenu: [{ rangées: [[contourCouleur('sl-image-contour'), menu('Épaisseur et style du trait', MoveHorizontal, épaisseur)], [menu('Effets', Sparkles, effets)]] }] },
      { titre: 'Image', icône: IcôneImage, contenu: [b("Changer d'image", Replace, () => void choisirImage(a.notifier).then((src) => { if (src) scène.modifier((x) => { if (x.type === 'image') x.src = src; }); }), { grand: true, libellé: 'Changer' }), b("Retirer les réglages de l'image", Eraser, () => scène.modifierFeuilles((x) => { if (x.type === 'image') for (const k of ['crop', 'shape', 'adj', 'stroke', 'brightness', 'contrast', 'gray', 'opacity', 'shadow', 'glow', 'reflection'] as const) delete x[k]; }), { grand: true, libellé: 'Réinitialiser' }), b('Nom et texte de remplacement', Type, () => void ouvrirDescription(a), { grand: true, libellé: 'Description', disponible: () => !!objet() })] },
      groupeOrganiser(), groupeTaille(),
    ],
  };
  const tableauCourant = () => { const x = objet(); return x?.type === 'table' ? x : null; };
  const option = (clé: 'header' | 'lastRow' | 'banded' | 'firstCol' | 'lastCol', titre: string): ÉlémentDeRuban => ({ type: 'case', titre, cochée: () => !!tableauCourant()?.look?.[clé], basculer: () => scène.modifier((x) => { if (x.type !== 'table') return; const l: TableLook = { style: 'moyen', color: 'accent1', ...x.look }; if (l[clé]) delete l[clé]; else l[clé] = true; x.look = l; }) });
  const bordure = (genre: GenreDeBordure, nom: string): Entrée => ({ libellé: nom, faire: () => { const t = tableauCourant(); if (!t) return; const p = plageDe(a, t); scène.modifier((x) => { if (x.type === 'table') border(x, p, genre, { color: 'tx1', width: 1.33 }); }); } });
  const tableauOnglet: Onglet = {
    id: 'tableau', titre: 'Tableau', visible: () => !!tableauCourant(),
    groupes: [
      { titre: 'Options', icône: Settings2, contenu: [{ rangées: [[option('header', "Ligne d'en-tête"), option('firstCol', 'Première colonne')], [option('lastRow', 'Ligne de total'), option('banded', 'Lignes à bandes')]] }] },
      { titre: 'Style', icône: PaintBucket, contenu: [
        menu('Style du tableau', IcôneTableau, () => STYLES_DE_TABLEAU.map(([id, nom]): Entrée => ({ libellé: nom, cochée: (tableauCourant()?.look?.style ?? 'aucun') === id, faire: () => scène.modifier((x) => { if (x.type === 'table') { x.look = { color: 'accent1', header: true, banded: true, ...x.look, style: id }; for (const c of scène.cellulesChoisies(x)) { delete c.fill; delete c.borders; } } }) })), { grand: true, libellé: 'Style' }),
        { rangées: [
          [boutonCouleur({ icône: Palette, titre: 'Couleur du style', classe: 'sl-tableau-couleur', aucune: null, thème, courante: () => tableauCourant()?.look?.color ?? null, appliquer: (c) => c && scène.modifier((x) => { if (x.type === 'table') x.look = { style: 'moyen', header: true, banded: true, ...x.look, color: c }; }) }), remplissage('sl-cellule-fond')],
          [menu('Bordures', Grid2x2, () => [bordure('toutes', 'Toutes'), bordure('contour', 'Contour'), bordure('intérieur', 'Intérieures'), bordure('aucune', 'Aucune'), { séparateur: true }, bordure('haut', 'En haut'), bordure('bas', 'En bas'), bordure('gauche', 'À gauche'), bordure('droite', 'À droite')]), menu('Position dans la cellule', AlignVerticalJustifyCenter, () => ([['top', 'En haut'], ['middle', 'Au milieu'], ['bottom', 'En bas']] as const).map(([v, nom]): Entrée => ({ libellé: nom, cochée: texte()?.anchor === v, faire: () => scène.disposerTexte({ anchor: v }) })))],
        ] },
      ] },
      { titre: 'Lignes et colonnes', icône: ArrowDownToLine, contenu: [{ rangées: [
        [b('Insérer une ligne au-dessus', ArrowUpToLine, () => agirSurTableau(a, 'rangée-avant'), { action: 'table:row-before' }), b('Insérer une ligne au-dessous', ArrowDownToLine, () => agirSurTableau(a, 'rangée-après'), { action: 'table:row-after' }), b('Supprimer les lignes', Trash2, () => agirSurTableau(a, 'retirer-rangées'), { libellé: 'Lignes', action: 'table:delete-rows' })],
        [b('Insérer une colonne à gauche', ArrowLeftToLine, () => agirSurTableau(a, 'colonne-avant'), { action: 'table:col-before' }), b('Insérer une colonne à droite', ArrowRightToLine, () => agirSurTableau(a, 'colonne-après'), { action: 'table:col-after' }), b('Supprimer les colonnes', Trash2, () => agirSurTableau(a, 'retirer-colonnes'), { libellé: 'Colonnes', action: 'table:delete-cols' })],
      ] }] },
      { titre: 'Fusion', icône: TableCellsMerge, contenu: [b('Fusionner les cellules', TableCellsMerge, () => agirSurTableau(a, 'fusionner'), { grand: true, libellé: 'Fusionner', action: 'table:merge', disponible: () => { const p = scène.cellules; return !!p && (p.r0 !== p.r1 || p.c0 !== p.c1); } }), b('Fractionner la cellule', TableCellsSplit, () => agirSurTableau(a, 'scinder'), { grand: true, libellé: 'Fractionner', action: 'table:split', disponible: () => { const t = tableauCourant(); return !!t && !!scène.cellules && scène.cellulesChoisies(t).some((c) => c.colspan || c.rowspan); } })] },
      { titre: 'Répartir', icône: AlignVerticalDistributeCenter, contenu: [{ rangées: [[b('Répartir les lignes', AlignVerticalDistributeCenter, () => agirSurTableau(a, 'répartir-rangées'))], [b('Répartir les colonnes', AlignHorizontalDistributeCenter, () => agirSurTableau(a, 'répartir-colonnes'))]] }] },
      groupeTaille(),
    ],
  };
  const graphique = () => { const x = objet(); return x?.type === 'chart' ? x : null; };
  const surGraphique = (f: (g: NonNullable<ReturnType<typeof graphique>>['chart']) => void): void => scène.modifier((x) => { if (x.type === 'chart') { x.chart = structuredClone(x.chart); f(x.chart); } });
  const graphiqueOnglet: Onglet = {
    id: 'graphique', titre: 'Graphique', visible: () => !!graphique(),
    groupes: [
      { titre: 'Données', icône: BarChart3, contenu: [b('Modifier les données', IcôneTableau, () => void modifierGraphique(a), { grand: true, libellé: 'Données', action: 'slides:edit-chart' }), menu('Type de graphique', BarChart3, () => TYPES_DE_GRAPHIQUE.map(([id, nom]): Entrée => ({ libellé: nom, cochée: graphique()?.chart.type === id, faire: () => surGraphique((g) => { g.type = id; }) })), { grand: true, libellé: 'Type' })] },
      { titre: 'Éléments', icône: Settings2, contenu: [
        menu('Légende', List, () => ([['bas', 'En bas'], ['droite', 'À droite'], ['haut', 'En haut'], ['aucune', 'Aucune']] as const).map(([id, nom]): Entrée => ({ libellé: nom, cochée: (graphique()?.chart.légende ?? 'bas') === id, faire: () => surGraphique((g) => { g.légende = id; }) })), { grand: true, libellé: 'Légende' }),
        { rangées: [[{ type: 'case', titre: 'Écrire les valeurs', cochée: () => !!graphique()?.chart.étiquettes, basculer: () => surGraphique((g) => { g.étiquettes = !g.étiquettes; }) }], [{ type: 'case', titre: 'Lignes de repère', cochée: () => graphique()?.chart.grille !== false, basculer: () => surGraphique((g) => { g.grille = g.grille === false; }) }]] },
      ] },
      groupeOrganiser(), groupeTaille(),
    ],
  };
  return [accueil, insertion, conception, transitions, animations, diaporama, affichage, formeOnglet, imageOnglet, tableauOnglet, graphiqueOnglet];
}

const COURTS: Record<string, string> = { title: 'title', obj: 'content', blank: 'blank' };
const NOMS_COURTS: Record<string, string> = { appear: 'Apparaître', fade: 'Fondu', fly: 'Bord', wipe: 'Balayer', zoom: 'Zoom', float: 'Flotter', split: 'Diviser', bounce: 'Rebondir' };

export async function modifierGraphique(a: Atelier): Promise<void> {
  const x = a.scène.objetSélectionné();
  if (x?.type !== 'chart') return;
  const g = await ouvrirGraphique(a, x.chart);
  if (g) a.scène.modifier((y) => { if (y.type === 'chart') y.chart = g; });
}
