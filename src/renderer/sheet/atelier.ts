import type { Classeur } from '../../formats/sheet/classeur';
import type { Bridge } from '../../shared/bridge';
import type { Notice } from '../document-controller';
import type { Grille } from './grid';
import type { ObjetsDeFeuille } from './objets';
import type { PressePapiers } from './presse-papiers';
import type { Saisie } from './saisie';

/** Tout ce dont les commandes du tableur ont besoin, réuni par la session. */
export interface Atelier {
  readonly c: Classeur;
  readonly grille: Grille;
  readonly saisie: Saisie;
  readonly presse: PressePapiers;
  readonly objets: ObjetsDeFeuille;
  readonly bridge: Bridge;
  notify(n: Notice): void;
  /** Un changement est fini : il entre dans l'historique et tout se redessine. */
  changé(): void;
  /** Redessine sans rien ajouter à l'historique. */
  rafraîchir(): void;
  montrerFeuille(i: number): void;
  chercher(remplacer: boolean): void;
  imprimer(): void;
  zoom(quoi: number | 'reset' | { exact: number }): void;
  /** Le nom du document, pour l'impression. */
  titre(): string;
}

/** Termine la saisie en cours ; faux si la cellule la refuse. */
export const prêt = (a: Atelier): boolean => a.saisie.terminer(true);
