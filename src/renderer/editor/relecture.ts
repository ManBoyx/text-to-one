import { Extension, type Editor } from '@tiptap/core';
import type { Mark, Node as NoeudPM, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Mapping, ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { nettoyerCommentaires, type Commentaire } from '../../shared/mise-en-page';
import { préférences } from '../ui/preferences';

/**
 * La relecture : commentaires, et suivi des modifications.
 * Pendant le suivi, le texte ajouté est marqué « insertion », et le texte effacé reste dans le document, marqué « suppression ».
 */

export const auteur = (): string => préférences().auteur.trim() || 'Moi';
const estampille = (état: EditorState, type: 'insertion' | 'suppression'): Mark => état.schema.marks[type].create({ auteur: auteur(), date: new Date().toISOString().slice(0, 16) });

export const SANS_SUIVI = 'sansSuivi';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    relecture: {
      basculerSuivi: () => ReturnType;
      /** Accepte ou refuse les modifications entre deux positions (tout le document par défaut). */
      trancher: (accepter: boolean, de?: number, à?: number) => ReturnType;
      ajouterCommentaire: (texte: string) => ReturnType;
      modifierCommentaires: (changer: (c: Record<string, Commentaire>) => void) => ReturnType;
      retirerCommentaire: (id: string) => ReturnType;
      choisirCommentaire: (id: string | null) => ReturnType;
    };
  }
}

/** Marque le texte d'un morceau collé ou tapé comme ajouté. */
function marquerInséré(tr: Transaction, de: number, à: number, marque: Mark): void {
  tr.doc.nodesBetween(de, à, (n, pos) => {
    if (!n.isInline) return true;
    const [a, b] = [Math.max(de, pos), Math.min(à, pos + n.nodeSize)];
    if (a < b) {
      tr.removeMark(a, b, tr.doc.type.schema.marks.suppression);
      tr.addMark(a, b, marque);
    }
    return false;
  });
}

/** Refait une transaction en gardant ce qu'elle efface. Renvoie null si elle n'efface ni n'ajoute de texte. */
export function suivre(état: EditorState, origine: Transaction): Transaction | null {
  if (!origine.steps.some((s) => s instanceof ReplaceStep)) return null;
  const tr = état.tr;
  let curseur: number | null = null;
  for (let i = 0; i < origine.steps.length; i++) {
    const étape = origine.steps[i];
    // Les positions de l'étape sont ramenées au nouveau document, où le texte effacé est toujours là.
    const versNouveau = new Mapping([...origine.mapping.maps.slice(0, i).map((m) => m.invert()).reverse(), ...tr.mapping.maps]);
    if (!(étape instanceof ReplaceStep)) {
      const décalée = étape.map(versNouveau);
      if (décalée) tr.maybeStep(décalée);
      continue;
    }
    const { from, to, slice } = étape as unknown as { from: number; to: number; slice: Slice };
    const [de, à] = [versNouveau.map(from, 1), versNouveau.map(to, -1)];
    const efface = à > de && textePrésent(tr.doc, de, à);
    if (!efface) {
      // Une nouvelle ligne, un changement de structure : appliqué tel quel ; seul le texte ajouté est marqué.
      const avant = tr.steps.length;
      tr.replace(de, Math.max(de, à), slice);
      if (tr.steps.length > avant && slice.size) {
        const fin = tr.mapping.slice(avant).map(Math.max(de, à));
        marquerInséré(tr, de, fin, estampille(état, 'insertion'));
        curseur = fin;
      }
      continue;
    }
    const taille = tr.doc.content.size;
    if (slice.size) {
      tr.replace(à, à, slice);
      const fin = à + (tr.doc.content.size - taille);
      marquerInséré(tr, à, fin, estampille(état, 'insertion'));
      curseur = fin;
    }
    // Ce que l'on vient soi-même d'ajouter s'efface vraiment ; le reste est barré.
    const [aBarrer, aRetirer]: [number, number][][] = [[], []];
    tr.doc.nodesBetween(de, à, (n, pos) => {
      if (!n.isInline) return true;
      const bout: [number, number] = [Math.max(de, pos), Math.min(à, pos + n.nodeSize)];
      if (n.marks.some((m) => m.type.name === 'insertion')) aRetirer.push(bout);
      else if (!n.marks.some((m) => m.type.name === 'suppression')) aBarrer.push(bout);
      return false;
    });
    const marque = estampille(état, 'suppression');
    for (const [a, b] of aBarrer) tr.addMark(a, b, marque);
    const avant = tr.steps.length;
    for (const [a, b] of aRetirer.reverse()) tr.delete(a, b);
    if (curseur !== null) curseur = tr.mapping.slice(avant).map(curseur);
    // Retour arrière : le curseur passe avant le texte barré ; Suppr : après.
    else curseur = état.selection.empty && état.selection.from <= from ? tr.mapping.slice(avant).map(à) : de;
  }
  if (curseur !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(curseur, tr.doc.content.size)), 1));
  tr.setStoredMarks(origine.storedMarks?.filter((m) => m.type.name !== 'suppression') ?? null);
  return tr.scrollIntoView();
}

const textePrésent = (doc: NoeudPM, de: number, à: number): boolean => {
  let trouvé = false;
  doc.nodesBetween(de, à, (n) => { if (n.isInline) trouvé = true; return !trouvé; });
  return trouvé;
};

// ---------- Listes pour le volet ----------

export interface Révision { type: 'insertion' | 'suppression'; de: number; à: number; auteur: string; date: string; texte: string }
export function listerRévisions(doc: NoeudPM): Révision[] {
  const sortie: Révision[] = [];
  doc.descendants((n, pos) => {
    if (!n.isInline) return true;
    for (const m of n.marks) {
      if (m.type.name !== 'insertion' && m.type.name !== 'suppression') continue;
      const avant = sortie[sortie.length - 1];
      const texte = n.text ?? (n.type.name === 'hardBreak' ? ' ' : `[${{ image: 'image', note: 'note', mathInline: 'formule' }[n.type.name] ?? 'objet'}]`);
      if (avant && avant.type === m.type.name && avant.à === pos && avant.auteur === m.attrs.auteur) { avant.à = pos + n.nodeSize; avant.texte += texte; }
      else sortie.push({ type: m.type.name, de: pos, à: pos + n.nodeSize, auteur: String(m.attrs.auteur), date: String(m.attrs.date), texte });
    }
    return false;
  });
  return sortie;
}

export interface CommentairePlacé extends Commentaire { id: string; de: number; à: number; passage: string }
export function listerCommentaires(doc: NoeudPM): CommentairePlacé[] {
  const tous = nettoyerCommentaires(doc.attrs.commentaires);
  const places = new Map<string, { de: number; à: number; passage: string }>();
  doc.descendants((n, pos) => {
    if (!n.isInline) return true;
    for (const m of n.marks) {
      if (m.type.name !== 'commentaire') continue;
      const place = places.get(m.attrs.id);
      if (place) { place.à = pos + n.nodeSize; place.passage += n.text ?? ''; }
      else places.set(String(m.attrs.id), { de: pos, à: pos + n.nodeSize, passage: n.text ?? '' });
    }
    return false;
  });
  return [...places].filter(([id]) => tous[id]).map(([id, p]) => ({ id, ...tous[id], ...p })).sort((a, b) => a.de - b.de);
}

const clé = new PluginKey<{ choisi: string | null; décorations: DecorationSet }>('relecture');
export const commentaireChoisi = (éditeur: Editor): string | null => clé.getState(éditeur.state)?.choisi ?? null;

/** Le commentaire choisi ressort, ceux qui sont réglés s'effacent. */
function décorer(doc: NoeudPM, choisi: string | null): DecorationSet {
  return DecorationSet.create(doc, listerCommentaires(doc).filter((c) => c.resolu || c.id === choisi).map((c) => Decoration.inline(c.de, c.à, { class: c.id === choisi ? 'est-choisi' : 'est-résolu' })));
}

export const Relecture = Extension.create({
  name: 'relecture',

  addStorage: () => ({ actif: false }),

  dispatchTransaction({ transaction, next }) {
    const { state } = this.editor;
    const suivi = state.doc.attrs.suivi === true && transaction.docChanged && !transaction.getMeta(SANS_SUIVI) && transaction.getMeta('addToHistory') !== false && !transaction.getMeta('history$') && !transaction.getMeta('preventUpdate');
    if (!suivi) return next(transaction);
    let suivie: Transaction | null = null;
    try {
      suivie = suivre(state, transaction);
      suivie?.doc.check();
    } catch {
      suivie = null; // une modification trop particulière s'applique sans être suivie, plutôt que d'être perdue
    }
    next(suivie ?? transaction);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: clé,
        state: {
          init: (_, état) => ({ choisi: null as string | null, décorations: décorer(état.doc, null) }),
          apply(tr, ancien) {
            const méta = tr.getMeta(clé) as { choisi: string | null } | undefined;
            if (!méta && !tr.docChanged) return ancien;
            const choisi = méta ? méta.choisi : ancien.choisi;
            const attrs = tr.steps.some((s) => (s as { attr?: string }).attr === 'commentaires') || méta;
            return { choisi, décorations: attrs || tr.docChanged ? décorer(tr.doc, choisi) : ancien.décorations.map(tr.mapping, tr.doc) };
          },
        },
        props: { decorations: (état) => clé.getState(état)?.décorations },
      }),
    ];
  },

  addCommands() {
    return {
      basculerSuivi:
        () =>
        ({ tr, state, dispatch }) => {
          if (dispatch) tr.setDocAttribute('suivi', !state.doc.attrs.suivi).setMeta(SANS_SUIVI, true).setMeta('addToHistory', false);
          return true;
        },
      trancher:
        (accepter, de = 0, à = Infinity) =>
        ({ tr, state, dispatch }) => {
          const concernées = listerRévisions(state.doc).filter((r) => r.de < à && r.à > de);
          if (!concernées.length) return false;
          if (dispatch) {
            for (const r of concernées.reverse()) {
              const [a, b] = [Math.max(r.de, de), Math.min(r.à, à)];
              if ((r.type === 'insertion') === accepter) tr.removeMark(a, b, state.schema.marks[r.type]);
              else tr.delete(a, b);
            }
            tr.setMeta(SANS_SUIVI, true);
          }
          return true;
        },
      ajouterCommentaire:
        (texte) =>
        ({ tr, state, dispatch }) => {
          let { from, to } = state.selection;
          if (from === to) {
            // Rien de sélectionné : le mot sous le curseur.
            const $p = state.selection.$from;
            const contenu = $p.parent.textBetween(0, $p.parent.content.size, ' ', ' ');
            const i = $p.parentOffset;
            const avant = /[\p{L}\p{N}'’-]*$/u.exec(contenu.slice(0, i))![0].length;
            const après = /^[\p{L}\p{N}'’-]*/u.exec(contenu.slice(i))![0].length;
            [from, to] = [from - avant, to + après];
          }
          if (from === to || !textePrésent(state.doc, from, to)) return false;
          if (dispatch) {
            const id = `c${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
            const tous = nettoyerCommentaires(state.doc.attrs.commentaires);
            tous[id] = { auteur: auteur(), date: new Date().toISOString().slice(0, 16), texte };
            tr.addMark(from, to, state.schema.marks.commentaire.create({ id })).setDocAttribute('commentaires', tous).setMeta(SANS_SUIVI, true).setMeta(clé, { choisi: id });
          }
          return true;
        },
      modifierCommentaires:
        (changer) =>
        ({ tr, state, dispatch }) => {
          const tous = structuredClone(nettoyerCommentaires(state.doc.attrs.commentaires));
          changer(tous);
          if (dispatch) tr.setDocAttribute('commentaires', tous).setMeta(SANS_SUIVI, true);
          return true;
        },
      retirerCommentaire:
        (id) =>
        ({ tr, state, dispatch }) => {
          const place = listerCommentaires(state.doc).find((c) => c.id === id);
          if (!place) return false;
          if (dispatch) {
            const { [id]: _retiré, ...restants } = nettoyerCommentaires(state.doc.attrs.commentaires);
            tr.removeMark(place.de, place.à, state.schema.marks.commentaire.create({ id })).setDocAttribute('commentaires', restants).setMeta(SANS_SUIVI, true);
          }
          return true;
        },
      choisirCommentaire:
        (id) =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(clé, { choisi: id });
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return { 'Mod-Alt-r': () => this.editor.commands.basculerSuivi() };
  },
});
