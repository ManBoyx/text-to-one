import type { Bord, Côté, Style } from './model';

// L'allure d'une cellule en CSS : la même à l'écran, à l'impression, dans une page web et dans le presse-papiers.

const TRAITS = { thin: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', dotted: '1px dotted', double: '3px double' };
export const NOMS_DE_CÔTÉ: Record<Côté, 'top' | 'right' | 'bottom' | 'left'> = { h: 'top', d: 'right', b: 'bottom', g: 'left' };

export const bordEnCss = (b: Bord): string => `${TRAITS[b.t]} ${b.c ?? '#000000'}`;
/** Le nom d'une police vient d'un fichier : seuls des signes sans danger passent dans le CSS. */
export const policeEnCss = (nom: string): string => `"${nom.replace(/[^\p{L}\p{N} ._-]/gu, '')}"`;

/** Le texte et le fond, sans les bordures ni l'alignement. */
export function texteEnCss(s: Style): string {
  return `${s.b ? 'font-weight:700;' : ''}${s.i ? 'font-style:italic;' : ''}${s.u || s.s ? `text-decoration:${s.u ? 'underline' : ''}${s.u === 'double' ? ' double' : ''}${s.s ? ' line-through' : ''};` : ''}${s.p ? `font-family:${policeEnCss(s.p)};` : ''}${s.t ? `font-size:${s.t}pt;` : ''}${s.c ? `color:${s.c};` : ''}${s.f ? `background:${s.f};` : ''}`;
}
export function styleEnCss(s: Style, alignement: string | undefined = s.a): string {
  const g = Object.entries(s.g ?? {}).map(([k, b]) => `border-${NOMS_DE_CÔTÉ[k as Côté]}:${bordEnCss(b)};`).join('');
  return `${texteEnCss(s)}${alignement ? `text-align:${alignement};` : ''}vertical-align:${s.v ?? 'bottom'};${s.w ? 'white-space:pre-wrap;' : ''}${s.d ? `padding-${alignement === 'right' ? 'right' : 'left'}:${3 + s.d * 9}px;` : ''}${g}`;
}
