import type { Editor, JSONContent } from '@tiptap/core';
import { Fragment, type Node as Noeud } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { isInTable, selectedRect } from '@tiptap/pm/tables';
import { decodeDocument } from '../../formats';
import { pourLecture } from '../../formats/page-web';
import type { Bridge } from '../../shared/bridge';
import { comparer } from '../../shared/comparer';
import type { Notice } from '../document-controller';
import { SANS_SUIVI } from './relecture';

type Dire = (n: Notice) => void;
const ordre = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

/** Trie les paragraphes choisis, la liste où se trouve le curseur, ou les lignes du tableau d'après la colonne du curseur. */
export function trier(éditeur: Editor, sens: 1 | -1, notify: Dire): void {
  const { state, view } = éditeur;
  const comparerTextes = (a: string, b: string): number => (a && b ? ordre.compare(a, b) * sens : a ? -1 : b ? 1 : 0); // les vides restent en bas
  if (isInTable(state)) {
    const { table, tableStart, left, map } = selectedRect(state);
    const rangées = Array.from({ length: table.childCount }, (_, i) => table.child(i));
    if (rangées.some((r) => r.childCount !== map.width)) return notify({ kind: 'info', text: 'Un tableau aux cellules fusionnées ne peut pas être trié.' });
    const têtes = rangées.findIndex((r) => !Array.from({ length: r.childCount }, (_, k) => r.child(k)).every((c) => c.type.name === 'tableHeader'));
    if (têtes < 0) return;
    const triées = [...rangées.slice(0, têtes), ...rangées.slice(têtes).sort((a, b) => comparerTextes(a.child(left).textContent.trim(), b.child(left).textContent.trim()))];
    view.dispatch(state.tr.replaceWith(tableStart, tableStart + table.content.size, triées).setMeta(SANS_SUIVI, true));
    éditeur.commands.setTextSelection(tableStart + 3);
    return view.focus();
  }
  const plage = suiteÀTrier(éditeur);
  if (!plage) return notify({ kind: 'info', text: 'Sélectionne d’abord les paragraphes à trier, ou place-toi dans une liste ou un tableau.' });
  const triés = [...plage.blocs].sort((a, b) => comparerTextes(a.textContent.trim(), b.textContent.trim()));
  const tr = state.tr.replaceWith(plage.de, plage.à, triés).setMeta(SANS_SUIVI, true);
  view.dispatch(tr.setSelection(TextSelection.between(tr.doc.resolve(plage.de + 1), tr.doc.resolve(plage.à - 1))).scrollIntoView());
  view.focus();
}
/** Les blocs voisins que couvre la sélection, ou toute la liste quand elle tient dans une seule ligne. */
function suiteÀTrier(éditeur: Editor): { de: number; à: number; blocs: Noeud[] } | null {
  const { $from, $to } = éditeur.state.selection;
  for (let d = $from.sharedDepth($to.pos); d >= 0; d--) {
    const parent = $from.node(d);
    if (parent.isTextblock || /Item$/.test(parent.type.name)) continue;
    let [de, à] = [$from.index(d), $to.indexAfter(d)];
    if (à - de < 2 && /List$/.test(parent.type.name)) [de, à] = [0, parent.childCount];
    if (à - de >= 2) return { de: $from.posAtIndex(de, d), à: $from.posAtIndex(à, d), blocs: Array.from({ length: à - de }, (_, i) => parent.child(de + i)) };
  }
  return null;
}

/** Les paragraphes choisis deviennent un tableau, coupés aux tabulations, aux points-virgules ou aux virgules. */
export function enTableau(éditeur: Editor, notify: Dire): void {
  const { state, view } = éditeur;
  const bloc = state.selection.$from.blockRange(state.selection.$to);
  const lignes: Noeud[] = [];
  if (bloc && !isInTable(state)) for (let i = bloc.startIndex; i < bloc.endIndex; i++) lignes.push(bloc.parent.child(i));
  if (!bloc || !lignes.length || !lignes.every((l) => l.type.name === 'paragraph') || state.selection.empty) return notify({ kind: 'info', text: 'Sélectionne d’abord les lignes de texte à mettre en tableau.' });
  const signe = ['\t', ';', ','].find((s) => lignes.some((l) => l.textContent.includes(s)));
  const { paragraph, table, tableRow, tableCell } = state.schema.nodes;
  const rangées = lignes.filter((l) => l.content.size).map((l) => {
    const morceaux: Fragment[] = [];
    let début = 0;
    if (signe) l.forEach((n, pos) => { if (n.isText) for (let i = n.text!.indexOf(signe); i >= 0; i = n.text!.indexOf(signe, i + 1)) { morceaux.push(l.content.cut(début, pos + i)); début = pos + i + 1; } });
    return [...morceaux, l.content.cut(début)];
  });
  const largeur = Math.min(60, Math.max(1, ...rangées.map((r) => r.length)));
  const propre = (f: Fragment | undefined): Fragment => {
    if (!f?.firstChild?.isText || !/^ +/.test(f.firstChild.text!)) return f ?? Fragment.empty;
    return f.cut(/^ +/.exec(f.firstChild.text!)![0].length);
  };
  const noeud = table.create(null, rangées.map((r) => tableRow.create(null, Array.from({ length: largeur }, (_, k) => tableCell.create(null, paragraph.create(null, propre(r[k])))))));
  const tr = state.tr.replaceWith(bloc.start, bloc.end, noeud).setMeta(SANS_SUIVI, true);
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(bloc.start + 3))).scrollIntoView());
  view.focus();
}

/** Le tableau devient des paragraphes : une ligne chacun, les cellules séparées par des tabulations. */
export function enTexte(éditeur: Editor): void {
  const { state, view } = éditeur;
  if (!isInTable(state)) return;
  const { table, tableStart } = selectedRect(state);
  const { paragraph } = state.schema.nodes;
  const lignes: Noeud[] = [];
  table.forEach((r) => {
    let contenu = Fragment.empty;
    r.forEach((c, _pos, k) => {
      if (k) contenu = contenu.addToEnd(state.schema.text('\t'));
      let premier = true;
      c.descendants((n) => {
        if (!n.isTextblock) return true;
        if (!premier && n.content.size) contenu = contenu.addToEnd(state.schema.text(' '));
        contenu = contenu.append(n.content);
        premier = false;
        return false;
      });
    });
    lignes.push(paragraph.create(null, contenu));
  });
  const tr = state.tr.replaceWith(tableStart - 1, tableStart - 1 + table.nodeSize, lignes).setMeta(SANS_SUIVI, true);
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(tableStart))).scrollIntoView());
  view.focus();
}

/** Montre ce qui a changé depuis un autre document, en modifications à accepter ou à refuser. */
export async function comparerAvec(éditeur: Editor, bridge: Bridge, notify: Dire): Promise<void> {
  const choix = await bridge.openDialog();
  if (choix.status === 'error') return notify({ kind: 'error', text: choix.message });
  if (choix.status !== 'opened') return;
  try {
    const ancien = pourLecture((await decodeDocument(choix.file.name, choix.file.bytes)).doc);
    const nouveau = pourLecture(éditeur.getJSON());
    const { doc, changements } = comparer(ancien, nouveau, { auteur: 'Comparaison', date: new Date().toISOString() });
    if (!changements) return notify({ kind: 'info', text: `Aucune différence de texte avec « ${choix.file.name} ».` });
    const contenu = éditeur.schema.nodeFromJSON({ type: 'doc', content: doc.content } as JSONContent);
    contenu.check();
    const { tr, doc: avant } = éditeur.state;
    éditeur.view.dispatch(tr.replaceWith(0, avant.content.size, contenu.content).setMeta(SANS_SUIVI, true));
    notify({ kind: 'info', text: `${changements} ${changements > 1 ? 'différences' : 'différence'} avec « ${choix.file.name} ». « Tout accepter » garde ton texte, « Tout refuser » revient à l’autre.` });
  } catch (erreur) {
    notify({ kind: 'error', text: erreur instanceof Error && erreur.name === 'FormatError' ? erreur.message : 'Ce document n’a pas pu être comparé.' });
  }
}
