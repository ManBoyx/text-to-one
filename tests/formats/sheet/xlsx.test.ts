import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { sheetCodec } from '../../../src/formats/sheet';
import type { SheetDoc } from '../../../src/formats/sheet/model';
import { exportXlsx, importXlsx } from '../../../src/formats/sheet/xlsx';
import { exemple, net } from './exemple';

const ENTÊTE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const classeurExcel = (extra: Record<string, string> = {}, feuille = '', stylesXml = ''): Uint8Array =>
  zipSync(
    Object.fromEntries(
      Object.entries({
        'xl/workbook.xml': `${ENTÊTE}<workbook ${NS}><sheets><sheet name="Données" sheetId="1" r:id="rId3"/></sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `${ENTÊTE}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
        'xl/worksheets/sheet1.xml': `${ENTÊTE}<worksheet ${NS}>${feuille}</worksheet>`,
        ...(stylesXml ? { 'xl/styles.xml': `${ENTÊTE}<styleSheet ${NS}>${stylesXml}</styleSheet>` } : {}),
        ...extra,
      }).map(([n, c]) => [n, strToU8(c)]),
    ),
  );

describe('export Excel', () => {
  const fichiers = unzipSync(exportXlsx(exemple()));
  const feuille = strFromU8(fichiers['xl/worksheets/sheet1.xml']);

  it('écrit une archive Excel complète', () => {
    for (const nom of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/drawings/drawing1.xml', 'xl/charts/chart1.xml', 'xl/media/image1.png', 'xl/comments1.xml', 'xl/drawings/vmlDrawing1.vml']) expect(fichiers[nom], nom).toBeDefined();
    const classeur = strFromU8(fichiers['xl/workbook.xml']);
    expect(classeur).toContain('name="Prix &amp; co"');
    expect(classeur).toContain('state="hidden"');
    expect(classeur).toContain("<definedName name=\"_xlnm.Print_Area\" localSheetId=\"0\">'Prix &amp; co'!$A$1:$C$9</definedName>");
  });

  it("écrit les formules en anglais, avec leur résultat déjà calculé", () => {
    expect(feuille).toContain('<f>B2*10</f><v>15</v>');
    expect(feuille).toContain('<f>SUM(B2:B3)</f><v>3.75</v>');
    expect(feuille).toContain('t="str"><f>IF(B4&gt;3,&quot;cher&quot;,&quot;bon marché&quot;)</f><v>cher</v>');
    expect(feuille).toContain('t="e"><f>1/0</f><v>#DIV/0!</v>');
    expect(feuille).toContain('<f t="array" ref="A8">SUM(B2:B3*C2:C3)</f>');
    expect(feuille).toContain('<f t="array" ref="E1:E2">_xlfn._xlws.SORT(B2:B3)</f><v>1.5</v>');
    expect(feuille).toContain('<c r="E2"><v>2.25</v></c>');
    expect(feuille).toContain('<f>_xlfn.LET(_xlpm.x,B2,_xlpm.x*2)</f><v>3</v>');
  });
});

describe('import Excel', () => {
  it('retrouve un classeur complet après un aller-retour', () => {
    const { doc, warnings } = importXlsx(exportXlsx(exemple()));
    expect(warnings).toEqual([]);
    expect(net(doc)).toEqual(net(exemple()));
  });

  it('lit un classeur écrit comme Excel : chaînes partagées, formules partagées, booléens, styles, colonnes entières', () => {
    const octets = classeurExcel(
      { 'xl/sharedStrings.xml': `${ENTÊTE}<sst ${NS}><si><t>Nom</t></si><si><r><t>Gras </t></r><r><t>et suite</t></r></si></sst>` },
      '<cols><col min="1" max="2" width="20" customWidth="1"/></cols><sheetData>' +
        '<row r="1"><c r="A1" t="s" s="1"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2" s="2"><v>0.256</v></c><c r="B2" t="b"><v>1</v></c><c r="C2"><f>_xlfn.CONCAT(A1,"x")</f><v>Nomx</v></c></row>' +
        '<row r="3"><c r="A3"><f t="shared" ref="A3:A4" si="0">SUM(A1:A2)</f><v>0.256</v></c><c r="D3"><f>A:A*2</f><v>0.512</v></c></row>' +
        '<row r="4"><c r="A4"><f t="shared" si="0"/><v>0.512</v></c><c r="B4"><f>CELL("width",A1)</f><v>20</v></c></row>' +
        '</sheetData><mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>',
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFC0392B"/><sz val="11"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills>' +
        '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0"/><xf numFmtId="0" fontId="1" fillId="2"><alignment horizontal="center"/></xf><xf numFmtId="9" fontId="0" fillId="0"/></cellXfs>',
    );
    const { doc } = importXlsx(octets);
    const [f] = doc.feuilles;
    expect(f.cellules).toEqual({ A1: 'Nom', B1: 'Gras et suite', A2: 0.256, B2: true, C2: '=CONCAT(A1;"x")', A3: '=SOMME(A1:A2)', A4: '=SOMME(A2:A3)', D3: '=$A3*2', B4: '=CELL("width";A1)' });
    expect(f.resultats).toEqual({ B4: 20 });
    expect([doc.styles[f.formats!.A1], doc.styles[f.formats!.A2]]).toEqual([{ b: true, c: '#c0392b', f: '#ffff00', a: 'center' }, { n: '0%' }]);
    expect(f.colonnes).toEqual({ '0': { l: 140 }, '1': { l: 140 } });
    expect(f.fusions).toEqual(['A1:B1']);
  });

  it('reprend toutes les feuilles, et les tableaux d’Excel comme de simples zones', () => {
    const octets = zipSync({
      'xl/workbook.xml': strToU8(`${ENTÊTE}<workbook ${NS}><sheets><sheet name="A" sheetId="1" r:id="rId1"/><sheet name="B" sheetId="2" r:id="rId2"/></sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`${ENTÊTE}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`),
      'xl/worksheets/sheet1.xml': strToU8(`${ENTÊTE}<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="str"><v>Prix HT</v></c><c r="B1" t="str"><v>TTC</v></c></row><row r="2"><c r="A2"><v>10</v></c><c r="B2"><f>Ventes[[#This Row],[Prix HT]]*1.2</f><v>12</v></c></row></sheetData></worksheet>`),
      'xl/worksheets/_rels/sheet1.xml.rels': strToU8(`${ENTÊTE}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/table" Target="../tables/table1.xml"/></Relationships>`),
      'xl/tables/table1.xml': strToU8(`${ENTÊTE}<table ${NS} displayName="Ventes" ref="A1:B2"><autoFilter ref="A1:B2"/><tableColumns count="2"><tableColumn id="1" name="Prix HT"/><tableColumn id="2" name="TTC"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>`),
      'xl/worksheets/sheet2.xml': strToU8(`${ENTÊTE}<worksheet ${NS}><sheetData><row r="1"><c r="A1"><f>SUM(Ventes[TTC])</f><v>12</v></c><c r="ZZZ1"><v>2</v></c></row></sheetData></worksheet>`),
    });
    const { doc } = importXlsx(octets);
    expect(doc.feuilles.map((f) => f.cellules)).toEqual([{ A1: 'Prix HT', B1: 'TTC', A2: 10, B2: '=A2*1,2' }, { A1: '=SOMME(A!B2)' }]);
    expect(doc.feuilles[0].filtre).toEqual({ zone: 'A1:B2', colonnes: {} });
    expect(doc.styles[doc.feuilles[0].formats!.A1]).toMatchObject({ b: true, c: '#ffffff' });
  });

  it("refuse ce qui n'est pas un classeur Excel, sans planter", () => {
    expect(() => importXlsx(new Uint8Array([1, 2, 3]))).toThrow(FormatError);
    expect(() => importXlsx(zipSync({ 'texte.txt': strToU8('x') }))).toThrow(/pas un classeur Excel valide/);
    expect(() => importXlsx(classeurExcel({ 'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' }))).toThrow(/endommagé/);
    expect(() => importXlsx(zipSync({ 'xl/workbook.xml': strToU8(`${ENTÊTE}<workbook ${NS}><sheets><sheet name="A" sheetId="1" r:id="rId9"/></sheets></workbook>`) }))).toThrow(FormatError);
    const bombe = '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]>';
    expect(() => importXlsx(classeurExcel({ 'xl/workbook.xml': `${ENTÊTE}${bombe}<workbook ${NS}><sheets><sheet name="&b;" sheetId="1" r:id="rId3"/></sheets></workbook>` }))).toThrow(/endommagé/);
  });
});

describe('codec du tableur', () => {
  it('écrit et relit chaque format', async () => {
    const doc = exemple();
    const tts = await sheetCodec.encode('tts', doc, 'x');
    expect(await sheetCodec.decode('Budget.tts', tts)).toEqual({ doc, warnings: [], native: true });
    const xlsx = await sheetCodec.decode('Budget.xlsx', await sheetCodec.encode('xlsx', doc, 'x'));
    expect(xlsx.native).toBe(false);
    expect(xlsx.doc.feuilles[0].cellules).toEqual(doc.feuilles[0].cellules);
    const csv = await sheetCodec.decode('Budget.CSV', await sheetCodec.encode('csv', { styles: [{}], feuilles: [{ nom: 'F', cellules: { A1: 'a', B1: 2.5 } }], active: 0 }, 'x'));
    expect(csv.doc.feuilles[0].cellules).toEqual({ A1: 'a', B1: 2.5 });
    expect(csv.native).toBe(false);
  });

  it("explique pourquoi un fichier ne s'ouvre pas", async () => {
    await expect(sheetCodec.decode('vieux.xls', new Uint8Array([0, 1, 2, 0, 0, 3]))).rejects.toThrow(/vieux\.xls/);
    await expect(sheetCodec.decode('photo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1]))).rejects.toThrow(/photo\.png/);
    await expect(sheetCodec.encode('docx', exemple(), 'x')).rejects.toThrow(/pas disponible/);
  });
});
