import { SheetEngine } from '../formats/sheet/engine';
import { DEFAULT_COLS, DEFAULT_ROWS, type SheetDoc } from '../formats/sheet/model';
import type { Modèle } from './index';

/** Le haut de la première feuille, réduit. */
export function aperçuTableur(doc: SheetDoc): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'aperçu aperçu-tableur';
  const moteur = new SheetEngine(doc);
  const table = document.createElement('table');
  for (let r = 0; r < 12; r++) {
    const ligne = table.insertRow();
    for (let c = 0; c < 5; c++) {
      const cellule = ligne.insertCell();
      const style = moteur.style(r, c);
      cellule.textContent = moteur.display(r, c);
      if (style.b) cellule.style.fontWeight = '700';
      if (style.f) cellule.style.background = style.f;
      if (style.c) cellule.style.color = style.c;
      if (typeof moteur.value(r, c) === 'number') cellule.style.textAlign = 'right';
    }
  }
  cadre.append(table);
  return cadre;
}

const faire = (id: string, titre: string, catégorie: string, créer: () => SheetDoc): Modèle => ({ id, app: 'sheet', titre, catégorie, créer, aperçu: () => aperçuTableur(créer()) });
const base = (extra: Partial<SheetDoc>): SheetDoc => ({ rows: DEFAULT_ROWS, cols: DEFAULT_COLS, cells: {}, styles: {}, colWidths: {}, ...extra });

const modèles: Modèle[] = [
  faire('budget', 'Budget du mois', 'Personnel', () =>
    base({
      cells: { A1: 'Poste', B1: 'Prévu', C1: 'Réel', D1: 'Écart', A2: 'Loyer', B2: '600', C2: '600', D2: '=B2-C2', A3: 'Courses', B3: '250', C3: '230', D3: '=B3-C3', A4: 'Transports', B4: '60', C4: '75', D4: '=B4-C4', A5: 'Total', B5: '=SOMME(B2:B4)', C5: '=SOMME(C2:C4)', D5: '=B5-C5' },
      styles: Object.fromEntries([
        ...['A1', 'B1', 'C1', 'D1'].map((a) => [a, { b: true, f: '#e9edf3' }]),
        ...['B2', 'C2', 'D2', 'B3', 'C3', 'D3', 'B4', 'C4', 'D4'].map((a) => [a, { n: 'eur' }]),
        ...['A5', 'B5', 'C5', 'D5'].map((a) => [a, a === 'A5' ? { b: true } : { b: true, n: 'eur' }]),
      ]),
      colWidths: { 0: 140 },
    }),
  ),
];

export default modèles;
