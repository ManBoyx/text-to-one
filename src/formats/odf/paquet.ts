import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { dessinDuFichier } from '../dessins/metafichiers';
import { FormatError } from '../errors';
import { bytesToDataUrl, dataUrlToBytes, extForMime, mimeForExt } from '../images';
import { PROTÉGÉ, résoudre } from '../ooxml/paquet';
import { signature } from '../signature';
import { analyserXml, attr, descendants, échapper } from '../xml';

const TAILLE_MAX_PARTIE = 300 * 1024 * 1024;

export const TYPES_ODF = { texte: 'application/vnd.oasis.opendocument.text', tableur: 'application/vnd.oasis.opendocument.spreadsheet', présentation: 'application/vnd.oasis.opendocument.presentation' } as const;

/** Un fichier OpenDocument ouvert en lecture (.odt, .ods, .odp), ou sa version en un seul fichier XML (.fodt, .fods, .fodp). */
export interface DocumentOdf {
  /** L'élément racine qui contient les styles automatiques et le contenu. */
  contenu: Element;
  /** L'élément racine des styles communs et des pages maîtresses ; le même que `contenu` pour un fichier plat. */
  styles: Element | null;
  /** Une image d'après son adresse (« Pictures/… ») ou l'élément draw:image lui-même (image écrite dans le XML). */
  image(cadre: Element): string | null;
  /** Une partie d'un objet incorporé (« Object 1/content.xml »). */
  partie(chemin: string): Element | null;
}

export function ouvrirOdf(octets: Uint8Array, invalide: string): DocumentOdf {
  if (signature(octets) !== 'zip') {
    const racine = analyserXml(octets, invalide).documentElement;
    if (racine.localName !== 'document') throw new FormatError(invalide);
    return { contenu: racine, styles: racine, image: (cadre) => imageÉcrite(cadre), partie: () => null };
  }
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(octets, { filter: (f) => f.originalSize <= TAILLE_MAX_PARTIE });
  } catch {
    throw new FormatError(invalide);
  }
  const manifeste = fichiers['META-INF/manifest.xml'];
  if (manifeste && strFromU8(manifeste).includes('encryption-data')) throw new FormatError(PROTÉGÉ);
  if (!fichiers['content.xml']) throw new FormatError(invalide);
  const lire = (chemin: string): Element | null => (fichiers[chemin] ? analyserXml(fichiers[chemin]).documentElement : null);
  return {
    contenu: analyserXml(fichiers['content.xml'], invalide).documentElement,
    styles: lire('styles.xml'),
    image(cadre) {
      const chemin = résoudre('', attr(cadre, 'href') ?? '');
      const mime = mimeForExt(chemin.split('.').pop() ?? '');
      return fichiers[chemin] && mime ? bytesToDataUrl(fichiers[chemin], mime) : (dessinDuFichier(chemin, fichiers[chemin]) ?? imageÉcrite(cadre));
    },
    partie: (chemin) => lire(résoudre('', chemin)),
  };
}

const SIGNATURES: [string, string][] = [['iVBOR', 'image/png'], ['/9j/', 'image/jpeg'], ['R0lGOD', 'image/gif'], ['UklGR', 'image/webp'], ['Qk', 'image/bmp']];
function imageÉcrite(cadre: Element): string | null {
  const base64 = descendants(cadre, 'binary-data')[0]?.textContent?.replace(/\s+/g, '') ?? '';
  const mime = SIGNATURES.find(([début]) => base64.startsWith(début))?.[1];
  return mime ? `data:${mime};base64,${base64}` : null;
}

export const ESPACES_ODF =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" ' +
  'xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:chart="urn:oasis:names:tc:opendocument:xmlns:chart:1.0" ' +
  'xmlns:math="http://www.w3.org/1998/Math/MathML" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" xmlns:smil="urn:oasis:names:tc:opendocument:xmlns:smil-compatible:1.0" ' +
  'xmlns:anim="urn:oasis:names:tc:opendocument:xmlns:animation:1.0" xmlns:calcext="urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0" xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"';

/** Fabrique un fichier OpenDocument. `contenu` et `styles` sont le corps des racines, sans les déclarations. */
export class ConstructeurOdf {
  private readonly images = new Map<string, { nom: string; octets: Uint8Array; mime: string }>();
  private readonly autres = new Map<string, { octets: Uint8Array; mime: string }>();

  constructor(private readonly type: (typeof TYPES_ODF)[keyof typeof TYPES_ODF]) {}

  /** Range une image et renvoie son adresse dans le document ; null si l'adresse « data: » est illisible. */
  image(adresse: string): string | null {
    const connue = this.images.get(adresse);
    if (connue) return connue.nom;
    const décodée = dataUrlToBytes(adresse);
    if (!décodée) return null;
    const nom = `Pictures/image${this.images.size + 1}.${extForMime(décodée.mime)}`;
    this.images.set(adresse, { nom, octets: décodée.bytes, mime: décodée.mime });
    return nom;
  }

  /** Ajoute une partie quelconque (objet incorporé, son, vidéo). */
  ajouter(chemin: string, contenu: string | Uint8Array, mime: string): string {
    this.autres.set(chemin, { octets: typeof contenu === 'string' ? strToU8(contenu) : contenu, mime });
    return chemin;
  }

  construire(o: { contenu: string; styles: string; titre: string }): Uint8Array {
    const entête = '<?xml version="1.0" encoding="UTF-8"?>\n';
    const parties: [string, Uint8Array, string][] = [
      ['content.xml', strToU8(`${entête}<office:document-content ${ESPACES_ODF} office:version="1.3">${o.contenu}</office:document-content>`), 'text/xml'],
      ['styles.xml', strToU8(`${entête}<office:document-styles ${ESPACES_ODF} office:version="1.3">${o.styles}</office:document-styles>`), 'text/xml'],
      ['meta.xml', strToU8(`${entête}<office:document-meta ${ESPACES_ODF} office:version="1.3"><office:meta><meta:generator>Text to One</meta:generator><dc:title>${échapper(o.titre)}</dc:title><dc:date>${new Date().toISOString().slice(0, 19)}</dc:date></office:meta></office:document-meta>`), 'text/xml'],
      ...[...this.images.values()].map((i): [string, Uint8Array, string] => [i.nom, i.octets, i.mime]),
      ...[...this.autres].map(([chemin, a]): [string, Uint8Array, string] => [chemin, a.octets, a.mime]),
    ];
    const manifeste =
      `${entête}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${this.type}"/>` +
      `${parties.map(([chemin, , mime]) => `<manifest:file-entry manifest:full-path="${échapper(chemin)}" manifest:media-type="${mime}"/>`).join('')}</manifest:manifest>`;
    // Le type du document doit être le tout premier fichier de l'archive, sans compression.
    return zipSync({ mimetype: [strToU8(this.type), { level: 0 }], ...Object.fromEntries(parties.map(([c, octets]) => [c, octets])), 'META-INF/manifest.xml': strToU8(manifeste) }, { level: 6 });
  }
}

const PIXELS: Record<string, number> = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, inch: 96, pt: 96 / 72, pc: 16, px: 1 };

/** « 2.54cm » → 96 pixels ; undefined si ce n'est pas une longueur. */
export function enPixels(longueur: string | null | undefined): number | undefined {
  const m = /^\s*(-?[\d.]+)\s*(cm|mm|inch|in|pt|pc|px)\s*$/.exec(longueur ?? '');
  return m ? Number(m[1]) * PIXELS[m[2]] : undefined;
}
export const enPoints = (longueur: string | null | undefined): number | undefined => {
  const px = enPixels(longueur);
  return px === undefined ? undefined : px * 0.75;
};
/** 96 pixels → « 2.54cm ». */
export const enCm = (pixels: number): string => `${Math.round((pixels / 96) * 2.54 * 1000) / 1000}cm`;
