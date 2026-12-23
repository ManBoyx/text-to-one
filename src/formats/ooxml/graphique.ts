import { couleurDeRang, type Graphique, type Série, type TypeDeGraphique } from '../../shared/graphiques';
import { attr, attrNombre, descendants, enfants, estOui, premier, échapper } from '../xml';
import { THÈME_PAR_DÉFAUT, couleurDrawingML, hexOoxml, type ThèmeOffice } from './couleurs';

/** Où sont les données d'un graphique dans le classeur (« 'Feuille 1'!$B$2:$B$5 ») ; sans elles, seules les valeurs sont écrites. */
export interface RéférencesDeGraphique {
  catégories?: string;
  séries: { nom?: string; valeurs?: string; x?: string }[];
}

export const TYPE_PARTIE_GRAPHIQUE = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';

const texteRiche = (t: string, taille: number): string =>
  `<c:tx><c:rich><a:bodyPr/><a:p><a:pPr><a:defRPr sz="${taille}" b="${taille > 1100 ? 1 : 0}"/></a:pPr><a:r><a:rPr lang="fr-FR" sz="${taille}" b="${taille > 1100 ? 1 : 0}"/><a:t>${échapper(t)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/>`;
const FORMATS: Record<NonNullable<Graphique['format']>, string> = { nombre: 'General', pourcentage: '0.0%', euro: '#,##0.00\\ "€"' };

function nombres(balise: 'val' | 'xVal' | 'yVal', valeurs: (number | null)[], ref: string | undefined, format: string): string {
  const cache = `<c:formatCode>${échapper(format)}</c:formatCode><c:ptCount val="${valeurs.length}"/>${valeurs.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}`;
  return `<c:${balise}>${ref ? `<c:numRef><c:f>${échapper(ref)}</c:f><c:numCache>${cache}</c:numCache></c:numRef>` : `<c:numLit>${cache}</c:numLit>`}</c:${balise}>`;
}
function mots(valeurs: string[], ref: string | undefined): string {
  const cache = `<c:ptCount val="${valeurs.length}"/>${valeurs.map((v, i) => `<c:pt idx="${i}"><c:v>${échapper(v)}</c:v></c:pt>`).join('')}`;
  return `<c:cat>${ref ? `<c:strRef><c:f>${échapper(ref)}</c:f><c:strCache>${cache}</c:strCache></c:strRef>` : `<c:strLit>${cache}</c:strLit>`}</c:cat>`;
}

/** La partie « chart » d'un fichier Office : Excel, PowerPoint et Word la redessinent eux-mêmes. */
export function écrireGraphique(g: Graphique, refs?: RéférencesDeGraphique): string {
  const circulaire = g.type === 'secteurs' || g.type === 'anneau';
  const empilé = g.type.endsWith('empilées');
  const horizontal = g.type.startsWith('barres');
  const format = FORMATS[g.format ?? 'nombre'];
  const plein = (c: string) => `<a:solidFill><a:srgbClr val="${hexOoxml(c)}"/></a:solidFill>`;
  const séries = (circulaire ? g.séries.slice(0, 1) : g.séries)
    .map((s, i) => {
      const couleur = s.couleur ?? couleurDeRang(i);
      const r = refs?.séries[i];
      const nom = r?.nom ? `<c:strRef><c:f>${échapper(r.nom)}</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${échapper(s.nom)}</c:v></c:pt></c:strCache></c:strRef>` : `<c:v>${échapper(s.nom)}</c:v>`;
      const ligne = g.type === 'lignes' || g.type === 'radar';
      const forme = circulaire
        ? ''
        : g.type === 'nuage'
          ? `<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${plein(couleur)}</c:spPr></c:marker>`
          : ligne
            ? `<c:spPr><a:ln w="25400" cap="rnd">${plein(couleur)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${plein(couleur)}</c:spPr></c:marker>`
            : `<c:spPr>${g.type === 'aires' ? `<a:solidFill><a:srgbClr val="${hexOoxml(couleur)}"><a:alpha val="35000"/></a:srgbClr></a:solidFill><a:ln w="25400">${plein(couleur)}</a:ln>` : plein(couleur)}</c:spPr>`;
      const inversion = g.type.startsWith('colonnes') || horizontal ? '<c:invertIfNegative val="0"/>' : '';
      const points = circulaire ? s.valeurs.map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr>${plein(couleurDeRang(k))}<a:ln w="19050">${plein('#ffffff')}</a:ln></c:spPr></c:dPt>`).join('') : '';
      const étiquettes = g.étiquettes ? `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="${circulaire ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${circulaire ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>` : '';
      const données =
        g.type === 'nuage'
          ? nombres('xVal', s.valeurs.map((_, k) => s.x?.[k] ?? k + 1), r?.x, 'General') + nombres('yVal', s.valeurs, r?.valeurs, format)
          : mots(g.catégories, refs?.catégories) + nombres('val', s.valeurs, r?.valeurs, format);
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${nom}</c:tx>${forme}${inversion}${points}${étiquettes}${données}${ligne && g.type === 'lignes' ? '<c:smooth val="0"/>' : g.type === 'nuage' ? '<c:smooth val="0"/>' : ''}</c:ser>`;
    })
    .join('');
  const axes = '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const corps = ((): string => {
    if (g.type === 'secteurs') return `<c:pieChart><c:varyColors val="1"/>${séries}<c:firstSliceAng val="0"/></c:pieChart>`;
    if (g.type === 'anneau') return `<c:doughnutChart><c:varyColors val="1"/>${séries}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`;
    if (g.type === 'nuage') return `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${séries}${axes}</c:scatterChart>`;
    if (g.type === 'lignes') return `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${séries}<c:marker val="1"/>${axes}</c:lineChart>`;
    if (g.type === 'aires') return `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${séries}${axes}</c:areaChart>`;
    if (g.type === 'radar') return `<c:radarChart><c:radarStyle val="marker"/><c:varyColors val="0"/>${séries}${axes}</c:radarChart>`;
    return `<c:barChart><c:barDir val="${horizontal ? 'bar' : 'col'}"/><c:grouping val="${empilé ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${séries}<c:gapWidth val="60"/>${empilé ? '<c:overlap val="100"/>' : ''}${axes}</c:barChart>`;
  })();
  const titreAxe = (t: string | undefined) => (t ? `<c:title>${texteRiche(t, 1000)}</c:title>` : '');
  const grille = g.grille === false ? '' : '<c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="DFE3E9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>';
  const échelle = `<c:scaling><c:orientation val="minMax"/>${g.max !== undefined ? `<c:max val="${g.max}"/>` : ''}${g.min !== undefined ? `<c:min val="${g.min}"/>` : ''}</c:scaling>`;
  const axe = (nom: 'catAx' | 'valAx', id: string, croise: string, position: string, titre: string | undefined, valeurs: boolean) =>
    `<c:${nom}><c:axId val="${id}"/>${valeurs ? échelle : `<c:scaling><c:orientation val="${horizontal ? 'maxMin' : 'minMax'}"/></c:scaling>`}<c:delete val="0"/><c:axPos val="${position}"/>${valeurs ? grille : ''}${titreAxe(titre)}<c:numFmt formatCode="${échapper(valeurs ? format : 'General')}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="${valeurs ? 'nextTo' : 'low'}"/><c:crossAx val="${croise}"/><c:crosses val="${horizontal && valeurs ? 'max' : 'autoZero'}"/></c:${nom}>`;
  const deuxAxes = circulaire
    ? ''
    : axe(g.type === 'nuage' ? 'valAx' : 'catAx', '111111111', '222222222', horizontal ? 'l' : 'b', horizontal ? g.titreY : g.titreX, false) + axe('valAx', '222222222', '111111111', horizontal ? 'b' : 'l', horizontal ? g.titreX : g.titreY, true);
  const place = g.légende ?? (circulaire ? 'droite' : 'bas');
  const légende = place === 'aucune' || (!circulaire && g.séries.length < 2) ? '' : `<c:legend><c:legendPos val="${{ bas: 'b', droite: 'r', haut: 't' }[place]}"/><c:overlay val="0"/></c:legend>`;
  return (
    '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<c:roundedCorners val="0"/><c:chart>${g.titre ? `<c:title>${texteRiche(g.titre, 1400)}</c:title>` : ''}<c:autoTitleDeleted val="${g.titre ? 0 : 1}"/><c:plotArea><c:layout/>${corps}${deuxAxes}</c:plotArea>${légende}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
  );
}

const TYPES: Record<string, TypeDeGraphique> = { barChart: 'colonnes', bar3DChart: 'colonnes', lineChart: 'lignes', line3DChart: 'lignes', areaChart: 'aires', area3DChart: 'aires', pieChart: 'secteurs', pie3DChart: 'secteurs', ofPieChart: 'secteurs', doughnutChart: 'anneau', scatterChart: 'nuage', bubbleChart: 'nuage', radarChart: 'radar' };

const texteDe = (e: Element | undefined): string => (e ? descendants(e, 't').map((t) => t.textContent ?? '').join('') : '');

/** Les points d'une source de données (cache d'une référence, ou valeurs écrites en clair). */
function points(e: Element | undefined): string[] {
  const source = ['numRef', 'strRef', 'multiLvlStrRef'].map((n) => premier(e, n)).find(Boolean);
  const cache = source ? enfants(source).find((x) => /Cache$/.test(x.localName)) : enfants(e).find((x) => /Lit$/.test(x.localName));
  const réservoir = cache && premier(cache, 'lvl') ? premier(cache, 'lvl')! : cache;
  const total = Math.min(5000, attrNombre(premier(cache, 'ptCount'), 'val') ?? 0);
  const valeurs = Array<string>(total).fill('');
  for (const pt of enfants(réservoir, 'pt')) {
    const i = attrNombre(pt, 'idx') ?? -1;
    if (i >= 0 && i < 5000) valeurs[i] = premier(pt, 'v')?.textContent ?? '';
  }
  return Array.from(valeurs, (v) => v ?? '');
}
const enNombre = (s: string): number | null => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : null);
const référence = (e: Element | undefined): string | undefined => (e ? descendants(e, 'f')[0]?.textContent?.trim() || undefined : undefined);

/** Relit la partie « chart » d'un fichier Office ; null si le type de graphique n'a pas d'équivalent. */
export function lireGraphique(racine: Element | null, thème: ThèmeOffice = THÈME_PAR_DÉFAUT): { graphique: Graphique; refs: RéférencesDeGraphique } | null {
  const chart = premier(racine, 'chart');
  const zone = premier(chart, 'plotArea');
  const blocs = enfants(zone).filter((e) => TYPES[e.localName]);
  if (!blocs.length) return null;
  const bloc = blocs[0];
  let type = TYPES[bloc.localName];
  const empilé = /tacked/.test(attr(premier(bloc, 'grouping'), 'val') ?? '');
  if (type === 'colonnes') type = attr(premier(bloc, 'barDir'), 'val') === 'bar' ? (empilé ? 'barres-empilées' : 'barres') : empilé ? 'colonnes-empilées' : 'colonnes';
  const refs: RéférencesDeGraphique = { séries: [] };
  let catégories: string[] = [];
  // Un graphique combiné (barres et ligne) devient un seul type : ses séries sont toutes gardées.
  const séries = blocs
    .flatMap((b) => enfants(b, 'ser'))
    .map((s): Série => {
      const cat = premier(s, 'cat');
      if (cat && !catégories.length) {
        catégories = points(cat);
        refs.catégories = référence(cat);
      }
      const val = premier(s, 'val') ?? premier(s, 'yVal');
      const x = premier(s, 'xVal');
      const nom = premier(s, 'tx');
      refs.séries.push({ nom: référence(nom), valeurs: référence(val), ...(x ? { x: référence(x) } : {}) });
      const forme = premier(s, 'spPr');
      const couleur = couleurDrawingML(premier(forme, 'solidFill'), thème) ?? couleurDrawingML(premier(forme, 'ln', 'solidFill'), thème) ?? couleurDrawingML(premier(s, 'marker', 'spPr', 'solidFill'), thème);
      return { nom: points(nom)[0] || premier(nom, 'v')?.textContent || '', valeurs: points(val).map(enNombre), ...(x ? { x: points(x).map(enNombre) } : {}), ...(couleur ? { couleur: couleur.hex } : {}) };
    });
  if (!séries.length) return null;
  const axes = enfants(zone).filter((e) => /^(catAx|valAx|dateAx)$/.test(e.localName));
  const valeurs = axes.filter((e) => e.localName === 'valAx').pop();
  const catAxe = axes.find((e) => e !== valeurs);
  const horizontal = type.startsWith('barres');
  const [axeX, axeY] = horizontal ? [valeurs, catAxe] : [catAxe, valeurs];
  const position = attr(premier(chart, 'legend', 'legendPos'), 'val') ?? (premier(chart, 'legend') ? 'r' : '');
  // Empilé à 100 %, l'axe est en pour cent mais pas les valeurs.
  const format = (attr(premier(bloc, 'grouping'), 'val') === 'percentStacked' ? null : attr(premier(valeurs, 'numFmt'), 'formatCode')) ?? descendants(premier(séries.length ? blocs[0] : undefined, 'ser'), 'formatCode')[0]?.textContent ?? '';
  const g: Graphique = { type, catégories, séries, légende: position === 'b' ? 'bas' : position === 't' ? 'haut' : position ? 'droite' : 'aucune' };
  const titre = texteDe(premier(chart, 'title')) || (type === 'secteurs' && !estOui(premier(chart, 'autoTitleDeleted')) ? séries[0].nom : '');
  if (titre) g.titre = titre;
  if (texteDe(premier(axeX, 'title'))) g.titreX = texteDe(premier(axeX, 'title'));
  if (texteDe(premier(axeY, 'title'))) g.titreY = texteDe(premier(axeY, 'title'));
  const étiquettes = descendants(bloc, 'dLbls');
  if (étiquettes.some((d) => estOui(premier(d, 'showVal')) || estOui(premier(d, 'showPercent')))) g.étiquettes = true;
  if (valeurs && !premier(valeurs, 'majorGridlines')) g.grille = false;
  const [min, max] = ['min', 'max'].map((n) => attrNombre(premier(valeurs, 'scaling', n), 'val'));
  if (min !== undefined) g.min = min;
  if (max !== undefined) g.max = max;
  if (/%/.test(format)) g.format = 'pourcentage';
  else if (/€|EUR/.test(format)) g.format = 'euro';
  return { graphique: g, refs };
}
