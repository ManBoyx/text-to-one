import { mixer, toHex, toRgb } from '../../shared/themes';
import { depuisTsl, mixerLumière, versTsl } from '../ooxml/couleurs';

/**
 * Une couleur de présentation tient dans une chaîne : « #rrggbb » ou un nom du thème (« accent1 », « tx1 »…), suivi au
 * besoin d'une nuance (« accent1:40 » : 40 % plus clair, « accent1:-25 » : 25 % plus foncé) et d'une opacité (« /50 » : 50 %).
 * Avec « ~ » au lieu de « : », la nuance est mélangée à du blanc ou du noir : c'est celle des styles d'Office.
 */
export type Couleur = string;

export const CLÉS_DE_COULEUR = ['tx1', 'bg1', 'tx2', 'bg2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'] as const;
export type CléDeCouleur = (typeof CLÉS_DE_COULEUR)[number];

export const NOMS_DE_COULEUR: Record<CléDeCouleur, string> = {
  tx1: 'Texte', bg1: 'Fond', tx2: 'Texte secondaire', bg2: 'Fond secondaire', accent1: 'Accent 1', accent2: 'Accent 2', accent3: 'Accent 3', accent4: 'Accent 4', accent5: 'Accent 5', accent6: 'Accent 6', hlink: 'Lien', folHlink: 'Lien visité',
};

export interface Thème {
  id: string;
  name: string;
  colors: Record<CléDeCouleur, string>;
  titleFont: string;
  bodyFont: string;
}

const FORME = /^(#[0-9a-f]{6}|tx1|bg1|tx2|bg2|accent[1-6]|hlink|folHlink)(?:([:~])(-?\d{1,2}))?(?:\/(\d{1,3}))?$/i;

export const couleurValide = (c: unknown): c is Couleur => typeof c === 'string' && FORME.test(c);
export const nettoyerCouleur = (c: unknown): Couleur | null => (couleurValide(c) ? (c.startsWith('#') ? c.toLowerCase() : c) : null);

export interface CouleurLue {
  base: string;
  /** De -99 (plus foncé) à 99 (plus clair). */
  nuance: number;
  mélange?: boolean;
  /** De 0 à 100. */
  opacité: number;
}
export function lireCouleur(c: Couleur): CouleurLue {
  const m = FORME.exec(c);
  return m ? { base: m[1], nuance: Number(m[3] ?? 0), mélange: m[2] === '~', opacité: Math.min(100, Number(m[4] ?? 100)) } : { base: '#000000', nuance: 0, opacité: 100 };
}
export const écrireCouleur = ({ base, nuance, mélange, opacité }: CouleurLue): Couleur => `${base}${nuance ? `${mélange ? '~' : ':'}${Math.round(nuance)}` : ''}${opacité < 100 ? `/${Math.max(0, Math.round(opacité))}` : ''}`;

export const avecOpacité = (c: Couleur, opacité: number): Couleur => écrireCouleur({ ...lireCouleur(c), opacité });

/** La même teinte, plus claire ou plus foncée, comme les variantes de la palette d'Office. */
export function nuancer(hex: string, nuance: number, mélange = false): string {
  if (!nuance) return hex;
  if (mélange) return mixerLumière(nuance > 0 ? 1 : 0, hex, 1 - Math.abs(nuance) / 100);
  const [t, s, l] = versTsl(toRgb(hex));
  const n = nuance / 100;
  return toHex(depuisTsl([t, s, n > 0 ? l * (1 - n) + n : l * (1 + n)]));
}

const calculées = new WeakMap<Thème, Map<string, { hex: string; alpha: number }>>();
export function résoudre(c: Couleur, thème: Thème): { hex: string; alpha: number } {
  let mémoire = calculées.get(thème);
  if (!mémoire) calculées.set(thème, (mémoire = new Map()));
  let r = mémoire.get(c);
  if (!r) {
    const { base, nuance, mélange, opacité } = lireCouleur(c);
    r = { hex: nuancer((base.startsWith('#') ? base : (thème.colors[base as CléDeCouleur] ?? '#000000')).toLowerCase(), nuance, mélange), alpha: opacité / 100 };
    mémoire.set(c, r);
  }
  return r;
}
export const enHex = (c: Couleur, thème: Thème): string => résoudre(c, thème).hex;
export function enCss(c: Couleur, thème: Thème): string {
  const { hex, alpha } = résoudre(c, thème);
  return alpha >= 1 ? hex : `rgba(${toRgb(hex).join(', ')}, ${alpha})`;
}
/** Éclaircit (ton positif) ou assombrit le fond d'une face d'une forme en relief. */
export const teinter = (hex: string, ton: number): string => (ton > 0 ? mixer(hex, '#ffffff', ton) : mixer(hex, '#000000', -ton));
