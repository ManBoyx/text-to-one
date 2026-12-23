import { cadreDuTexte, estLigne, formeConnue, lireTracé, tracerForme } from './formes';

/** Une forme posée dans un document texte : une image SVG qui garde ses réglages, pour rester modifiable. */
export interface FormeDeTexte {
  id: string;
  /** Proportions (poignées de Word) ; celles d'origine si elles manquent. */
  adj?: number[];
  fond: string | null;
  trait: string | null;
  /** Épaisseur du trait, en pixels. */
  epaisseur: number;
  /** Pointes d'une ligne. */
  bouts?: 'debut' | 'fin' | 'deux';
  texte: string;
  encre: string;
  /** Taille du texte, en points. */
  taille: number;
}

export const FORME_NEUVE: FormeDeTexte = { id: 'rect', fond: '#e4e7ec', trait: '#2b313c', epaisseur: 1, texte: '', encre: '#1d2330', taille: 11 };
const COULEUR = /^#[0-9a-f]{6}$/i;

export function nettoyerForme(brut: unknown): FormeDeTexte | null {
  if (typeof brut !== 'object' || brut === null) return null;
  const f = brut as Partial<FormeDeTexte>;
  if (typeof f.id !== 'string' || !formeConnue(f.id)) return null;
  const nombre = (v: unknown, défaut: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : défaut);
  const teinte = (v: unknown): string | null => (typeof v === 'string' && COULEUR.test(v) ? v.toLowerCase() : null);
  const adj = Array.isArray(f.adj) ? f.adj.slice(0, 12).filter((x) => typeof x === 'number' && Number.isFinite(x)) : [];
  return {
    id: f.id, ...(adj.length ? { adj } : {}), fond: teinte(f.fond), trait: teinte(f.trait), epaisseur: nombre(f.epaisseur, 1, 0.25, 40), ...(estLigne(f.id) && ['debut', 'fin', 'deux'].includes(f.bouts ?? '') ? { bouts: f.bouts } : {}),
    texte: typeof f.texte === 'string' ? f.texte.slice(0, 1000) : '', encre: teinte(f.encre) ?? '#1d2330', taille: nombre(f.taille, 11, 4, 200),
  };
}

const n2 = (n: number): string => String(Math.round(n * 100) / 100 || 0);
const échapper = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** La place prise par le trait autour du tracé : son épaisseur, ou celle des pointes. */
const marge = (f: FormeDeTexte): number => (f.trait ? f.epaisseur * (f.bouts ? 5 : 1) : 0);

/** De combien le tracé dépasse de son cadre (la pointe d'une bulle), en fractions de ce cadre. */
function débord(f: FormeDeTexte, l: number, h: number): { g: number; h: number; l: number; b: number } {
  const [xs, ys] = [[0, l], [0, h]];
  for (const t of tracerForme(f.id, l, h, f.adj)) for (const [, v] of lireTracé(t.d)) for (let i = 0; i + 1 < v.length; i += 2) { xs.push(v[i]); ys.push(v[i + 1]); }
  const [g, d, haut, bas] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { g: -g / (l || 1), h: -haut / (h || 1), l: (d - g) / (l || 1), b: (bas - haut) / (h || 1) };
}

/** Le cadre de la forme dans une image de cette taille, pointes et épaisseur du trait comprises. */
export function cadreDeForme(f: FormeDeTexte, largeur: number, hauteur: number): { x: number; y: number; l: number; h: number } {
  const e = marge(f);
  // Moins d'un pixel de pente vient de l'arrondi : la ligne est droite.
  const plat = (v: number): number => (v < (estLigne(f.id) ? 1 : 0) ? 0 : v);
  const [l0, h0] = [plat(largeur - e), plat(hauteur - e)];
  const d = débord(f, l0, h0);
  const [l, h] = [d.l ? l0 / d.l : 0, d.b ? h0 / d.b : 0];
  return { x: l0 ? e / 2 + d.g * l : largeur / 2, y: h0 ? e / 2 + d.h * h : hauteur / 2, l, h };
}
/** L'inverse : la taille d'image qu'il faut pour que le cadre de la forme ait cette taille. */
export function tailleDeForme(f: FormeDeTexte, l: number, h: number): { width: number; height: number } {
  const e = marge(f);
  const d = débord(f, l, h);
  return { width: Math.max(1, Math.round(l * d.l + e)), height: Math.max(1, Math.round(h * d.b + e)) };
}

/** Coupe un texte en lignes, d'après la largeur moyenne des lettres. */
function lignes(texte: string, largeur: number, px: number): string[] {
  const place = Math.max(1, Math.floor(largeur / (px * 0.53)));
  return texte.split('\n').flatMap((ligne) => {
    const sortie: string[] = [];
    let courante = '';
    for (const mot of ligne.split(' ')) {
      if (courante && (courante + ' ' + mot).length > place) { sortie.push(courante); courante = mot; } else courante = courante ? `${courante} ${mot}` : mot;
    }
    return [...sortie, courante];
  });
}

/** La pointe pleine au bout d'une ligne, tournée dans le sens où la ligne arrive. */
function pointe(f: FormeDeTexte, d: string, fin: boolean): string {
  const pts = lireTracé(d).flatMap(([, v]) => Array.from({ length: v.length / 2 }, (_, i) => [v[2 * i], v[2 * i + 1]]));
  if (fin) pts.reverse();
  const [x, y] = pts[0] ?? [0, 0];
  const [x1, y1] = pts.find(([a, b]) => Math.hypot(a - x, b - y) > 0.5) ?? [x - 1, y];
  const r = Math.hypot(x - x1, y - y1) || 1;
  const [u, v, t] = [(x - x1) / r, (y - y1) / r, f.epaisseur * 5];
  return `<path d="M${n2(x)} ${n2(y)}L${n2(x - u * t - v * t * 0.45)} ${n2(y - v * t + u * t * 0.45)}L${n2(x - u * t + v * t * 0.45)} ${n2(y - v * t - u * t * 0.45)}Z" fill="${f.trait}"/>`;
}

export function dessinerForme(f: FormeDeTexte, largeur: number, hauteur: number): string {
  const c = cadreDeForme(f, largeur, hauteur);
  const traits = tracerForme(f.id, c.l, c.h, f.adj);
  const bouts = f.trait && f.bouts ? [f.bouts !== 'debut' ? pointe(f, traits[0].d, true) : '', f.bouts !== 'fin' ? pointe(f, traits[0].d, false) : ''].join('') : '';
  const parts = traits.map((t) => {
    const fond = t.fond === false || !f.fond || estLigne(f.id) ? 'none' : f.fond;
    const nuance = t.ton && f.fond ? `<path d="${t.d}" fill="${t.ton > 0 ? '#ffffff' : '#000000'}" fill-opacity="${n2(Math.abs(t.ton))}"/>` : '';
    const trait = f.trait && t.trait !== false ? ` stroke="${f.trait}" stroke-width="${n2(f.epaisseur)}" stroke-linejoin="round"` : '';
    return `<path d="${t.d}" fill="${fond}"${nuance ? '' : trait}/>${nuance ? nuance + (trait ? `<path d="${t.d}" fill="none"${trait}/>` : '') : ''}`;
  }).join('');
  let texte = '';
  if (f.texte.trim()) {
    const [g, h, d, b] = cadreDuTexte(f.id, c.l, c.h, f.adj);
    const px = (f.taille * 4) / 3;
    const l = lignes(f.texte.trim(), d - g - 12, px);
    const départ = (h + b) / 2 - ((l.length - 1) * px * 1.2) / 2 + px * 0.35;
    texte = `<text font-family="Arial, Helvetica, sans-serif" font-size="${n2(px)}" fill="${f.encre}" text-anchor="middle">${l.map((x, i) => `<tspan x="${n2((g + d) / 2)}" y="${n2(départ + i * px * 1.2)}">${échapper(x)}</tspan>`).join('')}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(largeur)}" height="${n2(hauteur)}" viewBox="0 0 ${n2(largeur)} ${n2(hauteur)}"><g transform="translate(${n2(c.x)} ${n2(c.y)})">${parts}${bouts}${texte}</g></svg>`;
}
