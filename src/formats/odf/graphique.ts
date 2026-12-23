import { couleurDeRang, type Graphique, type TypeDeGraphique } from '../../shared/graphiques';
import { attr, attrNombre, descendants, enfants, premier, échapper } from '../xml';
import { enCm } from './paquet';

/** Les adresses des données, à la façon d'OpenDocument (« Feuille1.B2:Feuille1.B9 »). */
export interface AdressesDeGraphique { catégories?: string; séries: { nom?: string; valeurs?: string; x?: string }[] }

const CLASSES: Record<string, string> = { colonnes: 'bar', barres: 'bar', lignes: 'line', aires: 'area', secteurs: 'circle', anneau: 'ring', nuage: 'scatter', radar: 'radar' };

/** Le contenu d'un objet graphique (« Object 1/content.xml »), sans la racine. */
export function écrireGraphiqueOdf(g: Graphique, largeur: number, hauteur: number, refs?: AdressesDeGraphique): string {
  const base = g.type.replace(/-empilées$/, '');
  const circulaire = base === 'secteurs' || base === 'anneau';
  const séries = circulaire ? g.séries.slice(0, 1) : g.séries;
  const styles: string[] = [];
  const style = (corps: string): string => { styles.push(`<style:style style:name="ch${styles.length + 1}" style:family="chart">${corps}</style:style>`); return `ch${styles.length}`; };
  const classe = `chart:${CLASSES[base]}`;
  const fond = style('<style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="#ffffff"/>');
  const titre = (t: string | undefined, taille: number) => (t ? `<chart:title chart:style-name="${style(`<style:text-properties fo:font-size="${taille}pt"/>`)}"><text:p>${échapper(t)}</text:p></chart:title>` : '');
  const horizontal = base === 'barres';
  const tracé = style(`<style:chart-properties chart:auto-position="true" chart:auto-size="true"${horizontal ? ' chart:vertical="true"' : ''}${g.type.endsWith('empilées') ? ' chart:stacked="true"' : ''} chart:symbol-type="${base === 'lignes' || base === 'nuage' || base === 'radar' ? 'automatic' : 'none'}"/>`);
  const place = g.légende ?? 'bas';
  const légende = place === 'aucune' || (!circulaire && séries.length < 2) ? '' : `<chart:legend chart:style-name="${style('<style:graphic-properties draw:stroke="none" draw:fill="none"/>')}" chart:legend-position="${{ bas: 'bottom', droite: 'end', haut: 'top' }[place]}"/>`;
  const axe = (dimension: 'x' | 'y', t: string | undefined, dedans: string) => {
    const bornes = dimension === 'y' ? `${g.min !== undefined ? ` chart:minimum="${g.min}"` : ''}${g.max !== undefined ? ` chart:maximum="${g.max}"` : ''}` : '';
    return `<chart:axis chart:dimension="${dimension}" chart:name="primary-${dimension}" chart:style-name="${style(`<style:chart-properties chart:display-label="true" chart:visible="${!circulaire}"${dimension === (circulaire ? 'y' : 'x') && (circulaire || horizontal || base === 'radar') ? ' chart:reverse-direction="true"' : ''}${dimension === 'y' && horizontal ? ' chart:axis-position="end"' : ''}${bornes}/><style:graphic-properties draw:stroke="${base === 'radar' ? 'none' : 'solid'}" svg:stroke-color="#b3b3b3"/><style:text-properties fo:font-size="10pt"/>`)}">${titre(t, 10)}${dedans}</chart:axis>`;
  };
  const n = Math.max(g.catégories.length, ...séries.map((s) => s.valeurs.length));
  const local = (c: number, r1: number, r2: number) => `local-table.${String.fromCharCode(65 + c)}${r1}${r2 > r1 ? `:local-table.${String.fromCharCode(65 + c)}${r2}` : ''}`;
  const corps = séries.map((s, i) => {
    const couleur = s.couleur ?? couleurDeRang(i);
    const plein = `<style:graphic-properties draw:fill="solid" draw:fill-color="${couleur}"${base === 'aires' ? ' draw:opacity="35%"' : ''} draw:stroke="${base === 'lignes' || base === 'radar' ? 'solid' : 'none'}" svg:stroke-color="${couleur}" svg:stroke-width="0.07cm"/>`;
    const nom = style(`<style:chart-properties chart:symbol-type="${base === 'lignes' || base === 'nuage' || base === 'radar' ? 'named-symbol" chart:symbol-name="circle' : 'none'}"${g.étiquettes ? ` chart:data-label-number="${circulaire ? 'percentage' : 'value'}"` : ''}/>${plein}`);
    const points = circulaire ? s.valeurs.map((_v, k) => `<chart:data-point chart:style-name="${style(`<style:graphic-properties draw:fill="solid" draw:fill-color="${couleurDeRang(k)}" draw:stroke="solid" svg:stroke-width="0.053cm" svg:stroke-color="#ffffff"/>`)}"/>`).join('') : `<chart:data-point chart:repeated="${s.valeurs.length}"/>`;
    const r = refs?.séries[i];
    const x = base === 'nuage' ? `<chart:domain table:cell-range-address="${échapper(r?.x ?? local(0, 2, n + 1))}"/>` : '';
    return `<chart:series chart:style-name="${nom}" chart:class="${base === 'anneau' ? 'chart:circle' : classe}" chart:values-cell-range-address="${échapper(r?.valeurs ?? local(i + 1, 2, n + 1))}"${!refs || r?.nom ? ` chart:label-cell-address="${échapper(r?.nom ?? local(i + 1, 1, 1))}"` : ''}>${x}${points}</chart:series>`;
  }).join('');
  const cellule = (v: string | number | null | undefined) => (typeof v === 'number' ? `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>` : v ? `<table:table-cell office:value-type="string"><text:p>${échapper(v)}</text:p></table:table-cell>` : '<table:table-cell><text:p/></table:table-cell>');
  const table = `<table:table table:name="local-table"><table:table-header-columns><table:table-column/></table:table-header-columns><table:table-columns><table:table-column table:number-columns-repeated="${Math.max(1, séries.length)}"/></table:table-columns><table:table-header-rows><table:table-row>${cellule('')}${séries.map((s) => cellule(s.nom)).join('')}</table:table-row></table:table-header-rows><table:table-rows>${Array.from({ length: n }, (_, k) => `<table:table-row>${cellule(base === 'nuage' ? (séries[0]?.x?.[k] ?? k + 1) : g.catégories[k])}${séries.map((s) => cellule(s.valeurs[k])).join('')}</table:table-row>`).join('')}</table:table-rows></table:table>`;
  const catégories = base === 'nuage' ? '' : `<chart:categories table:cell-range-address="${échapper(refs?.catégories ?? local(0, 2, n + 1))}"/>`;
  const toutes = refs ? [...new Set([refs.catégories, ...refs.séries.flatMap((s) => [s.nom, s.valeurs, s.x])].filter(Boolean))].join(' ') : '';
  const dessin =
    `<office:body><office:chart><chart:chart${refs ? ' xlink:href=".." xlink:type="simple"' : ''} svg:width="${enCm(largeur)}" svg:height="${enCm(hauteur)}" chart:class="${classe}" chart:style-name="${fond}">${titre(g.titre, 14)}${légende}` +
    `<chart:plot-area chart:style-name="${tracé}"${toutes ? ` table:cell-range-address="${échapper(toutes)}" chart:data-source-has-labels="${refs?.catégories ? 'both' : 'row'}"` : ''}>${axe('x', g.titreX, refs && !refs.catégories ? '' : catégories)}${axe('y', circulaire ? undefined : g.titreY, circulaire || g.grille === false ? '' : `<chart:grid chart:class="major" chart:style-name="${style('<style:graphic-properties svg:stroke-color="#d9d9d9"/>')}"/>`)}${corps}<chart:wall chart:style-name="${style('<style:graphic-properties draw:stroke="none" draw:fill="none"/>')}"/></chart:plot-area>${table}</chart:chart></office:chart></office:body>`;
  return `<office:automatic-styles>${styles.join('')}</office:automatic-styles>${dessin}`;
}

const TYPES: Record<string, TypeDeGraphique> = { bar: 'colonnes', line: 'lignes', area: 'aires', circle: 'secteurs', ring: 'anneau', scatter: 'nuage', radar: 'radar', 'filled-radar': 'radar', bubble: 'nuage', stock: 'lignes' };

/** Relit un objet graphique : son allure, ses valeurs enregistrées et l'adresse de ses données. */
export function lireGraphiqueOdf(racine: Element | null): { graphique: Graphique; refs: AdressesDeGraphique } | null {
  const chart = descendants(racine, 'chart').find((e) => attr(e, 'class'));
  const zone = premier(chart, 'plot-area');
  if (!chart || !zone) return null;
  const styles = new Map(descendants(racine, 'style').map((s): [string, Element] => [attr(s, 'name') ?? '', s]));
  const propriétés = (e: Element | null | undefined, genre: string) => premier(styles.get(attr(e, 'style-name') ?? ''), genre);
  const p = propriétés(zone, 'chart-properties');
  let type = TYPES[(attr(chart, 'class') ?? '').replace(/^.*:/, '')];
  if (!type) return null;
  const empilé = attr(p, 'stacked') === 'true' || attr(p, 'percentage') === 'true';
  if (type === 'colonnes') type = attr(p, 'vertical') === 'true' ? (empilé ? 'barres-empilées' : 'barres') : empilé ? 'colonnes-empilées' : 'colonnes';
  const titreDe = (e: Element | undefined) => enfants(premier(e, 'title'), 'p').map((t) => t.textContent ?? '').join(' ').trim();
  const axes = enfants(zone, 'axis');
  const [x, y] = ['x', 'y'].map((d) => axes.find((a) => attr(a, 'dimension') === d));
  // Le tableau enregistré avec le graphique : utile quand ses données ne sont pas dans le classeur.
  const lignes = descendants(chart, 'table-row').map((l) => enfants(l, 'table-cell').flatMap((c) => Array.from({ length: Math.min(200, attrNombre(c, 'number-columns-repeated') ?? 1) }, () => (attr(c, 'value') !== null ? Number(attr(c, 'value')) : (c.textContent ?? '').trim()))));
  const nombre = (v: number | string | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const séries = enfants(zone, 'series').map((s, i) => {
    const couleur = attr(propriétés(s, 'graphic-properties'), 'fill-color') ?? attr(propriétés(s, 'graphic-properties'), 'stroke-color');
    const tracés = type === 'lignes' || type === 'radar' ? (attr(propriétés(s, 'graphic-properties'), 'stroke-color') ?? couleur) : couleur;
    return { nom: String(lignes[0]?.[i + 1] ?? '') || `Série ${i + 1}`, valeurs: lignes.slice(1).map((l) => nombre(l[i + 1])), ...(tracés && tracés.toLowerCase() !== couleurDeRang(i) ? { couleur: tracés.toLowerCase() } : {}) };
  });
  const domaine = attr(premier(zone, 'series', 'domain') ?? premier(zone, 'domain'), 'cell-range-address') ?? undefined;
  const refs: AdressesDeGraphique = {
    catégories: attr(premier(x, 'categories'), 'cell-range-address') ?? undefined,
    séries: enfants(zone, 'series').map((s) => ({ nom: attr(s, 'label-cell-address') ?? undefined, valeurs: attr(s, 'values-cell-range-address') ?? undefined, ...(type === 'nuage' ? { x: attr(premier(s, 'domain'), 'cell-range-address') ?? domaine } : {}) })),
  };
  const place = attr(premier(chart, 'legend'), 'legend-position');
  const propsY = propriétés(y, 'chart-properties');
  const étiquettes = enfants(zone, 'series').some((s) => /value|percentage/.test(attr(propriétés(s, 'chart-properties'), 'data-label-number') ?? ''));
  const [titre, titreX, titreY, min, max] = [titreDe(chart), titreDe(x), titreDe(y), attrNombre(propsY, 'minimum'), attrNombre(propsY, 'maximum')];
  return {
    graphique: {
      type, catégories: lignes.slice(1).map((l) => String(l[0] ?? '')), séries,
      ...(titre ? { titre } : {}), légende: !premier(chart, 'legend') ? 'aucune' : place === 'end' || place === 'start' ? 'droite' : place === 'top' ? 'haut' : 'bas', ...(étiquettes ? { étiquettes: true } : {}), ...(titreX ? { titreX } : {}), ...(titreY ? { titreY } : {}),
      ...(y && !premier(y, 'grid') ? { grille: false } : {}), ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}),
    },
    refs,
  };
}
