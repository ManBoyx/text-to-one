import { Redo2, Save, Undo2 } from 'lucide';
import type { Bridge } from '../../shared/bridge';
import type { AppKind, SaveKind } from '../../shared/kinds';
import type { DocState, DocumentController } from '../document-controller';
import { ouvrirCoulisses, type OptionsCoulisses, type SectionDesCoulisses } from './coulisses';
import { créerEntête, type Entête } from './entete';
import { créerRuban, type Onglet, type Ruban } from './ruban';

export interface OptionsCadre {
  app: AppKind;
  bridge: Bridge;
  hôte: HTMLElement;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  contrôleur: DocumentController<any>;
  étiquette: string;
  onglets: Onglet[];
  annuler: { possible: () => boolean; faire: () => void };
  rétablir: { possible: () => boolean; faire: () => void };
  imprimer: () => void;
  exporterPdf: () => void;
  informations: () => [string, string][];
  actions?: OptionsCoulisses['actions'];
  /** Rend le clavier au document. */
  focaliser: () => void;
}

export interface Cadre {
  /** L'en-tête et le ruban, à placer en haut de l'application. */
  element: HTMLElement;
  entête: Entête;
  ruban: Ruban;
  montrer(état: DocState): void;
  refresh(): void;
  ouvrirFichier(section?: SectionDesCoulisses): void;
  dispose(): void;
}

/** Ce que les trois applications ont en commun : la barre du haut, le ruban et la page « Fichier ». */
export function créerCadre(o: OptionsCadre): Cadre {
  const ouvrirFichier = (section?: SectionDesCoulisses) =>
    ouvrirCoulisses(
      {
        bridge: o.bridge,
        app: o.app,
        hôte: o.hôte,
        contrôleur: o.contrôleur,
        informations: o.informations,
        imprimer: o.imprimer,
        exporterPdf: o.exporterPdf,
        exporter: (kind: SaveKind) => void o.contrôleur.exportAs(kind),
        actions: o.actions,
        surFermeture: o.focaliser,
      },
      section,
    );
  const ruban = créerRuban({ onglets: o.onglets, étiquette: o.étiquette, surFichier: () => ouvrirFichier() });
  const entête = créerEntête({
    app: o.app,
    accès: [
      { titre: 'Enregistrer (Ctrl+S)', icône: Save, action: 'file:save', faire: () => void o.contrôleur.save() },
      { titre: 'Annuler (Ctrl+Z)', icône: Undo2, action: 'edit:undo', disponible: o.annuler.possible, faire: o.annuler.faire },
      { titre: 'Rétablir (Ctrl+Y)', icône: Redo2, action: 'edit:redo', disponible: o.rétablir.possible, faire: o.rétablir.faire },
    ],
    renommer: (nom) => o.contrôleur.rename(nom),
    commandes: () => ruban.commandes(),
  });
  const element = document.createElement('div');
  element.className = 'cadre';
  element.append(entête.element, ruban.element);
  entête.montrer(o.contrôleur.state);
  return {
    element,
    entête,
    ruban,
    montrer: (état) => entête.montrer(état),
    refresh() {
      entête.refresh();
      ruban.refresh();
    },
    ouvrirFichier,
    dispose() {
      entête.dispose();
      ruban.dispose();
    },
  };
}
