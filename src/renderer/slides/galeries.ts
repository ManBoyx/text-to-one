import { DISPOSITIONS, PAIRES_DE_POLICES, PALETTES_DE_THÈME, THÈMES, documentVide, estPied, nouvelleDiapo } from '../../formats/slides/themes';
import { corpsDeTexte, type SlideLayout, type SlidesDoc } from '../../formats/slides/model';
import { enHex } from '../../formats/slides/couleurs';
import { FORMES, GROUPES_DE_FORMES, estLigne, lireTracé, tracerForme } from '../../shared/formes';
import { el } from '../ui/dom';
import { familleDe } from '../ui/polices';
import { miniature } from './render';

/** Les galeries du ruban : formes, dispositions, thèmes, couleurs, polices et taille d'un tableau. */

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

/** Toutes les formes, par famille ; `lignes` ajoute les traits, les flèches et le dessin à main levée. */
export function galerieDeFormes(choisir: (c: ChoixDeForme) => void, fermer: () => void, lignes = true): HTMLElement {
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
      const main = document.createElementNS(SVG, 'svg');
      main.setAttribute('viewBox', '0 0 22 22');
      main.setAttribute('width', '22');
      main.innerHTML = '<path d="M3 16c4-14 6 4 9-3s4-7 7-2" fill="none" stroke="currentColor" stroke-width="1.2"/>';
      grille.append(bouton('Dessin à main levée', 'libre', main, { libre: true }));
    } else grille.append(...liste.map((f) => bouton(f.nom, f.id, dessinDeForme(f.id), { shape: f.id })));
    racine.append(el('div', 'menu-titre', g), grille);
  }
  return racine;
}

/** Un document d'une page pour montrer une disposition, avec ses textes d'invite. */
function exemple(doc: SlidesDoc, l: SlideLayout): SlidesDoc {
  const d = nouvelleDiapo(l.id, doc);
  let i = 0;
  const places = l.places.filter((p) => !estPied(p.ph.type));
  for (const o of d.objects) { const p = places[i++]; if (o.type === 'shape') { o.text = corpsDeTexte(p?.prompt ?? ''); if (p?.ph.type === 'pic') { o.fill = 'tx1/10'; } } }
  return { ...doc, slides: [d] };
}

export function galerieDeDispositions(doc: SlidesDoc, courante: string | undefined, choisir: (id: string) => void, fermer: () => void): HTMLElement {
  const grille = el('div', 'galerie-diapos');
  for (const l of doc.layouts) {
    const b = el('button', 'diapo-tuile');
    b.type = 'button';
    b.dataset.disposition = l.id;
    b.setAttribute('aria-pressed', String(l.id === courante));
    b.append(miniature(exemple(doc, l), 0, 132), el('span', 'diapo-nom', l.name));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { fermer(); choisir(l.id); });
    grille.append(b);
  }
  return grille;
}

/** L'aperçu d'un thème : son titre, un texte et ses six couleurs. */
export function aperçuDeThème(id: string, largeur: number, w = 960, h = 540): HTMLElement {
  const doc = documentVide(id, w, h);
  doc.slides.push(nouvelleDiapo('title', doc));
  const d = doc.slides[0];
  const [titre, sous] = d.objects;
  if (titre?.type === 'shape') titre.text = corpsDeTexte('Aa', { size: 96 });
  if (sous?.type === 'shape') sous.text = corpsDeTexte(doc.theme.name, { size: 34 });
  const boîte = miniature(doc, 0, largeur);
  const barre = el('div', 'thème-couleurs');
  for (let i = 1; i <= 6; i++) { const c = el('span'); c.style.background = enHex(`accent${i}`, doc.theme); barre.append(c); }
  boîte.append(barre);
  return boîte;
}
export function tuileDeThème(id: string, nom: string, largeur: number, choisir: () => void): HTMLButtonElement {
  const b = el('button', 'diapo-tuile thème-tuile');
  b.type = 'button';
  b.dataset.theme = id;
  b.title = `Thème ${nom}`;
  b.setAttribute('aria-label', b.title);
  b.append(aperçuDeThème(id, largeur));
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', choisir);
  return b;
}
export function galerieDeThèmes(courant: string, choisir: (id: string) => void, fermer: () => void): HTMLElement {
  const grille = el('div', 'galerie-diapos');
  for (const t of THÈMES) {
    const b = tuileDeThème(t.id, t.name, 132, () => { fermer(); choisir(t.id); });
    b.setAttribute('aria-pressed', String(t.id === courant));
    b.append(el('span', 'diapo-nom', t.name));
    grille.append(b);
  }
  return grille;
}

export function galerieDeCouleurs(choisir: (i: number) => void, fermer: () => void): HTMLElement {
  const liste = el('div', 'galerie-lignes');
  PALETTES_DE_THÈME.forEach((p, i) => {
    const b = el('button', 'popup-item palette-ligne');
    b.type = 'button';
    b.dataset.palette = p.nom;
    const bande = el('span', 'palette-bande');
    for (const c of ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const) { const x = el('i'); x.style.background = p.colors[c]; bande.append(x); }
    b.append(bande, el('span', undefined, p.nom));
    b.addEventListener('click', () => { fermer(); choisir(i); });
    liste.append(b);
  });
  return liste;
}
export function galerieDePolices(choisir: (titre: string, texte: string) => void, fermer: () => void): HTMLElement {
  const liste = el('div', 'galerie-lignes');
  for (const [titre, texte] of PAIRES_DE_POLICES) {
    const b = el('button', 'popup-item paire-de-polices');
    b.type = 'button';
    const [a, c] = [el('span', 'paire-titre', titre), el('span', 'paire-texte', texte)];
    a.style.fontFamily = familleDe(titre);
    c.style.fontFamily = familleDe(texte);
    b.append(a, c);
    b.addEventListener('click', () => { fermer(); choisir(titre, texte); });
    liste.append(b);
  }
  return liste;
}

/** La grille qui donne la taille d'un tableau neuf. */
export function grilleDeTableau(insérer: (rangées: number, colonnes: number) => void, fermer: () => void): HTMLElement {
  const racine = el('div', 'grille-tableau');
  const légende = el('p', 'grille-légende', 'Insérer un tableau');
  const grille = el('div', 'grille-cases');
  const viser = (r: number, c: number): void => {
    légende.textContent = r ? `${c} × ${r}` : 'Insérer un tableau';
    for (const b of grille.children as HTMLCollectionOf<HTMLElement>) b.classList.toggle('est-visée', Number(b.dataset.r) <= r && Number(b.dataset.c) <= c);
  };
  for (let r = 1; r <= 8; r++) for (let c = 1; c <= 10; c++) {
    const b = el('button', 'grille-case');
    b.type = 'button';
    b.dataset.r = String(r);
    b.dataset.c = String(c);
    b.setAttribute('aria-label', `Tableau de ${c} colonnes et ${r} lignes`);
    b.addEventListener('pointerenter', () => viser(r, c));
    b.addEventListener('focus', () => viser(r, c));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { fermer(); insérer(r, c); });
    grille.append(b);
  }
  grille.addEventListener('pointerleave', () => viser(0, 0));
  racine.append(légende, grille);
  return racine;
}

export const nomDeDisposition = (id: string): string => DISPOSITIONS.find(([x]) => x === id)?.[1] ?? id;
