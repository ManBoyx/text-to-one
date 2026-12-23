import { strFromU8, strToU8, unzipSync, zipSync, inflateSync, deflateSync, type Zippable } from 'fflate';
import type { SaveKind } from '../shared/kinds';
import { FormatError } from './errors';
import { signature } from './signature';
import { analyserXml, attr, attrNombre, descendants, premier, échapper } from './xml';

/**
 * Les fichiers protégés par un mot de passe : ceux d'Office ([MS-OFFCRYPTO], « agile » et « standard ») et d'OpenDocument.
 * Le contenu est vraiment chiffré (AES) : sans le mot de passe, personne ne peut le relire.
 */

/** Les formats qu'on sait écrire protégés ; les nôtres empruntent l'enveloppe d'Office. */
export const PROTÉGEABLES: readonly SaveKind[] = ['tto', 'tts', 'ttp', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'];
const NON_PRIS_EN_CHARGE = 'Ce fichier est protégé d’une façon que Text to One ne connaît pas. Retire le mot de passe dans le logiciel d’origine, puis réessaie.';
const TOURS = 100_000;

type Octets = Uint8Array<ArrayBuffer>;
const suite = (...parties: Uint8Array[]): Octets => {
  const s = new Uint8Array(parties.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parties) { s.set(p, i); i += p.length; }
  return s;
};
const hasard = (n: number): Octets => crypto.getRandomValues(new Uint8Array(n));
const entier = (n: number): Octets => { const o = new Uint8Array(4); new DataView(o.buffer).setUint32(0, n, true); return o; };
const enUtf16 = (t: string): Octets => { const o = new Uint8Array(t.length * 2); for (let i = 0; i < t.length; i++) { o[2 * i] = t.charCodeAt(i) & 255; o[2 * i + 1] = t.charCodeAt(i) >> 8; } return o; };
const deBase64 = (t: string): Octets => Uint8Array.from(atob(t.replace(/\s/g, '')), (c) => c.charCodeAt(0));
const enBase64 = (o: Uint8Array): string => btoa(String.fromCharCode(...o));
const pareils = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
/** Exactement `n` octets : coupé, ou complété comme le demande la norme. */
const àLaTaille = (o: Uint8Array, n: number, remplissage = 0x36): Octets => { const s = new Uint8Array(n).fill(remplissage); s.set(o.subarray(0, n)); return s; };

// ---------- AES sans remplissage (WebCrypto en ajoute toujours un) ----------

const cléAes = (clé: Uint8Array): Promise<CryptoKey> => crypto.subtle.importKey('raw', suite(clé), 'AES-CBC', false, ['encrypt', 'decrypt']);
async function chiffrer(k: CryptoKey, iv: Uint8Array, clair: Uint8Array): Promise<Octets> {
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: suite(iv) }, k, suite(clair))).slice(0, clair.length);
}
async function déchiffrer(k: CryptoKey, iv: Uint8Array, secret: Uint8Array): Promise<Octets> {
  if (!secret.length || secret.length % 16) throw new FormatError(NON_PRIS_EN_CHARGE);
  // Un bloc de remplissage valable est fabriqué pour que WebCrypto accepte la suite ; il le retire lui-même.
  const fin = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: suite(secret.subarray(-16)) }, k, new Uint8Array(0));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: suite(iv) }, k, suite(secret, new Uint8Array(fin))));
}

// ---------- Office ----------

type Hachage = (o: Uint8Array) => Uint8Array;
const outils = async () => {
  const [{ sha256, sha384, sha512 }, { sha1 }, { hmac }] = await Promise.all([import('@noble/hashes/sha2.js'), import('@noble/hashes/legacy.js'), import('@noble/hashes/hmac.js')]);
  return { fonctions: { SHA1: sha1, SHA256: sha256, SHA384: sha384, SHA512: sha512 }, hmac };
};
const BLOCS = {
  essai: [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79], empreinte: [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e], clé: [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6],
  cléDuSceau: [0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6], sceau: [0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33],
};
/** Répéter le calcul des dizaines de milliers de fois ralentit ceux qui essaieraient tous les mots de passe. */
function étirer(h: Hachage, sel: Uint8Array, motDePasse: string, tours: number): Uint8Array {
  let r = h(suite(sel, enUtf16(motDePasse)));
  const tampon = new Uint8Array(4 + r.length);
  const vue = new DataView(tampon.buffer);
  for (let i = 0; i < tours; i++) {
    vue.setUint32(0, i, true);
    tampon.set(r, 4);
    r = h(tampon);
  }
  return r;
}

async function ouvrirAgile(description: Uint8Array, paquet: Uint8Array, motDePasse: string): Promise<Uint8Array | null> {
  const x = analyserXml(strFromU8(description), NON_PRIS_EN_CHARGE).documentElement;
  const données = premier(x, 'keyData');
  const c = descendants(x, 'encryptedKey')[0];
  if (!données || !c) throw new FormatError(NON_PRIS_EN_CHARGE);
  const { fonctions } = await outils();
  const lire = (e: Element) => {
    const h = fonctions[(attr(e, 'hashAlgorithm') ?? '').replace('-', '') as keyof typeof fonctions];
    if (!h || attr(e, 'cipherAlgorithm') !== 'AES' || attr(e, 'cipherChaining') !== 'ChainingModeCBC') throw new FormatError(NON_PRIS_EN_CHARGE);
    return { h, sel: deBase64(attr(e, 'saltValue') ?? ''), taille: (attrNombre(e, 'keyBits') ?? 256) / 8 };
  };
  const m = lire(c);
  const tours = attrNombre(c, 'spinCount') ?? TOURS;
  if (tours > 10_000_000) throw new FormatError(NON_PRIS_EN_CHARGE);
  const étiré = étirer(m.h, m.sel, motDePasse, tours);
  const iv = àLaTaille(m.sel, 16);
  const ouvrir = async (bloc: number[], nom: string) => déchiffrer(await cléAes(àLaTaille(m.h(suite(étiré, Uint8Array.from(bloc))), m.taille)), iv, deBase64(attr(c, nom) ?? ''));
  const essai = await ouvrir(BLOCS.essai, 'encryptedVerifierHashInput');
  const attendu = await ouvrir(BLOCS.empreinte, 'encryptedVerifierHashValue');
  const obtenu = m.h(essai.subarray(0, m.sel.length));
  if (!pareils(obtenu, attendu.subarray(0, obtenu.length))) return null;
  const d = lire(données);
  const k = await cléAes((await ouvrir(BLOCS.clé, 'encryptedKeyValue')).subarray(0, m.taille));
  return parMorceaux(paquet, (i, morceau) => déchiffrer(k, àLaTaille(d.h(suite(d.sel, entier(i))), 16), morceau));
}

/** Le contenu est chiffré par morceaux de 4 096 octets, après sa taille réelle. */
async function parMorceaux(paquet: Uint8Array, faire: (i: number, morceau: Uint8Array) => Promise<Uint8Array>): Promise<Uint8Array> {
  const taille = Number(new DataView(paquet.buffer, paquet.byteOffset).getBigUint64(0, true));
  const morceaux: Uint8Array[] = [];
  const fin = paquet.length - ((paquet.length - 8) % 16);
  for (let i = 0, p = 8; p < fin; i++, p += 4096) morceaux.push(await faire(i, paquet.subarray(p, Math.min(fin, p + 4096))));
  const clair = suite(...morceaux);
  if (taille > clair.length) throw new FormatError('Ce fichier est endommagé : son contenu est illisible.');
  return clair.subarray(0, taille);
}

/** La protection d'Office 2007 : AES bloc par bloc, sans enchaînement. */
async function ouvrirStandard(info: Uint8Array, paquet: Uint8Array, motDePasse: string): Promise<Uint8Array | null> {
  const { fonctions } = await outils();
  const v = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const entête = v.getUint32(8, true);
  const [algorithme, taille] = [v.getUint32(12 + 8, true), v.getUint32(12 + 16, true) / 8];
  if (![0x660e, 0x660f, 0x6610].includes(algorithme)) throw new FormatError(NON_PRIS_EN_CHARGE);
  let p = 12 + entête;
  const sel = info.subarray(p + 4, p + 4 + v.getUint32(p, true));
  p += 4 + sel.length;
  const [essai, empreinte] = [info.subarray(p, p + 16), info.subarray(p + 20, p + 52)];
  const base = fonctions.SHA1(suite(étirer(fonctions.SHA1, sel, motDePasse, 50_000), entier(0)));
  const moitié = (n: number) => fonctions.SHA1(new Uint8Array(64).fill(n).map((x, i) => x ^ (base[i] ?? 0)));
  const k = await cléAes(suite(moitié(0x36), moitié(0x5c)).subarray(0, taille));
  // Déchiffrer en chaîne puis défaire la chaîne revient à déchiffrer chaque bloc seul.
  const seuls = async (o: Uint8Array) => (await déchiffrer(k, new Uint8Array(16), o)).map((x, i) => (i < 16 ? x : x ^ o[i - 16]));
  const obtenu = fonctions.SHA1(await seuls(essai));
  if (!pareils(obtenu, (await seuls(empreinte)).subarray(0, 20))) return null;
  return parMorceaux(paquet, (_, morceau) => seuls(morceau));
}

const préfixé = (t: string): Octets => { const o = enUtf16(t); return suite(entier(o.length), o, new Uint8Array((4 - (o.length % 4)) % 4)); };
/** Les petites fiches qu'Office attend à côté du contenu chiffré ; elles sont toujours les mêmes. */
const FICHES = (): [string, Uint8Array][] => {
  const un = entier(1);
  return [
    ['\u0006DataSpaces/Version', suite(préfixé('Microsoft.Container.DataSpaces'), un, un, un)],
    ['\u0006DataSpaces/DataSpaceMap', suite(entier(8), un, entier(0x68), un, entier(0), préfixé('EncryptedPackage'), préfixé('StrongEncryptionDataSpace'))],
    ['\u0006DataSpaces/DataSpaceInfo/StrongEncryptionDataSpace', suite(entier(8), un, préfixé('StrongEncryptionTransform'))],
    ['\u0006DataSpaces/TransformInfo/StrongEncryptionTransform/\u0006Primary', suite(entier(0x58), un, préfixé('{FF9A3F03-56EF-4613-BDD5-5A41C1D07246}'), préfixé('Microsoft.Container.EncryptionTransform'), un, un, un, entier(0), entier(0), entier(0), entier(4))],
  ];
};

async function protégerOffice(contenu: Uint8Array, motDePasse: string): Promise<Uint8Array> {
  const { fonctions: { SHA512: h }, hmac } = await outils();
  const [selDuMot, selDesDonnées, clé, cléDuSceau, essai] = [hasard(16), hasard(16), hasard(32), hasard(64), hasard(16)];
  const étiré = étirer(h, selDuMot, motDePasse, TOURS);
  const fermer = async (bloc: number[], o: Uint8Array) => enBase64(await chiffrer(await cléAes(h(suite(étiré, Uint8Array.from(bloc))).subarray(0, 32)), selDuMot, o));
  const k = await cléAes(clé);
  const iv = (o: Uint8Array) => h(suite(selDesDonnées, o)).subarray(0, 16);
  const plein = suite(contenu, new Uint8Array((16 - (contenu.length % 16)) % 16));
  const taille = new Uint8Array(8);
  new DataView(taille.buffer).setBigUint64(0, BigInt(contenu.length), true);
  const morceaux: Uint8Array[] = [taille];
  for (let i = 0; i * 4096 < plein.length; i++) morceaux.push(await chiffrer(k, iv(entier(i)), plein.subarray(i * 4096, (i + 1) * 4096)));
  const paquet = suite(...morceaux);
  const sceller = async (bloc: number[], o: Uint8Array) => enBase64(await chiffrer(k, iv(Uint8Array.from(bloc)), o));
  const commun = 'blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password">'
    + `<keyData saltSize="16" ${commun} saltValue="${enBase64(selDesDonnées)}"/>`
    + `<dataIntegrity encryptedHmacKey="${await sceller(BLOCS.cléDuSceau, cléDuSceau)}" encryptedHmacValue="${await sceller(BLOCS.sceau, hmac(h, cléDuSceau, paquet))}"/>`
    + `<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password"><p:encryptedKey spinCount="${TOURS}" saltSize="16" ${commun} saltValue="${enBase64(selDuMot)}"`
    + ` encryptedVerifierHashInput="${await fermer(BLOCS.essai, essai)}" encryptedVerifierHashValue="${await fermer(BLOCS.empreinte, h(essai))}" encryptedKeyValue="${await fermer(BLOCS.clé, clé)}"/></keyEncryptor></keyEncryptors></encryption>`;
  const CFB = await import('cfb');
  const boîte = CFB.utils.cfb_new();
  CFB.utils.cfb_del(boîte, '\u0001Sh33tJ5');
  for (const [nom, o] of FICHES()) CFB.utils.cfb_add(boîte, `/${nom}`, o as unknown as number[]);
  CFB.utils.cfb_add(boîte, '/EncryptionInfo', suite(Uint8Array.from([4, 0, 4, 0, 0x40, 0, 0, 0]), strToU8(xml)) as unknown as number[]);
  CFB.utils.cfb_add(boîte, '/EncryptedPackage', paquet as unknown as number[]);
  return new Uint8Array(CFB.write(boîte, { type: 'array' }) as unknown as ArrayLike<number>);
}

// ---------- OpenDocument ----------

const MANIFESTE = 'META-INF/manifest.xml';
const estOdf = (o: Uint8Array): boolean => strFromU8(o.subarray(30, 90), true).includes('mimetypeapplication/vnd.oasis.opendocument');
const lireManifeste = (o: Uint8Array): Element | null => {
  const m = unzipSync(o, { filter: (f) => f.name === MANIFESTE })[MANIFESTE];
  return m ? analyserXml(strFromU8(m), NON_PRIS_EN_CHARGE).documentElement : null;
};

async function ouvrirOdfProtégé(octets: Uint8Array, motDePasse: string): Promise<Uint8Array | null> {
  const manifeste = lireManifeste(octets)!;
  const fichiers = unzipSync(octets);
  const { fonctions } = await outils();
  const mot = new TextEncoder().encode(motDePasse);
  const clés = new Map<string, Promise<Uint8Array>>();
  for (const entrée of descendants(manifeste, 'file-entry')) {
    const x = premier(entrée, 'encryption-data');
    const nom = attr(entrée, 'full-path') ?? '';
    if (!x || !fichiers[nom]) continue;
    const [méthode, dérivée, départ] = ['algorithm', 'key-derivation', 'start-key-generation'].map((n) => premier(x, n));
    const algorithme = attr(méthode, 'algorithm-name') ?? '';
    const gcm = /aes256-gcm$/i.test(algorithme);
    if (!gcm && !/aes(128|192|256)-cbc$/i.test(algorithme)) throw new FormatError(NON_PRIS_EN_CHARGE);
    const sel = deBase64(attr(dérivée, 'salt') ?? '');
    const taille = attrNombre(dérivée, 'key-size') ?? 16;
    const argon = /argon2id/.test(attr(dérivée, 'key-derivation-name') ?? '');
    const lire = (n: string) => attrNombre(dérivée, n) ?? 0;
    const réglages = argon ? [lire('argon2-iterations'), lire('argon2-memory'), lire('argon2-lanes')] : [lire('iteration-count')];
    if (réglages.some((r) => r < 1) || réglages[0] > 10_000_000 || (réglages[1] ?? 0) > 1 << 20) throw new FormatError(NON_PRIS_EN_CHARGE);
    const début = (/sha256$/i.test(attr(départ, 'start-key-generation-name') ?? '') ? fonctions.SHA256 : fonctions.SHA1)(mot);
    const rang = [enBase64(sel), taille, ...réglages].join('/');
    if (!clés.has(rang)) clés.set(rang, (async () => {
      if (argon) return (await import('@noble/hashes/argon2.js')).argon2idAsync(début, sel, { t: réglages[0], m: réglages[1], p: réglages[2], dkLen: taille });
      const k = await crypto.subtle.importKey('raw', suite(début), 'PBKDF2', false, ['deriveBits']);
      return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: sel, iterations: réglages[0] }, k, taille * 8));
    })());
    const clé = await clés.get(rang)!;
    const iv = deBase64(attr(méthode, 'initialisation-vector') ?? '');
    try {
      let clair: Uint8Array;
      if (gcm) {
        // Le contenu recommence par son vecteur de départ.
        const k = await crypto.subtle.importKey('raw', suite(clé), 'AES-GCM', false, ['decrypt']);
        clair = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, suite(fichiers[nom].subarray(iv.length))));
      } else {
        clair = await déchiffrer(await cléAes(clé), iv, fichiers[nom]);
        const vérification = attr(x, 'checksum');
        const h = /sha256/i.test(attr(x, 'checksum-type') ?? '') ? fonctions.SHA256 : fonctions.SHA1;
        clair = clair.subarray(0, clair.length - clair[clair.length - 1]);
        if (vérification && !pareils(h(clair.subarray(0, 1024)), deBase64(vérification))) return null;
      }
      fichiers[nom] = inflateSync(clair);
    } catch (erreur) {
      if (erreur instanceof FormatError) throw erreur;
      return null; // le mot de passe ne donne pas un contenu lisible
    }
  }
  // Les versions récentes de LibreOffice rangent tout le document dans une seule partie.
  if (fichiers['encrypted-package']) return fichiers['encrypted-package'];
  fichiers[MANIFESTE] = strToU8(strFromU8(fichiers[MANIFESTE]).replace(/<manifest:encryption-data[\s\S]*?<\/manifest:encryption-data>/g, ''));
  return zipSync(fichiers, { level: 1 });
}

async function protégerOdf(octets: Uint8Array, motDePasse: string): Promise<Uint8Array> {
  const { fonctions: { SHA256: h } } = await outils();
  const fichiers = unzipSync(octets);
  const sel = hasard(16);
  const k = await crypto.subtle.importKey('raw', suite(h(new TextEncoder().encode(motDePasse))), 'PBKDF2', false, ['deriveBits']);
  const clé = await cléAes(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: sel, iterations: TOURS }, k, 256)));
  const sortie: Zippable = { mimetype: [fichiers.mimetype, { level: 0 }] };
  const fiches = new Map<string, string>();
  for (const [nom, o] of Object.entries(fichiers)) {
    if (nom === 'mimetype' || nom === MANIFESTE || nom.endsWith('/')) continue;
    const serré = deflateSync(o);
    const iv = hasard(16);
    const reste = 16 - (serré.length % 16);
    sortie[nom] = [await chiffrer(clé, iv, suite(serré, new Uint8Array(reste).fill(reste))), { level: 0 }];
    fiches.set(nom, ` manifest:size="${o.length}"><manifest:encryption-data manifest:checksum-type="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0#sha256-1k" manifest:checksum="${enBase64(h(serré.subarray(0, 1024)))}">`
      + `<manifest:algorithm manifest:algorithm-name="http://www.w3.org/2001/04/xmlenc#aes256-cbc" manifest:initialisation-vector="${enBase64(iv)}"/>`
      + '<manifest:start-key-generation manifest:start-key-generation-name="http://www.w3.org/2000/09/xmldsig#sha256" manifest:key-size="32"/>'
      + `<manifest:key-derivation manifest:key-derivation-name="PBKDF2" manifest:key-size="32" manifest:iteration-count="${TOURS}" manifest:salt="${enBase64(sel)}"/></manifest:encryption-data></manifest:file-entry>`);
  }
  const x = analyserXml(strFromU8(fichiers[MANIFESTE]), NON_PRIS_EN_CHARGE).documentElement;
  const types = new Map(descendants(x, 'file-entry').map((e) => [attr(e, 'full-path') ?? '', attr(e, 'media-type') ?? '']));
  const entrées = [...new Set([...types.keys(), ...fiches.keys()])].filter((n) => n.endsWith('/') || fiches.has(n));
  sortie[MANIFESTE] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">'
    + entrées.map((n) => `<manifest:file-entry manifest:full-path="${échapper(n)}" manifest:media-type="${échapper(types.get(n) ?? '')}"${n === '/' ? ' manifest:version="1.3"' : ''}${fiches.get(n) ?? '/>'}`).join('') + '</manifest:manifest>');
  return zipSync(sortie);
}

// ---------- Ce que le reste de l'application utilise ----------

/** Vrai si ce fichier demande un mot de passe que `déprotéger` sait employer. */
export async function estProtégé(octets: Uint8Array): Promise<boolean> {
  try {
    if (signature(octets) === 'cfb') {
      const CFB = await import('cfb');
      return !!CFB.find(CFB.read(octets, { type: 'array' }), 'EncryptedPackage');
    }
    return signature(octets) === 'zip' && estOdf(octets) && descendants(lireManifeste(octets)!, 'encryption-data').length > 0;
  } catch {
    return false; // abîmé : la lecture ordinaire l'expliquera
  }
}

/** Le fichier sans sa protection, ou null si le mot de passe n'est pas le bon. */
export async function déprotéger(octets: Uint8Array, motDePasse: string): Promise<Uint8Array | null> {
  if (signature(octets) === 'zip') return ouvrirOdfProtégé(octets, motDePasse);
  const CFB = await import('cfb');
  const boîte = CFB.read(octets, { type: 'array' });
  const partie = (nom: string) => Uint8Array.from((CFB.find(boîte, nom)?.content ?? []) as ArrayLike<number>);
  const [info, paquet] = [partie('EncryptionInfo'), partie('EncryptedPackage')];
  if (info.length < 12 || paquet.length < 24) throw new FormatError(NON_PRIS_EN_CHARGE);
  if (info[0] === 4 && info[2] === 4) return ouvrirAgile(info.subarray(8), paquet, motDePasse);
  if (info[2] === 2 && info[0] >= 2 && info[0] <= 4) return ouvrirStandard(info, paquet, motDePasse);
  throw new FormatError(NON_PRIS_EN_CHARGE);
}

/** Le même fichier, illisible sans le mot de passe. */
export function protéger(octets: Uint8Array, motDePasse: string): Promise<Uint8Array> {
  return signature(octets) === 'zip' && estOdf(octets) ? protégerOdf(octets, motDePasse) : protégerOffice(octets, motDePasse);
}
