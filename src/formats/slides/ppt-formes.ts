import type { Trait } from '../../shared/formes';
import { lireListe, P, type Propriétés } from './ppt-binaire';

/** Les formes d'avant 2007 portent un numéro : voici leur nom d'aujourd'hui. */
const NOMS: Record<number, string> = {
  1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5', 13: 'rightArrow', 14: 'rightArrow', 15: 'homePlate', 16: 'cube', 17: 'wedgeRoundRectCallout', 18: 'star16', 19: 'arc', 20: 'line', 21: 'plaque', 22: 'can', 23: 'donut',
  32: 'straightConnector1', 33: 'bentConnector2', 34: 'bentConnector3', 35: 'bentConnector4', 36: 'bentConnector5', 37: 'curvedConnector2', 38: 'curvedConnector3', 39: 'curvedConnector4', 40: 'curvedConnector5',
  41: 'callout1', 42: 'callout2', 43: 'callout3', 44: 'accentCallout1', 45: 'accentCallout2', 46: 'accentCallout3', 47: 'borderCallout1', 48: 'borderCallout2', 49: 'borderCallout3', 50: 'accentBorderCallout1', 51: 'accentBorderCallout2', 52: 'accentBorderCallout3',
  53: 'ribbon', 54: 'ribbon2', 55: 'chevron', 56: 'pentagon', 57: 'noSmoking', 58: 'star8', 59: 'star16', 60: 'star32', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 64: 'wave', 65: 'foldedCorner', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow', 70: 'upDownArrow', 71: 'irregularSeal1', 72: 'irregularSeal2', 73: 'lightningBolt', 74: 'heart', 75: 'rect', 76: 'quadArrow',
  77: 'leftArrowCallout', 78: 'rightArrowCallout', 79: 'upArrowCallout', 80: 'downArrowCallout', 81: 'leftRightArrowCallout', 82: 'upDownArrowCallout', 83: 'quadArrowCallout', 84: 'bevel', 85: 'leftBracket', 86: 'rightBracket', 87: 'leftBrace', 88: 'rightBrace', 89: 'leftUpArrow', 90: 'bentUpArrow', 91: 'bentArrow', 92: 'star24', 93: 'stripedRightArrow', 94: 'notchedRightArrow', 95: 'blockArc', 96: 'smileyFace', 97: 'verticalScroll', 98: 'horizontalScroll', 99: 'circularArrow', 100: 'circularArrow', 101: 'uturnArrow', 102: 'curvedRightArrow', 103: 'curvedLeftArrow', 104: 'curvedUpArrow', 105: 'curvedDownArrow', 106: 'cloudCallout', 107: 'ellipseRibbon', 108: 'ellipseRibbon2',
  109: 'flowChartProcess', 110: 'flowChartDecision', 111: 'flowChartInputOutput', 112: 'flowChartPredefinedProcess', 113: 'flowChartInternalStorage', 114: 'flowChartDocument', 115: 'flowChartMultidocument', 116: 'flowChartTerminator', 117: 'flowChartPreparation', 118: 'flowChartManualInput', 119: 'flowChartManualOperation', 120: 'flowChartConnector', 121: 'flowChartPunchedCard', 122: 'flowChartPunchedTape', 123: 'flowChartSummingJunction', 124: 'flowChartOr', 125: 'flowChartCollate', 126: 'flowChartSort', 127: 'flowChartExtract', 128: 'flowChartMerge', 129: 'flowChartOfflineStorage', 130: 'flowChartOnlineStorage', 131: 'flowChartMagneticTape', 132: 'flowChartMagneticDisk', 133: 'flowChartMagneticDrum', 134: 'flowChartDisplay', 135: 'flowChartDelay',
  176: 'flowChartAlternateProcess', 177: 'flowChartOffpageConnector', 178: 'callout1', 179: 'accentCallout1', 180: 'borderCallout1', 181: 'accentBorderCallout1', 182: 'leftRightUpArrow', 183: 'sun', 184: 'moon', 185: 'bracketPair', 186: 'bracePair', 187: 'star4', 188: 'doubleWave',
  189: 'actionButtonBlank', 190: 'actionButtonHome', 191: 'actionButtonHelp', 192: 'actionButtonInformation', 193: 'actionButtonForwardNext', 194: 'actionButtonBackPrevious', 195: 'actionButtonEnd', 196: 'actionButtonBeginning', 197: 'actionButtonReturn', 198: 'actionButtonDocument', 199: 'actionButtonSound', 200: 'actionButtonMovie', 202: 'rect',
};
export const nomDeForme = (n: number): string | undefined => NOMS[n];
/** Les textes décoratifs (« WordArt »). */
export const estMotArt = (n: number): boolean => (n >= 24 && n <= 31) || (n >= 136 && n <= 175);

const C = 21600;
/**
 * Les proportions d'une forme. Autrefois elles étaient comptées sur une grille de 21 600 de côté ; aujourd'hui en cent millièmes
 * de la largeur, de la hauteur ou du plus petit côté. Une forme qu'on ne sait pas convertir garde ses proportions ordinaires.
 */
export function convertirRéglages(forme: string, brut: (number | undefined)[], w: number, h: number): number[] | undefined {
  if (brut.every((v) => v === undefined)) return undefined;
  const s = Math.max(1e-6, Math.min(w, h));
  const v = (i: number, d: number): number => brut[i] ?? d;
  const f = (x: number): number => Math.round((x / C) * 100000);
  const parL = (x: number): number => Math.round((x / C) * (w / s) * 100000);
  const parH = (x: number): number => Math.round((x / C) * (h / s) * 100000);
  switch (forme) {
    case 'roundRect': case 'octagon': case 'plus': case 'plaque': case 'bevel': case 'triangle': case 'bracketPair': return [f(v(0, 3600))];
    case 'cube': return [f(v(0, 5400))];
    case 'bracePair': return [f(v(0, 1800))];
    case 'donut': case 'noSmoking': return [f(v(0, 5400))];
    case 'can': return [parH(v(0, 5400))];
    case 'foldedCorner': return [Math.round((C - v(0, 18900)) / C * 100000)];
    case 'parallelogram': return [parL(v(0, 5400))];
    case 'trapezoid': return [parL(v(0, 5400))];
    case 'hexagon': return [parL(v(0, 5400)), 115470];
    case 'moon': return [f(v(0, 10800))];
    case 'sun': return [f(v(0, 5400))];
    case 'smileyFace': return [Math.round(((v(0, 17520) - 16515) / C) * 100000)];
    case 'star4': case 'star8': case 'star16': case 'star24': case 'star32': return [Math.round(((10800 - v(0, 5400)) / C) * 100000)];
    case 'homePlate': case 'chevron': return [parL(C - v(0, 16200))];
    case 'rightArrow': case 'notchedRightArrow': case 'stripedRightArrow': return [f(2 * (10800 - v(1, 5400))), parL(C - v(0, 16200))];
    case 'leftArrow': return [f(2 * (10800 - v(1, 5400))), parL(v(0, 5400))];
    case 'downArrow': return [f(2 * (10800 - v(1, 5400))), parH(C - v(0, 16200))];
    case 'upArrow': return [f(2 * (10800 - v(1, 5400))), parH(v(0, 5400))];
    case 'leftRightArrow': return [f(2 * (10800 - v(1, 5400))), parL(v(0, 4320))];
    case 'upDownArrow': return [f(2 * (10800 - v(0, 5400))), parH(v(1, 4320))];
    case 'wedgeRectCallout': case 'wedgeEllipseCallout': case 'cloudCallout': return [f(v(0, 1350) - 10800), f(v(1, 25920) - 10800)];
    case 'wedgeRoundRectCallout': return [f(v(0, 1350) - 10800), f(v(1, 25920) - 10800), 16667];
    case 'leftBrace': return [parH(v(0, 1800)), f(v(1, 10800))];
    case 'rightBrace': return [parH(v(0, 1800)), f(v(1, 10800))];
    case 'leftBracket': case 'rightBracket': return [parH(v(0, 1800))];
    case 'bentConnector3': case 'curvedConnector3': return [f(v(0, 10800))];
    case 'bentConnector4': case 'curvedConnector4': return [f(v(0, 10800)), f(v(1, 10800))];
    case 'bentConnector5': case 'curvedConnector5': return [f(v(0, 10800)), f(v(1, 10800)), f(v(2, 10800))];
    // Les légendes donnaient x avant y, en partant du bout de la flèche.
    case 'callout1': case 'accentCallout1': case 'borderCallout1': case 'accentBorderCallout1': return [f(v(3, 4050)), f(v(2, -1800)), f(v(1, 24300)), f(v(0, -8280))];
    case 'callout2': case 'accentCallout2': case 'borderCallout2': case 'accentBorderCallout2': return [f(v(5, 4050)), f(v(4, -1800)), f(v(3, 4050)), f(v(2, -3600)), f(v(1, 24300)), f(v(0, -10080))];
    case 'callout3': case 'accentCallout3': case 'borderCallout3': case 'accentBorderCallout3': return [f(v(7, 4050)), f(v(6, -1800)), f(v(5, 4050)), f(v(4, -3600)), f(v(3, 21600)), f(v(2, -3600)), f(v(1, 24400)), f(v(0, -1800))];
    // Un arc : deux angles, en 65 536es de degré, comptés dans le sens inverse.
    case 'arc': case 'blockArc': { const angle = (x: number): number => Math.round(((((x / 65536) % 360) + 360) % 360) * 60000); return forme === 'arc' ? [angle(v(0, -5898240)), angle(v(1, 0))] : [angle(v(0, 11796480)), (21600000 - angle(v(0, 11796480)) + 10800000) % 21600000, Math.round(((10800 - v(1, 5400)) / C) * 100000)]; }
    default: return undefined;
  }
}

const n2 = (n: number): number => Math.round(n * 100) / 100;

/** Un tracé libre : ses points et ses segments, mis à la taille w × h. */
export function lireTracéBinaire(p: Propriétés, w: number, h: number, genre = 0): Trait[] | undefined {
  const pts = lireListe(p.get(P.points)?.complexe, 2);
  if (pts.length < 2) return undefined;
  const [g, t] = [(p.get(P.gauche)?.v ?? 0) | 0, (p.get(P.haut)?.v ?? 0) | 0];
  const [d, b] = [(p.get(P.droite)?.v ?? C) | 0, (p.get(P.bas)?.v ?? C) | 0];
  const [kx, ky] = [w / (d - g || 1), h / (b - t || 1)];
  const x = (v: number[]): number => (v[0] - g) * kx;
  const y = (v: number[]): number => (v[1] - t) * ky;
  const pt = (v: number[]): string => `${n2(x(v))} ${n2(y(v))}`;
  const segments = lireListe(p.get(P.segments)?.complexe, 1, false).map((s) => s[0]);
  const parts: Trait[] = [];
  let [s, i, fond, trait] = ['', 0, true, true];
  const finir = (): void => { if (/[LC]/.test(s)) parts.push({ d: s, ...(fond ? {} : { fond: false }), ...(trait ? {} : { trait: false }) }); [s, fond, trait] = ['', true, true]; };
  /** Un arc d'ellipse, en courbes d'un huitième de tour au plus. */
  const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, relier: boolean): void => {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 4)));
    const pas = (a1 - a0) / n;
    const k = (4 / 3) * Math.tan(pas / 4);
    const P2 = (a: number): [number, number] => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
    const [x0, y0] = P2(a0);
    s += `${s && relier ? 'L' : 'M'}${n2(x0)} ${n2(y0)}`;
    for (let q = 0; q < n; q++) {
      const [u, z] = [a0 + q * pas, a0 + (q + 1) * pas];
      const [[ax, ay], [bx, by]] = [P2(u), P2(z)];
      s += `C${[ax - k * rx * Math.sin(u), ay + k * ry * Math.cos(u), bx + k * rx * Math.sin(z), by - k * ry * Math.cos(z), bx, by].map(n2).join(' ')}`;
    }
  };
  // Un arc tout fait : le cadre de son ellipse, ses deux bouts, puis les mêmes pour le secteur et le centre.
  if (!segments.length && genre === 19 && pts.length >= 9) {
    const [h1, h2, de, à] = pts;
    const [cx, cy, rx, ry] = [(x(h1) + x(h2)) / 2, (y(h1) + y(h2)) / 2, Math.abs(x(h2) - x(h1)) / 2 || 1, Math.abs(y(h2) - y(h1)) / 2 || 1];
    const angle = (v: number[]): number => Math.atan2((y(v) - cy) / ry, (x(v) - cx) / rx);
    let a1 = angle(à);
    while (a1 <= angle(de)) a1 += 2 * Math.PI;
    arc(cx, cy, rx, ry, angle(de), a1, false);
    return [{ d: `${s}L${pt(pts[8])}Z`, trait: false }, { d: s, fond: false }];
  }
  if (!segments.length) return [{ d: `M${pts.map(pt).join('L')}`, fond: false }];
  for (const seg of segments) {
    if (i > pts.length || s.length > 400000) break;
    const genre = seg >> 13;
    let n = seg & 0x1fff;
    if (genre === 2) { if (pts[i]) s += `M${pt(pts[i++])}`; }
    else if (genre === 0) { for (n ||= 1; n-- && pts[i];) s += `${s ? 'L' : 'M'}${pt(pts[i++])}`; }
    else if (genre === 1) { for (n ||= 1; n-- && pts[i + 2]; i += 3) { if (!s) s += `M${pt(pts[i])}`; s += `C${pt(pts[i])} ${pt(pts[i + 1])} ${pt(pts[i + 2])}`; } }
    else if (genre === 3) { if (s && !s.endsWith('Z')) s += 'Z'; }
    else if (genre === 4) finir();
    else if (genre === 5 || genre === 6) {
      const code = (seg >> 8) & 0x1f;
      const nb = seg & 0xff;
      if (code === 10) fond = false;
      else if (code === 11) trait = false;
      else if ((code === 1 || code === 2) && nb >= 3) {
        for (let q = 0; q + 3 <= nb && pts[i + 2]; q += 3, i += 3) {
          const [c, r, a] = [pts[i], pts[i + 1], pts[i + 2]];
          const [a0, da] = [(-a[0] / 65536) * (Math.PI / 180), (-a[1] / 65536) * (Math.PI / 180)];
          arc(x(c), y(c), Math.abs(r[0] * kx), Math.abs(r[1] * ky), a0, a0 + da, code === 1);
          if (Math.abs(da) > 6.28) s += 'Z';
        }
      } else if (code >= 3 && code <= 6 && nb >= 4) {
        for (let q = 0; q + 4 <= nb && pts[i + 3]; q += 4, i += 4) {
          const [h1, h2, de, à] = pts.slice(i, i + 4);
          const [cx, cy, rx, ry] = [(x(h1) + x(h2)) / 2, (y(h1) + y(h2)) / 2, Math.abs(x(h2) - x(h1)) / 2 || 1, Math.abs(y(h2) - y(h1)) / 2 || 1];
          const angle = (v: number[]): number => Math.atan2((y(v) - cy) / ry, (x(v) - cx) / rx);
          const horaire = code >= 5;
          const a0 = angle(de);
          let a1 = angle(à);
          if (horaire) while (a1 <= a0) a1 += 2 * Math.PI; else while (a1 >= a0) a1 -= 2 * Math.PI;
          arc(cx, cy, rx, ry, a0, a1, code === 3 || code === 5);
        }
      } else if (code === 7 || code === 8) {
        // Quarts d'ellipse : tangents d'abord à l'horizontale (7) ou à la verticale (8), en alternance.
        let horizontal = code === 7;
        for (let q = 0; q < nb && pts[i]; q++, i++) {
          const avant = pts[i - 1] ?? pts[i];
          const [x0, y0, x1, y1] = [x(avant), y(avant), x(pts[i]), y(pts[i])];
          const k = 0.5523;
          s += horizontal ? `C${[x0 + (x1 - x0) * k, y0, x1, y1 - (y1 - y0) * k, x1, y1].map(n2).join(' ')}` : `C${[x0, y0 + (y1 - y0) * k, x1 - (x1 - x0) * k, y1, x1, y1].map(n2).join(' ')}`;
          horizontal = !horizontal;
        }
      } else i += nb;
    }
  }
  finir();
  return parts.length ? parts.slice(0, 400) : undefined;
}
