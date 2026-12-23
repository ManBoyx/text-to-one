import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { sheetCodec } from '../../../src/formats/sheet';
import type { SheetDoc } from '../../../src/formats/sheet/model';
import { exportXlsx, importXlsx } from '../../../src/formats/sheet/xlsx';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const exemple = (): SheetDoc => ({
  styles: [
    {}, { b: true, f: '#ffff00', a: 'center', v: 'middle', w: true }, { n: '#,##0.00 "€"' }, { n: '0%', i: true, c: '#ff0000' }, { n: 'dd/mm/yyyy', a: 'right' }, { u: 'double', s: true, p: 'Georgia', t: 18, r: 45, d: 2, a: 'left' },
    { g: { h: { t: 'thin' }, d: { t: 'double', c: '#00ff00' }, b: { t: 'dashed' }, g: { t: 'thick', c: '#0000ff' } }, v: 'top' },
  ],
  feuilles: [
    {
      nom: 'Prix & co', cellules: { A1: 'Produit', B1: 'Prix', C1: 'Total', A2: 'Stylo <bleu> & "rouge"', B2: 1.5, C2: '=B2*10', A3: 'Cahier', B3: 2.25, C3: '=B3*10', B4: '=SOMME(B2:B3)', C4: '=SI(B4>3;"cher";"bon marché")', A5: '=1/0', A6: true, A7: "'=pas une formule", A8: '=SOMME(B2:B3*C2:C3)', A9: 46100, E1: '=TRIER(B2:B3)', E5: '=LET(x;B2;x*2)', A10: 'Avec _x0041_ dedans  ' },
      formats: { A1: 1, B2: 2, B3: 3, A9: 4, C7: 5, D7: 6 }, colonnes: { '0': { l: 180 }, '2': { l: 120 }, '3': { m: true }, '9': { s: 2 } }, lignes: { '0': { h: 40 }, '11': { m: true }, '12': { s: 1 } },
      fusions: ['F1:G2'], figer: { l: 1, c: 2 }, largeurDefaut: 91, hauteurDefaut: 21, sansQuadrillage: true, couleur: '#ff8800', zoom: 120, filtre: { zone: 'A1:C4', colonnes: { '0': { valeurs: ['Stylo', ''] }, '1': { cond: { op: '>=', a: '1,5' } }, '2': { cond: { op: 'contient', a: 'er' } } } },
      regles: [
        { zone: 'B2:B3', type: 'valeur', op: 'entre', a: '1', b: '2,5', style: { b: true, c: '#112233', f: '#ddeeff' } }, { zone: 'A1:A9', type: 'texte', op: 'contient', a: 'sty"lo', style: { f: '#ff0000' }, stop: true }, { zone: 'A1:A9', type: 'formule', a: '=LIGNE(A1)>2', style: { i: true } }, { zone: 'B2:B9', type: 'doublons', style: { c: '#ff0000' } },
        { zone: 'B2:B9', type: 'rang', op: 'bas', n: 3, style: { b: true } }, { zone: 'B2:B9', type: 'moyenne', op: 'dessous', style: { b: true } }, { zone: 'A9', type: 'date', op: 'semaine', style: { b: true } }, { zone: 'C2:C3', type: 'echelle', bornes: [{ t: 'min', c: '#ffffff' }, { t: 'pct', v: 50, c: '#ffff00' }, { t: 'max', c: '#ff0000' }] },
        { zone: 'C2:C3', type: 'barres', bornes: [{ t: 'min' }, { t: 'num', v: 50 }], couleur: '#5b9bd5' }, { zone: 'C2:C3', type: 'icones', jeu: 'feux', bornes: [{ t: 'pct', v: 33 }, { t: 'pct', v: 67 }] },
      ],
      validations: [{ zone: 'A2:A9 C2:C9', type: 'liste', a: 'Stylo;Cahier', aide: 'Choisis' }, { zone: 'B2:B9', type: 'nombre', op: 'entre', a: '0', b: '9,5', erreur: 'Trop', souple: true }, { zone: 'D1', type: 'case' }, { zone: 'D2', type: 'liste', a: '=$A$2:$A$3' }, { zone: 'D3', type: 'date', op: '>', a: '01/01/2026' }],
      notes: { A2: { auteur: 'Zoé', texte: 'à vérifier\ndeux lignes' }, B3: { auteur: 'Ana', texte: 'ok' } }, liens: { A3: 'https://exemple.fr/a?b=1&c=2', B1: '#Autre!A1' },
      objets: [
        { id: 'a', r: 5, c: 1, dx: 3, dy: 4, l: 200, h: 100, image: PNG, alt: 'un point' },
        { id: 'b', r: 5, c: 4, dx: 0, dy: 0, l: 400, h: 300, graphique: { type: 'colonnes', titre: 'Prix', categories: "'Prix & co'!A2:A3", series: [{ nom: "='Prix & co'!B1", valeurs: "'Prix & co'!B2:B3" }, { nom: 'Fixe', valeurs: "'Prix & co'!C2:C3", couleur: '#123456' }], legende: 'bas' } },
        { id: 'c', r: 20, c: 1, dx: 0, dy: 0, l: 150, h: 60, texte: 'Une note\nlibre', fond: '#ffffcc', bord: '#333333' },
      ],
      impression: { papier: 'a4', paysage: true, marges: { haut: 20, droite: 10, bas: 20, gauche: 10 }, ajuster: 'largeur', echelle: 100, quadrillage: true, entetes: false, centrer: true, zone: 'A1:C9', repeter: '1:1', entete: { gauche: '{titre}', centre: '', droite: 'R&D' }, pied: { gauche: '', centre: 'Page {page} sur {pages}', droite: '' } },
    },
    { nom: 'Autre', cellules: { A1: "='Prix & co'!B4+taux", B1: '=SOMME(liste)' }, largeurDefaut: 91, hauteurDefaut: 21, cachee: true },
  ],
  active: 0,
  noms: [{ nom: 'taux', ref: '0,2' }, { nom: 'liste', ref: "'Prix & co'!$B$2:$B$3" }],
});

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
    // Les styles sont rangés dans un autre ordre : on compare ce que porte chaque cellule.
    const net = (d: SheetDoc) => ({
      ...d, styles: undefined,
      feuilles: d.feuilles.map((f) => ({
        ...f, formats: Object.fromEntries(Object.entries(f.formats ?? {}).map(([a, s]) => [a, d.styles[s]])), objets: f.objets?.map((o) => ({ ...o, id: '' })),
        colonnes: Object.fromEntries(Object.entries(f.colonnes ?? {}).map(([k, x]) => [k, { ...x, s: x.s && d.styles[x.s] }])), lignes: Object.fromEntries(Object.entries(f.lignes ?? {}).map(([k, x]) => [k, { ...x, s: x.s && d.styles[x.s] }])),
      })),
    });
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
    await expect(sheetCodec.decode('vieux.xls', new Uint8Array([1]))).rejects.toThrow(/anciens fichiers \.xls/);
    await expect(sheetCodec.decode('photo.png', new Uint8Array([1]))).rejects.toThrow(/photo\.png/);
    await expect(sheetCodec.encode('docx', exemple(), 'x')).rejects.toThrow(/pas disponible/);
  });
});
