import { Extension, InputRule, type Editor } from '@tiptap/core';
import type { Mark } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { nettoyerPage, type AttributsDeParagraphe, type MiseEnPage } from '../../shared/mise-en-page';
import type { Bridge } from '../../shared/bridge';
import { LÉGENDE, ancreDeTitre, ancreDuLien, nomDAncre } from '../../shared/renvois';
import { miseEnForme, nettoyerStyles, type MiseEnFormeDeStyle, type StylesDuDocument } from '../../shared/styles-texte';
import { nomDePolice } from '../ui/polices';
import { préférences } from '../ui/preferences';

// ---------- Page et styles du document ----------

export const pageDuDocument = (éditeur: Editor): MiseEnPage => nettoyerPage(éditeur.state.doc.attrs.page);
export function changerPage(éditeur: Editor, patch: Partial<MiseEnPage>): void {
  éditeur.view.dispatch(éditeur.state.tr.setDocAttribute('page', nettoyerPage({ ...pageDuDocument(éditeur), ...patch })));
}
export const stylesDuDocument = (éditeur: Editor): StylesDuDocument => nettoyerStyles(éditeur.state.doc.attrs.styles);
export function changerStyles(éditeur: Editor, styles: StylesDuDocument): void {
  éditeur.view.dispatch(éditeur.state.tr.setDocAttribute('styles', nettoyerStyles(styles)));
}

/** Le style du paragraphe où se trouve le curseur. */
export function styleCourant(éditeur: Editor): string {
  if (éditeur.isActive('codeBlock')) return 'code';
  const niveau = [1, 2, 3, 4, 5, 6].find((n) => éditeur.isActive('heading', { level: n }));
  if (niveau) return `titre${niveau}`;
  if (éditeur.isActive('blockquote')) return 'citation';
  return String(éditeur.getAttributes('paragraph').style ?? 'normal');
}
export function appliquerStyle(éditeur: Editor, id: string): void {
  const chaîne = éditeur.chain().focus();
  if (id !== 'citation' && éditeur.isActive('blockquote')) chaîne.unsetBlockquote();
  if (id === 'code') chaîne.setCodeBlock();
  else if (id === 'citation') chaîne.setParagraph().setParagraphe({ style: null }).setBlockquote();
  else if (/^titre[1-6]$/.test(id)) chaîne.setHeading({ level: Number(id.slice(5)) as 1 }).setParagraphe({ style: null });
  else chaîne.setParagraph().setParagraphe({ style: id === 'normal' ? null : id });
  chaîne.run();
}
/** La mise en forme du texte choisi, écrite comme un style : pour « mettre le style à jour d'après la sélection ». */
export function formeDeLaSélection(éditeur: Editor): MiseEnFormeDeStyle {
  const t = éditeur.getAttributes('textStyle') as { fontFamily?: string; fontSize?: string; color?: string; casse?: string };
  const p = éditeur.state.selection.$from.parent.attrs as AttributsDeParagraphe & { textAlign?: string; lineHeight?: string };
  const base = miseEnForme(styleCourant(éditeur), stylesDuDocument(éditeur));
  const forme: MiseEnFormeDeStyle = { ...base };
  if (t.fontFamily) forme.police = nomDePolice(t.fontFamily);
  if (t.fontSize) forme.taille = parseFloat(t.fontSize) || base.taille;
  if (t.color) forme.couleur = t.color;
  if (t.casse) forme.majuscules = t.casse === 'majuscules';
  if (éditeur.isActive('bold')) forme.gras = true;
  if (éditeur.isActive('italic')) forme.italique = true;
  if (éditeur.isActive('underline')) forme.souligne = true;
  if (p.textAlign) forme.alignement = p.textAlign as MiseEnFormeDeStyle['alignement'];
  if (p.lineHeight) forme.interligne = Number(p.lineHeight);
  for (const clé of ['avant', 'apres', 'retrait', 'premiere'] as const) if (typeof p[clé] === 'number') forme[clé] = p[clé]!;
  return forme;
}

// ---------- Casse ----------

export type Casse = 'majuscules' | 'minuscules' | 'phrase' | 'mots' | 'inverser';
export const CASSES: [Casse, string][] = [['phrase', 'Majuscule en début de phrase'], ['minuscules', 'minuscules'], ['majuscules', 'MAJUSCULES'], ['mots', 'Majuscule À Chaque Mot'], ['inverser', 'iNVERSER lA cASSE']];

/** Change les lettres elles-mêmes (et non leur affichage), en gardant la mise en forme de chaque morceau. */
export function changerCasse(éditeur: Editor, casse: Casse): boolean {
  let { from, to } = éditeur.state.selection;
  if (from === to) {
    const $p = éditeur.state.selection.$from;
    const texte = $p.parent.textBetween(0, $p.parent.content.size, ' ', ' ');
    from -= /[\p{L}\p{N}'’-]*$/u.exec(texte.slice(0, $p.parentOffset))![0].length;
    to += /^[\p{L}\p{N}'’-]*/u.exec(texte.slice($p.parentOffset))![0].length;
  }
  if (from === to) return false;
  const { tr, schema, doc } = éditeur.state;
  const morceaux: { de: number; à: number; texte: string; marques: readonly Mark[] }[] = [];
  let début = true; // début d'un mot, ou d'une phrase
  doc.nodesBetween(from, to, (n, pos) => {
    if (n.isTextblock) début = true;
    if (!n.isText) return;
    const [a, b] = [Math.max(from, pos), Math.min(to, pos + n.nodeSize)];
    let sortie = '';
    for (const c of n.text!.slice(a - pos, b - pos)) {
      if (casse === 'majuscules') sortie += c.toLocaleUpperCase('fr');
      else if (casse === 'minuscules') sortie += c.toLocaleLowerCase('fr');
      else if (casse === 'inverser') sortie += c === c.toLocaleUpperCase('fr') ? c.toLocaleLowerCase('fr') : c.toLocaleUpperCase('fr');
      else {
        const lettre = /[\p{L}\p{N}]/u.test(c);
        sortie += début && lettre ? c.toLocaleUpperCase('fr') : c.toLocaleLowerCase('fr');
        if (lettre) début = false;
        else if (casse === 'mots' ? /[\s\-’'(«"]/.test(c) : /[.!?…]/.test(c)) début = true;
      }
    }
    morceaux.push({ de: a, à: b, texte: sortie, marques: n.marks });
  });
  // Du dernier au premier : une lettre peut en devenir deux (« ß »), les positions d'avant ne bougent pas.
  for (const m of morceaux.reverse()) tr.replaceWith(m.de, m.à, schema.text(m.texte, m.marques));
  const taille = tr.doc.content.size - doc.content.size;
  tr.setSelection(TextSelection.create(tr.doc, from, to + taille));
  éditeur.view.dispatch(tr);
  éditeur.view.focus();
  return true;
}

// ---------- Reproduire la mise en forme ----------

const PARAGRAPHE = ['style', 'retrait', 'retraitDroit', 'premiere', 'avant', 'apres', 'fond', 'bordure', 'textAlign', 'lineHeight'];
export class Pinceau {
  private pris: { marques: readonly Mark[]; paragraphe: Record<string, unknown>; niveau: number | null } | null = null;
  private garder = false;
  constructor(private éditeur: Editor, private surChangement: (actif: boolean) => void) {}
  get actif(): boolean { return this.pris !== null; }
  /** Prend la mise en forme sous le curseur ; un double-clic la garde pour plusieurs endroits. */
  prendre(garder: boolean): void {
    if (this.pris && !garder) return this.poser();
    const { $from, from, to, empty } = this.éditeur.state.selection;
    const $p = empty ? $from : this.éditeur.state.doc.resolve(Math.min(from + 1, to));
    const p = $from.parent;
    this.pris = { marques: (this.éditeur.state.storedMarks ?? $p.marks()).filter((m) => !/^(commentaire|insertion|suppression|link)$/.test(m.type.name)), paragraphe: Object.fromEntries(PARAGRAPHE.map((k) => [k, p.attrs[k] ?? null])), niveau: p.type.name === 'heading' ? Number(p.attrs.level) : null };
    this.garder = garder;
    this.surChangement(true);
  }
  poser(): void {
    this.pris = null;
    this.surChangement(false);
  }
  /** Applique ce qui a été pris à la nouvelle sélection. */
  appliquer(): void {
    const { state } = this.éditeur;
    const { from, to, empty, $from, $to } = state.selection;
    if (!this.pris || empty) return;
    const { pris } = this;
    const { tr, schema } = state;
    for (const type of Object.values(schema.marks)) if (!/^(commentaire|insertion|suppression|link)$/.test(type.name)) tr.removeMark(from, to, type);
    for (const m of pris.marques) tr.addMark(from, to, m);
    // Un paragraphe entier choisi prend aussi les retraits, l'alignement et le style.
    if (($from.parentOffset === 0 && $to.parentOffset === $to.parent.content.size) || $from.parent !== $to.parent) {
      state.doc.nodesBetween(from, to, (n, pos) => {
        if (n.type.name !== 'paragraph' && n.type.name !== 'heading') return;
        const type = pris.niveau ? schema.nodes.heading : schema.nodes.paragraph;
        tr.setNodeMarkup(pos, state.doc.resolve(pos).parent.canReplaceWith(0, 0, type) || n.type === type ? type : n.type, { ...n.attrs, ...pris.paragraphe, ...(pris.niveau ? { level: pris.niveau } : {}) });
        return false;
      });
    }
    this.éditeur.view.dispatch(tr);
    if (!this.garder) this.poser();
  }
}

// ---------- Frappe ----------

/** Corrections pendant la frappe (Retour arrière les annule), touche Tab et raccourcis de Word. */
export const Frappe = Extension.create({
  name: 'frappe',
  addInputRules() {
    const règle = (find: RegExp, faire: (m: RegExpMatchArray) => string) =>
      new InputRule({
        find,
        handler: ({ state, range, match }) => {
          if (!préférences().typographie || state.selection.$from.parent.type.spec.code) return null;
          state.tr.insertText(faire(match), range.from, range.to);
        },
      });
    const FRACTIONS: Record<string, string> = { '1/2': '½', '1/4': '¼', '3/4': '¾' };
    return [
      règle(/(?:^|[\s(\[«])(")$/, (m) => `${m[0].slice(0, -1)}«\u00a0`),
      règle(/[^\s(\[«](")$/, (m) => `${m[0].slice(0, -1)}\u00a0»`),
      règle(/\.\.\.$/, () => '…'),
      règle(/-->$/, () => '→'),
      règle(/<--$/, () => '←'),
      règle(/\s--\s$/, () => ' – '),
      règle(/\(c\)$/i, () => '©'),
      règle(/\(r\)$/i, () => '®'),
      règle(/\(tm\)$/i, () => '™'),
      règle(/(?:^|\s)(1\/2|1\/4|3\/4)\s$/, (m) => m[0].replace(m[1], FRACTIONS[m[1]])),
    ];
  },
  addKeyboardShortcuts() {
    const niveau = (n: number) => () => { appliquerStyle(this.editor, n ? `titre${n}` : 'normal'); return true; };
    return {
      Tab: () => {
        const e = this.editor;
        if (e.isActive('table') || e.isActive('listItem') || e.isActive('taskItem')) return false; // ces blocs ont leur propre usage de Tab
        const { $from, empty, from, to } = e.state.selection;
        if (e.isActive('codeBlock')) return e.commands.insertContent('  ');
        if (!empty && $from.parent !== e.state.selection.$to.parent) return e.commands.décaler(1);
        if (!empty && from === $from.start() && to === $from.end()) return e.commands.décaler(1);
        return e.chain().insertContent({ type: 'text', text: '\t' }).run();
      },
      'Shift-Tab': () => (this.editor.isActive('table') || this.editor.isActive('listItem') || this.editor.isActive('taskItem') ? false : this.editor.commands.décaler(-1)),
      'Mod-Enter': () => (this.editor.isActive('table') ? false : this.editor.commands.setPageBreak()),
      'Mod-Alt-1': niveau(1), 'Mod-Alt-2': niveau(2), 'Mod-Alt-3': niveau(3), 'Mod-Alt-4': niveau(4), 'Mod-Alt-0': niveau(0),
      'Mod-g': () => this.editor.commands.toggleBold(), // Ctrl+G dans Word en français
      'Mod-]': () => changerTaille(this.editor, 1), 'Mod-[': () => changerTaille(this.editor, -1),
      'Mod-Shift->': () => changerTaille(this.editor, 1), 'Mod-Shift-<': () => changerTaille(this.editor, -1),
      'Mod-m': () => this.editor.commands.décaler(1), 'Mod-Shift-m': () => this.editor.commands.décaler(-1),
    };
  },
});

export const TAILLES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96];
export const tailleCourante = (éditeur: Editor): number => parseFloat(String(éditeur.getAttributes('textStyle').fontSize ?? '')) || (miseEnForme(styleCourant(éditeur), stylesDuDocument(éditeur)).taille ?? miseEnForme('normal', stylesDuDocument(éditeur)).taille ?? 12);
export const policeCourante = (éditeur: Editor): string => nomDePolice(String(éditeur.getAttributes('textStyle').fontFamily ?? '')) || miseEnForme(styleCourant(éditeur), stylesDuDocument(éditeur)).police || miseEnForme('normal', stylesDuDocument(éditeur)).police || 'Arial';
export function changerTaille(éditeur: Editor, sens: 1 | -1): boolean {
  const t = tailleCourante(éditeur);
  const suivante = sens > 0 ? (TAILLES.find((x) => x > t) ?? t + 12) : (TAILLES.findLast((x) => x < t) ?? Math.max(1, t - 1));
  return éditeur.chain().focus().setFontSize(`${suivante}pt`).run();
}

// ---------- Divers ----------

/** Écrit « Figure 3. » (ou « Tableau 3. ») sous l'image ou le tableau choisi. */
export function insérerLégende(éditeur: Editor, genre: 'Figure' | 'Tableau'): void {
  const { doc, selection } = éditeur.state;
  const après = selection.$from.depth ? selection.$from.after(1) : selection.to;
  let n = 1;
  const suivantes: { de: number; à: number; numéro: number }[] = [];
  doc.descendants((p, pos) => {
    const l = p.type.name === 'paragraph' && p.attrs.style === 'legende' ? LÉGENDE.exec(p.textContent) : null;
    if (l?.[1] === genre) {
      if (pos < après) n = Number(l[3]) + 1;
      else suivantes.push({ de: pos + 1 + l[1].length + l[2].length, à: pos + 1 + l[0].length, numéro: Number(l[3]) });
    }
    return !p.isTextblock;
  });
  éditeur
    .chain()
    .focus()
    .command(({ tr, state }) => {
      // Les légendes suivantes de même genre avancent d'un numéro, si elles suivaient bien celle-ci.
      if (suivantes[0]?.numéro === n) for (const s of [...suivantes].reverse()) tr.replaceWith(s.de, s.à, state.schema.text(String(s.numéro + 1), doc.resolve(s.de).marks()));
      return true;
    })
    .insertContentAt(après, { type: 'paragraph', attrs: { style: 'legende' }, content: [{ type: 'text', text: `${genre} ${n}. ` }] })
    .run();
}

// ---------- Renvois ----------

export interface Cible { pos: number; texte: string; genre: 'titre' | 'légende'; niveau: number }
/** Les titres et les légendes : tout ce à quoi un lien du document peut mener. */
export function ciblesDuDocument(éditeur: Editor): Cible[] {
  const sortie: Cible[] = [];
  éditeur.state.doc.descendants((n, pos) => {
    const texte = n.isTextblock ? n.textContent.trim() : '';
    if (texte && n.type.name === 'heading') sortie.push({ pos, texte, genre: 'titre', niveau: Number(n.attrs.level) });
    else if (texte && n.attrs.style === 'legende') sortie.push({ pos, texte, genre: 'légende', niveau: 1 });
    return !n.isTextblock;
  });
  return sortie;
}
/** Fait de la sélection un lien vers ce titre ou cette légende ; sans sélection, écrit son nom. */
export function lierVers(éditeur: Editor, cible: Cible): void {
  const { state, view } = éditeur;
  const noeud = state.doc.nodeAt(cible.pos);
  if (!noeud) return;
  const { from, to, empty } = state.selection;
  const ancre = nomDAncre(noeud.attrs.ancre) ?? `repere_${Math.random().toString(36).slice(2, 10)}`;
  const tr = state.tr;
  if (noeud.attrs.ancre !== ancre) tr.setNodeAttribute(cible.pos, 'ancre', ancre);
  const lien = state.schema.marks.link.create({ href: `#${ancre}` });
  const nom = cible.genre === 'légende' ? (LÉGENDE.exec(cible.texte)?.[0] ?? cible.texte) : cible.texte;
  if (empty) tr.insert(from, state.schema.text(nom, [...(state.storedMarks ?? state.selection.$from.marks()).filter((m) => m.type !== lien.type), lien])).removeStoredMark(lien.type);
  else tr.addMark(from, to, lien);
  view.dispatch(tr);
  view.focus();
}
/** Va au repère d'un lien « #nom » : celui qui porte ce nom, sinon le titre qui s'écrit ainsi (Markdown, pages web). */
export function allerÀLAncre(éditeur: Editor, nom: string): boolean {
  let trouvé = -1;
  let titre = -1;
  éditeur.state.doc.descendants((n, pos) => {
    if (trouvé < 0 && n.attrs.ancre === nom) trouvé = pos;
    if (titre < 0 && n.type.name === 'heading' && ancreDeTitre(n.textContent) === nom) titre = pos;
    return trouvé < 0 && !n.isTextblock;
  });
  const pos = trouvé >= 0 ? trouvé : titre;
  if (pos < 0) return false;
  const { tr } = éditeur.state;
  éditeur.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1))).scrollIntoView());
  éditeur.view.focus();
  return true;
}
export function suivreLien(éditeur: Editor, href: string, bridge: Pick<Bridge, 'openExternal'>): void {
  const nom = ancreDuLien(href);
  if (nom) allerÀLAncre(éditeur, nom);
  else bridge.openExternal(href);
}

export interface Statistiques { pages: number; mots: number; signes: number; sansEspaces: number; paragraphes: number; minutes: number }
export function statistiques(éditeur: Editor, pages: number, de = 0, à = éditeur.state.doc.content.size): Statistiques {
  const texte = éditeur.state.doc.textBetween(de, à, '\n', (n) => (n.type.name === 'hardBreak' ? '\n' : ' '));
  const mots = texte.match(/[\p{L}\p{N}]+(?:[’'.,-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  const signes = texte.replace(/\n/g, '');
  return { pages, mots, signes: [...signes].length, sansEspaces: [...signes.replace(/\s/g, '')].length, paragraphes: texte.split('\n').filter((l) => l.trim()).length, minutes: Math.max(1, Math.round(mots / 220)) };
}

/** Le noeud choisi (image, zone…), ou celui de ce type qui contient le curseur. */
export function noeudAutour(éditeur: Editor, type: string): { pos: number; attrs: Record<string, unknown> } | null {
  const s = éditeur.state.selection;
  if (s instanceof NodeSelection && s.node.type.name === type) return { pos: s.from, attrs: s.node.attrs };
  for (let d = s.$from.depth; d > 0; d--) if (s.$from.node(d).type.name === type) return { pos: s.$from.before(d), attrs: s.$from.node(d).attrs };
  return null;
}
export function changerNoeud(éditeur: Editor, type: string, attrs: Record<string, unknown>): void {
  const n = noeudAutour(éditeur, type);
  if (!n) return;
  const { tr, selection } = éditeur.state;
  for (const [clé, v] of Object.entries(attrs)) tr.setNodeAttribute(n.pos, clé, v);
  if (selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, n.pos));
  éditeur.view.dispatch(tr);
  éditeur.view.focus();
}
