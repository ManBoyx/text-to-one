import { interligneEnCss } from './line-spacing';
import { COULEUR } from './mise-en-page';

/** La mise en forme d'un style nommé. Tailles et espaces en points, retraits en millimètres, interligne en nombre de lignes. */
export interface MiseEnFormeDeStyle {
  police?: string; taille?: number; couleur?: string; gras?: boolean; italique?: boolean; souligne?: boolean; majuscules?: boolean;
  alignement?: 'left' | 'center' | 'right' | 'justify'; interligne?: number; avant?: number; apres?: number; retrait?: number; premiere?: number;
  /** Pour un style créé par l'utilisateur : le nom qu'il lui a donné. */
  nom?: string;
}
export type StylesDuDocument = Record<string, MiseEnFormeDeStyle>;

/** Les styles présents dans tous les documents, avec leur mise en forme d'origine. */
export const STYLES: { id: string; nom: string; word: string; défaut: MiseEnFormeDeStyle }[] = [
  { id: 'normal', nom: 'Normal', word: 'Normal', défaut: { police: 'Arial', taille: 12, interligne: 1.15, apres: 7 } },
  { id: 'sansinterligne', nom: 'Sans interligne', word: 'NoSpacing', défaut: { interligne: 1, avant: 0, apres: 0 } },
  { id: 'titre', nom: 'Titre du document', word: 'Title', défaut: { taille: 30, avant: 0, apres: 8, interligne: 1 } },
  { id: 'soustitre', nom: 'Sous-titre', word: 'Subtitle', défaut: { taille: 15, couleur: '#595959', avant: 0, apres: 14 } },
  { id: 'titre1', nom: 'Titre 1', word: 'Heading1', défaut: { taille: 24, gras: true, interligne: 1, avant: 21, apres: 9 } },
  { id: 'titre2', nom: 'Titre 2', word: 'Heading2', défaut: { taille: 18, gras: true, interligne: 1, avant: 16, apres: 7 } },
  { id: 'titre3', nom: 'Titre 3', word: 'Heading3', défaut: { taille: 14, gras: true, interligne: 1, avant: 12, apres: 5.5 } },
  { id: 'titre4', nom: 'Titre 4', word: 'Heading4', défaut: { taille: 12, gras: true, interligne: 1, avant: 11, apres: 5 } },
  { id: 'titre5', nom: 'Titre 5', word: 'Heading5', défaut: { taille: 11, gras: true, interligne: 1, avant: 10, apres: 4.5 } },
  { id: 'titre6', nom: 'Titre 6', word: 'Heading6', défaut: { taille: 10, gras: true, interligne: 1, avant: 9, apres: 4 } },
  { id: 'citation', nom: 'Citation', word: 'Quote', défaut: { italique: true, couleur: '#444a57', retrait: 10 } },
  { id: 'legende', nom: 'Légende', word: 'Caption', défaut: { taille: 9.5, italique: true, couleur: '#444a57', avant: 2, apres: 10 } },
  { id: 'code', nom: 'Code', word: 'TTOCode', défaut: { police: 'Courier New', taille: 10, interligne: 1 } },
];
const PAR_ID = new Map(STYLES.map((s) => [s.id, s]));

const borné = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined);

export function nettoyerStyles(brut: unknown): StylesDuDocument {
  const sortie: StylesDuDocument = {};
  if (!brut || typeof brut !== 'object') return sortie;
  for (const [id, s] of Object.entries(brut as Record<string, MiseEnFormeDeStyle>).slice(0, 300)) {
    if (!/^[\w-]{1,64}$/.test(id) || !s || typeof s !== 'object') continue;
    const propre: MiseEnFormeDeStyle = {
      police: typeof s.police === 'string' && /^[^;{}<>"\\]{1,80}$/.test(s.police) ? s.police : undefined,
      taille: borné(s.taille, 1, 400), interligne: borné(s.interligne, 0.5, 10), avant: borné(s.avant, 0, 400), apres: borné(s.apres, 0, 400), retrait: borné(s.retrait, 0, 300), premiere: borné(s.premiere, -200, 200),
      couleur: typeof s.couleur === 'string' && COULEUR.test(s.couleur) ? s.couleur : undefined,
      alignement: ['left', 'center', 'right', 'justify'].includes(String(s.alignement)) ? s.alignement : undefined,
      nom: typeof s.nom === 'string' && s.nom.trim() ? s.nom.trim().slice(0, 60) : undefined,
    };
    for (const clé of ['gras', 'italique', 'souligne', 'majuscules'] as const) if (typeof s[clé] === 'boolean') propre[clé] = s[clé];
    for (const clé of Object.keys(propre) as (keyof MiseEnFormeDeStyle)[]) if (propre[clé] === undefined) delete propre[clé];
    if (Object.keys(propre).length) sortie[id] = propre;
  }
  return sortie;
}

/** La mise en forme complète d'un style : celle d'origine, puis ce que le document change. */
export const miseEnForme = (id: string, styles: StylesDuDocument): MiseEnFormeDeStyle => ({ ...(PAR_ID.get(id)?.défaut ?? {}), ...(styles[id] ?? {}) });

/** Tous les styles du document : ceux de base, puis ceux que l'utilisateur a créés. */
export const listeDesStyles = (styles: StylesDuDocument): { id: string; nom: string; personnel: boolean }[] => [
  ...STYLES.map((s) => ({ id: s.id, nom: s.nom, personnel: false })),
  ...Object.entries(styles).filter(([id, s]) => !PAR_ID.has(id) && s.nom).map(([id, s]) => ({ id, nom: s.nom!, personnel: true })),
];

const GÉNÉRIQUES: [RegExp, string][] = [[/courier|mono|consol|code/i, 'monospace'], [/times|georgia|garamond|cambria|serif|book|palatino|merriweather/i, 'serif']];
/** « Arial » → « "Arial", "Liberation Sans", sans-serif » : la police demandée, puis celles qui ont les mêmes largeurs. */
export function pileDePolices(police: string): string {
  const nom = police.split(',')[0].replace(/["']/g, '').trim();
  const jumelles: Record<string, string> = { arial: "'Liberation Sans', Helvetica", 'times new roman': "'Liberation Serif', Times", 'courier new': "'Liberation Mono'", calibri: 'Carlito', cambria: 'Caladea', helvetica: "Arial, 'Liberation Sans'" };
  const jumelle = jumelles[nom.toLowerCase()];
  return [`'${nom}'`, jumelle, GÉNÉRIQUES.find(([m]) => m.test(nom))?.[1] ?? 'sans-serif'].filter(Boolean).join(', ');
}

function règle(f: MiseEnFormeDeStyle): string {
  const r: string[] = [];
  if (f.police) r.push(`font-family:${pileDePolices(f.police)}`);
  if (f.taille) r.push(`font-size:${f.taille}pt`);
  if (f.couleur) r.push(`color:${f.couleur}`);
  if (f.gras !== undefined) r.push(`font-weight:${f.gras ? 700 : 400}`);
  if (f.italique !== undefined) r.push(`font-style:${f.italique ? 'italic' : 'normal'}`);
  if (f.souligne !== undefined) r.push(`text-decoration:${f.souligne ? 'underline' : 'none'}`);
  if (f.majuscules !== undefined) r.push(`text-transform:${f.majuscules ? 'uppercase' : 'none'}`);
  if (f.alignement) r.push(`text-align:${f.alignement}`);
  if (f.interligne) r.push(`line-height:${interligneEnCss(f.interligne)}`);
  if (f.avant !== undefined) r.push(`margin-top:${f.avant}pt`);
  if (f.apres !== undefined) r.push(`margin-bottom:${f.apres}pt`);
  if (f.retrait !== undefined) r.push(`margin-left:${f.retrait}mm`);
  if (f.premiere !== undefined) r.push(`text-indent:${f.premiere}mm`);
  return r.join(';');
}

/** La feuille de style d'un document. `portée` est le sélecteur de la zone de texte (« .document », « body »). */
export function cssDesStyles(styles: StylesDuDocument, portée: string): string {
  const { avant, apres, ...normal } = miseEnForme('normal', styles);
  const lignes = [`${portée}{${règle(normal)}}`, `${portée} p{margin:${avant ?? 0}pt 0 ${apres ?? 0}pt}`];
  for (const [id, balises] of Object.entries({ citation: 'blockquote', code: 'pre, SEL code' })) {
    const { retrait, ...f } = miseEnForme(id, styles);
    lignes.push(`${portée} ${balises.replace('SEL', portée)}{${règle(id === 'code' ? { ...f, interligne: undefined } : f)}${retrait === undefined ? '' : `;margin-left:${id === 'citation' ? 0 : retrait}mm`}}`);
  }
  for (let n = 1; n <= 6; n++) lignes.push(`${portée} h${n}{${règle(miseEnForme(`titre${n}`, styles))}}`);
  for (const { id } of listeDesStyles(styles)) if (id !== 'normal' && !/^titre[1-6]$/.test(id)) lignes.push(`${portée} [data-style="${id}"]{${règle(miseEnForme(id, styles))}}`);
  return lignes.join('\n');
}

/** Des ensembles de styles prêts à l'emploi : une police de titre, une police de texte, une couleur. */
export const JEUX_DE_STYLES: { id: string; nom: string; styles: StylesDuDocument }[] = [
  { id: 'defaut', nom: 'Simple', styles: {} },
  { id: 'bureau', nom: 'Bureau', styles: { normal: { police: 'Calibri', taille: 11, interligne: 1.15, apres: 8 }, titre: { police: 'Calibri', taille: 28 }, titre1: { police: 'Calibri', taille: 16, couleur: '#2f5496', gras: false, avant: 14, apres: 4 }, titre2: { police: 'Calibri', taille: 13, couleur: '#2f5496', gras: false, avant: 8, apres: 3 }, titre3: { police: 'Calibri', taille: 12, couleur: '#1f3763', gras: false, avant: 8, apres: 3 } } },
  { id: 'livre', nom: 'Livre', styles: { normal: { police: 'Georgia', taille: 11.5, interligne: 1.25, apres: 0, premiere: 6, alignement: 'justify' }, titre: { police: 'Georgia', taille: 32, alignement: 'center' }, soustitre: { alignement: 'center', italique: true }, titre1: { police: 'Georgia', taille: 22, gras: false, alignement: 'center', avant: 30, apres: 18 }, titre2: { police: 'Georgia', taille: 16, gras: false, italique: true }, titre3: { police: 'Georgia', taille: 13 } } },
  { id: 'rapport', nom: 'Rapport', styles: { normal: { police: 'Times New Roman', taille: 12, interligne: 1.5, apres: 6, alignement: 'justify' }, titre: { police: 'Times New Roman', taille: 26, gras: true, alignement: 'center' }, titre1: { police: 'Times New Roman', taille: 16, majuscules: true }, titre2: { police: 'Times New Roman', taille: 14 }, titre3: { police: 'Times New Roman', taille: 12, italique: true } } },
  { id: 'moderne', nom: 'Moderne', styles: { normal: { police: 'Helvetica', taille: 10.5, interligne: 1.3, apres: 8 }, titre: { taille: 34, gras: true, interligne: 0.9 }, titre1: { taille: 20, avant: 24, apres: 6 }, titre2: { taille: 14, avant: 16, apres: 4 }, titre3: { taille: 11, majuscules: true, couleur: '#595959' } } },
];
