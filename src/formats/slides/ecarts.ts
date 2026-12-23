import { estPoliceDeSymboles, symbole } from '../symboles';
import type { SlideObject } from './model';

/** Le rectangle droit qui contient un objet, même tourné. */
export function étendue(o: SlideObject): [number, number, number, number] {
  const a = ((o.rot ?? 0) * Math.PI) / 180;
  const [c, s] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
  const [w, h] = [o.w * c + o.h * s, o.w * s + o.h * c];
  const [cx, cy] = [o.x + o.w / 2, o.y + o.h / 2];
  return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
}

export const CLÉS_DE_LETTRES = ['font', 'size', 'bold', 'italic', 'underline', 'strike', 'color', 'highlight', 'script', 'caps', 'spacing'] as const;
export const CLÉS_DE_PARAGRAPHE = ['align', 'bullet', 'margin', 'indent', 'line', 'lineExact', 'before', 'after', 'rtl', 'tab'] as const;
/** Ce qu'il faut écrire pour passer de ce qui est hérité à ce qui est voulu. */
export function écart<T extends object, K extends keyof T>(voulu: T, hérité: Partial<T>, clés: readonly K[]): Partial<T> {
  const r: Partial<T> = {};
  for (const k of clés) {
    if (JSON.stringify(voulu[k]) === JSON.stringify(hérité[k])) continue;
    if (voulu[k] !== undefined) r[k] = voulu[k];
    else if (typeof hérité[k] === 'boolean') r[k] = false as T[K];
    else if (k === 'bullet' && hérité[k]) r[k] = null as T[K];
    else if (k === 'spacing' && hérité[k]) r[k] = 0 as T[K];
  }
  return r;
}

/** Les signes des polices de dessins (Wingdings, Symbol), rendus par de vrais caractères ; leur police ne sert alors plus. */
export function signesLisibles(text: string, police: string | undefined, signes = police): { text: string; font?: undefined } {
  const dessins = estPoliceDeSymboles(police);
  if (!dessins && !/[\uf000-\uf0ff]/.test(text)) return { text };
  const nom = dessins ? police : estPoliceDeSymboles(signes) ? signes : 'Wingdings';
  const lisible = [...text].map((c) => { const code = c.charCodeAt(0); return (code >= 0xf000 && code <= 0xf0ff) || (dessins && code > 0x20 && code <= 0xff) ? symbole(nom, code) || c : c; }).join('');
  return dessins && lisible !== text ? { text: lisible, font: undefined } : { text: lisible };
}
