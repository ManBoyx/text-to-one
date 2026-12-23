import type { CléDeCouleur } from './couleurs';
import type { Anim, AnimEffect, Dash, Direction, SlideObject, TransitionType } from './model';

/** Ce que l'écriture et la lecture des .odp partagent : les noms d'OpenDocument et de LibreOffice pour nos réglages. */

export const COULEURS_ODF: Record<CléDeCouleur, string> = { tx1: 'dark1', bg1: 'light1', tx2: 'dark2', bg2: 'light2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hlink: 'hyperlink', folHlink: 'followed-hyperlink' };

/** Le rôle d'un cadre dans la page, et le genre d'emplacement qui lui correspond chez nous. */
export const RÔLES: Record<string, string> = { title: 'title', subtitle: 'subTitle', outline: 'obj', text: 'body', notes: 'body', graphic: 'pic', object: 'obj', chart: 'chart', table: 'tbl', 'date-time': 'dt', footer: 'ftr', 'page-number': 'sldNum' };
export const rôleDe = (type: string): string => ({ title: 'title', ctrTitle: 'title', vertTitle: 'title', subTitle: 'subtitle', dt: 'date-time', ftr: 'footer', sldNum: 'page-number', pic: 'graphic', chart: 'chart', tbl: 'table' })[type] ?? 'outline';

/**
 * Nos transitions, dans le sens du mouvement ; le dernier champ demande l'effet à l'envers.
 * « cut » est un fondu sans durée.
 */
export const TRANSITIONS_ODF: [TransitionType, Direction | undefined, string, string, boolean?][] = [
  ['fade', undefined, 'fade', 'crossfade'], ['cut', undefined, 'fade', 'crossfade'],
  ['push', 'l', 'pushWipe', 'fromRight'], ['push', 'r', 'pushWipe', 'fromLeft'], ['push', 'u', 'pushWipe', 'fromBottom'], ['push', 'd', 'pushWipe', 'fromTop'],
  ['wipe', 'r', 'barWipe', 'leftToRight'], ['wipe', 'l', 'barWipe', 'leftToRight', true], ['wipe', 'd', 'barWipe', 'topToBottom'], ['wipe', 'u', 'barWipe', 'topToBottom', true],
  ['uncover', 'l', 'slideWipe', 'fromRight', true], ['uncover', 'r', 'slideWipe', 'fromLeft', true], ['uncover', 'u', 'slideWipe', 'fromBottom', true], ['uncover', 'd', 'slideWipe', 'fromTop', true],
  ['cover', 'l', 'slideWipe', 'fromRight'], ['cover', 'r', 'slideWipe', 'fromLeft'], ['cover', 'u', 'slideWipe', 'fromBottom'], ['cover', 'd', 'slideWipe', 'fromTop'],
  ['split', undefined, 'barnDoorWipe', 'vertical'], ['dissolve', undefined, 'dissolve', 'default'], ['circle', undefined, 'ellipseWipe', 'circle'], ['blinds', undefined, 'blindsWipe', 'horizontal'], ['random', undefined, 'random', 'default'],
  ['zoom', undefined, 'zoom', 'rotateIn'], ['flip', undefined, 'miscShapeWipe', 'leftToRight'],
];

/** Les effets que LibreOffice sait rejouer et montrer dans son propre volet. */
export const EFFETS_ODF: [Anim['kind'], AnimEffect, string][] = [
  ['entr', 'appear', 'ooo-entrance-appear'], ['entr', 'fade', 'ooo-entrance-fade-in'], ['entr', 'fly', 'ooo-entrance-fly-in'], ['entr', 'float', 'ooo-entrance-ascend'], ['entr', 'wipe', 'ooo-entrance-wipe'], ['entr', 'zoom', 'ooo-entrance-zoom'],
  ['entr', 'split', 'ooo-entrance-split'], ['entr', 'bounce', 'ooo-entrance-bounce'], ['entr', 'spin', 'ooo-entrance-spin-in'],
  ['exit', 'appear', 'ooo-exit-disappear'], ['exit', 'fade', 'ooo-exit-fade-out'], ['exit', 'fly', 'ooo-exit-fly-out'], ['exit', 'float', 'ooo-exit-descend'], ['exit', 'wipe', 'ooo-exit-wipe'], ['exit', 'zoom', 'ooo-exit-zoom'],
  ['exit', 'split', 'ooo-exit-split'], ['exit', 'bounce', 'ooo-exit-bounce'], ['exit', 'spin', 'ooo-exit-spin-out'],
  ['emph', 'grow', 'ooo-emphasis-grow-and-shrink'], ['emph', 'spin', 'ooo-emphasis-spin'], ['emph', 'pulse', 'ooo-emphasis-flicker'], ['emph', 'teeter', 'ooo-emphasis-teeter'], ['emph', 'blink', 'ooo-emphasis-blink'], ['emph', 'color', 'ooo-emphasis-font-color'],
];
export const CÔTÉS_ODF: Record<Direction, string> = { l: 'from-left', r: 'from-right', u: 'from-top', d: 'from-bottom' };

/** Un tireté, en largeurs de trait : nombre de longs, leur longueur, nombre de courts, leur longueur, écart. */
export const TIRETÉS: Record<Exclude<Dash, 'solid'>, [number, number, number, number, number]> = { dot: [1, 1, 0, 0, 3], sysDot: [1, 1, 0, 0, 1], dash: [1, 4, 0, 0, 3], sysDash: [1, 3, 0, 0, 1], lgDash: [1, 8, 0, 0, 3], dashDot: [1, 4, 1, 1, 3], lgDashDot: [1, 8, 1, 1, 3], lgDashDotDot: [1, 8, 2, 1, 3] };

/** Les pointes de flèche, tournées vers le haut. */
export const POINTES: Record<string, { vue: string; d: string; largeur: number; centrée?: boolean }> = {
  triangle: { vue: '0 0 300 300', d: 'M150 0L300 300L0 300Z', largeur: 1 },
  arrow: { vue: '0 0 350 350', d: 'M175 0L350 293L293 350L212 208L212 350L137 350L137 208L56 350L0 293Z', largeur: 1.2 },
  stealth: { vue: '0 0 300 300', d: 'M150 0L300 300L150 200L0 300Z', largeur: 1 },
  diamond: { vue: '0 0 300 300', d: 'M150 0L300 150L150 300L0 150Z', largeur: 1, centrée: true },
  oval: { vue: '0 0 300 300', d: 'M150 0L225 21L279 75L300 150L279 225L225 279L150 300L75 279L21 225L0 150L21 75L75 21Z', largeur: 1, centrée: true },
};
export const TAILLES_DE_POINTE = { sm: 2, med: 3, lg: 5 };

/** Les pixels par pouce qu'annonce une image : LibreOffice compte les rognages dans sa taille d'impression. */
export function densité(octets: Uint8Array): [number, number] {
  const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  const sûre = (x: number, y: number): [number, number] => (x >= 20 && x <= 2400 && y >= 20 && y <= 2400 ? [x, y] : [96, 96]);
  if (octets[0] === 0x89 && octets[1] === 0x50) {
    for (let p = 8; p + 21 < octets.length;) {
      const type = String.fromCharCode(...octets.subarray(p + 4, p + 8));
      if (type === 'pHYs') return octets[p + 16] === 1 ? sûre(v.getUint32(p + 8) * 0.0254, v.getUint32(p + 12) * 0.0254) : [96, 96];
      if (type === 'IDAT') break;
      p += 12 + v.getUint32(p);
    }
  } else if (octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff && octets[3] === 0xe0 && octets.length > 18) {
    const k = octets[13] === 1 ? 1 : octets[13] === 2 ? 2.54 : 0;
    if (k) return sûre(v.getUint16(14) * k, v.getUint16(16) * k);
  }
  return [96, 96];
}

// ---------- Placement ----------

/** Un groupe OpenDocument ne tourne pas : chaque objet porte sa place définitive dans la page. */
export interface Placement { cx: number; cy: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean }
export function placement(o: Pick<SlideObject, 'x' | 'y' | 'w' | 'h' | 'rot' | 'flipH' | 'flipV'>, groupe?: Placement): Placement {
  const p: Placement = { cx: o.x + o.w / 2, cy: o.y + o.h / 2, w: o.w, h: o.h, rot: o.rot ?? 0, flipH: !!o.flipH, flipV: !!o.flipV };
  if (!groupe) return p;
  [p.cx, p.cy] = versLaPage(groupe, p.cx, p.cy);
  // Un retournement inverse le sens de la rotation de ce qu'il contient.
  if (groupe.flipH !== groupe.flipV) p.rot = -p.rot;
  p.rot = (((p.rot + groupe.rot) % 360) + 360) % 360;
  p.flipH = p.flipH !== groupe.flipH;
  p.flipV = p.flipV !== groupe.flipV;
  return p;
}
/** Un point de l'objet, compté depuis son coin, ramené dans la page. */
export function versLaPage(p: Placement, x: number, y: number): [number, number] {
  const [dx, dy] = [(x - p.w / 2) * (p.flipH ? -1 : 1), (y - p.h / 2) * (p.flipV ? -1 : 1)];
  const a = (p.rot * Math.PI) / 180;
  return [p.cx + dx * Math.cos(a) - dy * Math.sin(a), p.cy + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** L'angle d'un dégradé qui ne suit pas le retournement de sa forme. */
export const retourner = (angle: number, flipH: boolean, flipV: boolean): number => {
  const a = flipH ? 180 - angle : angle;
  return (((flipV ? -a : a) % 360) + 360) % 360;
};
