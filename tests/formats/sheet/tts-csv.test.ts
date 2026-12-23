import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { csvFromSheet, detectDelimiter, parseCsv, sheetFromCsv, toCsv } from '../../../src/formats/sheet/csv';
import { Classeur } from '../../../src/formats/sheet/classeur';
import { emptySheet, type SheetDoc } from '../../../src/formats/sheet/model';
import { nettoyerClasseur, packSheet, unpackSheet } from '../../../src/formats/sheet/tts';

const exemple = (): SheetDoc => ({
  styles: [{}, { b: true, f: '#ffff00', g: { b: { t: 'thin', c: '#112233' } } }, { a: 'right', n: '#,##0.00 "€"' }],
  feuilles: [
    {
      nom: 'Prix', cellules: { A1: 'Produit', B1: 'Prix', A2: 'Stylo', B2: 1.5, B3: '=SOMME(B2:B2)*2', C1: true }, formats: { A1: 1, B2: 2 }, colonnes: { '0': { l: 180 } }, lignes: { '3': { h: 40, m: true } }, fusions: ['D1:E2'], figer: { l: 1, c: 0 }, couleur: '#ff0000',
      filtre: { zone: 'A1:B3', colonnes: { '0': { valeurs: ['Stylo'] }, '1': { cond: { op: '>', a: '1' } } } }, regles: [{ zone: 'B2:B3', type: 'echelle', bornes: [{ t: 'min', c: '#ffffff' }, { t: 'max', c: '#00ff00' }] }],
      validations: [{ zone: 'A2:A9', type: 'liste', a: 'Stylo;Gomme' }], notes: { A1: { auteur: 'Moi', texte: 'à vérifier' } }, liens: { A2: 'https://exemple.fr' },
      objets: [{ id: 'a', r: 5, c: 1, dx: 3, dy: 4, l: 200, h: 100, image: 'data:image/png;base64,iVBORw0KGgo=' }, { id: 'b', r: 5, c: 5, dx: 0, dy: 0, l: 400, h: 300, graphique: { type: 'colonnes', titre: 'Prix', categories: 'Prix!A2:A3', series: [{ nom: 'Prix!B1', valeurs: 'Prix!B2:B3' }] } }],
    },
    { nom: 'Autre', cellules: { A1: '=Prix!B3' }, cachee: true },
  ],
  active: 0,
  noms: [{ nom: 'total', ref: 'Prix!$B$3' }],
});

describe('format .tts', () => {
  it("relit exactement ce qu'il a enregistré", () => {
    expect(unpackSheet(packSheet(exemple()))).toEqual(exemple());
    expect(new Classeur(exemple()).versDoc()).toEqual(exemple());
  });

  it('ouvre un classeur enregistré avant la version 2', () => {
    const doc = nettoyerClasseur({ rows: 300, cols: 30, cells: { A1: 'Produit', B2: '1,5', B3: '=SOMME(B2:B2)*2', B4: '12/03/2026' }, styles: { A1: { b: true, f: '#ffff00' }, B2: { n: 'eur', a: 'right' }, C9: { i: true } }, colWidths: { '0': 180 } });
    const c = new Classeur(doc);
    expect([c.texte(1, 1).replace(/\s/g, ' '), c.valeur(2, 1), c.texte(3, 1)]).toEqual(['1,50 €', 3, '12/03/2026']);
    expect([c.style(0, 0), c.style(8, 2), c.largeur(0)]).toEqual([{ b: true, f: '#ffff00' }, { i: true }, 180]);
  });

  it("refuse ce qui n'est pas un classeur, avec un message clair", () => {
    expect(() => unpackSheet(new Uint8Array([1, 2, 3]))).toThrow(FormatError);
    expect(() => unpackSheet(zipSync({ 'sheet.json': strToU8('{}') }))).toThrow(/pas un classeur Text to One/);
    const manifeste = (m: object) => strToU8(JSON.stringify(m));
    expect(() => unpackSheet(zipSync({ 'manifest.json': manifeste({ format: 'text-to-one-sheet', version: 99 }), 'sheet.json': strToU8('{}') }))).toThrow(/version plus récente/);
    expect(() => unpackSheet(zipSync({ 'manifest.json': manifeste({ format: 'autre', version: 1 }), 'sheet.json': strToU8('{}') }))).toThrow(FormatError);
    expect(() => unpackSheet(zipSync({ 'manifest.json': manifeste({ format: 'text-to-one-sheet', version: 1 }), 'sheet.json': strToU8('{cassé') }))).toThrow(FormatError);
  });

  it("nettoie un classeur abîmé ou hostile sans rien casser", () => {
    const doc = nettoyerClasseur({
      styles: [{}, { b: 'oui', c: 'rouge', f: '#12345g', a: 'diagonale', t: 9999, extra: 1 }, { b: true, c: '#AABBCC', n: '0%' }],
      feuilles: [{
        nom: 'a/b', cellules: { A1: 'ok', ZZZ99999999: 'x', '__proto__': 'x', B2: 12, C3: null, D5: { x: 1 }, 'a1b': 'x', d4: 'minuscule' }, formats: { A1: 1, B1: 2, C1: 99, D1: -1, 'pas une adresse': 1 }, colonnes: { '0': { l: 99999 }, x: { l: 5 }, '1': { l: 'large' } },
        fusions: ['A1:B2', 'n’importe quoi', 'C3'], regles: [{ zone: '!!', type: 'valeur' }, { zone: 'A1', type: 'inconnu' }], liens: { A1: 'javascript:alert(1)' }, objets: [{ image: 'http://exemple.fr/x.png' }, null, { graphique: { type: 'nope' } }], figer: { l: -4 },
      }, { nom: 'A B' }, 'rien'],
      active: 42,
    });
    expect(doc.styles).toEqual([{}, { t: 400 }, { b: true, c: '#AABBCC', n: '0%' }]);
    expect(doc.feuilles[0]).toEqual({ nom: 'a b', cellules: { A1: 'ok', B2: 12, D4: 'minuscule' }, formats: { A1: 1, B1: 2 }, colonnes: { '0': { l: 1500 } }, fusions: ['A1:B2'] });
    expect(doc.feuilles.map((f) => f.nom)).toEqual(['a b', 'A B 2', 'Feuille 1']);
    expect(doc.active).toBe(2);
    expect(nettoyerClasseur(null)).toEqual(emptySheet());
    expect(nettoyerClasseur('texte')).toEqual(emptySheet());
  });
});

describe('CSV', () => {
  it('devine le séparateur', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('"a;b",c')).toBe(',');
    expect(detectDelimiter('seul')).toBe(',');
  });

  it('lit les guillemets, les séparateurs et les retours à la ligne dans les champs', () => {
    expect(parseCsv('a;"b;c";"il dit ""oui"""\r\n1;"deux\nlignes";3\n', ';')).toEqual([
      ['a', 'b;c', 'il dit "oui"'],
      ['1', 'deux\nlignes', '3'],
    ]);
    expect(parseCsv('a,b\n\n1,2')).toEqual([['a', 'b'], [''], ['1', '2']]);
    expect(parseCsv('')).toEqual([]);
  });

  it('écrit du CSV lisible par Excel en français', () => {
    const csv = toCsv([['a', 'b;c', 'il dit "oui"'], ['1', '2,5', '']]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿a;"b;c";"il dit ""oui"""\r\n1;2,5;\r\n');
    expect(parseCsv(csv.slice(1))).toEqual([['a', 'b;c', 'il dit "oui"'], ['1', '2,5', '']]);
  });

  it("ouvre un CSV et comprend les nombres, à la française comme à l'anglaise", () => {
    const lu = (t: string) => sheetFromCsv(t).doc.feuilles[0].cellules;
    expect(lu('\uFEFFNom;Prix\nStylo;1,5\n')).toEqual({ A1: 'Nom', B1: 'Prix', A2: 'Stylo', B2: 1.5 });
    expect(lu('Nom,Prix\nStylo,1.5\nGomme,"2,5"\nLot,"1,234.5"\nCode,007')).toEqual({ A1: 'Nom', B1: 'Prix', A2: 'Stylo', B2: 1.5, A3: 'Gomme', B3: 2.5, A4: 'Lot', B4: 1234.5, A5: 'Code', B5: '007' });
    expect(lu('sep=;\na;b')).toEqual({ A1: 'a', B1: 'b' });
  });

  it("exporte ce qui s'affiche, pas les formules, sans lignes ni colonnes vides", () => {
    const doc = exemple();
    doc.feuilles[0].cellules.A3 = 46089;
    doc.styles.push({ n: 'dd/mm/yyyy' });
    doc.feuilles[0].formats!.A3 = 3;
    expect(csvFromSheet(doc)).toBe('\uFEFFProduit;Prix;VRAI\r\nStylo;1,5;\r\n08/03/2026;3;\r\n');
    expect(csvFromSheet(emptySheet())).toBe('\uFEFF\r\n');
  });
});
