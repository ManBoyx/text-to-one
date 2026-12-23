import { ancreDuLien } from '../shared/renvois';
import type { JSONContent } from '@tiptap/core';

/** Un bloc ordinaire, ou un paragraphe de liste avec son niveau : Word, RTF et .doc écrivent les listes à plat. */
export type BlocÀPlat = { kind: 'bloc'; noeuds: JSONContent[] } | { kind: 'liste'; noeud: JSONContent; clé: string; niveau: number; type: 'puces' | 'numérotée'; début?: number; attrs?: Record<string, unknown> };

/** Regroupe les paragraphes de liste qui se suivent en listes, avec leurs sous-listes. */
export function assemblerListes(éléments: BlocÀPlat[]): JSONContent[] {
  interface Niveau { niveau: number; clé: string; type: string; liste: JSONContent; conteneur: JSONContent[]; dernier?: JSONContent }
  const sortie: JSONContent[] = [];
  let pile: Niveau[] = [];
  // Combien d'éléments chaque liste a déjà comptés, par niveau : une liste coupée par un paragraphe reprend où elle en était.
  const comptes = new Map<string, number[]>();
  for (const e of éléments) {
    if (e.kind === 'bloc') {
      pile = [];
      sortie.push(...e.noeuds);
      continue;
    }
    while (pile.length && pile[pile.length - 1].niveau > e.niveau) pile.pop();
    let haut = pile[pile.length - 1];
    const nouvelle = (conteneur: JSONContent[]): Niveau => {
      const début = e.type === 'numérotée' ? (comptes.get(e.clé)?.[e.niveau] ?? (e.début ?? 1) - 1) + 1 : 1;
      const attrs = { ...(début !== 1 ? { start: début } : {}), ...e.attrs };
      const liste: JSONContent = { type: e.type === 'puces' ? 'bulletList' : 'orderedList', ...(Object.keys(attrs).length ? { attrs } : {}), content: [] };
      conteneur.push(liste);
      const n: Niveau = { niveau: e.niveau, clé: e.clé, type: e.type, liste, conteneur };
      pile.push(n);
      return n;
    };
    if (!haut || haut.niveau < e.niveau) haut = nouvelle(haut?.dernier?.content ?? sortie);
    else if (haut.type !== e.type || haut.clé !== e.clé) {
      pile.pop();
      haut = nouvelle(haut.conteneur);
    }
    const compte = comptes.get(e.clé) ?? [];
    compte[e.niveau] = (compte[e.niveau] ?? (e.début ?? 1) - 1) + 1;
    compte.length = e.niveau + 1; // un élément remet à zéro les niveaux plus profonds
    comptes.set(e.clé, compte);
    const item: JSONContent = { type: 'listItem', content: [e.noeud] };
    haut.liste.content!.push(item);
    haut.dernier = item;
  }
  return sortie;
}

/** Réunit les morceaux de texte voisins qui portent les mêmes marques. */
export function fusionnerTextes(noeuds: JSONContent[]): JSONContent[] {
  const sortie: JSONContent[] = [];
  for (const n of noeuds) {
    const avant = sortie[sortie.length - 1];
    if (n.type === 'text' && !n.text) continue;
    if (n.type === 'text' && avant?.type === 'text' && JSON.stringify(avant.marks ?? []) === JSON.stringify(n.marks ?? [])) avant.text = (avant.text ?? '') + n.text;
    else sortie.push({ ...n });
  }
  return sortie;
}

/** Une adresse de lien qu'on accepte dans un document : jamais « javascript: » ni un fichier local. */
export const adresseSûre = (href: unknown): href is string => typeof href === 'string' && href.length < 4000 && (/^(https?:|mailto:|tel:)/i.test(href) || ancreDuLien(href) !== null);

export const documentVide = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] });
export const enDocument = (blocs: JSONContent[]): JSONContent => (blocs.length ? { type: 'doc', content: blocs } : documentVide());

/** « 1 image n'a pas pu… », « 3 images n'ont pas pu… » */
export const imagesIgnorées = (n: number, pourquoi = 'format non pris en charge'): string[] => (n === 0 ? [] : [n === 1 ? `1 image n'a pas pu être reprise (${pourquoi}).` : `${n} images n'ont pas pu être reprises (${pourquoi}).`]);

const PUCES: Record<string, string> = { '–': 'tiret', '-': 'tiret', '—': 'tiret', '✓': 'coche', '✔': 'coche', '\uf0fc': 'coche', '→': 'fleche', '➔': 'fleche', '➢': 'fleche', '\uf0d8': 'fleche', '\uf0e0': 'fleche', '◦': 'cercle', '○': 'cercle', o: 'cercle', '▪': 'carre', '■': 'carre', '\uf0a7': 'carre', '\uf06e': 'carre' };
/** Notre nom pour un signe de puce ; rien pour le rond ordinaire. */
export const formeDePuce = (signe: string | null | undefined): string | undefined => PUCES[(signe ?? '').trim()];
