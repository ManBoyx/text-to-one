import { enCss, type Thème } from '../../formats/slides/couleurs';
import { espaceEnPoints, pucesDe, styleDuParagraphe, texteDuMorceau, type Origine } from '../../formats/slides/heritage';
import { PX_PAR_POINT, type LevelStyle, type Paragraph, type RunStyle, type TextBody } from '../../formats/slides/model';
import { el } from '../ui/dom';
import { familleDe } from '../ui/polices';

/** Le style CSS du texte des diapositives : le même pour l'affichage, l'édition sur place et les images exportées. */

export interface ContexteDeTexte {
  thème: Thème;
  origine: Origine;
  numéro: number;
}

type Css = Record<string, string>;
export const enStyle = (css: Css): string => Object.entries(css).map(([k, v]) => `${k}:${v}`).join(';');
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Les polices à empattements les plus courantes : sans elles, une autre du même genre les remplace. */
const EMPATTEMENTS = /times|roman|georgia|garamond|palatino|antiqua|bookman|century(?! gothic)|cambria|caslon|baskerville|didot|bodoni|rockwell|minion|new york|playfair|merriweather|lora|constantia/i;
export function policeCss(nom: string | undefined, thème: Thème): string {
  const n = nom === '+titre' ? thème.titleFont : !nom || nom === '+texte' ? thème.bodyFont : nom;
  const famille = familleDe(n);
  return famille.includes(',') ? famille : /(?<!sans[ -]?)serif/i.test(n) || EMPATTEMENTS.test(n) ? `${famille}, Georgia, "Times New Roman", "Liberation Serif", serif` : /narrow|condensed/i.test(n) ? `${famille}, "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif` : /courier|mono|consol|lucida console/i.test(n) ? `${famille}, "Courier New", "Liberation Mono", monospace` : `${famille}, Arial, "Liberation Sans", sans-serif`;
}
/** Toutes les tailles suivent « --e », la réduction due à l'ajustement automatique. */
const enPx = (pt: number): string => `calc(var(--e, 1) * ${r2(pt * PX_PAR_POINT)}px)`;

/** Le style d'un morceau : seulement ce qu'il précise lui-même, le reste vient du paragraphe. */
export function cssDuMorceau(r: RunStyle, c: ContexteDeTexte): Css {
  const css: Css = {};
  if (r.font) css['font-family'] = policeCss(r.font, c.thème);
  if (r.script) {
    css['font-size'] = r.size ? enPx(r.size * 0.66) : '0.66em';
    css['vertical-align'] = r.script === 'super' ? 'super' : 'sub';
    css['line-height'] = '0';
  } else if (r.size) css['font-size'] = enPx(r.size);
  if (r.bold !== undefined) css['font-weight'] = r.bold ? '700' : '400';
  if (r.italic !== undefined) css['font-style'] = r.italic ? 'italic' : 'normal';
  const traits = [(r.underline || (r.link && r.underline !== false)) && 'underline', r.strike && 'line-through'].filter(Boolean);
  if (traits.length) css['text-decoration-line'] = traits.join(' ');
  const encre = r.color ?? (r.link ? 'hlink' : undefined);
  if (encre) css.color = enCss(encre, c.thème);
  if (r.highlight) css['background-color'] = enCss(r.highlight, c.thème);
  if (r.caps) css[r.caps === 'all' ? 'text-transform' : 'font-variant-caps'] = r.caps === 'all' ? 'uppercase' : 'small-caps';
  if (r.spacing) css['letter-spacing'] = enPx(r.spacing);
  return css;
}

/** La taille qui fait la hauteur des lignes : celle du niveau, sauf si tout le texte en a choisi une autre. */
export function tailleDuParagraphe(p: Paragraph, base: number): number {
  const morceaux = p.runs.filter((r) => r.text || r.field);
  return !morceaux.length ? (p.end?.size ?? base) : morceaux.some((r) => !r.size) ? base : Math.max(...morceaux.map((r) => r.size!));
}

export function cssDuParagraphe(s: LevelStyle, taille: number, puce: string, c: ContexteDeTexte, tête: RunStyle = {}): Css {
  const css: Css = {
    'font-family': policeCss(s.font, c.thème), 'font-size': enPx(taille), 'font-weight': s.bold ? '700' : '400', 'font-style': s.italic ? 'italic' : 'normal', color: enCss(s.color ?? 'tx1', c.thème),
    'text-align': s.align ?? 'left', 'line-height': s.lineExact ? enPx(s.lineExact) : String(r2((s.line ?? 1) * 1.2)),
  };
  if (s.underline || s.strike) css['text-decoration-line'] = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ');
  if (s.caps) css[s.caps === 'all' ? 'text-transform' : 'font-variant-caps'] = s.caps === 'all' ? 'uppercase' : 'small-caps';
  if (s.spacing) css['letter-spacing'] = enPx(s.spacing);
  const [m, i] = [s.margin ?? 0, s.indent ?? 0];
  if (m) css[s.rtl ? 'padding-right' : 'padding-left'] = `${r2(m)}px`;
  if (i) css['text-indent'] = `${r2(Math.max(i, -m))}px`;
  if (s.before) css['padding-top'] = enPx(espaceEnPoints(s.before, taille));
  if (s.after) css['padding-bottom'] = enPx(espaceEnPoints(s.after, taille));
  if (s.rtl) css.direction = 'rtl';
  if (s.tab) css['tab-size'] = `${r2(s.tab)}px`;
  if (puce) {
    // Sans réglage propre, la puce prend l'aspect du premier mot.
    const b = s.bullet ?? {};
    const premier = tête.size ?? s.size ?? taille;
    const encre = b.color ?? tête.color;
    css['--puce-largeur'] = `${r2(Math.max(0, Math.min(-i, m)))}px`;
    if (encre) css['--puce-couleur'] = enCss(encre, c.thème);
    if (tête.bold !== undefined && !b.char) css['--puce-graisse'] = tête.bold ? '700' : '400';
    if (b.size || premier !== taille) css['--puce-taille'] = `${r2(((b.size ?? 100) / 100) * (premier / taille))}em`;
    if (b.font) css['--puce-police'] = policeCss(b.font, c.thème);
  }
  return css;
}

/** Les caractères de Wingdings et Symbol les plus courants, écrits avec leurs vrais signes. */
const SIGNES: Record<string, string> = { '§': '▪', 'Ø': '➢', 'ü': '✓', 'q': '❑', 'v': '❖', 'l': '●', 'n': '■', 'u': '◆', '¨': '◻', 'à': '→', 'F': '☞', 'J': '☺', 'o': '□', 'è': '➔', 'Ü': '➔', '·': '•' };
export function puceAffichée(texte: string, police: string | undefined): string {
  return police && /wingdings|symbol/i.test(police) ? [...texte].map((s) => { const c = s.charCodeAt(0); return SIGNES[c >= 0xf000 && c < 0xf100 ? String.fromCharCode(c - 0xf000) : s] ?? (c >= 0xf000 && c < 0xf100 ? '•' : s); }).join('') : texte;
}

export interface ParagrapheCalculé {
  css: Css;
  puce: string;
  base: ReturnType<typeof styleDuParagraphe>;
  taille: number;
}
export function calculerParagraphes(corps: TextBody, c: ContexteDeTexte): ParagrapheCalculé[] {
  const puces = pucesDe(corps, c.origine);
  return corps.paragraphs.map((p, i) => {
    const base = styleDuParagraphe(corps, p, c.origine);
    const taille = tailleDuParagraphe(p, base.size);
    const puce = puces[i] ? puceAffichée(puces[i], base.bullet?.font) : '';
    const css = cssDuParagraphe(base, taille, puce, c, p.runs[0] ?? p.end);
    if (!i) delete css['padding-top']; // PowerPoint et LibreOffice ignorent l'espace avant le premier paragraphe
    if (puce && base.bullet?.font && /wingdings|symbol/i.test(base.bullet.font)) delete css['--puce-police'];
    return { css, puce, base, taille };
  });
}

/** Les paragraphes d'un texte, prêts à être posés dans la page. */
export function rendreParagraphes(corps: TextBody, c: ContexteDeTexte): HTMLElement[] {
  return calculerParagraphes(corps, c).map(({ css, puce }, i) => {
    const p = corps.paragraphs[i];
    const div = el('div', 'par');
    div.style.cssText = enStyle(css);
    div.dataset.par = String(i);
    if (puce) div.dataset.puce = puce;
    for (const r of p.runs) {
      const texte = texteDuMorceau(r, c.numéro);
      if (!texte) continue;
      const span = el('span');
      span.style.cssText = enStyle(cssDuMorceau(r, c));
      if (r.link) span.dataset.lien = r.link;
      texte.split('\n').forEach((ligne, k) => {
        if (k) span.append(document.createElement('br'));
        span.append(ligne);
      });
      div.append(span);
      if (texte.endsWith('\n')) span.append('\u200b');
    }
    if (!div.childNodes.length) div.append(document.createElement('br'));
    return div;
  });
}

