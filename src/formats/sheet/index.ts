import { unzipSync } from 'fflate';
import { extensionDe, type SaveKind } from '../../shared/kinds';
import type { DocumentCodec } from '../codec';
import { FormatError } from '../errors';
import { enPng } from '../images';
import { décoderTexte, signature } from '../signature';
import { csvFromSheet, sheetFromCsv } from './csv';
import { exporterHtml, importerHtmlTableur } from './html';
import type { SheetDoc } from './model';
import { exporterOds } from './ods-ecrire';
import { importerOds } from './ods-lire';
import { packSheet, unpackSheet } from './tts';
import { exportXlsx, importXlsx } from './xlsx';

const encodeur = new TextEncoder();

/** Excel et LibreOffice ne lisent pas partout les images modernes : elles partent en PNG. */
async function imagesSûres(doc: SheetDoc): Promise<SheetDoc> {
  const moderne = (t: string | undefined): t is string => !!t && /^data:image\/(webp|avif|svg\+xml|bmp)/.test(t);
  if (!doc.feuilles.some((f) => f.objets?.some((o) => moderne(o.image)))) return doc;
  const feuilles = await Promise.all(doc.feuilles.map(async (f) => (f.objets ? { ...f, objets: await Promise.all(f.objets.map(async (o) => (moderne(o.image) ? { ...o, image: await enPng(o.image, o.l, o.h) } : o))) } : f)));
  return { ...doc, feuilles };
}

/** Ce que le classeur contient et que ce format ne garde pas. */
function pertes(kind: SaveKind, doc: SheetDoc): string[] {
  const a = (test: (f: SheetDoc['feuilles'][number]) => unknown) => doc.feuilles.some((f) => !!test(f));
  const plein = (x: object | undefined) => !!x && Object.keys(x).length > 0;
  const l: string[] = [];
  const texte = kind === 'csv' || kind === 'tsv';
  if (a((f) => plein(f.media))) l.push('les sons et les vidéos');
  if (texte && doc.feuilles.length > 1) l.push('les autres feuilles');
  if ((texte || kind === 'xls') && doc.styles.length > 1) l.push(kind === 'xls' ? 'les couleurs, les polices et les bordures' : 'la mise en forme');
  if ((texte || kind === 'xls') && a((f) => f.objets?.length)) l.push('les images et les graphiques');
  if ((texte || kind === 'xls' || kind === 'html') && a((f) => plein(f.notes))) l.push('les notes');
  if ((texte || kind === 'html' || kind === 'xls') && a((f) => Object.values(f.cellules).some((v) => typeof v === 'string' && v.length > 1 && v.startsWith('=')))) l.push('les formules (seuls leurs résultats restent)');
  if ((texte || kind === 'xls') && a((f) => f.regles?.length)) l.push('la mise en forme conditionnelle');
  if ((texte || kind === 'xls' || kind === 'html') && a((f) => f.validations?.length)) l.push('les listes de choix');
  return l;
}

async function lire(nom: string, octets: Uint8Array): Promise<{ doc: SheetDoc; warnings: string[] }> {
  const extension = extensionDe(nom);
  const genre = signature(octets);
  const ancien = async () => (await import('./anciens')).default.lire(octets);
  // Le contenu l'emporte sur l'extension : beaucoup de fichiers « .xls » téléchargés sont en réalité des pages web ou du texte.
  if (genre === 'zip') {
    const noms = new Set<string>();
    try { unzipSync(octets, { filter: (f) => { noms.add(f.name); return false; } }); } catch { /* abîmé : importXlsx l'expliquera */ }
    if (noms.has('content.xml')) return importerOds(octets);
    if (noms.has('xl/workbook.bin') || [...noms].some((n) => /^Index(\/|\.zip$)/.test(n))) return ancien();
    return importXlsx(octets);
  }
  if (genre === 'xml' && extension === 'fods') return importerOds(octets);
  if (genre === 'cfb' || genre === 'xml' || ['dbf', 'slk', 'dif'].includes(extension)) return ancien();
  // Un texte ne contient jamais d'octet nul, sauf en UTF-16, qui s'annonce au début.
  const binaire = octets.subarray(0, 4096).includes(0) && octets[0] < 0xfe;
  if (genre === 'html' || (genre === 'texte' && !binaire && /^\s*<(?:table[\s>]|[\s\S]*<table[\s>])/i.test(décoderTexte(octets.subarray(0, 65536))))) return importerHtmlTableur(décoderTexte(octets));
  if (genre === 'texte' && !binaire) {
    if (extension === 'csv') return sheetFromCsv(décoderTexte(octets));
    if (extension === 'tsv' || extension === 'tab') return sheetFromCsv(décoderTexte(octets), '\t');
    if (['xls', 'xlt'].includes(extension) && octets.length) return sheetFromCsv(décoderTexte(octets));
  }
  // Un vieux .xls sans enveloppe (Excel 2 à 4) commence par un signe propre à Excel.
  if (['xls', 'xlt'].includes(extension) && octets[0] === 0x09 && octets[1] <= 0x08) return ancien();
  if (['xlsx', 'xlsm', 'xltx', 'xltm'].includes(extension)) return importXlsx(octets); // pour son message
  if (['ods', 'ots', 'fods'].includes(extension)) return importerOds(octets);
  throw new FormatError(`Text to One ne sait pas lire « ${nom} » : ce type de fichier n'est pas pris en charge, ou le fichier est abîmé.`);
}

/** Le codec du tableur : format propre .tts, Excel, OpenDocument, CSV, page web, et les anciens formats. */
export const sheetCodec: DocumentCodec<SheetDoc> = {
  app: 'sheet',
  pertes,

  async encode(kind, doc, titre) {
    switch (kind) {
      case 'tts': return packSheet(doc);
      case 'xlsx': return exportXlsx(await imagesSûres(doc), titre);
      case 'ods': return exporterOds(await imagesSûres(doc), titre);
      case 'xls': return (await import('./anciens')).default.ecrire(doc);
      case 'csv': return encodeur.encode(`\ufeff${csvFromSheet(doc)}`);
      case 'tsv': return encodeur.encode(`\ufeff${csvFromSheet(doc, '\t')}`);
      case 'html': return encodeur.encode(exporterHtml(doc, titre));
      default: throw new FormatError("Ce type d'export n'est pas disponible pour un tableur.");
    }
  },

  async decode(nom, octets) {
    if (extensionDe(nom) === 'tts') return { doc: unpackSheet(octets), warnings: [], native: true };
    try {
      return { ...(await lire(nom, octets)), native: false };
    } catch (erreur) {
      if (erreur instanceof FormatError) throw erreur;
      console.error(erreur);
      throw new FormatError("Ce fichier n'a pas pu être lu : il est sans doute abîmé.");
    }
  },
};
