import { describe, expect, it } from 'vitest';
import { documentVide } from '../../src/formats/slides/themes';
import { tableau, texteDe, zoneDeTexte, type Paragraph, type TableObject } from '../../src/formats/slides/model';
import { chercher, remplacerDans } from '../../src/renderer/slides/recherche';
import { border, fusionner, insérerColonne, insérerRangée, retirerColonnes, retirerRangées, scinder } from '../../src/renderer/slides/tableaux';

const rempli = (): TableObject => { const t = tableau(3, 3, 0, 0, 300, 90); t.rows.forEach((r, i) => r.cells.forEach((c, j) => { c.text.paragraphs = [{ runs: [{ text: `${i}${j}` }] }]; })); return t; };
const vue = (t: TableObject): string[][] => t.rows.map((r) => r.cells.map((c) => (c.merged ? '×' : texteDe(c.text).replace(/\n/g, '+'))));

describe('tableaux des diapositives', () => {
  it('fusionne une plage en réunissant les textes, puis la scinde', () => {
    const t = rempli();
    fusionner(t, { r0: 0, c0: 0, r1: 1, c1: 1 });
    expect(vue(t)).toEqual([['00+01+10+11', '×', '02'], ['×', '×', '12'], ['20', '21', '22']]);
    expect(t.rows[0].cells[0]).toMatchObject({ colspan: 2, rowspan: 2 });
    scinder(t, 0, 0);
    expect(t.rows.flatMap((r) => r.cells).some((c) => c.merged || c.colspan || c.rowspan)).toBe(false);
  });

  it('insérer dans une fusion l’agrandit ; retirer la réduit sans perdre son texte', () => {
    const t = rempli();
    fusionner(t, { r0: 0, c0: 0, r1: 1, c1: 1 });
    insérerRangée(t, 1);
    insérerColonne(t, 1);
    expect(t.rows[0].cells[0]).toMatchObject({ colspan: 3, rowspan: 3 });
    expect(vue(t)[1].slice(0, 3)).toEqual(['×', '×', '×']);
    expect(t.cols.reduce((a, b) => a + b)).toBeCloseTo(300);
    expect(retirerRangées(t, 0, 0)).toBe(true);
    expect(retirerColonnes(t, 0, 0)).toBe(true);
    expect(t.rows[0].cells[0]).toMatchObject({ colspan: 2, rowspan: 2 });
    expect(texteDe(t.rows[0].cells[0].text)).toContain('00');
    expect(retirerRangées(t, 0, t.rows.length - 1)).toBe(false);
  });

  it('pose un contour autour d’une plage seulement', () => {
    const t = rempli();
    border(t, { r0: 0, c0: 0, r1: 1, c1: 1 }, 'contour', { color: 'tx1', width: 2 });
    expect(Object.keys(t.rows[0].cells[0].borders!).sort()).toEqual(['l', 't']);
    expect(Object.keys(t.rows[1].cells[1].borders!).sort()).toEqual(['b', 'r']);
    expect(t.rows[2].cells[2].borders).toBeUndefined();
  });
});

describe('recherche dans les diapositives', () => {
  it('trouve sans les accents ni les majuscules, même à cheval sur deux morceaux et dans les cellules', () => {
    const doc = documentVide();
    const z = zoneDeTexte(0, 0, 10, 10);
    z.text!.paragraphs = [{ runs: [{ text: 'Un ét' }, { text: 'é chaud', bold: true }] }];
    const t = rempli();
    t.rows[2].cells[1].text.paragraphs = [{ runs: [{ text: 'ETE' }] }];
    doc.slides = [{ id: 'a', objects: [z] }, { id: 'b', objects: [t] }];
    expect(chercher(doc, 'été').map((o) => [o.diapo, o.corps, o.de, o.à])).toEqual([[0, 0, 3, 6], [1, 7, 0, 3]]);
    expect(chercher(doc, 'ETE', true)).toHaveLength(1);
    expect(chercher(doc, '')).toEqual([]);
  });

  it('remplace en gardant l’aspect du premier morceau touché', () => {
    const p: Paragraph = { runs: [{ text: 'Un ét' }, { text: 'é chaud', bold: true }] };
    remplacerDans(p, 3, 6, 'hiver');
    expect(p.runs).toEqual([{ text: 'Un hiver' }, { text: ' chaud', bold: true }]);
    remplacerDans(p, 0, 8, '');
    expect(p.runs).toEqual([{ text: ' chaud', bold: true }]);
  });
});
