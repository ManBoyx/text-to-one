// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { exporterOds } from '../../../src/formats/sheet/ods-ecrire';
import { depuisOdf, versOdf } from '../../../src/formats/sheet/ods-formules';
import { importerOds } from '../../../src/formats/sheet/ods-lire';
import { écrireFormatOdf, lireFormatOdf } from '../../../src/formats/odf/nombres';
import { ESPACES_ODF } from '../../../src/formats/odf/paquet';
import { analyserXml, attr } from '../../../src/formats/xml';
import { exemple, net } from './exemple';

describe('formules OpenDocument', () => {
  it('se traduisent dans les deux sens', () => {
    for (const [nôtre, odf] of [
      ['=SOMME(A1:B2;$C$3)+0,5', 'of:=SUM([.A1:.B2];[.$C$3])+0.5'],
      ["=SI('Ma feuille'!A1>1;\"a;b,c\";Autre!B2)", "of:=IF([$'Ma feuille'.A1]>1;\"a;b,c\";[$Autre.B2])"],
      ['=SOMME(A:A)', 'of:=SUM([.A:.A])'],
      ['=JOINDRE.TEXTE("-";VRAI;A1:A3)', 'of:=COM.MICROSOFT.TEXTJOIN("-";TRUE;[.A1:.A3])'],
      ['={1;2|3;4}', 'of:={1;2|3;4}'],
    ]) {
      expect(versOdf(nôtre)).toBe(odf);
      expect(depuisOdf(odf)).toBe(nôtre);
    }
    expect(depuisOdf("of:=LEGACY.NORMSDIST([.A1])+['file:///tmp/x.ods'#$Feuille1.B2]")).toBe("=LOI.NORMALE.STANDARD(A1)+'[x.ods]Feuille1'!B2");
    expect(depuisOdf('oooc:=SUM([.A1:.A2];1.5)')).toBe('=SOMME(A1:A2;1,5)');
  });
});

describe('formats de nombre OpenDocument', () => {
  it('se relisent comme ils ont été écrits', () => {
    for (const code of ['0', '0.00', '#,##0', '#,##0.00 "€"', '0%', '0.0%', 'dd/mm/yyyy', 'd mmmm yyyy', 'dddd d mmm yy', 'hh:mm:ss', '[h]:mm', 'mm:ss.0', 'h:mm AM/PM', '0.00E+00', '# ??/??', '@', '#,##0.00;[Red]-#,##0.00', '0;-0;"zéro"', '[>=1000]0.0,"k";0', '00 00 00 00 00', '0.0##', '"N°" 0000']) {
      const xml = analyserXml(`<x ${ESPACES_ODF}>${écrireFormatOdf(code, 'N1')}</x>`).documentElement;
      const styles = new Map(Array.from(xml.children).map((e) => [attr(e, 'name'), e]));
      expect(lireFormatOdf(styles.get('N1')!, (n) => styles.get(n)), code).toBe(code);
    }
  });
});

describe('classeur OpenDocument', () => {
  it('retrouve un classeur complet après un aller-retour', () => {
    const { doc, warnings } = importerOds(exporterOds(exemple(), 'Prix'));
    expect(warnings).toEqual([]);
    const attendu = net(exemple());
    // Ce format ne sait pas arrêter les règles suivantes.
    for (const g of attendu.feuilles[0].regles!) delete g.stop;
    expect(net(doc)).toEqual(attendu);
  });

  it('lit un classeur en un seul fichier XML', () => {
    const t = `<?xml version="1.0"?><office:document ${ESPACES_ODF}><office:body><office:spreadsheet><table:table table:name="A"><table:table-column table:number-columns-repeated="1024"/><table:table-row table:number-rows-repeated="2"><table:table-cell office:value-type="float" office:value="2.5" table:number-columns-repeated="2"><text:p>2,5</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="1048574"><table:table-cell table:number-columns-repeated="1024"/></table:table-row></table:table></office:spreadsheet></office:body></office:document>`;
    expect(importerOds(new TextEncoder().encode(t)).doc.feuilles[0].cellules).toEqual({ A1: 2.5, B1: 2.5, A2: 2.5, B2: 2.5 });
  });

  it("refuse ce qui n'est pas un classeur", () => {
    expect(() => importerOds(new Uint8Array([1, 2, 3]))).toThrow(FormatError);
    expect(() => importerOds(new TextEncoder().encode(`<office:document ${ESPACES_ODF}><office:body><office:text/></office:body></office:document>`))).toThrow(/OpenDocument valide/);
  });
});
