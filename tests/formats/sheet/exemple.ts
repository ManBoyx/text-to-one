import type { SheetDoc } from '../../../src/formats/sheet/model';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/** Un classeur qui contient un peu de tout. */
export const exemple = (): SheetDoc => ({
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

/** Les styles sont rangés dans un autre ordre après un aller-retour : on compare ce que porte chaque cellule. */
export const net = (d: SheetDoc) => ({
  ...d, styles: undefined,
  feuilles: d.feuilles.map((f) => ({
    ...f, formats: Object.fromEntries(Object.entries(f.formats ?? {}).map(([a, s]) => [a, d.styles[s]])), objets: f.objets?.map((o) => ({ ...o, id: '' })),
    colonnes: Object.fromEntries(Object.entries(f.colonnes ?? {}).map(([k, x]) => [k, { ...x, s: x.s && d.styles[x.s] }])), lignes: Object.fromEntries(Object.entries(f.lignes ?? {}).map(([k, x]) => [k, { ...x, s: x.s && d.styles[x.s] }])),
  })),
});
