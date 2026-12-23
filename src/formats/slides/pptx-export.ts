import { estLigne } from '../../shared/formes';
import { COULEURS_DE_SÉRIE, type Graphique } from '../../shared/graphiques';
import { luminance } from '../../shared/themes';
import { hexOoxml } from '../ooxml/couleurs';
import { TYPE_PARTIE_GRAPHIQUE, écrireGraphique, type RéférencesDeGraphique } from '../ooxml/graphique';
import { ConstructeurOoxml, NS_RELATIONS } from '../ooxml/paquet';
import { échapper } from '../xml';
import { blip, corps, couleur, effets, emu, fond, géométrie, mise, niveaux, paragraphe, trait, xfrm, plein, type Écriture, propriétésDeMorceau } from './dml-export';
import { aspectDeCellule, fondSombre, traitCommun } from './heritage';
import { IMAGE_UNIE, Médiathèque } from './images-export';
import { estVideTexte, sansVide, texteDe, tousLesObjets, type ChartObject, type LevelStyle, type Place, type RunStyle, type ShapeObject, type Slide, type SlideLayout, type SlideObject, type SlidesDoc, type TableLook, type TableObject } from './model';
import { STYLES_DE_TABLEAU } from './pptx-import';
import { écrireAnimations, écrireTransition, type MédiaAnimé } from './pptx-timing';
import { dispositionDe, estPied, fabriquerDispositions, familleDePlace, niveauxÀPuces, placeDe } from './themes';

/** Écriture des fichiers PowerPoint (.pptx) : vrais espaces réservés, tableaux et graphiques modifiables. */

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const TYPE = (t: string): string => `application/vnd.openxmlformats-officedocument.presentationml.${t}+xml`;
const RACINE_D_ARBRE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const TYPES_DE_DISPOSITION = /^(title|tx|twoColTx|tbl|txAndChart|chartAndTx|dgm|chart|txAndClipArt|clipArtAndTx|titleOnly|blank|txAndObj|objAndTx|objOnly|obj|txAndMedia|mediaAndTx|objOverTx|txOverObj|txAndTwoObj|twoObjAndTx|twoObjOverTx|fourObj|vertTx|clipArtAndVertTx|vertTitleAndTx|vertTitleAndTxOverChart|twoObj|objAndTwoObj|twoObjAndObj|cust|secHead|twoTxTwoObj|objTx|picTx)$/;

const colonne = (i: number): string => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));
/** Le classeur joint à un graphique : c'est lui que PowerPoint ouvre avec « Modifier les données ». */
function classeur(g: Graphique): { octets: Uint8Array; refs: RéférencesDeGraphique } {
  const nuage = g.type === 'nuage';
  const lignes = Math.max(g.catégories.length, ...g.séries.map((s) => s.valeurs.length));
  const texte = (ref: string, t: string): string => `<c r="${ref}" t="inlineStr"><is><t>${échapper(t)}</t></is></c>`;
  const nombre = (ref: string, v: number | null | undefined): string => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : '');
  const rangs = [`<row r="1">${texte('A1', nuage ? 'X' : '')}${g.séries.map((s, i) => texte(`${colonne(i + 1)}1`, s.nom)).join('')}</row>`];
  for (let r = 0; r < lignes; r++) rangs.push(`<row r="${r + 2}">${nuage ? nombre(`A${r + 2}`, g.séries[0]?.x?.[r] ?? r + 1) : texte(`A${r + 2}`, g.catégories[r] ?? '')}${g.séries.map((s, i) => nombre(`${colonne(i + 1)}${r + 2}`, s.valeurs[r])).join('')}</row>`);
  const c = new ConstructeurOoxml();
  c.partie('xl/worksheets/sheet1.xml', `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rangs.join('')}</sheetData></worksheet>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
  c.partie('xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_RELATIONS}"><sheets><sheet name="Feuille1" sheetId="1" r:id="${c.relier('xl/workbook.xml', 'worksheet', 'xl/worksheets/sheet1.xml')}"/></sheets></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  c.relier('', 'officeDocument', 'xl/workbook.xml');
  const plage = (l: string): string => `Feuille1!$${l}$2:$${l}$${lignes + 1}`;
  return { octets: c.construire(), refs: { catégories: plage('A'), séries: g.séries.map((_, i) => ({ nom: `Feuille1!$${colonne(i + 1)}$1`, valeurs: plage(colonne(i + 1)), ...(nuage ? { x: plage('A') } : {}) })) } };
}

const GUIDS = Object.fromEntries(Object.entries(STYLES_DE_TABLEAU).map(([guid, s]) => [`${s.style}-${s.color}`, guid]));
/** Nos styles « clair » et « foncé » n'existent pas tels quels dans PowerPoint : le fichier emporte leur définition. */
const guidDuStyle = (l: TableLook): string => {
  const connu = GUIDS[`${l.style}-${l.style === 'aucun' || l.style === 'grille' ? 'tx1' : l.color}`];
  if (connu) return connu;
  const n = [...`${l.style}${l.color}`].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).toUpperCase().padStart(8, '0');
  return `{${n}-7E10-4A11-9C01-7E1070000001}`;
};
function définirStyle(l: TableLook): string {
  const encre = l.style === 'fonce' || l.style === 'moyen' ? 'bg1' : 'tx1';
  const partie = (nom: string, gras: boolean, c: string): string => `<a:${nom}><a:tcTxStyle${gras ? ' b="on"' : ''}><a:fontRef idx="minor"/>${couleur(c)}</a:tcTxStyle><a:tcStyle><a:tcBdr/></a:tcStyle></a:${nom}>`;
  return `<a:tblStyle styleId="${guidDuStyle(l)}" styleName="Text to One - ${l.style} - ${échapper(l.color)}">${partie('wholeTbl', false, l.style === 'fonce' ? 'bg1' : 'tx1')}${partie('lastCol', true, encre)}${partie('firstCol', true, encre)}${partie('lastRow', true, encre)}${partie('firstRow', true, encre)}</a:tblStyle>`;
}

class Rédacteur {
  readonly c = new ConstructeurOoxml();
  graphiques = 0;
  readonly styles = new Map<string, TableLook>();
  /** Le pied de page, s'il est le même partout : PowerPoint et LibreOffice l'attendent aussi dans le masque. */
  readonly piedCommun: string;
  constructor(readonly doc: SlidesDoc, readonly médias: Médiathèque, readonly partieDe: Map<string, string>) {
    const pieds = new Set(doc.slides.flatMap((d) => d.objects.flatMap((o) => (o.type === 'shape' && o.ph?.type === 'ftr' ? [texteDe(o.text)] : []))));
    this.piedCommun = pieds.size === 1 ? [...pieds][0] : '';
  }

  /** Tout ce qu'une partie (diapositive, disposition, masque) relie. */
  écriture(partie: string): Écriture {
    const images = new Map<string, string>();
    const relierImage = (src: string): string | null => {
      const f = this.médias.image(src, 'ppt/media');
      if (!f) return null;
      if (!this.c.aLaPartie(f.nom)) this.c.partie(f.nom, f.octets);
      let id = images.get(f.nom);
      if (!id) images.set(f.nom, (id = this.c.relier(partie, 'image', f.nom)));
      return id;
    };
    const externes = new Map<string, string>();
    return {
      image: (src) => {
        const copie = this.médias.copies.get(src);
        const svg = src.startsWith('data:image/svg');
        const id = relierImage(copie && (svg || copie !== IMAGE_UNIE) ? copie : src);
        return id ? sansVide({ id, svg: svg ? (relierImage(src) ?? undefined) : undefined }) : null;
      },
      lien: (adresse) => {
        const saut = { '#suivante': 'nextslide', '#precedente': 'previousslide', '#premiere': 'firstslide', '#derniere': 'lastslide', '#fin': 'endshow' }[adresse];
        if (saut) return `<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=${saut}"/>`;
        const cible = adresse.startsWith('#') ? this.partieDe.get(adresse.slice(1)) : adresse;
        if (!cible) return null;
        let id = externes.get(cible);
        if (!id) externes.set(cible, (id = adresse.startsWith('#') ? this.c.relier(partie, 'slide', cible) : this.c.relier(partie, 'hyperlink', cible, true)));
        return `<a:hlinkClick r:id="${id}"${adresse.startsWith('#') ? ' action="ppaction://hlinksldjump"' : ''}/>`;
      },
    };
  }

  objets(liste: SlideObject[], partie: string, e: Écriture, diapo?: Slide): { xml: string; numéros: Map<string, number>; médias: MédiaAnimé[] } {
    const numéros = new Map<string, number>();
    for (const o of tousLesObjets(liste)) numéros.set(o.id, numéros.size + 2);
    const médias: MédiaAnimé[] = [];
    const xml = liste.map((o) => this.objet(o, partie, e, numéros, médias, diapo)).join('');
    return { xml, numéros, médias };
  }

  private objet(o: SlideObject, partie: string, e: Écriture, numéros: Map<string, number>, médias: MédiaAnimé[], diapo?: Slide): string {
    const disposition = diapo && dispositionDe(this.doc, diapo.layout);
    const place = placeDe(disposition, o);
    const ph = o.ph && place ? `<p:ph${o.ph.type === 'obj' ? '' : ` type="${place.ph.type}"`}${place.ph.idx !== undefined ? ` idx="${place.ph.idx}"` : ''}/>` : '';
    const nom = o.name ?? { shape: o.type === 'shape' && o.textBox ? 'Zone de texte' : 'Forme', image: 'Image', media: 'Média', table: 'Tableau', chart: 'Graphique', group: 'Groupe' }[o.type];
    const n = numéros.get(o.id)!;
    const lien = o.link ? (e.lien(o.link) ?? '') : '';
    const cNvPr = (action = lien): string => `<p:cNvPr id="${n}" name="${échapper(`${nom}${o.name ? '' : ` ${n}`}`)}"${o.alt ? ` descr="${échapper(o.alt)}"` : ''}${o.hidden ? ' hidden="1"' : ''}${action ? `>${action}</p:cNvPr>` : '/>'}`;
    const nvPr = ph ? `<p:nvPr>${ph}</p:nvPr>` : '<p:nvPr/>';
    const àSaPlace = !!place && ['x', 'y', 'w', 'h'].every((k) => Math.abs(o[k as 'x'] - place[k as 'x']) < 0.75) && (o.rot ?? 0) === (place.rot ?? 0) && !o.flipH && !o.flipV;
    const position = ph && àSaPlace && o.type === 'shape' ? '' : xfrm(o);
    const opacité = o.opacity ?? 1;
    switch (o.type) {
      case 'shape': {
        const geom = ph && o.shape === 'rect' && !o.path ? '' : géométrie(o);
        const apparence = (ph && !o.fill ? '' : fond(o.fill, e, opacité)) + (ph && !o.stroke ? '' : trait(o.stroke, 'ln', opacité)) + effets(o);
        const spPr = `<p:spPr>${position}${geom}${apparence}</p:spPr>`;
        if (estLigne(o.shape) && !o.path && estVideTexte(o.text)) {
          const attache = (b: string, a: ShapeObject['from']): string => {
            const cible = a && numéros.has(a.id) ? [...tousLesObjets(diapo?.objects ?? [])].find((x) => x.id === a.id) : undefined;
            const ronde = cible?.type === 'shape' && /^(ellipse|flowChartConnector)$/.test(cible.shape);
            return a && cible ? `<a:${b} id="${numéros.get(a.id)}" idx="${ronde ? a.site * 2 : a.site}"/>` : '';
          };
          return `<p:cxnSp><p:nvCxnSpPr>${cNvPr()}<p:cNvCxnSpPr>${attache('stCxn', o.from)}${attache('endCxn', o.to)}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>${spPr}</p:cxnSp>`;
        }
        const texte = o.text ?? { paragraphs: [{ runs: [] }], anchor: 'middle' as const };
        return `<p:sp><p:nvSpPr>${cNvPr()}<p:cNvSpPr${o.textBox && !ph ? ' txBox="1"' : ''}>${ph ? '<a:spLocks noGrp="1"/>' : ''}</p:cNvSpPr>${nvPr}</p:nvSpPr>${spPr}${corps(texte, e, 'p:txBody', !ph)}</p:sp>`;
      }
      case 'image': {
        const i = e.image(o.src);
        if (!i) return '';
        const réglages = (opacité < 1 ? `<a:alphaModFix amt="${Math.round(opacité * 100000)}"/>` : '') + (o.gray ? '<a:grayscl/>' : '') + (o.brightness || o.contrast ? `<a:lum${o.brightness ? ` bright="${o.brightness * 1000}"` : ''}${o.contrast ? ` contrast="${o.contrast * 1000}"` : ''}/>` : '');
        const [g, h, d, b] = (o.crop ?? [0, 0, 0, 0]).map((v) => Math.round(v * 100000));
        return `<p:pic><p:nvPicPr>${cNvPr()}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>${nvPr}</p:nvPicPr><p:blipFill>${blip(i, réglages)}<a:srcRect${g ? ` l="${g}"` : ''}${h ? ` t="${h}"` : ''}${d ? ` r="${d}"` : ''}${b ? ` b="${b}"` : ''}/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(o)}${géométrie({ shape: o.shape ?? 'rect', adj: o.adj })}${o.stroke ? trait(o.stroke) : ''}${effets(o)}</p:spPr></p:pic>`;
      }
      case 'media': {
        const f = this.médias.son(o.src, 'ppt/media');
        const i = e.image(o.poster ?? IMAGE_UNIE);
        if (!f || !i) return '';
        if (!this.c.aLaPartie(f.nom)) this.c.partie(f.nom, f.octets);
        const lié = this.c.relier(partie, o.kind, f.nom);
        const joint = this.c.relier(partie, 'http://schemas.microsoft.com/office/2007/relationships/media', f.nom);
        médias.push({ spid: n, vidéo: o.kind === 'video', auto: o.autoplay, boucle: o.loop });
        return `<p:pic><p:nvPicPr>${cNvPr('<a:hlinkClick r:id="" action="ppaction://media"/>').replace(/name="[^"]*"/, `name="${échapper(o.title || nom)}"`)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr><a:${o.kind}File r:link="${lié}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${joint}"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill>${blip(i)}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(o)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      }
      case 'group':
        return `<p:grpSp><p:nvGrpSpPr>${cNvPr()}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm(o, 'a:xfrm', `<a:chOff x="0" y="0"/><a:chExt cx="${emu(o.w)}" cy="${emu(o.h)}"/>`)}${effets(o)}</p:grpSpPr>${o.children.map((x) => this.objet(x, partie, e, numéros, médias, diapo)).join('')}</p:grpSp>`;
      case 'table':
      case 'chart': {
        const contenu = o.type === 'table' ? `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">${this.tableau(o, e)}</a:graphicData>` : `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${this.graphique(o, partie, diapo)}"/></a:graphicData>`;
        return `<p:graphicFrame><p:nvGraphicFramePr>${cNvPr()}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>${nvPr}</p:nvGraphicFramePr>${xfrm({ ...o, rot: undefined, flipH: undefined, flipV: undefined }, 'p:xfrm')}<a:graphic>${contenu}</a:graphic></p:graphicFrame>`;
      }
    }
  }

  private tableau(t: TableObject, e: Écriture): string {
    const l: TableLook = t.look ?? { style: 'aucun', color: 'tx1' };
    const guid = guidDuStyle(l);
    if (!STYLES_DE_TABLEAU[guid]) this.styles.set(guid, l);
    const drapeaux = ([['header', 'firstRow'], ['firstCol', 'firstCol'], ['lastRow', 'lastRow'], ['lastCol', 'lastCol'], ['banded', 'bandRow']] as const).map(([k, n]) => (l[k] ? ` ${n}="1"` : '')).join('');
    const rangs = t.rows.map((r, i) => `<a:tr h="${emu(r.h)}">${r.cells.map((cel, j) => {
      const maître = cel.merged ? this.maître(t, i, j) : null;
      const [mi, mj] = maître ?? [i, j];
      const a = aspectDeCellule(t, mi, mj);
      const source = t.rows[mi].cells[mj];
      const bord = (côté: 'l' | 't' | 'r' | 'b', vi: number, vj: number, opposé: 'l' | 't' | 'r' | 'b') => {
        const v = t.rows[vi]?.cells[vj];
        return v && !v.merged ? traitCommun(a.borders[côté], aspectDeCellule(t, vi, vj).borders[opposé], source.borders?.[côté] !== undefined, v.borders?.[opposé] !== undefined) : a.borders[côté];
      };
      const fusion = (cel.colspan && cel.colspan > 1 ? ` gridSpan="${cel.colspan}"` : '') + (cel.rowspan && cel.rowspan > 1 ? ` rowSpan="${cel.rowspan}"` : '') + (maître ? (mj < j ? ' hMerge="1"' : '') + (mi < i ? ' vMerge="1"' : '') : '');
      const m = cel.text.inset;
      const base: RunStyle = l.style === 'aucun' ? {} : sansVide({ bold: a.style.bold, color: a.style.color });
      const texte = cel.merged ? '<a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody>' : `<a:txBody><a:bodyPr/><a:lstStyle/>${cel.text.paragraphs.map((p) => { const n: LevelStyle = cel.text.levels?.[p.level ?? 0] ?? cel.text.levels?.[0] ?? {}; const { align, bullet, margin, indent, line, lineExact, before, after, rtl, ...enc } = n; return paragraphe({ ...sansVide({ align, bullet, margin, indent, line, lineExact, before, after, rtl }), ...p }, e, { ...base, ...enc }); }).join('')}</a:txBody>`;
      return `<a:tc${fusion}>${texte}<a:tcPr${m ? ` marL="${emu(m[0])}" marR="${emu(m[2])}" marT="${emu(m[1])}" marB="${emu(m[3])}"` : ''}${cel.text.vert ? ` vert="${cel.text.vert}"` : ''}${cel.text.anchor && cel.text.anchor !== 'top' ? ` anchor="${cel.text.anchor === 'middle' ? 'ctr' : 'b'}"` : ''}>${trait(bord('l', mi, mj - 1, 'r'), 'lnL')}${trait(bord('r', mi, mj + (source.colspan ?? 1), 'l'), 'lnR')}${trait(bord('t', mi - 1, mj, 'b'), 'lnT')}${trait(bord('b', mi + (source.rowspan ?? 1), mj, 't'), 'lnB')}${fond(a.fill, e, 1, 'a')}</a:tcPr></a:tc>`;
    }).join('')}</a:tr>`).join('');
    return `<a:tbl><a:tblPr${drapeaux}><a:tableStyleId>${guid}</a:tableStyleId></a:tblPr><a:tblGrid>${t.cols.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${rangs}</a:tbl>`;
  }
  /** La cellule visible qui recouvre une cellule fusionnée. */
  private maître(t: TableObject, r: number, c: number): [number, number] | null {
    for (let i = r; i >= 0; i--) for (let j = c; j >= 0; j--) {
      const x = t.rows[i].cells[j];
      if (!x.merged && i + (x.rowspan ?? 1) > r && j + (x.colspan ?? 1) > c) return [i, j];
    }
    return null;
  }

  private graphique(o: ChartObject, partie: string, diapo?: Slide): string {
    const n = ++this.graphiques;
    const chemin = `ppt/charts/chart${n}.xml`;
    // Des couleurs provisoires, remplacées ensuite par celles du thème : le graphique le suit dans PowerPoint aussi.
    const marque = (i: number): string => `#0102${(i + 16).toString(16).padStart(2, '0')}`;
    const g: Graphique = { ...o.chart, séries: o.chart.séries.map((s, i) => ({ ...s, couleur: s.couleur ?? marque(i % 6) })) };
    const { octets, refs } = classeur(o.chart);
    const annexe = `ppt/embeddings/Classeur${n}.xlsx`;
    this.c.partie(annexe, octets);
    let xml = écrireGraphique(g, refs);
    for (let i = 0; i < 6; i++) xml = xml.replaceAll(`<a:srgbClr val="${hexOoxml(marque(i))}"/>`, `<a:schemeClr val="accent${i + 1}"/>`).replaceAll(`<a:srgbClr val="${hexOoxml(marque(i))}">`, `<a:schemeClr val="accent${i + 1}">`).replace(new RegExp(`(<a:schemeClr val="accent${i + 1}">(?:(?!</a:s).)*)</a:srgbClr>`, 'g'), '$1</a:schemeClr>');
    if (g.type === 'secteurs' || g.type === 'anneau') COULEURS_DE_SÉRIE.forEach((c, i) => (xml = xml.replaceAll(`<a:srgbClr val="${hexOoxml(c)}"/>`, i < 6 ? `<a:schemeClr val="accent${i + 1}"/>` : `<a:schemeClr val="accent${i - 5}"><a:lumMod val="65000"/><a:lumOff val="35000"/></a:schemeClr>`)));
    const sombre = diapo ? fondSombre(this.doc, diapo) : false;
    const encre = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200">${plein('tx1')}</a:defRPr></a:pPr><a:endParaRPr lang="fr-FR"/></a:p></c:txPr>`;
    xml = xml.replace('</c:chartSpace>', `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${encre}<c:externalData r:id="${this.c.relier(chemin, 'package', annexe)}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`);
    if (sombre) xml = xml.replaceAll('<a:srgbClr val="DFE3E9"/>', '<a:schemeClr val="tx1"><a:alpha val="25000"/></a:schemeClr>');
    this.c.partie(chemin, xml, TYPE_PARTIE_GRAPHIQUE);
    return this.c.relier(partie, 'chart', chemin);
  }

  place(p: Place, n: number, e: Écriture, avecNiveaux: boolean): string {
    const famille = familleDePlace(p.ph.type);
    const { font, size, color } = p.text.levels?.[0] ?? {}; // écrits en clair : LibreOffice ne les hérite pas pour un pied de page vide
    const pied = { font, size, color };
    const champ = p.ph.type === 'sldNum' ? '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="fr-FR"/><a:t>‹N°›</a:t></a:fld>' : p.ph.type === 'dt' ? '' : p.ph.type === 'ftr' ? (this.piedCommun ? `<a:r>${propriétésDeMorceau('rPr', pied, e)}<a:t>${échapper(this.piedCommun)}</a:t></a:r>` : '') : `<a:r><a:rPr lang="fr-FR"/><a:t>${échapper(p.prompt ?? 'Texte')}</a:t></a:r>`;
    return `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="${échapper({ title: 'Titre', dt: 'Date', ftr: 'Pied de page', sldNum: 'Numéro' }[famille] ?? 'Contenu')} ${n}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${p.ph.type === 'obj' ? '' : ` type="${p.ph.type}"`}${estPied(p.ph.type) ? ' sz="quarter"' : ''}${p.ph.idx !== undefined ? ` idx="${p.ph.idx}"` : ''}${estPied(p.ph.type) ? '' : ' hasCustomPrompt="1"'}/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(p)}${avecNiveaux ? '' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'}${p.fill ? fond(p.fill, e) : ''}${p.stroke ? trait(p.stroke) : ''}</p:spPr><p:txBody>${mise(p.text, true)}<a:lstStyle>${avecNiveaux ? niveaux(p.text.levels, e) : ''}</a:lstStyle><a:p>${champ}${champ ? '' : propriétésDeMorceau('endParaRPr', pied, e)}</a:p></p:txBody></p:sp>`;
  }
}

function écrireThème(doc: SlidesDoc, inversé: boolean): string {
  const c = doc.theme.colors;
  const cases: [string, string][] = [['dk1', inversé ? c.bg1 : c.tx1], ['lt1', inversé ? c.tx1 : c.bg1], ['dk2', inversé ? c.bg2 : c.tx2], ['lt2', inversé ? c.tx2 : c.bg2], ...(['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'] as const).map((k): [string, string] => [k, c[k]])];
  const police = (n: string, f: string): string => `<a:${n}><a:latin typeface="${échapper(f)}"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}>`;
  const unie = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ligne = (w: number): string => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${unie}<a:prstDash val="solid"/></a:ln>`;
  return `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${échapper(doc.theme.name)}"><a:themeElements><a:clrScheme name="${échapper(doc.theme.name)}">${cases.map(([n, h]) => `<a:${n}><a:srgbClr val="${hexOoxml(h)}"/></a:${n}>`).join('')}</a:clrScheme><a:fontScheme name="${échapper(doc.theme.name)}">${police('majorFont', doc.theme.titleFont)}${police('minorFont', doc.theme.bodyFont)}</a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>${unie.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ligne(9525)}${ligne(19050)}${ligne(28575)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${unie.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

const TYPE_THÈME = 'application/vnd.openxmlformats-officedocument.theme+xml';

export async function exporterPptx(doc: SlidesDoc, titre: string): Promise<Uint8Array> {
  const partieDe = new Map(doc.slides.map((d, i) => [d.id, `ppt/slides/slide${i + 1}.xml`]));
  const r = new Rédacteur(doc, await Médiathèque.préparer(doc), partieDe);
  const { c } = r;
  const PRÉSENTATION = 'ppt/presentation.xml';
  const MASQUE = 'ppt/slideMasters/slideMaster1.xml';
  const [W, H] = [doc.width, doc.height];
  const inversé = luminance(doc.theme.colors.tx1) > luminance(doc.theme.colors.bg1);
  const carte = inversé ? 'bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2"' : 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"';
  const carteComplète = `<p:clrMap ${carte} accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`;

  c.relier('', 'officeDocument', PRÉSENTATION);
  c.propriétés(titre);
  c.partie('ppt/theme/theme1.xml', écrireThème(doc, inversé), TYPE_THÈME);
  const idMasque = c.relier(PRÉSENTATION, 'slideMaster', MASQUE);

  // ----- Dispositions -----
  const dispositions: SlideLayout[] = doc.layouts.length ? doc.layouts : fabriquerDispositions('simple', W, H);
  const partieDisposition = new Map(dispositions.map((l, i) => [l.id, `ppt/slideLayouts/slideLayout${i + 1}.xml`]));
  const idsDeDisposition = dispositions.map((l) => c.relier(MASQUE, 'slideLayout', partieDisposition.get(l.id)!));
  for (const l of dispositions) {
    const partie = partieDisposition.get(l.id)!;
    c.relier(partie, 'slideMaster', MASQUE);
    const e = r.écriture(partie);
    const décor = r.objets(l.objects, partie, e);
    let n = décor.numéros.size + 2;
    const places = l.places.map((p) => r.place(p, n++, e, true)).join('');
    c.partie(partie, `<p:sldLayout ${NS}${TYPES_DE_DISPOSITION.test(l.kind) ? ` type="${l.kind}"` : ''} preserve="1"><p:cSld name="${échapper(l.name)}">${l.background ? `<p:bg><p:bgPr>${fond(l.background, e)}<a:effectLst/></p:bgPr></p:bg>` : ''}<p:spTree>${RACINE_D_ARBRE}${décor.xml}${places}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, TYPE('slideLayout'));
  }

  // ----- Masque : il résume la disposition la plus courante, titre et contenu -----
  const modèle = dispositions.find((l) => l.kind === 'obj') ?? dispositions[0];
  const secours = fabriquerDispositions('simple', W, H).find((l) => l.kind === 'obj')!;
  const placeDuMasque = (f: string, type: string): Place => { const p = [modèle, ...dispositions, secours].map((l) => l.places.find((x) => familleDePlace(x.ph.type) === f)).find(Boolean)!; return { ...p, ph: sansVide({ type, idx: f === 'title' ? undefined : { body: 1, dt: 2, ftr: 3, sldNum: 4 }[f] }) }; };
  const eMasque = r.écriture(MASQUE);
  const [pTitre, pTexte] = [placeDuMasque('title', 'title'), placeDuMasque('body', 'body')];
  const autres = Array.from({ length: 9 }, (_, i): LevelStyle => ({ font: '+texte', size: 18, color: 'tx1', align: 'left', margin: 48 * i, indent: 0 }));
  const stylesDuMasque = `<p:txStyles><p:titleStyle>${niveaux([{ bullet: null, ...pTitre.text.levels?.[0] }], eMasque)}</p:titleStyle><p:bodyStyle>${niveaux(pTexte.text.levels ?? niveauxÀPuces(), eMasque)}</p:bodyStyle><p:otherStyle>${niveaux(autres, eMasque)}</p:otherStyle></p:txStyles>`;
  c.relier(MASQUE, 'theme', 'ppt/theme/theme1.xml');
  c.partie(MASQUE, `<p:sldMaster ${NS} preserve="1"><p:cSld><p:bg><p:bgPr>${fond(doc.background ?? 'bg1', eMasque)}<a:effectLst/></p:bgPr></p:bg><p:spTree>${RACINE_D_ARBRE}${[pTitre, pTexte, ...(['dt', 'ftr', 'sldNum'] as const).map((f) => placeDuMasque(f, f))].map((p, i) => r.place(p, i + 2, eMasque, estPied(p.ph.type))).join('')}</p:spTree></p:cSld>${carteComplète}<p:sldLayoutIdLst>${idsDeDisposition.map((id, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${id}"/>`).join('')}</p:sldLayoutIdLst>${stylesDuMasque}</p:sldMaster>`, TYPE('slideMaster'));

  // ----- Diapositives -----
  const idsDeDiapo = doc.slides.map((d) => c.relier(PRÉSENTATION, 'slide', partieDe.get(d.id)!));
  const avecNotes = doc.slides.some((d) => d.notes);
  const MASQUE_NOTES = 'ppt/notesMasters/notesMaster1.xml';
  doc.slides.forEach((d, i) => {
    const partie = partieDe.get(d.id)!;
    const disposition = (d.layout && partieDisposition.get(d.layout)) || partieDisposition.get(dispositions.find((l) => l.kind === 'blank')?.id ?? dispositions[0].id)!;
    c.relier(partie, 'slideLayout', disposition);
    const e = r.écriture(partie);
    const décor = r.objets(d.objects, partie, e, d);
    const parId = new Map([...tousLesObjets(d.objects)].map((o) => [o.id, o]));
    const paragraphes = (id: string): number => { const o = parId.get(id); return o?.type === 'shape' && !estVideTexte(o.text) ? o.text!.paragraphs.length : 0; };
    if (d.notes) {
      const notes = `ppt/notesSlides/notesSlide${i + 1}.xml`;
      c.relier(partie, 'notesSlide', notes);
      c.relier(notes, 'notesMaster', MASQUE_NOTES);
      c.relier(notes, 'slide', partie);
      const texte = d.notes.split('\n').map((t) => `<a:p>${t ? `<a:r><a:rPr lang="fr-FR"/><a:t>${échapper(t)}</a:t></a:r>` : ''}</a:p>`).join('');
      c.partie(notes, `<p:notes ${NS}><p:cSld><p:spTree>${RACINE_D_ARBRE}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Image de la diapositive 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${texte}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`, TYPE('notesSlide'));
    }
    const fondPropre = d.background ? `<p:bg><p:bgPr>${fond(d.background, e)}<a:effectLst/></p:bgPr></p:bg>` : '';
    c.partie(partie, `<p:sld ${NS}${d.noDecor ? ' showMasterSp="0"' : ''}${d.hidden ? ' show="0"' : ''}><p:cSld>${fondPropre}<p:spTree>${RACINE_D_ARBRE}${décor.xml}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${écrireTransition(d.transition)}${écrireAnimations(d.anims ?? [], décor.numéros, paragraphes, décor.médias)}</p:sld>`, TYPE('slide'));
  });

  let idNotes = '';
  if (avecNotes) {
    idNotes = c.relier(PRÉSENTATION, 'notesMaster', MASQUE_NOTES);
    c.partie('ppt/theme/theme2.xml', écrireThème(doc, inversé), TYPE_THÈME);
    c.relier(MASQUE_NOTES, 'theme', 'ppt/theme/theme2.xml');
    const image = { x: 60, y: 120, w: 600, h: Math.round((600 * H) / W) };
    c.partie(MASQUE_NOTES, `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${RACINE_D_ARBRE}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Image de la diapositive 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(image)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm({ x: 60, y: image.y + image.h + 30, w: 600, h: 360 })}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="fr-FR"/><a:t>Notes</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>${carteComplète}<p:notesStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="1D2330"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`, TYPE('notesMaster'));
  }

  // ----- Présentation -----
  let sections = '';
  if (doc.slides.some((d) => d.section)) {
    const groupes: { nom: string; ids: number[] }[] = [];
    doc.slides.forEach((d, i) => {
      if (d.section || !groupes.length) groupes.push({ nom: d.section ?? 'Section par défaut', ids: [] });
      groupes[groupes.length - 1].ids.push(256 + i);
    });
    sections = `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">${groupes.map((g, i) => `<p14:section name="${échapper(g.nom)}" id="{7E107E10-0000-4000-8000-${String(i + 1).padStart(12, '0')}}"><p14:sldIdLst>${g.ids.map((id) => `<p14:sldId id="${id}"/>`).join('')}</p14:sldIdLst></p14:section>`).join('')}</p14:sectionLst></p:ext></p:extLst>`;
  }
  c.partie('ppt/presProps.xml', `<p:presentationPr ${NS}>${doc.loop ? '<p:showPr loop="1" showNarration="1"><p:present/><p:sldAll/><p:penClr><a:srgbClr val="FF0000"/></p:penClr></p:showPr>' : ''}</p:presentationPr>`, TYPE('presProps'));
  c.relier(PRÉSENTATION, 'presProps', 'ppt/presProps.xml');
  c.partie('ppt/viewProps.xml', `<p:viewPr ${NS}/>`, TYPE('viewProps'));
  c.relier(PRÉSENTATION, 'viewProps', 'ppt/viewProps.xml');
  c.partie('ppt/tableStyles.xml', `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}">${[...r.styles.values()].map(définirStyle).join('')}</a:tblStyleLst>`, TYPE('tableStyles'));
  c.relier(PRÉSENTATION, 'tableStyles', 'ppt/tableStyles.xml');
  c.relier(PRÉSENTATION, 'theme', 'ppt/theme/theme1.xml');
  c.partie(PRÉSENTATION, `<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${idMasque}"/></p:sldMasterIdLst>${idNotes ? `<p:notesMasterIdLst><p:notesMasterId r:id="${idNotes}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${idsDeDiapo.map((id, i) => `<p:sldId id="${256 + i}" r:id="${id}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${emu(W)}" cy="${emu(H)}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${niveaux(autres, eMasque)}</p:defaultTextStyle>${sections}</p:presentation>`, TYPE('presentation.main'));
  return c.construire();
}
export default exporterPptx;
