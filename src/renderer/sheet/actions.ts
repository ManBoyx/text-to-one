import { clé, type Bordures } from '../../formats/sheet/classeur';
import { formater, changerDécimales, codeEnFrançais, FORMATS_COURANTS, numéroDeDate } from '../../formats/sheet/nombres';
import { MAX_COLS, MAX_ROWS, uneSeule, type Alignement, type Bord, type Range, type Style } from '../../formats/sheet/model';
import { aDesTitres, appliquerFiltre, basculerFiltre, copier, coller, sommeAuto, trier, zoneAutour, type Charge } from '../../formats/sheet/outils';
import { prêt, type Atelier } from './atelier';

// Les commandes du tableur : ce que font le ruban, le clavier et le clic droit.

type Drapeau = 'b' | 'i' | 's' | 'w';

/** Change la présentation de la sélection. */
export function styler(a: Atelier, patch: Partial<Style> | ((s: Style, r: number, c: number) => Style)): void {
  if (!prêt(a)) return;
  a.c.styler(a.grille.zones, patch);
  a.changé();
}
export const styleActif = (a: Atelier): Style => a.c.style(a.grille.active.r, a.grille.active.c);
export const basculer = (a: Atelier, quoi: Drapeau): void => styler(a, { [quoi]: styleActif(a)[quoi] ? undefined : true });
export const souligner = (a: Atelier, u: 'simple' | 'double' = 'simple'): void => styler(a, { u: styleActif(a).u === u ? undefined : u });
export const aligner = (a: Atelier, v: Alignement): void => styler(a, { a: styleActif(a).a === v ? undefined : v });
export const alignerHauteur = (a: Atelier, v: Style['v']): void => styler(a, { v });
export const retrait = (a: Atelier, pas: 1 | -1): void => styler(a, (s) => ({ ...s, d: Math.max(0, Math.min(15, (s.d ?? 0) + pas)) || undefined, ...(pas > 0 && !s.a ? { a: 'left' as const } : {}) }));
const TAILLES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
export const grandir = (a: Atelier, sens: 1 | -1): void => styler(a, (s) => {
  const t = s.t ?? a.c.taille;
  return { ...s, t: (sens > 0 ? TAILLES.find((x) => x > t) : [...TAILLES].reverse().find((x) => x < t)) ?? t };
});
export const formaterEn = (a: Atelier, code: string | undefined): void => styler(a, { n: !code || code === 'General' ? undefined : code });
export const décimales = (a: Atelier, sens: 1 | -1): void => styler(a, (s, r, c) => {
  const v = a.c.valeur(r, c);
  return { ...s, n: changerDécimales(s.n ?? a.c.code(r, c), sens, typeof v === 'number' ? v : undefined) };
});
/** Le nom du format de la cellule active, pour la liste du ruban. */
export function formatActif(a: Atelier): string {
  const code = a.c.code(a.grille.active.r, a.grille.active.c);
  return !code || code === 'General' ? 'general' : (FORMATS_COURANTS.find((f) => f.code === code)?.id ?? code);
}
export const nomDuFormat = (valeur: string): string => FORMATS_COURANTS.find((f) => f.id === valeur)?.nom ?? codeEnFrançais(valeur);
export const exempleDeFormat = (a: Atelier, code: string): string => { const v = a.c.valeur(a.grille.active.r, a.grille.active.c); return formater(typeof v === 'number' ? v : 1234.5, code).texte; };

export function border(a: Atelier, quoi: Bordures, bord: Bord): void {
  if (!prêt(a)) return;
  a.c.border(a.grille.zones, quoi, bord);
  a.changé();
}

export function effacer(a: Atelier, quoi: 'contenu' | 'formats' | 'notes' | 'liens' | 'tout' = 'contenu'): void {
  if (!prêt(a)) return;
  a.c.effacer(a.grille.zones, quoi);
  a.changé();
}

/** Fusionne et centre, ou défait la fusion si la sélection en contient une. */
export function fusionner(a: Atelier, mode: 'centrer' | 'tout' | 'lignes' | 'colonnes' | 'défaire'): void {
  if (!prêt(a)) return;
  const { c, grille } = a;
  const z = grille.range();
  const fusionnée = c.fusionDe(z.r1, z.c1);
  if (mode === 'défaire' || (mode === 'centrer' && fusionnée && grille.seule())) c.défusionner(grille.zones);
  else {
    if (uneSeule(z)) { a.notify({ kind: 'info', text: 'Sélectionne plusieurs cellules à réunir.' }); return; }
    const perdu = c.fusionner(z, mode === 'centrer' ? 'tout' : mode);
    if (mode === 'centrer') c.styler([z], { a: 'center' });
    if (perdu) a.notify({ kind: 'info', text: 'Seul le contenu de la première cellule a été gardé. Ctrl+Z pour revenir.' });
  }
  a.changé();
  grille.choisir([c.élargir(z)], { r: z.r1, c: z.c1 }, false);
}
export const estFusionnée = (a: Atelier): boolean => a.c.fusionDe(a.grille.active.r, a.grille.active.c) !== null;

// ---------- Lignes et colonnes ----------

const bornes = (a: Atelier, axe: 'ligne' | 'colonne'): [number, number] => { const z = a.grille.range(); return axe === 'ligne' ? [z.r1, z.r2] : [z.c1, z.c2]; };
export function insérer(a: Atelier, axe: 'ligne' | 'colonne', après = false): void {
  if (!prêt(a)) return;
  const [x, y] = bornes(a, axe);
  const n = y - x + 1;
  if (n > 5000) { a.notify({ kind: 'info', text: 'Choisis moins de lignes ou de colonnes à insérer.' }); return; }
  if (!a.c.décaler(axe, après ? y + 1 : x, n)) { a.notify({ kind: 'error', text: 'Impossible : des données sortiraient de la feuille.' }); return; }
  a.changé();
  const z = a.grille.range();
  if (après) a.grille.choisir([axe === 'ligne' ? { ...z, r1: y + 1, r2: y + n } : { ...z, c1: y + 1, c2: y + n }]);
}
export function supprimer(a: Atelier, axe: 'ligne' | 'colonne'): void {
  if (!prêt(a)) return;
  const [x, y] = bornes(a, axe);
  const max = axe === 'ligne' ? MAX_ROWS : MAX_COLS;
  if (y - x + 1 >= max) { a.c.effacer(a.grille.zones, 'tout'); a.changé(); return; }
  a.c.décaler(axe, x, -(y - x + 1));
  a.changé();
  const { r, c } = a.grille.active;
  a.grille.select(axe === 'ligne' ? { r: x, c } : { r, c: x });
}
/** Insère ou retire des cellules en poussant seulement celles d'à côté. */
export function décalerCellules(a: Atelier, sens: 'bas' | 'droite' | 'haut' | 'gauche'): void {
  if (!prêt(a)) return;
  const { c } = a;
  const z = c.borner(a.grille.range());
  const e = c.étendue();
  const [h, l] = [z.r2 - z.r1 + 1, z.c2 - z.c1 + 1];
  const vertical = sens === 'bas' || sens === 'haut';
  const fin = vertical ? e.r : e.c;
  const début = vertical ? (sens === 'bas' ? z.r1 : z.r2 + 1) : sens === 'droite' ? z.c1 : z.c2 + 1;
  if (sens === 'haut' || sens === 'gauche') c.effacer([z], 'tout');
  if (fin >= début) {
    const reste: Range = vertical ? { ...z, r1: début, r2: fin } : { ...z, c1: début, c2: fin };
    if (!c.déplacer(reste, vertical ? début + (sens === 'bas' ? h : -h) : z.r1, vertical ? z.c1 : début + (sens === 'droite' ? l : -l))) { a.notify({ kind: 'error', text: 'Impossible : une cellule fusionnée est coupée, ou des données sortiraient de la feuille.' }); c.abandonner(); a.rafraîchir(); return; }
  }
  a.changé();
}
export function masquer(a: Atelier, axe: 'ligne' | 'colonne', cacher: boolean): void {
  if (!prêt(a)) return;
  for (const z of a.grille.zones) {
    // Pour réafficher, on prend aussi les voisines : c'est là que se cachent les lignes masquées.
    if (axe === 'ligne') a.c.réglerLignes(cacher ? z.r1 : Math.max(0, z.r1 - 1), Math.min(cacher ? z.r2 : z.r2 + 1, Math.max(z.r1, a.c.étendue().r + 200)), { m: cacher ? true : undefined });
    else a.c.réglerColonnes(cacher ? z.c1 : Math.max(0, z.c1 - 1), Math.min(cacher ? z.c2 : z.c2 + 1, MAX_COLS - 1), { m: cacher ? true : undefined });
  }
  a.changé();
}
export function figer(a: Atelier, quoi: 'sélection' | 'ligne' | 'colonne' | 'rien'): void {
  if (!prêt(a)) return;
  const { r, c } = a.grille.active;
  const figé = quoi === 'ligne' ? { l: 1, c: 0 } : quoi === 'colonne' ? { l: 0, c: 1 } : quoi === 'rien' ? undefined : { l: Math.min(r, 40), c: Math.min(c, 15) };
  if (quoi === 'sélection' && !r && !c) { a.notify({ kind: 'info', text: 'Choisis d’abord la cellule sous la ligne et à droite de la colonne à garder à l’écran.' }); return; }
  a.c.changer({ figer: figé });
  a.changé();
}

// ---------- Données ----------

/** Le tableau à trier ou à filtrer : la sélection, ou ce qui entoure la cellule active. */
export const tableau = (a: Atelier): Range => (a.grille.seule() ? zoneAutour(a.c, a.grille.active.r, a.grille.active.c) : a.c.borner(a.grille.range()));
export function trierPar(a: Atelier, sens: 1 | -1, colonne = a.grille.active.c): void {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (z.r1 === z.r2) { a.notify({ kind: 'info', text: 'Place-toi dans un tableau à trier.' }); return; }
  const message = trier(a.c, z, [{ colonne, sens }], aDesTitres(a.c, z));
  if (message) a.notify({ kind: 'info', text: message });
  else a.changé();
}
export function filtrer(a: Atelier): void {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (!a.c.f.filtre && z.r1 === z.r2) { a.notify({ kind: 'info', text: 'Place-toi dans un tableau à filtrer.' }); return; }
  basculerFiltre(a.c, z);
  a.changé();
}
export function réappliquerFiltre(a: Atelier, vider = false): void {
  const { filtre } = a.c.f;
  if (!filtre) return;
  if (vider) a.c.changer({ filtre: { ...filtre, colonnes: {} } });
  appliquerFiltre(a.c);
  a.changé();
}
export function somme(a: Atelier, fonction = 'SOMME'): void {
  if (!prêt(a)) return;
  const f = sommeAuto(a.c, a.grille.range(), fonction);
  if (!f) { a.changé(); return; }
  // Comme Excel : la formule devinée reste ouverte pour être vérifiée.
  a.grille.select({ r: f.r, c: f.c });
  a.saisie.commencer(f.formule);
}
/** Ctrl+D et Ctrl+R : la première ligne (ou colonne) de la sélection remplit le reste. */
export function remplir(a: Atelier, sens: 'bas' | 'droite'): void {
  if (!prêt(a)) return;
  const { c, grille } = a;
  let z = c.borner(grille.range());
  const seul = sens === 'bas' ? z.r1 === z.r2 : z.c1 === z.c2;
  if (seul) z = sens === 'bas' ? { ...z, r1: Math.max(0, z.r1 - 1) } : { ...z, c1: Math.max(0, z.c1 - 1) };
  const source = sens === 'bas' ? { ...z, r2: z.r1 } : { ...z, c2: z.c1 };
  if (source.r2 === z.r2 && source.c2 === z.c2) return;
  coller(c, copier(c, source), z);
  a.changé();
}
export function dater(a: Atelier, heure: boolean): void {
  if (!prêt(a)) return;
  const d = new Date();
  const { r, c } = a.grille.active;
  const v = heure ? (d.getHours() * 60 + d.getMinutes()) / 1440 : numéroDeDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  a.c.poser(r, c, v);
  a.c.styler([{ r1: r, c1: c, r2: r, c2: c }], { n: heure ? 'hh:mm' : 'dd/mm/yyyy' });
  a.changé();
}
export const ouvrirLien = (a: Atelier, r: number, c: number): void => {
  const lien = a.c.f.liens.get(clé(r, c));
  if (!lien) return;
  if (/^(https?|mailto|tel):/i.test(lien)) a.bridge.openExternal(lien);
  else { const f = /^#?(?:'((?:[^']|'')+)'|([^!]+))!/.exec(lien); const i = f ? a.c.feuilles.findIndex((x) => x.nom.toLowerCase() === (f[1]?.replace(/''/g, "'") ?? f[2]).toLowerCase()) : -1; if (i >= 0) a.montrerFeuille(i); }
};

// ---------- Mises en forme toutes faites ----------

export const STYLES_DE_CELLULE: { nom: string; style: Style }[] = [
  { nom: 'Titre', style: { b: true, t: 18 } },
  { nom: 'Sous-titre', style: { b: true, t: 13, g: { b: { t: 'medium', c: '#595959' } } } },
  { nom: 'Total', style: { b: true, g: { h: { t: 'thin', c: '#000000' }, b: { t: 'double', c: '#000000' } } } },
  { nom: 'Bon', style: { c: '#006100', f: '#c6efce' } },
  { nom: 'Neutre', style: { c: '#7f6000', f: '#ffeb9c' } },
  { nom: 'Insuffisant', style: { c: '#9c0006', f: '#ffc7ce' } },
  { nom: 'À remplir', style: { f: '#fff9e0', g: { h: { t: 'thin', c: '#bfbfbf' }, d: { t: 'thin', c: '#bfbfbf' }, b: { t: 'thin', c: '#bfbfbf' }, g: { t: 'thin', c: '#bfbfbf' } } } },
  { nom: 'Explication', style: { i: true, c: '#7f7f7f' } },
];
export const TEINTES_DE_TABLEAU: { nom: string; tête: string; bande: string; trait: string }[] = [
  { nom: 'Gris foncé', tête: '#404040', bande: '#f2f2f2', trait: '#bfbfbf' },
  { nom: 'Gris clair', tête: '#d9d9d9', bande: '#f7f7f7', trait: '#d9d9d9' },
  { nom: 'Bleu', tête: '#1f4e79', bande: '#e8f0f8', trait: '#9dc3e6' },
  { nom: 'Vert', tête: '#375623', bande: '#edf5e7', trait: '#a9d18e' },
  { nom: 'Orange', tête: '#843c0c', bande: '#fdf0e7', trait: '#f4b183' },
  { nom: 'Violet', tête: '#4b2e83', bande: '#f1edf8', trait: '#b4a7d6' },
];
/** « Mettre sous forme de tableau » : titres, bandes, bordures et filtre. */
export function habillerTableau(a: Atelier, t: (typeof TEINTES_DE_TABLEAU)[number]): void {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (uneSeule(z)) { a.notify({ kind: 'info', text: 'Place-toi dans un tableau, ou sélectionne-le.' }); return; }
  const trait: Bord = { t: 'thin', c: t.trait };
  const clair = parseInt(t.tête.slice(1, 3), 16) > 0xa0;
  a.c.styler([z], (s, r) => (r === z.r1 ? { ...s, b: true, f: t.tête, c: clair ? '#000000' : '#ffffff' } : { ...s, f: (r - z.r1) % 2 === 0 ? t.bande : undefined }));
  a.c.border([z], 'toutes', trait);
  if (!a.c.f.filtre && z.r2 > z.r1) basculerFiltre(a.c, z);
  a.changé();
  a.grille.choisir([z], a.grille.active, false);
}

/** Reproduire la mise en forme : le pinceau d'Excel. */
export class Pinceau {
  private charge: Charge | null = null;
  constructor(private readonly a: () => Atelier, private readonly surÉtat: (actif: boolean) => void) {}
  get actif(): boolean { return this.charge !== null; }
  basculer(): void {
    if (this.charge) { this.poser(); return; }
    this.charge = copier(this.a().c, this.a().grille.range());
    this.surÉtat(true);
  }
  poser(): void { this.charge = null; this.surÉtat(false); }
  /** Au relâchement de la souris : la zone choisie prend la mise en forme. */
  appliquer(): void {
    if (!this.charge) return;
    const { c, grille } = this.a();
    const z = coller(c, this.charge, grille.range(), { quoi: 'formats' });
    grille.choisir([z], undefined, false);
    this.a().changé();
    this.poser();
  }
}
