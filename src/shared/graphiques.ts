/**
 * Les graphiques de la suite : un modèle simple, commun au tableur, aux présentations et au texte, et son dessin en SVG.
 * Le dessin est une chaîne de texte : elle sert à l'écran, à l'impression et aux images des exports.
 */
export type TypeDeGraphique = 'colonnes' | 'colonnes-empilées' | 'barres' | 'barres-empilées' | 'lignes' | 'aires' | 'secteurs' | 'anneau' | 'nuage' | 'radar';

export const TYPES_DE_GRAPHIQUE: [TypeDeGraphique, string][] = [
  ['colonnes', 'Colonnes'],
  ['colonnes-empilées', 'Colonnes empilées'],
  ['barres', 'Barres'],
  ['barres-empilées', 'Barres empilées'],
  ['lignes', 'Lignes'],
  ['aires', 'Aires'],
  ['secteurs', 'Secteurs'],
  ['anneau', 'Anneau'],
  ['nuage', 'Nuage de points'],
  ['radar', 'Radar'],
];

export interface Série {
  nom: string;
  valeurs: (number | null)[];
  /** Positions horizontales, pour un nuage de points ; sinon 1, 2, 3… */
  x?: (number | null)[];
  /** « #rrggbb » ; sinon la couleur de son rang. */
  couleur?: string;
}

export interface Graphique {
  type: TypeDeGraphique;
  titre?: string;
  catégories: string[];
  séries: Série[];
  légende?: 'aucune' | 'bas' | 'droite' | 'haut';
  /** Écrit la valeur sur chaque élément. */
  étiquettes?: boolean;
  titreX?: string;
  titreY?: string;
  grille?: boolean;
  /** Bornes de l'axe des valeurs ; calculées si elles manquent. */
  min?: number;
  max?: number;
  /** Format des nombres. */
  format?: 'nombre' | 'pourcentage' | 'euro';
}

/** Huit couleurs, toujours dans cet ordre : il a été vérifié pour rester lisible avec un daltonisme. */
export const COULEURS_DE_SÉRIE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const AUTRES = '#8a94a3';
export const couleurDeRang = (i: number): string => COULEURS_DE_SÉRIE[i] ?? AUTRES;

const ENCRE = '#1d2330';
const ENCRE_DOUCE = '#5b6678';
const TRAIT = '#dfe3e9';
const FOND = '#ffffff';
const POLICE = "Arial, 'Liberation Sans', Helvetica, sans-serif";

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (n: number): number => Math.round(n * 10) / 10;
const fini = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

export function écrireValeur(v: number, format: Graphique['format'] = 'nombre'): string {
  if (format === 'pourcentage') return `${(v * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
  if (format === 'euro') return v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
  return v.toLocaleString('fr-FR', { maximumFractionDigits: Math.abs(v) >= 100 ? 1 : 2 });
}

/** Des graduations rondes (1, 2 ou 5 × 10ⁿ) qui couvrent les valeurs. */
export function graduations(min: number, max: number, nombre = 5): number[] {
  if (!(max > min)) max = min + 1;
  const brut = (max - min) / Math.max(1, nombre);
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 2.5, 5, 10].map((f) => f * puissance).find((p) => p >= brut * 0.999) ?? 10 * puissance;
  const début = Math.floor(min / pas + 1e-9) * pas;
  const fin = Math.ceil(max / pas - 1e-9) * pas;
  const valeurs: number[] = [];
  for (let i = 0; début + i * pas <= fin + pas * 1e-6 && i < 50; i++) valeurs.push(Number((début + i * pas).toPrecision(12)));
  return valeurs;
}

/** Largeur approchée d'un texte : on ne peut pas le mesurer hors de l'écran. */
const largeurTexte = (s: string, taille: number): number => s.length * taille * 0.54;
const couper = (s: string, taille: number, max: number): string => {
  if (largeurTexte(s, taille) <= max) return s;
  const n = Math.max(1, Math.floor(max / (taille * 0.54)) - 1);
  return `${s.slice(0, n).trimEnd()}…`;
};
const texte = (x: number, y: number, s: string, o: { taille?: number; couleur?: string; ancre?: 'start' | 'middle' | 'end'; gras?: boolean; tourner?: number } = {}): string =>
  `<text x="${r1(x)}" y="${r1(y)}" font-size="${o.taille ?? 11}" fill="${o.couleur ?? ENCRE_DOUCE}"${o.ancre && o.ancre !== 'start' ? ` text-anchor="${o.ancre}"` : ''}${o.gras ? ' font-weight="700"' : ''}${o.tourner ? ` transform="rotate(${o.tourner} ${r1(x)} ${r1(y)})"` : ''}>${esc(s)}</text>`;
const bulle = (s: string): string => `<title>${esc(s)}</title>`;

/** Une barre aux coins arrondis du côté de la valeur seulement : elle reste posée à plat sur son axe. */
function barre(x: number, y: number, l: number, h: number, bout: 'haut' | 'bas' | 'droite' | 'gauche' | null, couleur: string, info: string): string {
  if (l < 0.2 || h < 0.2) return '';
  const r = bout ? Math.min(3, l / 2, h / 2) : 0;
  const [hg, hd, bd, bg] = [bout === 'haut' || bout === 'gauche', bout === 'haut' || bout === 'droite', bout === 'bas' || bout === 'droite', bout === 'bas' || bout === 'gauche'].map((c) => (c ? r : 0));
  const d = `M${r1(x + hg)} ${r1(y)}H${r1(x + l - hd)}q${hd} 0 ${hd} ${hd}V${r1(y + h - bd)}q0 ${bd} ${-bd} ${bd}H${r1(x + bg)}q${-bg} 0 ${-bg} ${-bg}V${r1(y + hg)}q0 ${-hg} ${hg} ${-hg}z`;
  return `<path d="${d}" fill="${couleur}">${bulle(info)}</path>`;
}

interface Zone {
  x: number;
  y: number;
  l: number;
  h: number;
}

/** Le dessin complet, à la taille demandée ; le fond est blanc, comme la feuille. */
export function dessinerGraphique(g: Graphique, largeur: number, hauteur: number, options: { fond?: string | null } = {}): string {
  const morceaux: string[] = [];
  const zone: Zone = { x: 14, y: 12, l: Math.max(20, largeur - 28), h: Math.max(20, hauteur - 24) };
  if (g.titre) {
    const taille = Math.max(12, Math.min(18, largeur / 28));
    morceaux.push(texte(largeur / 2, zone.y + taille, couper(g.titre, taille, zone.l), { taille, couleur: ENCRE, ancre: 'middle', gras: true }));
    zone.y += taille + 12;
    zone.h -= taille + 12;
  }
  const circulaire = g.type === 'secteurs' || g.type === 'anneau';
  const séries = g.séries.map((s, i) => ({ ...s, couleur: s.couleur ?? couleurDeRang(i) }));
  const nombreDeCatégories = Math.max(g.catégories.length, ...séries.map((s) => s.valeurs.length), 0);
  const catégories = Array.from({ length: nombreDeCatégories }, (_, i) => g.catégories[i] ?? String(i + 1));

  // Légende : seulement s'il y a plusieurs choses à distinguer.
  const entrées = circulaire ? catégories.map((nom, i) => ({ nom, couleur: couleurDeRang(i) })) : séries.map((s) => ({ nom: s.nom, couleur: s.couleur }));
  const placeLégende = g.légende ?? (circulaire ? 'droite' : 'bas');
  if (placeLégende !== 'aucune' && entrées.length > (circulaire ? 0 : 1)) morceaux.push(dessinerLégende(entrées, placeLégende, zone));

  if (!nombreDeCatégories || !séries.some((s) => s.valeurs.some(fini))) morceaux.push(texte(zone.x + zone.l / 2, zone.y + zone.h / 2, 'Aucune donnée à afficher', { ancre: 'middle', taille: 13 }));
  else if (circulaire) morceaux.push(dessinerSecteurs(g, catégories, séries[0].valeurs, zone));
  else if (g.type === 'radar') morceaux.push(dessinerRadar(g, catégories, séries, zone));
  else morceaux.push(dessinerAxes(g, catégories, séries, zone));

  const fond = options.fond === null ? '' : `<rect width="${largeur}" height="${hauteur}" fill="${options.fond ?? FOND}"/>`;
  const nom = `${TYPES_DE_GRAPHIQUE.find(([t]) => t === g.type)?.[1] ?? 'Graphique'}${g.titre ? ` : ${g.titre}` : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}" font-family="${POLICE}" role="img" aria-label="${esc(nom)}">${fond}${morceaux.join('')}</svg>`;
}

function dessinerLégende(entrées: { nom: string; couleur: string }[], place: 'bas' | 'droite' | 'haut', zone: Zone): string {
  const taille = 11;
  const sortie: string[] = [];
  const puce = (x: number, y: number, couleur: string) => `<rect x="${r1(x)}" y="${r1(y - 9)}" width="10" height="10" rx="2" fill="${couleur}"/>`;
  if (place === 'droite') {
    const max = Math.min(zone.l * 0.4, Math.max(...entrées.map((e) => largeurTexte(e.nom, taille))) + 22);
    const visibles = entrées.slice(0, Math.max(1, Math.floor(zone.h / 18)));
    const x = zone.x + zone.l - max;
    let y = zone.y + Math.max(12, (zone.h - visibles.length * 18) / 2 + 12);
    for (const e of visibles) {
      sortie.push(puce(x, y, e.couleur), texte(x + 15, y, couper(e.nom, taille, max - 15), { taille }));
      y += 18;
    }
    zone.l -= max + 12;
    return sortie.join('');
  }
  const lignes: { nom: string; couleur: string; l: number }[][] = [[]];
  let occupé = 0;
  for (const e of entrées) {
    const nom = couper(e.nom, taille, Math.min(180, zone.l - 20));
    const l = largeurTexte(nom, taille) + 30;
    if (occupé + l > zone.l && lignes[lignes.length - 1].length) {
      if (lignes.length === 3) break;
      lignes.push([]);
      occupé = 0;
    }
    lignes[lignes.length - 1].push({ nom, couleur: e.couleur, l });
    occupé += l;
  }
  const haut = lignes.length * 17;
  let y = place === 'bas' ? zone.y + zone.h - haut + 12 : zone.y + 10;
  for (const ligne of lignes) {
    let x = zone.x + (zone.l - ligne.reduce((s, e) => s + e.l, 0)) / 2;
    for (const e of ligne) {
      sortie.push(puce(x, y, e.couleur), texte(x + 15, y, e.nom, { taille }));
      x += e.l;
    }
    y += 17;
  }
  zone.h -= haut + 6;
  if (place === 'haut') zone.y += haut + 6;
  return sortie.join('');
}

type SérieColorée = Série & { couleur: string };

function dessinerAxes(g: Graphique, catégories: string[], séries: SérieColorée[], zone: Zone): string {
  const horizontal = g.type === 'barres' || g.type === 'barres-empilées';
  const empilé = g.type.endsWith('empilées');
  const nuage = g.type === 'nuage';
  const n = catégories.length;
  const écrire = (v: number) => écrireValeur(v, g.format);
  const sortie: string[] = [];

  // Étendue des valeurs. Une barre ou une aire part toujours de zéro ; une ligne peut s'en éloigner.
  const toutes = empilé
    ? catégories.flatMap((_, i) => [1, -1].map((signe) => séries.reduce((s, x) => s + (fini(x.valeurs[i]) && Math.sign(x.valeurs[i]) === signe ? x.valeurs[i] : 0), 0)))
    : séries.flatMap((s) => s.valeurs.filter(fini));
  let min = Math.min(...toutes);
  let max = Math.max(...toutes);
  const depuisZéro = !(g.type === 'lignes' || nuage) || (min >= 0 && min < max * 0.6);
  if (depuisZéro) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  const ticks = graduations(g.min ?? min, g.max ?? max, Math.max(2, Math.min(7, Math.floor((horizontal ? zone.l / 80 : zone.h / 42)))));
  const [bas, haut] = [g.min ?? ticks[0], g.max ?? ticks[ticks.length - 1]];

  // Marges autour du tracé, d'après les textes des axes.
  const taille = 11;
  const largeurY = horizontal ? Math.min(zone.l * 0.35, Math.max(...catégories.map((c) => largeurTexte(c, taille)))) + 10 : Math.max(...ticks.map((t) => largeurTexte(écrire(t), taille))) + 10;
  const gauche = zone.x + largeurY + (g.titreY ? 18 : 0);
  const droite = zone.x + zone.l - 6;
  const pas = (droite - gauche) / Math.max(1, n);
  const pencher = !horizontal && !nuage && Math.max(...catégories.map((c) => largeurTexte(c, taille))) > pas * 1.9 && n > 1;
  const basDuTracé = zone.y + zone.h - (g.titreX ? 18 : 0) - (pencher ? 48 : 20);
  const hautDuTracé = zone.y + 8;
  const h = Math.max(10, basDuTracé - hautDuTracé);
  const l = Math.max(10, droite - gauche);
  const surValeur = (v: number): number => {
    const part = Math.max(0, Math.min(1, (v - bas) / (haut - bas || 1)));
    return horizontal ? gauche + part * l : basDuTracé - part * h;
  };

  // Grille et graduations.
  for (const t of ticks) {
    if (t < bas - 1e-9 || t > haut + 1e-9) continue;
    const p = surValeur(t);
    if (g.grille !== false) sortie.push(horizontal ? `<path d="M${r1(p)} ${r1(hautDuTracé)}V${r1(basDuTracé)}" stroke="${TRAIT}"/>` : `<path d="M${r1(gauche)} ${r1(p)}H${r1(droite)}" stroke="${TRAIT}"/>`);
    sortie.push(horizontal ? texte(p, basDuTracé + 15, écrire(t), { taille, ancre: 'middle' }) : texte(gauche - 7, p + 4, écrire(t), { taille, ancre: 'end' }));
  }
  if (g.titreX) sortie.push(texte(gauche + l / 2, zone.y + zone.h - 2, couper(g.titreX, 12, l), { taille: 12, couleur: ENCRE, ancre: 'middle' }));
  if (g.titreY) sortie.push(texte(zone.x + 10, hautDuTracé + h / 2, couper(g.titreY, 12, h), { taille: 12, couleur: ENCRE, ancre: 'middle', tourner: -90 }));

  // Nuage de points : l'axe horizontal porte lui aussi des valeurs.
  if (nuage) {
    const xs = séries.flatMap((s) => s.valeurs.map((_, i) => s.x?.[i] ?? i + 1)).filter(fini);
    const ticksX = graduations(Math.min(...xs), Math.max(...xs), Math.max(2, Math.floor(l / 80)));
    const surX = (v: number) => gauche + ((v - ticksX[0]) / (ticksX[ticksX.length - 1] - ticksX[0] || 1)) * l;
    for (const t of ticksX) sortie.push(texte(surX(t), basDuTracé + 15, écrireValeur(t), { taille, ancre: 'middle' }));
    sortie.push(`<path d="M${r1(gauche)} ${r1(basDuTracé)}H${r1(droite)}" stroke="${ENCRE_DOUCE}"/>`);
    for (const s of séries) {
      s.valeurs.forEach((v, i) => {
        const x = s.x?.[i] ?? i + 1;
        if (!fini(v) || !fini(x)) return;
        sortie.push(`<circle cx="${r1(surX(x))}" cy="${r1(surValeur(v))}" r="4.5" fill="${s.couleur}" stroke="${FOND}" stroke-width="1.5">${bulle(`${s.nom} : ${écrireValeur(x)} ; ${écrire(v)}`)}</circle>`);
        if (g.étiquettes) sortie.push(texte(surX(x), surValeur(v) - 9, écrire(v), { taille: 10, ancre: 'middle' }));
      });
    }
    return sortie.join('');
  }

  // Noms des catégories : on en saute quand ils ne tiennent pas tous.
  const bande = (horizontal ? h : l) / n;
  const saut = Math.max(1, Math.ceil((horizontal ? 15 : pencher ? 16 : Math.min(60, Math.max(...catégories.map((c) => largeurTexte(c, taille))) + 8)) / bande));
  catégories.forEach((c, i) => {
    if (i % saut) return;
    if (horizontal) sortie.push(texte(gauche - 7, hautDuTracé + bande * (i + 0.5) + 4, couper(c, taille, largeurY - 8), { taille, ancre: 'end' }));
    else if (pencher) sortie.push(texte(gauche + bande * (i + 0.5) + 4, basDuTracé + 13, couper(c, taille, 58), { taille, ancre: 'end', tourner: -40 }));
    else sortie.push(texte(gauche + bande * (i + 0.5), basDuTracé + 15, couper(c, taille, bande * saut + 4), { taille, ancre: 'middle' }));
  });

  const zéro = surValeur(Math.max(bas, Math.min(haut, 0)));
  if (g.type === 'lignes' || g.type === 'aires') {
    const centre = (i: number) => (n === 1 ? gauche + l / 2 : g.type === 'aires' ? gauche + (l * i) / (n - 1) : gauche + bande * (i + 0.5));
    for (const s of séries) {
      const tronçons: { x: number; y: number }[][] = [[]];
      s.valeurs.forEach((v, i) => (fini(v) ? tronçons[tronçons.length - 1].push({ x: centre(i), y: surValeur(v) }) : tronçons.push([])));
      for (const t of tronçons.filter((x) => x.length)) {
        const trait = t.map((p, i) => `${i ? 'L' : 'M'}${r1(p.x)} ${r1(p.y)}`).join('');
        if (g.type === 'aires') sortie.push(`<path d="${trait}L${r1(t[t.length - 1].x)} ${r1(zéro)}L${r1(t[0].x)} ${r1(zéro)}z" fill="${s.couleur}" fill-opacity="${séries.length > 1 ? 0.18 : 0.25}"/>`);
        sortie.push(`<path d="${trait}" fill="none" stroke="${s.couleur}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
      const points = n <= 40;
      s.valeurs.forEach((v, i) => {
        if (!fini(v)) return;
        const info = bulle(`${s.nom} — ${catégories[i]} : ${écrire(v)}`);
        if (points) sortie.push(`<circle cx="${r1(centre(i))}" cy="${r1(surValeur(v))}" r="4" fill="${s.couleur}" stroke="${FOND}" stroke-width="1.5">${info}</circle>`);
        if (g.étiquettes) sortie.push(texte(centre(i), surValeur(v) - 9, écrire(v), { taille: 10, ancre: 'middle', couleur: ENCRE }));
      });
    }
  } else {
    const parGroupe = empilé ? 1 : séries.length;
    const épaisseur = Math.min(46, (bande * 0.74) / parGroupe);
    catégories.forEach((c, i) => {
      const départ = (horizontal ? hautDuTracé : gauche) + bande * (i + 0.5) - (épaisseur * parGroupe) / 2;
      let positifs = 0;
      let négatifs = 0;
      séries.forEach((s, j) => {
        const v = s.valeurs[i];
        if (!fini(v)) return;
        const base = empilé ? (v >= 0 ? positifs : négatifs) : 0;
        if (empilé) v >= 0 ? (positifs += v) : (négatifs += v);
        const a = surValeur(Math.max(bas, Math.min(haut, base)));
        const b = surValeur(base + v);
        const travers = départ + (empilé ? 0 : j * épaisseur);
        const e = Math.max(1, épaisseur - (parGroupe > 1 ? 2 : 0));
        const dernier = !empilé || !séries.slice(j + 1).some((x) => fini(x.valeurs[i]) && Math.sign(x.valeurs[i] as number) === Math.sign(v));
        const info = `${s.nom ? `${s.nom} — ` : ''}${c} : ${écrire(v)}`;
        const long = Math.max(0, Math.abs(b - a) - (empilé && base ? 1.5 : 0));
        if (horizontal) sortie.push(barre(b >= a ? b - long : b, travers, long, e, dernier ? (v >= 0 ? 'droite' : 'gauche') : null, s.couleur, info));
        else sortie.push(barre(travers, b <= a ? b : b - long, e, long, dernier ? (v >= 0 ? 'haut' : 'bas') : null, s.couleur, info));
        if (!g.étiquettes) return;
        const t = écrire(v);
        if (empilé) {
          if ((horizontal ? long > largeurTexte(t, 10) + 6 : long > 14 && e > largeurTexte(t, 10))) sortie.push(horizontal ? texte((a + b) / 2, travers + e / 2 + 4, t, { taille: 10, ancre: 'middle', couleur: lisible(s.couleur) }) : texte(travers + e / 2, (a + b) / 2 + 4, t, { taille: 10, ancre: 'middle', couleur: lisible(s.couleur) }));
        } else if (horizontal) sortie.push(texte(v >= 0 ? b + 4 : b - 4, travers + e / 2 + 4, t, { taille: 10, ancre: v >= 0 ? 'start' : 'end', couleur: ENCRE }));
        else sortie.push(texte(travers + e / 2, v >= 0 ? b - 4 : b + 12, t, { taille: 10, ancre: 'middle', couleur: ENCRE }));
      });
    });
  }
  sortie.push(horizontal ? `<path d="M${r1(zéro)} ${r1(hautDuTracé)}V${r1(basDuTracé)}" stroke="${ENCRE_DOUCE}"/>` : `<path d="M${r1(gauche)} ${r1(zéro)}H${r1(droite)}" stroke="${ENCRE_DOUCE}"/>`);
  return sortie.join('');
}

function lisible(fond: string): string {
  const [r, v, b] = [1, 3, 5].map((i) => parseInt(fond.slice(i, i + 2), 16));
  return (r * 299 + v * 587 + b * 114) / 1000 > 150 ? ENCRE : '#ffffff';
}

function dessinerSecteurs(g: Graphique, catégories: string[], valeurs: (number | null)[], zone: Zone): string {
  const parts = catégories.map((nom, i) => ({ nom, v: Math.max(0, valeurs[i] ?? 0), couleur: couleurDeRang(i) }));
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (!total) return texte(zone.x + zone.l / 2, zone.y + zone.h / 2, 'Aucune valeur positive à afficher', { ancre: 'middle', taille: 13 });
  const rayon = Math.max(8, Math.min(zone.l, zone.h) / 2 - 6);
  const [cx, cy] = [zone.x + zone.l / 2, zone.y + zone.h / 2];
  const creux = g.type === 'anneau' ? rayon * 0.58 : 0;
  const sortie: string[] = [];
  let angle = -Math.PI / 2;
  for (const p of parts) {
    if (!p.v) continue;
    const ouverture = (p.v / total) * Math.PI * 2;
    const fin = angle + ouverture;
    const point = (a: number, r: number) => `${r1(cx + Math.cos(a) * r)} ${r1(cy + Math.sin(a) * r)}`;
    const grand = ouverture > Math.PI ? 1 : 0;
    const info = bulle(`${p.nom} : ${écrireValeur(p.v, g.format)} (${écrireValeur(p.v / total, 'pourcentage')})`);
    const d =
      ouverture > Math.PI * 1.9999
        ? `M${r1(cx - rayon)} ${r1(cy)}a${rayon} ${rayon} 0 1 1 ${rayon * 2} 0a${rayon} ${rayon} 0 1 1 ${-rayon * 2} 0z${creux ? `M${r1(cx - creux)} ${r1(cy)}a${creux} ${creux} 0 1 0 ${creux * 2} 0a${creux} ${creux} 0 1 0 ${-creux * 2} 0z` : ''}`
        : creux
          ? `M${point(angle, rayon)}A${r1(rayon)} ${r1(rayon)} 0 ${grand} 1 ${point(fin, rayon)}L${point(fin, creux)}A${r1(creux)} ${r1(creux)} 0 ${grand} 0 ${point(angle, creux)}z`
          : `M${r1(cx)} ${r1(cy)}L${point(angle, rayon)}A${r1(rayon)} ${r1(rayon)} 0 ${grand} 1 ${point(fin, rayon)}z`;
    sortie.push(`<path d="${d}" fill="${p.couleur}" stroke="${FOND}" stroke-width="2" stroke-linejoin="round">${info}</path>`);
    if (g.étiquettes && ouverture > 0.3) {
      const milieu = (angle + fin) / 2;
      const r = creux ? (rayon + creux) / 2 : rayon * 0.66;
      sortie.push(texte(cx + Math.cos(milieu) * r, cy + Math.sin(milieu) * r + 4, écrireValeur(p.v / total, 'pourcentage'), { taille: 11, ancre: 'middle', couleur: lisible(p.couleur), gras: true }));
    }
    angle = fin;
  }
  return sortie.join('');
}

function dessinerRadar(g: Graphique, catégories: string[], séries: SérieColorée[], zone: Zone): string {
  const n = Math.max(3, catégories.length);
  const rayon = Math.max(10, Math.min(zone.l / 2 - 50, zone.h / 2 - 20));
  const [cx, cy] = [zone.x + zone.l / 2, zone.y + zone.h / 2];
  const valeurs = séries.flatMap((s) => s.valeurs.filter(fini));
  const ticks = graduations(Math.min(0, ...valeurs), Math.max(...valeurs), 4);
  const [bas, haut] = [g.min ?? ticks[0], g.max ?? ticks[ticks.length - 1]];
  const angle = (i: number) => -Math.PI / 2 + (i / n) * Math.PI * 2;
  const point = (i: number, part: number) => `${r1(cx + Math.cos(angle(i)) * rayon * part)} ${r1(cy + Math.sin(angle(i)) * rayon * part)}`;
  const part = (v: number) => Math.max(0, Math.min(1, (v - bas) / (haut - bas || 1)));
  const sortie: string[] = [];
  for (const t of ticks.slice(1)) sortie.push(`<path d="M${Array.from({ length: n }, (_, i) => point(i, part(t))).join('L')}z" fill="none" stroke="${TRAIT}"/>`, texte(cx + 3, cy - rayon * part(t) - 2, écrireValeur(t, g.format), { taille: 9 }));
  for (let i = 0; i < n; i++) {
    const c = Math.cos(angle(i));
    sortie.push(`<path d="M${r1(cx)} ${r1(cy)}L${point(i, 1)}" stroke="${TRAIT}"/>`);
    sortie.push(texte(cx + c * (rayon + 8), cy + Math.sin(angle(i)) * (rayon + 12) + 4, couper(catégories[i] ?? '', 11, 70), { ancre: Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end' }));
  }
  for (const s of séries) {
    const contour = Array.from({ length: n }, (_, i) => point(i, part(s.valeurs[i] ?? bas))).join('L');
    sortie.push(`<path d="M${contour}z" fill="${s.couleur}" fill-opacity="0.12" stroke="${s.couleur}" stroke-width="2" stroke-linejoin="round"/>`);
    s.valeurs.forEach((v, i) => fini(v) && sortie.push(`<circle cx="${point(i, part(v)).replace(' ', '" cy="')}" r="4" fill="${s.couleur}" stroke="${FOND}" stroke-width="1.5">${bulle(`${s.nom} — ${catégories[i]} : ${écrireValeur(v, g.format)}`)}</circle>`));
  }
  return sortie.join('');
}

const COULEUR = /^#[0-9a-fA-F]{6}$/;
/** Ne garde d'un graphique lu dans un fichier que ce qui est valide ; null s'il n'en reste rien. */
export function nettoyerGraphique(brut: unknown): Graphique | null {
  if (typeof brut !== 'object' || brut === null) return null;
  const o = brut as Record<string, unknown>;
  const type = TYPES_DE_GRAPHIQUE.find(([t]) => t === o.type)?.[0];
  if (!type || !Array.isArray(o.séries)) return null;
  const mot = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
  const nombres = (v: unknown): (number | null)[] => (Array.isArray(v) ? v.slice(0, 5000).map((x) => (fini(x as number) ? (x as number) : null)) : []);
  const séries = o.séries.slice(0, 50).flatMap((s: unknown): Série[] => {
    if (typeof s !== 'object' || s === null) return [];
    const x = s as Record<string, unknown>;
    return [{ nom: mot(x.nom) ?? '', valeurs: nombres(x.valeurs), ...(Array.isArray(x.x) ? { x: nombres(x.x) } : {}), ...(typeof x.couleur === 'string' && COULEUR.test(x.couleur) ? { couleur: x.couleur } : {}) }];
  });
  const g: Graphique = { type, catégories: (Array.isArray(o.catégories) ? o.catégories : []).slice(0, 5000).map((c) => String(c).slice(0, 200)), séries };
  for (const clé of ['titre', 'titreX', 'titreY'] as const) if (mot(o[clé])) g[clé] = mot(o[clé]);
  if (['aucune', 'bas', 'droite', 'haut'].includes(o.légende as string)) g.légende = o.légende as Graphique['légende'];
  if (['nombre', 'pourcentage', 'euro'].includes(o.format as string)) g.format = o.format as Graphique['format'];
  if (o.étiquettes === true) g.étiquettes = true;
  if (o.grille === false) g.grille = false;
  if (fini(o.min as number)) g.min = o.min as number;
  if (fini(o.max as number)) g.max = o.max as number;
  return g;
}

/** Adresse « data: » du dessin, pour l'afficher comme une image. */
export const graphiqueEnAdresse = (g: Graphique, largeur: number, hauteur: number): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(dessinerGraphique(g, largeur, hauteur))}`;
