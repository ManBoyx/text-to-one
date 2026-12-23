import type { Graphique } from '../../shared/graphiques';
import type { RéférencesDeGraphique } from '../ooxml/graphique';
import type { Classeur, Feuille } from './classeur';
import { contient, lireRéférence, uneSeule, écrireRéférence, type GraphiqueDeFeuille, type Range } from './model';
import { estFormatDeDate } from './nombres';

const MAX_POINTS = 2000;

/** Les cellules d'une zone, dans l'ordre ; les lignes masquées ne sont pas dessinées, comme dans Excel. */
function cellules(c: Classeur, f: Feuille, ref: string | undefined): { f: Feuille; r: number; c: number }[] {
  const x = ref ? lireRéférence(ref) : null;
  const feuille = x && (x.feuille === null ? f : c.parNom(x.feuille));
  if (!x || !feuille) return [];
  const z = c.borner(x.zone, feuille);
  const l: { f: Feuille; r: number; c: number }[] = [];
  for (let r = z.r1; r <= z.r2 && l.length < MAX_POINTS; r++) {
    if (feuille.lignes[r]?.m || feuille.lignes[r]?.f) continue;
    for (let k = z.c1; k <= z.c2 && l.length < MAX_POINTS; k++) if (!feuille.colonnes[k]?.m) l.push({ f: feuille, r, c: k });
  }
  return l;
}

/** Le graphique tel qu'il se dessine maintenant, avec les valeurs du classeur, et les adresses de ces valeurs. */
export function résoudreGraphique(c: Classeur, g: GraphiqueDeFeuille, f = c.f): { graphique: Graphique; refs: RéférencesDeGraphique } {
  const nombres = (ref: string | undefined) => cellules(c, f, ref).map((x) => { const v = c.valeur(x.r, x.c, x.f); return typeof v === 'number' ? v : null; });
  const premières = cellules(c, f, g.series[0]?.valeurs);
  const code = premières.map((x) => c.code(x.r, x.c, x.f)).find((n) => n && n !== 'General') ?? '';
  const séries = g.series.map((s, i) => {
    const ref = s.nom?.startsWith('=') ? s.nom.slice(1) : undefined;
    const nom = ref ? cellules(c, f, ref).map((x) => c.texte(x.r, x.c, x.f)).join(' ') : s.nom;
    return { nom: nom || `Série ${i + 1}`, valeurs: nombres(s.valeurs), ...(s.x ? { x: nombres(s.x) } : {}), ...(s.couleur ? { couleur: s.couleur } : {}) };
  });
  const longueur = Math.max(0, ...séries.map((s) => s.valeurs.length));
  const lues = cellules(c, f, g.categories).map((x) => c.texte(x.r, x.c, x.f));
  const catégories = Array.from({ length: longueur }, (_, i) => lues[i] ?? (lues.length ? '' : String(i + 1)));
  const complet = (t: string | undefined): string | undefined => { const x = t ? lireRéférence(t) : null; if (!x) return undefined; const { zone: z } = x; const nom = x.feuille ?? f.nom; return écrireRéférence(nom, z, true); };
  return {
    graphique: {
      type: g.type, catégories, séries,
      ...(g.titre ? { titre: g.titre } : {}), ...(g.legende ? { légende: g.legende } : {}), ...(g.etiquettes ? { étiquettes: true } : {}), ...(g.titreX ? { titreX: g.titreX } : {}), ...(g.titreY ? { titreY: g.titreY } : {}), ...(g.sansGrille ? { grille: false } : {}),
      ...(g.min !== undefined ? { min: g.min } : {}), ...(g.max !== undefined ? { max: g.max } : {}), ...(/%/.test(code) ? { format: 'pourcentage' as const } : /€/.test(code) ? { format: 'euro' as const } : {}),
    },
    refs: { catégories: complet(g.categories), séries: g.series.map((s) => ({ nom: s.nom?.startsWith('=') ? complet(s.nom.slice(1)) : undefined, valeurs: complet(s.valeurs), x: complet(s.x) })) },
  };
}

/** Devine un graphique à partir d'une sélection : titres en haut, libellés à gauche, une série par colonne (ou par ligne si le tableau est large). */
export function graphiqueDepuis(c: Classeur, sélection: Range, type: GraphiqueDeFeuille['type'], f = c.f): GraphiqueDeFeuille {
  const z = c.borner(sélection, f);
  const nombre = (r: number, k: number) => typeof c.valeur(r, k, f) === 'number' && !estFormatDeDate(c.code(r, k, f));
  const ref = (r1: number, c1: number, r2: number, c2: number) => écrireRéférence(f.nom, { r1, c1, r2, c2 });
  const [h, l] = [z.r2 - z.r1 + 1, z.c2 - z.c1 + 1];
  if (uneSeule(z)) return { type, series: [{ valeurs: ref(z.r1, z.c1, z.r2, z.c2) }] };
  // Une première colonne qui n'est pas faite de nombres, ou qui a un coin vide au-dessus d'années : ce sont les libellés.
  const bas = Math.min(z.r2, z.r1 + 50);
  const droite = Math.min(z.c2, z.c1 + 50);
  let [textesÀGauche, textesEnHaut] = [0, 0];
  for (let r = z.r1 + (h > 1 ? 1 : 0); r <= bas; r++) if (!nombre(r, z.c1)) textesÀGauche++;
  for (let k = z.c1 + (l > 1 ? 1 : 0); k <= droite; k++) if (!nombre(z.r1, k)) textesEnHaut++;
  const coinVide = c.valeur(z.r1, z.c1, f) === null;
  const gauche = l > 1 && (textesÀGauche > 0 || coinVide || type === 'nuage');
  const haut = h > 1 && (textesEnHaut > 0 || (coinVide && gauche));
  const [r0, c0] = [z.r1 + (haut ? 1 : 0), z.c1 + (gauche ? 1 : 0)];
  const [lignes, colonnes] = [z.r2 - r0 + 1, z.c2 - c0 + 1];
  const série = (r1: number, c1: number, r2: number, c2: number, nom: string | null) => ({ valeurs: ref(r1, c1, r2, c2), ...(nom ? { nom } : {}) });
  if (type !== 'nuage' && colonnes > lignes && lignes <= 12 && colonnes > 1) {
    return { type, ...(haut ? { categories: ref(z.r1, c0, z.r1, z.c2) } : {}), series: Array.from({ length: lignes }, (_, i) => série(r0 + i, c0, r0 + i, z.c2, gauche ? `=${ref(r0 + i, z.c1, r0 + i, z.c1)}` : null)) };
  }
  const x = type === 'nuage' && gauche ? { x: ref(r0, z.c1, z.r2, z.c1) } : {};
  const series = Array.from({ length: Math.min(colonnes, 30) }, (_, i) => ({ ...série(r0, c0 + i, z.r2, c0 + i, haut ? `=${ref(z.r1, c0 + i, z.r1, c0 + i)}` : null), ...x }));
  // Une colonne de textes au milieu du tableau n'a rien à montrer.
  const chiffrées = series.filter((_, i) => { for (let r = r0; r <= bas; r++) if (typeof c.valeur(r, c0 + i, f) === 'number') return true; return false; });
  const gardées = chiffrées.length ? chiffrées : series;
  const titre = gardées.length === 1 && haut ? c.texte(z.r1, c0 + series.indexOf(gardées[0]), f) : '';
  return { type, ...(gauche && type !== 'nuage' ? { categories: ref(r0, z.c1, z.r2, z.c1) } : {}), series: gardées, ...(titre ? { titre } : {}) };
}

/** Vrai si un graphique montre une cellule de cette zone (pour le redessiner). */
export const cite = (g: GraphiqueDeFeuille, feuille: string, r: number, c: number): boolean =>
  [g.categories, ...g.series.flatMap((s) => [s.valeurs, s.x, s.nom])].some((t) => { const x = t ? lireRéférence(t) : null; return !!x && (x.feuille ?? feuille) === feuille && contient(x.zone, r, c); });
