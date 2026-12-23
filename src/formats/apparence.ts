import type { JSONContent } from '@tiptap/core';
import type { BlocÀPlat } from './listes';
import type { MiseEnFormeDeStyle } from '../shared/styles-texte';

type Marque = NonNullable<JSONContent['marks']>[number];

/** L'apparence complète d'un morceau de texte, telle que RTF et .doc l'écrivent : tout y est répété, style compris. */
export interface Texte {
  gras?: boolean; italique?: boolean; souligne?: boolean; forme?: string; barré?: boolean; position?: 'superscript' | 'subscript'; police?: string; taille?: number; couleur?: string; fond?: string; casse?: string; espacement?: number; caché?: boolean;
  révision?: { type: 'insertion' | 'suppression'; auteur: string; date: string };
}
/** Espaces en points, retraits en millimètres. */
export interface Paragraphe { alignement?: string; interligne?: number; avant?: number; apres?: number; retrait?: number; retraitDroit?: number; premiere?: number; fond?: string; bordure?: string }

/** Les marques d'un texte : seulement ce qui le distingue du style de son paragraphe. */
export function marquesDe(t: Texte, base: Texte, lien: string | null = null): Marque[] {
  const m: Marque[] = [];
  if (t.gras && !base.gras) m.push({ type: 'bold' });
  if (t.italique && !base.italique) m.push({ type: 'italic' });
  if (t.souligne && !lien && !base.souligne) m.push(t.forme ? { type: 'underline', attrs: { forme: t.forme } } : { type: 'underline' });
  if (t.barré) m.push({ type: 'strike' });
  if (t.position) m.push({ type: t.position });
  if (t.fond && t.fond !== '#ffffff') m.push({ type: 'highlight', attrs: { color: t.fond } });
  const attrs: Record<string, unknown> = {};
  const [couleur, normale] = [t.couleur ?? '#000000', base.couleur ?? '#000000'];
  if (couleur !== normale && !lien) attrs.color = couleur;
  if (t.police && t.police !== base.police) attrs.fontFamily = t.police;
  if (t.taille && !t.position && t.taille !== (base.taille ?? 12)) attrs.fontSize = `${t.taille}pt`;
  if (t.casse && t.casse !== base.casse) attrs.casse = t.casse;
  if (t.espacement) attrs.espacement = t.espacement;
  if (Object.keys(attrs).length) m.push({ type: 'textStyle', attrs });
  if (t.révision) m.push({ type: t.révision.type, attrs: { auteur: t.révision.auteur, date: t.révision.date } });
  if (lien) m.push({ type: 'link', attrs: { href: lien } });
  return m;
}

/** Les réglages d'un paragraphe : seulement ce qui le distingue de son style. */
export function attributsDe(p: Paragraphe, base: Paragraphe, où: { liste?: boolean; cellule?: boolean } = {}): Record<string, unknown> {
  const a: Record<string, unknown> = {};
  const autre = (x: number | undefined, y: number | undefined) => Math.abs((x ?? 0) - (y ?? 0)) > 0.05;
  if ((p.alignement ?? 'left') !== (base.alignement ?? 'left')) a.textAlign = p.alignement ?? 'left';
  if (Math.abs((p.interligne ?? 1) - (base.interligne ?? 1)) > 0.01) a.lineHeight = String(p.interligne ?? 1);
  if (autre(p.avant, où.cellule ? 0 : base.avant)) a.avant = p.avant ?? 0;
  if (autre(p.apres, où.cellule ? 0 : base.apres)) a.apres = p.apres ?? 0;
  if (!où.liste) {
    if (autre(p.retrait, base.retrait)) a.retrait = Math.max(0, p.retrait ?? 0);
    if (autre(p.premiere, base.premiere)) a.premiere = p.premiere ?? 0;
    if (autre(p.retraitDroit, base.retraitDroit)) a.retraitDroit = Math.max(0, p.retraitDroit ?? 0);
  }
  if (p.fond && p.fond !== base.fond && p.fond !== '#ffffff') a.fond = p.fond;
  if (p.bordure && p.bordure !== base.bordure) a.bordure = p.bordure;
  return a;
}

/** Les côtés qui portent un trait (« t », « b », « l », « r ») → notre bordure de paragraphe. */
export const bordureDe = (côtés = ''): string | undefined => (côtés.includes('t') && côtés.includes('b') ? 'cadre' : côtés.includes('b') ? 'bas' : côtés.includes('t') ? 'haut' : côtés.includes('l') ? 'gauche' : undefined);

/** Le titre d'un sommaire est écrit juste avant lui, dans un paragraphe à part : on le retire du texte et on le rend. */
export function reprendreTitreDeSommaire(éléments: BlocÀPlat[]): string {
  const avant = éléments[éléments.length - 1];
  const texte = avant?.kind === 'bloc' ? (avant.noeuds[0]?.content ?? []).map((t) => t.text ?? '').join('').trim() : '';
  if (!/^(sommaire|table des mati[èe]res|(table of )?contents|liste des (figures|tableaux|illustrations))$/i.test(texte)) return '';
  éléments.pop();
  return texte;
}

/** Le style nommé correspondant, à enregistrer dans le document. Tout est dit : rien ne doit venir de nos réglages d'origine. */
export function styleDe(t: Texte, p: Paragraphe): MiseEnFormeDeStyle {
  return {
    ...(t.police ? { police: t.police } : {}), taille: t.taille ?? 12, couleur: t.couleur ?? '#000000', gras: !!t.gras, italique: !!t.italique, ...(t.souligne ? { souligne: true } : {}), ...(t.casse === 'majuscules' ? { majuscules: true } : {}),
    ...(p.alignement && p.alignement !== 'left' ? { alignement: p.alignement as MiseEnFormeDeStyle['alignement'] } : {}), interligne: p.interligne ?? 1, avant: p.avant ?? 0, apres: p.apres ?? 0, ...(p.retrait ? { retrait: p.retrait } : {}), ...(p.premiere ? { premiere: p.premiere } : {}),
  };
}

const NOMS: [RegExp, string][] = [
  [/^(normal|standard)$/, 'normal'], [/^(no spacing|sans interligne)$/, 'sansinterligne'], [/^(title|titre)$/, 'titre'], [/^(subtitle|sous-titre)$/, 'soustitre'], [/^(quote|quotations|citation|intense quote|citation intense|block text)$/, 'citation'], [/^(caption|l[ée]gende)$/, 'legende'], [/^(code|html preformatted|preformatted text|html pr[ée]format[ée]|plain text code)$/, 'code'],
];
/** L'identifiant de notre style qui porte ce nom dans un autre logiciel (« heading 2 » → « titre2 »). */
export function styleConnu(nom: string): string | undefined {
  const net = nom.trim().toLowerCase();
  const n = /^(?:heading|titre) ?([1-6])$/.exec(net)?.[1];
  return n ? `titre${n}` : NOMS.find(([m]) => m.test(net))?.[1];
}

/** Range un paragraphe selon son style : titre, citation, code ou paragraphe ordinaire. */
export function paragrapheDeStyle(style: string | undefined, attrs: Record<string, unknown>, contenu: JSONContent[]): JSONContent {
  const avec = contenu.length ? { content: contenu } : {};
  const niveau = /^titre([1-6])$/.exec(style ?? '')?.[1];
  if (niveau) return { type: 'heading', attrs: { level: Number(niveau), ...attrs }, ...avec };
  if (style === 'code') {
    const texte = contenu.map((c) => (c.type === 'hardBreak' ? '\n' : (c.text ?? ''))).join('');
    return { type: 'codeBlock', ...(texte ? { content: [{ type: 'text', text: texte }] } : {}) };
  }
  const complets = style && style !== 'normal' && style !== 'citation' ? { style, ...attrs } : attrs;
  const p: JSONContent = { type: 'paragraph', ...(Object.keys(complets).length ? { attrs: complets } : {}), ...avec };
  return style === 'citation' ? { type: 'blockquote', content: [p] } : p;
}

/** Réunit les citations et les blocs de code qui se suivent, et refait les listes de tâches à partir de leurs cases. */
export function regrouper(blocs: JSONContent[]): JSONContent[] {
  const sortie: JSONContent[] = [];
  for (const b of blocs) {
    const avant = sortie[sortie.length - 1];
    if (b.type === 'blockquote' && avant?.type === 'blockquote') {
      avant.content!.push(...b.content!);
      continue;
    }
    if (b.type === 'codeBlock' && avant?.type === 'codeBlock') {
      const texte = [avant, b].map((n) => n.content?.[0]?.text ?? '').join('\n');
      avant.content = [{ type: 'text', text: texte }];
      continue;
    }
    const premier = b.type === 'paragraph' ? b.content?.[0] : undefined;
    const case_ = premier?.type === 'text' ? /^([☐☑☒])[ \t]*/.exec(premier.text ?? '') : null;
    if (case_) {
      const reste = premier!.text!.slice(case_[0].length);
      const contenu = [...(reste ? [{ ...premier, text: reste }] : []), ...b.content!.slice(1)];
      const { retrait: _r, premiere: _p, ...attrs } = b.attrs ?? {};
      const item: JSONContent = { type: 'taskItem', attrs: { checked: case_[1] !== '☐' }, content: [{ type: 'paragraph', ...(Object.keys(attrs).length ? { attrs } : {}), ...(contenu.length ? { content: contenu } : {}) }] };
      if (avant?.type === 'taskList') avant.content!.push(item);
      else sortie.push({ type: 'taskList', content: [item] });
      continue;
    }
    sortie.push(b);
  }
  return sortie;
}
