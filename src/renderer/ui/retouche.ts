import { el } from './dom';
import { ouvrirFormulaire } from './formulaire';

/** La retouche d'images : le résultat est une nouvelle image, donc lisible partout, et « Annuler » rend l'ancienne. */

/** Une partie de l'image, en fractions de sa largeur et de sa hauteur. */
export interface Cadre { x: number; y: number; l: number; h: number }
export const FORMES_DE_ROGNAGE = [['', 'Rectangle'], ['arrondi', 'Coins arrondis'], ['rond', 'Ovale']] as const;
export interface Réglages { luminosite: number; contraste: number; saturation: number; transparence: number; flou: number }
export interface Retouche { quart?: 1 | 2 | 3; miroir?: 'h' | 'v'; cadre?: Cadre; forme?: string; réglages?: Réglages }

const CÔTÉ_MAX = 6000;
const charger = (src: string): Promise<HTMLImageElement> =>
  new Promise((ok, non) => {
    const image = new Image();
    image.onload = () => ok(image);
    image.onerror = () => non(new Error('Image illisible'));
    image.src = src;
  });
const filtre = (r: Réglages): string => `brightness(${100 + r.luminosite}%) contrast(${100 + r.contraste}%) saturate(${100 + r.saturation}%) opacity(${100 - r.transparence}%)${r.flou ? ` blur(${r.flou}px)` : ''}`;

export async function retoucher(src: string, r: Retouche): Promise<string> {
  const image = await charger(src);
  // Un dessin SVG sans taille propre : on lui en donne une, assez grande pour rester net.
  const [nl, nh] = [image.naturalWidth || 1200, image.naturalHeight || 900];
  const c = r.cadre ?? { x: 0, y: 0, l: 1, h: 1 };
  const vectoriel = /^data:image\/svg/i.test(src) ? Math.max(1, 1600 / Math.max(nl, nh)) : 1;
  const échelle = Math.min(vectoriel, CÔTÉ_MAX / Math.max(nl * c.l, nh * c.h));
  const [l, h] = [Math.max(1, Math.round(nl * c.l * échelle)), Math.max(1, Math.round(nh * c.h * échelle))];
  const couché = r.quart === 1 || r.quart === 3;
  const toile = document.createElement('canvas');
  [toile.width, toile.height] = couché ? [h, l] : [l, h];
  const p = toile.getContext('2d')!;
  p.imageSmoothingQuality = 'high';
  p.translate(toile.width / 2, toile.height / 2);
  p.rotate(((r.quart ?? 0) * Math.PI) / 2);
  p.scale(r.miroir === 'h' ? -1 : 1, r.miroir === 'v' ? -1 : 1);
  if (r.forme) {
    p.beginPath();
    if (r.forme === 'rond') p.ellipse(0, 0, l / 2, h / 2, 0, 0, Math.PI * 2);
    else p.roundRect(-l / 2, -h / 2, l, h, Math.min(l, h) * 0.12);
    p.clip();
  }
  if (r.réglages) p.filter = filtre({ ...r.réglages, flou: r.réglages.flou * échelle });
  p.drawImage(image, nl * c.x, nh * c.y, nl * c.l, nh * c.h, -l / 2, -h / 2, l, h);
  // Une photo reste une photo ; dès qu'il peut y avoir de la transparence, il faut du PNG.
  const photo = /^data:image\/jpe?g/i.test(src) && !r.forme && !r.réglages?.transparence;
  return photo ? toile.toDataURL('image/jpeg', 0.92) : toile.toDataURL('image/png');
}

const borner = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const CÔTÉS = [['hg', 'Coin en haut à gauche'], ['h', 'Haut'], ['hd', 'Coin en haut à droite'], ['d', 'Droite'], ['bd', 'Coin en bas à droite'], ['b', 'Bas'], ['bg', 'Coin en bas à gauche'], ['g', 'Gauche']] as const;
const PETIT = 0.03;

/** Le cadre qu'on tire sur l'image, à la souris ou aux flèches du clavier. */
function créerRogneur(src: string): { element: HTMLElement; cadre: () => Cadre; forme: (f: string) => void } {
  let c: Cadre = { x: 0, y: 0, l: 1, h: 1 };
  const element = el('div', 'rogneur');
  const image = el('img');
  image.src = src;
  image.alt = '';
  image.draggable = false;
  const zone = el('div', 'rogneur-cadre');
  zone.tabIndex = 0;
  zone.setAttribute('role', 'group');
  zone.setAttribute('aria-label', 'Partie gardée : flèches pour la déplacer');
  const montrer = () => Object.assign(zone.style, { left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.l * 100}%`, height: `${c.h * 100}%` });
  const tirer = (côté: string, d: Cadre, dx: number, dy: number): void => {
    let [g, h, dr, b] = [d.x, d.y, d.x + d.l, d.y + d.h];
    if (!côté) { const [x, y] = [borner(d.x + dx, 0, 1 - d.l), borner(d.y + dy, 0, 1 - d.h)]; c = { ...d, x, y }; return void montrer(); }
    if (côté.includes('g')) g = borner(g + dx, 0, dr - PETIT);
    if (côté.includes('d')) dr = borner(dr + dx, g + PETIT, 1);
    if (côté[0] === 'h') h = borner(h + dy, 0, b - PETIT);
    if (côté[0] === 'b') b = borner(b + dy, h + PETIT, 1);
    c = { x: g, y: h, l: dr - g, h: b - h };
    montrer();
  };
  const brancher = (cible: HTMLElement, côté: string) => {
    cible.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      cible.focus();
      cible.setPointerCapture(e.pointerId);
      const départ = { ...c };
      const boîte = image.getBoundingClientRect();
      const bouger = (m: PointerEvent) => tirer(côté, départ, (m.clientX - e.clientX) / boîte.width, (m.clientY - e.clientY) / boîte.height);
      cible.addEventListener('pointermove', bouger);
      cible.addEventListener('lostpointercapture', () => cible.removeEventListener('pointermove', bouger), { once: true });
    });
    cible.addEventListener('keydown', (e) => {
      const pas = e.shiftKey ? 0.05 : 0.01;
      const vers = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] }[e.key];
      if (!vers) return;
      e.preventDefault();
      e.stopPropagation();
      tirer(côté, { ...c }, vers[0], vers[1]);
    });
  };
  brancher(zone, '');
  for (const [côté, nom] of CÔTÉS) {
    const poignée = el('button', `rogneur-poignée est-${côté}`);
    poignée.type = 'button';
    poignée.title = nom;
    poignée.setAttribute('aria-label', nom);
    brancher(poignée, côté);
    zone.append(poignée);
  }
  montrer();
  element.append(image, zone);
  return { element, cadre: () => c, forme: (f) => void (zone.dataset.forme = f) };
}

/** Choisir la partie à garder ; null si l'on renonce ou si rien ne change. */
export async function ouvrirRognage(src: string): Promise<{ cadre: Cadre; forme: string } | null> {
  const rogneur = créerRogneur(src);
  const r = await ouvrirFormulaire({
    titre: "Rogner l'image",
    largeur: 640,
    champs: [
      { id: 'cadre', libellé: '', type: 'libre', element: rogneur.element },
      { id: 'forme', libellé: 'Forme', type: 'choix', valeur: '', options: FORMES_DE_ROGNAGE.map(([v, nom]) => [v, nom]) },
    ],
    valider: 'Rogner',
    surChangement: (v) => rogneur.forme(String(v.forme ?? '')),
  });
  if (!r) return null;
  const [cadre, forme] = [rogneur.cadre(), String(r.valeurs.forme ?? '')];
  return !forme && cadre.l > 0.999 && cadre.h > 0.999 ? null : { cadre, forme };
}

const EFFETS: [string, string, Partial<Réglages>][] = [['', 'Aucun', {}], ['gris', 'Noir et blanc', { saturation: -100 }], ['doux', 'Doux', { contraste: -15, saturation: -20, luminosite: 6 }], ['vif', 'Vif', { contraste: 12, saturation: 35 }], ['filigrane', 'Pâle, à mettre derrière du texte', { luminosite: 20, contraste: -30, transparence: 60 }]];

/** Lumière, contraste, couleurs… avec l'aperçu ; null si l'on renonce ou si rien ne change. */
export async function ouvrirCorrections(src: string): Promise<Réglages | null> {
  const aperçu = el('img', 'retouche-aperçu');
  aperçu.src = src;
  aperçu.alt = 'Aperçu';
  const curseur = (id: string, libellé: string, min: number, max: number) => ({ id, libellé, type: 'curseur' as const, valeur: 0, min, max, unité: id === 'flou' ? 'px' : '%' });
  const lire = (v: Record<string, unknown>): Réglages => {
    const e = EFFETS.find(([id]) => id === v.effet)?.[2] ?? {};
    const n = (id: keyof Réglages, min: number, max: number): number => borner((Number(v[id]) || 0) + (e[id] ?? 0), min, max);
    return { luminosite: n('luminosite', -100, 100), contraste: n('contraste', -100, 100), saturation: n('saturation', -100, 100), transparence: n('transparence', 0, 95), flou: n('flou', 0, 30) };
  };
  const r = await ouvrirFormulaire({
    titre: "Corriger l'image",
    largeur: 520,
    aperçu,
    champs: [
      { id: 'effet', libellé: 'Effet', type: 'choix', valeur: '', options: EFFETS.map(([id, nom]) => [id, nom]) },
      curseur('luminosite', 'Luminosité', -100, 100),
      curseur('contraste', 'Contraste', -100, 100),
      curseur('saturation', 'Couleurs', -100, 100),
      curseur('transparence', 'Transparence', 0, 95),
      curseur('flou', 'Flou', 0, 30),
    ],
    surChangement: (v) => void (aperçu.style.filter = filtre(lire(v))),
  });
  if (!r) return null;
  const réglages = lire(r.valeurs);
  return Object.values(réglages).some(Boolean) ? réglages : null;
}
