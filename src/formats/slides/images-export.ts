import { adresseMédiaValide, extDeMédia } from '../../shared/media';
import { dataUrlToBytes, extForMime } from '../images';
import { tousLesObjets, type Fill, type SlideObject, type SlidesDoc } from './model';

/** Un fichier d'image ou de son prêt à être rangé dans une archive. */
export interface FichierMédia { nom: string; octets: Uint8Array; mime: string }

/** Une petite image unie, montrée à la place d'une vidéo sans aperçu ou d'un dessin que l'autre logiciel ne lit pas. */
export const IMAGE_UNIE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAF0lEQVR42mMQkZIhCTGMahjVMKphxGsAACMtYpFqpYPcAAAAAElFTkSuQmCC';

/** Redessine une image en PNG (SVG et WebP ne sont pas lus partout) ; null hors d'un navigateur. */
export async function enPng(src: string, l = 0, h = 0): Promise<string | null> {
  const toile = typeof document === 'undefined' ? null : document.createElement('canvas');
  let dessin: CanvasRenderingContext2D | null = null;
  try { dessin = typeof OffscreenCanvas === 'undefined' ? null : (toile?.getContext('2d') ?? null); } catch { return null; }
  if (!toile || !dessin) return null;
  const image = new Image();
  image.src = src;
  try { await image.decode(); } catch { return null; }
  toile.width = Math.max(1, Math.min(4096, Math.round(Math.max(image.naturalWidth, l * 2) || 800)));
  toile.height = Math.max(1, Math.min(4096, Math.round(image.naturalWidth ? (toile.width * image.naturalHeight) / image.naturalWidth : h * 2 || 600)));
  dessin.drawImage(image, 0, 0, toile.width, toile.height);
  return toile.toDataURL('image/png');
}

/** Range chaque image une seule fois, avec sa copie en PNG quand il en faut une. */
export class Médiathèque {
  private readonly connus = new Map<string, FichierMédia>();
  readonly copies = new Map<string, string>();

  /** Prépare les copies PNG des images que PowerPoint et LibreOffice ne lisent pas toujours. */
  static async préparer(doc: SlidesDoc): Promise<Médiathèque> {
    const m = new Médiathèque();
    const sources = new Map<string, [number, number]>();
    const voir = (src: string | undefined, w: number, h: number) => { if (src && /^data:image\/(svg|webp)/.test(src)) sources.set(src, [w, h]); };
    const fond = (f: Fill | undefined, w: number, h: number) => { if (f && typeof f === 'object' && f.type === 'picture') voir(f.src, w, h); };
    const objets = (l: SlideObject[]) => { for (const o of tousLesObjets(l)) { if (o.type === 'image') voir(o.src, o.w, o.h); if (o.type === 'shape') fond(o.fill, o.w, o.h); if (o.type === 'media') voir(o.poster, o.w, o.h); } };
    fond(doc.background, doc.width, doc.height);
    for (const p of [...doc.slides, ...doc.layouts]) { fond(p.background, doc.width, doc.height); objets(p.objects); }
    for (const [src, [w, h]] of sources) m.copies.set(src, (await enPng(src, w, h)) ?? IMAGE_UNIE);
    return m;
  }

  image(src: string, dossier: string): FichierMédia | null { return this.ranger(src, dossier, false); }
  son(src: string, dossier: string): FichierMédia | null { return adresseMédiaValide(src) ? this.ranger(src, dossier, true) : null; }

  private ranger(src: string, dossier: string, son: boolean): FichierMédia | null {
    const connu = this.connus.get(src);
    if (connu) return connu;
    const lu = dataUrlToBytes(src);
    if (!lu || (!son && !lu.mime.startsWith('image/'))) return null;
    const f = { nom: `${dossier}/${son ? 'media' : 'image'}${this.connus.size + 1}.${son ? extDeMédia(lu.mime) : extForMime(lu.mime)}`, octets: lu.bytes, mime: lu.mime };
    this.connus.set(src, f);
    return f;
  }
}
