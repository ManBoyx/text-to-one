import type { JSONContent } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeDocument, encodeDocument } from '../../src/formats';
import { graphiqueEnAdresse, type Graphique } from '../../src/shared/graphiques';

const graphique: Graphique = { type: 'colonnes', catégories: ['Lun', 'Mar'], séries: [{ nom: 'Pluie', valeurs: [3, 5.5] }, { nom: 'Soleil', valeurs: [7, null] }], légende: 'bas', titre: 'Météo' };
const image = (g: Graphique | null): JSONContent => ({ type: 'image', attrs: { src: graphiqueEnAdresse(g ?? graphique, 400, 240), alt: 'Le temps', width: 400, height: 240, ...(g ? { graphique: g } : {}) } });
const doc: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Avant ' }, image(graphique)] }, { type: 'paragraph', content: [image({ ...graphique, type: 'secteurs', titre: 'Parts' })] }] };
const images = (n: JSONContent): JSONContent[] => (n.type === 'image' ? [n] : (n.content ?? []).flatMap(images));

describe('graphiques dans un document texte', () => {
  it('un .docx contient de vrais graphiques, avec leur classeur, et se relit', async () => {
    const octets = await encodeDocument('docx', doc, 'a');
    const f = unzipSync(octets);
    expect(Object.keys(f).filter((n) => /(charts|embeddings|media)\/.*[^/]$/.test(n)).sort()).toEqual(['word/charts/_rels/chart1.xml.rels', 'word/charts/_rels/chart2.xml.rels', 'word/charts/chart1.xml', 'word/charts/chart2.xml', 'word/embeddings/Classeur1.xlsx', 'word/embeddings/Classeur2.xlsx']);
    const liens = strFromU8(f['word/_rels/document.xml.rels']);
    for (const [, id] of strFromU8(f['word/document.xml']).matchAll(/r:id="(rIdG[^"]+)"/g)) expect(liens).toContain(`Id="${id}"`);
    expect(liens).not.toContain('media/');
    const lues = images((await decodeDocument('a.docx', octets)).doc);
    expect(lues.map((i) => i.attrs?.graphique)).toMatchObject([{ type: 'colonnes', titre: 'Météo', catégories: ['Lun', 'Mar'], séries: [{ nom: 'Pluie', valeurs: [3, 5.5] }, { nom: 'Soleil', valeurs: [7, null] }] }, { type: 'secteurs', titre: 'Parts' }]);
    expect(lues[0].attrs).toMatchObject({ alt: 'Le temps', width: 400, height: 240 });
  });

  it('se garde en .odt et en .tto', async () => {
    for (const kind of ['odt', 'tto'] as const) {
      const lu = images((await decodeDocument(`a.${kind}`, await encodeDocument(kind, doc, 'a'))).doc);
      expect(lu.map((i) => i.attrs?.graphique), kind).toMatchObject([{ type: 'colonnes', titre: 'Météo', catégories: ['Lun', 'Mar'], séries: [{ nom: 'Pluie', valeurs: [3, 5.5] }, { nom: 'Soleil', valeurs: [7, null] }] }, { type: 'secteurs' }]);
      expect(lu[0].attrs).toMatchObject({ width: 400, height: 240 });
    }
  });
});
