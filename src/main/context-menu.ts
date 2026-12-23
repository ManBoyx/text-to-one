import { Menu, ipcMain, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { ContextEntry } from '../shared/bridge';
import { IPC } from '../shared/ipc';

const attentes = new Map<number, { lignes: ContextEntry[]; date: number }>();

/** Des lignes venues d'une fenêtre : rien d'autre que du texte court, en nombre limité. */
function nettoyer(brut: unknown, profondeur = 0): ContextEntry[] {
  if (!Array.isArray(brut)) return [];
  return brut.slice(0, 40).flatMap((l: Partial<ContextEntry> | null): ContextEntry[] => {
    if (!l || typeof l !== 'object') return [];
    if (l.separator === true) return [{ separator: true }];
    if (typeof l.label !== 'string') return [];
    return [{ label: l.label.slice(0, 120), ...(typeof l.id === 'string' ? { id: l.id.slice(0, 80) } : {}), enabled: l.enabled !== false, ...(l.sub && profondeur < 2 ? { sub: nettoyer(l.sub, profondeur + 1) } : {}) }];
  });
}

ipcMain.on(IPC.contextEntries, (événement, lignes: unknown) => attentes.set(événement.sender.id, { lignes: nettoyer(lignes), date: Date.now() }));

/** Le menu du clic droit : suggestions du correcteur, couper / copier / coller, puis ce que la fenêtre propose à cet endroit. */
export function installerMenuContextuel(fenêtre: BrowserWindow): void {
  const contenu = fenêtre.webContents;
  const { id } = contenu;
  fenêtre.on('closed', () => attentes.delete(id));
  const enMenu = (lignes: ContextEntry[]): MenuItemConstructorOptions[] =>
    lignes.map((l) => (l.separator ? { type: 'separator' } : { label: l.label, enabled: l.enabled, ...(l.sub ? { submenu: enMenu(l.sub) } : { click: () => contenu.send(IPC.contextAction, l.id) }) }));
  contenu.on('context-menu', (_événement, params) => {
    // Les lignes de la fenêtre arrivent par un autre chemin que le clic : on leur laisse un instant.
    setTimeout(() => {
      if (fenêtre.isDestroyed()) return;
      const reçu = attentes.get(id);
      attentes.delete(id);
      const éléments: MenuItemConstructorOptions[] = [];
      if (params.misspelledWord) {
        for (const suggestion of params.dictionarySuggestions.slice(0, 5)) éléments.push({ label: suggestion, click: () => contenu.replaceMisspelling(suggestion) });
        if (!params.dictionarySuggestions.length) éléments.push({ label: 'Aucune suggestion', enabled: false });
        éléments.push({ label: 'Ajouter au dictionnaire', click: () => contenu.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' });
      }
      if (params.isEditable) {
        éléments.push(
          { role: 'cut', label: 'Couper' },
          { role: 'copy', label: 'Copier' },
          { role: 'paste', label: 'Coller' },
          { role: 'pasteAndMatchStyle', label: 'Coller sans mise en forme' },
          { type: 'separator' },
          { role: 'selectAll', label: 'Tout sélectionner' },
        );
      } else if (params.selectionText) éléments.push({ role: 'copy', label: 'Copier' });
      if (reçu && Date.now() - reçu.date < 1500 && reçu.lignes.length) éléments.push(...(éléments.length ? [{ type: 'separator' as const }] : []), ...enMenu(reçu.lignes));
      if (éléments.length) Menu.buildFromTemplate(éléments).popup({ window: fenêtre });
    }, 30);
  });
}
