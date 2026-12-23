import { zipSync } from 'fflate';
import { FormatError } from '../../formats/errors';
import type { SlidesDoc } from '../../formats/slides/model';
import { contexteDe, rendreDiapo } from './render';

/** Des diapositives aux images : le même rendu que l'écran, passé par une image SVG. */

/** Les règles de style dont une diapositive a besoin, copiées dans l'image (elle ne voit pas la page). */
function styles(): string {
  const garder: string[] = [];
  const utile = /\.(slide|obj|txt|par|img-cadre|tableau|media|champ|sans-retour|est-masqué)/;
  for (const feuille of document.styleSheets) {
    let règles: CSSRuleList;
    try { règles = feuille.cssRules; } catch { continue; }
    for (const r of règles) if (r instanceof CSSStyleRule && utile.test(r.selectorText) && !/\.(present|stage|thumb)/.test(r.selectorText)) garder.push(r.cssText);
  }
  return garder.join('\n');
}

async function enImage(doc: SlidesDoc, rang: number, largeur: number, css: string): Promise<Uint8Array> {
  const k = largeur / doc.width;
  const hauteur = Math.round(doc.height * k);
  const rendu = rendreDiapo(contexteDe(doc, rang));
  const xml = new XMLSerializer().serializeToString(rendu);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="0 0 ${doc.width} ${doc.height}"><foreignObject width="${doc.width}" height="${doc.height}"><div xmlns="http://www.w3.org/1999/xhtml"><style>*{box-sizing:border-box}${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${xml}</div></foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  // Les images incorporées sont décodées après coup : un second passage est sûr de les avoir.
  await new Promise((r) => setTimeout(r, rendu.querySelector('img, image, [style*="url("]') ? 60 : 0));
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  const c = toile.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, largeur, hauteur);
  c.drawImage(image, 0, 0, largeur, hauteur);
  const morceau = await new Promise<Blob | null>((r) => toile.toBlob(r, 'image/png'));
  if (!morceau) throw new FormatError("L'image de la diapositive n'a pas pu être créée.");
  return new Uint8Array(await morceau.arrayBuffer());
}

/** Une image PNG de la diapositive affichée, en 1920 pixels de large. */
export const diapoEnPng = (doc: SlidesDoc, rang: number, largeur = 1920): Promise<Uint8Array> => enImage(doc, rang, largeur, styles());

/** Toutes les diapositives visibles en PNG, dans une archive. */
export async function diaposEnZip(doc: SlidesDoc, largeur = 1920): Promise<Uint8Array> {
  const css = styles();
  const fichiers: Record<string, [Uint8Array, { level: 0 }]> = {};
  const chiffres = String(doc.slides.length).length;
  for (let i = 0; i < doc.slides.length; i++) if (!doc.slides[i].hidden) fichiers[`diapositive-${String(i + 1).padStart(chiffres, '0')}.png`] = [await enImage(doc, i, largeur, css), { level: 0 }];
  return zipSync(fichiers);
}
