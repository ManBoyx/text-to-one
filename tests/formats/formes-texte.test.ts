import { unzipSync, strFromU8 } from 'fflate';
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { exportDocx } from '../../src/formats/docx-export';
import { importDocx } from '../../src/formats/docx-import';
import { pertes } from '../../src/formats';
import { dessinDImage } from '../../src/shared/blocs-texte';
import { FORMES } from '../../src/shared/formes';
import { FORME_NEUVE, cadreDeForme, dessinerForme, nettoyerForme, tailleDeForme, type FormeDeTexte } from '../../src/shared/formes-texte';

const image = (forme: FormeDeTexte, width = 160, height = 100): JSONContent => ({ type: 'image', attrs: { src: dessinDImage({ forme, width, height }), alt: '', width, height, forme } });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content: content.map((c) => ({ type: 'paragraph', content: [c] })) });
const images = (d: JSONContent): JSONContent[] => [...(d.type === 'image' ? [d] : []), ...(d.content ?? []).flatMap(images)];

describe('formes dans le texte', () => {
  it('dessine chaque forme sans nombre invalide, dans son image', () => {
    for (const f of FORMES) {
      const forme = { ...FORME_NEUVE, id: f.id, texte: 'Bonjour' };
      const t = tailleDeForme(forme, 160, 100);
      expect(dessinerForme(forme, t.width, t.height), f.id).not.toMatch(/NaN|Infinity|undefined/);
      const c = cadreDeForme(forme, t.width, t.height);
      expect(Math.abs(c.l - 160) + Math.abs(c.h - 100), f.id).toBeLessThan(3);
    }
  });
  it('dessine une ligne plate avec ses pointes', () => {
    const f: FormeDeTexte = { ...FORME_NEUVE, id: 'line', epaisseur: 2, bouts: 'deux' };
    const { width, height } = tailleDeForme(f, 200, 0);
    expect([width, height]).toEqual([210, 10]);
    const svg = dessinerForme(f, width, height);
    expect(svg).not.toMatch(/NaN/);
    expect(svg.match(/Z" fill="#2b313c"/g)).toHaveLength(2);
  });
  it('refuse les réglages étrangers', () => {
    expect(nettoyerForme({ id: 'inconnue' })).toBeNull();
    expect(nettoyerForme({ id: 'rect', fond: 'url(#x)', texte: 5, epaisseur: 900 })).toEqual({ id: 'rect', fond: null, trait: null, epaisseur: 40, texte: '', encre: '#1d2330', taille: 11 });
    expect(dessinerForme({ ...FORME_NEUVE, texte: '<script>&' }, 160, 100)).toContain('&lt;script&gt;&amp;');
  });
  it('fait l’aller-retour avec Word en vraies formes', async () => {
    const formes: [FormeDeTexte, number, number][] = [
      [{ ...FORME_NEUVE, id: 'roundRect', adj: [30000], texte: 'Deux\nlignes', encre: '#112233', taille: 14 }, 160, 100],
      [{ ...FORME_NEUVE, id: 'rightArrow', fond: '#aabbcc', trait: null }, 200, 80],
      [{ ...FORME_NEUVE, id: 'line', epaisseur: 2, bouts: 'fin' }, 210, 10],
      [{ ...FORME_NEUVE, id: 'wedgeRectCallout', texte: 'Oui' }, 160, 130],
      [{ ...FORME_NEUVE, fond: null }, 100, 100],
    ];
    const octets = await exportDocx(doc(...formes.map(([f, l, h]) => image(f, l, h))));
    const xml = strFromU8(unzipSync(octets)['word/document.xml']);
    expect(xml.match(/<wps:wsp>/g)).toHaveLength(5);
    expect(xml.match(/<mc:Fallback>/g)).toHaveLength(5);
    const lues = images((await importDocx(octets)).doc);
    expect(lues).toHaveLength(5);
    lues.forEach((i, n) => {
      const [f, l, h] = formes[n];
      const lue = i.attrs!.forme as FormeDeTexte;
      expect(lue).toMatchObject({ id: f.id, fond: f.id === 'line' ? lue.fond : f.fond, trait: f.trait, texte: f.texte, ...(f.bouts ? { bouts: f.bouts } : {}), ...(f.adj ? { adj: f.adj } : {}) });
      expect(Math.abs(i.attrs!.width - l) + Math.abs(i.attrs!.height - h), f.id).toBeLessThan(3);
    });
    expect((lues[0].attrs!.forme as FormeDeTexte).taille).toBe(14);
    expect((lues[0].attrs!.forme as FormeDeTexte).encre).toBe('#112233');
  });
  it('prévient quand le format fige les formes', () => {
    const d = doc(image(FORME_NEUVE));
    expect(pertes('odt', d).join()).toContain('formes');
    expect(pertes('docx', d).join()).not.toContain('formes');
  });
});
