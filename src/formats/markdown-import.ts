import type { JSONContent } from '@tiptap/core';
import { Marked, type TokenizerAndRendererExtension } from 'marked';
import { importerHtml } from './html-import';
import { échapper } from './xml';

const formuleBloc: TokenizerAndRendererExtension = {
  name: 'formuleBloc',
  level: 'block',
  start: (s) => s.indexOf('$$'),
  tokenizer(s) {
    const m = /^\$\$\s*\n?([\s\S]+?)\n?\s*\$\$(?:\n|$)/.exec(s);
    return m ? { type: 'formuleBloc', raw: m[0], latex: m[1].trim() } : undefined;
  },
  renderer: (t) => `<div data-math="block" data-latex="${échapper(t.latex)}"></div>`,
};
const formuleEnLigne: TokenizerAndRendererExtension = {
  name: 'formuleEnLigne',
  level: 'inline',
  start: (s) => s.indexOf('$'),
  tokenizer(s) {
    // Ni espace après le premier « $ », ni avant le second, ni chiffre après : « 5 $ et 6 $ » reste un prix.
    const m = /^\$([^\s$](?:[^$\n]*[^\s$])?)\$(?!\d)/.exec(s);
    return m ? { type: 'formuleEnLigne', raw: m[0], latex: m[1] } : undefined;
  },
  renderer: (t) => `<span data-math="inline" data-latex="${échapper(t.latex)}"></span>`,
};

const lecteur = new Marked({ gfm: true, breaks: false, async: false, extensions: [formuleBloc, formuleEnLigne] });

/** Lit un fichier Markdown (celui de GitHub : tableaux, cases à cocher, texte barré) et ses formules entre « $ ». */
export function importerMarkdown(source: string): { doc: JSONContent; warnings: string[] } {
  const texte = source.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''); // l'en-tête de réglages de certains logiciels
  // Les notes de bas de page : « [^1] » dans le texte, « [^1]: … » plus loin.
  const notes = new Map<string, string>();
  const sansNotes = texte.replace(/^\[\^([^\]\s]+)\]:[ \t]*(.*(?:\n(?: {2,}|\t).+)*)/gm, (_, nom: string, contenu: string) => { notes.set(nom, contenu.replace(/\n\s+/g, '\n').replace(/\\([\\`*_[\]])/g, '$1').trim()); return ''; });
  const page = lecteur.parse(sansNotes) as string;
  return importerHtml(notes.size ? page.replace(/\[\^([^\]\s]+)\]/g, (tel, nom: string) => (notes.has(nom) ? `<sup data-note="${échapper(notes.get(nom)!)}"></sup>` : tel)) : page);
}
