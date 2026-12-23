import type { Bande } from '../../shared/mise-en-page';
import { dataUrlToBytes, extForMime } from '../images';
import { TYPE_PARTIE_GRAPHIQUE, écrireGraphique } from '../ooxml/graphique';
import { hexOoxml } from '../ooxml/couleurs';
import { ConstructeurOoxml, NS_RELATIONS } from '../ooxml/paquet';
import { échapper } from '../xml';
import { Classeur, colonneDe, estFormule, ligneDe, nomValide, type CellValue, type Feuille } from './classeur';
import { demandeTableau, frToEnFormula } from './formula';
import { résoudreGraphique } from './graphique';
import { MAX_COLS, POLICE, ROW_HEIGHT, TAILLE, address, citerFeuille, fixer, lireZone, lireZones, écrireZone, type Bord, type Borne, type Contenu, type Impression, type Objet, type RègleDeFormat, type SheetDoc, type Style, type TraitDeBordure, type Validation } from './model';
import { interpréter } from './nombres';

const NS = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_RELATIONS}"`;
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const EMU = 9525;
const PAPIERS: Record<string, number> = { lettre: 1, legal: 5, a3: 8, a4: 9, a5: 11 };
const ERREURS: Record<string, string> = { '#DIV/0!': '#DIV/0!', '#N/A': '#N/A', '#NOM?': '#NAME?', '#REF!': '#REF!', '#NOMBRE!': '#NUM!', '#NUL!': '#NULL!', '#VALEUR!': '#VALUE!' };

const argb = (c: string): string => `FF${hexOoxml(c)}`;
/** Excel lit « _x0041_ » comme un « A » : un texte qui contient vraiment ce motif est protégé. */
const texteXml = (t: string): string => échapper(t.slice(0, 32767).replace(/_(x[0-9A-Fa-f]{4}_)/g, '_x005F_$1'));
const balise = (nom: string, attributs: Record<string, string | number | boolean | undefined>, corps = ''): string => {
  const a = Object.entries(attributs).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => ` ${k}="${échapper(v === true ? 1 : v)}"`).join('');
  return corps ? `<${nom}${a}>${corps}</${nom}>` : `<${nom}${a}/>`;
};

// ---------- Styles ----------

const TRAIT: Record<TraitDeBordure, string> = { thin: 'thin', medium: 'medium', thick: 'thick', dotted: 'dotted', dashed: 'dashed', double: 'double' };

/** Rassemble polices, fonds, bordures et formats sans doublons, comme le veut le fichier. */
class Styles {
  private readonly polices: string[] = [];
  private readonly fonds = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private readonly bordures = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  private readonly codes: string[] = [];
  private readonly formats: string[] = [];
  private readonly xfs: string[] = [];
  private readonly parStyle = new Map<string, number>();
  constructor(private readonly police: string, private readonly taille: number) {
    this.rang({});
  }
  private place(liste: string[], x: string): number {
    const i = liste.indexOf(x);
    return i >= 0 ? i : liste.push(x) - 1;
  }
  private écrirePolice(s: Style, règle = false): string {
    const taille = s.t ?? (règle ? undefined : this.taille);
    const nom = s.p ?? (règle ? undefined : this.police);
    return `<font>${s.b ? '<b/>' : ''}${s.i ? '<i/>' : ''}${s.s ? '<strike/>' : ''}${s.u ? (s.u === 'double' ? '<u val="double"/>' : '<u/>') : ''}${taille ? `<sz val="${taille}"/>` : ''}${s.c ? `<color rgb="${argb(s.c)}"/>` : règle ? '' : '<color rgb="FF000000"/>'}${nom ? `<name val="${échapper(nom)}"/><family val="2"/>` : ''}</font>`;
  }
  private écrireBordure(g: NonNullable<Style['g']>, règle = false): string {
    const côté = (nom: string, b: Bord | undefined) => (b ? `<${nom} style="${TRAIT[b.t]}"><color rgb="${argb(b.c ?? '#000000')}"/></${nom}>` : `<${nom}/>`);
    return `<border>${côté('left', g.g)}${côté('right', g.d)}${côté('top', g.h)}${côté('bottom', g.b)}${règle ? '' : '<diagonal/>'}</border>`;
  }
  rang(s: Style): number {
    const k = JSON.stringify(s);
    const connu = this.parStyle.get(k);
    if (connu !== undefined) return connu;
    const police = this.place(this.polices, this.écrirePolice(s));
    const fond = s.f ? this.place(this.fonds, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.f)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const bordure = s.g ? this.place(this.bordures, this.écrireBordure(s.g)) : 0;
    const code = s.n && s.n !== 'General' ? (s.n === '@' ? 49 : 164 + this.place(this.codes, s.n)) : 0;
    const alignement = s.a || s.v || s.w || s.r || s.d
      ? balise('alignment', { horizontal: s.a ?? (s.d ? 'left' : undefined), vertical: s.v === 'middle' ? 'center' : s.v, textRotation: s.r ? (s.r > 0 ? s.r : 90 - s.r) : undefined, wrapText: s.w, indent: s.d })
      : '';
    const xf = balise('xf', { numFmtId: code, fontId: police, fillId: fond, borderId: bordure, xfId: 0, applyNumberFormat: !!code, applyFont: police > 0, applyFill: fond > 0, applyBorder: bordure > 0, applyAlignment: !!alignement }, alignement);
    const rang = this.xfs.push(xf) - 1;
    this.parStyle.set(k, rang);
    return rang;
  }
  /** Un style de mise en forme conditionnelle : seulement ce qui change. */
  règle(s: Style): number {
    const police = s.b || s.i || s.u || s.s || s.c || s.p || s.t ? this.écrirePolice(s, true) : '';
    const code = s.n ? balise('numFmt', { numFmtId: 164 + this.place(this.codes, s.n), formatCode: s.n }) : '';
    const fond = s.f ? `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.f)}"/><bgColor rgb="${argb(s.f)}"/></patternFill></fill>` : '';
    return this.place(this.formats, `<dxf>${police}${code}${fond}${s.g ? this.écrireBordure(s.g, true) : ''}</dxf>`);
  }
  xml(): string {
    const liste = (nom: string, l: string[]) => (l.length ? `<${nom} count="${l.length}">${l.join('')}</${nom}>` : '');
    return (
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${liste('numFmts', this.codes.map((c, i) => balise('numFmt', { numFmtId: 164 + i, formatCode: c })))}${liste('fonts', this.polices)}${liste('fills', this.fonds)}${liste('borders', this.bordures)}` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${liste('cellXfs', this.xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${this.formats.length ? liste('dxfs', this.formats) : '<dxfs count="0"/>'}</styleSheet>`
    );
  }
}

// ---------- Morceaux de feuille ----------

/** Un « a » ou « b » de règle : une formule, un nombre, ou un texte entre guillemets. */
function champ(t: string | undefined): string {
  if (t === undefined || t === '') return '0';
  if (t.startsWith('=')) return frToEnFormula(t, { préfixes: true }).slice(1);
  const { valeur } = interpréter(t);
  if (typeof valeur === 'number') return String(valeur);
  if (typeof valeur === 'boolean') return valeur ? 'TRUE' : 'FALSE';
  return `"${t.replace(/"/g, '""')}"`;
}
const OPÉRATEURS: Record<string, string> = { '>': 'greaterThan', '<': 'lessThan', '>=': 'greaterThanOrEqual', '<=': 'lessThanOrEqual', '=': 'equal', '<>': 'notEqual', entre: 'between', horsde: 'notBetween' };
const JEUX = { fleches: '3Arrows', feux: '3TrafficLights1', signes: '3Symbols', etoiles: '3Stars' } as const;

function écrireRègle(g: RègleDeFormat, ordre: number, styles: Styles): string {
  const origine = lireZones(g.zone)[0];
  if (!origine) return '';
  const a = address(origine.r1, origine.c1);
  const style = g.style && Object.keys(g.style).length ? { dxfId: styles.règle(g.style) } : {};
  const base = { priority: ordre, stopIfTrue: g.stop };
  const f = (...l: string[]) => l.map((x) => `<formula>${échapper(x)}</formula>`).join('');
  const texte = (g.a ?? '').replace(/"/g, '""');
  const borne = (b: Borne) => balise('cfvo', { type: { min: 'min', max: 'max', num: 'num', pct: 'percent', centile: 'percentile' }[b.t], val: b.t === 'min' || b.t === 'max' ? undefined : (b.v ?? 0) });
  const corps = ((): string => {
    switch (g.type) {
      case 'valeur': return balise('cfRule', { type: 'cellIs', ...style, ...base, operator: OPÉRATEURS[g.op ?? '='] ?? 'equal' }, f(champ(g.a), ...(g.op === 'entre' || g.op === 'horsde' ? [champ(g.b)] : [])));
      case 'texte': {
        if (g.op === 'sans') return balise('cfRule', { type: 'notContainsText', ...style, ...base, operator: 'notContains', text: g.a ?? '' }, f(`ISERROR(SEARCH("${texte}",${a}))`));
        if (g.op === 'debut') return balise('cfRule', { type: 'beginsWith', ...style, ...base, operator: 'beginsWith', text: g.a ?? '' }, f(`LEFT(${a},${(g.a ?? '').length})="${texte}"`));
        if (g.op === 'fin') return balise('cfRule', { type: 'endsWith', ...style, ...base, operator: 'endsWith', text: g.a ?? '' }, f(`RIGHT(${a},${(g.a ?? '').length})="${texte}"`));
        if (g.op !== 'contient') return balise('cfRule', { type: 'cellIs', ...style, ...base, operator: OPÉRATEURS[g.op ?? '='] ?? 'equal' }, f(`"${texte}"`));
        return balise('cfRule', { type: 'containsText', ...style, ...base, operator: 'containsText', text: g.a ?? '' }, f(`NOT(ISERROR(SEARCH("${texte}",${a})))`));
      }
      case 'formule': return balise('cfRule', { type: 'expression', ...style, ...base }, f(frToEnFormula(g.a?.startsWith('=') ? g.a : `=${g.a ?? 'FAUX'}`, { préfixes: true }).slice(1)));
      case 'vide': return balise('cfRule', { type: 'containsBlanks', ...style, ...base }, f(`LEN(TRIM(${a}))=0`));
      case 'nonvide': return balise('cfRule', { type: 'notContainsBlanks', ...style, ...base }, f(`LEN(TRIM(${a}))>0`));
      case 'doublons': return balise('cfRule', { type: 'duplicateValues', ...style, ...base });
      case 'uniques': return balise('cfRule', { type: 'uniqueValues', ...style, ...base });
      case 'rang': return balise('cfRule', { type: 'top10', ...style, ...base, percent: g.pct, bottom: g.op === 'bas', rank: g.n ?? 10 });
      case 'moyenne': return balise('cfRule', { type: 'aboveAverage', ...style, ...base, ...(g.op === 'dessous' ? { aboveAverage: 0 } : {}) });
      case 'date': {
        const [période, formule] = ({
          hier: ['yesterday', `FLOOR(${a},1)=TODAY()-1`], demain: ['tomorrow', `FLOOR(${a},1)=TODAY()+1`],
          semaine: ['thisWeek', `AND(TODAY()-ROUNDDOWN(${a},0)<=WEEKDAY(TODAY())-1,ROUNDDOWN(${a},0)-TODAY()<=7-WEEKDAY(TODAY()))`],
          mois: ['thisMonth', `AND(MONTH(${a})=MONTH(TODAY()),YEAR(${a})=YEAR(TODAY()))`],
        } as Record<string, [string, string]>)[g.op ?? ''] ?? ['today', `FLOOR(${a},1)=TODAY()`];
        return balise('cfRule', { type: 'timePeriod', ...style, ...base, timePeriod: période }, f(formule));
      }
      case 'echelle': {
        const b = g.bornes ?? [];
        return b.length < 2 ? '' : balise('cfRule', { type: 'colorScale', ...base }, `<colorScale>${b.map(borne).join('')}${b.map((x) => `<color rgb="${argb(x.c ?? '#ffffff')}"/>`).join('')}</colorScale>`);
      }
      case 'barres': return balise('cfRule', { type: 'dataBar', ...base }, `<dataBar>${borne(g.bornes?.[0] ?? { t: 'min' })}${borne(g.bornes?.[1] ?? { t: 'max' })}<color rgb="${argb(g.couleur ?? '#5b9bd5')}"/></dataBar>`);
      case 'icones': return balise('cfRule', { type: 'iconSet', ...base }, `<iconSet iconSet="${JEUX[g.jeu ?? 'fleches']}"><cfvo type="percent" val="0"/>${borne(g.bornes?.[0] ?? { t: 'pct', v: 33 })}${borne(g.bornes?.[1] ?? { t: 'pct', v: 67 })}</iconSet>`);
    }
  })();
  return corps ? `<conditionalFormatting sqref="${échapper(g.zone)}">${corps}</conditionalFormatting>` : '';
}

function écrireValidation(v: Validation): string {
  const liste = v.type === 'case' ? 'TRUE;FALSE' : v.a;
  const type = { liste: 'list', case: 'list', nombre: 'decimal', entier: 'whole', date: 'date', texte: 'textLength', formule: 'custom' }[v.type];
  let f1: string;
  if (type === 'list' && !liste?.startsWith('=')) {
    f1 = `"${(liste ?? '').split(/[;\n]/).map((x) => x.trim().replace(/,/g, '.').replace(/"/g, '""')).filter(Boolean).join(',')}"`;
    if (f1.length > 257) return ''; // Excel refuse le fichier entier au-delà de 255 signes
  } else if (type === 'custom') f1 = frToEnFormula(v.a?.startsWith('=') ? v.a : `=${v.a ?? 'VRAI'}`, { préfixes: true }).slice(1);
  else f1 = champ(liste);
  const deux = v.op === 'entre' || v.op === 'horsde' || (v.op === undefined && !['list', 'custom'].includes(type));
  return balise(
    'dataValidation',
    { type, errorStyle: v.souple ? 'warning' : undefined, operator: ['list', 'custom'].includes(type) || !v.op || v.op === 'entre' ? undefined : OPÉRATEURS[v.op], allowBlank: 1, showInputMessage: 1, showErrorMessage: 1, error: v.erreur?.slice(0, 255), prompt: v.aide?.slice(0, 255), sqref: v.zone },
    `<formula1>${échapper(f1)}</formula1>${deux ? `<formula2>${échapper(champ(v.b))}</formula2>` : ''}`,
  );
}

const CHAMPS: [string, string][] = [['{page}', '&P'], ['{pages}', '&N'], ['{titre}', '&F'], ['{date}', '&D'], ['{heure}', '&T'], ['{feuille}', '&A']];
const bande = (b: Bande): string => {
  const partie = (code: string, t: string) => (t ? `&${code}${CHAMPS.reduce((s, [nous, eux]) => s.split(nous).join(eux), t.replace(/&/g, '&&'))}` : '');
  return partie('L', b.gauche) + partie('C', b.centre) + partie('R', b.droite);
};
function écrireImpression(p: Impression): string {
  const m = (v: number) => Number((v / 25.4).toFixed(4));
  const [entête, pied] = [bande(p.entete), bande(p.pied)];
  return (
    (p.quadrillage || p.entetes || p.centrer ? balise('printOptions', { horizontalCentered: p.centrer, headings: p.entetes, gridLines: p.quadrillage }) : '') +
    balise('pageMargins', { left: m(p.marges.gauche), right: m(p.marges.droite), top: m(p.marges.haut), bottom: m(p.marges.bas), header: 0.3, footer: 0.3 }) +
    balise('pageSetup', { paperSize: PAPIERS[p.papier] ?? 9, scale: p.echelle === 100 ? undefined : p.echelle, fitToWidth: p.ajuster ? 1 : undefined, fitToHeight: p.ajuster === 'largeur' ? 0 : p.ajuster ? 1 : undefined, orientation: p.paysage ? 'landscape' : 'portrait' }) +
    (entête || pied ? `<headerFooter>${entête ? `<oddHeader>${échapper(entête)}</oddHeader>` : ''}${pied ? `<oddFooter>${échapper(pied)}</oddFooter>` : ''}</headerFooter>` : '')
  );
}

function écrireFiltre(f: Feuille): string {
  const x = f.filtre;
  if (!x) return '';
  const colonnes = Object.entries(x.colonnes).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => {
    if (v.valeurs) return balise('filterColumn', { colId: k }, balise('filters', { blank: v.valeurs.includes('') }, v.valeurs.filter(Boolean).map((t) => balise('filter', { val: t })).join('')));
    const { op, a = '', b = '' } = v.cond ?? { op: '=' };
    const nombre = (t: string) => { const n = interpréter(t).valeur; return typeof n === 'number' ? String(n) : t; };
    const un = (operator: string | undefined, val: string) => balise('customFilter', { operator, val });
    const corps = op === 'contient' ? un(undefined, `*${a}*`) : op === 'sans' ? un('notEqual', `*${a}*`) : op === 'debut' ? un(undefined, `${a}*`) : op === 'fin' ? un(undefined, `*${a}`) : op === 'vide' ? un(undefined, '') : op === 'nonvide' ? un('notEqual', ' ')
      : op === 'entre' ? un('greaterThanOrEqual', nombre(a)) + un('lessThanOrEqual', nombre(b)) : op === 'horsde' ? un('lessThan', nombre(a)) + un('greaterThan', nombre(b)) : un(op === '=' ? undefined : OPÉRATEURS[op], nombre(a));
    return balise('filterColumn', { colId: k }, balise('customFilters', { and: op === 'entre' }, corps));
  });
  return balise('autoFilter', { ref: x.zone }, colonnes.join(''));
}

// ---------- Le classeur ----------

/** Écrit un classeur Excel complet : feuilles, calculs, mise en forme, graphiques, images, notes, impression. */
export function exportXlsx(doc: SheetDoc, titre = ''): Uint8Array {
  const c = new Classeur(doc);
  const p = new ConstructeurOoxml();
  const styles = new Styles(doc.police ?? POLICE, doc.taille ?? TAILLE);
  const textes = new Map<string, number>();
  let citations = 0;
  const texte = (t: string): number => {
    citations++;
    const connu = textes.get(t);
    if (connu !== undefined) return connu;
    textes.set(t, textes.size);
    return textes.size - 1;
  };
  const rangs = c.styles.map((s) => styles.rang(s));
  let dessins = 0;
  let graphiques = 0;
  const images = new Map<string, string>();

  const valeur = (v: CellValue | undefined): { t?: string; v: string } => {
    if (v === null || v === undefined) return { v: '' };
    if (typeof v === 'number') return Number.isFinite(v) ? { v: `<v>${v}</v>` } : { t: 'e', v: '<v>#NUM!</v>' };
    if (typeof v === 'boolean') return { t: 'b', v: `<v>${v ? 1 : 0}</v>` };
    if (typeof v === 'object') return { t: 'e', v: `<v>${ERREURS[v.error] ?? '#VALUE!'}</v>` };
    // Un résultat d'erreur gardé d'Excel est rangé en texte.
    return ERREURS[v] ? { t: 'e', v: `<v>${ERREURS[v]}</v>` } : { t: 'str', v: `<v>${texteXml(v)}</v>` };
  };

  function écrireCellules(f: Feuille): string {
    const parLigne = new Map<number, Map<number, string>>();
    const poser = (r: number, k: number, corps: { t?: string; f?: string; v: string }) => {
      let l = parLigne.get(r);
      if (!l) parLigne.set(r, (l = new Map()));
      const s = rangs[c.rangDe(r, k, f)] ?? 0;
      if (!corps.v && !corps.f && !s && !f.formats.has(r * MAX_COLS + k)) return;
      l.set(k, `<c r="${address(r, k)}"${s ? ` s="${s}"` : ''}${corps.t ? ` t="${corps.t}"` : ''}${corps.f || corps.v ? `>${corps.f ?? ''}${corps.v}</c>` : '/>'}`);
    };
    const étalées = new Set<number>();
    for (const [k, v] of f.cellules) {
      const [r, k2] = [ligneDe(k), colonneDe(k)];
      if (!estFormule(v)) {
        const net = typeof v === 'string' && v.startsWith("'=") ? v.slice(1) : v;
        poser(r, k2, typeof net === 'string' ? { t: 's', v: `<v>${texte(net)}</v>` } : valeur(net as Contenu as CellValue));
        continue;
      }
      const résultat = c.valeur(r, k2, f);
      // Une formule qui lit un autre fichier, ou mal écrite, rendrait le classeur illisible pour Excel : sa valeur reste.
      if (/[[\]]/.test(v.replace(/"(?:[^"]|"")*"/g, '')) || (typeof résultat === 'object' && résultat?.error === '#ERROR!')) {
        const x = valeur(résultat);
        poser(r, k2, x.t === 'str' ? { t: 's', v: `<v>${texte(String(résultat))}</v>` } : x);
        continue;
      }
      const z = c.étalement(r, k2, f);
      const en = échapper(frToEnFormula(v, { préfixes: true }).slice(1));
      const tableau = z ? écrireZone(z) : demandeTableau(v) ? address(r, k2) : null;
      poser(r, k2, { ...valeur(résultat), f: tableau ? `<f t="array" ref="${tableau}">${en}</f>` : `<f>${en}</f>` });
      if (z) for (let l = z.r1; l <= z.r2; l++) for (let m = z.c1; m <= z.c2; m++) if (l !== r || m !== k2) { étalées.add(l * MAX_COLS + m); poser(l, m, valeur(c.valeur(l, m, f))); }
    }
    for (const k of f.formats.keys()) if (!f.cellules.has(k) && !étalées.has(k)) poser(ligneDe(k), colonneDe(k), { v: '' });
    for (const r of Object.keys(f.lignes)) if (!parLigne.has(Number(r))) parLigne.set(Number(r), new Map());
    return [...parLigne].sort((a, b) => a[0] - b[0]).map(([r, l]) => {
      const x = f.lignes[r];
      const s = x?.s ? rangs[x.s] : 0;
      if (!l.size && !x) return '';
      return balise('row', { r: r + 1, s: s || undefined, customFormat: !!s, ht: x?.h ? Number((x.h * 0.75).toFixed(2)) : undefined, hidden: !!(x?.m || x?.f), customHeight: !!x?.h }, [...l].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join(''));
    }).join('');
  }

  function écrireColonnes(f: Feuille): string {
    const sortie: string[] = [];
    const défaut = c.largeurDéfaut(f);
    const cs = Object.entries(f.colonnes).map(([k, v]) => [Number(k), v] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < cs.length; ) {
      const [k, x] = cs[i];
      const même = JSON.stringify(x);
      let j = i;
      while (cs[j + 1]?.[0] === cs[j][0] + 1 && JSON.stringify(cs[j + 1][1]) === même) j++;
      sortie.push(balise('col', { min: k + 1, max: cs[j][0] + 1, width: Number(((x.l ?? défaut) / 7).toFixed(4)), style: x.s ? rangs[x.s] : undefined, hidden: x.m, customWidth: 1 }));
      i = j + 1;
    }
    return sortie.length ? `<cols>${sortie.join('')}</cols>` : '';
  }

  function écrireObjets(f: Feuille): void {
    const chemin = `xl/drawings/drawing${++dessins}.xml`;
    const objet = (o: Objet, i: number): string => {
      const place = `<xdr:from><xdr:col>${o.c}</xdr:col><xdr:colOff>${Math.round(o.dx * EMU)}</xdr:colOff><xdr:row>${o.r}</xdr:row><xdr:rowOff>${Math.round(o.dy * EMU)}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(o.l * EMU)}" cy="${Math.round(o.h * EMU)}"/>`;
      const nom = (t: string) => `<xdr:cNvPr id="${i + 2}" name="${t} ${i + 1}"${o.alt ? ` descr="${échapper(o.alt)}"` : ''}/>`;
      const cadre = `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(o.l * EMU)}" cy="${Math.round(o.h * EMU)}"/></a:xfrm>`;
      const plein = (t: string) => `<a:solidFill><a:srgbClr val="${hexOoxml(t)}"/></a:solidFill>`;
      let corps = '';
      if (o.graphique) {
        const g = `xl/charts/chart${++graphiques}.xml`;
        const { graphique, refs } = résoudreGraphique(c, o.graphique, f);
        p.partie(g, écrireGraphique(graphique, refs), TYPE_PARTIE_GRAPHIQUE);
        corps = `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr>${nom('Graphique')}<xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${p.relier(chemin, 'chart', g)}"/></a:graphicData></a:graphic></xdr:graphicFrame>`;
      } else if (o.image) {
        let media = images.get(o.image);
        const lue = media ? null : dataUrlToBytes(o.image);
        if (lue) { media = `xl/media/image${images.size + 1}.${extForMime(lue.mime)}`; images.set(o.image, media); p.partie(media, lue.bytes); }
        if (!media) return '';
        corps = `<xdr:pic><xdr:nvPicPr>${nom('Image')}<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${p.relier(chemin, 'image', media)}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>${cadre}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`;
      } else {
        const lignes = (o.texte ?? '').split('\n').map((t) => `<a:p>${t ? `<a:r><a:rPr lang="fr-FR" sz="1100"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:rPr><a:t>${échapper(t)}</a:t></a:r>` : ''}</a:p>`).join('');
        corps = `<xdr:sp macro="" textlink=""><xdr:nvSpPr>${nom('Zone de texte')}<xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr>${cadre}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${o.fond ? plein(o.fond) : '<a:noFill/>'}${o.bord ? `<a:ln w="9525">${plein(o.bord)}</a:ln>` : '<a:ln><a:noFill/></a:ln>'}</xdr:spPr><xdr:txBody><a:bodyPr vertOverflow="clip" wrap="square"/><a:lstStyle/>${lignes}</xdr:txBody></xdr:sp>`;
      }
      return `<xdr:oneCellAnchor>${place}${corps}<xdr:clientData/></xdr:oneCellAnchor>`;
    };
    const ancres = f.objets.map(objet).join('');
    p.partie(chemin, `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_RELATIONS}">${ancres}</xdr:wsDr>`, 'application/vnd.openxmlformats-officedocument.drawing+xml');
  }

  function écrireNotes(f: Feuille, partie: string, i: number): string {
    const notes = [...f.notes].sort((a, b) => a[0] - b[0]);
    const auteurs = [...new Set(notes.map(([, n]) => n.auteur))];
    const chemin = `xl/comments${i + 1}.xml`;
    p.partie(chemin, `<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors>${auteurs.map((a) => `<author>${échapper(a)}</author>`).join('')}</authors><commentList>${notes.map(([k, n]) => `<comment ref="${address(ligneDe(k), colonneDe(k))}" authorId="${auteurs.indexOf(n.auteur)}"><text><r><rPr><sz val="9"/><rFont val="Tahoma"/></rPr><t xml:space="preserve">${texteXml(n.texte)}</t></r></text></comment>`).join('')}</commentList></comments>`, `${TYPE}comments+xml`);
    p.relier(partie, 'comments', chemin);
    // Excel dessine la bulle des notes dans un ancien format à part, le VML.
    const vml = `xl/drawings/vmlDrawing${i + 1}.vml`;
    const bulles = notes.map(([k, n], j) => {
      const [r, col] = [ligneDe(k), colonneDe(k)];
      const lignes = n.texte.split('\n').reduce((s, l) => s + 1 + Math.floor(l.length / 28), 1);
      return `<v:shape id="_x0000_s${1025 + j + i * 1024}" type="#_x0000_t202" style="position:absolute;margin-left:60pt;margin-top:2pt;width:150pt;height:${Math.min(400, 20 + lignes * 13)}pt;z-index:${j + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"/></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${col + 1}, 15, ${Math.max(0, r - 1)}, 10, ${col + 3}, 15, ${r + 3}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${r}</x:Row><x:Column>${col}</x:Column></x:ClientData></v:shape>`;
    }).join('');
    p.partie(vml, `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${i + 1}"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${bulles}</xml>`);
    return `<legacyDrawing r:id="${p.relier(partie, 'vmlDrawing', vml)}"/>`;
  }

  const feuilles = c.feuilles.map((f, i) => {
    const partie = `xl/worksheets/sheet${i + 1}.xml`;
    const { r, c: k } = c.étendue(f);
    const imp = f.impression;
    const vue = balise(
      'sheetView',
      { showGridLines: f.sansQuadrillage ? 0 : undefined, tabSelected: i === c.active, zoomScale: f.zoom, zoomScaleNormal: f.zoom, workbookViewId: 0 },
      f.figer ? balise('pane', { xSplit: f.figer.c || undefined, ySplit: f.figer.l || undefined, topLeftCell: address(f.figer.l, f.figer.c), activePane: f.figer.l && f.figer.c ? 'bottomRight' : f.figer.l ? 'bottomLeft' : 'topRight', state: 'frozen' }) : '',
    );
    let ordre = 0;
    const règles = f.regles.map((g) => écrireRègle(g, ++ordre, styles)).join('');
    const validations = f.validations.map(écrireValidation).filter(Boolean);
    const liens = [...f.liens].map(([q, l]) => {
      const a = address(ligneDe(q), colonneDe(q));
      if (l.startsWith('#')) return balise('hyperlink', { ref: a, location: l.slice(1), display: l.slice(1) });
      return `<hyperlink ref="${a}" r:id="${p.relier(partie, 'hyperlink', /^[a-z][a-z0-9+.-]*:/i.test(l) || !/^www\./i.test(l) ? l : `https://${l}`, true)}"/>`;
    }).join('');
    const hauteur = Number(((f.hauteurDefaut ?? ROW_HEIGHT) * 0.75).toFixed(2));
    const xml =
      `<worksheet ${NS}>` +
      (f.couleur || imp?.ajuster ? `<sheetPr>${f.couleur ? `<tabColor rgb="${argb(f.couleur)}"/>` : ''}${imp?.ajuster ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>` : '') +
      `<dimension ref="A1${r > 0 || k > 0 ? `:${address(Math.max(0, r), Math.max(0, k))}` : ''}"/><sheetViews>${vue}</sheetViews>` +
      balise('sheetFormatPr', { defaultColWidth: Number((c.largeurDéfaut(f) / 7).toFixed(4)), defaultRowHeight: hauteur, customHeight: hauteur !== 15 }) +
      `${écrireColonnes(f)}<sheetData>${écrireCellules(f)}</sheetData>${écrireFiltre(f)}` +
      (f.fusions.length ? `<mergeCells count="${f.fusions.length}">${f.fusions.map((z) => `<mergeCell ref="${écrireZone(z)}"/>`).join('')}</mergeCells>` : '') +
      règles +
      (validations.length ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>` : '') +
      (liens ? `<hyperlinks>${liens}</hyperlinks>` : '') +
      (imp ? écrireImpression(imp) : '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>');
    let suite = '';
    if (f.objets.length) {
      écrireObjets(f);
      suite += `<drawing r:id="${p.relier(partie, 'drawing', `xl/drawings/drawing${dessins}.xml`)}"/>`;
    }
    if (f.notes.size) suite += écrireNotes(f, partie, i);
    p.partie(partie, `${xml}${suite}</worksheet>`, `${TYPE}worksheet+xml`);
    return balise('sheet', { name: f.nom, sheetId: i + 1, state: f.cachee ? 'hidden' : undefined, 'r:id': p.relier('xl/workbook.xml', 'worksheet', partie) });
  });

  // Zones nommées ; celles d'Excel (impression, filtre) commencent par « _xlnm. ».
  const noms = c.noms.filter((n) => nomValide(n.nom) && !n.ref.includes('[')).map((n) => balise('definedName', { name: n.nom }, échapper(frToEnFormula(`=${n.ref.replace(/^=/, '')}`, { préfixes: true }).slice(1))));
  c.feuilles.forEach((f, i) => {
    const imp = f.impression;
    const ici = citerFeuille(f.nom);
    if (f.filtre) noms.push(balise('definedName', { name: '_xlnm._FilterDatabase', localSheetId: i, hidden: 1 }, échapper(`${ici}!${fixer(f.filtre.zone)}`)));
    const zones = lireZones(imp?.zone ?? '');
    if (zones.length) noms.push(balise('definedName', { name: '_xlnm.Print_Area', localSheetId: i }, échapper(zones.map((z) => `${ici}!${fixer(écrireZone(z))}`).join(','))));
    if (imp?.repeter && lireZone(imp.repeter)) noms.push(balise('definedName', { name: '_xlnm.Print_Titles', localSheetId: i }, échapper(`${ici}!${fixer(imp.repeter)}`)));
  });
  p.partie('xl/workbook.xml', `<workbook ${NS}><workbookPr defaultThemeVersion="124226"/><bookViews>${balise('workbookView', { xWindow: 0, yWindow: 0, windowWidth: 24000, windowHeight: 12000, activeTab: c.active || undefined })}</bookViews><sheets>${feuilles.join('')}</sheets>${noms.length ? `<definedNames>${noms.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`, `${TYPE}sheet.main+xml`);
  p.partie('xl/styles.xml', styles.xml(), `${TYPE}styles+xml`);
  p.partie('xl/sharedStrings.xml', `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${citations}" uniqueCount="${textes.size}">${[...textes.keys()].map((t) => `<si><t xml:space="preserve">${texteXml(t)}</t></si>`).join('')}</sst>`, `${TYPE}sharedStrings+xml`);
  p.relier('xl/workbook.xml', 'styles', 'xl/styles.xml');
  p.relier('xl/workbook.xml', 'sharedStrings', 'xl/sharedStrings.xml');
  p.relier('', 'officeDocument', 'xl/workbook.xml');
  p.propriétés(titre);
  return p.construire();
}
