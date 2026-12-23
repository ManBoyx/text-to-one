import { strToU8, unzipSync, zipSync } from 'fflate';
import { dessinDuFichier } from '../dessins/metafichiers';
import { FormatError } from '../errors';
import { bytesToDataUrl, mimeForExt } from '../images';
import { signature } from '../signature';
import { ENTÊTE_XML, analyserXml, attr, enfants, échapper } from '../xml';

const TAILLE_MAX_PARTIE = 300 * 1024 * 1024;
export const NS_RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const PROTÉGÉ = 'Ce fichier est protégé par un mot de passe : Text to One ne sait pas l’ouvrir. Retire le mot de passe dans le logiciel d’origine, puis réessaie.';

export interface Relation {
  /** Dernier mot du type : « image », « hyperlink », « slideLayout »… */
  type: string;
  /** Chemin complet dans l'archive, ou adresse si la relation est externe. */
  cible: string;
  externe: boolean;
}

/** Remet un chemin relatif (« ../media/image1.png ») à plat, depuis le dossier de la partie qui le cite. */
export function résoudre(depuis: string, cible: string): string {
  const base = cible.startsWith('/') ? [] : depuis.split('/').slice(0, -1);
  for (const morceau of cible.split('/')) {
    if (morceau === '..') base.pop();
    else if (morceau && morceau !== '.') base.push(morceau);
  }
  return base.join('/');
}

/** Un fichier Office récent (.docx, .xlsx, .pptx) ouvert en lecture : ses parties, ses relations, ses images. */
export class PaquetOoxml {
  readonly fichiers: Record<string, Uint8Array>;
  private readonly documents = new Map<string, Document | null>();
  private readonly toutesRelations = new Map<string, Map<string, Relation>>();

  constructor(octets: Uint8Array, invalide: string) {
    if (signature(octets) === 'cfb') throw new FormatError(PROTÉGÉ); // Office range les fichiers chiffrés dans un ancien conteneur
    try {
      this.fichiers = unzipSync(octets, { filter: (f) => f.originalSize <= TAILLE_MAX_PARTIE });
    } catch {
      throw new FormatError(invalide);
    }
    // Certains outils écrivent « xl\\Workbook.xml » : les chemins sont remis à la norme.
    const noms = Object.keys(this.fichiers);
    if (noms.some((n) => n.includes('\\')) || !this.fichiers['[Content_Types].xml']) {
      for (const n of noms) this.fichiers[n.replace(/\\/g, '/').replace(/^\[content_types\]\.xml$/i, '[Content_Types].xml')] ??= this.fichiers[n];
      const bas = new Map(Object.keys(this.fichiers).map((n) => [n.toLowerCase(), n]));
      this.fichiers = new Proxy(this.fichiers, { get: (t, n) => (typeof n === 'string' ? (t[n] ?? t[bas.get(n.toLowerCase()) ?? '']) : undefined) });
    }
  }

  xml(chemin: string): Document | null {
    if (!this.documents.has(chemin)) this.documents.set(chemin, this.fichiers[chemin] ? analyserXml(this.fichiers[chemin]) : null);
    return this.documents.get(chemin) ?? null;
  }

  racine(chemin: string): Element | null {
    return this.xml(chemin)?.documentElement ?? null;
  }

  relations(chemin: string): Map<string, Relation> {
    const connues = this.toutesRelations.get(chemin);
    if (connues) return connues;
    const dossier = chemin.includes('/') ? chemin.slice(0, chemin.lastIndexOf('/') + 1) : '';
    const liste = new Map<string, Relation>();
    for (const r of enfants(this.racine(`${dossier}_rels/${chemin.slice(dossier.length)}.rels`), 'Relationship')) {
      const externe = attr(r, 'TargetMode') === 'External';
      const cible = attr(r, 'Target') ?? '';
      liste.set(attr(r, 'Id') ?? '', { type: (attr(r, 'Type') ?? '').split('/').pop() ?? '', cible: externe ? cible : résoudre(chemin, cible.split('#')[0]), externe });
    }
    this.toutesRelations.set(chemin, liste);
    return liste;
  }

  /** La première partie liée de ce type (« theme », « styles »…). */
  liée(chemin: string, type: string): string | null {
    for (const r of this.relations(chemin).values()) if (r.type === type && !r.externe) return r.cible;
    return null;
  }

  /** La partie principale du document (word/document.xml, xl/workbook.xml, ppt/presentation.xml). */
  principale(): string | null {
    return this.liée('', 'officeDocument');
  }

  /** Une image de l'archive, en adresse « data: » ; les vieux dessins (EMF, WMF, PICT) sont refaits en SVG. Null si elle manque ou ne s'affiche pas (TIFF). */
  image(chemin: string): string | null {
    const mime = mimeForExt(chemin.split('.').pop() ?? '');
    const octets = this.fichiers[chemin];
    return mime && octets ? bytesToDataUrl(octets, mime) : dessinDuFichier(chemin, octets);
  }
}

const TYPES_PAR_EXTENSION: Record<string, string> = {
  rels: 'application/vnd.openxmlformats-package.relationships+xml', xml: 'application/xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp',
  webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', weba: 'audio/webm', mp4: 'video/mp4',
  webm: 'video/webm', ogv: 'video/ogg', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', vml: 'application/vnd.openxmlformats-officedocument.vmlDrawing',
};

/** Fabrique un fichier Office : on ajoute des parties et des relations, il s'occupe du reste. */
export class ConstructeurOoxml {
  private readonly parties = new Map<string, Uint8Array>();
  private readonly types = new Map<string, string>();
  private readonly relations = new Map<string, string[]>();

  /** Ajoute une partie ; `type` est son type de contenu (inutile pour les images et les médias). */
  partie(chemin: string, contenu: string | Uint8Array, type?: string): this {
    this.parties.set(chemin, typeof contenu === 'string' ? strToU8(contenu.startsWith('<?xml') ? contenu : ENTÊTE_XML + contenu) : contenu);
    if (type) this.types.set(chemin, type);
    return this;
  }

  aLaPartie(chemin: string): boolean {
    return this.parties.has(chemin);
  }

  /** Relie une partie ('' pour le paquet lui-même) à une autre et renvoie l'identifiant de la relation. */
  relier(depuis: string, type: string, cible: string, externe = false): string {
    const liste = this.relations.get(depuis) ?? [];
    this.relations.set(depuis, liste);
    const id = `rId${liste.length + 1}`;
    const adresse = externe ? cible : `/${cible}`;
    const typeComplet = type.includes('://') ? type : `${NS_RELATIONS}/${type}`;
    liste.push(`<Relationship Id="${id}" Type="${typeComplet}" Target="${échapper(adresse)}"${externe ? ' TargetMode="External"' : ''}/>`);
    return id;
  }

  construire(): Uint8Array {
    const fichiers: Record<string, Uint8Array> = {};
    const extensions = new Set(['rels', 'xml']);
    for (const chemin of this.parties.keys()) extensions.add(chemin.split('.').pop()!.toLowerCase());
    const défauts = [...extensions].map((e) => `<Default Extension="${e}" ContentType="${TYPES_PAR_EXTENSION[e] ?? 'application/octet-stream'}"/>`).join('');
    const exceptions = [...this.types].map(([chemin, type]) => `<Override PartName="/${échapper(chemin)}" ContentType="${type}"/>`).join('');
    fichiers['[Content_Types].xml'] = strToU8(`${ENTÊTE_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${défauts}${exceptions}</Types>`);
    for (const [depuis, liste] of this.relations) {
      const dossier = depuis.includes('/') ? depuis.slice(0, depuis.lastIndexOf('/') + 1) : '';
      fichiers[`${dossier}_rels/${depuis.slice(dossier.length)}.rels`] = strToU8(`${ENTÊTE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${liste.join('')}</Relationships>`);
    }
    for (const [chemin, octets] of this.parties) fichiers[chemin] = octets;
    return zipSync(fichiers, { level: 6 });
  }

  /** Les propriétés du document (titre, auteur, dates) que tous les fichiers Office portent. */
  propriétés(titre: string, application = 'Text to One'): this {
    const maintenant = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    this.partie(
      'docProps/core.xml',
      `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${échapper(titre)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${maintenant}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${maintenant}</dcterms:modified></cp:coreProperties>`,
      'application/vnd.openxmlformats-package.core-properties+xml',
    );
    this.partie('docProps/app.xml', `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${échapper(application)}</Application></Properties>`, 'application/vnd.openxmlformats-officedocument.extended-properties+xml');
    this.relier('', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml');
    this.relier('', 'extended-properties', 'docProps/app.xml');
    return this;
  }
}
