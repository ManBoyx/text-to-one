import { FORMES, GROUPES_DE_FORMES, estLigne, lireTracé, tracerForme } from '../../shared/formes';
import { el } from './dom';

const SVG = 'http://www.w3.org/2000/svg';

export function dessinDeForme(id: string, taille = 22): SVGElement {
  const f = FORMES.find((x) => x.id === id);
  const [w, h] = estLigne(id) ? [taille - 4, taille - 6] : /callout\d?$/i.test(id) && f?.groupe === 'Bulles et légendes' ? [taille * (/^wedge|^cloud/.test(id) ? 0.86 : 0.62), taille * 0.56] : id === 'upDownArrow' ? [taille * 0.5, taille - 2] : /^(rect|roundRect|parallelogram|trapezoid|flowChart|ribbon|leftRight|rightArrow|leftArrow|homePlate|chevron|cloud|frame|snip|round|plaque|bevel|wave|doubleWave|horizontalScroll)/i.test(id) ? [taille - 2, taille * 0.68] : [taille - 4, taille - 4];
  const parts = tracerForme(id, w, h, id === 'quadArrow' ? [14000, 18000, 18000] : f?.adj);
  // La pointe d'une légende sort de son cadre : c'est l'ensemble qui est centré.
  const [xs, ys] = [0, 1].map((k) => [k ? h : w, 0, ...parts.flatMap((t) => lireTracé(t.d).flatMap(([, v]) => (v.length ? [v[v.length - 2 + k]] : [])))]);
  const [cx, cy] = [xs, ys].map((v) => (Math.min(...v) + Math.max(...v)) / 2);
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('width', String(taille));
  s.setAttribute('height', String(taille));
  s.setAttribute('viewBox', `${cx - taille / 2} ${cy - taille / 2} ${taille} ${taille}`);
  s.setAttribute('aria-hidden', 'true');
  for (const t of parts) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', t.d);
    p.setAttribute('fill', t.trait === false ? 'currentColor' : 'none');
    if (t.trait === false) p.setAttribute('fill-opacity', '0.14');
    else { p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.2'); p.setAttribute('stroke-linejoin', 'round'); }
    s.append(p);
  }
  return s;
}

export type ChoixDeForme = { shape: string; bouts?: 'fin' | 'deux' } | { libre: true };

/** Toutes les formes, par famille ; `lignes` ajoute les traits et les flèches, `libre` le dessin à main levée. */
export function galerieDeFormes(choisir: (c: ChoixDeForme) => void, fermer: () => void, lignes = true, libre = lignes): HTMLElement {
  const racine = el('div', 'galerie-formes');
  const bouton = (nom: string, forme: string, dessin: SVGElement, c: ChoixDeForme): HTMLButtonElement => {
    const b = el('button', 'forme-case');
    b.type = 'button';
    b.dataset.forme = forme;
    b.title = nom;
    b.setAttribute('aria-label', nom);
    b.append(dessin);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { fermer(); choisir(c); });
    return b;
  };
  const flèche = (dessin: SVGElement, deux: boolean): SVGElement => {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', `M18 11.5V16h-4.5${deux ? 'M0 4.5V0h4.5' : ''}`);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.2');
    dessin.append(p);
    return dessin;
  };
  for (const g of GROUPES_DE_FORMES) {
    if (g === 'Lignes' && !lignes) continue;
    const grille = el('div', 'formes-grille');
    const liste = FORMES.filter((f) => f.groupe === g && f.id !== 'lineInv');
    if (g === 'Lignes') {
      grille.append(bouton('Trait', 'line', dessinDeForme('line'), { shape: 'line' }), bouton('Flèche', 'fleche', flèche(dessinDeForme('line'), false), { shape: 'line', bouts: 'fin' }), bouton('Double flèche', 'double-fleche', flèche(dessinDeForme('line'), true), { shape: 'line', bouts: 'deux' }));
      for (const f of liste.filter((x) => /(bent|curved)Connector3/.test(x.id))) grille.append(bouton(f.nom, f.id, dessinDeForme(f.id), { shape: f.id }), bouton(`${f.nom}, avec flèche`, `${f.id}-fleche`, dessinDeForme(f.id), { shape: f.id, bouts: 'fin' }));
      if (libre) {
      const main = document.createElementNS(SVG, 'svg');
      main.setAttribute('viewBox', '0 0 22 22');
      main.setAttribute('width', '22');
      main.innerHTML = '<path d="M3 16c4-14 6 4 9-3s4-7 7-2" fill="none" stroke="currentColor" stroke-width="1.2"/>';
      grille.append(bouton('Dessin à main levée', 'libre', main, { libre: true }));
      }
    } else grille.append(...liste.map((f) => bouton(f.nom, f.id, dessinDeForme(f.id), { shape: f.id })));
    racine.append(el('div', 'menu-titre', g), grille);
  }
  return racine;
}
