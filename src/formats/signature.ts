/** Ce qu'est vraiment un fichier, d'après ses premiers octets : une extension peut mentir. */
export type Signature = 'zip' | 'cfb' | 'pdf' | 'rtf' | 'xml' | 'html' | 'texte';

const commence = (octets: Uint8Array, ...valeurs: number[]): boolean => valeurs.every((v, i) => octets[i] === v);

export function signature(octets: Uint8Array): Signature {
  if (commence(octets, 0x50, 0x4b, 0x03, 0x04) || commence(octets, 0x50, 0x4b, 0x05, 0x06)) return 'zip';
  if (commence(octets, 0xd0, 0xcf, 0x11, 0xe0)) return 'cfb'; // Word, Excel et PowerPoint 97-2003, ou un fichier chiffré
  if (commence(octets, 0x25, 0x50, 0x44, 0x46)) return 'pdf';
  if (commence(octets, 0x7b, 0x5c, 0x72, 0x74, 0x66)) return 'rtf';
  const début = décoderTexte(octets.subarray(0, 1024)).trimStart().toLowerCase();
  if (/^<!doctype html|^<html|^<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)?(<!doctype html|<html)/.test(début)) return 'html';
  if (début.startsWith('<?xml') || début.startsWith('<office:document')) return 'xml';
  return 'texte';
}

/** Décode un texte sans connaître son encodage : marque d'ordre, UTF-8 s'il est valide, sinon celui de Windows. */
export function décoderTexte(octets: Uint8Array): string {
  if (commence(octets, 0xef, 0xbb, 0xbf)) return new TextDecoder('utf-8').decode(octets.subarray(3));
  if (commence(octets, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(octets.subarray(2));
  if (commence(octets, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(octets.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets);
  } catch {
    // Un extrait coupé au milieu d'un caractère est encore de l'UTF-8 : on retente sans ses derniers octets.
    for (let n = 1; n <= 3 && octets.length > n; n++) {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(octets.subarray(0, octets.length - n));
      } catch {
        // on essaie plus court
      }
    }
    return new TextDecoder('windows-1252').decode(octets);
  }
}
