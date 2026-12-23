import type { SaveKind } from '../../shared/kinds';
import type { DocumentCodec } from '../codec';
import { FormatError } from '../errors';
import { signature } from '../signature';
import { tousLesObjets, type SlidesDoc } from './model';
import { packSlides, unpackSlides } from './ttp';

/** Ce qu'un format ne garde pas du document, en groupes de mots courts. */
function pertes(kind: SaveKind, doc: SlidesDoc): string[] {
  if (kind !== 'odp') return [];
  const objets = doc.slides.flatMap((d) => [...tousLesObjets(d.objects)]);
  const liste: [boolean, string][] = [
    [doc.slides.some((d) => d.section), 'les sections'],
    [doc.slides.some((d) => d.anims?.some((a) => a.byParagraph)), "l'animation paragraphe par paragraphe"],
    [objets.some((o) => o.glow || o.reflection), 'les halos et les reflets'],
    [objets.some((o) => o.type === 'image' && (o.brightness || o.contrast || (o.shape && o.shape !== 'rect'))), 'la découpe et les réglages des images'],
  ];
  return liste.filter(([oui]) => oui).map(([, texte]) => texte);
}

/** Le codec des présentations : format propre .ttp, PowerPoint et OpenDocument. */
export const slidesCodec: DocumentCodec<SlidesDoc> = {
  app: 'slides',
  pertes,

  async encode(kind, doc, title) {
    if (kind === 'ttp') return packSlides(doc);
    if (kind === 'pptx') return (await import('./pptx-export')).default(doc, title);
    if (kind === 'odp') return (await import('./odp-export')).default(doc, title);
    throw new FormatError("Ce type d'export n'est pas disponible pour une présentation.");
  },

  async decode(fileName, bytes) {
    const extension = /\.([A-Za-z0-9]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? '';
    if (extension === 'ttp') return { doc: unpackSlides(bytes), warnings: [], native: true };
    // Le contenu l'emporte sur l'extension : beaucoup de « .ppt » sont en fait des .pptx renommés, et l'inverse.
    const nature = signature(bytes);
    if (/^(pptx|pptm|ppsx|ppsm|potx|potm|ppt|pps|pot)$/.test(extension)) {
      const lu = nature === 'cfb' ? await (await import('./ppt-import')).default(bytes) : (await import('./pptx-import')).default(bytes);
      return { ...lu, native: false };
    }
    if (/^(odp|otp|fodp)$/.test(extension)) return { ...(await import('./odp-import')).default(bytes), native: false };
    throw new FormatError(`Ce type de fichier n'est pas pris en charge : « ${fileName} ». Les présentations s'ouvrent aux formats .ttp, PowerPoint (.pptx, .ppt) et OpenDocument (.odp).`);
  },
};
