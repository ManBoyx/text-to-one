import type { JSONContent } from '@tiptap/core';

/** Compare deux documents : le nouveau, avec en plus ce qui a disparu de l'ancien, comme si tout avait été écrit en suivi des modifications. */

type Marque = NonNullable<JSONContent['marks']>[number];
interface Signature { auteur: string; date: string }

const estTexte = (n: JSONContent): boolean => n.type === 'paragraph' || n.type === 'heading' || n.type === 'codeBlock';
const texteDe = (n: JSONContent): string => n.text ?? (n.content ?? []).map(texteDe).join(estTexte(n) ? '' : '\n');
const CONTENEURS = new Set(['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote', 'zoneTexte', 'colonnes']);
const clé = (n: JSONContent): string => (n.type === 'image' || n.type === 'media' ? `${n.type}:${String(n.attrs?.src).length}:${String(n.attrs?.src).slice(-60)}` : n.content || n.text !== undefined ? `${n.type}:${texteDe(n)}:${objetsDe(n)}` : `${n.type}:${JSON.stringify({ ...n.attrs, entrees: null })}`);
/** Les images et les formules comptent dans la comparaison, pas seulement les lettres. */
const objetsDe = (n: JSONContent): string => (n.content ?? []).map((c) => (c.type === 'text' ? '' : c.content ? objetsDe(c) : clé(c))).join('');

/** Les paires (i, j) d'éléments communs à deux suites, dans l'ordre. */
export function communs(a: string[], b: string[]): [number, number][] {
  let début = 0;
  while (début < a.length && début < b.length && a[début] === b[début]) début++;
  let fin = 0;
  while (fin < a.length - début && fin < b.length - début && a[a.length - 1 - fin] === b[b.length - 1 - fin]) fin++;
  const [n, m] = [a.length - début - fin, b.length - début - fin];
  const milieu: [number, number][] = [];
  if (n && m && n * m <= 9_000_000) {
    const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[début + i] === b[début + j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[début + i] === b[début + j]) milieu.push([début + i++, début + j++]);
      else if (t[i + 1][j] >= t[i][j + 1]) i++;
      else j++;
    }
  }
  return [
    ...Array.from({ length: début }, (_, i): [number, number] => [i, i]),
    ...milieu,
    ...Array.from({ length: fin }, (_, i): [number, number] => [a.length - fin + i, b.length - fin + i]),
  ];
}

const mots = (contenu: JSONContent[]): JSONContent[] => contenu.flatMap((n) => (n.type === 'text' ? (n.text!.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? []).map((text) => ({ ...n, text })) : [n]));
const cléDeMot = (n: JSONContent): string => (n.type === 'text' ? n.text! : clé(n));
const marquer = (n: JSONContent, type: 'insertion' | 'suppression', s: Signature): JSONContent => {
  if (n.type === 'text') return { ...n, marks: [...(n.marks ?? []).filter((m: Marque) => m.type !== 'insertion' && m.type !== 'suppression'), { type, attrs: { ...s } }] };
  return n.content ? { ...n, content: n.content.flatMap((c) => (type === 'suppression' && c.type !== 'text' && !c.content ? [] : [marquer(c, type, s)])) } : n;
};

function comparerTextes(a: JSONContent, b: JSONContent, s: Signature): JSONContent {
  const [x, y] = [mots(a.content ?? []), mots(b.content ?? [])];
  let paires = communs(x.map(cléDeMot), y.map(cléDeMot));
  // Une espace commune entre deux passages changés n'aide personne : elle rejoint le changement.
  paires = paires.filter(([i, j], k) => {
    if (x[i].text === undefined || x[i].text!.trim()) return true;
    const [avant, après] = [paires[k - 1], paires[k + 1]];
    return !((!avant ? i + j > 0 : avant[0] !== i - 1 || avant[1] !== j - 1) && (!après ? i < x.length - 1 || j < y.length - 1 : après[0] !== i + 1 || après[1] !== j + 1));
  });
  const content: JSONContent[] = [];
  const ajouter = (n: JSONContent): void => {
    const dernier = content[content.length - 1];
    if (n.type === 'text' && dernier?.type === 'text' && JSON.stringify(dernier.marks ?? []) === JSON.stringify(n.marks ?? [])) dernier.text += n.text!;
    else content.push({ ...n });
  };
  let [i, j] = [0, 0];
  for (const [p, q] of [...paires, [x.length, y.length]]) {
    for (; i < p; i++) if (x[i].type === 'text') ajouter(marquer(x[i], 'suppression', s));
    for (; j < q; j++) ajouter(marquer(y[j], 'insertion', s));
    if (q < y.length) ajouter(y[q]);
    [i, j] = [p + 1, q + 1];
  }
  return { ...b, content };
}

function ressemblance(a: JSONContent, b: JSONContent): number {
  const découper = (n: JSONContent): string[] => (texteDe(n).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 400);
  const [x, y] = [découper(a), découper(b)];
  return x.length + y.length ? (2 * communs(x, y).length) / (x.length + y.length) : 1;
}
const rangées = (t: JSONContent): JSONContent[] => t.content ?? [];
const mêmeGrille = (a: JSONContent, b: JSONContent): boolean => rangées(a).length === rangées(b).length && rangées(a).every((r, i) => (r.content ?? []).length === (rangées(b)[i].content ?? []).length);

function comparerUn(a: JSONContent, b: JSONContent, s: Signature): JSONContent | null {
  if (a.type !== b.type && !(estTexte(a) && estTexte(b))) return null;
  if (estTexte(b)) return b.type !== 'codeBlock' && a.type !== 'codeBlock' && ressemblance(a, b) >= 0.35 ? comparerTextes(a, b, s) : null;
  if (CONTENEURS.has(b.type!)) return ressemblance(a, b) >= 0.2 ? { ...b, content: comparerBlocs(a.content ?? [], b.content ?? [], s) } : null;
  if (b.type === 'table' && mêmeGrille(a, b)) return { ...b, content: rangées(b).map((r, i) => ({ ...r, content: r.content!.map((c, k) => ({ ...c, content: comparerBlocs(rangées(a)[i].content![k].content ?? [], c.content ?? [], s) })) })) };
  return null;
}

function comparerBlocs(a: JSONContent[], b: JSONContent[], s: Signature): JSONContent[] {
  const sortie: JSONContent[] = [];
  const retirer = (n: JSONContent): void => { if (texteDe(n).trim()) sortie.push(marquer(n, 'suppression', s)); };
  let [i, j] = [0, 0];
  for (const [p, q] of [...communs(a.map(clé), b.map(clé)), [a.length, b.length]]) {
    // Entre deux blocs identiques : chaque nouveau bloc cherche, sans revenir en arrière, l'ancien qui lui ressemble.
    for (; j < q; j++) {
      let trouvé: JSONContent | null = null;
      let k = i;
      for (; k < p && k < i + 12; k++) { trouvé = comparerUn(a[k], b[j], s); if (trouvé) break; }
      if (trouvé) {
        for (; i < k; i++) retirer(a[i]);
        i++;
        sortie.push(trouvé);
      } else sortie.push(marquer(b[j], 'insertion', s));
    }
    for (; i < p; i++) retirer(a[i]);
    if (q < b.length) sortie.push(b[q]);
    [i, j] = [p + 1, q + 1];
  }
  return sortie;
}

export function comparer(ancien: JSONContent, nouveau: JSONContent, signature: Signature): { doc: JSONContent; changements: number } {
  const content = comparerBlocs(ancien.content ?? [], nouveau.content ?? [], signature);
  let changements = 0;
  let dedans = false;
  const compter = (n: JSONContent): void => {
    if (n.type === 'text') {
      const change = !!n.marks?.some((m) => m.type === 'insertion' || m.type === 'suppression');
      if (change && !dedans) changements++;
      dedans = change;
    } else { if (estTexte(n)) dedans = false; n.content?.forEach(compter); }
  };
  content.forEach(compter);
  return { doc: { ...nouveau, content }, changements };
}
