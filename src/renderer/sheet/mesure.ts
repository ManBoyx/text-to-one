import { ligneDe, colonneDe, type Classeur, type Feuille } from '../../formats/sheet/classeur';
import { ROW_HEIGHT, type Style } from '../../formats/sheet/model';
import { familleDe } from '../ui/polices';

// La place que prend un texte : pour les débordements, les renvois à la ligne et les tailles automatiques.

let pinceau: CanvasRenderingContext2D | null | undefined;
const connues = new Map<string, Map<string, number>>();

/** Points → pixels de l'écran. */
export const enPixels = (points: number): number => (points * 96) / 72;

export const policeDe = (s: Style, c: Classeur): string => `${s.i ? 'italic ' : ''}${s.b ? '700 ' : ''}${enPixels(s.t ?? c.taille)}px ${familleDe(s.p ?? c.police)}`;

export function largeurDe(texte: string, police: string): number {
  pinceau ??= document.createElement('canvas').getContext('2d');
  if (!pinceau) return texte.length * 7;
  let table = connues.get(police);
  if (!table) connues.set(police, (table = new Map()));
  let l = table.get(texte);
  if (l === undefined) {
    if (table.size > 20000) table.clear();
    pinceau.font = police;
    table.set(texte, (l = pinceau.measureText(texte).width));
  }
  return l;
}

/** Combien de lignes occupe un texte renvoyé à la ligne dans cette largeur. */
export function nombreDeLignes(texte: string, police: string, largeur: number): number {
  let n = 0;
  for (const paragraphe of texte.split('\n')) {
    n++;
    if (largeurDe(paragraphe, police) <= largeur) continue;
    let ligne = '';
    for (const mot of paragraphe.split(/(?<=[ -])/)) {
      if (largeurDe((ligne + mot).trimEnd(), police) <= largeur) { ligne += mot; continue; }
      if (ligne) n++;
      ligne = mot;
      // Un mot plus large que la cellule est coupé.
      while (largeurDe(ligne.trimEnd(), police) > largeur && ligne.length > 1) {
        let k = ligne.length - 1;
        while (k > 1 && largeurDe(ligne.slice(0, k), police) > largeur) k--;
        ligne = ligne.slice(k);
        n++;
      }
    }
  }
  return n;
}

const INTERLIGNE = 1.22;
const hauteurDe = (points: number, lignes: number): number => Math.ceil(lignes * enPixels(points) * INTERLIGNE) + 3;

/** La hauteur que demande une cellule. */
export function hauteurVoulue(c: Classeur, r: number, k: number, s: Style, f: Feuille): number {
  const points = s.t ?? c.taille;
  if (s.w) return hauteurDe(points, nombreDeLignes(c.texte(r, k, f), policeDe(s, c), Math.max(8, c.largeur(k, f) - 7 - (s.d ?? 0) * 9)));
  if (s.r) {
    const angle = (Math.abs(s.r) * Math.PI) / 180;
    return Math.ceil(Math.sin(angle) * largeurDe(c.texte(r, k, f), policeDe(s, c)) + Math.cos(angle) * enPixels(points) * INTERLIGNE) + 4;
  }
  return hauteurDe(points, 1);
}

const gardées = new WeakMap<Feuille, { version: number; hauteurs: Map<number, number> }>();
/** Les lignes que leur contenu agrandit : grande police, renvoi à la ligne, texte tourné. */
export function hauteursAutomatiques(c: Classeur, f: Feuille): Map<number, number> {
  const gardée = gardées.get(f);
  if (gardée?.version === c.version) return gardée.hauteurs;
  const hauteurs = new Map<number, number>();
  gardées.set(f, { version: c.version, hauteurs });
  const défaut = f.hauteurDefaut ?? ROW_HEIGHT;
  const grands = new Set<number>();
  // Certains classeurs annoncent une hauteur courante trop basse pour leur police : leurs lignes remplies s'agrandissent aussi.
  c.styles.forEach((s, i) => { if (s.w || s.r || (s.t ?? c.taille) > c.taille || hauteurDe(s.t ?? c.taille, 1) > défaut + 2) grands.add(i); });
  if (!grands.size) return hauteurs;
  const voir = (k: number) => {
    const [r, col] = [ligneDe(k), colonneDe(k)];
    if (f.lignes[r]?.h) return;
    const rang = c.rangDe(r, col, f);
    if (!grands.has(rang)) return;
    const s = c.styles[rang];
    // Une cellule vide ou fusionnée n'agrandit pas sa ligne ; seule la taille de la police compte.
    if (c.fusionDe(r, col, f)) return;
    const h = hauteurVoulue(c, r, col, s, f);
    if (h > (hauteurs.get(r) ?? défaut)) hauteurs.set(r, h);
  };
  for (const k of f.cellules.keys()) voir(k);
  return hauteurs;
}

/** La largeur qui montre tout le contenu d'une colonne ; null si elle est vide. */
export function largeurVoulue(c: Classeur, k: number, f: Feuille, lignes?: { r1: number; r2: number }): number | null {
  let max = 0;
  for (const x of f.cellules.keys()) {
    if (colonneDe(x) !== k) continue;
    const r = ligneDe(x);
    if ((lignes && (r < lignes.r1 || r > lignes.r2)) || f.lignes[r]?.m || f.lignes[r]?.f) continue;
    const z = c.fusionDe(r, k, f);
    if (z && z.c1 !== z.c2) continue;
    const s = c.style(r, k, f);
    if (s.w && f.colonnes[k]?.l) continue;
    const police = policeDe(s, c);
    max = Math.max(max, ...c.affiché(r, k, f).texte.split('\n').map((t) => largeurDe(t, police) + 10 + (s.d ?? 0) * 9));
  }
  return max ? Math.min(800, Math.ceil(max)) : null;
}
