import type { AppKind, SaveKind } from '../shared/kinds';

/** Ce qu'il faut à une application pour lire et écrire ses documents : le contrôleur ne connaît rien d'autre. */
export interface DocumentCodec<Doc> {
  app: AppKind;
  encode(kind: SaveKind, doc: Doc, title: string): Promise<Uint8Array>;
  /** `native` est vrai pour le format propre de l'application. `warnings` dit ce qui n'a pas pu être repris. Lève `MotDePasseRequis` s'il en faut un. */
  decode(fileName: string, bytes: Uint8Array, motDePasse?: string): Promise<{ doc: Doc; warnings: string[]; native: boolean }>;
  /** Ce que ce document contient et que ce format ne garde pas, en groupes de mots courts (« les commentaires »). */
  pertes?(kind: SaveKind, doc: Doc): string[];
}
