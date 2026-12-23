import { PAPIERS, estVide, type Bande } from '../../shared/mise-en-page';
import { écrireGraphiqueOdf } from '../odf/graphique';
import { écrireFormatOdf } from '../odf/nombres';
import { ConstructeurOdf, ESPACES_ODF, TYPES_ODF, enCm } from '../odf/paquet';
import { échapper } from '../xml';
import { Classeur, clé, colonneDe, estFormule, ligneDe, nomValide, type CellValue, type Feuille } from './classeur';
import { demandeTableau, frToEnFormula } from './formula';
import { résoudreGraphique } from './graphique';
import { MAX_COLS, POLICE, ROW_HEIGHT, TAILLE, contient, impressionParDéfaut, lireRéférence, lireZone, lireZones, type Bord, type Borne, type ConditionDeFiltre, type Objet, type Range, type RègleDeFormat, type SheetDoc, type Style, type Validation } from './model';
import { dateDeNuméro, estFormatDeDate, formater, interpréter, sectionsDe } from './nombres';
import { adresseOdf, versOdf } from './ods-formules';

const LIMITE_DE_VALIDATION = 2000;
const ANGLES = { h: 'top', d: 'right', b: 'bottom', g: 'left' } as const;
const a = (o: Record<string, string | number | boolean | undefined>): string => Object.entries(o).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => ` ${k}="${échapper(v)}"`).join('');
/** Les espaces répétées et les tabulations ont leurs propres balises. */
const espaces = (t: string): string => échapper(t).replace(/^ | {2,}| $/g, (m) => `<text:s text:c="${m.length}"/>`).replace(/\t/g, '<text:tab/>');
const paragraphes = (t: string): string => t.split('\n').map((l) => `<text:p>${espaces(l)}</text:p>`).join('');

// ---------- Styles ----------

const trait = (b: Bord): string => `${{ thin: '0.75pt solid', medium: '1.75pt solid', thick: '2.5pt solid', dashed: '0.75pt dashed', dotted: '0.75pt dotted', double: '2.5pt double' }[b.t]} ${b.c ?? '#000000'}`;
function propriétés(s: Style): string {
  const g = Object.entries(s.g ?? {}) as [keyof typeof ANGLES, Bord][];
  const cellule = a({
    'fo:background-color': s.f, 'style:vertical-align': s.v === 'middle' ? 'middle' : s.v, 'fo:wrap-option': s.w ? 'wrap' : undefined, 'style:rotation-angle': s.r === undefined ? undefined : (s.r + 360) % 360,
    'style:text-align-source': s.a || s.d ? 'fix' : undefined, ...Object.fromEntries(g.flatMap(([k, b]) => [[`fo:border-${ANGLES[k]}`, trait(b)], ...(b.t === 'double' ? [[`style:border-line-width-${ANGLES[k]}`, '0.018cm 0.035cm 0.018cm']] : [])])),
  });
  const paragraphe = a({ 'fo:text-align': s.a ? { left: 'start', center: 'center', right: 'end', justify: 'justify' }[s.a] : s.d ? 'start' : undefined, 'fo:margin-left': s.d ? enCm((s.d * 40) / 3) : undefined });
  const texte = a({
    'fo:color': s.c, 'style:font-name': s.p, 'fo:font-family': s.p ? `'${s.p}'` : undefined, 'fo:font-size': s.t ? `${s.t}pt` : undefined, 'style:font-size-asian': s.t ? `${s.t}pt` : undefined, 'fo:font-weight': s.b ? 'bold' : undefined, 'style:font-weight-asian': s.b ? 'bold' : undefined, 'fo:font-style': s.i ? 'italic' : undefined,
    'style:text-underline-style': s.u ? 'solid' : undefined, 'style:text-underline-type': s.u === 'double' ? 'double' : undefined, 'style:text-underline-width': s.u ? 'auto' : undefined, 'style:text-underline-color': s.u ? 'font-color' : undefined, 'style:text-line-through-style': s.s ? 'solid' : undefined, 'style:text-line-through-type': s.s ? 'single' : undefined,
  });
  return `${cellule ? `<style:table-cell-properties${cellule}/>` : ''}${paragraphe ? `<style:paragraph-properties${paragraphe}/>` : ''}${texte ? `<style:text-properties${texte}/>` : ''}`;
}

// ---------- Règles, validations, filtres ----------

/** Un « a » de règle : une formule, un nombre, ou un texte entre guillemets, à la façon d'OpenDocument. */
function champ(t: string | undefined): string {
  if (t === undefined || t === '') return '0';
  if (t.startsWith('=')) return versOdf(t).replace(/^of:=/, '');
  const { valeur } = interpréter(t);
  if (typeof valeur === 'number') return String(valeur);
  if (typeof valeur === 'boolean') return valeur ? 'TRUE()' : 'FALSE()';
  return `"${t.replace(/"/g, '""')}"`;
}
const guillemets = (t = ''): string => `"${t.replace(/"/g, '""')}"`;
const COMPARER: Record<string, string> = { '=': '=', '<>': '!=', '>': '>', '<': '<', '>=': '>=', '<=': '<=' };
const QUAND: Record<string, string> = { aujourdhui: 'today', hier: 'yesterday', demain: 'tomorrow', semaine: 'this-week', mois: 'this-month' };
const JEUX = { fleches: '3Arrows', feux: '3TrafficLights1', signes: '3Symbols', etoiles: '3Stars' };

function condition(g: RègleDeFormat): string | null {
  switch (g.type) {
    case 'valeur': return g.op === 'entre' ? `between(${champ(g.a)},${champ(g.b)})` : g.op === 'horsde' ? `not-between(${champ(g.a)},${champ(g.b)})` : `${COMPARER[g.op ?? '='] ?? '='}${champ(g.a)}`;
    case 'texte': return ({ contient: `contains-text(${guillemets(g.a)})`, sans: `not-contains-text(${guillemets(g.a)})`, debut: `begins-with(${guillemets(g.a)})`, fin: `ends-with(${guillemets(g.a)})` } as Record<string, string>)[g.op ?? ''] ?? `${COMPARER[g.op ?? '='] ?? '='}${guillemets(g.a)}`;
    case 'formule': return `formula-is(${champ(g.a?.startsWith('=') ? g.a : `=${g.a ?? 'FAUX'}`)})`;
    case 'vide': return '=""';
    case 'nonvide': return '!=""';
    case 'doublons': return 'duplicate';
    case 'uniques': return 'unique';
    case 'rang': return `${g.op === 'bas' ? 'bottom' : 'top'}-${g.pct ? 'percent' : 'elements'}(${g.n ?? 10})`;
    case 'moyenne': return g.op === 'dessous' ? 'below-average' : 'above-average';
    default: return null;
  }
}

function conditionDeValidation(v: Validation): string {
  const cmp = (sujet: string) => (v.op === 'entre' || v.op === undefined ? `${sujet}-is-between(${champ(v.a)},${champ(v.b)})` : v.op === 'horsde' ? `${sujet}-is-not-between(${champ(v.a)},${champ(v.b)})` : `${sujet}()${COMPARER[v.op]}${champ(v.a)}`);
  switch (v.type) {
    case 'case': return 'of:cell-content-is-in-list("VRAI";"FAUX")';
    case 'liste': return v.a?.startsWith('=') ? `of:cell-content-is-in-list(${champ(v.a)})` : `of:cell-content-is-in-list(${(v.a ?? '').split(/[;\n]/).map((x) => x.trim()).filter(Boolean).map(guillemets).join(';')})`;
    case 'formule': return `of:is-true-formula(${champ(v.a?.startsWith('=') ? v.a : `=${v.a ?? 'VRAI'}`)})`;
    case 'texte': return `of:${cmp('cell-content-text-length')}`;
    default: return `of:${{ nombre: 'cell-content-is-decimal-number', entier: 'cell-content-is-whole-number', date: 'cell-content-is-date' }[v.type]}() and ${cmp('cell-content')}`;
  }
}

function filtre(f: Feuille): string {
  const x = f.filtre;
  const z = lireZone(x?.zone ?? '');
  if (!x || !z) return '';
  const un = (k: string, valeur: string, op: string) => `<table:filter-condition${a({ 'table:field-number': k, 'table:value': valeur, 'table:operator': op, 'table:data-type': /^-?\d+([.,]\d+)?$/.test(valeur) ? 'number' : undefined })}/>`;
  const net = (t = '') => { const n = interpréter(t).valeur; return typeof n === 'number' ? String(n) : t; };
  const cond = (k: string, c: ConditionDeFiltre): string => {
    if (c.op === 'entre') return un(k, net(c.a), '>=') + un(k, net(c.b), '<=');
    if (c.op === 'horsde') return `<table:filter-or>${un(k, net(c.a), '<')}${un(k, net(c.b), '>')}</table:filter-or>`;
    const op = { contient: 'contains', sans: '!contains', debut: 'begins', fin: 'ends', vide: 'empty', nonvide: '!empty' }[c.op as string] ?? COMPARER[c.op];
    return un(k, op.endsWith('empty') ? '' : net(c.a), op);
  };
  const colonnes = Object.entries(x.colonnes).map(([k, v]) => (v.valeurs ? (v.valeurs.length === 1 ? un(k, v.valeurs[0], '=') : `<table:filter-condition${a({ 'table:field-number': k, 'table:value': v.valeurs[0] ?? '', 'table:operator': '=' })}>${v.valeurs.map((t) => `<table:filter-set-item table:value="${échapper(t)}"/>`).join('')}</table:filter-condition>`) : v.cond ? cond(k, v.cond) : ''));
  return `<table:database-range${a({ 'table:name': `__Anonymous_Sheet_DB__${f.id}`, 'table:target-range-address': adresseOdf(f.nom, z), 'table:display-filter-buttons': 'true' })}>${colonnes.some(Boolean) ? `<table:filter><table:filter-and>${colonnes.join('')}</table:filter-and></table:filter>` : ''}</table:database-range>`;
}

/** Écrit un classeur OpenDocument (.ods), pour LibreOffice et Google Sheets. */
export function exporterOds(doc: SheetDoc, titre = ''): Uint8Array {
  const c = new Classeur(doc);
  const paquet = new ConstructeurOdf(TYPES_ODF.tableur);
  const auto: string[] = [];
  const communs: string[] = [];
  const [mises, maîtresses]: [string[], string[]] = [[], []];
  const nombres = new Map<string, string>();
  const formatDe = (code: string): string => {
    let n = nombres.get(code);
    if (!n) { n = `N${nombres.size + 1}`; nombres.set(code, n); auto.push(écrireFormatOdf(code, n)); }
    return n;
  };
  const connus = new Map<number, string>([[0, 'Default']]);
  const styleDe = (rang: number): string => {
    let n = connus.get(rang);
    if (!n) {
      const s = c.styles[rang];
      n = `ce${rang}`;
      connus.set(rang, n);
      const données = s.n && s.n !== 'General' ? ` style:data-style-name="${formatDe(s.n)}"` : '';
      auto.push(`<style:style style:name="${n}" style:family="table-cell" style:parent-style-name="Default"${données}>${propriétés(s)}</style:style>`);
    }
    return n;
  };
  const tailles = new Map<string, string>();
  const styleDeTaille = (famille: 'column' | 'row', px: number, fixe = true): string => {
    const k = `${famille}${px}${fixe}`;
    let n = tailles.get(k);
    if (!n) {
      n = `${famille === 'column' ? 'co' : 'ro'}${tailles.size + 1}`;
      tailles.set(k, n);
      auto.push(`<style:style style:name="${n}" style:family="table-${famille}"><style:table-${famille}-properties ${famille === 'column' ? `style:column-width="${enCm(px)}"` : `style:row-height="${enCm(px)}" style:use-optimal-row-height="${!fixe}"`} fo:break-before="auto"/></style:style>`);
    }
    return n;
  };
  const validations: string[] = [];
  let objets = 0;

  function objet(o: Objet, f: Feuille): string {
    const nom = `${o.graphique ? 'Graphique' : o.image ? 'Image' : 'Texte'} ${++objets}`;
    const commun = a({ 'draw:z-index': objets - 1, 'draw:name': nom, 'svg:width': enCm(o.l), 'svg:height': enCm(o.h), 'svg:x': enCm(o.dx), 'svg:y': enCm(o.dy) });
    const alt = o.alt ? `<svg:desc>${échapper(o.alt)}</svg:desc>` : '';
    if (o.graphique) {
      const { graphique } = résoudreGraphique(c, o.graphique, f);
      const zone = (t: string | undefined): string | undefined => { const x = t ? lireRéférence(t) : null; return x ? adresseOdf(x.feuille ?? f.nom, x.zone) : undefined; };
      const refs = { catégories: zone(o.graphique.categories), séries: o.graphique.series.map((s) => ({ nom: s.nom?.startsWith('=') ? zone(s.nom.slice(1)) : undefined, valeurs: zone(s.valeurs), x: zone(s.x) })) };
      const chemin = `Object ${objets}`;
      paquet.ajouter(`${chemin}/`, new Uint8Array(), 'application/vnd.oasis.opendocument.chart');
      paquet.ajouter(`${chemin}/content.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ESPACES_ODF} office:version="1.3">${écrireGraphiqueOdf(graphique, o.l, o.h, refs)}</office:document-content>`, 'text/xml');
      const suivies = [...new Set([refs.catégories, ...refs.séries.flatMap((s) => [s.nom, s.valeurs, s.x])].filter(Boolean))].join(' ');
      return `<draw:frame${commun}><draw:object draw:notify-on-update-of-ranges="${échapper(suivies)}" xlink:href="./${chemin}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${alt}</draw:frame>`;
    }
    if (o.image) {
      const image = paquet.image(o.image);
      return image ? `<draw:frame${commun}><draw:image xlink:href="${image}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${alt}</draw:frame>` : '';
    }
    auto.push(`<style:style style:name="gr${objets}" style:family="graphic"><style:graphic-properties${a({ 'draw:stroke': o.bord ? 'solid' : 'none', 'svg:stroke-color': o.bord, 'draw:fill': o.fond ? 'solid' : 'none', 'draw:fill-color': o.fond, 'draw:auto-grow-height': 'false', 'fo:padding': '0.1cm' })}/></style:style>`);
    return `<draw:frame draw:style-name="gr${objets}"${commun}><draw:text-box>${paragraphes(o.texte ?? '')}</draw:text-box>${alt}</draw:frame>`;
  }

  function feuille(f: Feuille, rang: number): string {
    const zones = f.validations.map((v, i): { nom: string; zones: Range[] } => {
      const nom = `val${rang + 1}_${i + 1}`;
      const origine = lireZones(v.zone)[0];
      if (origine) validations.push(`<table:content-validation${a({ 'table:name': nom, 'table:condition': conditionDeValidation(v), 'table:allow-empty-cell': 'true', 'table:display-list': v.type === 'liste' || v.type === 'case' ? 'unsorted' : undefined, 'table:base-cell-address': adresseOdf(f.nom, { ...origine, r2: origine.r1, c2: origine.c1 }) })}>${v.aide ? `<table:help-message table:display="true">${paragraphes(v.aide)}</table:help-message>` : ''}<table:error-message table:message-type="${v.souple ? 'warning' : 'stop'}" table:display="true">${v.erreur ? paragraphes(v.erreur) : ''}</table:error-message></table:content-validation>`);
      return { nom, zones: lireZones(v.zone) };
    });
    // Toutes les cellules qui ont quelque chose à dire.
    const lignes = new Map<number, Set<number>>();
    const noter = (r: number, k: number) => { let l = lignes.get(r); if (!l) lignes.set(r, (l = new Set())); l.add(k); };
    for (const m of [f.cellules, f.formats, f.notes, f.liens]) for (const k of m.keys()) noter(ligneDe(k), colonneDe(k));
    for (const o of f.objets) noter(o.r, o.c);
    const étalées = new Set<number>();
    for (const [k, v] of f.cellules) {
      const z = estFormule(v) ? c.étalement(ligneDe(k), colonneDe(k), f) : null;
      if (z) for (let r = z.r1; r <= z.r2; r++) for (let l = z.c1; l <= z.c2; l++) { noter(r, l); étalées.add(clé(r, l)); }
    }
    for (const z of f.fusions) for (let r = z.r1; r <= Math.min(z.r2, z.r1 + 500); r++) for (let k = z.c1; k <= Math.min(z.c2, z.c1 + 200); k++) noter(r, k);
    for (const v of zones) for (const z of v.zones) for (let r = z.r1; r <= Math.min(z.r2, z.r1 + LIMITE_DE_VALIDATION); r++) for (let k = z.c1; k <= Math.min(z.c2, z.c1 + 50); k++) noter(r, k);
    for (const r of Object.keys(f.lignes)) if (!lignes.has(Number(r))) lignes.set(Number(r), new Set());

    const cellule = (r: number, k: number): string => {
      const q = clé(r, k);
      const v = f.cellules.get(q);
      const s = c.style(r, k, f);
      const fusion = f.fusions.find((z) => contient(z, r, k));
      const couverte = !!fusion && (fusion.r1 !== r || fusion.c1 !== k);
      const attributs: Record<string, string | number | undefined> = { 'table:style-name': f.formats.has(q) ? styleDe(f.formats.get(q)!) : undefined, 'table:content-validation-name': zones.find((x) => x.zones.some((z) => contient(z, r, k)))?.nom };
      if (fusion && !couverte) Object.assign(attributs, { 'table:number-columns-spanned': fusion.c2 - fusion.c1 + 1, 'table:number-rows-spanned': fusion.r2 - fusion.r1 + 1 });
      let texte = '';
      const x: CellValue = c.valeur(r, k, f);
      if (v !== undefined || étalées.has(q)) {
        const formule = estFormule(v);
        if (formule) {
          const z = c.étalement(r, k, f);
          attributs['table:formula'] = versOdf(v);
          if (z || demandeTableau(v)) Object.assign(attributs, { 'table:number-matrix-columns-spanned': z ? z.c2 - z.c1 + 1 : 1, 'table:number-matrix-rows-spanned': z ? z.r2 - z.r1 + 1 : 1 });
        }
        if (typeof x === 'number') {
          const date = estFormatDeDate(s.n) && x >= 0 && x < 2958466;
          const jetons = date ? sectionsDe(s.n!)[0].jetons : [];
          if (jetons.some((j) => j.t === 'date' && /^[ymd]/.test(j.v))) { const d = dateDeNuméro(x); attributs['office:value-type'] = 'date'; attributs['office:date-value'] = d.toISOString().replace(/\.\d+Z$/, '').replace(/T00:00:00$/, ''); }
          else if (date) { const t = Math.round(x * 86400); attributs['office:value-type'] = 'time'; attributs['office:time-value'] = `PT${String(Math.floor(t / 3600)).padStart(2, '0')}H${String(Math.floor(t / 60) % 60).padStart(2, '0')}M${String(t % 60).padStart(2, '0')}S`; }
          else { attributs['office:value-type'] = s.n?.includes('%') ? 'percentage' : 'float'; attributs['office:value'] = x; }
          texte = paragraphes(formater(x, s.n).texte.trim());
        } else if (typeof x === 'boolean') { attributs['office:value-type'] = 'boolean'; attributs['office:boolean-value'] = String(x); texte = `<text:p>${x ? 'VRAI' : 'FAUX'}</text:p>`; }
        else if (x !== null) {
          const t = typeof x === 'string' ? x : frToEnFormula(`=${x.error}`).slice(1);
          attributs['office:value-type'] = 'string';
          if (typeof x !== 'string') { attributs['calcext:value-type'] = 'error'; attributs['office:string-value'] = ''; }
          const lien = f.liens.get(q);
          texte = lien && !formule ? t.split('\n').map((l) => `<text:p><text:a xlink:href="${échapper(lien.startsWith('#') ? lien.replace(/!(?=[^!]*$)/, '.') : /^www\./i.test(lien) ? `https://${lien}` : lien)}" xlink:type="simple">${espaces(l)}</text:a></text:p>`).join('') : paragraphes(t);
        }
      }
      const note = f.notes.get(q);
      const lignesDeNote = note ? note.texte.split('\n').reduce((n, l) => n + 1 + Math.floor(l.length / 34), 1) : 0;
      const dedans = (note ? `<office:annotation svg:width="5.5cm" svg:height="${(lignesDeNote * 0.45 + 0.3).toFixed(2)}cm"><dc:creator>${échapper(note.auteur)}</dc:creator>${paragraphes(note.texte)}</office:annotation>` : '') + f.objets.filter((o) => o.r === r && o.c === k).map((o) => objet(o, f)).join('') + texte;
      const balise = couverte ? 'table:covered-table-cell' : 'table:table-cell';
      return dedans ? `<${balise}${a(attributs)}>${dedans}</${balise}>` : `<${balise}${a(attributs)}/>`;
    };

    const nombreDeColonnes = Math.max(1, ...[...lignes.values()].map((l) => Math.max(0, ...l) + 1), ...Object.keys(f.colonnes).map((k) => Number(k) + 1));
    const répéter = (xml: string, n: number, attribut: string): string => (n > 1 ? xml.replace(/^<[\w:-]+/, (m) => `${m} ${attribut}="${n}"`) : xml);
    /** Les éléments identiques qui se suivent sont écrits une seule fois, avec leur nombre. */
    const regrouper = (l: string[], attribut: string): string => { let s = ''; for (let i = 0; i < l.length; ) { let j = i + 1; while (l[j] === l[i] && l[i].endsWith('/>')) j++; s += répéter(l[i], j - i, attribut); i = j; } return s; };
    const colonnes = Array.from({ length: Math.min(nombreDeColonnes, MAX_COLS) }, (_, k) => {
      const x = f.colonnes[k];
      return `<table:table-column${a({ 'table:style-name': styleDeTaille('column', x?.l ?? c.largeurDéfaut(f)), 'table:visibility': x?.m ? 'collapse' : undefined, 'table:default-cell-style-name': styleDe(x?.s ?? 0) })}/>`;
    });
    const hauteur = f.hauteurDefaut ?? ROW_HEIGHT;
    const vide = (n: number) => (n > 0 ? répéter(`<table:table-row table:style-name="${styleDeTaille('row', hauteur, false)}"><table:table-cell${nombreDeColonnes > 1 ? ` table:number-columns-repeated="${nombreDeColonnes}"` : ''}/></table:table-row>`, n, 'table:number-rows-repeated') : '');
    const répétées = lireZone(f.impression?.repeter ?? '');
    const écrireLigne = (r: number, cs: Set<number>): string => {
      const x = f.lignes[r];
      const liste: string[] = [];
      let k0 = 0;
      for (const k of [...cs].sort((x1, y1) => x1 - y1)) { for (; k0 < k; k0++) liste.push('<table:table-cell/>'); liste.push(cellule(r, k)); k0 = k + 1; }
      for (; k0 < nombreDeColonnes; k0++) liste.push('<table:table-cell/>');
      return `<table:table-row${a({ 'table:style-name': styleDeTaille('row', x?.h ?? hauteur, x?.h !== undefined), 'table:visibility': x?.m ? 'collapse' : x?.f ? 'filter' : undefined, 'table:default-cell-style-name': x?.s ? styleDe(x.s) : undefined })}>${regrouper(liste, 'table:number-columns-repeated')}</table:table-row>`;
    };
    const triées = [...lignes].sort((x, y) => x[0] - y[0]);
    /** Les lignes de « début » à « fin » exclue ; celles qui sont vides sont écrites par paquets. */
    const tranche = (début: number, fin: number): string => {
      let s = '';
      let suivante = début;
      for (const [r, cs] of triées) if (r >= début && r < fin) { s += vide(r - suivante) + écrireLigne(r, cs); suivante = r + 1; }
      return s + (Number.isFinite(fin) ? vide(fin - suivante) : '');
    };
    let corps = répétées ? `${tranche(0, répétées.r1)}<table:table-header-rows>${tranche(répétées.r1, répétées.r2 + 1)}</table:table-header-rows>${tranche(répétées.r2 + 1, Infinity)}` : tranche(0, Infinity);
    if (!corps) corps = vide(1);

    const règles = f.regles.map((g, i): string => {
      const z = lireZones(g.zone);
      if (!z.length) return '';
      const base = adresseOdf(f.nom, { ...z[0], r2: z[0].r1, c2: z[0].c1 });
      const nom = `Regle_${rang + 1}_${i + 1}`;
      if (g.style || condition(g) || g.type === 'date') communs.push(`<style:style style:name="${nom}" style:family="table-cell" style:parent-style-name="Default"${g.style?.n ? ` style:data-style-name="${formatDe(g.style.n)}"` : ''}>${propriétés(g.style ?? {})}</style:style>`);
      const borne = (b: Borne, balise: string, couleur = '') => `<calcext:${balise}${a({ 'calcext:value': b.v ?? 0, 'calcext:type': { min: 'minimum', max: 'maximum', num: 'number', pct: 'percent', centile: 'percentile' }[b.t] })}${couleur}/>`;
      const bornes = g.bornes ?? [];
      const corpsDeRègle = g.type === 'date' ? `<calcext:date-is calcext:style="${nom}" calcext:date="${QUAND[g.op ?? 'aujourdhui'] ?? 'today'}"/>`
        : g.type === 'echelle' ? `<calcext:color-scale>${bornes.map((b) => borne(b, 'color-scale-entry', ` calcext:color="${b.c ?? '#ffffff'}"`)).join('')}</calcext:color-scale>`
          : g.type === 'barres' ? `<calcext:data-bar calcext:max-length="100" calcext:positive-color="${g.couleur ?? '#5b9bd5'}" calcext:negative-color="#ff0000" calcext:axis-color="#000000">${borne(bornes[0] ?? { t: 'min' }, 'formatting-entry')}${borne(bornes[1] ?? { t: 'max' }, 'formatting-entry')}</calcext:data-bar>`
            : g.type === 'icones' ? `<calcext:icon-set calcext:icon-set-type="${JEUX[g.jeu ?? 'fleches']}"><calcext:formatting-entry calcext:value="0" calcext:type="percent"/>${borne(bornes[0] ?? { t: 'pct', v: 33 }, 'formatting-entry')}${borne(bornes[1] ?? { t: 'pct', v: 67 }, 'formatting-entry')}</calcext:icon-set>`
              : `<calcext:condition${a({ 'calcext:apply-style-name': nom, 'calcext:value': condition(g) ?? '', 'calcext:base-cell-address': base })}/>`;
      return `<calcext:conditional-format calcext:target-range-address="${échapper(z.map((y) => adresseOdf(f.nom, y)).join(' '))}">${corpsDeRègle}</calcext:conditional-format>`;
    }).join('');

    // La page : chaque feuille a la sienne.
    const imp = f.impression ?? impressionParDéfaut();
    const papier = PAPIERS.find((p) => p.id === imp.papier) ?? PAPIERS.find((p) => p.id === 'a4')!;
    const [l, h] = imp.paysage ? [papier.hauteur, papier.largeur] : [papier.largeur, papier.hauteur];
    const échelle = imp.ajuster === 'largeur' ? { 'style:scale-to-X': 1, 'style:scale-to-Y': 0 } : imp.ajuster === 'page' ? { 'style:scale-to-X': 1, 'style:scale-to-Y': 1 } : { 'style:scale-to': `${imp.echelle}%` };
    const [entête, pied] = [!estVide(imp.entete), !estVide(imp.pied)];
    // Dans ce format, la bande d'en-tête s'ajoute à la marge ; chez nous, elle est dedans.
    const têtes = (marge: number) => Math.max(0, Math.min(8, marge - 3));
    const zoneDeBande = (nom: 'header' | 'footer', là: boolean) => `<style:${nom}-style>${là ? `<style:header-footer-properties fo:min-height="${têtes(nom === 'header' ? imp.marges.haut : imp.marges.bas) / 10}cm" fo:margin-${nom === 'header' ? 'bottom' : 'top'}="0.2cm"/>` : ''}</style:${nom}-style>`;
    mises.push(`<style:page-layout style:name="pm${rang + 1}"><style:page-layout-properties${a({ 'fo:page-width': `${l / 10}cm`, 'fo:page-height': `${h / 10}cm`, 'style:print-orientation': imp.paysage ? 'landscape' : 'portrait', 'fo:margin-top': `${(imp.marges.haut - (entête ? têtes(imp.marges.haut) : 0)) / 10}cm`, 'fo:margin-bottom': `${(imp.marges.bas - (pied ? têtes(imp.marges.bas) : 0)) / 10}cm`, 'fo:margin-left': `${imp.marges.gauche / 10}cm`, 'fo:margin-right': `${imp.marges.droite / 10}cm`, ...échelle, 'style:print': `charts drawings objects zero-values${imp.quadrillage ? ' grid' : ''}${imp.entetes ? ' headers' : ''}`, 'style:table-centering': imp.centrer ? 'horizontal' : undefined })}/>${zoneDeBande('header', entête)}${zoneDeBande('footer', pied)}</style:page-layout>`);
    const mots = (t: string) => t.split(/(\{(?:page|pages|titre|date|heure|feuille)\})/).filter(Boolean).map((m) => ({ '{page}': '<text:page-number>1</text:page-number>', '{pages}': '<text:page-count>1</text:page-count>', '{titre}': '<text:title/>', '{date}': `<text:date>${new Date().toLocaleDateString('fr-FR')}</text:date>`, '{heure}': '<text:time/>', '{feuille}': `<text:sheet-name>${échapper(f.nom)}</text:sheet-name>` })[m] ?? espaces(m)).join('');
    const bande = (nom: 'header' | 'footer', b: Bande, là: boolean) => (là ? `<style:${nom}>${([['left', b.gauche], ['center', b.centre], ['right', b.droite]] as const).map(([côté, t]) => `<style:region-${côté}><text:p>${mots(t)}</text:p></style:region-${côté}>`).join('')}</style:${nom}>` : `<style:${nom} style:display="false"/>`);
    maîtresses.push(`<style:master-page style:name="mp${rang + 1}" style:page-layout-name="pm${rang + 1}">${bande('header', imp.entete, entête)}${bande('footer', imp.pied, pied)}</style:master-page>`);
    auto.push(`<style:style style:name="ta${rang + 1}" style:family="table" style:master-page-name="mp${rang + 1}"><style:table-properties${a({ 'table:display': String(!f.cachee), 'style:writing-mode': 'lr-tb', 'table:tab-color': f.couleur })}/></style:style>`);
    const zonesImprimées = lireZones(imp.zone ?? '').map((z) => adresseOdf(f.nom, z)).join(' ');
    return `<table:table${a({ 'table:name': f.nom, 'table:style-name': `ta${rang + 1}`, 'table:print-ranges': zonesImprimées || undefined })}>${regrouper(colonnes, 'table:number-columns-repeated')}${corps}${règles ? `<calcext:conditional-formats>${règles}</calcext:conditional-formats>` : ''}</table:table>`;
  }

  const tables = c.feuilles.map(feuille).join('');
  const noms = c.noms.filter((n) => nomValide(n.nom) && !n.ref.includes('[')).map((n) => {
    const x = lireRéférence(n.ref.replace(/^=/, '').replace(/\$/g, ''));
    const base = adresseOdf(c.feuilles[0].nom, { r1: 0, c1: 0, r2: 0, c2: 0 }, true);
    return x?.feuille ? `<table:named-range${a({ 'table:name': n.nom, 'table:base-cell-address': base, 'table:cell-range-address': adresseOdf(x.feuille, x.zone, true) })}/>` : `<table:named-expression${a({ 'table:name': n.nom, 'table:base-cell-address': base, 'table:expression': versOdf(`=${n.ref.replace(/^=/, '')}`) })}/>`;
  }).join('');
  const filtres = c.feuilles.map(filtre).join('');
  const réglage = (nom: string, type: string, v: string | number | boolean) => `<config:config-item config:name="${nom}" config:type="${type}">${échapper(v)}</config:config-item>`;
  const vues = c.feuilles.map((f) => `<config:config-item-map-entry config:name="${échapper(f.nom)}">${f.figer?.c ? réglage('HorizontalSplitMode', 'short', 2) + réglage('HorizontalSplitPosition', 'int', f.figer.c) + réglage('PositionRight', 'int', f.figer.c) : ''}${f.figer?.l ? réglage('VerticalSplitMode', 'short', 2) + réglage('VerticalSplitPosition', 'int', f.figer.l) + réglage('PositionBottom', 'int', f.figer.l) : ''}${f.figer ? réglage('ActiveSplitRange', 'short', f.figer.l && f.figer.c ? 3 : f.figer.l ? 2 : 1) : ''}${réglage('ZoomType', 'short', 0)}${réglage('ZoomValue', 'int', f.zoom ?? 100)}${réglage('ShowGrid', 'boolean', !f.sansQuadrillage)}</config:config-item-map-entry>`).join('');
  paquet.ajouter('settings.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" xmlns:ooo="http://openoffice.org/2004/office" office:version="1.3"><office:settings><config:config-item-set config:name="ooo:view-settings"><config:config-item-map-indexed config:name="Views"><config:config-item-map-entry>${réglage('ViewId', 'string', 'view1')}<config:config-item-map-named config:name="Tables">${vues}</config:config-item-map-named>${réglage('ActiveTable', 'string', c.f.nom)}${réglage('ShowGrid', 'boolean', true)}</config:config-item-map-entry></config:config-item-map-indexed></config:config-item-set></office:settings></office:document-settings>`, 'text/xml');
  return paquet.construire({
    titre,
    contenu: `<office:automatic-styles>${auto.join('')}</office:automatic-styles><office:body><office:spreadsheet>${validations.length ? `<table:content-validations>${validations.join('')}</table:content-validations>` : ''}${tables}${noms ? `<table:named-expressions>${noms}</table:named-expressions>` : ''}${filtres ? `<table:database-ranges>${filtres}</table:database-ranges>` : ''}</office:spreadsheet></office:body>`,
    styles: `<office:styles><style:default-style style:family="table-cell"><style:paragraph-properties style:tab-stop-distance="1.25cm"/><style:text-properties style:font-name="${échapper(doc.police ?? POLICE)}" fo:font-family="'${échapper(doc.police ?? POLICE)}'" fo:font-size="${doc.taille ?? TAILLE}pt" fo:language="fr" fo:country="FR"/></style:default-style><style:style style:name="Default" style:family="table-cell"/>${communs.join('')}</office:styles><office:automatic-styles>${mises.join('')}</office:automatic-styles><office:master-styles>${maîtresses.join('')}</office:master-styles>`,
  });
}
