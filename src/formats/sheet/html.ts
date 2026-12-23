import { dessinerGraphique } from '../../shared/graphiques';
import { FormatError } from '../errors';
import { échapper } from '../xml';
import { Classeur, type Feuille } from './classeur';
import { policeEnCss, styleEnCss } from './css';
import { résoudreGraphique } from './graphique';
import { MAX_COLS, MAX_ROWS, ROW_HEIGHT, address, contient, feuilleVide, nomLibre, normaliserRange, type Bord, type Contenu, type Range, type SheetDoc, type Style } from './model';
import { codeDepuisFrançais, interpréter } from './nombres';
import { MiseEnFormeConditionnelle, validationDe } from './regles';

// ---------- Écrire ----------

export interface OptionsDeRendu {
  /** Images, graphiques et zones de texte, posés par-dessus le tableau. */
  objets?: boolean;
  quadrillage?: boolean;
  /** Lettres des colonnes et numéros des lignes ; « lignes » : seulement les numéros. */
  entetes?: boolean | 'lignes';
  /** Lignes répétées en haut de chaque page (de r1 à r2). */
  répétées?: Range | null;
  /** Hauteur mesurée à l'écran ; sinon celle du classeur. */
  hauteur?: (r: number) => number;
  /** Comme à l'écran : les textes longs débordent sur les cellules vides, les cases à cocher sont dessinées. */
  dessin?: boolean;
  /** Le dessin d'une icône de mise en forme conditionnelle. */
  icône?: (jeu: string, rang: 0 | 1 | 2) => string;
}

export const caseDessinée = (cochée: boolean): string =>
  `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="#30353d" stroke-width="1.5" style="vertical-align:middle"><rect x="1.5" y="1.5" width="13" height="13" rx="2"/>${cochée ? '<path d="M4.5 8.2l2.4 2.4 4.6-5"/>' : ''}</svg>`;

/** L'alignement d'une valeur sans alignement choisi : les nombres à droite, VRAI/FAUX et les erreurs au centre. */
export const alignementDe = (v: unknown): string => (typeof v === 'number' ? 'right' : typeof v === 'boolean' || (typeof v === 'object' && v) ? 'center' : 'left');

/** Une zone du classeur en tableau HTML, avec son allure. Sert à la page web, à l'impression et au presse-papiers. */
export function zoneEnHtml(c: Classeur, zone: Range, f: Feuille = c.f, o: OptionsDeRendu = {}): string {
  const règles = new MiseEnFormeConditionnelle(c);
  const colonnes = Array.from({ length: zone.c2 - zone.c1 + 1 }, (_, i) => zone.c1 + i).filter((k) => c.largeur(k, f) > 0);
  const masquée = (r: number) => f.lignes[r]?.m || f.lignes[r]?.f;
  const hauteur = o.hauteur ?? ((r: number) => f.lignes[r]?.h ?? f.hauteurDefaut ?? ROW_HEIGHT);
  const total = colonnes.reduce((s, k) => s + c.largeur(k, f), 0);
  const vide = (r: number, k: number) => c.contenu(r, k, f) === undefined && c.valeur(r, k, f) === null && !f.fusions.some((z) => contient(z, r, k));
  /** La largeur offerte à un texte trop long : la sienne et celle des cellules vides qui suivent, dans le sens du débordement. */
  const placeDe = (r: number, k: number, sens: 1 | -1): number => {
    let l = c.largeur(k, f);
    for (let i = colonnes.indexOf(k) + sens; i >= 0 && i < colonnes.length && vide(r, colonnes[i]); i += sens) l += c.largeur(colonnes[i], f);
    return l;
  };
  const ligne = (r: number): string => {
    let s = o.entetes ? `<th>${r + 1}</th>` : '';
    for (const k of colonnes) {
      const fusion = f.fusions.find((z) => contient(z, r, k));
      // Une fusion est écrite dans sa première cellule visible de la zone.
      if (fusion && (r !== Math.max(fusion.r1, zone.r1) || k !== colonnes.find((x) => x >= fusion.c1))) continue;
      const [r0, k0] = fusion ? [fusion.r1, fusion.c1] : [r, k];
      const effet = règles.effet(r0, k0, f);
      const [v, affiché] = [c.valeur(r0, k0, f), c.affiché(r0, k0, f)];
      const style: Style = { ...c.style(r0, k0, f), ...(affiché.couleur ? { c: affiché.couleur } : {}), ...effet?.style };
      const large = fusion ? colonnes.filter((x) => x >= fusion.c1 && x <= fusion.c2).length : 1;
      let haut = 1;
      if (fusion) { haut = 0; for (let x = r; x <= Math.min(fusion.r2, zone.r2); x++) if (!masquée(x)) haut++; }
      const barre = effet?.barre ? `background-image:linear-gradient(${effet.barre.couleur}66,${effet.barre.couleur}66);background-repeat:no-repeat;background-position:${effet.barre.de * 100}% 0;background-size:${Math.max(0, effet.barre.a - effet.barre.de) * 100}% 100%;` : '';
      const lien = f.liens.get(r0 * MAX_COLS + k0);
      const texte = échapper(affiché.texte).replace(/\n/g, '<br>');
      const sûr = lien && /^(https?|mailto|tel):/i.test(lien);
      const côté = style.a ?? alignementDe(v);
      let dedans = sûr ? `<a href="${échapper(lien)}">${texte}</a>` : texte;
      let débord = '';
      if (o.dessin) {
        const l = c.largeur(k0, f);
        if (typeof v === 'boolean' && validationDe(f, r0, k0)?.type === 'case') dedans = caseDessinée(v);
        else if (typeof v === 'string' && !fusion && !style.w && !style.r && (côté === 'left' || côté === 'right') && !affiché.texte.includes('\n') && affiché.texte.length * (style.t ?? c.taille) * 0.8 > l) {
          const place = placeDe(r0, k0, côté === 'left' ? 1 : -1);
          if (place > l) { débord = 'overflow:visible;'; dedans = `<div style="width:${place - 6}px;overflow:hidden;${côté === 'right' ? `margin-left:${l - place}px;` : ''}">${dedans}</div>`; }
        }
        if (effet?.icône && o.icône) dedans = `<span style="float:left">${o.icône(effet.icône.jeu, effet.icône.rang)}</span>${dedans}`;
      }
      s += `<td${large > 1 ? ` colspan="${large}"` : ''}${haut > 1 ? ` rowspan="${haut}"` : ''} style="${échapper(styleEnCss(style, côté) + barre + débord)}">${dedans}</td>`;
    }
    return `<tr style="height:${hauteur(r)}px">${s}</tr>`;
  };
  const lignes = (r1: number, r2: number): string => { let s = ''; for (let r = r1; r <= r2; r++) if (!masquée(r)) s += ligne(r); return s; };
  const titres = o.répétées && o.répétées.r1 >= zone.r1 && o.répétées.r1 === zone.r1 ? o.répétées : null;
  const lettres = o.entetes === true ? `<tr><th></th>${colonnes.map((k) => `<th>${address(0, k).slice(0, -1)}</th>`).join('')}</tr>` : '';
  const haut = lettres + (titres ? lignes(titres.r1, Math.min(titres.r2, zone.r2)) : '');
  const table = `<table class="feuille${o.quadrillage ? ' quadrillage' : ''}" style="border-collapse:collapse;table-layout:fixed;width:${total + (o.entetes ? 40 : 0)}px"><colgroup>${o.entetes ? '<col style="width:40px">' : ''}${colonnes.map((k) => `<col style="width:${c.largeur(k, f)}px">`).join('')}</colgroup>${haut ? `<thead>${haut}</thead>` : ''}<tbody>${lignes(titres ? titres.r2 + 1 : zone.r1, zone.r2)}</tbody></table>`;
  if (!o.objets || !f.objets.length) return table;
  // Les objets sont placés d'après le coin de leur cellule.
  const [x0, y0] = [new Map<number, number>(), new Map<number, number>()];
  let x = o.entetes ? 40 : 0;
  for (const k of colonnes) { x0.set(k, x); x += c.largeur(k, f); }
  let y = o.entetes === true ? 20 : 0;
  for (let r = zone.r1; r <= zone.r2; r++) { y0.set(r, y); if (!masquée(r)) y += hauteur(r); }
  const objets = f.objets.filter((b) => x0.has(b.c) && y0.has(b.r)).map((b) => {
    const place = `position:absolute;left:${x0.get(b.c)! + b.dx}px;top:${y0.get(b.r)! + b.dy}px;width:${b.l}px;height:${b.h}px;`;
    if (b.graphique) return `<div style="${place}">${dessinerGraphique(résoudreGraphique(c, b.graphique, f).graphique, b.l, b.h)}</div>`;
    if (b.image) return `<img alt="${échapper(b.alt ?? '')}" src="${échapper(b.image)}" style="${place}">`;
    return `<div style="${place}box-sizing:border-box;padding:4px 6px;white-space:pre-wrap;overflow:hidden;${b.fond ? `background:${b.fond};` : ''}${b.bord ? `border:1px solid ${b.bord};` : ''}">${échapper(b.texte ?? '')}</div>`;
  }).join('');
  return `<div style="position:relative;width:${x}px">${table}${objets}</div>`;
}

/** La feuille de style commune aux pages produites. */
export const cssDePage = (c: Classeur): string =>
  `body{margin:0;color:#000;background:#fff;font-family:${policeEnCss(c.police)},Carlito,Arial,sans-serif;font-size:${c.taille}pt}td,th{padding:1px 3px;overflow:hidden;white-space:pre;line-height:1.2}a{color:#0563c1}.quadrillage td{border:1px solid #d4d4d4}th{font-weight:400;background:#f0f0f0;border:1px solid #c8c8c8;text-align:center;font-size:9pt}`;

/** Tout le classeur en une page web : une table par feuille. */
export function exporterHtml(doc: SheetDoc, titre: string): string {
  const c = new Classeur(doc);
  const feuilles = c.feuilles.filter((f) => !f.cachee);
  const corps = feuilles.map((f) => {
    const { r, c: k } = c.étendueVisible(f);
    const [bas, droite] = [Math.max(r, 0, ...f.objets.map((o) => o.r + Math.ceil(o.h / 20))), Math.max(k, 0, ...f.objets.map((o) => o.c + Math.ceil(o.l / 80)))];
    return `<section>${feuilles.length > 1 ? `<h2>${échapper(f.nom)}</h2>` : ''}${zoneEnHtml(c, { r1: 0, c1: 0, r2: Math.min(bas, MAX_ROWS - 1), c2: Math.min(droite, MAX_COLS - 1) }, f, { objets: true, quadrillage: !f.sansQuadrillage, dessin: true })}</section>`;
  }).join('\n');
  return `<!DOCTYPE html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${échapper(titre)}</title>\n<style>${cssDePage(c)}body{margin:24px}section{overflow-x:auto;margin-bottom:32px}h2{font-size:14pt;margin:0 0 8px}</style>\n</head>\n<body>\n${corps}\n</body>\n</html>\n`;
}

// ---------- Lire ----------

export interface TableauLu {
  cellules: { r: number; c: number; contenu: Contenu | undefined; style: Style }[];
  fusions: Range[];
  largeurs: (number | undefined)[];
  lignes: number;
  colonnes: number;
  titre?: string;
}

const NOMMÉES: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', silver: '#c0c0c0', orange: '#ffa500', purple: '#800080', navy: '#000080', maroon: '#800000', olive: '#808000', teal: '#008080', aqua: '#00ffff', cyan: '#00ffff', lime: '#00ff00', fuchsia: '#ff00ff', magenta: '#ff00ff' };
export function couleurCss(t: string | undefined): string | undefined {
  const v = (t ?? '').trim().toLowerCase();
  const long = /#([0-9a-f]{6})\b/.exec(v);
  if (long) return `#${long[1]}`;
  const court = /#([0-9a-f])([0-9a-f])([0-9a-f])\b/.exec(v);
  if (court) return `#${court[1]}${court[1]}${court[2]}${court[2]}${court[3]}${court[3]}`;
  const rgb = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?/.exec(v);
  if (rgb) return rgb[4] === '0' ? undefined : `#${[1, 2, 3].map((i) => Math.min(255, Number(rgb[i])).toString(16).padStart(2, '0')).join('')}`;
  return v.split(/\s+/).map((m) => NOMMÉES[m]).find(Boolean);
}
function bordCss(t: string | undefined): Bord | undefined {
  const m = /\b(solid|dashed|dotted|double|groove|ridge|inset|outset|hairline)\b/.exec(t ?? '');
  const l = /([\d.]+)\s*(pt|px)/.exec(t ?? '');
  if (!m || (l && Number(l[1]) === 0)) return undefined;
  const px = l ? Number(l[1]) * (l[2] === 'pt' ? 96 / 72 : 1) : 1;
  const c = couleurCss(t);
  return { t: m[1] === 'double' ? 'double' : m[1] === 'dashed' ? 'dashed' : m[1] === 'dotted' || m[1] === 'hairline' ? 'dotted' : px > 2.4 ? 'thick' : px > 1.4 ? 'medium' : 'thin', ...(c && c !== '#000000' ? { c } : {}) };
}
const déclarations = (css: string): Map<string, string> => new Map(css.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/).flatMap((d) => { const i = d.indexOf(':'); return i > 0 ? [[d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()] as [string, string]] : []; }));

function styleDepuisCss(d: Map<string, string>): Style {
  const s: Style = {};
  const lire = (n: string) => d.get(n);
  const poids = lire('font-weight') ?? '';
  const décor = `${lire('text-decoration') ?? ''} ${lire('text-decoration-line') ?? ''}`;
  const taille = /([\d.]+)\s*(pt|px)/.exec(lire('font-size') ?? '');
  const [a, v, police] = [lire('text-align'), lire('vertical-align'), (lire('font-family') ?? '').split(',')[0].replace(/["']/g, '').trim()];
  const [encre, fond] = [couleurCss(lire('color')), couleurCss(lire('background-color') ?? lire('background'))];
  if (/bold/.test(poids) || Number(poids) >= 600) s.b = true;
  if (/italic|oblique/.test(lire('font-style') ?? '')) s.i = true;
  if (/underline/.test(décor)) s.u = 'simple';
  if (/line-through/.test(décor)) s.s = true;
  if (encre && encre !== '#000000') s.c = encre;
  if (fond && fond !== '#ffffff') s.f = fond;
  if (a === 'left' || a === 'center' || a === 'right' || a === 'justify') s.a = a;
  if (v === 'top' || v === 'middle') s.v = v;
  if (/^(normal|pre-wrap|break-spaces)$/.test(lire('white-space') ?? '') || lire('overflow-wrap') === 'break-word') s.w = true;
  if (police && !/^(inherit|initial|serif|sans-serif|monospace)$/i.test(police)) s.p = police;
  if (taille) { const t = Math.round(Number(taille[1]) * (taille[2] === 'px' ? 0.75 : 1) * 2) / 2; if (t >= 4 && t <= 200) s.t = t; }
  const g: NonNullable<Style['g']> = {};
  for (const [k, n] of [['h', 'top'], ['d', 'right'], ['b', 'bottom'], ['g', 'left']] as const) { const b = bordCss(lire(`border-${n}`) ?? lire('border')); if (b) g[k] = b; }
  if (Object.keys(g).length) s.g = g;
  const code = lire('mso-number-format');
  if (code) { const net = code.replace(/^"|"$/g, '').replace(/\\0022/g, '"').replace(/\\([^0-9a-f])/gi, '$1'); if (net && !/^general$/i.test(net) && !/^(short|medium|long|fixed|standard|percent|scientific)/i.test(net)) s.n = net; }
  return s;
}

/** Lit les tableaux d'une page web, y compris ce qu'Excel, LibreOffice et Google Sheets mettent dans le presse-papiers. */
export function lireTableaux(source: string): TableauLu[] {
  const page = new DOMParser().parseFromString(source, 'text/html');
  const règles: { balise: string; classe: string; d: Map<string, string> }[] = [];
  for (const s of Array.from(page.querySelectorAll('style'))) {
    for (const m of (s.textContent ?? '').replace(/<!--|-->/g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const d = déclarations(m[2]);
      for (const sélecteur of m[1].split(',')) { const x = /^(td|th|table|tr|col)?(?:\.([\w-]+))?$/i.exec(sélecteur.trim()); if (x && (x[1] || x[2])) règles.push({ balise: (x[1] ?? '').toLowerCase(), classe: x[2] ?? '', d }); }
    }
  }
  const allure = (e: Element): Map<string, string> => {
    const d = new Map<string, string>();
    for (const r of règles) if ((!r.balise || r.balise === e.localName) && (!r.classe || e.classList.contains(r.classe))) for (const [k, v] of r.d) d.set(k, v);
    const [fond, a, v] = [e.getAttribute('bgcolor'), e.getAttribute('align'), e.getAttribute('valign')];
    if (fond) d.set('background-color', fond);
    if (a) d.set('text-align', a.toLowerCase());
    if (v) d.set('vertical-align', v.toLowerCase());
    for (const [k, x] of déclarations(e.getAttribute('style') ?? '')) d.set(k, x);
    return d;
  };
  const texte = (n: Node): string => {
    if (n.nodeType === 3) return (n.nodeValue ?? '').replace(/[\t\r\n ]+/g, ' ');
    if (n.nodeType !== 1) return '';
    const e = n as Element;
    if (e.localName === 'br') return '\n';
    if (e.localName === 'style' || e.localName === 'script') return '';
    const t = Array.from(e.childNodes).map(texte).join('');
    return /^(p|div|li|h[1-6])$/.test(e.localName) ? `${t}\n` : t;
  };
  return Array.from(page.querySelectorAll('table')).filter((t) => !t.parentElement?.closest('table')).map((table): TableauLu => {
    const lu: TableauLu = { cellules: [], fusions: [], largeurs: [], lignes: 0, colonnes: 0 };
    const titre = table.caption?.textContent?.trim() || (table.previousElementSibling && /^H[1-6]$/.test(table.previousElementSibling.tagName) ? table.previousElementSibling.textContent?.trim() : '');
    if (titre) lu.titre = titre;
    const commun = allure(table);
    let k = 0;
    for (const col of Array.from(table.querySelectorAll('col')).filter((x) => x.closest('table') === table)) {
      const l = parseFloat(allure(col).get('width') ?? '') || Number(col.getAttribute('width')) || undefined;
      const px = l && /pt/.test(allure(col).get('width') ?? '') ? (l * 96) / 72 : l;
      for (let n = Math.min(500, Number(col.getAttribute('span')) || 1); n > 0; n--) lu.largeurs[k++] = px ? Math.round(px) : undefined;
    }
    const prises = new Set<string>();
    Array.from(table.rows).forEach((tr, r) => {
      const deLigne = allure(tr);
      let c = 0;
      for (const td of Array.from(tr.cells)) {
        while (prises.has(`${r},${c}`)) c++;
        const [large, haut] = [Math.max(1, Math.min(1000, td.colSpan || 1)), Math.max(1, Math.min(5000, td.rowSpan || 1))];
        if (large > 1 || haut > 1) { lu.fusions.push(normaliserRange(r, c, r + haut - 1, c + large - 1)); for (let i = 0; i < haut; i++) for (let j = 0; j < large; j++) prises.add(`${r + i},${c + j}`); }
        const d = new Map([...['color', 'font-family', 'font-size', 'font-weight', 'text-align'].flatMap((n): [string, string][] => { const v = deLigne.get(n) ?? commun.get(n); return v ? [[n, v]] : []; }), ...(deLigne.get('background-color') ? [['background-color', deLigne.get('background-color')!] as [string, string]] : []), ...allure(td)]);
        // La mise en forme est souvent portée par une balise intérieure (<b>, <font color>).
        const seul = td.children.length === 1 && (td.textContent ?? '').trim() === (td.children[0].textContent ?? '').trim() ? td.children[0] : null;
        if (seul) { for (const [x, y] of allure(seul)) if (/^(color|font|text-decoration)/.test(x)) d.set(x, y); if (seul.getAttribute('color')) d.set('color', seul.getAttribute('color')!); }
        const style = styleDepuisCss(d);
        if (td.localName === 'th' || (seul && td.querySelector('b,strong'))) style.b = true;
        if (seul && td.querySelector('i,em')) style.i = true;
        if (seul && td.querySelector('u')) style.u = 'simple';
        const brut = texte(td).replace(/\u00a0/g, ' ').replace(/ *\n */g, '\n').replace(/^\s+|\s+$/g, '');
        let contenu: Contenu | undefined = brut || undefined;
        const [deLibreOffice, deGoogle] = [td.getAttribute('sdval'), td.getAttribute('data-sheets-value')];
        const code = td.getAttribute('sdnum')?.split(';').slice(2).join(';');
        if (code && !style.n) style.n = codeDepuisFrançais(code);
        if (style.n === '@') contenu = brut.startsWith('=') ? `'${brut}` : contenu;
        else if (deLibreOffice !== null && deLibreOffice !== '' && Number.isFinite(Number(deLibreOffice))) contenu = Number(deLibreOffice);
        else {
          let valeur: unknown;
          try { const g = JSON.parse(deGoogle ?? 'null') as Record<string, unknown> | null; valeur = g?.[3] ?? g?.[2]; if (g?.[4] !== undefined) valeur = !!g[4]; } catch { valeur = undefined; }
          if (typeof valeur === 'number' || typeof valeur === 'boolean') contenu = valeur;
          else if (brut) { const { valeur: v, format } = interpréter(brut); if (v !== null) contenu = typeof v === 'string' && v.startsWith('=') ? `'${v}` : v; if (format && !style.n && typeof v === 'number') style.n = format; }
        }
        if (contenu !== undefined || Object.keys(style).length) lu.cellules.push({ r, c, contenu, style });
        c += large;
        lu.colonnes = Math.max(lu.colonnes, c);
      }
      lu.lignes = Math.max(lu.lignes, r + 1);
    });
    return lu;
  }).filter((t) => t.lignes && t.colonnes);
}

/** Une page web devient un classeur : une feuille par tableau. */
export function importerHtmlTableur(source: string): { doc: SheetDoc; warnings: string[] } {
  const tableaux = lireTableaux(source);
  if (!tableaux.length) throw new FormatError("Cette page web ne contient pas de tableau : le tableur n'a rien à ouvrir. Essaie de l'ouvrir comme un texte.");
  const doc: SheetDoc = { styles: [{}], feuilles: [], active: 0 };
  const rangs = new Map<string, number>([['{}', 0]]);
  const rang = (s: Style): number => { const k = JSON.stringify(s); let r = rangs.get(k); if (r === undefined) rangs.set(k, (r = doc.styles.push(s) - 1)); return r; };
  for (const t of tableaux.slice(0, 200)) {
    const f = feuilleVide(nomLibre(t.titre || `Feuille ${doc.feuilles.length + 1}`, doc.feuilles.map((x) => x.nom)));
    const formats: Record<string, number> = {};
    for (const x of t.cellules) { const a = address(x.r, x.c); if (x.contenu !== undefined) f.cellules[a] = x.contenu; const s = rang(x.style); if (s) formats[a] = s; }
    if (Object.keys(formats).length) f.formats = formats;
    if (t.fusions.length) f.fusions = t.fusions.map((z) => `${address(z.r1, z.c1)}:${address(z.r2, z.c2)}`);
    const colonnes = Object.fromEntries(t.largeurs.flatMap((l, i) => (l ? [[i, { l: Math.max(8, Math.min(1000, l)) }]] : [])));
    if (Object.keys(colonnes).length) f.colonnes = colonnes;
    doc.feuilles.push(f);
  }
  return { doc, warnings: [] };
}
