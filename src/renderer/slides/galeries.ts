import { DISPOSITIONS, PAIRES_DE_POLICES, PALETTES_DE_THÈME, THÈMES, documentVide, estPied, nouvelleDiapo } from '../../formats/slides/themes';
import { corpsDeTexte, type SlideLayout, type SlidesDoc } from '../../formats/slides/model';
import { enHex } from '../../formats/slides/couleurs';
import { el } from '../ui/dom';
import { familleDe } from '../ui/polices';
import { miniature } from './render';

/** Les galeries du ruban : dispositions, thèmes, couleurs, polices et taille d'un tableau. */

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
