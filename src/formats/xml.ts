import { strFromU8 } from 'fflate';
import { FormatError } from './errors';

// Petits outils communs à tous les formats en XML (OOXML, OpenDocument, EPUB). Les noms sont comparés sans leur
// préfixe : « w:p » et « ns0:p » désignent le même élément selon le logiciel qui a écrit le fichier.

export function analyserXml(source: Uint8Array | string, message = 'Ce fichier est endommagé : son contenu est illisible.'): Document {
  const texte = typeof source === 'string' ? source : source[0] === 0xff || source[0] === 0xfe ? new TextDecoder(source[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(source) : strFromU8(source);
  // Des entités définies dans le fichier peuvent se multiplier à l'infini et bloquer l'ordinateur : aucun vrai document n'en a besoin.
  if (/<!ENTITY/i.test(texte.slice(0, 20000))) throw new FormatError(message);
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(texte.replace(/^\uFEFF/, ''), 'application/xml');
  } catch {
    throw new FormatError(message);
  }
  if (doc.getElementsByTagName('parsererror').length > 0) throw new FormatError(message);
  return doc;
}

export const enfants = (e: Element | null | undefined, nom?: string): Element[] => (e ? Array.from(e.children).filter((c) => !nom || c.localName === nom) : []);

/** Le premier enfant de ce nom ; avec plusieurs noms, descend d'un niveau à chaque fois. */
export function premier(e: Element | null | undefined, ...noms: string[]): Element | undefined {
  let courant: Element | undefined = e ?? undefined;
  for (const nom of noms) {
    courant = courant ? Array.from(courant.children).find((c) => c.localName === nom) : undefined;
    if (!courant) return undefined;
  }
  return courant;
}

export const descendants = (e: Element | Document | null | undefined, nom: string): Element[] => (e ? Array.from(e.getElementsByTagNameNS('*', nom)) : []);

/** Un attribut par son nom local, quel que soit son préfixe. */
export function attr(e: Element | null | undefined, nom: string): string | null {
  if (!e) return null;
  const direct = e.getAttribute(nom);
  if (direct !== null) return direct;
  for (const a of Array.from(e.attributes)) if (a.localName === nom) return a.value;
  return null;
}

export function attrNombre(e: Element | null | undefined, nom: string): number | undefined {
  const brut = attr(e, nom);
  if (brut === null || brut.trim() === '') return undefined;
  const n = Number(brut);
  return Number.isFinite(n) ? n : undefined;
}

/** Une propriété « oui / non » d'Office : présente sans valeur, elle vaut oui ; « 0 », « false » ou « none » valent non. */
export function estOui(e: Element | null | undefined, nom = 'val'): boolean {
  if (!e) return false;
  const v = attr(e, nom);
  return v === null || !['0', 'false', 'off', 'none'].includes(v.toLowerCase());
}

// Les caractères de contrôle sont interdits en XML : un seul suffirait à rendre le fichier illisible.
// eslint-disable-next-line no-control-regex
const INTERDITS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
export const échapper = (s: unknown): string => String(s).replace(INTERDITS, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const ENTÊTE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
