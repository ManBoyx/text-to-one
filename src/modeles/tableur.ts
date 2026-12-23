import { Classeur } from '../formats/sheet/classeur';
import { bordEnCss, NOMS_DE_CÔTÉ, texteEnCss } from '../formats/sheet/css';
import { alignementDe, caseDessinée } from '../formats/sheet/html';
import { address, colName, feuilleVide, impressionParDéfaut, type Contenu, type Côté, type FeuilleDoc, type GraphiqueDeFeuille, type SheetDoc, type Style } from '../formats/sheet/model';
import { numéroDeDate } from '../formats/sheet/nombres';
import { validationDe } from '../formats/sheet/regles';
import type { Modèle } from './index';

/** Le haut de la première feuille, réduit. */
export function aperçuTableur(doc: SheetDoc): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'aperçu aperçu-tableur';
  const c = new Classeur(doc);
  const table = document.createElement('table');
  const quadrillage = !c.f.sansQuadrillage;
  for (let r = 0; r < 14; r++) {
    const ligne = table.insertRow();
    for (let k = 0; k < 6; k++) {
      const fusion = c.fusionDe(r, k);
      if (fusion && (fusion.r1 !== r || fusion.c1 !== k)) continue;
      const cellule = ligne.insertCell();
      if (fusion) { cellule.colSpan = Math.min(6, fusion.c2 + 1) - k; cellule.rowSpan = Math.min(14, fusion.r2 + 1) - r; }
      const style = c.style(r, k);
      const { t: _taille, ...reste } = style;
      const valeur = c.valeur(r, k);
      if (typeof valeur === 'boolean' && validationDe(c.f, r, k)?.type === 'case') cellule.innerHTML = caseDessinée(valeur);
      else cellule.textContent = c.affiché(r, k).texte;
      cellule.style.cssText = `${texteEnCss(reste)}text-align:${style.a ?? alignementDe(valeur)};${quadrillage ? '' : 'border-color:transparent;'}${Object.entries(style.g ?? {}).map(([x, b]) => `border-${NOMS_DE_CÔTÉ[x as Côté]}:${bordEnCss(b)};`).join('')}`;
    }
  }
  cadre.append(table);
  return cadre;
}

/** Construit une feuille ligne par ligne ; les styles identiques sont rangés une seule fois. */
class Atelier {
  readonly styles: Style[] = [{}];
  feuille(nom: string, lignes: (Contenu | null)[][], plus: Partial<FeuilleDoc> = {}): FeuilleDoc {
    const f = { ...feuilleVide(nom), ...plus };
    lignes.forEach((ligne, r) => ligne.forEach((v, c) => { if (v !== null && v !== '') f.cellules[address(r, c)] = v; }));
    return f;
  }
  /** Donne un style à une zone « A1:C4 » ou à une cellule ; il s'ajoute à celui déjà posé. */
  style(f: FeuilleDoc, zones: string, s: Style): this {
    f.formats ??= {};
    for (const zone of zones.split(' ')) {
      const [, a, b, c, d] = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(zone)!;
      const rang = (t: string) => [...t].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;
      for (let r = Number(b); r <= Number(d ?? b); r++) for (let k = rang(a); k <= rang(c ?? a); k++) {
        const adresse = `${colName(k)}${r}`;
        const total = { ...this.styles[f.formats[adresse] ?? 0], ...s };
        const clé = JSON.stringify(total);
        let n = this.styles.findIndex((x) => JSON.stringify(x) === clé);
        if (n < 0) n = this.styles.push(total) - 1;
        f.formats[adresse] = n;
      }
    }
    return this;
  }
  doc(...feuilles: FeuilleDoc[]): SheetDoc { return { styles: this.styles, feuilles, active: 0 }; }
}

const GRIS = '#f1f1f0';
const TRAIT = { t: 'thin', c: '#bfbfbf' } as const;
const CADRE: Style = { g: { h: TRAIT, d: TRAIT, b: TRAIT, g: TRAIT } };
const ENTÊTE: Style = { b: true, f: GRIS, v: 'middle', ...CADRE };
const TITRE: Style = { b: true, t: 18, v: 'middle' };
const EUROS: Style = { n: '#,##0.00 "€"' };
const DATE: Style = { n: 'dd/mm/yyyy', a: 'left' };
const aujourdhui = (): number => { const d = new Date(); return numéroDeDate(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
/** Le lundi de cette semaine. */
const lundi = (): number => { const n = aujourdhui(); return n - ((n + 5) % 7); };
const colonnes = (...l: number[]): FeuilleDoc['colonnes'] => Object.fromEntries(l.map((x, i) => [i, { l: x }]));
const graphique = (g: GraphiqueDeFeuille, r: number, c: number, l = 460, h = 280): NonNullable<FeuilleDoc['objets']>[number] => ({ id: `g${r}${c}`, r, c, dx: 0, dy: 0, l, h, graphique: g });

const faire = (id: string, titre: string, catégorie: string, créer: () => SheetDoc): Modèle => ({ id, app: 'sheet', titre, catégorie, créer, aperçu: () => aperçuTableur(créer()) });

const modèles: Modèle[] = [
  faire('budget', 'Budget du mois', 'Personnel', () => {
    const a = new Atelier();
    const postes: [string, number, number][] = [['Loyer', 600, 600], ['Courses', 250, 231.4], ['Transports', 60, 75], ['Abonnements', 35, 35], ['Sorties', 80, 92.5], ['Santé', 20, 0], ['Divers', 50, 28.9]];
    const f = a.feuille('Budget', [['Budget du mois'], [], ['Revenus', null, 1450], [], ['Poste', 'Prévu', 'Réel', 'Écart'], ...postes.map(([nom, prévu, réel], i): Contenu[] => [nom, prévu, réel, `=B${i + 6}-C${i + 6}`]), ['Total', '=SOMME(B6:B12)', '=SOMME(C6:C12)', '=SOMME(D6:D12)'], [], ['Reste à la fin du mois', null, '=C3-C13']], {
      colonnes: colonnes(190, 100, 100, 100), lignes: { 0: { h: 40 } }, sansQuadrillage: true, figer: { l: 5, c: 0 },
      regles: [{ zone: 'D6:D13', type: 'valeur', op: '<', a: '0', style: { c: '#c00000' } }],
      objets: [graphique({ type: 'colonnes', titre: 'Prévu et réel', categories: 'Budget!$A$6:$A$12', series: [{ nom: '=Budget!$B$5', valeurs: 'Budget!$B$6:$B$12' }, { nom: '=Budget!$C$5', valeurs: 'Budget!$C$6:$C$12' }], legende: 'bas' }, 2, 5)],
    });
    a.style(f, 'A1', TITRE).style(f, 'A5:D5', ENTÊTE).style(f, 'B5:D5', { a: 'right' }).style(f, 'A6:D13', CADRE).style(f, 'C3 B6:D13 C15', EUROS).style(f, 'A3 A13:D13 A15 C15', { b: true }).style(f, 'A13:D13', { f: GRIS });
    return a.doc(f);
  }),
  faire('notes', 'Notes et moyennes', 'Études', () => {
    const a = new Atelier();
    const matières: [string, number, ...(number | '')[]][] = [['Français', 3, 12, 14.5, 11, ''], ['Mathématiques', 4, 9, 13, 15.5, 12], ['Histoire-géographie', 3, 15, 12, '', ''], ['Anglais', 2, 14, 16, 13, ''], ['Physique-chimie', 2, 11, 10.5, 14, ''], ['SVT', 2, 13, 12.5, '', ''], ['EPS', 1, 17, 15, '', '']];
    const f = a.feuille('Trimestre 1', [['Notes et moyennes'], ['Écris tes notes sur 20 : les moyennes se calculent toutes seules.'], [], ['Matière', 'Coef.', 'Note 1', 'Note 2', 'Note 3', 'Note 4', 'Moyenne'], ...matières.map(([nom, coef, ...n], i): Contenu[] => [nom, coef, ...(n as Contenu[]), `=SI(NB(C${i + 5}:F${i + 5});MOYENNE(C${i + 5}:F${i + 5});"")`]), ['Moyenne générale', null, null, null, null, null, '=SOMMEPROD(B5:B11*ESTNUM(G5:G11);SI(ESTNUM(G5:G11);G5:G11;0))/SOMMEPROD(B5:B11*ESTNUM(G5:G11))']], {
      colonnes: colonnes(180, 60, 70, 70, 70, 70, 90), lignes: { 0: { h: 40 } }, sansQuadrillage: true, figer: { l: 4, c: 1 },
      validations: [{ zone: 'C5:F11', type: 'nombre', op: 'entre', a: '0', b: '20', erreur: 'Une note va de 0 à 20.' }],
      regles: [{ zone: 'C5:G11', type: 'valeur', op: '<', a: '10', style: { c: '#c00000' } }],
    });
    a.style(f, 'A1', TITRE).style(f, 'A2', { c: '#6b6b6b' }).style(f, 'A4:G4', ENTÊTE).style(f, 'B4:G4', { a: 'center' }).style(f, 'A5:G12', CADRE).style(f, 'B5:G12', { a: 'center' }).style(f, 'G5:G12', { n: '0.00', b: true }).style(f, 'A12:G12', { b: true, f: GRIS });
    return a.doc(f);
  }),
  faire('revisions', 'Planning de révisions', 'Études', () => {
    const a = new Atelier();
    const l = lundi();
    const lignes: [number, string, string, string][] = [[0, 'Mathématiques', 'Fonctions : relire le cours', '45 min'], [0, 'Histoire', 'Apprendre les dates', '30 min'], [1, 'Français', 'Fiche sur le texte étudié', '45 min'], [2, 'Mathématiques', 'Exercices d’entraînement', '1 h'], [2, 'Anglais', 'Vocabulaire', '20 min'], [3, 'SVT', 'Refaire les schémas', '40 min'], [4, 'Physique-chimie', 'Formules à savoir', '30 min'], [5, 'Tout', 'Contrôle blanc', '2 h']];
    const f = a.feuille('Révisions', [['Planning de révisions'], ['Fait', null, '=NB.SI(E5:E30;VRAI)&" sur "&NBVAL(B5:B30)'], [], ['Jour', 'Matière', 'À faire', 'Durée', 'Fait'], ...lignes.map(([j, ...x]): Contenu[] => [l + j, ...x, false])], {
      colonnes: colonnes(180, 150, 280, 80, 60), lignes: { 0: { h: 40 } }, sansQuadrillage: true, figer: { l: 4, c: 0 }, filtre: { zone: 'A4:E12', colonnes: {} },
      validations: [{ zone: 'E5:E30', type: 'case' }],
      regles: [{ zone: 'A5:D30', type: 'formule', a: '=$E5=VRAI', style: { c: '#8a8a8a', s: true } }],
    });
    a.style(f, 'A1', TITRE).style(f, 'A2:C2', { b: true }).style(f, 'A4:E4', ENTÊTE).style(f, 'A5:E30', CADRE).style(f, 'A5:A30', { n: 'dddd d mmmm', a: 'left' }).style(f, 'D4:E30', { a: 'center' });
    return a.doc(f);
  }),
  faire('emploi-du-temps', 'Emploi du temps', 'Études', () => {
    const a = new Atelier();
    const heures = Array.from({ length: 10 }, (_, i): Contenu[] => [(8 + i) / 24]);
    const f = a.feuille('Semaine', [['Emploi du temps'], [], ['Heure', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'], ...heures], { colonnes: colonnes(70, 120, 120, 120, 120, 120), lignes: { 0: { h: 40 }, 2: { h: 28 }, ...Object.fromEntries(heures.map((_, i) => [i + 3, { h: 40 }])) }, sansQuadrillage: true, impression: { ...impressionParDéfaut(), paysage: true, ajuster: 'page' } });
    a.style(f, 'A1', TITRE).style(f, 'A3:F3', { ...ENTÊTE, a: 'center' }).style(f, 'A4:F13', { ...CADRE, a: 'center', v: 'middle', w: true }).style(f, 'A4:A13', { n: 'h"h"mm', f: GRIS });
    return a.doc(f);
  }),
  faire('taches', 'Liste de tâches', 'Personnel', () => {
    const a = new Atelier();
    const n = aujourdhui();
    const f = a.feuille('Tâches', [['Liste de tâches'], [], ['Fait', 'Tâche', 'Priorité', 'Échéance', 'Notes'], [true, 'Première tâche', 'Haute', n], [false, 'Deuxième tâche', 'Moyenne', n + 3], [false, 'Troisième tâche', 'Basse', n + 7]], {
      colonnes: colonnes(50, 260, 100, 110, 220), lignes: { 0: { h: 40 } }, sansQuadrillage: true, figer: { l: 3, c: 0 }, filtre: { zone: 'A3:E30', colonnes: {} },
      validations: [{ zone: 'A4:A30', type: 'case' }, { zone: 'C4:C30', type: 'liste', a: 'Haute;Moyenne;Basse' }],
      regles: [{ zone: 'B4:E30', type: 'formule', a: '=$A4=VRAI', style: { c: '#8a8a8a', s: true }, stop: true }, { zone: 'D4:D30', type: 'formule', a: '=ET($D4<>"";$D4<AUJOURDHUI())', style: { c: '#c00000' } }],
    });
    a.style(f, 'A1', TITRE).style(f, 'A3:E3', ENTÊTE).style(f, 'A4:E30', CADRE).style(f, 'A3:A30', { a: 'center' }).style(f, 'D4:D30', DATE).style(f, 'E4:E30', { w: true });
    return a.doc(f);
  }),
  faire('facture', 'Facture', 'Travail', () => {
    const a = new Atelier();
    const n = aujourdhui();
    const lignes = Array.from({ length: 6 }, (_, i): Contenu[] => (i === 0 ? ['Prestation', 1, 250] : i === 1 ? ['Déplacement', 2, 35] : ['', '', '']).concat(`=SI(B${i + 11}*C${i + 11};B${i + 11}*C${i + 11};"")`));
    const f = a.feuille('Facture', [['FACTURE'], ['Nom de l’entreprise', null, 'Numéro', 'F-001'], ['Adresse', null, 'Date', n], ['Code postal et ville', null, 'Échéance', '=D3+30'], [], ['Facturé à'], ['Nom du client'], ['Adresse du client'], [], ['Description', 'Quantité', 'Prix unitaire HT', 'Montant HT'], ...lignes, [null, null, 'Total HT', '=SOMME(D11:D16)'], [null, null, 'TVA', 0.2], [null, null, 'Montant de la TVA', '=D17*D18'], [null, null, 'Total TTC', '=D17+D19']], {
      colonnes: colonnes(280, 80, 140, 120), lignes: { 0: { h: 44 } }, sansQuadrillage: true, impression: { ...impressionParDéfaut(), centrer: true, ajuster: 'page' },
    });
    a.style(f, 'A1', { ...TITRE, t: 22 }).style(f, 'A2 A6 C2:C4', { b: true }).style(f, 'D2:D4', { a: 'right' }).style(f, 'D3:D4', { n: 'dd/mm/yyyy' }).style(f, 'A10:D10', ENTÊTE).style(f, 'B10:D10', { a: 'right' }).style(f, 'A11:D16', CADRE).style(f, 'C11:D17 D19:D20', EUROS).style(f, 'C17:D20', CADRE).style(f, 'D18', { n: '0%' }).style(f, 'C20:D20', { b: true, f: GRIS });
    return a.doc(f);
  }),
  faire('depenses', 'Suivi des dépenses', 'Personnel', () => {
    const a = new Atelier();
    const n = aujourdhui();
    const l: [number, string, string, number][] = [[9, 'Courses', 'Supermarché', 48.2], [7, 'Transports', 'Ticket de train', 22], [6, 'Loisirs', 'Cinéma', 9.5], [4, 'Courses', 'Marché', 17.8], [2, 'Maison', 'Ampoules', 12.99], [1, 'Loisirs', 'Livre', 8.4]];
    const types = ['Courses', 'Transports', 'Loisirs', 'Maison', 'Santé'];
    const f = a.feuille('Dépenses', [['Suivi des dépenses'], [], ['Date', 'Catégorie', 'Détail', 'Montant', null, 'Catégorie', 'Total'], ...Array.from({ length: 6 }, (_, i): (Contenu | null)[] => [n - l[i][0], l[i][1], l[i][2], l[i][3], null, ...(i < 5 ? [types[i], `=SOMME.SI(B$4:B$200;F${i + 4};D$4:D$200)`] : ['Total', '=SOMME(G4:G8)'])])], {
      colonnes: colonnes(100, 120, 200, 100, 30, 120, 100), lignes: { 0: { h: 40 } }, sansQuadrillage: true, figer: { l: 3, c: 0 },
      validations: [{ zone: 'B4:B200', type: 'liste', a: '=$F$4:$F$8' }],
      objets: [graphique({ type: 'anneau', titre: 'Où va l’argent', categories: 'Dépenses!$F$4:$F$8', series: [{ nom: '=Dépenses!$G$3', valeurs: 'Dépenses!$G$4:$G$8' }], legende: 'droite' }, 10, 5, 360, 240)],
    });
    a.style(f, 'A1', TITRE).style(f, 'A3:D3 F3:G3', ENTÊTE).style(f, 'A4:D40 F4:G9', CADRE).style(f, 'A4:A40', DATE).style(f, 'D4:D40 G4:G9', EUROS).style(f, 'D3 G3', { a: 'right' }).style(f, 'F9:G9', { b: true, f: GRIS });
    return a.doc(f);
  }),
  faire('pret', 'Calcul d’un prêt', 'Travail', () => {
    const a = new Atelier();
    const f = a.feuille('Prêt', [['Calcul d’un prêt'], [], ['Montant emprunté', 10000], ['Taux annuel', 0.035], ['Durée en mois', 24], [], ['Mensualité', '=-VPM(B4/12;B5;B3)'], ['Coût total du crédit', '=B7*B5-B3'], [], ['Mois', 'Mensualité', 'Intérêts', 'Capital', 'Reste dû'], ...Array.from({ length: 60 }, (_, i): Contenu[] => { const r = i + 11; return [`=SI(${i + 1}<=$B$5;${i + 1};"")`, `=SI(A${r}="";"";$B$7)`, `=SI(A${r}="";"";${i ? `E${r - 1}` : '$B$3'}*$B$4/12)`, `=SI(A${r}="";"";B${r}-C${r})`, `=SI(A${r}="";"";${i ? `E${r - 1}` : '$B$3'}-D${r})`]; })], {
      colonnes: colonnes(180, 110, 110, 110, 120), lignes: { 0: { h: 40 } }, sansQuadrillage: true, figer: { l: 10, c: 0 },
    });
    a.style(f, 'A1', TITRE).style(f, 'A3:B5 A7:B8', CADRE).style(f, 'A7:B8', { b: true, f: GRIS }).style(f, 'B3 B7:B8 B11:E70', EUROS).style(f, 'B4', { n: '0.00%' }).style(f, 'A10:E10', ENTÊTE).style(f, 'B10:E10', { a: 'right' }).style(f, 'A11:A70', { a: 'left' });
    return a.doc(f);
  }),
];

export default modèles;
