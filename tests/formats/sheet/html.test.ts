// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sheetCodec } from '../../../src/formats/sheet';
import { exporterHtml, importerHtmlTableur, lireTableaux } from '../../../src/formats/sheet/html';
import type { SheetDoc } from '../../../src/formats/sheet/model';
import { exemple } from './exemple';

describe('page web', () => {
  it('garde les valeurs, l’allure et les fusions', () => {
    const doc: SheetDoc = {
      active: 0, styles: [{}, { b: true, c: '#ff0000', f: '#ffff00', a: 'center', t: 14, p: 'Georgia', g: { b: { t: 'medium', c: '#0000ff' } } }, { n: '#,##0.00 "€"' }, { w: true, v: 'top', i: true, u: 'simple' }],
      feuilles: [{ nom: 'Prix', cellules: { A1: 'Titre', A2: 1234.5, B2: '=A2*2', A3: 'deux\nlignes' }, formats: { A1: 1, A2: 2, B2: 2, A3: 3 }, fusions: ['A1:B1'], colonnes: { 0: { l: 150 } } }],
    };
    const { doc: relu } = importerHtmlTableur(exporterHtml(doc, 'Essai'));
    const f = relu.feuilles[0];
    expect(f.cellules).toEqual({ A1: 'Titre', A2: 1234.5, B2: 2469, A3: 'deux\nlignes' });
    expect(f.fusions).toEqual(['A1:B1']);
    expect(f.colonnes?.[0].l).toBe(150);
    expect(relu.styles[f.formats!.A1]).toEqual(doc.styles[1]);
    expect(relu.styles[f.formats!.A2].n).toBe('#,##0.00 "€"');
    expect(relu.styles[f.formats!.A3]).toMatchObject(doc.styles[3]);
  });

  it('n’écrit rien d’exécutable', () => {
    const page = exporterHtml({ active: 0, styles: [{}, { p: '"><script>x' }], feuilles: [{ nom: '<b>', cellules: { A1: '<script>alert(1)</script>' }, formats: { A1: 1 }, liens: { A1: 'javascript:alert(1)' } }, { nom: 'x', cellules: {} }] }, '</title><script>');
    expect(page).not.toMatch(/<script|javascript:|<b>/);
  });

  it('lit ce que LibreOffice, Excel et Google Sheets mettent dans le presse-papiers', () => {
    const [lo] = lireTableaux('<table><colgroup width="120"></colgroup><tr><td sdval="0.5" sdnum="1036;1036;0%"><b>50%</b></td><td align="right" bgcolor="#FFFF00"><font color="#FF0000">x</font></td></tr></table>');
    expect(lo.cellules[0]).toMatchObject({ contenu: 0.5, style: { n: '0%', b: true } });
    expect(lo.cellules[1]).toMatchObject({ contenu: 'x', style: { a: 'right', f: '#ffff00', c: '#ff0000' } });
    const [excel] = lireTableaux('<style><!--td{mso-number-format:General;font-size:11.0pt} .xl65{mso-number-format:"\\#\\,\\#\\#0\\.00";border:.5pt solid windowtext;font-weight:700}--></style><table><tr><td class=xl65>1 234,50</td><td>=1+1</td></tr></table>');
    expect(excel.cellules[0]).toMatchObject({ contenu: 1234.5, style: { b: true, n: '#,##0.00', g: { h: { t: 'thin' } } } });
    expect(excel.cellules[1].contenu).toBe("'=1+1");
    const [google] = lireTableaux(`<table><tr><td data-sheets-value='{"1":3,"3":46100}'>19/03/2026</td><td data-sheets-value='{"1":2,"2":"007"}'>007</td></tr></table>`);
    expect(google.cellules.map((c) => c.contenu)).toEqual([46100, '007']);
  });

  it('refuse une page sans tableau', () => expect(() => importerHtmlTableur('<p>rien</p>')).toThrow(/tableau/));
});

describe('pertes annoncées', () => {
  it('disent ce que chaque format ne garde pas', () => {
    expect(sheetCodec.pertes!('tts', exemple())).toEqual([]);
    expect(sheetCodec.pertes!('csv', exemple()).join()).toMatch(/autres feuilles.*mise en forme.*formules/);
    expect(sheetCodec.pertes!('xls', exemple()).join()).toMatch(/couleurs/);
  });

  it('laisse les textes longs déborder et dessine les cases à cocher, sans rien perdre à la relecture', () => {
    const doc = { active: 0, styles: [{}], feuilles: [{ nom: 'F', cellules: { A1: 'Un titre bien plus long que sa colonne', A2: 'Un autre titre bien trop long', B2: 'voisin', C1: true }, validations: [{ zone: 'C1', type: 'case' as const }] }] };
    const page = exporterHtml(doc, 'Essai');
    expect(page.match(/overflow:visible/g)).toHaveLength(1);
    expect(page).toContain('<path d="M4.5');
    expect(importerHtmlTableur(page).doc.feuilles[0].cellules.A1).toBe('Un titre bien plus long que sa colonne');
  });
});
