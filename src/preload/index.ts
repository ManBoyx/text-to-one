import { contextBridge, ipcRenderer } from 'electron';
import { isMenuAction, type Bridge, type InitialRequest } from '../shared/bridge';
import { IPC } from '../shared/ipc';

/** Le seul pont entre la fenêtre et le processus principal : des fonctions fixes, aucun accès direct à Node. */
const pont: Bridge = {
  init: () => ipcRenderer.invoke(IPC.init),
  openDialog: () => ipcRenderer.invoke(IPC.openDialog),
  readRecent: (chemin) => ipcRenderer.invoke(IPC.readRecent, chemin),
  forgetRecent: (chemin) => ipcRenderer.invoke(IPC.forgetRecent, chemin),
  request: (demande) => ipcRenderer.send(IPC.request, demande),
  pickSavePath: (demande) => ipcRenderer.invoke(IPC.pickSavePath, demande),
  rename: (chemin, nom) => ipcRenderer.invoke(IPC.rename, chemin, nom),
  reveal: (chemin) => ipcRenderer.send(IPC.reveal, chemin),
  listVersions: (chemin) => ipcRenderer.invoke(IPC.listVersions, chemin),
  readVersion: (chemin, id) => ipcRenderer.invoke(IPC.readVersion, chemin, id),
  save: (demande) => ipcRenderer.invoke(IPC.save, demande),
  exportPdf: (nom) => ipcRenderer.invoke(IPC.exportPdf, nom),
  print: () => ipcRenderer.send(IPC.print),
  listRecents: () => ipcRenderer.invoke(IPC.listRecents),
  setWindowState: (état) => ipcRenderer.send(IPC.windowState, état),
  writeRecovery: (id, nom, octets, app) => ipcRenderer.invoke(IPC.writeRecovery, id, nom, octets, app),
  clearRecovery: (id) => ipcRenderer.invoke(IPC.clearRecovery, id),
  closeWindow: () => ipcRenderer.send(IPC.closeWindow),
  openExternal: (url) => ipcRenderer.send(IPC.openExternal, url),
  prepareContextMenu: (lignes) => ipcRenderer.send(IPC.contextEntries, lignes),
  onContextAction: (rappel) => {
    ipcRenderer.on(IPC.contextAction, (_événement, id: unknown) => {
      if (typeof id === 'string') rappel(id);
    });
  },
  onMenu: (rappel) => {
    ipcRenderer.on(IPC.menu, (_événement, action: unknown) => {
      if (isMenuAction(action)) rappel(action);
    });
  },
  onOpenRequest: (rappel) => {
    ipcRenderer.on(IPC.openRequest, (_événement, demande: InitialRequest) => rappel(demande));
  },
};

contextBridge.exposeInMainWorld('tto', pont);
