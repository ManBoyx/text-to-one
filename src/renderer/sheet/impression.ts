import type { Classeur, Feuille } from '../../formats/sheet/classeur';
import { cssDePage, zoneEnHtml } from '../../formats/sheet/html';
import { ROW_HEIGHT, impressionParDéfaut, lireZone, type Range } from '../../formats/sheet/model';
import { MM_PAR_PX, PAPIERS, estVide, remplirChamps, type Bande } from '../../shared/mise-en-page';
import { el } from '../ui/dom';
import { iconeDeRègle } from './grid';
import { hauteursAutomatiques } from './mesure';

/** Le papier d'une feuille, en millimètres. */
export function papierDe(f: Feuille): { largeur: number; hauteur: number } {
  const i = f.impression ?? impressionParDéfaut();
  const p = PAPIERS.find((x) => x.id === i.papier) ?? PAPIERS[0];
  return i.paysage ? { largeur: p.hauteur, hauteur: p.largeur } : { largeur: p.largeur, hauteur: p.hauteur };
}

/** Coupe une suite de tailles en morceaux qui tiennent dans la place donnée. */
function couper(de: number, à: number, taille: (i: number) => number, place: (premier: boolean) => number): [number, number][] {
  const morceaux: [number, number][] = [];
  let [début, somme] = [de, 0];
  for (let i = de; i <= à; i++) {
    const t = taille(i);
    if (somme + t > place(!morceaux.length) + 0.5 && i > début && somme > 0) { morceaux.push([début, i - 1]); [début, somme] = [i, 0]; }
    somme += t;
  }
  morceaux.push([début, à]);
  return morceaux;
}

interface Plan { zones: Range[]; échelle: number; répétées: Range | null; hauteur: (r: number) => number }
/** Ce qui va sur chaque page, et à quelle échelle. */
export function planDImpression(c: Classeur, f: Feuille): Plan | null {
  const i = f.impression ?? impressionParDéfaut();
  const auto = hauteursAutomatiques(c, f);
  const hauteur = (r: number) => f.lignes[r]?.h ?? auto.get(r) ?? f.hauteurDefaut ?? ROW_HEIGHT;
  const visible = (r: number) => (f.lignes[r]?.m || f.lignes[r]?.f ? 0 : hauteur(r));
  let zone = i.zone ? lireZone(i.zone) : null;
  if (!zone) {
    const e = c.étendueVisible(f);
    zone = { r1: 0, c1: 0, r2: Math.max(0, e.r), c2: Math.max(0, e.c) };
    if (e.r < 0 && !f.objets.length) return null;
    // Les graphiques et les images comptent aussi.
    for (const o of f.objets) {
      let [r, k, h, l] = [o.r, o.c, o.dy + o.h, o.dx + o.l];
      while (h > visible(r) && r < o.r + 500) h -= visible(r++);
      while (l > c.largeur(k, f) && k < o.c + 100) l -= c.largeur(k++, f);
      zone = { ...zone, r2: Math.max(zone.r2, r), c2: Math.max(zone.c2, k) };
    }
  } else zone = c.borner(zone, f);
  const { largeur, hauteur: haut } = papierDe(f);
  const [L, H] = [(largeur - i.marges.gauche - i.marges.droite) / MM_PAR_PX, (haut - i.marges.haut - i.marges.bas) / MM_PAR_PX];
  const somme = (de: number, à: number, t: (n: number) => number) => { let s = 0; for (let n = de; n <= à; n++) s += t(n); return s; };
  const [plusL, plusH] = i.entetes ? [40, 20] : [0, 0];
  const total = somme(zone.c1, zone.c2, (k) => c.largeur(k, f)) + plusL;
  const totalH = somme(zone.r1, zone.r2, visible) + plusH;
  let échelle = i.ajuster === 'largeur' ? Math.min(1, L / total) : i.ajuster === 'page' ? Math.min(1, L / total, H / totalH) : i.echelle / 100;
  échelle = Math.max(0.1, Math.floor(échelle * 1000) / 1000);
  const répétées = i.repeter ? lireZone(i.repeter) : null;
  const enTête = répétées ? somme(répétées.r1, Math.min(répétées.r2, répétées.r1 + 20), visible) : 0;
  const colonnes = couper(zone.c1, zone.c2, (k) => c.largeur(k, f), () => L / échelle - plusL);
  const lignes = couper(zone.r1, zone.r2, visible, (premier) => H / échelle - plusH - (premier ? 0 : enTête));
  return { zones: colonnes.flatMap(([c1, c2]) => lignes.map(([r1, r2]) => ({ r1, c1, r2, c2 }))), échelle, répétées, hauteur };
}

/** Prépare les pages à imprimer dans un bloc à part, que seule l'impression montre. */
export function préparerPages(c: Classeur, titre: string, feuilles: Feuille[] = [c.f]): { element: HTMLElement; css: string } {
  const element = el('div', 'print-feuilles');
  let css = cssDePage(c);
  const pages: { f: Feuille; zone: Range; plan: Plan }[] = [];
  for (const f of feuilles) {
    const plan = planDImpression(c, f);
    if (!plan) continue;
    const { largeur, hauteur } = papierDe(f);
    css += `@page f${f.id}{size:${largeur}mm ${hauteur}mm;margin:0}`;
    for (const zone of plan.zones) pages.push({ f, zone, plan });
  }
  pages.forEach(({ f, zone, plan }, n) => {
    const i = f.impression ?? impressionParDéfaut();
    const { largeur, hauteur } = papierDe(f);
    const page = el('div', 'print-page');
    page.style.cssText = `page:f${f.id};width:${largeur}mm;height:${hauteur}mm;padding:${i.marges.haut}mm ${i.marges.droite}mm ${i.marges.bas}mm ${i.marges.gauche}mm;`;
    const bande = (b: Bande, classe: string): void => {
      if (estVide(b)) return;
      const d = el('div', `print-bande ${classe}`);
      d.style.cssText = `left:${i.marges.gauche}mm;right:${i.marges.droite}mm;${classe === 'est-haut' ? 'top' : 'bottom'}:${Math.max(4, (classe === 'est-haut' ? i.marges.haut : i.marges.bas) / 2 - 2)}mm;`;
      for (const t of [b.gauche, b.centre, b.droite]) d.append(el('span', '', remplirChamps(t, { page: n + 1, pages: pages.length, titre }).replace(/\{feuille\}/g, f.nom)));
      page.append(d);
    };
    bande(i.entete, 'est-haut');
    bande(i.pied, 'est-bas');
    const corps = el('div', 'print-corps');
    corps.style.zoom = String(plan.échelle);
    if (i.centrer) corps.style.margin = '0 auto';
    const suite = plan.répétées && zone.r1 > plan.répétées.r2;
    const options = { quadrillage: i.quadrillage, entetes: i.entetes, hauteur: plan.hauteur, dessin: true, icône: (jeu: string, rang: 0 | 1 | 2) => iconeDeRègle(jeu, rang).innerHTML };
    if (suite) corps.innerHTML = zoneEnHtml(c, { ...plan.répétées!, c1: zone.c1, c2: zone.c2 }, f, options) + zoneEnHtml(c, zone, f, { ...options, entetes: i.entetes && 'lignes', objets: true });
    else corps.innerHTML = zoneEnHtml(c, zone, f, { ...options, objets: true });
    page.append(corps);
    element.append(page);
  });
  return { element, css };
}
