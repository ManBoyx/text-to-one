import { KIND_INFO, type SaveKind } from '../../shared/kinds';
import type { ChoixDeFormat } from '../document-controller';
import { demander } from './formulaire';

/** Avant d'écrire dans un format qui ne garde pas tout : garder ce format, ou passer à celui de Text to One. */
export function confirmerFormat({ kind, pertes }: { kind: SaveKind; pertes: string[] }): Promise<ChoixDeFormat> {
  const { label, extension } = KIND_INFO[kind];
  return demander<'garder' | 'propre'>({
    titre: `Garder le format ${label} ?`,
    texte: pertes.length ? `Ce document contient des éléments que le format .${extension} ne garde pas ou que Text to One n’a pas su reprendre :` : `Le format .${extension} ne garde pas la mise en forme.`,
    détails: pertes,
    boutons: [
      { id: 'garder', libellé: `Garder .${extension}` },
      { id: 'propre', libellé: 'Enregistrer au format Text to One', principal: true },
    ],
  });
}
