import type { JSONContent } from '@tiptap/core';
import { bandeVide, nettoyerPage, pageParDéfaut, type Bande, type Commentaire, type MiseEnPage } from '../shared/mise-en-page';
import type { StylesDuDocument } from '../shared/styles-texte';
import { attributsDe, bordureDe, marquesDe, reprendreTitreDeSommaire, paragrapheDeStyle, regrouper, styleConnu, styleDe, type Paragraphe, type Texte } from './apparence';
import { FormatError } from './errors';
import { symbole } from './symboles';
import { dessinDeBloc } from './dessins/metafichiers';
import { bytesToDataUrl, dataUrlToBytes } from './images';
import { PROTÉGÉ } from './ooxml/paquet';
import { adresseSûre, assemblerListes, enDocument, formeDePuce, fusionnerTextes, imagesIgnorées, type BlocÀPlat } from './listes';

/**
 * Lit les documents Word 97 à 2003 (.doc), d'après la description publique [MS-DOC].
 * Le fichier est un petit système de fichiers : « WordDocument » porte le texte, « 0Table » ou « 1Table » les tables
 * qui disent où il se trouve et quelle est sa mise en forme.
 */

type Noeud = JSONContent;
const INVALIDE = "Ce fichier n'est pas un document Word valide, ou il est abîmé.";
/** Places des tables dans l'en-tête du fichier (décalage de la paire « position, taille »). */
const T = { stsh: 0xa2, notesRef: 0xaa, notesTxt: 0xb2, comRef: 0xba, comTxt: 0xc2, sections: 0xca, bandes: 0xf2, car: 0xfa, par: 0x102, polices: 0x112, morceaux: 0x1a2, auteurs: 0x1ba, dessins: 0x22a, listes: 0x2e2, surcharges: 0x2ea, révisions: 0x232 };
const COULEURS = ['', '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#ffffff', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0'];
const mm = (twips: number): number => Math.round(((twips * 25.4) / 1440) * 10) / 10;

interface Caractère extends Texte { spécial?: boolean; symbole?: string; image?: number; objet?: boolean; auteurInséré?: number; auteurSupprimé?: number; dateInsérée?: string; dateSupprimée?: string; inséré?: boolean; supprimé?: boolean }
interface Bloc extends Paragraphe { côtés?: string; séparateur?: boolean; style: number; niveauDeListe?: number; liste?: number; dansTableau?: boolean; finDeRangée?: boolean; profondeur?: number; sautAvant?: boolean; tableau?: Rangée; retrait0?: number }
interface CaseDeTableau { fusionH: number; fusionV: number; vertical?: string; traits: boolean[]; fond?: string }
interface Rangée { bords: number[]; cases: CaseDeTableau[]; entête?: boolean }
interface StyleDoc { nom: string; genre: number; parent: number; id?: string; car: Caractère; par: Bloc }

export default async function importerDoc(octets: Uint8Array): Promise<{ doc: Noeud; warnings: string[] }> {
  const CFB = await import('cfb');
  let boîte: ReturnType<typeof CFB.read>;
  try {
    boîte = CFB.read(octets, { type: 'array' });
  } catch {
    throw new FormatError(INVALIDE);
  }
  const partie = (nom: string): Uint8Array | null => {
    const e = CFB.find(boîte, nom);
    return e?.content ? new Uint8Array(e.content) : null;
  };
  const principal = partie('/WordDocument') ?? partie('WordDocument');
  if (!principal && partie('EncryptedPackage')) throw new FormatError(PROTÉGÉ);
  if (!principal) throw new FormatError(partie('Workbook') ? "Ce fichier est un classeur Excel : ouvre-le dans Tableur." : partie('PowerPoint Document') ? 'Ce fichier est un diaporama PowerPoint : ouvre-le dans Présentations.' : INVALIDE);
  try {
    return new LectureDoc(principal, (nom) => partie(`/${nom}`) ?? partie(nom)).lire();
  } catch (erreur) {
    if (erreur instanceof FormatError) throw erreur;
    throw new FormatError(INVALIDE);
  }
}

const vue = (o: Uint8Array): DataView => new DataView(o.buffer, o.byteOffset, o.byteLength);

/** Une suite de réglages (« sprm ») : un code, dont trois bits disent la taille de la valeur. */
function* réglages(o: Uint8Array): Generator<[code: number, valeur: Uint8Array]> {
  const v = vue(o);
  let i = 0;
  while (i + 2 <= o.length) {
    const code = v.getUint16(i, true);
    i += 2;
    let taille = [1, 1, 2, 4, 2, 2, 0, 3][code >> 13];
    if (code >> 13 === 6) {
      if (code === 0xd608) { taille = v.getUint16(i, true) - 1; i += 2; } // les bords d'une rangée : leur taille tient sur deux octets
      else if (code === 0xc615 && o[i] === 255) { const [d, a] = [o[i + 1] ?? 0, o[i + 2 + (o[i + 1] ?? 0) * 4] ?? 0]; taille = 2 + d * 4 + a * 3; i++; }
      else taille = o[i++] ?? 0;
    }
    if (taille < 0 || i + taille > o.length) return;
    yield [code, o.subarray(i, i + taille)];
    i += taille;
  }
}

class LectureDoc {
  private readonly mot: DataView;
  private readonly table: Uint8Array;
  private readonly tab: DataView;
  private readonly données: Uint8Array | null;
  private texte = '';
  /** Pour chaque caractère du document, sa place dans le fichier : c'est elle qu'emploient les tables de mise en forme. */
  private morceaux: { début: number; fin: number; place: number; large: boolean; prm: number }[] = [];
  private readonly polices: string[] = [];
  private styles: StyleDoc[] = [];
  private readonly définitions = new Map<number, { format: number; début: number; puce?: string }[]>();
  private listes: { id: number; débuts: Map<number, number> }[] = [];
  private pagesCar: { début: number; fin: number; octets: Uint8Array }[] = [];
  private pagesPar: { début: number; fin: number; octets: Uint8Array }[] = [];
  private auteurs: string[] = [];
  private notes = new Map<number, string>();
  private readonly commentaires: Record<string, Commentaire> = {};
  private marquesDeCommentaire = new Map<number, string>();
  private perdues = 0;
  private dessins = false;
  private abîmé = false;
  private masqué = false;
  private readonly longueurs: number[];

  constructor(private readonly principal: Uint8Array, partie: (nom: string) => Uint8Array | null) {
    this.mot = vue(principal);
    if (this.mot.getUint16(0, true) !== 0xa5ec) throw new FormatError(this.mot.getUint16(0, true) === 0xa5dc ? 'Ce document Word est trop ancien (Word 95 ou avant). Ouvre-le dans LibreOffice et enregistre-le en .docx.' : INVALIDE);
    const drapeaux = this.mot.getUint16(0x0a, true);
    if (drapeaux & 0x100) throw new FormatError('Ce document est protégé par un mot de passe.');
    if (this.mot.getUint16(2, true) < 193) throw new FormatError('Ce document Word est trop ancien (Word 95 ou avant). Ouvre-le dans LibreOffice et enregistre-le en .docx.');
    const table = partie(drapeaux & 0x200 ? '1Table' : '0Table');
    if (!table) throw new FormatError(INVALIDE);
    this.table = table;
    this.tab = vue(table);
    this.données = partie('Data');
    // Longueurs des zones de texte, mises bout à bout : corps, notes, en-têtes, (macros), commentaires, notes de fin, encadrés…
    this.longueurs = [0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64, 0x68].map((d) => Math.max(0, this.mot.getInt32(d, true)));
  }

  private zone(décalage: number): Uint8Array {
    if (décalage + 8 > this.principal.length) return new Uint8Array();
    const [d, t] = [this.mot.getUint32(décalage, true), this.mot.getUint32(décalage + 4, true)];
    return t && d + t <= this.table.length ? this.table.subarray(d, d + t) : new Uint8Array();
  }
  /** Une table « PLC » : n + 1 positions, puis n données de même taille. */
  private plc(o: Uint8Array, taille: number): { positions: number[]; données: Uint8Array[] } {
    const n = Math.max(0, Math.floor((o.length - 4) / (4 + taille)));
    const v = vue(o);
    return { positions: o.length < 4 ? [] : Array.from({ length: n + 1 }, (_, i) => v.getUint32(i * 4, true)), données: Array.from({ length: n }, (_, i) => o.subarray((n + 1) * 4 + i * taille, (n + 1) * 4 + (i + 1) * taille)) };
  }

  // ---------- Texte ----------

  private lireTexte(): void {
    const o = this.zone(T.morceaux);
    const v = vue(o);
    let i = 0;
    while (o[i] === 1) i += 3 + v.getUint16(i + 1, true); // réglages mis en commun, sans effet sur le texte
    if (o[i] !== 2) throw new FormatError(INVALIDE);
    const { positions, données } = this.plc(o.subarray(i + 5, i + 5 + v.getUint32(i + 1, true)), 8);
    const latin = new TextDecoder('windows-1252');
    const large = new TextDecoder('utf-16le');
    const textes: string[] = [];
    données.forEach((d, k) => {
      const fc = vue(d).getUint32(2, true);
      const compressé = !!(fc & 0x40000000);
      const place = compressé ? (fc & 0x3fffffff) >> 1 : fc;
      const n = positions[k + 1] - positions[k];
      if (n < 0 || place + n > this.principal.length) throw new FormatError(INVALIDE);
      textes.push((compressé ? latin : large).decode(this.principal.subarray(place, place + n * (compressé ? 1 : 2))));
      this.morceaux.push({ début: positions[k], fin: positions[k + 1], place, large: !compressé, prm: vue(d).getUint16(6, true) });
    });
    this.texte = textes.join('');
  }
  private placeDe(cp: number): number {
    const m = this.morceaux.find((x) => cp >= x.début && cp < x.fin);
    return m ? m.place + (cp - m.début) * (m.large ? 2 : 1) : -1;
  }

  // ---------- Mise en forme ----------

  /** Les pages de 512 octets qui rangent la mise en forme des caractères ou des paragraphes. */
  private lirePages(décalage: number, paragraphes: boolean): { début: number; fin: number; octets: Uint8Array }[] {
    const sortie: { début: number; fin: number; octets: Uint8Array }[] = [];
    for (const d of this.plc(this.zone(décalage), 4).données) {
      const base = (vue(d).getUint32(0, true) & 0x3fffff) * 512;
      const page = this.principal.subarray(base, base + 512);
      if (page.length < 512) continue;
      const v = vue(page);
      const n = page[511];
      for (let i = 0; i < n; i++) {
        let où = page[(n + 1) * 4 + i * (paragraphes ? 13 : 1)] * 2;
        let octets = new Uint8Array();
        if (où) {
          let taille = page[où];
          if (paragraphes) taille = taille ? taille * 2 - 1 : (page[++où] ?? 0) * 2;
          octets = page.slice(où + 1, où + 1 + taille);
        }
        sortie.push({ début: v.getUint32(i * 4, true), fin: v.getUint32(i * 4 + 4, true), octets });
      }
    }
    return sortie.sort((a, b) => a.début - b.début);
  }
  private static chercher(pages: { début: number; fin: number; octets: Uint8Array }[], place: number): { début: number; fin: number; octets: Uint8Array } | null {
    let [a, b] = [0, pages.length - 1];
    while (a <= b) {
      const m = (a + b) >> 1;
      if (place < pages[m].début) b = m - 1;
      else if (place >= pages[m].fin) a = m + 1;
      else return pages[m];
    }
    return null;
  }

  private appliquerCar(o: Uint8Array, c: Caractère, duStyle: Caractère): void {
    for (const [code, val] of réglages(o)) {
      const v = vue(val);
      // 0 et 1 disent non et oui ; 128 « comme le style », 129 « le contraire du style ».
      const oui = (clé: 'gras' | 'italique' | 'barré' | 'caché') => (val[0] === 128 ? !!duStyle[clé] : val[0] === 129 ? !duStyle[clé] : !!val[0]);
      switch (code) {
        case 0x0835: c.gras = oui('gras'); break;
        case 0x0836: c.italique = oui('italique'); break;
        case 0x0837: case 0x2a53: c.barré = oui('barré'); break;
        case 0x083a: c.casse = val[0] & 1 ? 'petites-capitales' : c.casse === 'petites-capitales' ? undefined : c.casse; break;
        case 0x083b: c.casse = val[0] & 1 ? 'majuscules' : c.casse === 'majuscules' ? undefined : c.casse; break;
        case 0x083c: c.caché = oui('caché'); break;
        case 0x2a3e: c.souligne = val[0] !== 0; c.forme = { 3: 'double', 4: 'dotted', 7: 'dashed', 9: 'dashed', 11: 'wavy', 43: 'wavy' }[val[0]]; break;
        case 0x2a48: c.position = val[0] === 1 ? 'superscript' : val[0] === 2 ? 'subscript' : undefined; break;
        case 0x4845: if (v.getInt16(0, true)) c.position = v.getInt16(0, true) > 0 ? 'superscript' : 'subscript'; else c.position = undefined; break;
        case 0x4a43: c.taille = v.getUint16(0, true) / 2; break;
        case 0x4a4f: c.police = this.polices[v.getUint16(0, true)] ?? c.police; break;
        case 0x2a42: c.couleur = COULEURS[val[0]] || undefined; break;
        case 0x6870: c.couleur = val[3] === 0xff ? undefined : hexa(val); break;
        case 0x2a0c: c.fond = COULEURS[val[0]] || undefined; break;
        case 0x4866: case 0xca71: c.fond = this.trame(code, val) ?? c.fond; break;
        case 0x8840: c.espacement = v.getInt16(0, true) / 20 || undefined; break;
        case 0x0800: c.supprimé = !!val[0]; break;
        case 0x0801: c.inséré = !!val[0]; break;
        case 0x4804: c.auteurInséré = v.getUint16(0, true); break;
        case 0x4863: c.auteurSupprimé = v.getUint16(0, true); break;
        case 0x6805: c.dateInsérée = date(v.getUint32(0, true)); break;
        case 0x6864: c.dateSupprimée = date(v.getUint32(0, true)); break;
        case 0x0855: c.spécial = !!val[0]; break;
        case 0x6a03: c.image = v.getUint32(0, true); c.spécial = true; break;
        case 0x6a09: c.symbole = symbole(this.polices[v.getUint16(0, true)], v.getUint16(2, true)); c.spécial = true; break;
        case 0x080a: case 0x0856: c.objet = !!val[0]; break;
      }
    }
  }
  private trame(code: number, val: Uint8Array): string | undefined {
    if (code === 0x4866 || code === 0x442d) return COULEURS[(vue(val).getUint16(0, true) >> 5) & 31] || undefined;
    return val.length >= 8 && val[7] !== 0xff ? hexa(val.subarray(4)) : undefined;
  }

  private appliquerPar(o: Uint8Array, p: Bloc): void {
    for (const [code, val] of réglages(o)) {
      const v = vue(val);
      switch (code) {
        case 0x2403: case 0x2461: p.alignement = ['left', 'center', 'right', 'justify'][val[0]] ?? 'left'; break;
        case 0x840f: case 0x845e: p.retrait = mm(v.getInt16(0, true)); break;
        case 0x840e: case 0x845d: p.retraitDroit = mm(v.getInt16(0, true)); break;
        case 0x8411: case 0x8460: p.premiere = mm(v.getInt16(0, true)); break;
        case 0xa413: p.avant = v.getUint16(0, true) / 20; break;
        case 0xa414: p.apres = v.getUint16(0, true) / 20; break;
        case 0x6412: { const [n, multiple] = [v.getInt16(0, true), v.getInt16(2, true)]; p.séparateur = multiple === 0 && n === -20; p.interligne = multiple === 1 && n > 0 ? Math.round((n / 240) * 100) / 100 : undefined; break; }
        case 0x2407: p.sautAvant = !!val[0]; break;
        case 0x2416: p.dansTableau = !!val[0]; break;
        case 0x2417: p.finDeRangée = !!val[0]; break;
        case 0x244c: p.finDeRangée = p.finDeRangée || !!val[0]; break;
        case 0x6649: p.profondeur = v.getUint32(0, true); if (p.profondeur > 0) p.dansTableau = true; break;
        case 0x460b: p.liste = v.getInt16(0, true); break;
        case 0x260a: p.niveauDeListe = Math.min(8, val[0]); break;
        case 0x442d: case 0xc64d: p.fond = this.trame(code, val); break;
        case 0x6424: case 0xc64e: this.côté(p, 't', val); break;
        case 0x6425: case 0xc64f: this.côté(p, 'l', val); break;
        case 0x6426: case 0xc650: this.côté(p, 'b', val); break;
        case 0xd608: {
          const n = val[0];
          const bords = Array.from({ length: n + 1 }, (_, i) => v.getInt16(1 + i * 2, true));
          const cases = Array.from({ length: n }, (_, i): CaseDeTableau => {
            const où = 1 + (n + 1) * 2 + i * 20;
            if (où + 20 > val.length) return { fusionH: 0, fusionV: 0, traits: [false, false, false, false] };
            const f = v.getUint16(où, true);
            return { fusionH: f & 3, fusionV: (f >> 5) & 3, vertical: ['', 'middle', 'bottom'][(f >> 7) & 3] || undefined, traits: [0, 1, 2, 3].map((k) => this.trait(val.subarray(où + 4 + k * 4, où + 8 + k * 4))) };
          });
          p.tableau = { ...p.tableau, bords, cases };
          break;
        }
        case 0x3404: p.tableau = { bords: [], cases: [], ...p.tableau, entête: !!val[0] }; break;
        case 0xd609: case 0xd612: case 0xd670: {
          const taille = code === 0xd609 ? 2 : 10;
          p.tableau?.cases.forEach((c, i) => { const s = val.subarray(i * taille, (i + 1) * taille); if (s.length === taille) c.fond = this.trame(taille === 2 ? 0x442d : 0xc64d, s) ?? c.fond; });
          break;
        }
      }
    }
  }
  private côté(p: Bloc, lettre: string, val: Uint8Array): void {
    p.côtés = (p.côtés ?? '').replace(lettre, '') + (this.trait(val) ? lettre : '');
    p.bordure = bordureDe(p.côtés);
  }
  private trait = (b: Uint8Array): boolean => { const genre = b.length >= 8 ? b[5] : b[1]; return !!genre && genre !== 255; };

  private lireStyles(): void {
    const o = this.zone(T.stsh);
    if (o.length < 20) return;
    const v = vue(o);
    const entête = v.getUint16(0, true);
    const [nombre, base] = [v.getUint16(2, true), v.getUint16(4, true)];
    const parDéfaut = this.polices[v.getUint16(14, true)];
    let i = 2 + entête;
    const bruts: { nom: string; genre: number; parent: number; upx: Uint8Array[] }[] = [];
    for (let k = 0; k < nombre && i + 2 <= o.length; k++) {
      const taille = v.getUint16(i, true);
      i += 2;
      if (i + Math.max(taille, base) + 2 > o.length) break; // table coupée : on garde les styles déjà lus
      if (!taille) {
        bruts.push({ nom: '', genre: 0, parent: 0xfff, upx: [] });
        continue;
      }
      const [w2, w3] = [v.getUint16(i + 2, true), v.getUint16(i + 4, true)];
      let j = i + base;
      const lettres = v.getUint16(j, true);
      const nom = new TextDecoder('utf-16le').decode(o.subarray(j + 2, j + 2 + lettres * 2)).split(',')[0];
      j += 2 + lettres * 2 + 2;
      const upx: Uint8Array[] = [];
      for (let u = 0; u < (w3 & 15) && j + 2 <= i + taille; u++) {
        if ((j - i) % 2) j++;
        const t = v.getUint16(j, true);
        upx.push(o.subarray(j + 2, j + 2 + t));
        j += 2 + t;
      }
      bruts.push({ nom, genre: w2 & 15, parent: w2 >> 4, upx });
      i += taille + (taille % 2);
    }
    const faits = new Map<number, StyleDoc>();
    const faire = (k: number, profondeur = 0): StyleDoc => {
      const connu = faits.get(k);
      if (connu) return connu;
      const b = bruts[k];
      const parent = b && b.parent !== 0xfff && b.parent !== k && b.parent < bruts.length && profondeur < 12 ? faire(b.parent, profondeur + 1) : null;
      const s: StyleDoc = { nom: b?.nom ?? '', genre: b?.genre ?? 1, parent: b?.parent ?? 0xfff, id: styleConnu(b?.nom ?? ''), car: parent ? { ...parent.car } : { police: parDéfaut ?? 'Times New Roman', taille: 10 }, par: parent ? { ...parent.par, style: k } : { style: k } };
      if (b?.genre === 1) {
        if (b.upx[0]) this.appliquerPar(b.upx[0].subarray(2), s.par);
        if (b.upx[1]) this.appliquerCar(b.upx[1], s.car, parent?.car ?? {});
      } else if (b?.genre === 2 && b.upx[0]) {
        // Un style de caractères ne dit que ses différences ; il s'ajoute à celui du paragraphe.
        s.car = parent && parent.genre === 2 ? { ...parent.car } : {};
        this.appliquerCar(b.upx[0], s.car, {});
      }
      faits.set(k, s);
      return s;
    };
    this.styles = bruts.map((_, k) => faire(k));
  }

  private lirePolices(): void {
    const o = this.zone(T.polices);
    let i = 4;
    while (i < o.length) {
      const taille = o[i];
      const nom = new TextDecoder('utf-16le').decode(o.subarray(i + 40, i + 1 + taille)).split('\0')[0];
      this.polices.push(nom || 'Times New Roman');
      i += 1 + taille;
    }
  }

  private lireListes(): void {
    const { principal, table, tab } = this;
    if (principal.length < T.surcharges + 8) return;
    const o = this.zone(T.listes);
    if (o.length < 2) return;
    const n = vue(o).getUint16(0, true);
    // Les niveaux suivent immédiatement la table des listes.
    let i = this.mot.getUint32(T.listes, true) + o.length;
    for (let k = 0; k < n; k++) {
      const id = vue(o).getUint32(2 + k * 28, true);
      const simple = !!(o[2 + k * 28 + 26] & 1);
      const niveaux: { format: number; début: number; puce?: string }[] = [];
      for (let j = 0; j < (simple ? 1 : 9) && i + 28 <= table.length; j++) {
        const [début, format, carGrpprl, parGrpprl] = [tab.getInt32(i, true), table[i + 4], table[i + 24], table[i + 25]];
        i += 28 + parGrpprl + carGrpprl;
        const lettres = tab.getUint16(i, true);
        const signe = new TextDecoder('utf-16le').decode(table.subarray(i + 2, i + 2 + lettres * 2));
        i += 2 + lettres * 2;
        niveaux.push({ format, début, ...(format === 23 ? { puce: formeDePuce(signe) } : {}) });
      }
      this.définitions.set(id, niveaux);
    }
    const s = this.zone(T.surcharges);
    if (s.length < 4) return;
    const nombre = vue(s).getUint32(0, true);
    for (let k = 0; k < Math.min(nombre, 5000) && 4 + k * 16 + 4 <= s.length; k++) this.listes.push({ id: vue(s).getUint32(4 + k * 16, true), débuts: new Map() });
    // Un numéro de départ propre à une liste (« recommencer à… »).
    let où = 4 + nombre * 16;
    for (let k = 0; k < this.listes.length; k++) {
      const combien = s[4 + k * 16 + 12];
      où += 4;
      for (let j = 0; j < combien && où + 8 <= s.length; j++) {
        const [départ, f] = [vue(s).getInt32(où, true), vue(s).getUint32(où + 4, true)];
        où += 8;
        if (f & 16) this.listes[k].débuts.set(f & 15, départ);
        if (f & 32) break; // une définition complète : rare, on garde celle de la liste
      }
    }
  }

  private lireAuteurs(): void {
    const o = this.zone(T.révisions);
    if (o.length < 6) return;
    const v = vue(o);
    let i = 6;
    while (i + 2 <= o.length) {
      const n = v.getUint16(i, true);
      this.auteurs.push(new TextDecoder('utf-16le').decode(o.subarray(i + 2, i + 2 + n * 2)));
      i += 2 + n * 2;
    }
  }

  /** Le texte simple d'une zone annexe (note, commentaire), sans ses signes de service. */
  private simple = (début: number, fin: number): string => this.texte.slice(début, fin).replace(/\x13[^\x14\x15]*\x14?/g, '').replace(/[\r\x0b]/g, '\n').replace(/[\0-\x08\x0c-\x1f]/g, '').trim();

  private lireAnnexes(): void {
    const [corps, notes, bandes, macros, commentaires] = this.longueurs;
    const appels = this.plc(this.zone(T.notesRef), 2).positions;
    const textes = this.plc(this.zone(T.notesTxt), 0).positions;
    appels.slice(0, -1).forEach((cp, i) => this.notes.set(cp, this.simple(corps + textes[i], corps + (textes[i + 1] ?? notes))));
    const début = corps + notes + bandes + macros;
    const réf = this.plc(this.zone(T.comRef), 30);
    const txt = this.plc(this.zone(T.comTxt), 0).positions;
    const noms = this.zone(T.auteurs);
    const auteurs: string[] = [];
    for (let i = 0; i + 2 <= noms.length; ) {
      const n = vue(noms).getUint16(i, true);
      auteurs.push(new TextDecoder('utf-16le').decode(noms.subarray(i + 2, i + 2 + n * 2)));
      i += 2 + n * 2;
    }
    réf.données.forEach((d, i) => {
      const id = `c${i}`;
      const initiales = new TextDecoder('utf-16le').decode(d.subarray(2, 2 + Math.min(9, vue(d).getUint16(0, true)) * 2));
      this.commentaires[id] = { auteur: auteurs[vue(d).getUint16(20, true)] ?? initiales, date: '', texte: this.simple(début + txt[i], début + (txt[i + 1] ?? commentaires)) };
      this.marquesDeCommentaire.set(réf.positions[i], id);
    });
  }

  // ---------- Images ----------

  private image(place: number): Noeud | null {
    const o = this.données;
    if (!o || place + 68 > o.length) return null;
    const v = vue(o);
    const [total, entête] = [v.getUint32(place, true), v.getUint16(place + 4, true)];
    const [l, h, ex, ey] = [28, 30, 32, 34].map((d) => v.getUint16(place + d, true));
    const fin = Math.min(o.length, place + total);
    const trouvée = chercherImage(o, place + entête, fin);
    if (!trouvée) return null;
    const [largeur, hauteur] = [Math.round((l / 15) * (ex / 1000 || 1)), Math.round((h / 15) * (ey / 1000 || 1))];
    return { type: 'image', attrs: { src: bytesToDataUrl(trouvée.octets, trouvée.type), alt: '', ...(largeur > 0 ? { width: largeur } : {}), ...(hauteur > 0 ? { height: hauteur } : {}) } };
  }

  // ---------- Dessins flottants ----------

  /** Où chaque dessin est accroché, sa place et son habillage. */
  private ancres = new Map<number, { forme: number; gauche: number; largeur: number; hauteur: number; habillage: number }>();
  private formes = new Map<number, { image?: number; texte?: number; fond?: string; trait?: string; sansFond?: boolean; sansTrait?: boolean }>();
  private images: ({ octets: Uint8Array; type: string } | null)[] = [];
  private textesDeZones: number[] = [];

  private lireDessins(): void {
    const { positions, données } = this.plc(this.zone(0x1da), 26);
    données.forEach((d, i) => {
      const v = vue(d);
      const [g, h, dr, b] = [4, 8, 12, 16].map((x) => v.getInt32(x, true));
      this.ancres.set(positions[i], { forme: v.getUint32(0, true), gauche: g, largeur: Math.round((dr - g) / 15), hauteur: Math.round((b - h) / 15), habillage: (v.getUint16(20, true) >> 5) & 15 });
    });
    this.textesDeZones = this.plc(this.zone(0x25a), 22).positions;
    const o = this.zone(T.dessins);
    if (o.length < 8) return;
    const v = vue(o);
    const parcourir = (début: number, fin: number, forme: { id: number } | null) => {
      let i = début;
      while (i + 8 <= fin) {
        const [genre, type, taille] = [v.getUint16(i, true), v.getUint16(i + 2, true), v.getUint32(i + 4, true)];
        const [a, b] = [i + 8, Math.min(fin, i + 8 + taille)];
        if (type === 0xf007) {
          // Une image : dans la table, ou plus loin dans le fichier du texte.
          const où = v.getUint32(a + 28, true);
          this.images.push(chercherImage(o, a + 36 + o[a + 33], b) ?? (où !== 0xffffffff ? chercherImage(this.principal, où, this.principal.length) : null));
        } else if (type === 0xf00a && forme) forme.id = v.getUint32(a, true);
        else if (type === 0xf00b && forme) {
          const f = this.formes.get(forme.id) ?? {};
          for (let k = 0; k < genre >> 4 && a + k * 6 + 6 <= b; k++) {
            const [clé, valeur] = [v.getUint16(a + k * 6, true) & 0x3fff, v.getUint32(a + k * 6 + 2, true)];
            const couleur = valeur >>> 24 === 0 ? hexa(o.subarray(a + k * 6 + 2, a + k * 6 + 5)) : undefined;
            if (clé === 0x104) f.image = valeur;
            else if (clé === 0x80) f.texte = valeur >>> 16;
            else if (clé === 0x181) f.fond = couleur;
            else if (clé === 0x1c0) f.trait = couleur;
            else if (clé === 0x1bf) f.sansFond = !(valeur & 0x10) && !!(valeur & 0x100000);
            else if (clé === 0x1ff) f.sansTrait = !(valeur & 8) && !!(valeur & 0x80000);
          }
          this.formes.set(forme.id, f);
        } else if ((genre & 15) === 15) parcourir(a, b, type === 0xf004 ? { id: 0 } : forme);
        i = b;
        // Après chaque ensemble de dessins, un octet dit s'il s'agit du corps ou des en-têtes.
        if (type === 0xf000 || type === 0xf002) i += 1;
      }
    };
    parcourir(0, o.length, null);
  }

  private dessin(cp: number): Noeud[] {
    const a = this.ancres.get(cp);
    const f = a && this.formes.get(a.forme);
    if (!a || !f) {
      this.dessins = true;
      return [];
    }
    const utile = this.largeurUtile;
    const habillage = a.habillage === 1 ? 'centre' : (a.gauche / 15 + a.largeur / 2) > utile / 2 ? 'droite' : 'gauche';
    if (f.image) {
      const image = this.images[f.image - 1];
      if (!image) {
        this.perdues++;
        return [];
      }
      return [{ type: 'image', attrs: { src: bytesToDataUrl(image.octets, image.type), alt: '', ...(a.largeur > 0 ? { width: a.largeur, height: a.hauteur } : {}), habillage } }];
    }
    const début = this.longueurs.slice(0, 6).reduce((s, n) => s + n, 0);
    const n = (f.texte ?? 0) - 1;
    if (n >= 0 && this.textesDeZones.length > n + 1 && this.profondeur < 3) {
      this.profondeur++;
      const contenu = this.blocs(début + this.textesDeZones[n], début + this.textesDeZones[n + 1]);
      this.profondeur--;
      while (contenu.length > 1 && contenu[contenu.length - 1].type === 'paragraph' && !contenu[contenu.length - 1].content) contenu.pop();
      if (contenu.length) return [{ type: 'zoneTexte', attrs: { habillage, largeur: Math.min(100, Math.max(10, Math.round((a.largeur / utile) * 100))), fond: f.sansFond ? null : (f.fond ?? null), bordure: f.sansTrait ? null : (f.trait ?? '#000000') }, content: contenu }];
    }
    this.dessins = true;
    return [];
  }
  private profondeur = 0;
  private get largeurUtile(): number {
    const p = this.sections[0]?.page ?? pageParDéfaut();
    return ((p.largeur - p.marges.gauche - p.marges.droite) / 25.4) * 96;
  }

  // ---------- Corps ----------

  private aspect(cp: number, p: Bloc): Caractère {
    const style = this.styles[p.style];
    const base = style?.car ?? {};
    const c: Caractère = { ...base };
    const trouvé = LectureDoc.chercher(this.pagesCar, this.placeDe(cp));
    if (trouvé) {
      // Le style de caractères passe avant les réglages posés à la main.
      for (const [code, val] of réglages(trouvé.octets)) if (code === 0x4a30) Object.assign(c, this.styles[vue(val).getUint16(0, true)]?.car ?? {});
      this.appliquerCar(trouvé.octets, c, base);
    }
    return c;
  }

  private paragraphe(finCp: number): Bloc {
    const trouvé = LectureDoc.chercher(this.pagesPar, this.placeDe(finCp));
    const octets = trouvé?.octets ?? new Uint8Array(2);
    const style = octets.length >= 2 ? vue(octets).getUint16(0, true) : 0;
    const p: Bloc = { ...(this.styles[style]?.par ?? {}), style };
    // Une bordure ou un tableau ne s'héritent pas en partie : on repart de rien si le paragraphe en décrit une.
    this.appliquerPar(octets.subarray(2), p);
    // Très gros réglages (longs tableaux) : rangés à part, dans « Data ».
    for (const [code, val] of réglages(octets.subarray(2))) {
      if ((code === 0x6646 || code === 0x6645) && this.données) {
        const où = vue(val).getUint32(0, true);
        if (où + 2 <= this.données.length) this.appliquerPar(this.données.subarray(où + 2, où + 2 + vue(this.données).getUint16(où, true)), p);
      }
    }
    return p;
  }

  /** Lit une zone de texte et en fait des blocs. Les tableaux dans les tableaux sont remis à plat dans leur cellule. */
  private blocs(début: number, fin: number): Noeud[] {
    const éléments: BlocÀPlat[] = [];
    let cellule: BlocÀPlat[] = [];
    let cellules: Noeud[][] = [];
    let rangées: { cellules: Noeud[][]; forme?: Rangée }[] = [];
    const sectionsÀVenir = this.sections.filter((s) => s.fin <= fin && s.fin > début);
    let débutDeSection = 0;
    const champs: { instruction: string; résultat: boolean; lien: string | null; sommaire: boolean; départ: number }[] = [];
    let ligne: Noeud[] = [];
    let avantParagraphe: Noeud[] = []; // les encadrés accrochés au paragraphe en cours
    const finirTableau = () => {
      if (rangées.length) éléments.push({ kind: 'bloc', noeuds: [this.tableau(rangées)] });
      rangées = [];
    };
    const fermerSection = (cp: number) => {
      const s = sectionsÀVenir[0];
      if (!s || cp + 1 < s.fin) return false;
      sectionsÀVenir.shift();
      finirTableau();
      if (s.colonnes > 1 && éléments.length > débutDeSection) éléments.push({ kind: 'bloc', noeuds: [{ type: 'colonnes', attrs: { nombre: Math.min(4, s.colonnes), filet: s.filet }, content: regrouper(assemblerListes(éléments.splice(débutDeSection))) }] });
      const suivante = sectionsÀVenir[0];
      if (suivante && !suivante.continue) éléments.push({ kind: 'bloc', noeuds: [{ type: 'pageBreak' }] });
      débutDeSection = éléments.length;
      return true;
    };
    const finirParagraphe = (p: Bloc) => {
      const contenu = fusionnerTextes(ligne);
      ligne = [];
      const encadrés = avantParagraphe;
      avantParagraphe = [];
      const style = this.styles[p.style];
      const connu = style?.id ? style : this.styles[0];
      const base = connu?.par ?? { style: 0 };
      const attrs = attributsDe(p, base, { liste: !!p.liste, cellule: p.dansTableau });
      const noeud = !contenu.length && attrs.bordure === 'bas' && !p.dansTableau ? { type: 'horizontalRule' } : paragrapheDeStyle(connu?.id, attrs, contenu);
      let bloc: BlocÀPlat = { kind: 'bloc', noeuds: [noeud] };
      const s = p.liste && p.liste > 0 ? this.listes[p.liste - 1] : undefined;
      if (s && noeud.type === 'paragraph') {
        const niveau = p.niveauDeListe ?? 0;
        const d = this.définitions.get(s.id)?.[niveau] ?? { format: 23, début: 1 };
        const puces = d.format === 23 || d.format === 255;
        const format = { 0: '1', 1: 'I', 2: 'i', 3: 'A', 4: 'a' }[d.format];
        bloc = { kind: 'liste', noeud, clé: String(s.id), niveau, type: puces ? 'puces' : 'numérotée', début: s.débuts.get(niveau) ?? d.début, attrs: puces ? (d.puce && d.puce !== ['', 'cercle', 'carre'][niveau % 3] ? { puce: d.puce } : undefined) : format && format !== ['1', 'a', 'i'][niveau % 3] ? { type: format } : undefined };
      }
      if (p.dansTableau) return void cellule.push(...(encadrés.length ? [{ kind: 'bloc' as const, noeuds: encadrés }] : []), bloc);
      finirTableau();
      if (p.séparateur && !contenu.length) return;
      if (p.sautAvant && éléments.length) éléments.push({ kind: 'bloc', noeuds: [{ type: 'pageBreak' }] });
      if (encadrés.length) éléments.push({ kind: 'bloc', noeuds: encadrés });
      if (contenu.length || !encadrés.length) éléments.push(bloc);
    };

    let cp = début;
    while (cp < fin) {
      // Le paragraphe entier d'abord : sa mise en forme est accrochée à son dernier caractère.
      let bout = cp;
      while (bout < fin - 1 && !/[\r\x07\x0c]/.test(this.texte[bout])) bout++;
      const p = this.paragraphe(bout);
      let i = cp;
      while (i < bout + 1) {
        const signe = this.texte[i];
        const enSommaire = champs.some((c) => c.sommaire);
        if (i === bout && /[\r\x07\x0c]/.test(signe)) break;
        const c = this.aspect(i, p);
        const passage = LectureDoc.chercher(this.pagesCar, this.placeDe(i));
        const large = this.morceaux.find((m) => i >= m.début && i < m.fin);
        const restant = passage && large ? Math.max(1, Math.floor((passage.fin - this.placeDe(i)) / (large.large ? 2 : 1))) : 1;
        const arrêt = Math.min(bout, i + restant, large?.fin ?? bout);
        let j = i;
        let texte = '';
        const pousser = (noeud: Noeud) => { const champ = champs[champs.length - 1]; if (!enSommaire && (!champ || champ.résultat)) ligne.push(noeud); };
        const vider = () => {
          if (!texte) return;
          const champ = champs[champs.length - 1];
          if (champ && !champ.résultat) champ.instruction += texte;
          else if (c.caché) this.masqué ||= !!texte.trim();
          else if (!enSommaire) {
            const base = (this.styles[p.style]?.id ? this.styles[p.style] : this.styles[0])?.car ?? {};
            const révision = c.supprimé ? { type: 'suppression' as const, auteur: this.auteurs[c.auteurSupprimé ?? 0] ?? '', date: c.dateSupprimée ?? '' } : c.inséré ? { type: 'insertion' as const, auteur: this.auteurs[c.auteurInséré ?? 0] ?? '', date: c.dateInsérée ?? '' } : undefined;
            const lien = [...champs].reverse().find((x) => x.lien)?.lien ?? null;
            const marques = marquesDe({ ...c, révision }, base, lien);
            ligne.push({ type: 'text', text: texte, ...(marques.length ? { marks: marques } : {}) });
          }
          texte = '';
        };
        for (; j < Math.max(i + 1, arrêt); j++) {
          const x = this.texte[j];
          const code = x.charCodeAt(0);
          if (c.symbole !== undefined) { texte += c.symbole; continue; }
          if (code >= 32 && code !== 0xad) { texte += code >= 0xf020 && code <= 0xf0ff ? symbole(c.police, code) : code === 0x2028 ? '\n' : x; continue; }
          if (x === '\t' || code === 0xad) { texte += x; continue; }
          vider();
          if (code === 0x13) champs.push({ instruction: '', résultat: false, lien: null, sommaire: false, départ: éléments.length });
          else if (code === 0x14) {
            const champ = champs[champs.length - 1];
            if (champ) {
              champ.résultat = true;
              const href = /HYPERLINK\s+(?:\\[a-z]\s+)*"([^"]+)"/i.exec(champ.instruction)?.[1];
              if (adresseSûre(href)) champ.lien = href;
              if (/^\s*TOC\b/.test(champ.instruction)) {
                champ.sommaire = true;
                éléments.push({ kind: 'bloc', noeuds: [{ type: 'sommaire', attrs: { titre: reprendreTitreDeSommaire(éléments), niveaux: Math.min(6, Number(/"\d-(\d)"/.exec(champ.instruction)?.[1]) || 3) } }] });
                ligne = [];
              }
            }
          } else if (code === 0x15) champs.pop();
          else if (code === 0x0b) pousser({ type: 'hardBreak' });
          else if (code === 0x1e) texte += '\u2011';
          else if (code === 0x1f) texte += '\u00ad';
          else if (code === 0x01 && c.spécial && c.image !== undefined && !c.objet && !champs.some((x) => !x.résultat)) {
            const image = this.image(c.image);
            if (image) pousser(image);
            else this.perdues++;
          } else if (code === 0x02 && this.notes.has(j)) pousser({ type: 'note', attrs: { texte: this.notes.get(j)! } });
          else if (code === 0x05 && this.marquesDeCommentaire.has(j)) {
            const id = this.marquesDeCommentaire.get(j)!;
            const avant = [...ligne].reverse().find((n) => n.type === 'text');
            // Ce format ne dit que la fin du passage commenté : on y accroche le dernier mot.
            const mot = /\S+\s*$/.exec(avant?.text ?? '')?.[0];
            if (avant && mot) {
              const reste = avant.text!.slice(0, -mot.length);
              ligne.splice(ligne.indexOf(avant), 1, ...(reste ? [{ ...avant, text: reste }] : []), { ...avant, text: mot, marks: [...(avant.marks ?? []), { type: 'commentaire', attrs: { id } }] });
            } else delete this.commentaires[id];
          } else if (code === 0x08 && c.spécial) this.dessin(j).forEach((n) => (n.type === 'image' ? pousser(n) : avantParagraphe.push(n)));
        }
        vider();
        i = j;
      }
      const finale = this.texte[bout];
      const enSommaire = champs.some((c) => c.sommaire);
      if (enSommaire) ligne = []; // les lignes du sommaire sont recalculées
      else if (finale === '\x07' && (p.dansTableau || p.finDeRangée)) {
        if (p.finDeRangée) {
          rangées.push({ cellules, forme: p.tableau });
          cellules = [];
          cellule = [];
          ligne = [];
        } else {
          if (ligne.length || !cellule.length) finirParagraphe({ ...p, dansTableau: true });
          cellules.push(regrouper(assemblerListes(cellule)));
          cellule = [];
        }
      } else if (finale === '\x0c') {
        const finDeSection = !!sectionsÀVenir[0] && bout + 1 >= sectionsÀVenir[0].fin;
        if (ligne.length) finirParagraphe(p);
        if (finDeSection) fermerSection(bout);
        else {
          finirTableau();
          éléments.push({ kind: 'bloc', noeuds: [{ type: 'pageBreak' }] });
        }
      } else {
        const aprèsSommaire = !ligne.length && éléments.length > 0 && this.texte.slice(cp, bout).includes('\x15') && dernierType(éléments) === 'sommaire';
        if (!aprèsSommaire) finirParagraphe(p);
        ligne = [];
      }
      cp = bout + 1;
    }
    fermerSection(fin);
    if (cellule.length) cellules.push(regrouper(assemblerListes(cellule)));
    if (cellules.length) rangées.push({ cellules }); // une rangée sans fin : fichier abîmé
    finirTableau();
    return regrouper(assemblerListes(éléments));
  }

  private tableau(rangées: { cellules: Noeud[][]; forme?: Rangée }[]): Noeud {
    const limites = [...new Set(rangées.flatMap((r) => r.forme?.bords ?? []))].sort((a, b) => a - b).filter((x, i, t) => !i || x - t[i - 1] > 15);
    const rang = (x: number) => limites.reduce((m, y, i) => (Math.abs(y - x) < Math.abs(limites[m] - x) ? i : m), 0);
    const ouvertes = new Map<number, Noeud>();
    let [cases, horizontaux, verticaux] = [0, 0, 0];
    const lignes = rangées.map((r): Noeud => {
      const sortie: Noeud[] = [];
      r.cellules.forEach((contenu, i) => {
        const forme = r.forme?.cases[i];
        const bords = r.forme?.bords;
        const [a, b] = bords && bords.length > i + 1 ? [rang(bords[i]), rang(bords[i + 1])] : [i, i + 1];
        const étendue = Math.max(1, b - a);
        const dernière = sortie[sortie.length - 1];
        if (forme?.fusionH === 2 && dernière) return void (dernière.attrs!.colspan = Number(dernière.attrs!.colspan) + étendue);
        if (forme?.fusionV === 1 && ouvertes.get(a)) return void (ouvertes.get(a)!.attrs!.rowspan = Number(ouvertes.get(a)!.attrs!.rowspan) + 1);
        cases++;
        if (forme?.traits[0] || forme?.traits[2]) horizontaux++;
        if (forme?.traits[1] || forme?.traits[3]) verticaux++;
        const largeurs = bords ? Array.from({ length: étendue }, (_, k) => Math.round((limites[a + k + 1] - limites[a + k]) / 15)) : [];
        const cellule: Noeud = { type: r.forme?.entête ? 'tableHeader' : 'tableCell', attrs: { colspan: étendue, rowspan: 1, ...(largeurs.length && largeurs.every((l) => l > 5) ? { colwidth: largeurs } : {}), ...(forme?.fond && forme.fond !== '#ffffff' && !(r.forme?.entête && forme.fond === '#f2f2f2') ? { fond: forme.fond } : {}), ...(forme?.vertical ? { vertical: forme.vertical } : {}) }, content: contenu.length ? contenu : [{ type: 'paragraph' }] };
        if (forme?.fusionV === 3) ouvertes.set(a, cellule);
        else ouvertes.delete(a);
        sortie.push(cellule);
      });
      return { type: 'tableRow', content: sortie };
    }).filter((l) => l.content!.length);
    const bordures = !horizontaux && !verticaux ? 'aucune' : !verticaux ? 'lignes' : horizontaux * 2 < cases ? 'exterieures' : null;
    return { type: 'table', ...(bordures ? { attrs: { bordures } } : {}), content: lignes };
  }

  // ---------- Sections et page ----------

  private sections: { fin: number; colonnes: number; filet: boolean; continue: boolean; premiere: boolean; page: MiseEnPage; numéro: number }[] = [];
  private lireSections(): void {
    const { positions, données } = this.plc(this.zone(T.sections), 12);
    this.sections = données.map((d, i) => {
      const s = { fin: positions[i + 1], colonnes: 1, filet: false, continue: false, premiere: false, page: pageParDéfaut(), numéro: 1 };
      const où = vue(d).getUint32(2, true);
      Object.assign(s.page, { largeur: 215.9, hauteur: 279.4, marges: { haut: 25.4, bas: 25.4, gauche: 31.7, droite: 31.7 } }); // les valeurs que Word sous-entend
      if (où === 0xffffffff || où + 2 > this.principal.length) return s;
      for (const [code, val] of réglages(this.principal.subarray(où + 2, où + 2 + this.mot.getUint16(où, true)))) {
        const n = val.length >= 2 ? vue(val).getInt16(0, true) : val[0];
        const enMm = (n * 25.4) / 1440;
        if (code === 0x3009) s.continue = val[0] === 0 || val[0] === 1;
        else if (code === 0x500b) s.colonnes = n + 1;
        else if (code === 0x3019) s.filet = !!val[0];
        else if (code === 0x300a) s.premiere = !!val[0];
        else if (code === 0xb01f) s.page.largeur = enMm;
        else if (code === 0xb020) s.page.hauteur = enMm;
        else if (code === 0xb021) s.page.marges.gauche = enMm;
        else if (code === 0xb022) s.page.marges.droite = enMm;
        else if (code === 0x9023) s.page.marges.haut = Math.abs(enMm);
        else if (code === 0x9024) s.page.marges.bas = Math.abs(enMm);
        else if (code === 0x501c) s.numéro = n;
      }
      return s;
    });
  }

  private lirePage(): MiseEnPage {
    const s = this.sections[0];
    const page = s?.page ?? pageParDéfaut();
    page.premiereDifferente = !!s?.premiere;
    if (s && s.numéro !== 1) page.premierNumero = s.numéro;
    // Six textes par section : en-têtes pair, impair, pieds pair, impair, puis première page. Les six premiers servent aux notes.
    const { positions } = this.plc(this.zone(T.bandes), 0);
    const début = this.longueurs[0] + this.longueurs[1];
    const lire = (k: number): Bande => (positions.length > k + 1 && positions[k + 1] > positions[k] ? this.bande(début + positions[k], début + positions[k + 1]) : bandeVide());
    page.entete = lire(7);
    page.pied = lire(9);
    return nettoyerPage(page);
  }
  private bande(début: number, fin: number): Bande {
    const b = bandeVide();
    for (const ligne of this.texte.slice(début, fin).split('\r')) {
      const p = this.paragraphe(Math.min(fin - 1, début + ligne.length));
      const net = ligne
        .replace(/\x13\s*(\w+)[^\x14\x15]*(?:\x14[^\x15]*)?\x15/g, (_, champ: string) => ({ PAGE: '{page}', NUMPAGES: '{pages}', SECTIONPAGES: '{pages}', DATE: '{date}', SAVEDATE: '{date}', CREATEDATE: '{date}', TIME: '{heure}', TITLE: '{titre}', FILENAME: '{titre}' })[champ.toUpperCase()] ?? '')
        .replace(/[\0-\x08\x0a-\x1f]/g, '');
      début += ligne.length + 1;
      if (!net.trim()) continue;
      const morceaux = net.split('\t').map((m) => m.trim());
      const mettre = (où: keyof Bande, t: string | undefined) => { if (t) b[où] = b[où] ? `${b[où]} ${t}` : t; };
      if (p.alignement === 'center') mettre('centre', morceaux.join(' ').trim());
      else if (p.alignement === 'right') mettre('droite', morceaux.join(' ').trim());
      else {
        mettre('gauche', morceaux[0]);
        mettre('centre', morceaux[1]);
        mettre('droite', morceaux.slice(2).join(' '));
      }
    }
    return b;
  }

  lire(): { doc: Noeud; warnings: string[] } {
    this.lireTexte();
    // Une table annexe abîmée ne doit pas empêcher de lire le texte.
    const essayer = (lire: () => void) => { try { lire(); } catch { this.abîmé = true; } };
    essayer(() => this.lirePolices());
    essayer(() => this.lireStyles());
    essayer(() => this.lireListes());
    essayer(() => this.lireAuteurs());
    this.pagesCar = this.lirePages(T.car, false);
    this.pagesPar = this.lirePages(T.par, true);
    this.lireSections();
    essayer(() => this.lireAnnexes());
    essayer(() => this.lireDessins());
    const page = this.lirePage();
    const doc = enDocument(this.blocs(0, this.longueurs[0]));
    const styles: StylesDuDocument = {};
    for (const s of this.styles) if (s.genre === 1 && s.id && !styles[s.id]) styles[s.id] = styleDe(s.car, s.par);
    doc.attrs = { page, styles, ...(Object.keys(this.commentaires).length ? { commentaires: this.commentaires } : {}) };
    const warnings = imagesIgnorées(this.perdues);
    if (this.abîmé) warnings.push('Ce fichier est un peu abîmé : une partie de sa mise en forme peut manquer.');
    if (this.masqué) warnings.push("Le texte masqué du document n'est pas repris.");
    if (this.dessins) warnings.push('Les dessins et les formes de cet ancien format ne sont pas repris.');
    return { doc, warnings };
  }
}

const dernierType = (e: BlocÀPlat[]): string | undefined => { const d = e[e.length - 1]; return d?.kind === 'bloc' ? d.noeuds[d.noeuds.length - 1]?.type : undefined; };
const hexa = (v: Uint8Array): string => `#${[v[0], v[1], v[2]].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
/** Une date Word : minutes, heure, jour, mois et année rangés dans 32 bits. */
function date(n: number): string {
  if (!n) return '';
  const [min, h, j, m, a] = [n & 63, (n >> 6) & 31, (n >> 11) & 31, (n >> 16) & 15, 1900 + ((n >> 20) & 511)];
  return `${a}-${[m, j].map((x) => String(x).padStart(2, '0')).join('-')}T${[h, min].map((x) => String(x).padStart(2, '0')).join(':')}:00`;
}

/** Cherche une image dans un bloc de dessin Office (même rangement dans .doc et .ppt) ; les vieux dessins sont refaits en SVG. */
export function chercherImage(o: Uint8Array, début: number, fin: number): { octets: Uint8Array; type: string } | null {
  const v = vue(o);
  let i = début;
  while (i + 8 <= fin) {
    const [genre, type, taille] = [v.getUint16(i, true), v.getUint16(i + 2, true), v.getUint32(i + 4, true)];
    const contenu = i + 8;
    if ((genre & 15) === 15) { i = contenu; continue; } // une boîte : on entre dedans
    if (type === 0xf007) { i = contenu + 36 + (o[contenu + 33] ?? 0); continue; } // la fiche d'une image : l'image suit
    if (type >= 0xf01a && type <= 0xf02a) {
      const bout = Math.min(fin, contenu + taille);
      for (const [mime, signature] of [['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/jpeg', [0xff, 0xd8, 0xff]]] as const) {
        for (let k = contenu + 16; k < Math.min(bout, contenu + 40); k++) if (signature.every((s, x) => o[k + x] === s)) return { octets: o.slice(k, bout), type: mime };
      }
      const refait = dataUrlToBytes(dessinDeBloc(o, contenu, bout, genre >> 4, type) ?? '');
      return refait && { octets: refait.bytes, type: refait.mime };
    }
    i = contenu + taille;
  }
  return null;
}
