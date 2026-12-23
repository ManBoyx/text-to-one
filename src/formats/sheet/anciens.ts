import * as CFB from 'cfb';
import * as XLSX from '@e965/xlsx';
import { FormatError } from '../errors';
import { INDEXÉES } from '../ooxml/couleurs';
import { PROTÉGÉ } from '../ooxml/paquet';
import { lireAllureXls, type AllureXls } from './biff';
import { vérifierCalculs, type FormuleLue } from './calculs';
import { Classeur, colonneDe, estFormule, ligneDe } from './classeur';
import { enToFrFormula, frToEnFormula, surLeCode } from './formula';
import { MAX_COLS, MAX_ROWS, POLICE, TAILLE, address, lireZone, nomLibre, écrireZone, type Contenu, type FeuilleDoc, type Range, type SheetDoc, type Style } from './model';
import { estFormatDeDate } from './nombres';
import { FORMATS_INTERNES } from './xlsx-lire';

// Les formats anciens ou rares (.xls, .xlsb, .numbers, .dbf, .slk, .dif…), lus et écrits avec SheetJS. Chargé seulement au besoin.

/** Une formule de SheetJS, remise au propre ; null si elle contient un morceau qu'il n'a pas su lire. */
function formulePropre(brute: string): string | null {
  if (/\bundefined\b/.test(brute)) return null;
  return enToFrFormula(`=${surLeCode(brute, (c) =>
    c.replace(/(?<![\w'.$!])(\d[\w.]*[A-Za-z_][\w.]*)!/g, "'$1'!")
      // Les anciens classeurs écrivent « A1:A65536 » pour toute une colonne.
      .replace(/(\$?[A-Z]{1,3})\$?1:(\$?[A-Z]{1,3})\$?(?:65536|1048576)(?!\d)/g, '$1:$2')
      .replace(/\$?A(\$?\d+):\$?(?:IV|XFD)(\$?\d+)(?!\d)/g, '$1:$2'))}`);
}

function lire(octets: Uint8Array): { doc: SheetDoc; warnings: string[] } {
  let classeur: XLSX.WorkBook;
  try {
    classeur = XLSX.read(octets, { type: 'array', cellFormula: true, cellNF: true, cellStyles: true, cellHTML: false, cellText: false, sheetRows: 200000 });
  } catch (e) {
    if (/password|encrypt/i.test((e as Error).message)) throw new FormatError(PROTÉGÉ);
    console.error(e);
    throw new FormatError("Ce classeur n'a pas pu être lu : il est abîmé, ou d'un format que Text to One ne connaît pas.");
  }
  let allure: AllureXls | null = null;
  try {
    const flux = octets[0] === 0xd0 ? CFB.find(CFB.read(octets, { type: 'buffer' }), 'Workbook')?.content : octets;
    allure = flux ? lireAllureXls(Uint8Array.from(flux as ArrayLike<number>), INDEXÉES.map((c) => `#${c}`), FORMATS_INTERNES, address) : null;
  } catch (e) {
    console.error(e); // les valeurs suffisent
  }
  const doc: SheetDoc = { styles: allure?.styles ?? [{}], feuilles: [], active: 0, ...(allure?.police && allure.police !== POLICE ? { police: allure.police } : {}), ...(allure?.taille && allure.taille !== TAILLE ? { taille: allure.taille } : {}) };
  const rangs = new Map(doc.styles.map((s, i): [string, number] => [JSON.stringify(s), i]));
  const rang = (s: Style): number => { const k = JSON.stringify(s); let r = rangs.get(k); if (r === undefined) rangs.set(k, (r = doc.styles.push(s) - 1)); return r; };
  const formules: FormuleLue[] = [];
  const manques = new Set<string>();
  const nomRéel = new Map<string, string>();
  for (const n of classeur.SheetNames) nomRéel.set(n, nomLibre(n, [...nomRéel.values()]));
  const depuis1904 = classeur.Workbook?.WBProps?.date1904 === true;

  classeur.SheetNames.forEach((nom, i) => {
    const s = classeur.Sheets[nom];
    const f: FeuilleDoc = { nom: nomRéel.get(nom)!, cellules: {} };
    doc.feuilles.push(f);
    if (!s || s['!type'] === 'chart') { manques.add('les feuilles de graphique'); return; }
    const a = allure?.feuilles.find((x) => x.nom === nom) ?? null;
    if (a?.dessins) manques.add('les images et les graphiques');
    const formats: Record<string, number> = Object.fromEntries(a?.formats ?? []);
    const notes: NonNullable<FeuilleDoc['notes']> = {};
    const liens: Record<string, string> = {};
    const matrices = new Map<string, { zone: Range; valeurs: [string, Contenu][] }>();
    for (const adresse of Object.keys(s)) {
      if (adresse.startsWith('!')) continue;
      const cellule = s[adresse] as XLSX.CellObject;
      const { r, c } = XLSX.utils.decode_cell(adresse);
      if (r >= MAX_ROWS || c >= MAX_COLS) continue;
      const code = typeof cellule.z === 'string' ? cellule.z : typeof cellule.z === 'number' ? FORMATS_INTERNES[cellule.z] : undefined;
      if (!a && code && !/^general$/i.test(code)) { const x = rang({ n: code }); if (x) formats[adresse] = x; }
      let v: Contenu | undefined;
      if (cellule.t === 'n') v = Number(cellule.v) + (depuis1904 && estFormatDeDate(code) ? 1462 : 0);
      else if (cellule.t === 'd') v = (Number(cellule.v) - Date.UTC(1899, 11, 30)) / 86400000;
      else if (cellule.t === 'b') v = !!cellule.v;
      else if (cellule.t === 'e') v = ({ '#NAME?': '#NOM?', '#VALUE!': '#VALEUR!', '#NUM!': '#NOMBRE!', '#NULL!': '#NUL!' } as Record<string, string>)[cellule.w ?? ''] ?? cellule.w ?? '#VALEUR!';
      else if (cellule.t === 's' && cellule.v !== '') v = String(cellule.v).replace(/\r\n?/g, '\n');
      const zone = cellule.F ? lireZone(cellule.F) : null;
      const première = zone && zone.r1 === r && zone.c1 === c;
      // LibreOffice écrit un simple VRAI comme une formule.
      const formule = cellule.f && (!zone || première) && !/^(TRUE|FALSE)(\(\))?$/i.test(cellule.f) ? formulePropre(cellule.f) : null;
      if (formule) {
        f.cellules[adresse] = formule;
        let matrice: { zone: Range; valeurs: [string, Contenu][] } | undefined;
        if (zone && (zone.r1 !== zone.r2 || zone.c1 !== zone.c2)) { matrice = matrices.get(cellule.F!) ?? { zone, valeurs: [] }; matrices.set(cellule.F!, matrice); }
        formules.push({ f: i, a: adresse, v, ...(zone ? { dynamique: true } : {}), ...(matrice ? { matrice } : {}) });
      } else if (v !== undefined) {
        const net = typeof v === 'string' && v.startsWith('=') ? `'${v}` : v;
        if (zone && !première) { const m = matrices.get(cellule.F!) ?? { zone, valeurs: [] }; m.valeurs.push([adresse, net]); matrices.set(cellule.F!, m); } else f.cellules[adresse] = net;
      }
      const note = cellule.c?.map((x) => { const t = (x.t ?? '').replace(/\r/g, '').trim(); return { auteur: x.a ?? '', texte: x.a && t.startsWith(`${x.a}:`) ? t.slice(x.a.length + 1).trim() : t }; }).filter((x) => x.texte);
      if (note?.length) notes[adresse] = { auteur: note[0].auteur, texte: note.map((x) => x.texte).join('\n') };
      if (cellule.l?.Target) liens[adresse] = /^[a-z][\w+.-]*:/i.test(cellule.l.Target) || cellule.l.Target.startsWith('#') ? cellule.l.Target : `#${cellule.l.Target}`;
    }
    if (Object.keys(formats).length) f.formats = formats;
    if (Object.keys(notes).length) f.notes = notes;
    if (Object.keys(liens).length) f.liens = liens;
    if (s['!merges']?.length) f.fusions = s['!merges'].map((m) => écrireZone({ r1: m.s.r, c1: m.s.c, r2: m.e.r, c2: m.e.c }));
    const filtre = s['!autofilter']?.ref;
    if (filtre && lireZone(filtre)) f.filtre = { zone: filtre, colonnes: {} };
    if (a) {
      if (Object.keys(a.colonnes).length) f.colonnes = a.colonnes;
      if (Object.keys(a.lignes).length) f.lignes = a.lignes;
      if (a.figer) f.figer = a.figer;
      if (a.sansQuadrillage) f.sansQuadrillage = true;
      if (a.zoom) f.zoom = a.zoom;
      if (a.largeurDefaut) f.largeurDefaut = a.largeurDefaut;
      if (a.hauteurDefaut) f.hauteurDefaut = a.hauteurDefaut;
    } else {
      const colonnes = Object.fromEntries((s['!cols'] ?? []).flatMap((x, k) => (x && (x.wpx || x.hidden) ? [[k, { ...(x.wpx && !x.hidden ? { l: Math.max(8, Math.min(1500, Math.round(x.wpx))) } : {}), ...(x.hidden ? { m: true as const } : {}) }]] : [])));
      const lignes = Object.fromEntries((s['!rows'] ?? []).flatMap((x, k) => (x && (x.hidden || (x.hpt && Math.abs(x.hpt - 15) > 0.5)) ? [[k, x.hidden ? { m: true as const } : { h: Math.round((x.hpt! * 96) / 72) }]] : [])));
      if (Object.keys(colonnes).length) f.colonnes = colonnes;
      if (Object.keys(lignes).length) f.lignes = lignes;
    }
    if (a?.cachée || classeur.Workbook?.Sheets?.[i]?.Hidden) f.cachee = true;
  });
  if (!doc.feuilles.length) throw new FormatError('Ce classeur ne contient aucune feuille.');
  if (doc.feuilles.every((f) => f.cachee)) delete doc.feuilles[0].cachee;
  doc.active = Math.max(0, doc.feuilles.findIndex((f) => !f.cachee));
  const noms = (classeur.Workbook?.Names ?? []).filter((n) => n.Name && n.Ref && !n.Name.startsWith('_xlnm') && !/#REF!/.test(n.Ref)).flatMap((n) => { const ref = formulePropre(String(n.Ref)); return ref ? [{ nom: n.Name, ref: ref.slice(1) }] : []; });
  if (noms.length) doc.noms = noms.filter((n, i) => noms.findIndex((x) => x.nom.toUpperCase() === n.nom.toUpperCase()) === i);
  vérifierCalculs(doc, formules);
  return { doc, warnings: manques.size ? [`Ce fichier contient des éléments que Text to One ne reprend pas : ${[...manques].join(', ')}.`] : [] };
}

/** Un classeur Excel 97-2003 : valeurs, formats de nombre, fusions et largeurs ; ni les formules ni les couleurs. */
function écrire(doc: SheetDoc): Uint8Array {
  const c = new Classeur(doc);
  const sortie = XLSX.utils.book_new();
  for (const f of c.feuilles) {
    const s: XLSX.WorkSheet = {};
    let [bas, droite] = [0, 0];
    for (const [k, v] of f.cellules) {
      const [r, k2] = [ligneDe(k), colonneDe(k)];
      if (r >= 65536 || k2 >= 256) throw new FormatError('Ce classeur est trop grand pour le format .xls (65 536 lignes et 256 colonnes au plus). Choisis plutôt .xlsx.');
      const z = estFormule(v) ? c.étalement(r, k2, f) : null;
      for (let l = r; l <= (z?.r2 ?? r); l++) for (let m = k2; m <= (z?.c2 ?? k2); m++) {
        const x = c.valeur(l, m, f);
        const n = c.style(l, m, f).n;
        const cellule: XLSX.CellObject = typeof x === 'number' ? { t: 'n', v: x } : typeof x === 'boolean' ? { t: 'b', v: x } : typeof x === 'string' ? { t: 's', v: x.slice(0, 32767) } : x ? { t: 'e', v: ({ '#DIV/0!': 7, '#N/A': 42, '#NOM?': 29, '#REF!': 23, '#NOMBRE!': 36, '#NUL!': 0 } as Record<string, number>)[x.error] ?? 15 } : { t: 's', v: '' };
        if (n && n !== 'General') cellule.z = n;

        s[address(l, m)] = cellule;
        [bas, droite] = [Math.max(bas, l), Math.max(droite, m)];
      }
    }
    s['!ref'] = `A1:${address(bas, droite)}`;
    s['!merges'] = f.fusions.filter((z) => z.r2 < 65536 && z.c2 < 256).map((z) => ({ s: { r: z.r1, c: z.c1 }, e: { r: z.r2, c: z.c2 } }));
    s['!cols'] = Array.from({ length: Math.min(256, Math.max(droite + 1, ...Object.keys(f.colonnes).map((k) => Number(k) + 1))) }, (_, k) => ({ wpx: f.colonnes[k]?.l ?? c.largeurDéfaut(f), ...(f.colonnes[k]?.m ? { hidden: true } : {}) }));
    s['!rows'] = Array.from({ length: Math.min(65536, Math.max(0, ...Object.keys(f.lignes).map((k) => Number(k) + 1))) }, (_, r) => ({ ...(f.lignes[r]?.h ? { hpx: f.lignes[r].h } : {}), ...(f.lignes[r]?.m || f.lignes[r]?.f ? { hidden: true } : {}) }));
    XLSX.utils.book_append_sheet(sortie, s, f.nom);
  }
  sortie.Workbook = { Sheets: c.feuilles.map((f) => ({ Hidden: f.cachee ? 1 : 0 })), Names: c.noms.filter((n) => !n.ref.includes('[')).map((n) => ({ Name: n.nom, Ref: frToEnFormula(`=${n.ref}`).slice(1) })) };
  return new Uint8Array(XLSX.write(sortie, { bookType: 'biff8', type: 'array' }) as ArrayBuffer);
}

export default { lire, ecrire: écrire };
