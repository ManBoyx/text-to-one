import type { JSONContent } from '@tiptap/core';

/** Le nom d'un repère, posé sur un titre ou un paragraphe : un lien « #nom » y mène. Ceux de Word et de Google Docs passent aussi. */
const NOM = /^[\p{L}\p{N}_][\p{L}\p{N}_.=:-]{0,99}$/u;
export const nomDAncre = (v: unknown): string | null => (typeof v === 'string' && NOM.test(v) ? v : null);

/** « #nom » → « nom » ; null si le lien sort du document. */
export const ancreDuLien = (href: unknown): string | null => (typeof href === 'string' && href.startsWith('#') ? nomDAncre(href.slice(1)) : null);

/** L'ancre que GitHub et les autres donnent à un titre. */
export const ancreDeTitre = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

const texteDe = (n: JSONContent): string => n.text ?? (n.content ?? []).map(texteDe).join('');

/** Une légende commence par son genre et son numéro : « Figure 2. Le cycle de l'eau ». */
export const LÉGENDE = /^(\p{L}[\p{L} ]{0,38}\p{L})(\s)(\d{1,4})(?![\d]|[.,-]\d)/u;
export function légendesDe(doc: JSONContent, genre: string): { noeud: JSONContent; texte: string }[] {
  const sortie: { noeud: JSONContent; texte: string }[] = [];
  const parcourir = (n: JSONContent): void => {
    if (n.type === 'paragraph') {
      const texte = n.attrs?.style === 'legende' ? texteDe(n).trim() : '';
      if (LÉGENDE.exec(texte)?.[1] === genre) sortie.push({ noeud: n, texte });
    } else n.content?.forEach(parcourir);
  };
  parcourir(doc);
  return sortie;
}
