import { Node, mergeAttributes, type JSONContent } from '@tiptap/core';

/** Une source : un livre, un article, une page web… Les champs vides sont laissés de côté. */
export interface Source {
  type: 'livre' | 'article' | 'site' | 'autre';
  /** « Nom, Prénom » ; plusieurs auteurs séparés par des points-virgules. */
  auteur: string;
  titre: string;
  annee: string;
  editeur: string;
  ville: string;
  /** Le journal d'un article, ou le nom du site d'une page. */
  revue: string;
  pages: string;
  url: string;
  consulte: string;
}
export const NORMES = [['iso', 'ISO 690 (France)'], ['apa', 'APA'], ['numeros', 'Numéros [1]']] as const;
export type Norme = (typeof NORMES)[number][0];
export interface Bibliographie { norme: Norme; sources: Record<string, Source> }

const TYPES = ['livre', 'article', 'site', 'autre'] as const;
const CHAMPS = ['auteur', 'titre', 'annee', 'editeur', 'ville', 'revue', 'pages', 'url', 'consulte'] as const;

export function nettoyerBibliographie(brut: unknown): Bibliographie {
  const b = (typeof brut === 'object' && brut !== null ? brut : {}) as Partial<Bibliographie>;
  const sources: Record<string, Source> = {};
  for (const [id, s] of Object.entries(b.sources ?? {}).slice(0, 2000)) {
    if (!/^[\w-]{1,64}$/.test(id) || typeof s !== 'object' || s === null) continue;
    const champ = (c: (typeof CHAMPS)[number]): string => (typeof s[c] === 'string' ? s[c].trim().slice(0, c === 'url' ? 2000 : 500) : '');
    sources[id] = { type: TYPES.find((t) => t === s.type) ?? 'autre', ...(Object.fromEntries(CHAMPS.map((c) => [c, champ(c)])) as Omit<Source, 'type'>) };
  }
  return { norme: NORMES.find(([n]) => n === b.norme)?.[0] ?? 'iso', sources };
}

/** Un morceau de référence : le titre de l'ouvrage est en italique. */
export interface Morceau { texte: string; italique?: boolean }

const auteurs = (s: Source): [string, string][] => s.auteur.split(';').map((a) => a.trim()).filter(Boolean).map((a) => { const [nom, ...prénom] = a.split(','); return [nom.trim(), prénom.join(',').trim()]; });
const initiales = (prénom: string): string => prénom.split(/[\s-]+/).filter(Boolean).map((m) => `${m[0].toUpperCase()}.`).join(' ');
const enListe = (l: string[], et: string): string => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')}${et}${l[l.length - 1]}`);

/** Les sources dans l'ordre où la bibliographie les donne : par auteur, ou dans l'ordre des citations quand elles sont numérotées. */
export function ordre(b: Bibliographie, citées: string[]): string[] {
  const ids = Object.keys(b.sources);
  if (b.norme === 'numeros') return [...new Set(citées.filter((id) => b.sources[id])), ...ids.filter((id) => !citées.includes(id))];
  const clé = (id: string): string => `${b.sources[id].auteur || b.sources[id].titre} ${b.sources[id].annee}`;
  return ids.sort((x, y) => clé(x).localeCompare(clé(y), 'fr', { sensitivity: 'base' }));
}

/** Ce qui s'écrit dans le texte : « (HUGO, 1862, p. 12) » ou « [1, p. 12] ». */
export function appel(b: Bibliographie, id: string, pages: string, citées: string[]): string {
  const s = b.sources[id];
  if (!s) return '(source manquante)';
  const page = pages ? `, p. ${pages}` : '';
  if (b.norme === 'numeros') return `[${ordre(b, citées).indexOf(id) + 1}${page}]`;
  const noms = auteurs(s).map(([nom]) => (b.norme === 'iso' ? nom.toLocaleUpperCase('fr') : nom));
  const qui = noms.length > 2 ? `${noms[0]} et al.` : enListe(noms, b.norme === 'apa' ? ' & ' : ' et ');
  return `(${qui || s.titre || 'sans auteur'}, ${s.annee || 's. d.'}${page})`;
}

/** Une ligne de la bibliographie, selon la norme choisie. */
export function référence(b: Bibliographie, id: string, rang: number): Morceau[] {
  const s = b.sources[id];
  const qui = auteurs(s);
  const m: Morceau[] = [];
  const dire = (texte: string, italique = false): void => { if (texte) m.push(italique ? { texte, italique } : { texte }); };
  const point = (t: string): string => (/[.!?…]$/.test(t) ? `${t} ` : `${t}. `);
  const périodique = s.type === 'article' || s.type === 'site' ? s.revue : '';
  if (b.norme === 'iso') {
    dire(enListe(qui.map(([nom, prénom]) => nom.toLocaleUpperCase('fr') + (prénom ? `, ${prénom}` : '')), ' et '));
    dire(`${qui.length ? ', ' : ''}${s.annee || 's. d.'}. `);
    if (périodique) { dire(point(s.titre)); dire(périodique, true); dire(s.url ? ' [en ligne]. ' : '. '); } else { dire(s.titre, true); dire(s.url ? ' [en ligne]. ' : '. '); }
    const lieu = [s.ville, s.editeur].filter(Boolean).join(' : ');
    if (lieu) dire(point(lieu));
    if (s.pages) dire(point(`p. ${s.pages}`));
    if (s.url) dire(`Disponible à l’adresse : ${s.url}${s.consulte ? ` [consulté le ${s.consulte}]` : ''}.`);
  } else if (b.norme === 'apa') {
    dire(enListe(qui.map(([nom, prénom]) => nom + (prénom ? `, ${initiales(prénom)}` : '')), ' & '));
    dire(`${qui.length ? ' ' : ''}(${s.annee || 's. d.'}). `);
    if (s.type === 'article' && s.revue) { dire(point(s.titre)); dire(s.revue, true); dire(s.pages ? `, ${s.pages}. ` : '. '); }
    else { dire(s.titre, true); dire('. '); dire([périodique, s.editeur].filter(Boolean).map(point).join('')); }
    dire(s.url);
  } else {
    dire(`[${rang}] ${enListe(qui.map(([nom, prénom]) => (prénom ? `${initiales(prénom)} ${nom}` : nom)), ' et ')}${qui.length ? ', ' : ''}`);
    if (périodique) { dire(`« ${s.titre} », `); dire(périodique, true); } else dire(s.titre, true);
    dire([s.ville, s.editeur, s.annee, s.pages && `p. ${s.pages}`, s.url && `[en ligne] ${s.url}`, s.consulte && `consulté le ${s.consulte}`].filter(Boolean).map((x) => `, ${x}`).join('') + '.');
  }
  const dernier = m[m.length - 1];
  if (dernier) dernier.texte = dernier.texte.trimEnd();
  return m;
}

/** Les sources citées, dans l'ordre du texte. */
export function sourcesCitées(doc: JSONContent): string[] {
  const sortie: string[] = [];
  const parcourir = (n: JSONContent): void => { if (n.type === 'citation') sortie.push(String(n.attrs?.source ?? '')); n.content?.forEach(parcourir); };
  parcourir(doc);
  return sortie;
}

/** Pour les autres logiciels : les citations et la bibliographie deviennent du texte ordinaire. */
export function écrireSources(doc: JSONContent): JSONContent {
  const citées = sourcesCitées(doc);
  const b = nettoyerBibliographie(doc.attrs?.sources);
  const visiter = (n: JSONContent): JSONContent[] => {
    if (n.type === 'citation') return [{ type: 'text', text: appel(b, String(n.attrs?.source ?? ''), String(n.attrs?.pages ?? ''), citées), ...(n.marks ? { marks: n.marks } : {}) }];
    if (n.type === 'bibliographie') {
      const titre = String(n.attrs?.titre ?? '');
      return [
        ...(titre ? [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: titre }] }] : []),
        ...ordre(b, citées).map((id, i) => ({ type: 'paragraph', attrs: { retrait: 10, premiere: -10 }, content: référence(b, id, i + 1).map((m) => ({ type: 'text', text: m.texte, ...(m.italique ? { marks: [{ type: 'italic' }] } : {}) })) })),
      ];
    }
    return [n.content ? { ...n, content: n.content.flatMap(visiter) } : n];
  };
  const contient = (n: JSONContent): boolean => n.type === 'bibliographie' || n.type === 'citation' || (n.content ?? []).some(contient);
  return contient(doc) ? visiter(doc)[0] : doc;
}

/** Une citation dans le texte ; ce qu'elle affiche est calculé d'après la norme du document. */
export const Citation = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    source: { default: '', parseHTML: (e: HTMLElement) => (e.dataset.source ?? '').slice(0, 64), renderHTML: (a: Record<string, unknown>) => ({ 'data-source': a.source }) },
    pages: { default: '', parseHTML: (e: HTMLElement) => (e.dataset.pages ?? '').slice(0, 60), renderHTML: (a: Record<string, unknown>) => (a.pages ? { 'data-pages': a.pages } : {}) },
  }),
  parseHTML: () => [{ tag: 'cite[data-source]' }],
  renderHTML: ({ HTMLAttributes }) => ['cite', mergeAttributes(HTMLAttributes, { class: 'citation' })],
});

/** La liste des sources du document, toujours à jour. */
export const ListeDesSources = Node.create({
  name: 'bibliographie',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({ titre: { default: 'Bibliographie', parseHTML: (e: HTMLElement) => (e.dataset.titre ?? '').slice(0, 200), renderHTML: (a: Record<string, unknown>) => ({ 'data-titre': a.titre }) } }),
  parseHTML: () => [{ tag: 'section[data-bibliographie]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', mergeAttributes(HTMLAttributes, { 'data-bibliographie': '' })],
});
