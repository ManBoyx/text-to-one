import type { Bridge, ContextEntry } from '../../shared/bridge';

/** Une ligne du menu du clic droit ; « null » pour un trait de séparation. */
export type LigneDeContexte = { libellé: string; faire?: () => void; disponible?: boolean; sous?: LigneDeContexte[] } | null;

let actions = new Map<string, () => void>();

/** À appeler une fois par fenêtre : relie les choix du menu natif à ce qu'ils doivent faire. */
export function brancherContexte(bridge: Bridge): void {
  bridge.onContextAction((id) => actions.get(id)?.());
}

/** À appeler pendant un évènement « contextmenu » : ces lignes s'ajoutent au menu du système. */
export function proposer(bridge: Bridge, lignes: LigneDeContexte[]): void {
  actions = new Map();
  const enEntrées = (liste: LigneDeContexte[]): ContextEntry[] =>
    liste.map((l) => {
      if (!l) return { separator: true };
      const id = `c${actions.size}`;
      if (l.faire) actions.set(id, l.faire);
      return { id, label: l.libellé, enabled: l.disponible !== false, ...(l.sous ? { sub: enEntrées(l.sous) } : {}) };
    });
  bridge.prepareContextMenu(enEntrées(lignes));
}
