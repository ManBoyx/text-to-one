import { toHex, toRgb, type Rgb } from '../../shared/themes';
import { attr, attrNombre, enfants, premier } from '../xml';

/** Les couleurs et polices d'un thème Office : « dk1 », « lt1 », « accent1 »… → « #rrggbb ». */
export interface ThèmeOffice {
  couleurs: Record<string, string>;
  policeTitres?: string;
  policeTexte?: string;
}

export const THÈME_PAR_DÉFAUT: ThèmeOffice = {
  couleurs: { dk1: '#000000', lt1: '#ffffff', dk2: '#44546a', lt2: '#e7e6e6', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47', hlink: '#0563c1', folHlink: '#954f72' },
};

/** Dans une diapositive ou un document, « tx1 » ou « bg1 » passent par une table de correspondance (clrMap). */
export const CORRESPONDANCE: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };

const PRÉDÉFINIES: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080',
  darkRed: '#8b0000', darkGreen: '#006400', darkBlue: '#00008b', darkGray: '#a9a9a9', lightGray: '#d3d3d3', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', silver: '#c0c0c0', pink: '#ffc0cb', brown: '#a52a2a',
};

export function lireThème(racine: Element | null): ThèmeOffice {
  const schéma = premier(racine, 'themeElements', 'clrScheme');
  if (!schéma) return THÈME_PAR_DÉFAUT;
  const couleurs = { ...THÈME_PAR_DÉFAUT.couleurs };
  for (const c of enfants(schéma)) {
    const valeur = enfants(c)[0];
    const hex = attr(valeur, 'lastClr') ?? attr(valeur, 'val') ?? '';
    if (/^[0-9a-f]{6}$/i.test(hex)) couleurs[c.localName] = `#${hex.toLowerCase()}`;
  }
  const police = (nom: string) => attr(premier(racine, 'themeElements', 'fontScheme', nom, 'latin'), 'typeface') || undefined;
  return { couleurs, policeTitres: police('majorFont'), policeTexte: police('minorFont') };
}

export function versTsl([r, g, b]: Rgb): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const t = max === x ? (y - z) / d + (y < z ? 6 : 0) : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [t / 6, s, l];
}
export function depuisTsl([t, s, l]: [number, number, number]): Rgb {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const canal = (x: number) => {
    const y = (x + 1) % 1;
    if (y < 1 / 6) return p + (q - p) * 6 * y;
    if (y < 1 / 2) return q;
    if (y < 2 / 3) return p + (q - p) * (2 / 3 - y) * 6;
    return p;
  };
  return [canal(t + 1 / 3) * 255, canal(t) * 255, canal(t - 1 / 3) * 255];
}
const borner = (v: number): number => Math.max(0, Math.min(1, v));

/** « tint » et « shade » se calculent en lumière linéaire, comme dans Office : `part` est ce qui reste de la couleur. */
export function mixerLumière(cible: 0 | 1, hex: string, part: number): string {
  return toHex(toRgb(hex).map((c) => {
    const l = (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4) * part + cible * (1 - part);
    return 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
  }) as Rgb);
}

/**
 * Lit une couleur DrawingML : `parent` contient srgbClr, schemeClr, sysClr… avec ses nuances (lumMod, tint, alpha…).
 * `carte` remplace la correspondance tx1 → dk1 quand le masque en donne une autre ; `phClr` est la couleur du modèle de forme.
 */
export function couleurDrawingML(parent: Element | null | undefined, thème: ThèmeOffice, carte: Record<string, string> = CORRESPONDANCE, phClr?: string): { hex: string; alpha: number } | null {
  const e = enfants(parent).find((x) => /^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(x.localName));
  if (!e) return null;
  const val = attr(e, 'val') ?? '';
  let hex: string | undefined;
  if (e.localName === 'srgbClr') hex = /^[0-9a-f]{6}$/i.test(val) ? `#${val.toLowerCase()}` : undefined;
  else if (e.localName === 'sysClr') hex = `#${(attr(e, 'lastClr') ?? (val === 'window' ? 'ffffff' : '000000')).toLowerCase()}`;
  else if (e.localName === 'prstClr') hex = PRÉDÉFINIES[val] ?? '#808080';
  else if (e.localName === 'schemeClr') hex = val === 'phClr' ? phClr : thème.couleurs[carte[val] ?? CORRESPONDANCE[val] ?? val];
  else if (e.localName === 'scrgbClr') hex = toHex(['r', 'g', 'b'].map((c) => ((attrNombre(e, c) ?? 0) / 100000) * 255) as Rgb);
  else hex = toHex(depuisTsl([(attrNombre(e, 'hue') ?? 0) / 21600000, (attrNombre(e, 'sat') ?? 0) / 100000, (attrNombre(e, 'lum') ?? 0) / 100000]));
  if (!hex || !/^#[0-9a-f]{6}$/.test(hex)) return null;
  let alpha = 1;
  for (const m of enfants(e)) {
    const v = (attrNombre(m, 'val') ?? 0) / 100000;
    if (m.localName === 'alpha') alpha = borner(v);
    else if (m.localName === 'tint') hex = mixerLumière(1, hex, borner(v));
    else if (m.localName === 'shade') hex = mixerLumière(0, hex, borner(v));
    else if (/^(lum|sat|hue)(Mod|Off)$/.test(m.localName)) {
      const tsl = versTsl(toRgb(hex));
      const i = m.localName.startsWith('hue') ? 0 : m.localName.startsWith('sat') ? 1 : 2;
      tsl[i] = m.localName.endsWith('Mod') ? tsl[i] * v : tsl[i] + v;
      hex = toHex(depuisTsl([tsl[0], borner(tsl[1]), borner(tsl[2])]));
    }
  }
  return { hex, alpha };
}

/** L'ordre des couleurs de thème dans un classeur Excel (attribut « theme »), et la nuance « tint » qui les accompagne. */
const ORDRE_EXCEL = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
export const INDEXÉES = (
  '000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 800000 008000 000080 808000 800080 008080 c0c0c0 808080 ' +
  '9999ff 993366 ffffcc ccffff 660066 ff8080 0066cc ccccff 000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff 00ccff ccffff ccffcc ffff99 99ccff ff99cc cc99ff ffcc99 ' +
  '3366ff 33cccc 99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
).split(' ');

/** Une couleur d'Excel (rgb, theme + tint, indexed) ; undefined si elle est automatique. */
export function couleurExcel(e: Element | null | undefined, thème: ThèmeOffice): string | undefined {
  if (!e) return undefined;
  const rgb = attr(e, 'rgb');
  let hex: string | undefined;
  if (rgb && /^[0-9a-f]{6,8}$/i.test(rgb)) hex = `#${rgb.slice(-6).toLowerCase()}`;
  else if (attr(e, 'theme') !== null) hex = thème.couleurs[ORDRE_EXCEL[attrNombre(e, 'theme') ?? 0]];
  else if (attr(e, 'indexed') !== null) {
    const i = attrNombre(e, 'indexed') ?? 64;
    hex = INDEXÉES[i] ? `#${INDEXÉES[i]}` : undefined;
  }
  const nuance = attrNombre(e, 'tint') ?? 0;
  if (!hex || !nuance) return hex;
  const tsl = versTsl(toRgb(hex));
  tsl[2] = nuance < 0 ? tsl[2] * (1 + nuance) : tsl[2] * (1 - nuance) + nuance;
  return toHex(depuisTsl([tsl[0], tsl[1], borner(tsl[2])]));
}

export const hexOoxml = (couleur: string): string => couleur.replace('#', '').toUpperCase();
