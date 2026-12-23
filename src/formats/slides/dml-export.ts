import { formeDe, lireTracé } from '../../shared/formes';
import { échapper } from '../xml';
import { lireCouleur, type Couleur } from './couleurs';
import type { Bullet, Fill, LevelStyle, LineEnd, Paragraph, ParaStyle, Run, RunStyle, ShapeObject, SlideObject, Stroke, TextBody, TextLayout } from './model';

/** Écriture des morceaux de DrawingML : couleurs, fonds, traits, textes, formes. */

export const emu = (px: number): number => Math.round(px * 9525);
const pour = (v: number): number => Math.round(v * 1000);

export interface Écriture {
  /** Relie une image à la partie en cours d'écriture et renvoie sa relation. */
  image: (src: string) => { id: string; svg?: string } | null;
  lien: (adresse: string) => string | null;
}

export function couleur(c: Couleur, opacité = 1): string {
  const { base, nuance, mélange, opacité: o } = lireCouleur(c);
  const alpha = Math.round(o * opacité);
  const mods = (mélange && nuance ? (nuance > 0 ? `<a:tint val="${pour(100 - nuance)}"/>` : `<a:shade val="${pour(100 + nuance)}"/>`) : nuance > 0 ? `<a:lumMod val="${pour(100 - nuance)}"/><a:lumOff val="${pour(nuance)}"/>` : nuance < 0 ? `<a:lumMod val="${pour(100 + nuance)}"/>` : '') + (alpha < 100 ? `<a:alpha val="${pour(alpha)}"/>` : '');
  return base.startsWith('#') ? `<a:srgbClr val="${base.slice(1).toUpperCase()}">${mods}</a:srgbClr>` : `<a:schemeClr val="${base}">${mods}</a:schemeClr>`;
}
export const plein = (c: Couleur, opacité = 1): string => `<a:solidFill>${couleur(c, opacité)}</a:solidFill>`;

const EXT_SVG = (id: string): string => `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${id}"/></a:ext></a:extLst>`;
export const blip = (i: { id: string; svg?: string }, effets = ''): string => `<a:blip r:embed="${i.id}">${effets}${i.svg ? EXT_SVG(i.svg) : ''}</a:blip>`;

export function fond(f: Fill, e: Écriture, opacité = 1, balise = 'a'): string {
  if (!f) return '<a:noFill/>';
  if (typeof f === 'string') return plein(f, opacité);
  if (f.type === 'gradient') return `<a:gradFill rotWithShape="1"><a:gsLst>${[...f.stops].sort((a, b) => a.pos - b.pos).map((s) => `<a:gs pos="${pour(s.pos)}">${couleur(s.color, opacité)}</a:gs>`).join('')}</a:gsLst>${f.radial ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round((((f.angle % 360) + 360) % 360) * 60000)}" scaled="0"/>`}</a:gradFill>`;
  const i = e.image(f.src);
  if (!i) return '<a:noFill/>';
  const alpha = (f.opacity ?? 1) * opacité;
  return `<${balise}:blipFill dpi="0" rotWithShape="1">${blip(i, alpha < 1 ? `<a:alphaModFix amt="${pour(alpha * 100)}"/>` : '')}<a:srcRect/>${f.tile ? '<a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/>' : '<a:stretch><a:fillRect/></a:stretch>'}</${balise}:blipFill>`;
}

const bout = (nom: string, b: LineEnd | undefined): string => (b ? `<a:${nom} type="${b.type}" w="${b.size ?? 'med'}" len="${b.size ?? 'med'}"/>` : '');
export function trait(s: Stroke | null | undefined, balise = 'ln', opacité = 1): string {
  if (!s || s.width <= 0) return `<a:${balise}${balise === 'ln' ? '' : ' w="0"'}><a:noFill/></a:${balise}>`;
  return `<a:${balise} w="${emu(s.width)}"${s.double ? ' cmpd="dbl"' : ''}>${plein(s.color, opacité)}${s.dash && s.dash !== 'solid' ? `<a:prstDash val="${s.dash}"/>` : ''}${bout('headEnd', s.head)}${bout('tailEnd', s.tail)}</a:${balise}>`;
}

export function effets(o: Pick<SlideObject, 'shadow' | 'glow' | 'reflection'>): string {
  const liste = (o.glow ? `<a:glow rad="${emu(o.glow.size)}">${couleur(o.glow.color)}</a:glow>` : '') +
    (o.shadow ? `<a:outerShdw blurRad="${emu(o.shadow.blur)}" dist="${emu(o.shadow.distance)}" dir="${Math.round((((o.shadow.angle % 360) + 360) % 360) * 60000)}" algn="ctr" rotWithShape="0">${couleur(o.shadow.color)}</a:outerShdw>` : '') +
    (o.reflection ? '<a:reflection blurRad="6350" stA="50000" endA="300" endPos="35000" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/>' : '');
  return liste ? `<a:effectLst>${liste}</a:effectLst>` : '';
}

export const xfrm = (o: Pick<SlideObject, 'x' | 'y' | 'w' | 'h' | 'rot' | 'flipH' | 'flipV'>, balise = 'a:xfrm', groupe = ''): string =>
  `<${balise}${o.rot ? ` rot="${Math.round(o.rot * 60000)}"` : ''}${o.flipH ? ' flipH="1"' : ''}${o.flipV ? ' flipV="1"' : ''}><a:off x="${emu(o.x)}" y="${emu(o.y)}"/><a:ext cx="${emu(o.w)}" cy="${emu(o.h)}"/>${groupe}</${balise}>`;

export function géométrie(o: Pick<ShapeObject, 'shape' | 'adj' | 'path'>): string {
  if (o.path) {
    const [W, H] = [emu(o.path.w), emu(o.path.h)];
    const tracés = o.path.parts.map((p) => {
      const pts = (v: number[]): string => { let s = ''; for (let i = 0; i + 1 < v.length; i += 2) s += `<a:pt x="${emu(v[i])}" y="${emu(v[i + 1])}"/>`; return s; };
      const corps = lireTracé(p.d).map(([c, v]) => (c === 'M' ? `<a:moveTo>${pts(v)}</a:moveTo>` : c === 'L' ? `<a:lnTo>${pts(v)}</a:lnTo>` : c === 'C' ? `<a:cubicBezTo>${pts(v)}</a:cubicBezTo>` : '<a:close/>')).join('');
      const remplir = p.fond === false ? ' fill="none"' : p.ton ? ` fill="${p.ton > 0 ? (p.ton > 0.3 ? 'lighten' : 'lightenLess') : p.ton < -0.3 ? 'darken' : 'darkenLess'}"` : '';
      return `<a:path w="${W}" h="${H}"${remplir}${p.trait === false ? ' stroke="0"' : ''}>${corps}</a:path>`;
    }).join('');
    return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${tracés}</a:pathLst></a:custGeom>`;
  }
  const f = formeDe(o.shape);
  const adj = f.id === o.shape && o.adj ? o.adj.slice(0, f.adj.length).map((v, i) => `<a:gd name="${f.adj.length === 1 ? 'adj' : `adj${i + 1}`}" fmla="val ${Math.round(v)}"/>`).join('') : '';
  return `<a:prstGeom prst="${f.id}"><a:avLst>${adj}</a:avLst></a:prstGeom>`;
}

// ---------- Texte ----------

const police = (f: string | undefined): string => (f ? (f === '+titre' ? '+mj-lt' : f === '+texte' ? '+mn-lt' : f) : '');
export function propriétésDeMorceau(balise: string, r: RunStyle, e: Écriture, langue = true): string {
  const a = [langue ? ' lang="fr-FR"' : '', r.size ? ` sz="${Math.round(Math.max(1, Math.min(4000, r.size)) * 100)}"` : '', r.bold === undefined ? '' : ` b="${r.bold ? 1 : 0}"`, r.italic === undefined ? '' : ` i="${r.italic ? 1 : 0}"`, r.underline === undefined ? '' : ` u="${r.underline ? 'sng' : 'none'}"`, r.strike === undefined ? '' : ` strike="${r.strike ? 'sngStrike' : 'noStrike'}"`, r.caps ? ` cap="${r.caps}"` : '', r.spacing ? ` spc="${Math.round(r.spacing * 100)}"` : '', r.script ? ` baseline="${r.script === 'super' ? 30000 : -25000}"` : ''].join('');
  const p = police(r.font);
  const enfants = (r.color ? plein(r.color) : '') + (r.highlight ? `<a:highlight>${couleur(r.highlight)}</a:highlight>` : '') + (p ? (p.startsWith('+') ? `<a:latin typeface="${p}"/><a:ea typeface="${p.replace('lt', 'ea')}"/><a:cs typeface="${p.replace('lt', 'cs')}"/>` : `<a:latin typeface="${échapper(p)}"/><a:cs typeface="${échapper(p)}"/>`) : '') + (r.link ? (e.lien(r.link) ?? '') : '');
  return `<a:${balise}${a}${enfants ? `>${enfants}</a:${balise}>` : '/>'}`;
}
function puce(b: Bullet | null | undefined): string {
  if (b === undefined) return '';
  if (!b) return '<a:buNone/>';
  return (b.color ? `<a:buClr>${couleur(b.color)}</a:buClr>` : '') + (b.size ? `<a:buSzPct val="${pour(Math.max(25, Math.min(400, b.size)))}"/>` : '') + (b.font ? `<a:buFont typeface="${échapper(police(b.font))}"/>` : b.char ? '<a:buFont typeface="Arial"/>' : '') + (b.num ? `<a:buAutoNum type="${b.num}"${b.start && b.start > 1 ? ` startAt="${Math.round(b.start)}"` : ''}/>` : `<a:buChar char="${échapper(b.char ?? '•')}"/>`);
}
const ALIGNEMENT = { left: 'l', center: 'ctr', right: 'r', justify: 'just' };
function propriétésDeParagraphe(balise: string, p: ParaStyle, level = 0, suite = ''): string {
  const a = [p.margin === undefined ? '' : ` marL="${emu(p.margin)}"`, level ? ` lvl="${level}"` : '', p.indent === undefined ? '' : ` indent="${emu(p.indent)}"`, p.align ? ` algn="${ALIGNEMENT[p.align]}"` : '', p.rtl ? ' rtl="1"' : '', p.tab ? ` defTabSz="${emu(p.tab)}"` : ''].join('');
  const points = (nom: string, v: number | undefined): string => (v === undefined ? '' : v < 0 ? `<a:${nom}><a:spcPct val="${pour(-v)}"/></a:${nom}>` : `<a:${nom}><a:spcPts val="${Math.round(v * 100)}"/></a:${nom}>`);
  const c = (p.lineExact ? points('lnSpc', p.lineExact) : p.line ? `<a:lnSpc><a:spcPct val="${pour(p.line * 100)}"/></a:lnSpc>` : '') + points('spcBef', p.before) + points('spcAft', p.after) + puce(p.bullet) + suite;
  return a || c ? `<a:${balise}${a}${c ? `>${c}</a:${balise}>` : '/>'}` : '';
}
export const niveau = (n: LevelStyle, i: number, e: Écriture): string => propriétésDeParagraphe(`lvl${i + 1}pPr`, n, 0, propriétésDeMorceau('defRPr', n, e, false)) || `<a:lvl${i + 1}pPr/>`;
export const niveaux = (l: LevelStyle[] | undefined, e: Écriture): string => (l ?? []).slice(0, 9).map((n, i) => niveau(n, i, e)).join('');

export function mise(m: TextLayout & { scale?: number }, complet = false): string {
  const inset = m.inset ?? (complet ? [9.6, 4.8, 9.6, 4.8] : undefined);
  const a = [m.vert ? ` vert="${m.vert}"` : '', m.wrap === undefined ? (complet ? ' wrap="square"' : '') : ` wrap="${m.wrap ? 'square' : 'none'}"`, inset ? ` lIns="${emu(inset[0])}" tIns="${emu(inset[1])}" rIns="${emu(inset[2])}" bIns="${emu(inset[3])}"` : '', m.columns && m.columns > 1 ? ` numCol="${m.columns}" spcCol="228600"` : '', m.anchor ? ` anchor="${{ top: 't', middle: 'ctr', bottom: 'b' }[m.anchor]}"` : complet ? ' anchor="t"' : ''].join('');
  const fit = m.fit === 'shrink' ? `<a:normAutofit${m.scale && m.scale < 1 ? ` fontScale="${pour(m.scale * 100)}"` : ''}/>` : m.fit === 'grow' ? '<a:spAutoFit/>' : m.fit === 'none' ? '<a:noAutofit/>' : '';
  return `<a:bodyPr${a}${fit ? `>${fit}</a:bodyPr>` : '/>'}`;
}

/** `base` complète chaque morceau (cellules d'un tableau, dont le style n'est pas repris par tous les logiciels). */
export function paragraphe(p: Paragraph, e: Écriture, base: RunStyle = {}): string {
  const { runs, end, level, ...style } = p;
  const morceau = (r: Run): string => {
    const { text, field, ...s } = r;
    const rPr = propriétésDeMorceau('rPr', { ...base, ...s }, e);
    if (field) return `<a:fld id="{${field === 'date' ? '5BCAD085-E8A6-8845-BD4E-CB4CCA059FC4' : 'B6F15528-21DE-4FAA-801E-634DDDAF4B2B'}}" type="${field === 'date' ? 'datetime1' : 'slidenum'}">${rPr}<a:t>${field === 'date' ? échapper(new Date().toLocaleDateString('fr-FR')) : '‹N°›'}</a:t></a:fld>`;
    return text.split('\n').map((t) => (t ? `<a:r>${rPr}<a:t>${échapper(t)}</a:t></a:r>` : '')).join(`<a:br>${rPr}</a:br>`);
  };
  const fin = end ?? (runs.length ? undefined : base);
  return `<a:p>${propriétésDeParagraphe('pPr', style, level)}${runs.map(morceau).join('')}${fin && Object.keys(fin).length ? propriétésDeMorceau('endParaRPr', fin, e) : ''}</a:p>`;
}
export function corps(t: TextBody, e: Écriture, balise = 'p:txBody', complet = false, base: RunStyle = {}): string {
  return `<${balise}>${mise(t, complet)}<a:lstStyle>${niveaux(t.levels, e)}</a:lstStyle>${t.paragraphs.map((p) => paragraphe(p, e, base)).join('')}</${balise}>`;
}

