import { describe, expect, it } from 'vitest';
import { Classeur } from '../../../src/formats/sheet/classeur';
import { enToFrFormula, frToEnFormula, intersecter } from '../../../src/formats/sheet/formula';
import { emptySheet, lireZone, parseAddress, type FeuilleDoc, type SheetDoc } from '../../../src/formats/sheet/model';

const doc = (cellules: FeuilleDoc['cellules'], extra: Partial<FeuilleDoc> = {}): SheetDoc => ({ styles: [{}, { b: true }], feuilles: [{ nom: 'Feuille 1', cellules, ...extra }], active: 0 });
const z = (t: string) => lireZone(t)!;
const lire = (c: Classeur, a: string, f = c.f) => { const { r1, c1 } = z(a); const v = c.valeur(r1, c1, f); return typeof v === 'object' && v ? v.error : v; };
const texte = (c: Classeur, a: string) => c.texte(z(a).r1, z(a).c1).replace(/[\u202f\u00a0]/g, ' ');
const écrire = (c: Classeur, a: string, t: string) => c.saisir(z(a).r1, z(a).c1, t);
const formule = (c: Classeur, a: string, f = c.f) => c.contenu(z(a).r1, z(a).c1, f);

describe('saisir et calculer', () => {
  it('calcule en français, sur plusieurs feuilles', () => {
    const c = new Classeur(doc({ A1: 10, A2: 2.5, A3: '=SOMME(A1:A2)', B1: '=SI(A1>5;"grand";"petit")' }));
    expect(lire(c, 'A3')).toBe(12.5);
    expect(lire(c, 'B1')).toBe('grand');
    c.ajouterFeuille();
    écrire(c, 'A1', "='Feuille 1'!A3*2");
    expect(lire(c, 'A1')).toBe(25);
    c.renommerFeuille('Budget 2026', 0);
    expect(formule(c, 'A1')).toBe("='Budget 2026'!A3*2");
    expect(lire(c, 'A1')).toBe(25);
  });
  it('calcule vite des zones qui vont jusqu’au bas de la feuille', { timeout: 20000 }, () => {
    const f = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [[`A${i + 2}`, i], [`B${i + 2}`, i * 10], ...(i < 50 ? [[`F${i + 2}`, `=RECHERCHEV(${i};$A$2:$D$1048576;2;1)`]] : [])]).flat()) as FeuilleDoc['cellules'];
    const c = new Classeur(doc({ ...f, H1: '=SOMME(B2:B1048576)', H2: '=LIGNES(A2:A1048576)', J1: "=NB('Feuille 1'!A2:XFD1048576)*0+7" }));
    expect(lire(c, 'F50')).toBe(480);
    expect([lire(c, 'H1'), lire(c, 'H2')]).toEqual([199000, 1048575]);
    // Une valeur écrite bien plus bas compte aussitôt, et l'annulation la retire.
    écrire(c, 'B12000', '1000');
    c.valider();
    expect(lire(c, 'H1')).toBe(200000);
    expect(formule(c, 'H1')).toBe('=SOMME(B2:B1048576)');
    c.annuler();
    expect(lire(c, 'H1')).toBe(199000);
    c.rétablir();
    expect(lire(c, 'H1')).toBe(200000);
  });
  it('comprend dates, montants, pourcentages et noms de fonctions anglais ou accentués', () => {
    const c = new Classeur();
    écrire(c, 'A1', '08/03/2026');
    écrire(c, 'A2', '=A1+30');
    écrire(c, 'B1', '1 200,50 €');
    écrire(c, 'B2', '=B1*2');
    écrire(c, 'C1', '12%');
    écrire(c, 'C2', '=sum(1;2)+ANNÉE(A1)');
    écrire(c, 'D1', '=MOYENNE(1;2');
    expect(texte(c, 'A2')).toBe('07/04/2026');
    expect(texte(c, 'B2')).toBe('2 401,00 €');
    expect(lire(c, 'C1')).toBe(0.12);
    expect(lire(c, 'C2')).toBe(2029);
    expect(formule(c, 'C2')).toBe('=SOMME(1;2)+ANNEE(A1)');
    expect(lire(c, 'D1')).toBe(1.5);
    expect(c.saisie(0, 0)).toBe('08/03/2026');
    écrire(c, 'C1', '15');
    expect(lire(c, 'C1')).toBe(0.15);
  });
  it('garde les textes tels quels', () => {
    const c = new Classeur();
    écrire(c, 'A1', "'12");
    écrire(c, 'A2', "'=A1");
    écrire(c, 'A3', '0612345678');
    expect([lire(c, 'A1'), lire(c, 'A2'), lire(c, 'A3')]).toEqual(['12', '=A1', '0612345678']);
    expect(c.saisie(0, 0)).toBe("'12");
    expect(c.saisie(1, 0)).toBe("'=A1");
    écrire(c, 'B1', '=SI(ESTTEXTE(A1);"texte";"nombre")&"/"&NBCAR(A2)');
    expect(lire(c, 'B1')).toBe('texte/3');
  });
  it('calcule les fonctions ajoutées', () => {
    const c = new Classeur(doc({ A1: 3, A2: 1, A3: 2, A4: 2, B1: 'a', B2: 'b', B3: 'a', B4: 'c' }));
    const e = (f: string) => { const v = c.évaluer(f); return v && typeof v === 'object' && 'error' in v ? v.error : v; };
    expect(e('RANG(3;A1:A4)')).toBe(1);
    expect(e('MOYENNE.RANG(2;A1:A4)')).toBe(2.5);
    expect(e('MODE(A1:A4)')).toBe(2);
    expect(e('MOYENNE.SI.ENS(A1:A4;B1:B4;"a";A1:A4;">2")')).toBe(3);
    expect(e('RECHERCHE(2;{1;2;3};{"x";"y";"z"})')).toBe('y');
    expect(e('EQUIVX("c";B1:B4)')).toBe(4);
    expect(e('CONCAT(B1:B4;"!")')).toBe('abac!');
    expect(e('TEXTE.APRES("nom@site.fr";"@")')).toBe('site.fr');
    expect(e('TEXTE.AVANT("a-b-c";"-";-1)')).toBe('a-b');
    expect(e('TEXTE(46089;"jj/mm/aaaa")')).toBe('08/03/2026');
    expect(e('TEXTE(1234,5;"# ##0,00")')).toBe('1\u00a0234,50');
    expect(e('TEXTE(1234,5;"#,##0.00")')).toBe('1\u00a0234,50');
    expect(e('CONVERT(1;"mi";"km")')).toBe(1.609344);
    expect(e('CONVERT(100;"C";"F")')).toBe(212);
    expect(e('PREVISION.LINEAIRE(5;{1;2;3};{1;2;3})')).toBeCloseTo(5);
    expect(e('SI.MULTIPLE(2;1;"un";2;"deux")')).toBe('deux');
    expect(e('DETERMAT({1;2|3;4})')).toBe(-2);
    expect(e('SI(VRAI;1;2)')).toBe(1);
    expect(e('SOMME((B1:B4="a")*A1:A4)')).toBe(5);
    expect(e('INCONNUE(1)')).toBe('#NOM?');
  });
  it('étale les résultats de FILTRE, TRIER, UNIQUE…', () => {
    const c = new Classeur(doc({ A1: 3, A2: 1, A3: 2, B1: 'x', B2: 'y', B3: 'x' }));
    écrire(c, 'D1', '=TRIER(A1:A3)');
    écrire(c, 'E1', '=FILTRE(A1:A3;B1:B3="x")');
    écrire(c, 'F1', '=PRENDRE(A1:B3;2)');
    écrire(c, 'I1', '=TRIERPAR(B1:B3;A1:A3)');
    expect([lire(c, 'D1'), lire(c, 'D2'), lire(c, 'D3')]).toEqual([1, 2, 3]);
    expect([lire(c, 'E1'), lire(c, 'E2')]).toEqual([3, 2]);
    expect([lire(c, 'F2'), lire(c, 'G2'), lire(c, 'F3')]).toEqual([1, 'y', null]);
    expect([lire(c, 'I1'), lire(c, 'I2'), lire(c, 'I3')]).toEqual(['y', 'x', 'x']);
    expect(c.étalement(0, 3)).toEqual(z('D1:D3'));
    écrire(c, 'D2', 'gêne');
    expect(lire(c, 'D1')).toBe('#EPARS!');
    écrire(c, 'D2', '');
    c.valider();
    expect(lire(c, 'D2')).toBe(2);
  });
});

describe('styles', () => {
  it('une colonne entière garde son style pour les cellules à venir', () => {
    const c = new Classeur(doc({ B2: 5 }, { formats: { B2: 1 } }));
    c.styler([z('B:B')], { n: '0.00' });
    expect(c.style(1, 1)).toEqual({ b: true, n: '0.00' });
    expect(c.style(500, 1)).toEqual({ n: '0.00' });
    c.styler([z('2:2')], { i: true });
    expect(c.style(1, 1)).toEqual({ b: true, i: true, n: '0.00' });
    expect(c.style(1, 5)).toEqual({ i: true });
    expect(new Classeur(c.versDoc()).style(1, 1)).toEqual({ b: true, i: true, n: '0.00' });
  });
  it('trace un cadre et accorde le bord voisin', () => {
    const c = new Classeur();
    c.border([z('B2:C3')], 'exterieur', { t: 'thin' });
    expect(c.style(1, 1).g).toEqual({ h: { t: 'thin' }, g: { t: 'thin' } });
    expect(c.style(2, 2).g).toEqual({ d: { t: 'thin' }, b: { t: 'thin' } });
    c.border([z('D2')], 'gauche', { t: 'thick' });
    expect(c.style(1, 2).g).toEqual({ h: { t: 'thin' } });
    c.border([z('A1:D4')], 'aucune', { t: 'thin' });
    expect(c.f.formats.size).toBe(0);
  });
});

describe('structure', () => {
  const riche = () => new Classeur(doc({ A1: 1, A2: 2, A3: 3, C1: '=SOMME(A1:A3)', C3: '=A3*2' }, {
    formats: { A2: 1 }, fusions: ['E2:F3'], notes: { A3: { auteur: 'moi', texte: 'ici' } }, lignes: { 1: { h: 40 } },
    regles: [{ zone: 'A1:A3', type: 'formule', a: '=$A1>2', style: { b: true } }],
    objets: [{ id: 'g', r: 4, c: 0, dx: 0, dy: 0, l: 100, h: 100, graphique: { type: 'colonnes', series: [{ valeurs: "'Feuille 1'!A1:A3" }] } }],
  }));
  it('insère des lignes : formules, styles, notes, graphiques et règles suivent', () => {
    const c = riche();
    expect(c.décaler('ligne', 1, 2)).toBe(true);
    expect(formule(c, 'C1')).toBe('=SOMME(A1:A5)');
    expect(formule(c, 'C5')).toBe('=A5*2');
    expect(c.style(3, 0)).toEqual({ b: true });
    expect(c.f.fusions).toEqual([z('E4:F5')]);
    expect(c.f.notes.size && [...c.f.notes.keys()][0]).toBe(4 * 16384);
    expect(c.f.lignes[3]).toEqual({ h: 40 });
    expect(c.f.regles[0].zone).toBe('A1:A5');
    expect(c.f.objets[0]).toMatchObject({ r: 6, graphique: { series: [{ valeurs: "'Feuille 1'!A1:A5" }] } });
    expect(lire(c, 'C1')).toBe(6);
  });
  it('supprime des lignes et des colonnes, puis annule tout', () => {
    const c = riche();
    const avant = JSON.stringify(c.versDoc());
    c.décaler('ligne', 0, -1);
    c.valider();
    expect(formule(c, 'C2')).toBe('=A2*2');
    c.décaler('colonne', 0, -1);
    c.valider();
    expect(formule(c, 'B2')).toContain('#REF!');
    c.annuler();
    c.annuler();
    expect(JSON.stringify(c.versDoc())).toBe(avant);
    expect(lire(c, 'C1')).toBe(6);
    c.rétablir();
    expect(lire(c, 'C2')).toBe(6);
  });
  it('déplace des cellules : ce qui les cite les suit', () => {
    const c = riche();
    c.déplacer(z('A1:A3'), 9, 1);
    expect(formule(c, 'C1')).toBe('=SOMME(B10:B12)');
    expect(lire(c, 'C1')).toBe(6);
    expect(lire(c, 'A1')).toBeNull();
    expect(c.style(10, 1)).toEqual({ b: true });
  });
  it('fusionne en gardant le premier contenu', () => {
    const c = riche();
    expect(c.fusionner(z('A1:B3'))).toBe(true);
    expect([lire(c, 'A1'), lire(c, 'A2')]).toEqual([1, null]);
    expect(c.fusionDe(2, 1)).toEqual(z('A1:B3'));
    expect(c.élargir(z('B3:B4'))).toEqual(z('A1:B4'));
    c.défusionner([z('A1')]);
    expect(c.fusionDe(2, 1)).toBeNull();
  });
  it('copie, déplace et supprime des feuilles', () => {
    const c = riche();
    c.valider();
    const copie = c.dupliquerFeuille();
    expect(copie.nom).toBe('Copie de Feuille 1');
    expect(copie.objets[0].graphique!.series[0].valeurs).toBe("'Copie de Feuille 1'!A1:A3");
    écrire(c, 'A1', '100');
    expect(lire(c, 'C1')).toBe(105);
    expect(lire(c, 'C1', c.feuilles[0])).toBe(6);
    c.déplacerFeuille(1, 0);
    expect(c.f.nom).toBe('Copie de Feuille 1');
    expect(c.supprimerFeuille()).toBe(true);
    expect(c.supprimerFeuille()).toBe(false);
    c.valider();
    c.annuler();
    expect(c.feuilles.map((f) => f.nom)).toEqual(['Feuille 1']);
  });
  it('retient les zones nommées', () => {
    const c = riche();
    expect(c.nommer('ventes', "'Feuille 1'!$A$1:$A$3")).toBeNull();
    expect(c.nommer('A1', 'A1')).toContain('nom');
    écrire(c, 'D1', '=SOMME(ventes)');
    expect(lire(c, 'D1')).toBe(6);
    c.décaler('ligne', 0, 1);
    expect(c.noms[0].ref).toBe("'Feuille 1'!$A$2:$A$4");
    expect(lire(c, 'D2')).toBe(6);
  });
  it('garde le résultat connu d’une formule qu’il ne sait pas calculer', () => {
    const c = new Classeur(doc({ A1: '=LIREDONNEESTABCROISDYNAMIQUE("x";B1)', A2: '=A1+1' }, { resultats: { A1: 41 } }));
    expect(lire(c, 'A2')).toBe(42);
    expect(c.versDoc().feuilles[0].resultats).toEqual({ A1: 41 });
    écrire(c, 'A1', '1');
    expect(lire(c, 'A2')).toBe(2);
    expect(c.versDoc().feuilles[0].resultats).toBeUndefined();
  });
});

it('tient la charge : 100 000 cellules', () => {
  const cellules: FeuilleDoc['cellules'] = {};
  for (let i = 1; i <= 50000; i++) { cellules[`A${i}`] = i; cellules[`B${i}`] = `=A${i}*2`; }
  const t = performance.now();
  const c = new Classeur(doc(cellules));
  c.saisir(0, 0, '5');
  c.valider();
  c.annuler();
  expect(lire(c, 'B1')).toBe(2);
  expect(performance.now() - t).toBeLessThan(15000);
  void emptySheet;
});

describe('zones indirectes, LET et intersection', () => {
  const ouvrir = (cellules: Record<string, number | string | boolean>, noms?: { nom: string; ref: string }[]) => new Classeur({ styles: [{}], feuilles: [{ nom: 'F', cellules }, { nom: 'Mes notes', cellules: { B2: 7 } }], active: 0, ...(noms ? { noms } : {}) });
  const v = (c: Classeur, a: string) => { const p = parseAddress(a)!; return c.valeur(p.r, p.c); };
  it('INDIRECT lit une cellule, une zone, un nom, une autre feuille, et suit les changements', () => {
    const c = ouvrir({ A1: 1, A2: 2, A3: 3, B1: 'A2', C1: '=INDIRECT(B1)', C2: '=SOMME(INDIRECT("A1:A"&B2))', B2: 3, C3: '=INDIRECT("\'Mes notes\'!B2")', C4: '=SOMME(INDIRECT("liste"))', C5: '=INDIRECT("rien du tout")', C6: '=INDIRECT("L1C1";FAUX)', D1: '=C1*10' }, [{ nom: 'liste', ref: 'F!$A$2:$A$3' }]);
    expect(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'D1'].map((a) => v(c, a))).toEqual([2, 6, 7, 5, { error: '#REF!' }, 1, 20]);
    c.saisir(0, 1, 'A3');
    c.saisir(2, 0, '30');
    c.valider();
    expect(['C1', 'C2', 'D1'].map((a) => v(c, a))).toEqual([30, 33, 300]);
  });
  it('INDIRECT en chaîne se stabilise', () => {
    const cellules: Record<string, number | string> = { A1: 1 };
    for (let i = 2; i <= 300; i++) cellules[`A${i}`] = `=INDIRECT("A"&LIGNE()-1)+1`;
    const c = ouvrir(cellules);
    expect(v(c, 'A300')).toBe(300);
    c.saisir(0, 0, '11');
    c.valider();
    expect(v(c, 'A300')).toBe(310);
  });
  it('DECALER accepte des décalages calculés et suit les insertions', () => {
    const c = ouvrir({ A1: 1, A2: 2, A3: 3, B1: 1, C1: '=DECALER(A1;B1;0)', C2: '=SOMME(DECALER($A$1;0;0;B1+1;1))' });
    expect([v(c, 'C1'), v(c, 'C2')]).toEqual([2, 3]);
    c.saisir(0, 1, '2');
    c.valider();
    expect([v(c, 'C1'), v(c, 'C2')]).toEqual([3, 6]);
    c.décaler('ligne', 0, 1);
    c.valider();
    expect([c.contenu(1, 2), v(c, 'C2')]).toEqual(['=DECALER(A2;B2;0)', 3]);
  });
  it('LET remplace ses noms par leurs valeurs', () => {
    const c = ouvrir({ A1: 4, B1: '=LET(x;A1*2;y;x+1;x*y)', B2: '=LET(x;A1;SI(x>3;"x grand";x))' });
    expect([v(c, 'B1'), v(c, 'B2'), c.contenu(0, 1)]).toEqual([72, 'x grand', '=LET(x;A1*2;y;x+1;x*y)']);
    expect(frToEnFormula('=LET(x;A1*2;x+1)', { préfixes: true })).toBe('=_xlfn.LET(_xlpm.x,A1*2,_xlpm.x+1)');
    expect(enToFrFormula('=_xlfn.LET(_xlpm.x,A1*2,_xlpm.x+1)')).toBe('=LET(x;A1*2;x+1)');
  });
  it('prend la cellule de la ligne quand une formule simple cite toute une colonne', () => {
    expect(intersecter('=A:A&"/"&$B$1:$B$9', 3, 5)).toBe('=$A4&"/"&$B4');
    expect(intersecter('=SOMME(A:A)', 3, 5)).toBeNull();
    expect(intersecter('=SI(A1:A9>2;1;0)', 3, 5)).toBe('=SI($A4>2;1;0)');
    expect(intersecter('=A1:A2*2', 8, 5)).toBeNull();
  });
  it('un critère vide vaut zéro', () => {
    const c = ouvrir({ A1: 'a', B1: 1, C1: '=SOMME.SI(A1:A2;D9;B1:B2)' });
    expect(v(c, 'C1')).toBe(0);
  });
});

describe('comme Excel, jusque dans les détails', () => {
  const v = (c: Classeur, a: string) => { const p = parseAddress(a)!; return c.valeur(p.r, p.c); };
  it('les sous-totaux ignorent les lignes masquées et les autres sous-totaux', () => {
    const c = new Classeur(doc({ A1: 'n', A2: 1, A3: 2, A4: '=SOUS.TOTAL(9;A2:A3)', A5: 4, A6: '=SOUS.TOTAL(9;A2:A5)', B1: '=SOUS.TOTAL(109;A2:A5)', C1: '=AGREGAT(9;5;A2:A3)', C2: '=AGREGAT(14;6;A2:A5;2)', C3: '=SOUS.TOTAL(1;A2:A5)' }));
    expect(['A4', 'A6', 'B1', 'C1', 'C2'].map((a) => v(c, a))).toEqual([3, 7, 7, 3, 3]);
    c.réglerLignes(2, 2, { m: true });
    c.valider();
    expect(['A6', 'B1', 'C1'].map((a) => v(c, a))).toEqual([7, 5, 1]);
    c.changer({ lignes: { 2: { f: true } } });
    c.valider();
    expect(['A4', 'A6', 'B1'].map((a) => v(c, a))).toEqual([1, 5, 5]);
  });
  it('arrondit sur quinze chiffres', () => {
    const c = new Classeur(doc({ A1: '=ARRONDI(1*(0,001+0,5-0,4-0,05-0,001);1)', A2: '=ARRONDI(-2,5;0)', A3: '=ARRONDI.SUP(1,1;1)', A4: '=ARRONDI.INF(-1,29;1)', A5: '=ARRONDI(1234;-2)', A6: '=ARRONDI(1,005;2)', A7: '=ARRONDI(2,4)' }));
    expect(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((a) => v(c, a))).toEqual([0.1, -3, 1.1, -1.2, 1200, 1.01, 2]);
  });
  it('compte les jours de 1900 à sa façon', () => {
    const c = new Classeur(doc({ A1: '=ANNEE(Z1)', A2: '=JOUR(1)&"/"&MOIS(59)', A3: '=JOUR(61)' }));
    expect(['A1', 'A2', 'A3'].map((a) => v(c, a))).toEqual([1900, '1/2', 1]);
  });
});
