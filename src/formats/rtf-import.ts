import type { JSONContent } from '@tiptap/core';
import { bandeVide, nettoyerPage, pageParDéfaut, type Bande } from '../shared/mise-en-page';
import { attributsDe, bordureDe, marquesDe, reprendreTitreDeSommaire, paragrapheDeStyle, regrouper, styleConnu, styleDe, type Paragraphe as Placement, type Texte } from './apparence';
import type { StylesDuDocument } from '../shared/styles-texte';
import { FormatError } from './errors';
import { estPoliceDeSymboles, symbole } from './symboles';
import { dessinWindows } from './dessins/metafichiers';
import { bytesToDataUrl } from './images';
import { adresseSûre, assemblerListes, enDocument, formeDePuce, fusionnerTextes, imagesIgnorées, type BlocÀPlat } from './listes';

type Noeud = JSONContent;

const ENCODAGES: Record<number, string> = { 0: 'windows-1252', 77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' };
const PAGES_DE_CODE: Record<number, string> = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8', 874: 'windows-874' };
const SYMBOLES: Record<string, string> = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', tab: '\t', '~': '\u00a0', _: '\u2011', '-': '\u00ad' };
/** Ces groupes ne contiennent rien à montrer dans le texte. */
const IGNORÉS = new Set(['info', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'rsidtbl', 'listoverridetable', 'pgdsctbl', 'filetbl', 'headerf', 'footerf', 'headerl', 'footerl', 'annotation', 'atnid', 'atnauthor', 'atndate', 'atnref', 'bkmkend', 'nonshppict', 'pntext', 'pnseclvl', 'objdata', 'objclass', 'template', 'wgrffmtfilter', 'mmathPr', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'xe', 'tc', 'sp', 'shpinst', 'panose', 'falt', 'fontemb', 'defchp', 'defpap', 'picprop', 'blipuid', 'userprops', 'docvar']);

interface Caractère { b?: boolean; i?: boolean; u?: boolean; forme?: string; s?: boolean; v?: 'superscript' | 'subscript'; taille?: number; police?: number; couleur?: number; fond?: number; caché?: boolean; révision?: 'insertion' | 'suppression'; auteur?: number; casse?: string; espacement?: number }
interface Paragraphe { côtés?: string; li?: number; ri?: number; fi?: number; sb?: number; sa?: number; fond?: number; alignement?: string; interligne?: number; niveauTitre?: number; style?: number; liste?: number; niveau?: number; dansTableau?: boolean; séparateur?: boolean }
interface État { car: Caractère; par: Paragraphe; destination: string; uc: number }
interface Style { nom: string; id?: string; car: Caractère; par: Paragraphe }
interface Niveau { type: 'puces' | 'numérotée'; format?: number; début?: number; puce?: string }
interface Cellule { droite: number; fond?: number; vertical?: string; traits?: string; fusionH?: 'début' | 'suite'; fusionV?: 'début' | 'suite' }

/** Lit un fichier RTF (WordPad, Word, LibreOffice, Pages…). */
export function importerRtf(octets: Uint8Array): { doc: Noeud; warnings: string[] } {
  let source = '';
  for (let i = 0; i < octets.length; i += 0x8000) source += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  if (!source.startsWith('{\\rtf')) throw new FormatError("Ce fichier n'est pas un document RTF valide.");

  const polices = new Map<number, { nom: string; encodage: string }>();
  const couleurs: (string | null)[] = [];
  const styles = new Map<number, Style>();
  const listes = new Map<number, Niveau[]>();
  const versListe = new Map<number, number>();
  let encodage = 'windows-1252';
  let policeParDéfaut = 0;
  let tailleParDéfaut: number | undefined;
  let perdues = 0;
  const page = pageParDéfaut();
  let pageLue = false;
  const auteurs: string[] = [];
  let note = '';
  let bande = '';
  let bandeAlignée: string | undefined;
  let suivi = false;
  let sommaire: { profondeur: number; niveaux: number; genre?: string } | null = null;

  let état: État = { car: {}, par: {}, destination: 'corps', uc: 1 };
  const pile: État[] = [];
  const pileDeLien: { profondeur: number; href: string | null }[] = [];

  const éléments: BlocÀPlat[] = [];
  let ligne: Noeud[] = [];
  let attente: number[] = []; // octets d'un texte dans l'ancien encodage, à décoder d'un bloc
  let àSauter = 0; // caractères de remplacement qui suivent « \uN »
  // Tableau en cours
  let colonnes: Cellule[] = [];
  let colonne: Cellule = { droite: 0 };
  let blocsDeCellule: BlocÀPlat[] = [];
  let cellulesDeLigne: BlocÀPlat[][] = [];
  let rangées: { cellules: BlocÀPlat[][]; colonnes: Cellule[]; entête: boolean; gauche: number }[] = [];
  let enTête = false;
  let gaucheDeRangée = 0;
  let côté = ''; // la bordure que décrivent les mots suivants
  // Section en cours : son nombre de colonnes, et si elle commence sur une nouvelle page.
  let section = { début: 0, colonnes: 1, filet: false };
  let nouvellePage = false;
  let aprèsSommaire = false;
  // Tables d'en-tête en cours de lecture
  let texteDeTable = '';
  let numéro = 0;
  let charset = 0;
  let rvb = [0, 0, 0];
  let auto = true;
  let listeCourante: { id: number; niveaux: Niveau[] } = { id: 0, niveaux: [] };
  let surcharge = 0;
  let champRemplacé = -1; // profondeur d'un champ déjà écrit entre accolades : son résultat ne compte pas
  let image: { mime: string | null; hexa: string; octets: Uint8Array | null; l: number; h: number; ex: number; ey: number } | null = null;
  let instruction = '';

  const texteDe = (c: Caractère): Texte => ({
    gras: c.b, italique: c.i, souligne: c.u, forme: c.forme, barré: c.s, position: c.v, police: polices.get(c.police ?? policeParDéfaut)?.nom, taille: (c.taille ?? 24) / 2, couleur: (c.couleur && couleurs[c.couleur]) || undefined, fond: (c.fond && couleurs[c.fond]) || undefined, casse: c.casse, espacement: c.espacement,
    ...(c.révision ? { révision: { type: c.révision, auteur: auteurs[c.auteur ?? 0] ?? '', date: '' } } : {}),
  });
  const enMm = (t: number | undefined) => (t === undefined ? undefined : Math.round(((t * 25.4) / 1440) * 10) / 10);
  const placementDe = (p: Paragraphe): Placement => ({ alignement: p.alignement, interligne: p.interligne, avant: (p.sb ?? 0) / 20, apres: (p.sa ?? 0) / 20, retrait: enMm(p.li), retraitDroit: enMm(p.ri), premiere: enMm(p.fi), fond: (p.fond && couleurs[p.fond]) || undefined, bordure: bordureDe(p.côtés) });
  /** Sans table des styles (WordPad), la première taille rencontrée sert de taille normale. */
  const normal = (): Style => styles.get(0) ?? { nom: 'Normal', id: 'normal', car: { taille: tailleParDéfaut }, par: {} };
  /** Le style qui sert de base au paragraphe : on ne note que ce qui en diffère. */
  const baseDe = (p: Paragraphe): Style => {
    const s = styles.get(p.style ?? 0);
    if (s?.id) return s;
    return p.niveauTitre ? { ...normal(), id: `titre${p.niveauTitre}`, car: { ...normal().car, b: true } } : normal();
  };
  const marques = () => marquesDe(texteDe(état.car), texteDe(baseDe(état.par).car), pileDeLien[pileDeLien.length - 1]?.href ?? null);
  const écrire = (t: string) => {
    if (!t) return;
    switch (état.destination) {
      case 'corps':
        if (état.car.caché || sommaire) return;
        ligne.push({ type: 'text', text: t, ...(marques().length ? { marks: marques() } : {}) });
        break;
      case 'footnote': note += t; break;
      case 'header': case 'footer': bande += t; break;
      case 'revtbl': texteDeTable += t; break;
      case 'fonttbl': case 'stylesheet': case 'colortbl':
        texteDeTable += t;
        break;
      case 'fldinst':
        instruction += t;
        break;
      case 'leveltext': texteDeTable += t; break;
      case 'bkmkstart': repères[repères.length - 1] += t; break;
      case 'pict':
        if (image) image.hexa += t;
        break;
    }
  };
  const vider = () => {
    if (!attente.length) return;
    const police = polices.get(état.car.police ?? policeParDéfaut);
    if (état.destination === 'corps' && police && estPoliceDeSymboles(police.nom)) {
      const t = attente.map((c) => symbole(police.nom, c)).join('');
      attente = [];
      return écrire(t);
    }
    const nom = police?.encodage ?? encodage;
    let t: string;
    try {
      t = new TextDecoder(nom).decode(new Uint8Array(attente));
    } catch {
      t = new TextDecoder('windows-1252').decode(new Uint8Array(attente));
    }
    attente = [];
    écrire(t);
  };

  const poserSaut = () => {
    if (nouvellePage) éléments.push({ kind: 'bloc', noeuds: [{ type: 'pageBreak' }] });
    nouvellePage = false;
  };
  // Les repères du paragraphe en cours, ceux des paragraphes finis, et ceux que visent des liens.
  let repères: string[] = [];
  const posés: { noeud: JSONContent; noms: string[] }[] = [];
  const visés = new Set<string>();
  const finirParagraphe = () => {
    vider();
    if (sommaire) return void (ligne = []);
    const p = état.par;
    const contenu = fusionnerTextes(ligne);
    ligne = [];
    if (aprèsSommaire && !contenu.length) return void (aprèsSommaire = false);
    aprèsSommaire = false;
    if (!contenu.length && p.séparateur && !p.dansTableau) return finirTableau();
    const base = baseDe(p);
    const attrs = attributsDe(placementDe(p), placementDe(base.par), { liste: !!p.liste, cellule: p.dansTableau });
    const titre = base.id?.startsWith('titre') && base.id !== 'titre';
    const noeud = !contenu.length && attrs.bordure === 'bas' && !p.liste ? { type: 'horizontalRule' } : paragrapheDeStyle(base.id, attrs, contenu);
    if (repères.length) posés.push({ noeud, noms: repères.splice(0) });
    const niveau = p.niveau ?? 0;
    const définition = p.liste ? (listes.get(versListe.get(p.liste) ?? p.liste)?.[niveau] ?? { type: 'puces' as const }) : null;
    let bloc: BlocÀPlat = { kind: 'bloc', noeuds: [noeud] };
    if (définition && !titre) {
      const format = { 0: '1', 1: 'I', 2: 'i', 3: 'A', 4: 'a' }[définition.format ?? 0];
      const listeAttrs = définition.type === 'numérotée' ? (format && format !== ['1', 'a', 'i'][niveau % 3] ? { type: format } : undefined) : définition.puce && définition.puce !== ['', 'cercle', 'carre'][niveau % 3] ? { puce: définition.puce } : undefined;
      bloc = { kind: 'liste', noeud, clé: String(p.liste), niveau, type: définition.type, début: définition.début, attrs: listeAttrs };
    }
    if (p.dansTableau) blocsDeCellule.push(bloc);
    else {
      finirTableau();
      poserSaut();
      éléments.push(bloc);
    }
  };
  /** Une section à plusieurs colonnes devient un bloc « colonnes ». */
  const finirSection = () => {
    if (ligne.length || attente.length) finirParagraphe();
    finirTableau();
    if (section.colonnes > 1 && éléments.length > section.début) éléments.push({ kind: 'bloc', noeuds: [{ type: 'colonnes', attrs: { nombre: Math.min(4, section.colonnes), filet: section.filet }, content: regrouper(assemblerListes(éléments.splice(section.début))) }] });
    section = { début: éléments.length, colonnes: 1, filet: false };
  };
  const finirCellule = () => {
    if (ligne.length || attente.length || !blocsDeCellule.length) {
      const avant = état.par.dansTableau;
      état.par.dansTableau = true;
      finirParagraphe();
      état.par.dansTableau = avant;
    }
    cellulesDeLigne.push(blocsDeCellule);
    blocsDeCellule = [];
  };
  function finirTableau(): void {
    if (!rangées.length) return;
    // La grille complète : toutes les limites de colonnes rencontrées, d'une rangée à l'autre.
    const limites = [...new Set(rangées.flatMap((r) => r.colonnes.map((c) => c.droite)))].sort((a, b) => a - b).filter((x, i, t) => !i || x - t[i - 1] > 15);
    const rang = (droite: number) => limites.reduce((m, x, i) => (Math.abs(x - droite) < Math.abs(limites[m] - droite) ? i : m), 0);
    const ouvertes = new Map<number, Noeud>();
    const lignes: Noeud[] = [];
    for (const r of rangées) {
      const cellules: Noeud[] = [];
      let gauche = -1;
      r.colonnes.forEach((c, i) => {
        const droite = c.droite ? rang(c.droite) : gauche + 1;
        const étendue = Math.max(1, droite - gauche);
        const début = gauche + 1;
        gauche = droite;
        const dernière = cellules[cellules.length - 1];
        if (c.fusionH === 'suite' && dernière?.attrs) {
          dernière.attrs.colspan = Number(dernière.attrs.colspan) + étendue;
          return;
        }
        if (c.fusionV === 'suite' && ouvertes.get(début)) {
          const ouverte = ouvertes.get(début)!;
          ouverte.attrs!.rowspan = Number(ouverte.attrs!.rowspan) + 1;
          return;
        }
        const contenu = regrouper(assemblerListes(r.cellules[i] ?? []));
        const largeurs = Array.from({ length: étendue }, (_, k) => Math.round((limites[début + k] - (limites[début + k - 1] ?? r.gauche)) / 15));
        const fond = c.fond ? couleurs[c.fond] : null;
        const cellule: Noeud = { type: r.entête ? 'tableHeader' : 'tableCell', attrs: { colspan: étendue, rowspan: 1, ...(largeurs.every((l) => l > 5) ? { colwidth: largeurs } : {}), ...(fond && fond !== '#ffffff' && !(r.entête && fond === '#f2f2f2') ? { fond } : {}), ...(c.vertical ? { vertical: c.vertical } : {}) }, content: contenu.length ? contenu : [{ type: 'paragraph' }] };
        if (c.fusionV === 'début') ouvertes.set(début, cellule);
        else ouvertes.delete(début);
        cellules.push(cellule);
      });
      if (cellules.length) lignes.push({ type: 'tableRow', content: cellules });
    }
    const cases = rangées.flatMap((r) => r.colonnes);
    const avec = (motif: RegExp) => cases.filter((c) => motif.test(c.traits ?? '')).length;
    const bordures = !avec(/./) ? 'aucune' : !avec(/[lr]/) ? 'lignes' : avec(/[tb]/) * 2 < cases.length ? 'exterieures' : null;
    rangées = [];
    poserSaut();
    if (lignes.length) éléments.push({ kind: 'bloc', noeuds: [{ type: 'table', ...(bordures ? { attrs: { bordures } } : {}), content: lignes }] });
  }
  const finirImage = () => {
    if (!image) return;
    const { mime, hexa } = image;
    const l = (image.l * image.ex) / 100;
    const h = (image.h * image.ey) / 100;
    let o = image.octets;
    if (!o) {
      const net = hexa.replace(/[^0-9a-fA-F]/g, '');
      o = new Uint8Array(net.length >> 1);
      for (let i = 0; i < o.length; i++) o[i] = parseInt(net.substr(i * 2, 2), 16);
    }
    image = null;
    const src = mime === 'dessin' ? dessinWindows(o) : mime && o.length ? bytesToDataUrl(o, mime) : null;
    if (!src) {
      perdues++;
      return;
    }
    ligne.push({ type: 'image', attrs: { src, alt: '', ...(l ? { width: Math.round(l / 15) } : {}), ...(h ? { height: Math.round(h / 15) } : {}) } });
  };

  const fermer = () => {
    vider();
    const quittée = état.destination;
    const suivante = pile[pile.length - 1];
    if (quittée === 'fonttbl' && texteDeTable.trim()) {
      polices.set(numéro, { nom: texteDeTable.replace(/;.*$/, '').trim(), encodage: ENCODAGES[charset] ?? encodage });
      texteDeTable = '';
    } else if (quittée === 'stylesheet' && texteDeTable.trim()) {
      const nom = texteDeTable.replace(/;.*$/s, '').trim();
      const id = styleConnu(nom) ?? (état.par.niveauTitre ? `titre${état.par.niveauTitre}` : undefined);
      styles.set(numéro, { nom, id, car: { ...état.car }, par: { ...état.par } });
      texteDeTable = '';
      numéro = 0;
    } else if (quittée === 'revtbl' && texteDeTable.trim()) {
      auteurs.push(texteDeTable.replace(/;.*$/, '').trim());
      texteDeTable = '';
    } else if (quittée === 'footnote' && suivante?.destination !== 'footnote') {
      if (note.trim()) ligne.push({ type: 'note', attrs: { texte: note.trim() } });
      note = '';
    } else if ((quittée === 'header' || quittée === 'footer') && suivante?.destination !== quittée) {
      const b: Bande = bandeVide();
      const morceaux = bande.replace(/\n+$/, '').split('\t').map((m) => m.trim());
      if (bandeAlignée === 'center') b.centre = morceaux.join(' ').trim();
      else if (bandeAlignée === 'right') b.droite = morceaux.join(' ').trim();
      else [b.gauche, b.centre, b.droite] = [morceaux[0] ?? '', morceaux[1] ?? '', morceaux.slice(2).join(' ')];
      page[quittée === 'header' ? 'entete' : 'pied'] = b;
      bande = '';
      bandeAlignée = undefined;
    } else if (quittée === 'pict' && suivante?.destination !== 'pict') finirImage();
    else if (quittée === 'fldinst' && suivante?.destination !== 'fldinst') {
      const href = /HYPERLINK\s+(?:\\[a-z]\s+)*"([^"]+)"/i.exec(instruction)?.[1] ?? /HYPERLINK\s+(\S+)/i.exec(instruction)?.[1];
      const cadre = pileDeLien[pileDeLien.length - 1];
      const interne = /\\l\s+"([^"]+)"/i.exec(instruction)?.[1];
      if (cadre && interne && adresseSûre(`#${interne}`)) { cadre.href = `#${interne}`; visés.add(interne); }
      else if (cadre && adresseSûre(href)) cadre.href = href;
      const champ = [[/^\s*PAGE\b/, '{page}'], [/^\s*(NUM|SECTION)PAGES\b/, '{pages}'], [/^\s*\w*DATE\b/, '{date}'], [/^\s*TIME\b/, '{heure}'], [/^\s*(TITLE|FILENAME)\b/, '{titre}']].find(([m]) => (m as RegExp).test(instruction))?.[1] as string | undefined;
      if (champ && (suivante?.destination === 'header' || suivante?.destination === 'footer')) {
        bande += champ;
        champRemplacé = pile.length - 1;
      }
      if (/^\s*TOC\b/.test(instruction) && !sommaire) sommaire = { profondeur: pile.length - 1, niveaux: Number(/"\d-(\d)"/.exec(instruction)?.[1]) || 3, genre: /\\[ca]\s+"([^"]{1,40})"/.exec(instruction)?.[1].replace(/_/g, ' ') };
      instruction = '';
    } else if (quittée === 'leveltext') {
      const dernier = listeCourante.niveaux[listeCourante.niveaux.length - 1];
      if (dernier?.type === 'puces') dernier.puce = formeDePuce(texteDeTable.replace(/^[\0-\x09]|;.*$/g, ''));
      texteDeTable = '';
    } else if (quittée === 'list' && suivante?.destination !== 'list') listes.set(listeCourante.id, listeCourante.niveaux);
    if (suivante) état = pile.pop()!;
    if (champRemplacé >= 0 && pile.length <= champRemplacé - 1) champRemplacé = -1;
    if (sommaire && pile.length < sommaire.profondeur) {
      éléments.push({ kind: 'bloc', noeuds: [{ type: 'sommaire', attrs: { titre: reprendreTitreDeSommaire(éléments), niveaux: Math.min(6, sommaire.niveaux), ...(sommaire.genre ? { genre: sommaire.genre } : {}) } }] });
      sommaire = null;
      aprèsSommaire = true;
      ligne = [];
    }
    while (pileDeLien.length && pileDeLien[pileDeLien.length - 1].profondeur > pile.length) pileDeLien.pop();
  };

  const ordre = (mot: string, n: number | null, étoile: boolean) => {
    if (SYMBOLES[mot] !== undefined && état.destination === 'corps') {
      vider();
      return écrire(SYMBOLES[mot]);
    }
    if (mot !== 'u' && mot !== "'") vider();
    const oui = n !== 0;
    if (IGNORÉS.has(mot) && mot !== 'listoverridetable') {
      état.destination = 'ignoré';
      return;
    }
    if (état.destination === 'ignoré') return;
    if (mot === 'footnote' || mot === 'revtbl' || /^(header|footer)r?$/.test(mot)) {
      état.destination = mot.replace(/^(header|footer)r$/, '$1');
      return;
    }
    if (état.destination === 'footnote' || état.destination === 'header' || état.destination === 'footer') {
      const enNote = état.destination === 'footnote';
      const t = mot === 'tab' ? '\t' : mot === 'par' || mot === 'line' ? '\n' : mot === 'chpgn' ? '{page}' : SYMBOLES[mot];
      if (t !== undefined && (enNote || champRemplacé < 0)) écrire(enNote || t !== '\n' ? t : ' ');
      if (mot === 'qc') bandeAlignée = 'center';
      if (mot === 'qr') bandeAlignée = 'right';
      if (mot === 'field') pileDeLien.push({ profondeur: pile.length, href: null });
      if (mot === 'fldinst') { état.destination = 'fldinst'; instruction = ''; }
      if (mot === 'fldrslt' && champRemplacé >= 0) état.destination = 'ignoré';
      if (mot !== 'u' && mot !== 'uc') return;
    }
    switch (mot) {
      case 'paperw': case 'paperh': case 'margl': case 'margr': case 'margt': case 'margb': {
        const v = ((n ?? 0) * 25.4) / 1440;
        pageLue = true;
        if (mot === 'paperw') page.largeur = v;
        else if (mot === 'paperh') page.hauteur = v;
        else page.marges[({ margl: 'gauche', margr: 'droite', margt: 'haut', margb: 'bas' } as const)[mot]] = v;
        return;
      }
      case 'titlepg': page.premiereDifferente = true; return;
      case 'pgnstart': page.premierNumero = n ?? 1; return;
      case 'revisions': suivi = true; return;
      case 'ansicpg': encodage = PAGES_DE_CODE[n ?? 1252] ?? `windows-${n}`; return;
      case 'mac': encodage = 'macintosh'; return;
      case 'deff': policeParDéfaut = n ?? 0; return;
      case 'uc': état.uc = n ?? 1; return;
      case 'u':
        vider();
        n = n! < 0 ? n! + 65536 : n!;
        écrire(n >= 0xf020 && n <= 0xf0ff && état.destination === 'corps' ? symbole(polices.get(état.car.police ?? policeParDéfaut)?.nom, n) : String.fromCharCode(n));
        àSauter = état.uc;
        return;
      case 'fonttbl': case 'stylesheet': case 'colortbl':
        état.destination = mot;
        texteDeTable = '';
        return;
      case 'listtable': état.destination = 'listtable'; return;
      case 'listoverridetable': état.destination = 'surcharges'; return;
      case 'list': état.destination = 'list'; listeCourante = { id: 0, niveaux: [] }; return;
      case 'listid': if (état.destination === 'surcharges') surcharge = n ?? 0; else listeCourante.id = n ?? 0; return;
      case 'levelnfc': case 'levelnfcn':
        if (mot === 'levelnfc') listeCourante.niveaux.push(n === 23 || n === 255 ? { type: 'puces' } : { type: 'numérotée', format: n ?? 0 });
        return;
      case 'levelstartat': if (listeCourante.niveaux.length) listeCourante.niveaux[listeCourante.niveaux.length - 1].début = n ?? 1; return;
      case 'leveltext': état.destination = 'leveltext'; texteDeTable = ''; return;
      case 'levelnumbers': case 'listname': case 'liststylename': case 'listtext': état.destination = 'ignoré'; return;
      case 'ls': if (état.destination === 'surcharges') versListe.set(n ?? 0, surcharge); else état.par.liste = n ?? 0; return;
      case 'ilvl': état.par.niveau = Math.min(8, n ?? 0); return;
      case 'field': pileDeLien.push({ profondeur: pile.length, href: null }); return;
      case 'fldinst': état.destination = 'fldinst'; instruction = ''; return;
      case 'fldrslt': état.destination = 'corps'; return;
      case 'shppict': return;
      case 'bkmkstart': état.destination = 'bkmkstart'; repères.push(''); return;
      case 'pict': état.destination = 'pict'; image = { mime: null, hexa: '', octets: null, l: 0, h: 0, ex: 100, ey: 100 }; return;
    }
    if (état.destination === 'fonttbl') {
      if (mot === 'f') numéro = n ?? 0;
      else if (mot === 'fcharset') charset = n ?? 0;
      return;
    }
    if (état.destination === 'colortbl') {
      const i = ['red', 'green', 'blue'].indexOf(mot);
      if (i >= 0) { rvb[i] = n ?? 0; auto = false; }
      return;
    }
    if (état.destination === 'stylesheet') {
      if (étoile || mot === 'cs' || mot === 'ts' || mot === 'ds') {
        état.destination = 'ignoré'; // les styles de caractères et de tableaux : leur effet est répété dans le texte
        return;
      }
      if (mot === 's') { numéro = n ?? 0; return; }
      if (mot === 'par' || mot === 'cell' || mot === 'row') return;
    }
    if (état.destination === 'pict' && image) {
      if (mot === 'pngblip') image.mime = 'image/png';
      else if (mot === 'jpegblip') image.mime = 'image/jpeg';
      else if (mot === 'emfblip' || mot === 'wmetafile') image.mime = 'dessin';
      else if (mot === 'picwgoal') image.l = n ?? 0;
      else if (mot === 'pichgoal') image.h = n ?? 0;
      else if (mot === 'picscalex') image.ex = n || 100;
      else if (mot === 'picscaley') image.ey = n || 100;
      return;
    }
    if (étoile) {
      état.destination = 'ignoré'; // un groupe facultatif inconnu
      return;
    }
    if (état.destination !== 'corps' && état.destination !== 'stylesheet') return;
    const c = état.car;
    const p = état.par;
    switch (mot) {
      case 'plain': état.car = {}; break;
      case 'b': c.b = oui; break;
      case 'i': c.i = oui; break;
      case 'ul': case 'uld': case 'uldb': case 'ulw': case 'ulwave': case 'ulth': case 'uldash': case 'uldashd': c.u = oui; c.forme = oui ? ({ uld: 'dotted', uldb: 'double', ulwave: 'wavy', uldash: 'dashed', uldashd: 'dashed' } as Record<string, string>)[mot] : undefined; break;
      case 'ulnone': c.u = false; break;
      case 'strike': case 'striked': c.s = oui; break;
      case 'super': c.v = oui ? 'superscript' : undefined; break;
      case 'sub': c.v = oui ? 'subscript' : undefined; break;
      case 'nosupersub': c.v = undefined; break;
      // LibreOffice écrit les exposants et les indices en décalant la ligne, avec un texte plus petit.
      case 'up': c.v = n ? 'superscript' : undefined; break;
      case 'dn': c.v = n ? 'subscript' : undefined; break;
      case 'v': c.caché = oui; break;
      case 'deleted': c.révision = oui ? 'suppression' : undefined; break;
      case 'revised': c.révision = oui ? 'insertion' : undefined; break;
      case 'revauth': case 'revauthdel': c.auteur = n ?? 0; break;
      case 'caps': c.casse = oui ? 'majuscules' : undefined; break;
      case 'scaps': c.casse = oui ? 'petites-capitales' : undefined; break;
      case 'expndtw': c.espacement = n ? n / 20 : undefined; break;
      case 'li': case 'lin': p.li = n ?? 0; break;
      case 'ri': case 'rin': p.ri = n ?? 0; break;
      case 'fi': p.fi = n ?? 0; break;
      case 'sb': p.sb = n ?? 0; break;
      case 'sa': p.sa = n ?? 0; break;
      case 'cbpat': p.fond = n ?? 0; break;
      case 'brdrt': case 'brdrb': case 'brdrl': case 'brdrr': côté = `p${mot[4]}`; break;
      case 'box': côté = 'ptblr'; break;
      case 'clbrdrt': case 'clbrdrb': case 'clbrdrl': case 'clbrdrr': côté = `c${mot[6]}`; break;
      case 'trbrdrt': case 'trbrdrb': case 'trbrdrl': case 'trbrdrr': case 'trbrdrh': case 'trbrdrv': côté = ''; break;
      case 'brdrs': case 'brdrdb': case 'brdrdot': case 'brdrdash': case 'brdrth': case 'brdrhair':
        if (côté[0] === 'p') p.côtés = (p.côtés ?? '') + côté.slice(1);
        else if (côté[0] === 'c') colonne.traits = (colonne.traits ?? '') + côté.slice(1);
        break;
      case 'clcbpat': colonne.fond = n ?? 0; break;
      case 'clvertalc': colonne.vertical = 'middle'; break;
      case 'clvertalb': colonne.vertical = 'bottom'; break;
      case 'trhdr': enTête = true; break;
      case 'trleft': gaucheDeRangée = n ?? 0; break;
      case 'sectd': section.colonnes = 1; section.filet = false; break;
      case 'cols': section.colonnes = n ?? 1; break;
      case 'linebetcol': section.filet = true; break;
      case 'sbknone': case 'sbkcol': nouvellePage = false; break;
      case 'fs': c.taille = n ?? 24; if (tailleParDéfaut === undefined && état.destination === 'corps') tailleParDéfaut = c.taille; break;
      case 'f': c.police = n ?? 0; break;
      case 'cf': c.couleur = n ?? 0; break;
      case 'highlight': case 'cb': case 'chcbpat': c.fond = n ?? 0; break;
      case 'pard': état.par = {}; break;
      case 's': p.style = n ?? 0; break;
      case 'outlinelevel': p.niveauTitre = (n ?? 9) < 6 ? (n ?? 0) + 1 : undefined; break;
      case 'ql': p.alignement = undefined; break;
      case 'qc': p.alignement = 'center'; break;
      case 'qr': p.alignement = 'right'; break;
      case 'qj': p.alignement = 'justify'; break;
      case 'sl': p.interligne = n && n > 0 && n !== 240 ? Math.round((n / 240) * 100) / 100 : undefined; p.séparateur = n === -20; break;
      case 'slmult': if (n !== 1) p.interligne = undefined; break;
      case 'intbl': p.dansTableau = true; break;
      case 'par': finirParagraphe(); break;
      case 'sect': finirSection(); nouvellePage = true; break;
      case 'line': ligne.push({ type: 'hardBreak' }); break;
      case 'page':
        if (ligne.length) finirParagraphe();
        finirTableau();
        éléments.push({ kind: 'bloc', noeuds: [{ type: 'pageBreak' }] });
        break;
      case 'pagebb': finirTableau(); éléments.push({ kind: 'bloc', noeuds: [{ type: 'pageBreak' }] }); break;
      case 'trowd': colonnes = []; colonne = { droite: 0 }; enTête = false; gaucheDeRangée = 0; côté = ''; break;
      case 'clmgf': colonne.fusionH = 'début'; break;
      case 'clmrg': colonne.fusionH = 'suite'; break;
      case 'clvmgf': colonne.fusionV = 'début'; break;
      case 'clvmrg': colonne.fusionV = 'suite'; break;
      case 'cellx': colonne.droite = n ?? 0; colonnes.push(colonne); colonne = { droite: 0 }; break;
      case 'cell': finirCellule(); break;
      case 'row':
        rangées.push({ cellules: cellulesDeLigne, colonnes: colonnes.length ? colonnes : cellulesDeLigne.map((_, i) => ({ droite: (i + 1) * 1000 })), entête: enTête, gauche: gaucheDeRangée });
        cellulesDeLigne = [];
        blocsDeCellule = [];
        break;
    }
  };

  let i = 0;
  let étoile = false;
  while (i < source.length) {
    const c = source[i];
    if (c === '{') {
      vider();
      pile.push(état);
      état = { car: { ...état.car }, par: { ...état.par }, destination: état.destination, uc: état.uc };
      àSauter = 0;
      i++;
    } else if (c === '}') {
      fermer();
      àSauter = 0;
      i++;
    } else if (c === '\\') {
      const suivant = source[i + 1];
      if (suivant === "'") {
        const octet = parseInt(source.substr(i + 2, 2), 16);
        i += 4;
        if (àSauter > 0) àSauter--;
        else if (Number.isFinite(octet)) attente.push(octet);
      } else if (/[a-zA-Z]/.test(suivant ?? '')) {
        const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(source.slice(i, i + 60))!;
        i += m[0].length;
        const n = m[2] === undefined ? null : Number(m[2]);
        if (m[1] === 'bin' && n !== null) {
          const enCours = image as { octets: Uint8Array | null } | null;
          if (enCours && état.destination === 'pict') enCours.octets = octets.slice(i, i + n);
          i += n;
        } else {
          ordre(m[1], n, étoile);
        }
        étoile = false;
      } else {
        i += 2;
        if (suivant === '*') étoile = true;
        else if (suivant === '\\' || suivant === '{' || suivant === '}') {
          if (àSauter > 0) àSauter--;
          else attente.push(suivant.charCodeAt(0));
        } else if (suivant === '\n' || suivant === '\r') ordre('par', null, false);
        else if (suivant && SYMBOLES[suivant]) ordre(suivant, null, false);
      }
    } else if (c === '\r' || c === '\n') i++;
    else {
      if (état.destination === 'colortbl' && c === ';') {
        couleurs.push(auto ? null : `#${rvb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`);
        rvb = [0, 0, 0];
        auto = true;
      } else if (état.destination === 'fonttbl' && c === ';') {
        // Certaines tables écrivent toutes les polices dans un seul groupe, séparées par des points-virgules.
        vider();
        if (texteDeTable.trim()) polices.set(numéro, { nom: texteDeTable.trim(), encodage: ENCODAGES[charset] ?? encodage });
        texteDeTable = '';
      } else if (àSauter > 0) àSauter--;
      else if (état.destination !== 'ignoré') attente.push(c.charCodeAt(0) & 0xff);
      i++;
    }
  }
  vider();
  finirSection();
  for (const { noeud, noms } of posés) {
    const nom = noms.find((x) => visés.has(x));
    if (nom && (noeud.type === 'paragraph' || noeud.type === 'heading')) noeud.attrs = { ...noeud.attrs, ancre: nom };
  }
  const warnings = imagesIgnorées(perdues);
  const doc = enDocument(regrouper(assemblerListes(éléments)));
  const enregistrés: StylesDuDocument = {};
  for (const s of [normal(), ...styles.values()]) if (s.id && !enregistrés[s.id]) enregistrés[s.id] = styleDe(texteDe(s.car), placementDe(s.par));
  doc.attrs = { ...(pageLue ? { page: nettoyerPage(page) } : {}), styles: enregistrés, ...(suivi ? { suivi: true } : {}) };
  return { doc, warnings };
}
