import type { Graphique } from '../../shared/graphiques';
import { colName as colonne } from '../sheet/model';
import { échapper } from '../xml';
import type { RéférencesDeGraphique } from './graphique';
import { ConstructeurOoxml, NS_RELATIONS } from './paquet';

/** Le petit classeur Excel caché derrière un graphique : c'est lui que Word et PowerPoint ouvrent avec « Modifier les données ». */
export function classeurDeGraphique(g: Graphique): { octets: Uint8Array; refs: RéférencesDeGraphique } {
  const nuage = g.type === 'nuage';
  const lignes = Math.max(g.catégories.length, ...g.séries.map((s) => s.valeurs.length));
  const texte = (ref: string, t: string): string => `<c r="${ref}" t="inlineStr"><is><t>${échapper(t)}</t></is></c>`;
  const nombre = (ref: string, v: number | null | undefined): string => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : '');
  const rangs = [`<row r="1">${texte('A1', nuage ? 'X' : '')}${g.séries.map((s, i) => texte(`${colonne(i + 1)}1`, s.nom)).join('')}</row>`];
  for (let r = 0; r < lignes; r++) rangs.push(`<row r="${r + 2}">${nuage ? nombre(`A${r + 2}`, g.séries[0]?.x?.[r] ?? r + 1) : texte(`A${r + 2}`, g.catégories[r] ?? '')}${g.séries.map((s, i) => nombre(`${colonne(i + 1)}${r + 2}`, s.valeurs[r])).join('')}</row>`);
  const c = new ConstructeurOoxml();
  c.partie('xl/worksheets/sheet1.xml', `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rangs.join('')}</sheetData></worksheet>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
  c.partie('xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_RELATIONS}"><sheets><sheet name="Feuille1" sheetId="1" r:id="${c.relier('xl/workbook.xml', 'worksheet', 'xl/worksheets/sheet1.xml')}"/></sheets></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  c.relier('', 'officeDocument', 'xl/workbook.xml');
  const plage = (l: string): string => `Feuille1!$${l}$2:$${l}$${lignes + 1}`;
  return { octets: c.construire(), refs: { catégories: plage('A'), séries: g.séries.map((_, i) => ({ nom: `Feuille1!$${colonne(i + 1)}$1`, valeurs: plage(colonne(i + 1)), ...(nuage ? { x: plage('A') } : {}) })) } };
}
