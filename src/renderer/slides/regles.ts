import { el } from '../ui/dom';
import type { Atelier } from './atelier';

const PX_PAR_CM = 96 / 2.54;
const ÉPAISSEUR = 20;

/** Les règles en centimètres, l'origine au coin de la diapositive ; on en tire des repères. */
export function créerRègles(a: Atelier): { horizontale: HTMLElement; verticale: HTMLElement; coin: HTMLElement; actualiser(): void } {
  const h = el('canvas', 'sl-règle sl-règle-h');
  const v = el('canvas', 'sl-règle sl-règle-v');
  const coin = el('div', 'sl-règle-coin');
  const tracer = (toile: HTMLCanvasElement, axe: 'h' | 'v'): void => {
    const [l, e] = [axe === 'h' ? toile.clientWidth : toile.clientHeight, ÉPAISSEUR];
    if (l <= 0) return;
    const d = window.devicePixelRatio || 1;
    toile.width = (axe === 'h' ? l : e) * d;
    toile.height = (axe === 'h' ? e : l) * d;
    const c = toile.getContext('2d');
    if (!c) return;
    const style = getComputedStyle(toile);
    c.scale(d, d);
    if (axe === 'v') { c.rotate(Math.PI / 2); c.scale(1, -1); }
    const cadre = a.scène.cadre.getBoundingClientRect();
    const boîte = toile.getBoundingClientRect();
    const origine = axe === 'h' ? cadre.left - boîte.left : cadre.top - boîte.top;
    const total = axe === 'h' ? cadre.width : cadre.height;
    const k = a.scène.échelleActuelle;
    c.fillStyle = style.getPropertyValue('--surface') || '#fff';
    c.fillRect(origine, 0, total, e);
    c.strokeStyle = c.fillStyle = style.color;
    c.font = '9.5px Arial, "Liberation Sans", sans-serif';
    c.textAlign = 'center';
    const cm = PX_PAR_CM * k;
    const pas = cm < 14 ? 5 : cm < 26 ? 2 : 1;
    const dernier = (axe === 'h' ? a.doc.width : a.doc.height) / PX_PAR_CM;
    c.beginPath();
    for (let i = 0; i <= dernier * 2; i++) {
      const x = Math.round(origine + (i / 2) * cm) + 0.5;
      const plein = i % 2 === 0;
      if (plein && (i / 2) % pas === 0 && i) {
        c.save();
        c.translate(x, 0);
        if (axe === 'v') { c.scale(1, -1); c.fillText(String(i / 2), 0, -6); } else c.fillText(String(i / 2), 0, 13);
        c.restore();
      } else if (cm / 2 > 5) { c.moveTo(x, plein ? 6 : 8); c.lineTo(x, plein ? 14 : 12); }
    }
    c.globalAlpha = 0.55;
    c.lineWidth = 1;
    c.stroke();
    // La place des objets choisis, plus foncée.
    const s = a.scène.sélection().map((o) => a.scène.pose(o));
    if (s.length) {
      const [t, n] = axe === 'h' ? (['x', 'w'] as const) : (['y', 'h'] as const);
      const [de, à] = [Math.min(...s.map((o) => o[t])), Math.max(...s.map((o) => o[t] + o[n]))];
      c.globalAlpha = 0.14;
      c.fillRect(origine + de * k, 0, (à - de) * k, e);
    }
  };
  h.addEventListener('pointerdown', (e) => { e.preventDefault(); a.scène.placerGuide(e, 'h'); });
  v.addEventListener('pointerdown', (e) => { e.preventDefault(); a.scène.placerGuide(e, 'v'); });
  let attente = 0;
  const actualiser = (): void => {
    if (attente || h.offsetParent === null) return;
    attente = requestAnimationFrame(() => { attente = 0; tracer(h, 'h'); tracer(v, 'v'); });
  };
  return { horizontale: h, verticale: v, coin, actualiser };
}
