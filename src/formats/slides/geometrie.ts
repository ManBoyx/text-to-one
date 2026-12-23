import { Crayon, nettoyerTracé, type Trait } from '../../shared/formes';
import { attr, attrNombre, enfants, premier } from '../xml';

/** Les tracés libres de PowerPoint (`custGeom`) : on calcule leurs formules et on ne garde que des points et des courbes. */

const DEGRÉ = 60000;
const RAD = Math.PI / 180;

/** Une des dix-sept opérations des « guides » de DrawingML. */
function opération(op: string, [x = 0, y = 0, z = 0]: number[]): number {
  const angle = (n: number): number => (n / DEGRÉ) * RAD;
  switch (op) {
    case '*/': return z ? (x * y) / z : 0;
    case '+-': return x + y - z;
    case '+/': return z ? (x + y) / z : 0;
    case '?:': return x > 0 ? y : z;
    case 'abs': return Math.abs(x);
    case 'at2': return (Math.atan2(y, x) / RAD) * DEGRÉ;
    case 'cat2': return x * Math.cos(Math.atan2(z, y));
    case 'sat2': return x * Math.sin(Math.atan2(z, y));
    case 'cos': return x * Math.cos(angle(y));
    case 'sin': return x * Math.sin(angle(y));
    case 'tan': return x * Math.tan(angle(y));
    case 'max': return Math.max(x, y);
    case 'min': return Math.min(x, y);
    case 'mod': return Math.hypot(x, y, z);
    case 'pin': return y < x ? x : y > z ? z : y;
    case 'sqrt': return Math.sqrt(Math.max(0, x));
    default: return x;
  }
}

/** Lit `a:custGeom` pour une forme de w × h (en EMU) ; renvoie ses tracés dans une boîte de la même taille, en pixels. */
export function lireTracéLibre(geom: Element, w: number, h: number): { w: number; h: number; parts: Trait[] } | undefined {
  const court = Math.min(w, h);
  const valeurs: Record<string, number> = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, ss: court, ls: Math.max(w, h), cd2: 180 * DEGRÉ, cd4: 90 * DEGRÉ, cd8: 45 * DEGRÉ, '3cd4': 270 * DEGRÉ, '3cd8': 135 * DEGRÉ, '5cd8': 225 * DEGRÉ, '7cd8': 315 * DEGRÉ };
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 32]) Object.assign(valeurs, { [`wd${n}`]: w / n, [`hd${n}`]: h / n, [`ssd${n}`]: court / n });
  const valeur = (s: string | null | undefined): number => (s ? (valeurs[s] ?? (Number.isFinite(Number(s)) ? Number(s) : 0)) : 0);
  for (const liste of ['avLst', 'gdLst']) for (const g of enfants(premier(geom, liste), 'gd')) {
    const [op, ...args] = (attr(g, 'fmla') ?? '').trim().split(/\s+/);
    valeurs[attr(g, 'name') ?? ''] = opération(op, args.map(valeur));
  }
  const parts: Trait[] = [];
  for (const p of enfants(premier(geom, 'pathLst'), 'path').slice(0, 200)) {
    const [pw, ph] = [attrNombre(p, 'w') || w, attrNombre(p, 'h') || h];
    const [sx, sy] = [w / pw / 9525, h / ph / 9525];
    const c = new Crayon();
    const pt = (e: Element): [number, number] => [valeur(attr(e, 'x')) * sx, valeur(attr(e, 'y')) * sy];
    for (const e of enfants(p)) {
      const pts = enfants(e, 'pt').flatMap(pt);
      if (e.localName === 'moveTo' && pts.length >= 2) c.m(pts[0], pts[1]);
      else if (e.localName === 'lnTo' && pts.length >= 2) c.l(pts[0], pts[1]);
      else if (e.localName === 'cubicBezTo' && pts.length >= 6) c.c(...(pts.slice(0, 6) as [number, number, number, number, number, number]));
      else if (e.localName === 'quadBezTo' && pts.length >= 4) c.q(...(pts.slice(0, 4) as [number, number, number, number]));
      else if (e.localName === 'arcTo') c.arc(valeur(attr(e, 'wR')) * sx, valeur(attr(e, 'hR')) * sy, valeur(attr(e, 'stAng')) / DEGRÉ, valeur(attr(e, 'swAng')) / DEGRÉ);
      else if (e.localName === 'close') c.z();
    }
    const d = nettoyerTracé(c.d);
    if (!d) continue;
    const fond = attr(p, 'fill');
    const ton = { lighten: 0.4, lightenLess: 0.2, darken: -0.4, darkenLess: -0.2 }[fond ?? ''];
    parts.push({ d, ...(fond === 'none' ? { fond: false } : {}), ...(attr(p, 'stroke') === '0' || attr(p, 'stroke') === 'false' ? { trait: false } : {}), ...(ton ? { ton } : {}) });
  }
  return parts.length ? { w: w / 9525, h: h / 9525, parts } : undefined;
}
