import type { Extensions } from '@tiptap/core';
import { Highlight } from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { TableRow } from '@tiptap/extension-table';
import { TextAlign } from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { StarterKit } from '@tiptap/starter-kit';
import { Citation, ListeDesSources } from './bibliographie';
import { Cellule, CelluleDEntête, Colonnes, EffetsDeTexte, FormeDesPuces, ImageIntégrée, Insertion, MarqueCommentaire, Note, Sommaire, Souligné, Suppression, Tableau, ZoneDeTexte } from './blocs-texte';
import { LineSpacing } from './line-spacing';
import { DocumentTexte, RéglagesDeParagraphe } from './mise-en-page';
import { Media } from './media';
import { MathBlock, MathInline, type OptionsMath } from './math';
import { PageBreak } from './page-break';

/** Le schéma du document, partagé par l'éditeur et par tous les convertisseurs de formats. */
export function buildExtensions(math: OptionsMath = {}): Extensions {
  return [
    DocumentTexte,
    StarterKit.configure({ document: false, underline: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }),
    TextStyleKit.configure({ lineHeight: false, backgroundColor: false }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    LineSpacing,
    RéglagesDeParagraphe,
    EffetsDeTexte,
    Souligné,
    FormeDesPuces,
    MarqueCommentaire,
    Insertion,
    Suppression,
    Note,
    Sommaire,
    Citation,
    ListeDesSources,
    ZoneDeTexte,
    Colonnes,
    PageBreak,
    MathInline.configure(math),
    MathBlock.configure(math),
    Media,
    TaskList,
    TaskItem.configure({
      nested: true,
      // TipTap écrit ce libellé (lu par les lecteurs d'écran) en anglais par défaut.
      a11y: { checkboxLabel: (noeud) => `Case à cocher : ${noeud.textContent || 'tâche vide'}` },
    }),
    Tableau.configure({ resizable: true, cellMinWidth: 24, lastColumnResizable: false }),
    TableRow,
    CelluleDEntête,
    Cellule,
    ImageIntégrée.configure({ inline: true, allowBase64: true }),
  ];
}
