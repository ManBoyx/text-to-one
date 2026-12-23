import { symbole } from '../symboles';
import type { Couleur } from './couleurs';
import type { LevelStyle, NumStyle } from './model';
import { puceLisible } from './odp-styles';
import { type Bloc, type Flux } from './ppt-binaire';

/** Les réglages d'un texte de .ppt : chacun peut manquer, il vient alors du niveau, puis du masque. */
export interface Réglages {
  // paragraphe
  puce?: boolean;
  policeDePuce?: number; aPolice?: boolean;
  couleurDePuce?: number; aCouleur?: boolean;
  tailleDePuce?: number; aTaille?: boolean;
  signe?: number;
  numéro?: number; début?: number; aNuméro?: boolean;
  alignement?: number; ligne?: number; avant?: number; après?: number; marge?: number; retrait?: number; tabulation?: number; droiteÀGauche?: boolean;
  // lettres
  gras?: boolean; italique?: boolean; souligné?: boolean;
  police?: number; policeDeSigne?: number; taille?: number; couleur?: number; hauteur?: number;
  /** Rang dans la table des numérotations ajoutée par PowerPoint 2000. */
  rang9?: number;
}

const garder = (r: Réglages): Réglages => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as Réglages;

/** Un curseur qui avance en lisant. */
class Curseur {
  constructor(readonly f: Flux, public i: number, readonly fin: number) {}
  get reste(): boolean { return this.i < this.fin; }
  u16(): number { const v = this.f.u16(this.i); this.i += 2; return v; }
  i16(): number { const v = this.f.i16(this.i); this.i += 2; return v; }
  u32(): number { const v = this.f.u32(this.i); this.i += 4; return v; }
  /** Saute une liste précédée de son nombre d'éléments. */
  sauterListe(pas: number): void { const n = this.u16(); this.i += n * pas; }
}

function paragraphe(c: Curseur): Réglages {
  const m = c.u32();
  const si = <T>(bit: number, lire: () => T): T | undefined => (m & bit ? lire() : undefined);
  const drapeaux = si(0xf, () => c.u16()) ?? 0;
  const oui = (bit: number): boolean | undefined => (m & bit ? !!(drapeaux & bit) : undefined);
  const r: Réglages = { puce: oui(1), aPolice: oui(2), aCouleur: oui(4), aTaille: oui(8) };
  r.signe = si(0x80, () => c.u16());
  r.policeDePuce = si(0x10, () => c.u16());
  r.tailleDePuce = si(0x40, () => c.i16());
  r.couleurDePuce = si(0x20, () => c.u32());
  r.alignement = si(0x800, () => c.u16());
  r.ligne = si(0x1000, () => c.i16());
  r.avant = si(0x2000, () => c.i16());
  r.après = si(0x4000, () => c.i16());
  r.marge = si(0x100, () => c.i16());
  r.retrait = si(0x400, () => c.i16());
  r.tabulation = si(0x8000, () => c.u16());
  si(0x100000, () => c.sauterListe(4));
  si(0x10000, () => c.u16());
  si(0xe0000, () => c.u16());
  r.droiteÀGauche = si(0x200000, () => c.u16() === 1);
  return garder(r);
}

function lettres(c: Curseur): Réglages {
  const m = c.u32();
  const si = <T>(bit: number, lire: () => T): T | undefined => (m & bit ? lire() : undefined);
  const style = si(0xffff, () => c.u16()) ?? 0;
  const r: Réglages = { gras: m & 1 ? !!(style & 1) : undefined, italique: m & 2 ? !!(style & 2) : undefined, souligné: m & 4 ? !!(style & 4) : undefined, rang9: m & 0x3c00 ? (style >> 10) & 15 : undefined };
  r.police = si(0x10000, () => c.u16());
  si(0x200000, () => c.u16());
  si(0x400000, () => c.u16());
  r.policeDeSigne = si(0x800000, () => c.u16());
  r.taille = si(0x20000, () => c.u16());
  r.couleur = si(0x40000, () => c.u32());
  r.hauteur = si(0x80000, () => c.i16());
  return garder(r);
}

export interface Tronçon { n: number; niveau: number; r: Réglages }

/** Les réglages d'un texte : une suite de tronçons pour les paragraphes, une autre pour les lettres. */
export function lireStyleDeTexte(f: Flux, b: Bloc | undefined, longueur: number): { paras: Tronçon[]; lettres: Tronçon[] } {
  const r = { paras: [] as Tronçon[], lettres: [] as Tronçon[] };
  if (!b) return r;
  const c = new Curseur(f, b.a, b.b);
  for (let vus = 0; vus < longueur + 1 && c.i + 10 <= c.fin;) { const n = c.u32(); const niveau = Math.min(4, c.u16()); r.paras.push({ n, niveau, r: paragraphe(c) }); vus += Math.max(1, n); }
  for (let vus = 0; vus < longueur + 1 && c.i + 8 <= c.fin;) { const n = c.u32(); r.lettres.push({ n, niveau: 0, r: lettres(c) }); vus += Math.max(1, n); }
  return r;
}

/** Les cinq niveaux d'une sorte de texte (titre, texte, notes…) dans un masque. */
export function lireNiveauxDeMasque(f: Flux, b: Bloc): Réglages[] {
  const c = new Curseur(f, b.a, b.b);
  const n = Math.min(9, c.u16());
  return Array.from({ length: n }, () => {
    if (!c.reste) return {};
    if (b.rang >= 5) c.u16();
    const p = paragraphe(c);
    return { ...p, ...lettres(c) };
  });
}
export const lireRéglagesSeuls = (f: Flux, b: Bloc | undefined, sorte: 'paragraphe' | 'lettres'): Réglages => (b ? (sorte === 'paragraphe' ? paragraphe : lettres)(new Curseur(f, b.a, b.b)) : {});

/** Les retraits propres à une zone de texte, niveau par niveau. */
export function lireRègle(f: Flux, b: Bloc | undefined): { marge?: number; retrait?: number; tabulation?: number }[] {
  if (!b) return [];
  const c = new Curseur(f, b.a, b.b);
  const m = c.u32();
  if (m & 2) c.u16();
  let tabulation = m & 1 ? c.u16() : undefined;
  if (m & 4) { const n = c.u16(); const premier = n ? c.u16() : 0; c.i += Math.max(0, n * 4 - 2); if (premier > 24 && !tabulation) tabulation = premier; }
  return Array.from({ length: 5 }, (_, i) => {
    const marge = m & (8 << i) ? c.i16() : undefined;
    const retrait = m & (0x100 << i) ? c.i16() : undefined;
    return { ...(marge !== undefined ? { marge } : {}), ...(retrait !== undefined ? { retrait } : {}), ...(tabulation ? { tabulation } : {}) };
  });
}

/** Les listes numérotées, rangées à part dans un bloc ajouté par PowerPoint 2000. */
export function lireStyle9(f: Flux, b: Bloc | undefined): Pick<Réglages, 'numéro' | 'début' | 'aNuméro'>[] {
  if (!b) return [];
  const c = new Curseur(f, b.a, b.b);
  const liste: Pick<Réglages, 'numéro' | 'début' | 'aNuméro'>[] = [];
  while (c.i + 8 <= c.fin && liste.length < 5000) {
    const m = c.u32();
    if (m & 0x800000) c.u16();
    const aNuméro = m & 0x2000000 ? c.u16() !== 0 : undefined;
    const [numéro, début] = m & 0x1000000 ? [c.u16(), c.u16()] : [undefined, undefined];
    liste.push(garder({ aNuméro, numéro, début }));
    if (c.u32() & 0x100000) c.u32();
    const s = c.u32();
    for (const [bit, taille] of [[1, 2], [2, 2], [4, 2], [0x40, 2], [0x20, 4]] as const) if (s & bit) c.i += taille;
    if (s & 0x200) c.i += 4 + c.f.u32(c.i) * 4;
  }
  return liste;
}

const NUMÉROS: Record<number, NumStyle> = { 0: 'alphaLcPeriod', 1: 'alphaUcPeriod', 2: 'arabicParenR', 3: 'arabicPeriod', 4: 'romanLcPeriod', 5: 'romanLcPeriod', 6: 'romanLcPeriod', 7: 'romanUcPeriod', 8: 'alphaLcParenR', 9: 'alphaLcParenR', 10: 'alphaUcParenR', 11: 'alphaUcParenR', 12: 'arabicParenR', 13: 'arabicPlain', 14: 'romanUcPeriod', 15: 'romanUcPeriod' };
const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Les réglages d'un .ppt dans notre modèle. */
export function enStyle(r: Réglages, police: (n: number | undefined) => string | undefined, couleur: (n: number) => Couleur | undefined): LevelStyle {
  const s: LevelStyle = {};
  const nom = police(r.police);
  if (nom) s.font = nom;
  if (r.taille) s.size = Math.max(1, Math.min(4000, r.taille));
  if (r.gras !== undefined) s.bold = r.gras;
  if (r.italique !== undefined) s.italic = r.italique;
  if (r.souligné !== undefined) s.underline = r.souligné;
  if (r.couleur !== undefined) s.color = couleur(r.couleur);
  if (r.hauteur) s.script = r.hauteur > 0 ? 'super' : 'sub';
  if (r.alignement !== undefined) s.align = (['left', 'center', 'right', 'justify', 'justify', 'justify', 'justify'] as const)[r.alignement] ?? 'left';
  if (r.ligne !== undefined) { if (r.ligne >= 0) s.line = r1(r.ligne) / 100 || 1; else s.lineExact = r1(-r.ligne / 8); }
  // Positif : un pourcentage de la ligne ; négatif : une hauteur fixe. C'est l'inverse de notre modèle.
  if (r.avant !== undefined) s.before = r.avant > 0 ? -r.avant : r1(-r.avant / 8);
  if (r.après !== undefined) s.after = r.après > 0 ? -r.après : r1(-r.après / 8);
  if (r.marge !== undefined) s.margin = r1(r.marge / 6);
  if (r.retrait !== undefined || r.marge !== undefined) s.indent = r1(((r.retrait ?? 0) - (r.marge ?? 0)) / 6);
  if (r.droiteÀGauche) s.rtl = true;
  if (r.tabulation && r.tabulation >= 24 && r.tabulation !== 576) s.tab = r1(r.tabulation / 6);
  if (r.puce) {
    const taille = r.aTaille !== false && r.tailleDePuce && r.tailleDePuce >= 25 && r.tailleDePuce !== 100 ? { size: Math.min(400, r.tailleDePuce) } : {};
    const teinte = r.aCouleur && r.couleurDePuce !== undefined ? couleur(r.couleurDePuce) : undefined;
    const suite = { ...taille, ...(teinte ? { color: teinte } : {}) };
    if (r.aNuméro && r.numéro !== undefined) s.bullet = { num: NUMÉROS[r.numéro] ?? 'arabicPeriod', ...suite };
    else {
      const p = r.aPolice ? police(r.policeDePuce) : undefined;
      const code = r.signe ?? 0x2022;
      const vrai = p && /^(symbol|wingdings|monotype sorts|(itc )?zapf ?dingbats)/i.test(p) ? (/^symbol/i.test(p) ? symbole(p, code) : puceLisible(String.fromCharCode(code < 0x100 ? 0xf000 + code : code), p)) : puceLisible(String.fromCharCode(code));
      s.bullet = { char: vrai || '•', ...suite };
    }
  }
  return s;
}

