import type { JSONContent } from '@tiptap/core';

/** Le publipostage : des champs « Nom » dans le texte, remplacés par les colonnes d'une liste. */

export interface Liste { nom: string; colonnes: string[]; lignes: string[][] }
export const CHAMP = /«\s*([^«»\n]{1,80}?)\s*»/g;
const clé = (nom: string): string => nom.trim().toLocaleLowerCase('fr').replace(/[\s_]+/g, ' ');

/** La première ligne non vide donne le nom des colonnes ; les lignes vides sont ignorées. */
export function listeDepuis(nom: string, cellules: string[][]): Liste | null {
  const pleines = cellules.filter((l) => l.some((v) => v.trim()));
  if (pleines.length < 2) return null;
  const gardées = pleines[0].map((v, i) => [v.trim(), i] as const).filter(([v]) => v);
  return { nom, colonnes: gardées.map(([v]) => v.replace(/[«»\n]/g, ' ').trim().slice(0, 80)), lignes: pleines.slice(1).map((l) => gardées.map(([, i]) => (l[i] ?? '').trim())) };
}

/** La valeur d'un champ pour une ligne ; null si la liste n'a pas cette colonne (une citation « entre guillemets » reste ainsi telle quelle). */
export function valeurDe(liste: Liste, ligne: number, champ: string): string | null {
  const i = liste.colonnes.findIndex((c) => clé(c) === clé(champ));
  return i < 0 ? null : (liste.lignes[ligne]?.[i] ?? '');
}

function remplir(n: JSONContent, liste: Liste, ligne: number): JSONContent[] {
  if (n.type === 'text') {
    const text = n.text!.replace(CHAMP, (tout, nom: string) => valeurDe(liste, ligne, nom) ?? tout);
    return text ? [{ ...n, text }] : [];
  }
  return [n.content ? { ...n, content: n.content.flatMap((c) => remplir(c, liste, ligne)) } : n];
}
export function champsUtilisés(doc: JSONContent, liste: Liste): string[] {
  const vus = new Set<string>();
  const visiter = (n: JSONContent): void => { for (const [, nom] of (n.text ?? '').matchAll(CHAMP)) if (valeurDe(liste, 0, nom) !== null) vus.add(clé(nom)); n.content?.forEach(visiter); };
  visiter(doc);
  return [...vus];
}

/** Un exemplaire du document par ligne de la liste, chacun sur une nouvelle page. */
export const fusionner = (doc: JSONContent, liste: Liste): JSONContent => ({
  ...doc,
  content: liste.lignes.flatMap((_, i) => [...(i ? [{ type: 'pageBreak' }] : []), ...(doc.content ?? []).flatMap((n) => remplir(n, liste, i))]),
});
