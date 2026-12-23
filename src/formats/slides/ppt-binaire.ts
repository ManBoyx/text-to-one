/** Les fichiers .ppt d'avant 2007 : une suite d'enregistrements binaires, emboîtés les uns dans les autres. */

export interface Bloc {
  type: number;
  /** Précise le rôle du bloc (numéro de forme, sorte de texte…). */
  rang: number;
  /** Où commence et finit son contenu. */
  a: number;
  b: number;
}

/** Les types de blocs utiles, tels que Microsoft les documente. */
export const B = {
  document: 0x3e8, réglages: 0x3e9, diapo: 0x3ee, atomeDiapo: 0x3ef, notes: 0x3f0, environnement: 0x3f2, persistant: 0x3f3, masque: 0x3f8, transition: 0x3f9, thème: 0x40e, dessin: 0x40c, dessins: 0x40b, objets: 0x409,
  liste: 0x7d0, polices: 0x7d5, couleurs: 0x7f0, sons: 0x7e4, son: 0x7e6, donnéesDeSon: 0x7e7, typeDePlace: 0xbc3, référence: 0xbc1, renvoi: 0xf9e, sorte: 0xf9f, unicode: 0xfa0, styleDeTexte: 0xfa1, styles: 0xfa3, lettresParDéfaut: 0xfa4, paragraphesParDéfaut: 0xfa5, règle: 0xfa6, octets: 0xfa8, style9: 0xfac, plan9: 0xfae, entête9: 0xfaf, police: 0xfb7, chaîne: 0xfba,
  lien: 0xfd7, atomeLien: 0xfd3, numéro: 0xfd8, pieds: 0xfd9, atomePieds: 0xfda, étendueDeLien: 0xfdf, textes: 0xff0, animation: 0xff1, clic: 0xff2, atomeClic: 0xff3, édition: 0xff5, date: 0xff7, dateLibre: 0xff8, entête: 0xff9, pied: 0xffa, animations: 0x1014, dateRtf: 0x1015, ole: 0xfcc, contrôle: 0xfee, objetLié: 0xfce, vidéo: 0x1005, mci: 0x1007, sonIncorporé: 0x100f, atomeSonIncorporé: 0x1013, sonLié: 0x1010, midi: 0x100d, disque: 0x100e, répertoire: 0x1772, étiquettes: 0x1388, étiquette: 0x138a, donnéesÉtiquette: 0x138b, commentaire: 0x2ee0, placePied12: 0x420,
  images: 0xf001, uneImage: 0xf007, groupe: 0xf003, forme: 0xf004, règles: 0xf005, raccord: 0xf012, repère: 0xf009, atomeForme: 0xf00a, options: 0xf00b, texteDeForme: 0xf00d, ancreEnfant: 0xf00f, ancre: 0xf010, données: 0xf011, options2: 0xf121, options3: 0xf122, dessinDeDiapo: 0xf002, tousLesDessins: 0xf000,
  temps: 0xf144, atomeTemps: 0xf127, listeTemps: 0xf13d, variable: 0xf142, formeVisée: 0x2afb,
} as const;

const EN_BOÎTE = 15;

export class Flux {
  readonly v: DataView;
  constructor(readonly o: Uint8Array) { this.v = new DataView(o.buffer, o.byteOffset, o.byteLength); }

  u8 = (i: number): number => (i >= 0 && i < this.o.length ? this.o[i] : 0);
  u16 = (i: number): number => (i >= 0 && i + 2 <= this.o.length ? this.v.getUint16(i, true) : 0);
  i16 = (i: number): number => (i >= 0 && i + 2 <= this.o.length ? this.v.getInt16(i, true) : 0);
  u32 = (i: number): number => (i >= 0 && i + 4 <= this.o.length ? this.v.getUint32(i, true) : 0);
  i32 = (i: number): number => (i >= 0 && i + 4 <= this.o.length ? this.v.getInt32(i, true) : 0);

  /** Le bloc écrit à cet endroit, borné à la place qui reste. */
  bloc(i: number, fin = this.o.length): (Bloc & { boîte: boolean }) | null {
    if (i < 0 || i + 8 > fin) return null;
    const tête = this.u16(i);
    const a = i + 8;
    return { type: this.u16(i + 2), rang: tête >> 4, boîte: (tête & 15) === EN_BOÎTE, a, b: Math.min(fin, a + this.u32(i + 4)) };
  }
  enfants(p: Bloc | null | undefined, type?: number): Bloc[] {
    const liste: Bloc[] = [];
    if (!p) return liste;
    for (let i = p.a; i + 8 <= p.b;) {
      const b = this.bloc(i, p.b)!;
      if (type === undefined || b.type === type) liste.push(b);
      i = b.b;
      if (liste.length > 60000) break;
    }
    return liste;
  }
  premier(p: Bloc | null | undefined, ...chemin: number[]): Bloc | undefined {
    let courant: Bloc | null | undefined = p;
    for (const type of chemin) {
      let trouvé: Bloc | undefined;
      if (courant) for (let i = courant.a; i + 8 <= courant.b;) {
        const b = this.bloc(i, courant.b)!;
        if (b.type === type) { trouvé = b; break; }
        i = b.b;
      }
      courant = trouvé;
      if (!courant) return undefined;
    }
    return courant ?? undefined;
  }
  /** Tous les blocs d'un type, à toute profondeur. */
  descendants(p: Bloc | null | undefined, type: number, profondeur = 0): Bloc[] {
    const liste: Bloc[] = [];
    if (!p || profondeur > 30) return liste;
    for (let i = p.a; i + 8 <= p.b && liste.length < 20000;) {
      const b = this.bloc(i, p.b)!;
      if (b.type === type) liste.push(b);
      if (b.boîte || b.type === B.donnéesÉtiquette) liste.push(...this.descendants(b, type, profondeur + 1));
      i = b.b;
    }
    return liste;
  }
  utf16(a: number, b: number): string { return new TextDecoder('utf-16le').decode(this.o.subarray(a, Math.min(b, this.o.length))); }
  /** Un octet par caractère : la moitié basse d'Unicode. */
  latin(a: number, b: number): string {
    let s = '';
    for (let i = a; i < b; i += 8192) s += String.fromCharCode(...this.o.subarray(i, Math.min(b, i + 8192)));
    return s;
  }
}

/**
 * Où se trouve chaque diapositive : chaque enregistrement ajoute une couche au fichier et son propre répertoire.
 * On remonte de la plus récente à la plus ancienne.
 */
export function lireRépertoire(f: Flux, départ: number): { où: Map<number, number>; document: number } | null {
  const où = new Map<number, number>();
  let document = 0;
  const vues = new Set<number>();
  for (let i = départ; i && !vues.has(i);) {
    vues.add(i);
    const e = f.bloc(i);
    if (!e || e.type !== B.édition) break;
    document ||= f.u32(e.a + 16);
    const r = f.bloc(f.u32(e.a + 12));
    if (r?.type === B.répertoire) for (let k = r.a; k + 4 <= r.b;) {
      const x = f.u32(k);
      const [id, n] = [x & 0xfffff, x >>> 20];
      k += 4;
      for (let j = 0; j < n && k + 4 <= r.b; j++, k += 4) if (!où.has(id + j)) où.set(id + j, f.u32(k));
    }
    i = f.u32(e.a + 8);
  }
  return où.size && f.bloc(où.get(document) ?? -1)?.type === B.document ? { où, document } : null;
}

// ---------- Propriétés de dessin ----------

/** Les numéros des propriétés utiles d'une forme. */
export const P = {
  rotation: 4, texteG: 0x81, texteH: 0x82, texteD: 0x83, texteB: 0x84, renvoi: 0x85, ancrage: 0x87, sens: 0x88, texte: 0xbf, motArt: 0xc0, policeMotArt: 0xc5,
  rognerH: 0x100, rognerB: 0x101, rognerG: 0x102, rognerD: 0x103, image: 0x104, transparente: 0x107, contraste: 0x108, luminosité: 0x109, imageOui: 0x13f, gauche: 0x140, haut: 0x141, droite: 0x142, bas: 0x143, points: 0x145, segments: 0x146, réglage: 0x147, géométrieOui: 0x17f,
  genreDeFond: 0x180, fond: 0x181, opacitéDeFond: 0x182, fond2: 0x183, opacitéDeFond2: 0x184, imageDeFond: 0x186, angleDeFond: 0x18b, foyer: 0x18c, foyerG: 0x18d, foyerH: 0x18e, foyerD: 0x18f, foyerB: 0x190, nuances: 0x197, fondOui: 0x1bf,
  trait: 0x1c0, opacitéDeTrait: 0x1c1, largeur: 0x1cb, styleDeTrait: 0x1cd, tirets: 0x1ce, début: 0x1d0, fin: 0x1d1, débutL: 0x1d2, débutH: 0x1d3, finL: 0x1d4, finH: 0x1d5, traitOui: 0x1ff,
  ombre: 0x201, opacitéOmbre: 0x204, ombreX: 0x205, ombreY: 0x206, ombreOui: 0x23f, modèle: 0x301, formeOui: 0x33f, nom: 0x380, description: 0x381, tableau: 0x39f, rangées: 0x3a0, cadreOui: 0x3bf,
} as const;

export interface Propriété { v: number; complexe?: Uint8Array }
export type Propriétés = Map<number, Propriété>;

/** Lit les propriétés d'une forme ; les longues (textes, points) sont rangées à la suite de la table. */
export function lireOptions(f: Flux, blocs: (Bloc | undefined)[]): Propriétés {
  const p: Propriétés = new Map();
  for (const b of blocs) {
    if (!b) continue;
    const n = Math.min(b.rang, Math.floor((b.b - b.a) / 6));
    let suite = b.a + n * 6;
    for (let i = 0; i < n; i++) {
      const k = b.a + i * 6;
      const clé = f.u16(k);
      const v = f.u32(k + 2);
      const e: Propriété = { v };
      if (clé & 0x8000) {
        // La taille d'une liste ne compte pas toujours ses six octets d'en-tête.
        let taille = v;
        const id = clé & 0x3fff;
        if ((id === P.points || id === P.segments || id === P.nuances || id === P.rangées) && taille) {
          const [éléments, pas] = [f.u16(suite), f.u16(suite + 4)];
          const vrai = éléments * (pas === 0xfff0 ? 4 : pas);
          if (vrai === taille) taille += 6;
        }
        e.complexe = f.o.subarray(suite, Math.min(b.b, suite + taille));
        suite += taille;
      }
      p.set(clé & 0x3fff, e);
    }
  }
  return p;
}

/** Une liste de nombres rangée dans une propriété : [élément][composante]. */
export function lireListe(o: Uint8Array | undefined, composantes: number, signé = true): number[][] {
  if (!o || o.length < 6) return [];
  const f = new Flux(o);
  const pas = f.u16(4) === 0xfff0 ? 4 : f.u16(4);
  const taille = pas / composantes;
  const lire = (i: number): number => (taille >= 4 ? (signé ? f.i32(i) : f.u32(i)) : taille === 2 ? (signé ? f.i16(i) : f.u16(i)) : f.u8(i));
  const n = Math.min(f.u16(0), pas ? Math.floor((o.length - 6) / pas) : 0, 20000);
  return Array.from({ length: n }, (_, i) => Array.from({ length: composantes }, (_x, c) => lire(6 + i * pas + c * taille)));
}
