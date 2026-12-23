import type { JSONContent } from '@tiptap/core';
import { extensionDe, type SaveKind } from '../shared/kinds';
import { estVide, nettoyerPage } from '../shared/mise-en-page';
import type { DocumentCodec } from './codec';
import { exportDocx } from './docx-export';
import { importDocx } from './docx-import';
import { exporterEpub, importerEpub } from './epub';
import { FormatError } from './errors';
import { toHtmlDocument, toMarkdown, toPlainText } from './export-text';
import { importerHtml } from './html-import';
import { importerMarkdown } from './markdown-import';
import { exporterOdt } from './odt-export';
import { importerOdt } from './odt-import';
import { exporterRtf } from './rtf-export';
import { importerRtf } from './rtf-import';
import { décoderTexte, signature } from './signature';
import { importerTexteBrut } from './texte-brut';
import { packTto, unpackTto } from './tto';

import { enPng } from './images';
import { écrireSources } from '../shared/bibliographie';

export { FormatError } from './errors';

const encodeur = new TextEncoder();

/** Transforme le document en octets prêts à être écrits dans un fichier du type demandé. */
/** Les images que le format ne sait pas porter sont redessinées en PNG. */
async function imagesEnPng(n: JSONContent, refusées: RegExp): Promise<JSONContent> {
  if (n.type === 'image' && refusées.test(String(n.attrs?.src))) return { ...n, attrs: { ...n.attrs, src: await enPng(String(n.attrs!.src), Number(n.attrs!.width) || undefined, Number(n.attrs!.height) || undefined) } };
  return n.content ? { ...n, content: await Promise.all(n.content.map((c) => imagesEnPng(c, refusées))) } : n;
}

export async function encodeDocument(kind: SaveKind, doc: JSONContent, title: string): Promise<Uint8Array> {
  if (kind !== 'tto') doc = écrireSources(doc);
  switch (kind) {
    case 'tto': return packTto(doc);
    case 'docx': return exportDocx(await imagesEnPng(doc, /^data:image\/(webp|svg\+xml)/), title);
    case 'odt': return exporterOdt(doc, title);
    case 'rtf': return exporterRtf(await imagesEnPng(doc, /^data:image\/(webp|svg\+xml|gif|bmp)/), title);
    case 'epub': return exporterEpub(doc, title);
    case 'html': return encodeur.encode(toHtmlDocument(doc, title));
    case 'txt': return encodeur.encode(toPlainText(doc));
    case 'md': return encodeur.encode(toMarkdown(doc));
    default: throw new FormatError("Ce type d'export n'est pas disponible pour un document texte.");
  }
}

export interface DecodedDocument {
  doc: JSONContent;
  /** Ce qui n'a pas pu être repris, à montrer à l'utilisateur. */
  warnings: string[];
  native: boolean;
}

const lireTexte = (octets: Uint8Array) => ({ doc: importerTexteBrut(octets), warnings: [] });

async function lire(nom: string, octets: Uint8Array, motDePasse?: string): Promise<{ doc: JSONContent; warnings: string[] }> {
  const extension = extensionDe(nom);
  const genre = signature(octets);
  // Le contenu l'emporte sur l'extension : beaucoup de fichiers « .doc » sont en réalité du RTF, du Word récent ou une page web.
  if (genre === 'cfb') return (await import('./doc-import')).default(octets);
  if (genre === 'pdf') return (await import('./pdf-import')).default(octets, motDePasse);
  if (genre === 'rtf') return importerRtf(octets);
  if (genre === 'zip') {
    if (extension === 'epub') return importerEpub(octets);
    if (['odt', 'ott'].includes(extension)) return importerOdt(octets);
    if (['docx', 'docm', 'dotx', 'dotm', 'doc', 'dot'].includes(extension)) return importDocx(octets);
  }
  if (extension === 'fodt' && genre === 'xml') return importerOdt(octets);
  if (['html', 'htm', 'xhtml'].includes(extension) || (genre === 'html' && ['doc', 'dot'].includes(extension))) return importerHtml(décoderPage(octets));
  if (genre === 'texte' || genre === 'xml' || genre === 'html') {
    if (['md', 'markdown'].includes(extension)) return importerMarkdown(décoderTexte(octets));
    if (['txt', 'text', 'log'].includes(extension)) return lireTexte(octets);
  }
  if (extension === 'docx') return importDocx(octets); // pour son message : « protégé par un mot de passe », « endommagé »…
  throw new FormatError(`Text to One ne sait pas lire « ${nom} » : ce type de fichier n'est pas pris en charge, ou le fichier est abîmé.`);
}

/** Une page web dit parfois son encodage dans son en-tête. */
function décoderPage(octets: Uint8Array): string {
  const début = new TextDecoder('windows-1252').decode(octets.subarray(0, 2048));
  const nom = /<meta[^>]+charset=["']?([\w-]+)/i.exec(début)?.[1];
  const marque = octets[0] === 0xef || octets[0] === 0xff || octets[0] === 0xfe;
  if (nom && !marque && !/^utf-?(8|16)/i.test(nom)) {
    try {
      return new TextDecoder(nom).decode(octets);
    } catch {
      // encodage inconnu : on devine
    }
  }
  return décoderTexte(octets);
}

/** Ouvre un fichier d'après son contenu et son extension ; lève une FormatError au message clair sinon. */
export async function decodeDocument(fileName: string, bytes: Uint8Array, motDePasse?: string): Promise<DecodedDocument> {
  if (extensionDe(fileName) === 'tto') return { doc: unpackTto(bytes), warnings: [], native: true };
  if (!bytes.length && ['txt', 'text', 'log', 'md', 'markdown', 'html', 'htm'].includes(extensionDe(fileName))) return { ...lireTexte(bytes), native: false };
  try {
    return { ...(await lire(fileName, bytes, motDePasse)), native: false };
  } catch (erreur) {
    if (erreur instanceof FormatError) throw erreur;
    console.error(erreur);
    throw new FormatError("Ce fichier n'a pas pu être lu : il est sans doute abîmé.");
  }
}

/** Ce que le document contient, une seule fois chaque sorte. */
function contenuDe(doc: JSONContent): Set<string> {
  const vu = new Set<string>();
  const parcourir = (n: JSONContent) => {
    if (n.type) vu.add(n.type);
    if (n.type === 'image' && n.attrs?.habillage) vu.add('habillage');
    if (n.type === 'image' && n.attrs?.forme) vu.add('forme');
    if (n.type === 'image' && n.attrs?.graphique) vu.add('graphique');
    for (const m of n.marks ?? []) vu.add(m.type);
    if (n.attrs?.style) vu.add('style');
    n.content?.forEach(parcourir);
  };
  parcourir(doc);
  if (Object.keys(doc.attrs?.commentaires ?? {}).length) vu.add('commentaire');
  const page = nettoyerPage(doc.attrs?.page);
  if (!estVide(page.entete) || !estVide(page.pied)) vu.add('bandes');
  if (page.filigrane) vu.add('filigrane');
  return vu;
}

const MOTS: [string, string][] = [
  ['forme', 'le réglage des formes (elles deviennent des images)'], ['graphique', 'les données des graphiques (ils deviennent des images)'],
  ['citation', 'le lien des citations avec leurs sources (elles sont écrites en texte)'],
  ['bandes', 'les en-têtes et pieds de page'], ['filigrane', 'le filigrane'], ['commentaire', 'les commentaires'], ['insertion', 'le suivi des modifications'], ['suppression', 'le suivi des modifications'], ['zoneTexte', 'les zones de texte'], ['colonnes', 'les colonnes'],
  ['habillage', "la place des images dans le texte"], ['mathInline', 'les formules (écrites en LaTeX)'], ['mathBlock', 'les formules (écrites en LaTeX)'], ['media', 'les sons et les vidéos'], ['image', 'les images'], ['table', 'les tableaux'], ['style', 'les styles'], ['note', 'les notes de bas de page'],
];
/** Ce que chaque format ne sait pas garder. */
const PERDU: Partial<Record<SaveKind, string[]>> = {
  docx: ['media'],
  odt: ['media', 'filigrane', 'forme'],
  rtf: ['forme', 'graphique', 'media', 'filigrane', 'commentaire', 'mathInline', 'mathBlock', 'zoneTexte', 'habillage', 'style'],
  html: ['bandes', 'filigrane', 'commentaire', 'insertion', 'suppression'],
  epub: ['forme', 'graphique', 'bandes', 'filigrane', 'commentaire', 'insertion', 'suppression', 'colonnes'],
  md: ['bandes', 'filigrane', 'commentaire', 'insertion', 'suppression', 'zoneTexte', 'colonnes', 'habillage', 'image', 'media', 'style'],
  txt: ['bandes', 'filigrane', 'commentaire', 'insertion', 'suppression', 'zoneTexte', 'colonnes', 'image', 'media', 'table', 'style', 'mathInline', 'mathBlock'],
};

export function pertes(kind: SaveKind, doc: JSONContent): string[] {
  const vu = contenuDe(doc);
  const perdu = [...(PERDU[kind] ?? []), ...(kind === 'tto' ? [] : ['citation'])];
  return [...new Set(MOTS.filter(([clé]) => perdu.includes(clé) && vu.has(clé)).map(([, mots]) => mots))];
}

/** Le codec du traitement de texte. */
export const textCodec: DocumentCodec<JSONContent> = { app: 'text', encode: encodeDocument, decode: decodeDocument, pertes };
