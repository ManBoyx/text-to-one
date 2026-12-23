import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { TYPES_DE_GRAPHIQUE } from '../../shared/graphiques';
import { adresseMédiaValide, extDeMédia, genreDeAdresse, mimeDeMédiaParExt } from '../../shared/media';
import type { Bande } from '../../shared/mise-en-page';
import { FormatError } from '../errors';
import { bytesToDataUrl, dataUrlToBytes, extForMime, mimeForExt } from '../images';
import {
  MAX_COLS, MAX_MEDIA, MAX_ROWS, TRAITS, address, emptySheet, impressionParDéfaut, lireZone, lireZones, nomLibre, parseAddress, écrireZone,
  type Bord, type Contenu, type FeuilleDoc, type Filtre, type GraphiqueDeFeuille, type Impression, type InfosDeColonne, type InfosDeLigne, type MediaCell, type Nom, type Objet, type RègleDeFormat, type SheetDoc, type Style, type Validation,
} from './model';
import { codeAncien, interpréter } from './nombres';

export const TTS_FORMAT_VERSION = 2;
const INVALIDE = "Ce fichier n'est pas un classeur Text to One valide.";
const TAILLE_MAX_FICHIER = 200 * 1024 * 1024;
const COULEUR = /^#[0-9a-fA-F]{6}$/;

type Brut = Record<string, unknown>;
const objet = (v: unknown): Brut => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Brut) : {});
const liste = (v: unknown, max = 5000): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const texte = (v: unknown, max = 32767): string | undefined => (typeof v === 'string' && v !== '' ? v.slice(0, max) : undefined);
const nombre = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined);
const parmi = <T extends string>(v: unknown, choix: readonly T[]): T | undefined => (choix.includes(v as T) ? (v as T) : undefined);
const couleur = (v: unknown): string | undefined => (typeof v === 'string' && COULEUR.test(v) ? v : undefined);
/** Retire les champs indéfinis. */
const net = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const imageValide = (v: unknown): string | undefined => (typeof v === 'string' && /^(data:image\/(png|jpeg|gif|webp|bmp|svg\+xml)[;,]|images\/)/.test(v) ? v : undefined);

export function nettoyerStyle(brut: unknown): Style {
  const s = objet(brut);
  const g: Record<string, Bord> = {};
  for (const [k, b] of Object.entries(objet(s.g))) {
    const t = parmi(objet(b).t, TRAITS);
    if (['h', 'd', 'b', 'g'].includes(k) && t) g[k] = net({ t, c: couleur(objet(b).c) });
  }
  return net<Style>({
    b: s.b === true || undefined, i: s.i === true || undefined, u: parmi(s.u, ['simple', 'double'] as const), s: s.s === true || undefined, p: texte(s.p, 100), t: nombre(s.t, 1, 400), c: couleur(s.c), f: couleur(s.f),
    a: parmi(s.a, ['left', 'center', 'right', 'justify'] as const), v: parmi(s.v, ['top', 'middle'] as const), w: s.w === true || undefined, r: nombre(s.r, -90, 90) || undefined, d: nombre(s.d, 0, 50) || undefined, n: texte(s.n, 255),
    g: Object.keys(g).length ? g : undefined,
  });
}

function table<V>(brut: unknown, lire: (v: unknown) => V | undefined): Record<string, V> | undefined {
  const o: Record<string, V> = {};
  let plein = false;
  for (const [adresse, valeur] of Object.entries(objet(brut))) {
    const a = parseAddress(adresse);
    const v = a && lire(valeur);
    if (!a || v === undefined || v === null) continue;
    o[address(a.r, a.c)] = v as V;
    plein = true;
  }
  return plein ? o : undefined;
}
const contenu = (v: unknown): Contenu | undefined => (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) ? v : texte(v));
const zones = (v: unknown): string | undefined => (typeof v === 'string' ? lireZones(v).slice(0, 500).map(écrireZone).join(' ') || undefined : undefined);

const TYPES_DE_RÈGLE: readonly RègleDeFormat['type'][] = ['valeur', 'texte', 'doublons', 'uniques', 'rang', 'moyenne', 'formule', 'vide', 'nonvide', 'date', 'echelle', 'barres', 'icones'];
const COMPARAISONS = ['>', '<', '>=', '<=', '=', '<>', 'entre', 'horsde'] as const;
const OPÉRATEURS = [...COMPARAISONS, 'contient', 'sans', 'debut', 'fin', 'haut', 'bas', 'dessus', 'dessous', 'aujourdhui', 'hier', 'demain', 'semaine', 'mois'] as const;

function règle(brut: unknown): RègleDeFormat[] {
  const g = objet(brut);
  const [zone, type] = [zones(g.zone), parmi(g.type, TYPES_DE_RÈGLE)];
  if (!zone || !type) return [];
  const bornes = liste(g.bornes, 5).flatMap((b) => { const x = objet(b); const t = parmi(x.t, ['min', 'max', 'num', 'pct', 'centile'] as const); return t ? [net({ t, v: nombre(x.v, -1e300, 1e300), c: couleur(x.c) })] : []; });
  return [net<RègleDeFormat>({ zone, type, op: parmi(g.op, OPÉRATEURS), a: texte(g.a, 8192), b: texte(g.b, 8192), n: nombre(g.n, 1, 1e6), pct: g.pct === true || undefined, style: g.style ? nettoyerStyle(g.style) : undefined, bornes: bornes.length ? bornes : undefined, couleur: couleur(g.couleur), jeu: parmi(g.jeu, ['fleches', 'feux', 'signes', 'etoiles'] as const), stop: g.stop === true || undefined })];
}
function validation(brut: unknown): Validation[] {
  const v = objet(brut);
  const [zone, type] = [zones(v.zone), parmi(v.type, ['liste', 'nombre', 'entier', 'date', 'texte', 'formule', 'case'] as const)];
  return zone && type ? [net<Validation>({ zone, type, op: parmi(v.op, COMPARAISONS), a: texte(v.a, 8192), b: texte(v.b, 8192), aide: texte(v.aide, 500), erreur: texte(v.erreur, 500), souple: v.souple === true || undefined })] : [];
}
function filtre(brut: unknown): Filtre | undefined {
  const f = objet(brut);
  const z = typeof f.zone === 'string' ? lireZone(f.zone) : null;
  if (!z) return undefined;
  const colonnes: Filtre['colonnes'] = {};
  for (const [k, v] of Object.entries(objet(f.colonnes))) {
    if (!/^\d+$/.test(k) || Number(k) > z.c2 - z.c1) continue;
    const x = objet(v);
    const op = parmi(objet(x.cond).op, [...COMPARAISONS, 'contient', 'sans', 'debut', 'fin', 'vide', 'nonvide'] as const);
    const n = net({ valeurs: Array.isArray(x.valeurs) ? x.valeurs.filter((t): t is string => typeof t === 'string') : undefined, cond: op ? net({ op, a: texte(objet(x.cond).a, 500), b: texte(objet(x.cond).b, 500) }) : undefined });
    if (Object.keys(n).length) colonnes[k] = n;
  }
  return { zone: écrireZone(z), colonnes };
}
export function nettoyerGraphiqueDeFeuille(brut: unknown): GraphiqueDeFeuille | undefined {
  const g = objet(brut);
  const type = TYPES_DE_GRAPHIQUE.find(([t]) => t === g.type)?.[0];
  const series = liste(g.series, 60).flatMap((s) => { const x = objet(s); const valeurs = texte(x.valeurs, 2000); return valeurs ? [net({ nom: texte(x.nom, 500), valeurs, x: texte(x.x, 2000), couleur: couleur(x.couleur) })] : []; });
  if (!type) return undefined;
  return net<GraphiqueDeFeuille>({
    type, series, titre: texte(g.titre, 300), categories: texte(g.categories, 2000), legende: parmi(g.legende, ['aucune', 'bas', 'droite', 'haut'] as const), etiquettes: g.etiquettes === true || undefined, titreX: texte(g.titreX, 200), titreY: texte(g.titreY, 200),
    sansGrille: g.sansGrille === true || undefined, min: nombre(g.min, -1e300, 1e300), max: nombre(g.max, -1e300, 1e300),
  });
}
function objetPosé(brut: unknown, i: number): Objet[] {
  const o = objet(brut);
  const base = { id: texte(o.id, 40) ?? `objet${i}`, r: Math.floor(nombre(o.r, 0, MAX_ROWS - 1) ?? 0), c: Math.floor(nombre(o.c, 0, MAX_COLS - 1) ?? 0), dx: nombre(o.dx, 0, 5000) ?? 0, dy: nombre(o.dy, 0, 5000) ?? 0, l: nombre(o.l, 8, 10000) ?? 300, h: nombre(o.h, 8, 10000) ?? 200 };
  const [image, graphique] = [imageValide(o.image), o.graphique ? nettoyerGraphiqueDeFeuille(o.graphique) : undefined];
  if (!image && !graphique && typeof o.texte !== 'string') return [];
  return [net<Objet>({ ...base, image, graphique, texte: image || graphique ? undefined : String(o.texte).slice(0, 20000), alt: texte(o.alt, 500), fond: couleur(o.fond), bord: couleur(o.bord) })];
}
function impression(brut: unknown): Impression | undefined {
  if (!brut || typeof brut !== 'object') return undefined;
  const [p, d] = [objet(brut), impressionParDéfaut()];
  const marge = (k: keyof Impression['marges']) => nombre(objet(p.marges)[k], 0, 100) ?? d.marges[k];
  const bande = (b: unknown): Bande => ({ gauche: texte(objet(b).gauche, 500) ?? '', centre: texte(objet(b).centre, 500) ?? '', droite: texte(objet(b).droite, 500) ?? '' });
  const repeter = typeof p.repeter === 'string' && /^\d+:\d+$/.test(p.repeter) ? p.repeter : undefined;
  return net<Impression>({
    papier: texte(p.papier, 20) ?? d.papier, paysage: p.paysage === true, marges: { haut: marge('haut'), droite: marge('droite'), bas: marge('bas'), gauche: marge('gauche') }, ajuster: p.ajuster === null ? null : (parmi(p.ajuster, ['largeur', 'page'] as const) ?? 'largeur'),
    echelle: nombre(p.echelle, 10, 400) ?? 100, quadrillage: p.quadrillage === true, entetes: p.entetes === true, centrer: p.centrer === true, zone: zones(p.zone), repeter, entete: bande(p.entete), pied: bande(p.pied),
  });
}
function média(brut: unknown): MediaCell | undefined {
  const m = objet(brut);
  if (typeof m.src !== 'string' || !(m.src.startsWith('media/') || adresseMédiaValide(m.src))) return undefined;
  const kind = parmi(m.kind, ['video', 'audio'] as const) ?? (m.src.startsWith('data:') ? genreDeAdresse(m.src) : /\.(mp4|m4v|webm|ogv)$/i.test(m.src) ? 'video' : 'audio');
  return { kind, title: texte(m.title, 200) ?? '', src: m.src };
}

function feuille(brut: unknown, nom: string, styles: number): FeuilleDoc {
  const f = objet(brut);
  const rang = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) > 0 && (v as number) < styles ? (v as number) : undefined);
  const infos = <V extends object>(source: unknown, max: number, lire: (x: Brut) => V): Record<string, V> | undefined => {
    const o = Object.entries(objet(source)).flatMap(([k, v]) => { const x = net(lire(objet(v))); return /^\d+$/.test(k) && Number(k) < max && Object.keys(x).length ? [[k, x] as const] : []; });
    return o.length ? Object.fromEntries(o) : undefined;
  };
  const tableau = <V,>(l: V[]): V[] | undefined => (l.length ? l : undefined);
  const figer = objet(f.figer);
  const [fl, fc] = [Math.floor(nombre(figer.l, 0, 1000) ?? 0), Math.floor(nombre(figer.c, 0, 200) ?? 0)];
  const media = table(f.media, média);
  return net<FeuilleDoc>({
    nom,
    cellules: table(f.cellules, contenu) ?? {},
    formats: table(f.formats, rang),
    resultats: table(f.resultats, contenu),
    colonnes: infos<InfosDeColonne>(f.colonnes, MAX_COLS, (x) => ({ l: nombre(x.l, 8, 1500), s: rang(x.s), m: x.m === true || undefined })),
    lignes: infos<InfosDeLigne>(f.lignes, MAX_ROWS, (x) => ({ h: nombre(x.h, 4, 1000), s: rang(x.s), m: x.m === true || undefined, f: x.f === true || undefined })),
    fusions: tableau(liste(f.fusions, 100000).flatMap((z) => { const x = typeof z === 'string' ? lireZone(z) : null; return x && (x.r1 !== x.r2 || x.c1 !== x.c2) ? [écrireZone(x)] : []; })),
    figer: fl || fc ? { l: fl, c: fc } : undefined,
    largeurDefaut: nombre(f.largeurDefaut, 8, 1500),
    hauteurDefaut: nombre(f.hauteurDefaut, 4, 1000),
    sansQuadrillage: f.sansQuadrillage === true || undefined,
    couleur: couleur(f.couleur),
    cachee: f.cachee === true || undefined,
    zoom: nombre(f.zoom, 25, 400),
    filtre: filtre(f.filtre),
    regles: tableau(liste(f.regles).flatMap(règle)),
    validations: tableau(liste(f.validations).flatMap(validation)),
    notes: table(f.notes, (v) => { const t = texte(objet(v).texte, 20000); return t ? { auteur: texte(objet(v).auteur, 100) ?? '', texte: t } : undefined; }),
    liens: table(f.liens, (v) => { const t = texte(v, 2000); return t && !/^\s*(javascript|data|vbscript):/i.test(t) ? t : undefined; }),
    objets: tableau(liste(f.objets, 500).flatMap(objetPosé)),
    media: media && Object.fromEntries(Object.entries(media).slice(0, MAX_MEDIA)),
    impression: impression(f.impression),
  });
}

/** Un classeur enregistré avant la version 2 : une seule feuille, des saisies en texte, cinq formats de nombre. */
function convertirAncien(o: Brut): Brut {
  const styles: Style[] = [{}];
  const formats: Record<string, number> = {};
  const cellules: Record<string, Contenu> = {};
  const parAdresse = new Map<string, Brut>(Object.entries(objet(o.styles)).map(([a, s]) => { const { n, ...reste } = objet(s); return [a.toUpperCase(), { ...reste, n: codeAncien(n) }]; }));
  for (const [adresse, brut] of Object.entries(objet(o.cells))) {
    if (typeof brut !== 'string') continue;
    const { valeur, format } = interpréter(brut);
    if (valeur === null) continue;
    cellules[adresse] = valeur;
    if (format && !parAdresse.get(adresse.toUpperCase())?.n) parAdresse.set(adresse.toUpperCase(), { ...parAdresse.get(adresse.toUpperCase()), n: format });
  }
  for (const [a, s] of parAdresse) formats[a] = styles.push(nettoyerStyle(s)) - 1;
  const colonnes = Object.fromEntries(Object.entries(objet(o.colWidths)).map(([c, l]) => [c, { l }]));
  return { styles, feuilles: [{ nom: 'Feuille 1', cellules, formats, colonnes, media: o.media }], active: 0 };
}

/** Ne garde d'un classeur que ce qui est valide : un fichier abîmé ou malveillant ne doit rien casser. */
export function nettoyerClasseur(brut: unknown): SheetDoc {
  let o = objet(brut);
  if (o.cells && !o.feuilles) o = convertirAncien(o);
  const styles = [{}, ...liste(o.styles, 65000).slice(1).map(nettoyerStyle)];
  const noms: string[] = [];
  const feuilles = liste(o.feuilles, 500).map((f) => {
    const nom = nomLibre(texte(objet(f).nom, 100) ?? 'Feuille 1', noms);
    noms.push(nom);
    return feuille(f, nom, styles.length);
  });
  if (!feuilles.length) return emptySheet();
  if (feuilles.every((f) => f.cachee)) delete feuilles[0].cachee;
  const nommées = liste(o.noms).flatMap((n): Nom[] => { const [nom, ref] = [texte(objet(n).nom, 200), texte(objet(n).ref, 8192)]; return nom && ref ? [{ nom, ref }] : []; });
  const [police, taille] = [texte(o.police, 100), nombre(o.taille, 1, 400)];
  return { ...(police ? { police } : {}), ...(taille ? { taille } : {}), styles, feuilles, active: Math.floor(nombre(o.active, 0, feuilles.length - 1) ?? 0), ...(nommées.length ? { noms: nommées } : {}) };
}

/** Écrit un classeur : archive zip avec manifest.json, sheet.json, et les images, sons et vidéos à part. */
export function packSheet(doc: SheetDoc): Uint8Array {
  const joints: Record<string, [Uint8Array, { level: 0 }]> = {};
  const connus = new Map<string, string>();
  const ranger = (adresse: string, dossier: string, ext: (mime: string) => string): string | null => {
    const connu = connus.get(adresse);
    if (connu) return connu;
    const décodé = dataUrlToBytes(adresse);
    if (!décodé) return null;
    const nom = `${dossier}/${connus.size + 1}.${ext(décodé.mime)}`;
    connus.set(adresse, nom);
    joints[nom] = [décodé.bytes, { level: 0 }]; // déjà compressé
    return nom;
  };
  const feuilles = doc.feuilles.map((f) => ({
    ...f,
    ...(f.media ? { media: Object.fromEntries(Object.entries(f.media).flatMap(([a, m]) => { const src = adresseMédiaValide(m.src) ? ranger(m.src, 'media', extDeMédia) : null; return src ? [[a, { ...m, src }]] : []; })) } : {}),
    ...(f.objets ? { objets: f.objets.map((x) => (x.image?.startsWith('data:') ? { ...x, image: ranger(x.image, 'images', extForMime) ?? x.image } : x)) } : {}),
  }));
  return zipSync({ 'manifest.json': strToU8(JSON.stringify({ format: 'text-to-one-sheet', version: TTS_FORMAT_VERSION })), 'sheet.json': strToU8(JSON.stringify({ ...doc, feuilles })), ...joints }, { level: 6 });
}

/** Relit un classeur ; lève une FormatError au message clair si le fichier est invalide. */
export function unpackSheet(octets: Uint8Array): SheetDoc {
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(octets, { filter: (f) => f.originalSize <= TAILLE_MAX_FICHIER });
  } catch {
    throw new FormatError(INVALIDE);
  }
  if (!fichiers['manifest.json'] || !fichiers['sheet.json']) throw new FormatError(INVALIDE);
  let manifeste: { format?: unknown; version?: unknown } | null;
  let brut: unknown;
  try {
    manifeste = JSON.parse(strFromU8(fichiers['manifest.json']));
    brut = JSON.parse(strFromU8(fichiers['sheet.json']));
  } catch {
    throw new FormatError(INVALIDE);
  }
  if (manifeste?.format !== 'text-to-one-sheet' || typeof manifeste.version !== 'number') throw new FormatError(INVALIDE);
  if (manifeste.version > TTS_FORMAT_VERSION) throw new FormatError("Ce classeur a été créé avec une version plus récente de Text to One. Mets le logiciel à jour pour l'ouvrir.");
  if (typeof brut !== 'object' || brut === null) throw new FormatError(INVALIDE);
  const doc = nettoyerClasseur(brut);
  // Images, sons et vidéos se lisent seulement dans l'archive ; celui dont le fichier manque est retiré.
  const lire = (chemin: string, mime: string | undefined): string | null => (fichiers[chemin] && mime ? bytesToDataUrl(fichiers[chemin], mime) : null);
  for (const f of doc.feuilles) {
    if (f.media) {
      f.media = Object.fromEntries(Object.entries(f.media).flatMap(([a, m]) => { const src = adresseMédiaValide(m.src) ? m.src : lire(m.src, mimeDeMédiaParExt(m.src.split('.').pop() ?? '')); return src ? [[a, { ...m, src }]] : []; }));
      if (!Object.keys(f.media).length) delete f.media;
    }
    if (f.objets) {
      f.objets = f.objets.flatMap((o) => { if (!o.image || o.image.startsWith('data:')) return [o]; const image = lire(o.image, mimeForExt(o.image.split('.').pop() ?? '')); return image ? [{ ...o, image }] : []; });
      if (!f.objets.length) delete f.objets;
    }
  }
  return doc;
}
