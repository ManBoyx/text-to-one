import type { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { Bridge } from '../../shared/bridge';
import { proposer, type LigneDeContexte } from '../ui/contexte';
import { runAction, type EditorUi } from './actions';
import { changerNoeud, noeudAutour, suivreLien } from './commandes-texte';
import { ouvrirBibliographie, ouvrirCitation } from './sources';
import { dessinChoisi, modifierDessin } from './dessins';
import { ouvrirImage, ouvrirNote, ouvrirParagraphe, ouvrirPolice, ouvrirSommaire, ouvrirZone, retoucherImage } from './fenetres-texte';

/** Le clic droit dans le document : ce qu'on peut faire de l'endroit visé, ajouté au menu du système. */
export function brancherClicDroit(éditeur: Editor, zone: HTMLElement, bridge: Bridge, ui: EditorUi, commenter: () => void): void {
  const c = () => éditeur.chain().focus();
  zone.addEventListener('contextmenu', (e) => {
    const cible = e.target as HTMLElement;
    // Une image, une formule ou une note visée devient la sélection, comme dans Word.
    const objet = cible.closest<HTMLElement>('img, .math-inline, .math-block, sup.note, cite.citation, section[data-bibliographie], nav[data-sommaire]');
    if (objet && éditeur.view.dom.contains(objet)) {
      const pos = éditeur.view.posAtDOM(objet, 0);
      for (const p of [pos, pos - 1]) {
        const n = p >= 0 ? éditeur.state.doc.nodeAt(p) : null;
        if (n && NodeSelection.isSelectable(n) && !n.isText && (n.isAtom || n.isLeaf)) { éditeur.view.dispatch(éditeur.state.tr.setSelection(NodeSelection.create(éditeur.state.doc, p))); break; }
      }
    } else {
      // Un clic en dehors de ce qui est sélectionné y place d'abord le curseur.
      const vise = éditeur.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
      const { selection, doc, tr } = éditeur.state;
      if (vise !== undefined && !selection.ranges.some((r) => vise >= r.$from.pos && vise <= r.$to.pos)) éditeur.view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(vise))));
    }
    const choisi = éditeur.state.selection instanceof NodeSelection ? éditeur.state.selection.node.type.name : null;
    const lignes: LigneDeContexte[] = [];
    if (choisi === 'image') {
      const actuel = noeudAutour(éditeur, 'image')?.attrs.habillage ?? null;
      const place = (libellé: string, habillage: string | null): LigneDeContexte => ({ libellé, disponible: actuel !== habillage, faire: () => changerNoeud(éditeur, 'image', { habillage }) });
      const dessin = dessinChoisi(éditeur);
      if (dessin) lignes.push({ libellé: dessin === 'graphique' ? 'Modifier le graphique…' : 'Modifier la forme…', faire: () => void modifierDessin(éditeur) });
      lignes.push({ libellé: "Taille et réglages de l'image…", faire: () => void ouvrirImage(éditeur) });
      if (!dessin) lignes.push({ libellé: "Rogner l'image…", faire: () => void retoucherImage(éditeur, 'rogner', ui.notify) }, { libellé: "Corriger l'image…", faire: () => void retoucherImage(éditeur, 'corriger', ui.notify) });
      lignes.push({ libellé: 'Place dans le texte', sous: [place('Dans la ligne', null), place('À gauche du texte', 'gauche'), place('À droite du texte', 'droite'), place('Seule au centre', 'centre')] }, { libellé: "Supprimer l'image", faire: () => c().deleteSelection().run() });
    } else if (choisi === 'note') {
      const { from } = éditeur.state.selection;
      lignes.push({ libellé: 'Modifier la note…', faire: () => void ouvrirNote(éditeur, from) }, { libellé: 'Supprimer la note', faire: () => c().deleteSelection().run() });
    } else if (choisi === 'mathInline' || choisi === 'mathBlock') lignes.push({ libellé: 'Modifier la formule…', faire: () => void runAction('insert:math', éditeur, ui) });
    else if (choisi === 'citation') lignes.push({ libellé: 'Modifier la citation…', faire: () => void ouvrirCitation(éditeur) }, { libellé: 'Supprimer la citation', faire: () => c().deleteSelection().run() });
    else if (choisi === 'bibliographie') lignes.push({ libellé: 'Titre de la bibliographie…', faire: () => void ouvrirBibliographie(éditeur) }, { libellé: 'Supprimer la bibliographie', faire: () => c().deleteSelection().run() });
    else if (choisi === 'sommaire') lignes.push({ libellé: 'Réglages du sommaire…', faire: () => void ouvrirSommaire(éditeur) }, { libellé: 'Supprimer le sommaire', faire: () => c().deleteSelection().run() });
    else {
      const lien = éditeur.isActive('link') ? String(éditeur.getAttributes('link').href ?? '') : '';
      if (lien) lignes.push({ libellé: 'Ouvrir le lien', faire: () => suivreLien(éditeur, lien, bridge) }, { libellé: 'Modifier le lien…', faire: () => void runAction('insert:link', éditeur, ui) }, { libellé: 'Retirer le lien', faire: () => c().extendMarkRange('link').unsetLink().run() }, null);
      if (éditeur.isActive('table')) {
        lignes.push(
          { libellé: 'Insérer', sous: [{ libellé: 'Ligne au-dessus', faire: () => c().addRowBefore().run() }, { libellé: 'Ligne en dessous', faire: () => c().addRowAfter().run() }, { libellé: 'Colonne à gauche', faire: () => c().addColumnBefore().run() }, { libellé: 'Colonne à droite', faire: () => c().addColumnAfter().run() }] },
          { libellé: 'Supprimer', sous: [{ libellé: 'La ligne', faire: () => c().deleteRow().run() }, { libellé: 'La colonne', faire: () => c().deleteColumn().run() }, { libellé: 'Le tableau', faire: () => c().deleteTable().run() }] },
          { libellé: 'Fusionner les cellules', disponible: éditeur.can().mergeCells(), faire: () => c().mergeCells().run() },
          { libellé: 'Fractionner la cellule', disponible: éditeur.can().splitCell(), faire: () => c().splitCell().run() },
          null,
        );
      }
      if (noeudAutour(éditeur, 'zoneTexte')) lignes.push({ libellé: 'Réglages de la zone de texte…', faire: () => void ouvrirZone(éditeur) }, null);
      lignes.push({ libellé: 'Police…', faire: () => void ouvrirPolice(éditeur) }, { libellé: 'Paragraphe…', faire: () => void ouvrirParagraphe(éditeur) }, null);
      if (!lien) lignes.push({ libellé: 'Lien…', faire: () => void runAction('insert:link', éditeur, ui) });
      lignes.push({ libellé: 'Commenter', faire: commenter });
    }
    proposer(bridge, lignes);
  });
}
