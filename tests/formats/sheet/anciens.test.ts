// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sheetCodec } from '../../../src/formats/sheet';
import type { SheetDoc } from '../../../src/formats/sheet/model';

const enOctets = (t: string) => new TextEncoder().encode(t);

describe('anciens formats', () => {
  it('lit un classeur Excel 97-2003 avec son allure', async () => {
    // Ce fichier est le classeur d'exemple, enregistré en .xls par LibreOffice.
    const { doc } = await sheetCodec.decode('ancien.xls', new Uint8Array(readFileSync('tests/formats/sheet/ancien.xls')));
    const f = doc.feuilles[0];
    expect(f.cellules).toMatchObject({ A1: 'Produit', B2: 1.5, C2: '=B2*10', B4: '=SOMME(B2:B3)', A6: true });
    expect(doc.styles[f.formats!.A1]).toMatchObject({ b: true, f: '#ffff00', a: 'center', v: 'middle', w: true });
    expect(doc.styles[f.formats!.A9].n).toMatch(/dd\/mm\/yyyy/i);
    expect(doc.styles[f.formats!.D7].g).toMatchObject({ d: { t: 'double' }, g: { t: 'thick', c: '#0000ff' } });
    expect(f.fusions).toEqual(['F1:G2']);
    expect(f.lignes?.[0].h).toBe(40);
    expect(f.colonnes?.[3].m).toBe(true);
  });

  it('écrit un .xls qui garde les valeurs calculées, les formats, les fusions et les largeurs', async () => {
    const doc: SheetDoc = {
      active: 0, styles: [{}, { n: '0.00' }], noms: [{ nom: 'taux', ref: 'Un!$A$1' }],
      feuilles: [{ nom: 'Un', cellules: { A1: 2.5, B1: 'été', C1: true, A2: '=SOMME(A1;1)*taux', B2: '=SI(A1>2;"grand";"petit")' }, formats: { A1: 1 }, fusions: ['C3:D4'], colonnes: { 1: { l: 140 } } }, { nom: 'Deux', cellules: { A1: '=Un!A1' }, cachee: true }],
    };
    const relu = (await sheetCodec.decode('x.xls', await sheetCodec.encode('xls', doc, 'x'))).doc;
    expect(relu.feuilles.map((f) => f.cellules)).toEqual([{ A1: 2.5, B1: 'été', C1: true, A2: 8.75, B2: 'grand' }, { A1: 2.5 }]);
    expect(relu.styles[relu.feuilles[0].formats!.A1].n).toBe('0.00');
    expect(relu.feuilles[0].fusions).toEqual(['C3:D4']);
    expect(relu.feuilles[1].cachee).toBe(true);

    expect(Math.abs((relu.feuilles[0].colonnes?.[1].l ?? 0) - 140)).toBeLessThan(6);
  });

  it('reconnaît le contenu plutôt que l’extension', async () => {
    expect((await sheetCodec.decode('releve.xls', enOctets('<html><table><tr><td>Total</td><td>12,5</td></tr></table></html>'))).doc.feuilles[0].cellules).toEqual({ A1: 'Total', B1: 12.5 });
    expect((await sheetCodec.decode('releve.xls', enOctets('<table><tr><td>7</td></tr></table>'))).doc.feuilles[0].cellules).toEqual({ A1: 7 });
    expect((await sheetCodec.decode('releve.xls', enOctets('a\tb\n1\t2'))).doc.feuilles[0].cellules).toEqual({ A1: 'a', B1: 'b', A2: 1, B2: 2 });
  });

  it('lit .slk et .dif', async () => {
    expect((await sheetCodec.decode('x.slk', enOctets('ID;PWXL;N;E\nC;Y1;X1;K"a"\nC;Y1;X2;K5\nE\n'))).doc.feuilles[0].cellules).toEqual({ A1: 'a', B1: 5 });
    expect((await sheetCodec.decode('x.dif', enOctets('TABLE\n0,1\n"EXCEL"\nVECTORS\n0,1\n""\nTUPLES\n0,2\n""\nDATA\n0,0\n""\n-1,0\nBOT\n1,0\n"a"\n0,5\nV\n-1,0\nEOD\n'))).doc.feuilles[0].cellules).toMatchObject({ A1: 'a', B1: 5 });
  });
});
