import type { JSONContent } from '@tiptap/core';
import { décoderTexte } from './signature';

/** Un fichier .txt : une ligne devient un paragraphe, quel que soit l'encodage du fichier. */
export function importerTexteBrut(octets: Uint8Array): JSONContent {
  const lignes = décoderTexte(octets).replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return { type: 'doc', content: lignes.map((ligne) => (ligne ? { type: 'paragraph', content: [{ type: 'text', text: ligne }] } : { type: 'paragraph' })) };
}
