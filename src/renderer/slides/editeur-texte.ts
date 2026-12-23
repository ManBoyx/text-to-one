import { baseKeymap, chainCommands, createParagraphNear, deleteSelection, joinBackward, joinForward, liftEmptyBlock, newlineInCode, selectAll, splitBlockKeepMarks } from '@tiptap/pm/commands';
import { history, redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history';
import { keymap } from '@tiptap/pm/keymap';
import { Fragment, Schema, Slice, type Mark, type Node } from '@tiptap/pm/model';
import { EditorState, Plugin, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, EditorView } from '@tiptap/pm/view';
import { retraitDeListe, styleDuParagraphe } from '../../formats/slides/heritage';
import { sansVide, type LevelStyle, type Paragraph, type ParaStyle, type Run, type RunStyle, type TextBody } from '../../formats/slides/model';
import { styleDeMorceau, styleDeParagraphe } from '../../formats/slides/ttp';
import { calculerParagraphes, cssDuMorceau, enStyle, type ContexteDeTexte } from './texte';
import { htmlEnParagraphes } from './coller';

/** Édition du texte sur place : le même aspect que l'affichage, avec toute la mise en forme par morceaux. */

const lireJson = (texte: string | null): Record<string, unknown> => {
  try { return JSON.parse(texte ?? '{}') as Record<string, unknown>; } catch { return {}; }
};

const créerSchéma = (contexte: () => ContexteDeTexte): Schema =>
  new Schema({
    nodes: {
      doc: { content: 'par+' },
      par: {
        content: 'inline*',
        attrs: { style: { default: {} }, level: { default: 0 }, end: { default: null } },
        toDOM: (n) => ['div', { class: 'par', 'data-p': JSON.stringify({ ...n.attrs.style, level: n.attrs.level }) }, 0],
        parseDOM: [{ tag: 'div.par', getAttrs: (e) => { const o = lireJson((e as HTMLElement).dataset.p ?? null); return { style: styleDeParagraphe(o), level: Number(o.level) || 0 }; } }, { tag: 'p' }, { tag: 'div' }, { tag: 'li' }],
      },
      text: { group: 'inline' },
      saut: { group: 'inline', inline: true, selectable: false, toDOM: () => ['br'], parseDOM: [{ tag: 'br' }] },
      champ: {
        group: 'inline', inline: true, atom: true, attrs: { type: { default: 'slidenum' } },
        toDOM: (n) => ['span', { class: 'champ', 'data-champ': n.attrs.type }, n.attrs.type === 'date' ? new Date().toLocaleDateString('fr-FR') : String(contexte().numéro)],
        parseDOM: [{ tag: 'span[data-champ]', getAttrs: (e) => ({ type: (e as HTMLElement).dataset.champ === 'date' ? 'date' : 'slidenum' }) }],
      },
    },
    marks: {
      m: {
        attrs: { style: { default: {} } },
        toDOM: (k) => ['span', { style: enStyle(cssDuMorceau(k.attrs.style as RunStyle, contexte())), 'data-s': JSON.stringify(k.attrs.style) }, 0],
        parseDOM: [{ tag: 'span[data-s]', getAttrs: (e) => ({ style: styleDeMorceau(lireJson((e as HTMLElement).dataset.s ?? null)) }) }],
      },
    },
  });

const styleDe = (marques: readonly Mark[] | null | undefined): RunStyle => (marques?.find((k) => k.type.name === 'm')?.attrs.style as RunStyle | undefined) ?? {};

function versNœuds(schéma: Schema, paragraphes: Paragraph[]): Node[] {
  return paragraphes.map((p) => {
    const { runs, end, level, ...style } = p;
    const contenu = runs.flatMap((r): Node[] => {
      const { text, field, ...s } = r;
      const marques = Object.keys(s).length ? [schéma.marks.m.create({ style: s })] : [];
      if (field) return [schéma.nodes.champ.create({ type: field }, null, marques)];
      return text.split('\n').flatMap((t, i) => [...(i ? [schéma.nodes.saut.create(null, null, marques)] : []), ...(t ? [schéma.text(t, marques)] : [])]);
    });
    return schéma.nodes.par.create({ style, level: level ?? 0, end: end ?? null }, contenu);
  });
}
function versParagraphes(doc: Node): Paragraph[] {
  const liste: Paragraph[] = [];
  doc.forEach((p) => {
    const runs: Run[] = [];
    p.forEach((n) => {
      const s = styleDe(n.marks);
      if (n.type.name === 'champ') { runs.push({ text: '', field: n.attrs.type, ...s }); return; }
      const texte = n.type.name === 'saut' ? '\n' : (n.text ?? '');
      const dernier = runs[runs.length - 1];
      if (dernier && !dernier.field) {
        const { text, ...sd } = dernier;
        if (JSON.stringify(sd) === JSON.stringify(s)) { dernier.text = text + texte; return; }
      }
      runs.push({ text: texte, ...s });
    });
    liste.push(sansVide<Paragraph>({ ...(p.attrs.style as ParaStyle), level: p.attrs.level || undefined, runs, end: !runs.length && p.attrs.end ? p.attrs.end : undefined }));
  });
  return liste;
}

export interface OptionsÉditeur {
  /** L'élément « .txt-corps » de l'objet affiché. */
  élément: HTMLElement;
  corps: TextBody;
  contexte: ContexteDeTexte;
  surTexte: (paragraphes: Paragraph[]) => void;
  surSélection: () => void;
  surFin: () => void;
  /** Tab dans un tableau passe à la cellule voisine ; renvoie faux ailleurs. */
  surTab?: (arrière: boolean) => boolean;
  /** Coller une image pendant la saisie la pose sur la diapositive. */
  surFichiers?: (fichiers: File[]) => boolean;
}

export class ÉditeurDeTexte {
  readonly vue: EditorView;
  private readonly schéma: Schema;

  constructor(private readonly o: OptionsÉditeur, départ: { x: number; y: number } | 'tout' | 'fin' = 'fin') {
    const schéma = (this.schéma = créerSchéma(() => o.contexte));
    const habiller = (doc: Node): DecorationSet => {
      const calculs = calculerParagraphes({ ...o.corps, paragraphs: versParagraphes(doc) }, o.contexte);
      const décors: Decoration[] = [];
      let i = 0;
      doc.forEach((p, pos) => { const { css, puce } = calculs[i++]; décors.push(Decoration.node(pos, pos + p.nodeSize, { style: enStyle(css), ...(puce ? { 'data-puce': puce } : {}) })); });
      return DecorationSet.create(doc, décors);
    };
    const décoration: Plugin = new Plugin({
      state: { init: (_, s) => habiller(s.doc), apply: (tr, avant) => (tr.docChanged || tr.getMeta('redessiner') ? habiller(tr.doc) : avant) },
      props: { decorations: (s) => décoration.getState(s) },
      // Le texte tapé dans un paragraphe vide reprend la mise en forme qui y avait été choisie.
      appendTransaction: (_trs, _avant, s) => {
        const { $from, empty } = s.selection;
        const p = $from.parent;
        if (!empty || p.type.name !== 'par' || p.content.size) return null;
        const fin = p.attrs.end as RunStyle | null;
        if (s.storedMarks) return JSON.stringify(styleDe(s.storedMarks)) === JSON.stringify(fin ?? {}) ? null : s.tr.setNodeMarkup($from.before(), null, { ...p.attrs, end: styleDe(s.storedMarks) }).setStoredMarks(s.storedMarks);
        return fin && Object.keys(fin).length ? s.tr.setStoredMarks([schéma.marks.m.create({ style: fin })]) : null;
      },
    });
    const état = EditorState.create({
      doc: schéma.nodes.doc.create(null, versNœuds(schéma, o.corps.paragraphs)),
      plugins: [
        décoration, history(),
        keymap({
          Escape: () => (o.surFin(), true), Enter: (s, d) => this.entrée(s, d), 'Shift-Enter': (s, d) => (d?.(s.tr.replaceSelectionWith(schéma.nodes.saut.create(), true).scrollIntoView()), true),
          Tab: () => o.surTab?.(false) || this.tabulation(1), 'Shift-Tab': () => o.surTab?.(true) || this.tabulation(-1), Backspace: chainCommands(deleteSelection, (s) => this.reculer(s), joinBackward), Delete: chainCommands(deleteSelection, joinForward), 'Mod-a': selectAll,
        }),
        keymap(baseKeymap),
      ],
    });
    this.vue = new EditorView({ mount: o.élément }, {
      state: état,
      attributes: { class: 'is-editing', 'aria-label': 'Texte de l’objet', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      dispatchTransaction: (tr) => {
        this.vue.updateState(this.vue.state.apply(tr));
        if (tr.docChanged) o.surTexte(versParagraphes(this.vue.state.doc));
        if (tr.docChanged || tr.selectionSet || tr.storedMarksSet) o.surSélection();
      },
      handleTextInput: (vue, de, à, texte) => this.listeAuto(vue, de, à, texte),
      handlePaste: (vue, e) => {
        const presse = e.clipboardData;
        if (!presse) return false;
        const html = presse.getData('text/html');
        const texte = presse.getData('text/plain');
        const fichiers = [...presse.files];
        if (fichiers.length && !texte && o.surFichiers?.(fichiers)) return true;
        if (html.includes('data-pm-slice') && !(e as unknown as { shiftKey?: boolean }).shiftKey) return false;
        const p = html ? htmlEnParagraphes(html) : texte.replace(/\r/g, '').split('\n').map((t): Paragraph => ({ runs: t ? [{ text: t }] : [] }));
        this.insérer(vue, p);
        return true;
      },
    });
    const { state } = this.vue;
    if (départ === 'tout') this.vue.dispatch(state.tr.setSelection(TextSelection.create(state.doc, 1, Math.max(1, state.doc.content.size - 1))));
    else {
      const pos = typeof départ === 'object' ? this.vue.posAtCoords({ left: départ.x, top: départ.y })?.pos : undefined;
      this.vue.dispatch(state.tr.setSelection(pos === undefined ? TextSelection.atEnd(state.doc) : TextSelection.near(state.doc.resolve(pos))));
    }
    this.vue.focus();
  }

  détruire(): void { this.vue.destroy(); }
  redessiner(): void { this.vue.dispatch(this.vue.state.tr.setMeta('redessiner', true)); }
  get paragraphes(): Paragraph[] { return versParagraphes(this.vue.state.doc); }
  annuler(): boolean { return undoDepth(this.vue.state) > 0 && undo(this.vue.state, this.vue.dispatch); }
  rétablir(): boolean { return redoDepth(this.vue.state) > 0 && redo(this.vue.state, this.vue.dispatch); }

  // ---------- Mise en forme ----------

  /** La mise en forme au curseur : celle du morceau, par-dessus celle du paragraphe. */
  style(): LevelStyle {
    const { state } = this.vue;
    const { $from, from, to, empty } = state.selection;
    const rang = $from.index(0);
    const p = this.paragraphes[Math.min(rang, state.doc.childCount - 1)];
    const base = styleDuParagraphe(this.o.corps, p, this.o.contexte.origine);
    let r = styleDe(state.storedMarks ?? $from.marks());
    if (!empty) state.doc.nodesBetween(from, to, (n) => { if (n.isInline) { r = styleDe(n.marks); return false; } return !(n.isInline); });
    return { ...base, ...r };
  }
  get niveau(): number { return this.vue.state.selection.$from.node(1)?.attrs.level ?? 0; }
  texteSélectionné(): string { const { from, to } = this.vue.state.selection; return this.vue.state.doc.textBetween(from, to, '\n', '\n'); }

  styliser(patch: RunStyle | null): void {
    const { state } = this.vue;
    const { from, to, empty, $from } = state.selection;
    const m = this.schéma.marks.m;
    const fondre = (s: RunStyle): RunStyle => (patch ? sansVide({ ...s, ...patch }) : sansVide({ link: s.link }));
    let tr = state.tr;
    if (empty) {
      const neuf = fondre(styleDe(state.storedMarks ?? $from.marks()));
      tr = tr.setStoredMarks(Object.keys(neuf).length ? [m.create({ style: neuf })] : []);
      if (!$from.parent.content.size) tr = tr.setNodeMarkup($from.before(), null, { ...$from.parent.attrs, end: neuf }).setStoredMarks([m.create({ style: neuf })]);
    } else {
      state.doc.nodesBetween(from, to, (n, pos) => {
        if (!n.isInline) return;
        const [a, b] = [Math.max(from, pos), Math.min(to, pos + n.nodeSize)];
        const neuf = fondre(styleDe(n.marks));
        tr = tr.removeMark(a, b, m);
        if (Object.keys(neuf).length) tr = tr.addMark(a, b, m.create({ style: neuf }));
      });
    }
    this.vue.dispatch(tr);
  }
  /** Change les paragraphes sélectionnés. */
  paragrapher(f: (p: { style: ParaStyle; level: number }) => { style?: ParaStyle; level?: number }): void {
    const { state } = this.vue;
    let tr = state.tr;
    state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => {
      if (n.type.name !== 'par') return true;
      const neuf = f({ style: n.attrs.style, level: n.attrs.level });
      tr = tr.setNodeMarkup(pos, null, { ...n.attrs, style: sansVide({ ...(neuf.style ?? n.attrs.style) }), level: Math.max(0, Math.min(8, neuf.level ?? n.attrs.level)) });
      return false;
    });
    this.vue.dispatch(tr.setStoredMarks(state.storedMarks));
  }
  écrire(texte: string): void { this.vue.dispatch(this.vue.state.tr.insertText(texte)); }
  insérerChamp(type: 'slidenum' | 'date'): void { this.vue.dispatch(this.vue.state.tr.replaceSelectionWith(this.schéma.nodes.champ.create({ type }), true)); }

  // ---------- Clavier ----------

  private tabulation(sens: 1 | -1): boolean {
    const { $from, empty } = this.vue.state.selection;
    // Au milieu d'un texte sans puce, Tab écrit une tabulation, comme dans PowerPoint.
    if (sens === 1 && empty && $from.parentOffset > 0) { this.écrire('\t'); return true; }
    this.paragrapher((p) => ({ level: p.level + sens }));
    return true;
  }
  private entrée(s: EditorState, d?: (tr: Transaction) => void): boolean {
    const { $from, empty } = s.selection;
    const p = $from.parent;
    if (empty && !p.content.size && p.attrs.level > 0) { this.paragrapher((x) => ({ level: x.level - 1 })); return true; }
    if (empty && !p.content.size && (p.attrs.style as ParaStyle).bullet) { this.paragrapher((x) => ({ style: { ...x.style, bullet: undefined, margin: undefined, indent: undefined } })); return true; }
    const ok = chainCommands(newlineInCode, createParagraphNear, (st, di) => (st.selection.$from.parent.content.size ? false : liftEmptyBlock(st, di)), splitBlockKeepMarks)(s, d);
    return ok;
  }
  private reculer(s: EditorState): boolean {
    const { $from, empty } = s.selection;
    if (!empty || $from.parentOffset > 0) return false;
    if ($from.parent.attrs.level > 0) { this.paragrapher((x) => ({ level: x.level - 1 })); return true; }
    if ((this.style().bullet ?? null) !== null) { this.paragrapher((x) => ({ style: { ...x.style, bullet: null, margin: 0, indent: 0 } })); return true; }
    return false;
  }
  /** « - », « * » ou « 1. » suivis d'une espace en début de paragraphe commencent une liste. */
  private listeAuto(vue: EditorView, de: number, à: number, texte: string): boolean {
    if (texte !== ' ' || de !== à) return false;
    const { $from } = vue.state.selection;
    const début = $from.parent.textBetween(0, $from.parentOffset, '', '?');
    const signe = début === '-' || début === '*' ? { char: début === '-' ? '–' : '•' } : /^1[.)]$/.test(début) ? { num: début === '1.' ? ('arabicPeriod' as const) : ('arabicParenR' as const) } : null;
    if (!signe || this.style().bullet) return false;
    const taille = this.style().size ?? 18;
    vue.dispatch(vue.state.tr.delete($from.start(), $from.pos));
    this.paragrapher((p) => ({ style: { ...p.style, bullet: signe, ...retraitDeListe(taille, p.level) } }));
    return true;
  }
  private insérer(vue: EditorView, p: Paragraph[]): void {
    const nœuds = versNœuds(this.schéma, p.length ? p : [{ runs: [] }]);
    // Une seule ligne prend l'aspect du texte où on la colle ; plusieurs lignes gardent leurs paragraphes.
    const { state } = vue;
    if (nœuds.length === 1) { const marques = state.storedMarks ?? state.selection.$from.marks(); const seuls: Node[] = []; nœuds[0].forEach((n) => seuls.push(n.mark(n.marks.length || !marques.length ? (n.marks.length && marques.length ? [this.schéma.marks.m.create({ style: { ...styleDe(marques), ...styleDe(n.marks) } })] : n.marks) : marques))); vue.dispatch(state.tr.replaceSelection(new Slice(Fragment.from(seuls), 0, 0)).scrollIntoView()); return; }
    vue.dispatch(state.tr.replaceSelection(new Slice(Fragment.from(nœuds), 1, 1)).scrollIntoView());
  }
}
