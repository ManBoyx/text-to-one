import type { JSONContent } from '@tiptap/core';
import { generateJSON } from '@tiptap/html';
import { MATH_MAX_LENGTH } from '../shared/math';
import { buildExtensions } from '../shared/schema';
import { adresseSûre, enDocument, imagesIgnorées } from './listes';

const IMAGES = /^data:image\/(png|jpeg|gif|webp|bmp);base64,/i;
const RÈGLES_MAX = 3000;

export interface OptionsHtml {
  /** Retrouve une image citée par son chemin (dans un livre EPUB, par exemple) ; null si elle n'existe pas. */
  image?: (adresse: string) => string | null;
}

/** Recopie les règles simples des feuilles de style dans les éléments : Google Docs et Word écrivent toute la mise en forme ainsi. */
function intégrerStyles(doc: Document): void {
  const règles: [string, string][] = [];
  for (const s of doc.querySelectorAll('style')) {
    const css = (s.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--|-->/g, '').replace(/@import[^;]*;/g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sélecteur = m[1].trim();
      if (sélecteur && !sélecteur.startsWith('@') && !sélecteur.includes(':') && règles.length < RÈGLES_MAX) règles.push([sélecteur, m[2].trim().replace(/;?$/, ';')]);
    }
  }
  const ajouts = new Map<Element, string>();
  for (const [sélecteur, corps] of règles) {
    try {
      for (const e of doc.body.querySelectorAll(sélecteur)) ajouts.set(e, (ajouts.get(e) ?? '') + corps);
    } catch {
      // Un sélecteur que le navigateur ne connaît pas : la règle est ignorée.
    }
  }
  for (const [e, css] of ajouts) e.setAttribute('style', css + (e.getAttribute('style') ?? '')); // le style de l'élément l'emporte
}

function remplacer(ancien: Element, balise: string, attributs: Record<string, string>): HTMLElement {
  const nouveau = ancien.ownerDocument.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs)) nouveau.setAttribute(nom, valeur);
  ancien.replaceWith(nouveau);
  return nouveau;
}

const TAILLES_FONT = ['8pt', '10pt', '12pt', '14pt', '18pt', '24pt', '36pt'];

/** Lit une page web. Rien n'est exécuté ni téléchargé : la page est analysée hors écran, puis filtrée par le schéma du document. */
export function importerHtml(source: string, options: OptionsHtml = {}): { doc: JSONContent; warnings: string[] } {
  const page = new DOMParser().parseFromString(source, 'text/html');
  intégrerStyles(page);
  const corps = page.body;
  // Les sauts de page notés en commentaire dans nos exports Markdown.
  const commentaires = page.createTreeWalker(corps, 128 /* NodeFilter.SHOW_COMMENT */);
  const sauts: Node[] = [];
  while (commentaires.nextNode()) if (commentaires.currentNode.nodeValue?.trim() === 'saut de page') sauts.push(commentaires.currentNode);
  const saut = () => Object.assign(page.createElement('div'), { className: 'page-break' });
  for (const c of sauts) {
    const s = saut();
    s.setAttribute('data-page-break', '');
    (c as ChildNode).replaceWith(s);
  }

  corps.querySelectorAll('section[data-notes]').forEach((e) => e.remove()); // le texte de chaque note est déjà dans son appel
  corps.querySelectorAll('nav[data-sommaire], sup[data-note]').forEach((e) => e.replaceChildren());
  for (const m of corps.querySelectorAll('math')) {
    const latex = m.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (latex && latex.length <= MATH_MAX_LENGTH) {
      const bloc = m.getAttribute('display') === 'block';
      const cadre = m.closest('.math-block, .katex-display, .katex') ?? m;
      remplacer(cadre.contains(m) ? cadre : m, bloc ? 'div' : 'span', { 'data-math': bloc ? 'block' : 'inline', 'data-latex': latex });
    } else m.replaceWith(page.createTextNode(m.textContent ?? ''));
  }

  // Les listes de tâches (Markdown, GitHub) : une case au début de l'élément.
  for (const li of corps.querySelectorAll('li')) {
    const case_ = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > p:first-child > input[type="checkbox"], :scope > label > input[type="checkbox"]');
    if (!case_ || li.dataset.type === 'taskItem') continue;
    li.dataset.type = 'taskItem';
    li.dataset.checked = String(case_.hasAttribute('checked'));
    if (li.parentElement?.tagName === 'UL') li.parentElement.dataset.type = 'taskList';
    case_.remove();
  }

  let ignorées = 0;
  for (const img of corps.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    const trouvée = IMAGES.test(src) ? src : (options.image?.(src) ?? null);
    if (trouvée && IMAGES.test(trouvée)) {
      img.setAttribute('src', trouvée);
      for (const côté of ['width', 'height'] as const) {
        const px = /^([\d.]+)(px)?$/.exec(img.style[côté] || img.getAttribute(côté) || '');
        if (px) img.setAttribute(côté, String(Math.round(Number(px[1]))));
        else img.removeAttribute(côté);
      }
    } else {
      ignorées++;
      img.remove();
    }
  }

  corps.querySelectorAll('script, style, noscript, template, iframe, object, embed, link, meta, title, head, button, select, textarea, input, svg, canvas').forEach((e) => e.remove());
  for (const a of corps.querySelectorAll('a')) if (!adresseSûre(a.getAttribute('href'))) a.removeAttribute('href');

  for (const f of corps.querySelectorAll('font')) {
    const style = [f.getAttribute('color') && `color:${f.getAttribute('color')}`, f.getAttribute('face') && `font-family:${f.getAttribute('face')}`, f.getAttribute('size') && `font-size:${TAILLES_FONT[Math.min(7, Math.max(1, Number(f.getAttribute('size')) || 3)) - 1]}`].filter(Boolean).join(';');
    const span = page.createElement('span');
    span.setAttribute('style', style);
    span.append(...f.childNodes);
    f.replaceWith(span);
  }
  for (const c of corps.querySelectorAll('center')) for (const e of c.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, div')) e.style.textAlign ||= 'center';
  for (const e of corps.querySelectorAll<HTMLElement>('p[align], h1[align], h2[align], h3[align], h4[align], h5[align], h6[align], div[align]')) e.style.textAlign ||= e.getAttribute('align') ?? '';

  for (const e of corps.querySelectorAll<HTMLElement>('[style]')) {
    if (e.hasAttribute('data-page-break')) continue;
    const css = e.getAttribute('style') ?? '';
    const couper = (où: 'before' | 'after') => {
      const s = saut();
      s.setAttribute('data-page-break', '');
      e[où](s);
    };
    if (/(?:page-)?break-before\s*:\s*(always|page)/i.test(css)) couper('before');
    if (/(?:page-)?break-after\s*:\s*(always|page)/i.test(css)) couper('after');
    // Un surlignage écrit en couleur de fond devient un vrai surlignage.
    if (e.tagName === 'SPAN' && e.style.backgroundColor && !/transparent|rgba\(0, 0, 0, 0\)|^(white|#fff(fff)?|rgb\(255, 255, 255\))$/i.test(e.style.backgroundColor)) {
      const marque = page.createElement('mark');
      marque.setAttribute('data-color', e.style.backgroundColor);
      marque.style.backgroundColor = e.style.backgroundColor;
      marque.append(...e.childNodes);
      e.append(marque);
    }
  }

  const doc = generateJSON(corps.innerHTML, buildExtensions()) as JSONContent;
  return { doc: enDocument(doc.content ?? []), warnings: imagesIgnorées(ignorées, "elles ne sont pas dans le fichier : une image d'Internet n'est jamais chargée") };
}
