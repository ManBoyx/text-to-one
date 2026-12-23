import type { Editor } from '@tiptap/core';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, CalendarDays, Film, Highlighter, Image as IcôneImage, Italic, Link as IcôneLien, List, ListOrdered, ListTodo, ListTree, Maximize, Minus,
  Palette, Printer, Quote, RemoveFormatting, Replace, Search, SeparatorHorizontal, Sigma, Strikethrough, Subscript, Superscript, Table as IcôneTableau, Underline, ZoomIn, ZoomOut,
} from 'lucide';
import { fr } from '../fr';
import type { Entrée } from '../ui/menu';
import { TAILLES_DE_TEXTE, chargerPolices, familleDe, lireTaille, nomDePolice, optionsDePolices } from '../ui/polices';
import type { DéfBouton, Icône, Onglet } from '../ui/ruban';
import { ouvrirThèmes } from '../ui/theme-dialog';
import { runAction, type EditorAction, type EditorUi } from './actions';

const INTERLIGNES: [string, string][] = [['', fr.toolbar.lineHeightDefault], ['1', '1'], ['1.15', '1,15'], ['1.5', '1,5'], ['2', '2'], ['2.5', '2,5'], ['3', '3']];

/** Les onglets du ruban du traitement de texte. */
export function ongletsTexte(éditeur: Editor, ui: EditorUi): Onglet[] {
  void chargerPolices();
  const bouton = (action: EditorAction, icône: Icône, titre: string, actif?: () => boolean, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, action, actif, faire: () => void runAction(action, éditeur, ui), ...plus });
  const grand = (action: EditorAction, icône: Icône, titre: string, libellé: string): DéfBouton => bouton(action, icône, titre, undefined, { grand: true, libellé });
  const actif = (nom: string, attrs?: Record<string, unknown>) => () => éditeur.isActive(nom, attrs);
  const chaîne = () => éditeur.chain().focus();
  const styleCourant = (): string => {
    const niveau = [1, 2, 3, 4, 5, 6].find((n) => éditeur.isActive('heading', { level: n }));
    return niveau ? `h${niveau}` : 'p';
  };
  const menuTableau = (): Entrée[] => {
    const peut = éditeur.can();
    return [
      { libellé: fr.table.insert, faire: () => void runAction('insert:table', éditeur, ui) },
      { séparateur: true },
      { libellé: fr.table.rowBefore, disponible: peut.addRowBefore(), faire: () => chaîne().addRowBefore().run() },
      { libellé: fr.table.rowAfter, disponible: peut.addRowAfter(), faire: () => chaîne().addRowAfter().run() },
      { libellé: fr.table.deleteRow, disponible: peut.deleteRow(), faire: () => chaîne().deleteRow().run() },
      { séparateur: true },
      { libellé: fr.table.colBefore, disponible: peut.addColumnBefore(), faire: () => chaîne().addColumnBefore().run() },
      { libellé: fr.table.colAfter, disponible: peut.addColumnAfter(), faire: () => chaîne().addColumnAfter().run() },
      { libellé: fr.table.deleteCol, disponible: peut.deleteColumn(), faire: () => chaîne().deleteColumn().run() },
      { séparateur: true },
      { libellé: fr.table.merge, disponible: peut.mergeCells(), faire: () => chaîne().mergeCells().run() },
      { libellé: fr.table.split, disponible: peut.splitCell(), faire: () => chaîne().splitCell().run() },
      { libellé: fr.table.header, disponible: peut.toggleHeaderRow(), faire: () => chaîne().toggleHeaderRow().run() },
      { séparateur: true },
      { libellé: fr.table.deleteTable, disponible: peut.deleteTable(), faire: () => chaîne().deleteTable().run() },
    ];
  };

  return [
    {
      id: 'accueil',
      titre: 'Accueil',
      groupes: [
        {
          titre: 'Police',
          icône: Baseline,
          contenu: [
            {
              rangées: [
                [
                  {
                    type: 'liste',
                    titre: fr.toolbar.font,
                    classe: 'tb-font',
                    options: () => [{ valeur: '', libellé: fr.toolbar.fontDefault }, ...optionsDePolices()],
                    valeur: () => nomDePolice(String(éditeur.getAttributes('textStyle').fontFamily ?? '')),
                    choisir: (nom) => (nom ? chaîne().setFontFamily(familleDe(nom)).run() : chaîne().unsetFontFamily().run()),
                    libre: (saisie) => saisie || null,
                  },
                  {
                    type: 'liste',
                    titre: fr.toolbar.size,
                    classe: 'tb-size',
                    options: () => TAILLES_DE_TEXTE.map((t) => ({ valeur: `${t}pt`, libellé: String(t) })),
                    valeur: () => String(éditeur.getAttributes('textStyle').fontSize ?? '12pt'),
                    choisir: (taille) => chaîne().setFontSize(taille).run(),
                    libre: (saisie) => {
                      const t = lireTaille(saisie);
                      return t === null ? null : `${t}pt`;
                    },
                    écrire: (v) => v.replace(/pt$/, '').replace('.', ','),
                  },
                ],
                [
                  bouton('format:bold', Bold, fr.toolbar.bold, actif('bold')),
                  bouton('format:italic', Italic, fr.toolbar.italic, actif('italic')),
                  bouton('format:underline', Underline, fr.toolbar.underline, actif('underline')),
                  bouton('format:strike', Strikethrough, fr.toolbar.strike, actif('strike')),
                  bouton('format:subscript', Subscript, fr.toolbar.subscript, actif('subscript')),
                  bouton('format:superscript', Superscript, fr.toolbar.superscript, actif('superscript')),
                  {
                    type: 'couleur',
                    titre: fr.toolbar.textColor,
                    icône: Baseline,
                    classe: 'tb-text-color',
                    aucune: fr.toolbar.noColor,
                    courante: () => (éditeur.getAttributes('textStyle').color as string | undefined) ?? null,
                    appliquer: (c) => (c ? chaîne().setColor(c).run() : chaîne().unsetColor().run()),
                  },
                  {
                    type: 'couleur',
                    titre: fr.toolbar.highlight,
                    icône: Highlighter,
                    classe: 'tb-highlight',
                    aucune: fr.toolbar.noColor,
                    courante: () => (éditeur.getAttributes('highlight').color as string | undefined) ?? null,
                    appliquer: (c) => (c ? chaîne().setHighlight({ color: c }).run() : chaîne().unsetHighlight().run()),
                  },
                  bouton('format:clear', RemoveFormatting, fr.toolbar.clearFormat),
                ],
              ],
            },
          ],
        },
        {
          titre: 'Paragraphe',
          icône: AlignLeft,
          contenu: [
            {
              rangées: [
                [
                  bouton('format:bullet-list', List, fr.toolbar.bulletList, actif('bulletList')),
                  bouton('format:ordered-list', ListOrdered, fr.toolbar.orderedList, actif('orderedList')),
                  bouton('format:task-list', ListTodo, fr.toolbar.taskList, actif('taskList')),
                  bouton('format:blockquote', Quote, fr.toolbar.quote, actif('blockquote')),
                ],
                [
                  bouton('format:align-left', AlignLeft, fr.toolbar.alignLeft, () => éditeur.isActive({ textAlign: 'left' })),
                  bouton('format:align-center', AlignCenter, fr.toolbar.alignCenter, () => éditeur.isActive({ textAlign: 'center' })),
                  bouton('format:align-right', AlignRight, fr.toolbar.alignRight, () => éditeur.isActive({ textAlign: 'right' })),
                  bouton('format:align-justify', AlignJustify, fr.toolbar.alignJustify, () => éditeur.isActive({ textAlign: 'justify' })),
                  {
                    type: 'liste',
                    titre: fr.toolbar.lineHeight,
                    classe: 'tb-lineheight',
                    options: () => INTERLIGNES.map(([valeur, libellé]) => ({ valeur, libellé })),
                    valeur: () => String(éditeur.getAttributes('paragraph').lineHeight ?? éditeur.getAttributes('heading').lineHeight ?? ''),
                    choisir: (v) => (v ? chaîne().setLineHeight(v).run() : chaîne().unsetLineHeight().run()),
                  },
                ],
              ],
            },
          ],
        },
        {
          titre: 'Styles',
          contenu: [
            {
              type: 'liste',
              titre: fr.toolbar.style,
              classe: 'tb-style',
              options: () => [{ valeur: 'p', libellé: fr.toolbar.paragraph }, ...[1, 2, 3, 4, 5, 6].map((n) => ({ valeur: `h${n}`, libellé: fr.toolbar.heading(n), style: { fontWeight: '700', fontSize: `${22 - n * 1.5}px` } }))],
              valeur: styleCourant,
              choisir: (v) => (v === 'p' ? chaîne().setParagraph().run() : chaîne().setHeading({ level: Number(v.slice(1)) as 1 }).run()),
            },
          ],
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
        { titre: 'Pages', contenu: [grand('insert:page-break', SeparatorHorizontal, fr.toolbar.pageBreak, 'Saut de page'), grand('insert:toc', ListTree, fr.toolbar.toc, 'Sommaire')] },
        { titre: 'Tableaux', contenu: [{ type: 'menu', titre: fr.toolbar.table, icône: IcôneTableau, libellé: 'Tableau', grand: true, classe: 'tb-table', menu: menuTableau }] },
        { titre: 'Illustrations', contenu: [grand('insert:image', IcôneImage, fr.toolbar.image, 'Image'), grand('insert:media', Film, fr.toolbar.media, 'Son ou vidéo')] },
        { titre: 'Liens', contenu: [{ ...grand('insert:link', IcôneLien, fr.toolbar.link, 'Lien'), actif: actif('link') }] },
        { titre: 'Symboles', contenu: [grand('insert:math', Sigma, fr.toolbar.math, 'Formule'), grand('insert:date', CalendarDays, fr.toolbar.date, 'Date'), grand('insert:hr', Minus, fr.toolbar.hr, 'Ligne')] },
      ],
    },
    {
      id: 'affichage',
      titre: 'Affichage',
      groupes: [
        { titre: 'Affichages', contenu: [grand('view:focus', Maximize, 'Mode concentration', 'Concentration')] },
        { titre: 'Zoom', contenu: [grand('view:zoom-in', ZoomIn, 'Agrandir', 'Agrandir'), grand('view:zoom-out', ZoomOut, 'Réduire', 'Réduire')] },
        { titre: 'Apparence', contenu: [{ titre: 'Choisir un thème', libellé: 'Thèmes', icône: Palette, grand: true, faire: () => void ouvrirThèmes() }] },
        { titre: 'Impression', contenu: [grand('file:print', Printer, fr.toolbar.print, 'Imprimer')] },
      ],
    },
  ];
}
