import { describe, expect, it } from 'vitest';
import { changerDécimales, codeDepuisFrançais, codeEnFrançais, enSaisie, formater, interpréter, numéroDeDate } from '../../src/formats/sheet/nombres';

const f = (v: number | string | boolean, code?: string) => formater(v, code).texte.replace(/[\u202f\u00a0\u2007]/g, ' ');

describe('écrire un nombre avec un code de format', () => {
  it.each([
    [1234.5, '#,##0.00', '1 234,50'], [1234567, '#,##0', '1 234 567'], [0.5, '#,##0', '1'], [-3.14159, '0.00', '-3,14'], [0.256, '0%', '26%'], [0.256, '0.0%', '25,6%'], [0.12, '0.##%', '12%'],
    [1234.5, '#,##0.00 "€"', '1 234,50 €'], [-5, '0;(0)', '(5)'], [0, '0;-0;"rien"', 'rien'], [12, '000', '012'], [0.5, '#.##', ',5'], [5, '0.0#', '5,0'], [5.678, '0.0#', '5,68'], [1.005, '0.00', '1,01'], [2.5, '0', '3'], [1234567, '0.0,,', '1,2'], [1500, '0.0,"k"', '1,5k'],
    [12345, '0.00E+00', '1,23E+04'], [0.00012, '0.0E+00', '1,2E-04'], [9.996, '0.00E+00', '1,00E+01'], [1.5, '# ?/?', '1 1/2'], [0.333333, '# ??/??', '1/3'], [2, '# ?/?', '2'], [612345678, '00 00 00 00 00', '06 12 34 56 78'], [612345678, '0#" "##" "##" "##" "##', '06 12 34 56 78'],
    [150, '[>100]"beaucoup";0', 'beaucoup'], [50, '[>100]"beaucoup";0', '50'], [12.5, '[$€-40C]0.00', '€12,50'], [-0.001, '0.00', '0,00'], [0.1 + 0.2, 'General', '0,3'], [1e20, 'General', '1E+20'], [123456789012, 'General', '123456789012'],
  ] as [number, string, string][])('%s avec %s donne %s', (v, code, attendu) => expect(f(v, code)).toBe(attendu));

  it('écrit les dates, les heures et les durées en français', () => {
    const d = numéroDeDate(2026, 3, 8, 14, 5, 9);
    expect(d).toBeCloseTo(46089.587, 2);
    expect(f(d, 'dd/mm/yyyy')).toBe('08/03/2026');
    expect(f(d, 'dddd d mmmm yyyy')).toBe('dimanche 8 mars 2026');
    expect(f(d, 'ddd dd mmm yy')).toBe('dim. 08 mars 26');
    expect(f(d, 'hh:mm:ss')).toBe('14:05:09');
    expect(f(d, 'h:mm AM/PM')).toBe('2:05 PM');
    expect(f(1.5, '[h]:mm')).toBe('36:00');
    expect(f(numéroDeDate(2026, 1, 1, 23, 59, 59.9999), 'dd/mm/yyyy hh:mm:ss')).toBe('02/01/2026 00:00:00');
    expect(f(-1, 'dd/mm/yyyy')).toBe('########');
  });

  it('applique la section du texte et les couleurs', () => {
    expect(f('abc', '0;0;0;"<"@">"')).toBe('<abc>');
    expect(f('abc', '0.00')).toBe('abc');
    expect(formater(-5, '0;[Red]-0')).toEqual({ texte: '-5', couleur: '#ff0000' });
    expect(f(true)).toBe('VRAI');
  });
});

describe('comprendre une saisie', () => {
  it.each([
    ['12,5', 12.5, undefined], ['12.5', 12.5, undefined], ['1 234,5', 1234.5, '#,##0.00'], ['-3', -3, undefined], ['3e2', 300, undefined], ['12 %', 0.12, '0%'], ['12,5%', 0.125, '0.00%'], ['12 €', 12, '#,##0 "€"'], ['-1 200,50 €', -1200.5, '#,##0.00 "€"'], ['$5', 5, '"$"#,##0.00'],
    ['vrai', true, undefined], ['08/03/2026', 46089, 'dd/mm/yyyy'], ['2026-03-08', 46089, 'dd/mm/yyyy'], ['8 mars 2026', 46089, 'd mmmm yyyy'], ['mars 2026', 46082, 'mmmm yyyy'], ['14:30', 14.5 / 24, 'hh:mm'], ['14h30', 14.5 / 24, 'hh:mm'], ['08/03/2026 12:00', 46089.5, 'dd/mm/yyyy hh:mm'],
    ['bonjour', 'bonjour', undefined], ["'12", '12', undefined], ['0612345678', '0612345678', undefined], ['01000', '01000', undefined], ['31/02/2026', '31/02/2026', undefined], ['12 rue du Bac', '12 rue du Bac', undefined], ['=A1+1', '=A1+1', undefined], ["'=A1", "'=A1", undefined], ['1.2.3', '1.2.3', undefined],
  ] as [string, unknown, string | undefined][])('« %s »', (saisie, valeur, format) => {
    const r = interpréter(saisie);
    if (typeof valeur === 'number') expect(r.valeur).toBeCloseTo(valeur, 9);
    else expect(r.valeur).toBe(valeur);
    expect(r.format).toBe(format);
  });

  it('une valeur remise dans la barre de formule se relit pareil', () => {
    for (const [saisie, code] of [['12,5'], ['08/03/2026', 'dd/mm/yyyy'], ['08/03/2026 14:30', 'dd/mm/yyyy hh:mm'], ['12%', '0%'], ['14:30:05', 'hh:mm:ss'], ['36:00:00', '[h]:mm'], ["'12"], ["'VRAI"], ['texte'], ['VRAI']]) expect(enSaisie(interpréter(saisie).valeur as string, code)).toBe(saisie);
  });
});

describe('codes à la française', () => {
  it('traduit dans les deux sens', () => {
    expect(codeDepuisFrançais('jj/mm/aaaa')).toBe('dd/mm/yyyy');
    expect(codeDepuisFrançais('# ##0,00 "€"')).toBe('#,##0.00 "€"');
    expect(codeEnFrançais('dddd d mmmm yyyy')).toBe('jjjj j mmmm aaaa');
    expect(codeEnFrançais('#,##0.00')).toBe('# ##0,00');
  });
  it('ajoute et retire une décimale', () => {
    expect(changerDécimales('0', 1)).toBe('0.0');
    expect(changerDécimales('#,##0.00 "€"', -1)).toBe('#,##0.0 "€"');
    expect(changerDécimales('#,##0.0 "€"', -1)).toBe('#,##0 "€"');
    expect(changerDécimales('0%', 1)).toBe('0.0%');
    expect(changerDécimales(undefined, 1, 12.5)).toBe('0.00');
  });
});
