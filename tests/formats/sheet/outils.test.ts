import { describe, expect, it } from 'vitest';
import { Classeur } from '../../../src/formats/sheet/classeur';
import { appliquerFiltre, aDesTitres, basculerFiltre, coller, collerTexte, copier, croiser, découper, enTabulations, lireCharge, rechercher, recopier, remplacer, sommeAuto, supprimerDoublons, trier, valeursDuFiltre, zoneAutour } from '../../../src/formats/sheet/outils';
import { MiseEnFormeConditionnelle, choixDeListe, respecte } from '../../../src/formats/sheet/regles';
import { lireZone, type FeuilleDoc, type RègleDeFormat, type Validation } from '../../../src/formats/sheet/model';
import { interpréter } from '../../../src/formats/sheet/nombres';

const ouvrir = (cellules: FeuilleDoc['cellules'], extra: Partial<FeuilleDoc> = {}, styles = [{}, { b: true as const }, { n: 'dd/mm/yyyy' }]) => new Classeur({ styles, feuilles: [{ nom: 'F', cellules, ...extra }], active: 0 });
const z = (t: string) => lireZone(t)!;
const colonne = (c: Classeur, t: string) => { const x = z(t); const l = []; for (let r = x.r1; r <= x.r2; r++) for (let k = x.c1; k <= x.c2; k++) l.push(c.valeur(r, k)); return l; };
const date = (t: string) => interpréter(t).valeur as number;

describe('copier et coller', () => {
  it('passe d’une fenêtre à l’autre avec les formules et les formats, sans croire ce qui est abîmé', () => {
    const c = ouvrir({ A1: 2, B1: '=A1*3', C1: '=G!A1' }, { formats: { A1: 1 }, notes: { A1: { auteur: 'Z', texte: 'n' } }, liens: { A1: 'https://exemple.fr' } });
    const voyage = JSON.parse(JSON.stringify(copier(c, z('A1:C1'))));
    const autre = ouvrir({ A1: 'x' });
    coller(autre, lireCharge(voyage)!, z('B2'));
    expect(autre.contenu(1, 2)).toBe('=B2*3');
    expect(autre.valeur(1, 2)).toBe(6);
    expect(autre.style(1, 1)).toMatchObject({ b: true });
    expect(String(autre.contenu(1, 3) ?? '')).not.toContain('!A1');
    expect(lireCharge({ ...voyage, liens: { 0: 'javascript:alert(1)' }, styles: { 0: { c: 'red;x:url(y)', b: true } } })).toMatchObject({ styles: { 0: { b: true } } });
    expect(lireCharge({ ...voyage, liens: { 0: 'javascript:alert(1)' } })!.liens).toBeUndefined();
    for (const faux of [null, 3, {}, { ...voyage, lignes: 1e9 }, { ...voyage, origines: [] }, { ...voyage, zone: { r1: -1, c1: 0, r2: 0, c2: 2 } }]) expect(lireCharge(faux)).toBeNull();
  });
  it('décale les formules, répète dans une grande sélection, garde le style', () => {
    const c = ouvrir({ A1: 1, A2: 2, B1: '=A1*10' }, { formats: { B1: 1 } });
    const o = copier(c, z('B1'));
    coller(c, o, z('B2:B3'));
    expect(c.contenu(1, 1)).toBe('=A2*10');
    expect(c.contenu(2, 1)).toBe('=A3*10');
    expect(c.style(2, 1)).toEqual({ b: true });
    coller(c, o, z('D1'), { quoi: 'valeurs' });
    expect([c.contenu(0, 3), c.style(0, 3)]).toEqual([10, {}]);
    coller(c, o, z('E1'), { quoi: 'liaison' });
    expect(c.valeur(0, 4)).toBe(10);
  });
  it('transpose, additionne et ignore les vides', () => {
    const c = ouvrir({ A1: 1, B1: 2, C1: 3, A3: 10, B3: 20 });
    coller(c, copier(c, z('A1:C1')), z('E1'), { transposer: true });
    expect(colonne(c, 'E1:E3')).toEqual([1, 2, 3]);
    coller(c, copier(c, z('A1:B1')), z('A3'), { operation: '+' });
    expect(colonne(c, 'A3:B3')).toEqual([11, 22]);
  });
  it('lit et écrit du texte à tabulations, guillemets compris', () => {
    const c = ouvrir({});
    expect(collerTexte(c, 'a\t"deux\nlignes"\r\n1,5\t12 €\r\n', 1, 1)).toEqual(z('B2:C3'));
    expect(colonne(c, 'B2:C3')).toEqual(['a', 'deux\nlignes', 1.5, 12]);
    expect(enTabulations(c, z('B2:C3'))).toBe('a\t"deux\nlignes"\n1,5\t12 €');
  });
});

describe('recopie', () => {
  it.each([
    [{ A1: 1, A2: 3 }, 'A1:A2', 'A1:A4', [1, 3, 5, 7]], [{ A1: 5 }, 'A1', 'A1:A3', [5, 5, 5]], [{ A1: 'lundi' }, 'A1', 'A1:A3', ['lundi', 'mardi', 'mercredi']], [{ A1: 'Décembre' }, 'A1', 'A1:A2', ['Décembre', 'Janvier']],
    [{ A1: 'Semaine 9' }, 'A1', 'A1:A3', ['Semaine 9', 'Semaine 10', 'Semaine 11']], [{ A1: 'x', A2: 'y' }, 'A1:A2', 'A1:A5', ['x', 'y', 'x', 'y', 'x']], [{ A3: 3, A4: 4 }, 'A3:A4', 'A1:A4', [1, 2, 3, 4]], [{ A1: 'P01' }, 'A1', 'A1:A2', ['P01', 'P02']],
  ] as [FeuilleDoc['cellules'], string, string, unknown[]][])('%o', (cellules, de, à, attendu) => {
    const c = ouvrir(cellules);
    recopier(c, z(de), z(à));
    expect(colonne(c, à)).toEqual(attendu);
  });
  it('avance les dates de jour en jour ou de mois en mois, et décale les formules', () => {
    const c = ouvrir({ A1: date('30/01/2026'), B1: date('31/01/2026'), B2: date('28/02/2026'), C1: date('15/01/2026'), C2: date('15/02/2026'), D1: '=A1+1' }, { formats: { A1: 2, B1: 2, B2: 2, C1: 2, C2: 2 } });
    recopier(c, z('A1'), z('A1:A3'));
    recopier(c, z('C1:C2'), z('C1:C4'));
    recopier(c, z('D1'), z('D1:F1'));
    expect([c.texte(2, 0), c.texte(3, 2)]).toEqual(['01/02/2026', '15/04/2026']);
    expect(c.contenu(0, 5)).toBe('=C1+1');
  });
});

describe('trier, filtrer, dédoublonner', () => {
  const table = () => ouvrir({ A1: 'Nom', B1: 'Ville', C1: 'Prix', D1: 'Double', A2: 'Zoé', B2: 'Lyon', C2: 3, D2: '=C2*2', A3: 'éric', B3: 'Paris', C3: 1, D3: '=C3*2', A4: 'Ana', B4: 'Lyon', C4: 2, D4: '=C4*2', C5: 5 }, { formats: { A2: 1 }, notes: { A2: { auteur: 'x', texte: 'n' } } });
  it('trie avec les formules, les styles et les notes, vides à la fin', () => {
    const c = table();
    expect(zoneAutour(c, 2, 1)).toEqual(z('A1:D5'));
    expect(aDesTitres(c, z('A1:D5'))).toBe(true);
    expect(trier(c, z('A1:D5'), [{ colonne: 0, sens: 1 }], true)).toBeNull();
    expect(colonne(c, 'A1:A5')).toEqual(['Nom', 'Ana', 'éric', 'Zoé', null]);
    expect(colonne(c, 'D2:D4')).toEqual([4, 2, 6]);
    expect(c.contenu(3, 3)).toBe('=C4*2');
    expect([c.style(3, 0), c.style(1, 0)]).toEqual([{ b: true }, {}]);
    expect([...c.f.notes.keys()]).toEqual([3 * 16384]);
    trier(c, z('A1:D5'), [{ colonne: 1, sens: -1 }, { colonne: 2, sens: 1 }], true);
    expect(colonne(c, 'A2:A5')).toEqual(['éric', 'Ana', 'Zoé', null]);
  });
  it('filtre par valeurs et par condition', () => {
    const c = table();
    basculerFiltre(c, z('A1:D5'));
    c.changer({ filtre: { ...c.f.filtre!, colonnes: { 1: { valeurs: ['Lyon'] } } } });
    appliquerFiltre(c);
    expect([1, 2, 3, 4].map((r) => !!c.f.lignes[r]?.f)).toEqual([false, true, false, true]);
    expect(valeursDuFiltre(c, 2).map((v) => v.texte)).toEqual(['2', '3']);
    expect(c.stats([z('C2:C5')])).toMatchObject({ count: 2, sum: 5 });
    expect(copier(c, z('A1:A5')).lignes).toBe(3);
    c.changer({ filtre: { ...c.f.filtre!, colonnes: { 2: { cond: { op: '>=', a: '3' } } } } });
    appliquerFiltre(c);
    expect([1, 2, 3, 4].map((r) => !!c.f.lignes[r]?.f)).toEqual([false, true, true, false]);
    basculerFiltre(c, z('A1'));
    expect(c.f.lignes).toEqual({});
  });
  it('retire les doublons et découpe une colonne', () => {
    const c = ouvrir({ A1: 'a', B1: 1, A2: 'A', B2: 2, A3: 'b', B3: 3, D1: 'Jean Dupont', D2: 'seul' });
    expect(supprimerDoublons(c, z('A1:B3'), [0], false)).toBe(1);
    expect(colonne(c, 'A1:B3')).toEqual(['a', 1, 'b', 3, null, null]);
    expect(découper(c, z('D1:D2'), ' ')).toBe(2);
    expect(colonne(c, 'D1:E2')).toEqual(['Jean', 'Dupont', 'seul', null]);
  });
});

describe('recherche, sommes, tableau croisé', () => {
  it('cherche et remplace', () => {
    const c = ouvrir({ A1: 'Chat noir', A2: 'chat', A3: '=A2&"s"' });
    expect(rechercher(c, 'chat').length).toBe(3);
    expect(rechercher(c, 'chat', { entier: true, casse: true })).toEqual([{ feuille: 0, r: 1, c: 0 }]);
    expect(remplacer(c, rechercher(c, 'chat'), 'chat', 'chien')).toBe(2);
    expect(colonne(c, 'A1:A3')).toEqual(['chien noir', 'chien', 'chiens']);
  });
  it('devine la zone à additionner', () => {
    const c = ouvrir({ A1: 1, A2: 2, B1: 3, B2: 4 });
    expect(sommeAuto(c, z('A3'))).toEqual({ r: 2, c: 0, formule: '=SOMME(A1:A2)' });
    expect(sommeAuto(c, z('A1:C3'))).toBeNull();
    expect([...colonne(c, 'A3:C3'), ...colonne(c, 'C1:C2')]).toEqual([3, 7, null, 4, 6]);
  });
  it('croise deux colonnes', () => {
    const c = ouvrir({ A1: 'Ville', B1: 'Mois', C1: 'Ventes', A2: 'Lyon', B2: 'mai', C2: 10, A3: 'Lyon', B3: 'juin', C3: 5, A4: 'Paris', B4: 'mai', C4: 7, A5: 'Lyon', B5: 'mai', C5: 1 });
    croiser(c, z('A1:C5'), { lignes: [0], colonnes: 1, valeur: 2, fonction: 'somme' });
    expect(c.f.nom).toBe('Croisé F');
    expect(colonne(c, 'A3:D6')).toEqual(['Ville', 'juin', 'mai', 'Total', 'Lyon', 5, 11, 16, 'Paris', null, 7, 7, 'Total', 5, 18, 23]);
  });
});

describe('mise en forme conditionnelle et validation', () => {
  const effets = (règle: Omit<RègleDeFormat, 'zone'>, cellules: FeuilleDoc['cellules'] = { A1: 1, A2: 5, A3: 9, A4: 'Paris', A5: 5 }) => {
    const c = ouvrir(cellules, { regles: [{ zone: 'A1:A6', style: { b: true }, ...règle }] });
    const m = new MiseEnFormeConditionnelle(c);
    return [0, 1, 2, 3, 4, 5].map((r) => m.effet(r, 0));
  };
  const oui = (l: ReturnType<typeof effets>) => l.flatMap((e, i) => (e?.style?.b ? [i + 1] : []));
  it('compare, compte et classe', () => {
    expect(oui(effets({ type: 'valeur', op: '>', a: '4' }))).toEqual([2, 3, 5]);
    expect(oui(effets({ type: 'valeur', op: 'entre', a: '4', b: '6' }))).toEqual([2, 5]);
    expect(oui(effets({ type: 'texte', op: 'contient', a: 'par' }))).toEqual([4]);
    expect(oui(effets({ type: 'doublons' }))).toEqual([2, 5]);
    expect(oui(effets({ type: 'rang', op: 'haut', n: 1 }))).toEqual([3]);
    expect(oui(effets({ type: 'moyenne', op: 'dessous' }))).toEqual([1]);
    expect(oui(effets({ type: 'formule', a: '=EST.PAIR(LIGNE(A1))' }))).toEqual([2, 4, 6]);
    expect(oui(effets({ type: 'valeur', op: '=', a: '=$A$2' }))).toEqual([2, 5]);
  });
  it('dessine échelles, barres et icônes', () => {
    const e = effets({ type: 'echelle', bornes: [{ t: 'min', c: '#ffffff' }, { t: 'max', c: '#000000' }] });
    expect([e[0]?.style?.f, e[1]?.style?.f, e[2]?.style?.f, e[3]]).toEqual(['#ffffff', '#808080', '#000000', null]);
    expect(effets({ type: 'barres', couleur: '#123456' })[1]?.barre).toEqual({ de: 0, a: 5 / 9, couleur: '#123456' });
    expect(effets({ type: 'icones', jeu: 'feux' }).slice(0, 3).map((x) => x?.icône?.rang)).toEqual([0, 1, 2]);
  });
  it('contrôle les saisies', () => {
    const c = ouvrir({ A1: 'oui', A2: 'peut-être', B1: 12, B2: 3.5, D1: 'x', D2: 'y' });
    const v = (x: Omit<Validation, 'zone'>): Validation => ({ zone: 'A1:B2', ...x });
    expect(choixDeListe(c, c.f, v({ type: 'liste', a: '=D1:D2' }))).toEqual(['x', 'y']);
    expect([respecte(c, c.f, v({ type: 'liste', a: 'Oui;Non' }), 0, 0), respecte(c, c.f, v({ type: 'liste', a: 'Oui;Non' }), 1, 0)]).toEqual([true, false]);
    expect([respecte(c, c.f, v({ type: 'entier', op: 'entre', a: '1', b: '20' }), 0, 1), respecte(c, c.f, v({ type: 'entier', op: 'entre', a: '1', b: '20' }), 1, 1)]).toEqual([true, false]);
    expect(respecte(c, c.f, v({ type: 'texte', op: '<=', a: '3' }), 1, 0)).toBe(false);
  });
});
