import type { JSONContent } from '@tiptap/core';
import { generateHTML } from '@tiptap/html';
import { formuleEnMathML } from '../shared/math';
import { buildExtensions } from '../shared/schema';
import { ancreDuLien } from '../shared/renvois';
import { entréesDuSommaire } from '../shared/toc';
import { enDocument, fusionnerTextes } from './listes';

/** Le document tel qu'on le lit : les ajouts proposés sont acceptés, les retraits retirés, les commentaires laissés de côté. */
export function pourLecture(n: JSONContent): JSONContent {
  if (!n.content) return n;
  const content = n.content.flatMap((c) => {
    if (c.marks?.some((m) => m.type === 'suppression')) return [];
    const lu = pourLecture(c);
    if (!lu.marks?.some((m) => m.type === 'insertion' || m.type === 'commentaire')) return [lu];
    const { marks, ...reste } = lu;
    const gardées = marks.filter((m) => m.type !== 'insertion' && m.type !== 'commentaire');
    return [gardées.length ? { ...reste, marks: gardées } : reste];
  });
  const { content: _content, ...reste } = n;
  return content.length ? { ...reste, content: fusionnerTextes(content) } : reste;
}

/** Fabrique le corps d'une page : formules en MathML, notes numérotées et réunies à la fin, sommaire avec ses liens. */
export function enPageWeb(doc: JSONContent, blocs: JSONContent[] = doc.content ?? [], options: { premièreNote?: number; adresseDuTitre?: (rang: number) => string; adresseDeLAncre?: (nom: string) => string } = {}): { page: Document; notes: number } {
  const page = new DOMParser().parseFromString(generateHTML(enDocument(blocs), buildExtensions()), 'text/html');
  const corps = page.body;
  const créer = (balise: string, attributs: Record<string, string>, texte = ''): HTMLElement => {
    const e = page.createElement(balise);
    for (const [nom, valeur] of Object.entries(attributs)) e.setAttribute(nom, valeur);
    if (texte) e.textContent = texte;
    return e;
  };
  for (const f of corps.querySelectorAll<HTMLElement>('[data-math]')) {
    const bloc = f.dataset.math === 'block';
    try {
      const math = new DOMParser().parseFromString(formuleEnMathML(f.dataset.latex ?? '', bloc), 'text/html').querySelector('math');
      if (math) f.replaceChildren(page.importNode(math, true));
    } catch {
      f.textContent = f.dataset.latex ?? '';
    }
    if (bloc) f.style.textAlign = 'center';
    for (const a of ['data-latex', 'data-math']) f.removeAttribute(a);
  }
  corps.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h, i) => (h.id = `titre-${i + 1}`));
  // Les repères : un point invisible devant le titre ou la légende, que les liens « #nom » atteignent.
  for (const e of corps.querySelectorAll<HTMLElement>('[data-ancre]')) e.prepend(créer('span', { id: e.dataset.ancre! }));
  for (const a of corps.querySelectorAll('a[href^="#"]')) {
    const nom = ancreDuLien(a.getAttribute('href'));
    if (nom && options.adresseDeLAncre) a.setAttribute('href', options.adresseDeLAncre(nom));
    a.removeAttribute('target');
  }
  for (const nav of corps.querySelectorAll<HTMLElement>('nav[data-sommaire]')) {
    const niveaux = Number(nav.dataset.niveaux) || 3;
    if (nav.dataset.titre) nav.append(créer('p', { class: 'titre-du-sommaire' }, nav.dataset.titre));
    // Les titres du document entier : dans un livre, le sommaire renvoie aussi aux autres chapitres.
    let rang = 0;
    const liste = créer('ul', {});
    if (nav.dataset.genre) {
      liste.append(...entréesDuSommaire(doc, { attrs: { genre: nav.dataset.genre } }).map((e) => créer('li', {}, e.titre)));
      nav.append(liste);
      continue;
    }
    const parcourir = (n: JSONContent) => {
      if (n.type !== 'heading') return void n.content?.forEach(parcourir);
      rang++;
      const [titre] = entréesDuSommaire({ type: 'doc', content: [n] }, { attrs: { niveaux } });
      if (!titre) return;
      const li = créer('li', { style: `margin-left:${(titre.niveau - 1) * 1.2}em` });
      li.append(créer('a', { href: options.adresseDuTitre?.(rang) ?? `#titre-${rang}` }, titre.titre));
      liste.append(li);
    };
    parcourir(doc);
    nav.append(liste);
  }
  let n = options.premièreNote ?? 1;
  const textes: HTMLElement[] = [];
  for (const appel of corps.querySelectorAll<HTMLElement>('sup[data-note]')) {
    appel.replaceChildren(créer('a', { href: `#note-${n}`, id: `appel-${n}` }, String(n)));
    const li = créer('li', { id: `note-${n}`, value: String(n) }, `${appel.dataset.note ?? ''} `);
    li.append(créer('a', { href: `#appel-${n}`, title: 'Revenir au texte' }, '↩'));
    textes.push(li);
    n++;
  }
  if (textes.length) {
    const section = créer('section', { class: 'notes', 'data-notes': '' });
    const liste = créer('ol', {});
    liste.append(...textes);
    section.append(créer('hr', {}), liste);
    corps.append(section);
  }
  return { page, notes: n };
}
