import type { JSONContent } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeDocument, encodeDocument } from '../../src/formats';
import type { SaveKind } from '../../src/shared/kinds';

const lien = (text: string, href: string): JSONContent => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] });
const p = (attrs: Record<string, unknown>, ...content: JSONContent[]): JSONContent => ({ type: 'paragraph', attrs, content });
const t = (text: string): JSONContent => ({ type: 'text', text });
const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'sommaire', attrs: { titre: 'Liste des figures', genre: 'Figure', entrees: [{ titre: 'Figure 1. La mer', niveau: 1, page: 1 }, { titre: 'Figure 2. Le ciel', niveau: 1, page: 2 }] } },
    { type: 'heading', attrs: { level: 1, ancre: 'repere_abc' }, content: [t('Le cycle de l’eau')] },
    { type: 'paragraph', content: [t('Voir '), lien('Figure 2', '#repere_fig'), t(' et '), lien('le début', '#repere_abc'), t('.')] },
    p({ style: 'legende' }, t('Figure 1. La mer')),
    p({ style: 'legende', ancre: 'repere_fig' }, t('Figure 2. Le ciel')),
    p({ style: 'legende' }, t('Tableau 1. Les pluies')),
  ],
};
const trouver = (n: JSONContent, oui: (n: JSONContent) => boolean): JSONContent[] => [...(oui(n) ? [n] : []), ...(n.content ?? []).flatMap((c) => trouver(c, oui))];
const texte = (n: JSONContent): string => n.text ?? (n.content ?? []).map(texte).join('');
const relire = async (kind: SaveKind) => (await decodeDocument(`a.${kind}`, await encodeDocument(kind, doc, 'Essai'))).doc;

describe('renvois et liste des figures', () => {
  for (const kind of ['tto', 'docx', 'odt', 'rtf', 'html'] as const) {
    it(`${kind} garde les liens internes et leurs repères`, async () => {
      const relu = await relire(kind);
      const liens = trouver(relu, (n) => !!n.marks?.some((m) => m.type === 'link'));
      expect(liens.map((l) => [l.text, l.marks!.find((m) => m.type === 'link')!.attrs!.href])).toEqual([['Figure 2', '#repere_fig'], ['le début', '#repere_abc']]);
      expect(trouver(relu, (n) => n.attrs?.ancre === 'repere_abc').map(texte)).toEqual(['Le cycle de l’eau']);
      expect(trouver(relu, (n) => n.attrs?.ancre === 'repere_fig').map(texte)).toEqual(['Figure 2. Le ciel']);
      expect(trouver(relu, (n) => n.type === 'paragraph').map(texte)).toContain('Figure 1. La mer');
    });
  }
  for (const kind of ['tto', 'docx', 'odt', 'rtf', 'html'] as const) {
    it(`${kind} garde la liste des figures`, async () => {
      const [liste, ...reste] = trouver(await relire(kind), (n) => n.type === 'sommaire');
      expect(liste.attrs).toMatchObject({ titre: 'Liste des figures', genre: 'Figure' });
      expect(reste).toEqual([]);
    });
  }
  it('Word y voit de vraies légendes numérotées et une vraie table', async () => {
    const xml = strFromU8(unzipSync(await encodeDocument('docx', doc, 'Essai'))['word/document.xml']);
    expect(xml).toMatch(/SEQ Figure/);
    expect(xml).toMatch(/TOC [^<]*\\c &quot;Figure&quot;/);
    expect(xml).toMatch(/w:bookmarkStart[^>]*w:name="repere_abc"/);
  });
  it('texte brut et Markdown écrivent seulement les figures', async () => {
    const brut = strFromU8(await encodeDocument('txt', doc, 'Essai'));
    expect(brut.split('\n').slice(0, 3).join('\n')).toBe('Liste des figures\nFigure 1. La mer\nFigure 2. Le ciel');
    expect(strFromU8(await encodeDocument('md', doc, 'Essai'))).toContain('- Figure 2. Le ciel');
  });
  it('epub : chaque lien vise un repère qui existe', async () => {
    const f = unzipSync(await encodeDocument('epub', doc, 'Essai'));
    const pages = Object.fromEntries(Object.entries(f).filter(([n]) => n.endsWith('.xhtml')).map(([n, o]) => [n.replace('OEBPS/', ''), strFromU8(o)]));
    const cibles = Object.values(pages).flatMap((s) => [...s.matchAll(/href="([^"#]+\.xhtml)#([^"]+)"/g)]);
    expect(cibles.length).toBeGreaterThan(1);
    for (const [, page, nom] of cibles) expect(pages[page], `${page}#${nom}`).toContain(`id="${nom}"`);
  });
});
