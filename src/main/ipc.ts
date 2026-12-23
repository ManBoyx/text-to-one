import { promises as fs } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { BrowserWindow, app, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import type { OpenOutcome, PickOutcome, PickRequest, SaveOutcome, SaveRequest, VersionEntry, WindowRequest, WindowState } from '../shared/bridge';
import { IPC } from '../shared/ipc';
import { APP_EXTENSIONS, KIND_INFO, NATIVE_KIND, OPENABLE_EXTENSIONS, extensionDe, isAppKind, isSaveKind, kindForFileName, type SaveKind } from '../shared/kinds';
import { fr } from '../renderer/fr';
import { TAILLE_MAX_DOCUMENT, describeFsError, ensureExtension, readDocumentFile, sanitizeFileName, writeFileAtomic } from './files';
import type { RecentsStore } from './recents';
import type { RecoveryStore } from './recovery';
import type { VersionStore } from './versions';
import { appliquerMenu, infoDe, ouvrirLienExterne, type InfoFenêtre } from './windows';

export interface ContexteIpc {
  recents: RecentsStore;
  recovery: RecoveryStore;
  reconstruireMenu(): void;
  /** L'historique des versions ; absent dans certains tests. */
  versions?: VersionStore;
  /** Exécute une demande que la fenêtre fait comme le feraient les menus (nouvelle fenêtre, ouverture…). */
  demander?(demande: WindowRequest, fenêtre: BrowserWindow): void;
}

let dernierDossier: string | null = null;
const dossierCourant = (): string => dernierDossier ?? app.getPath('documents');

/** Lit un document du disque et le range dans les récents ; les erreurs deviennent des messages. */
export async function lireDocument(chemin: string, ctx: ContexteIpc): Promise<OpenOutcome> {
  try {
    const fichier = await readDocumentFile(chemin);
    await ctx.recents.add(chemin, fichier.name);
    ctx.reconstruireMenu();
    return { status: 'opened', file: fichier };
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === 'ENOENT') {
      await ctx.recents.remove(chemin);
      ctx.reconstruireMenu();
    }
    return { status: 'error', message: describeFsError(erreur) };
  }
}

/** La boîte « Ouvrir » ; `fenêtre` peut être absente quand on ouvre depuis les menus sans fenêtre active. */
export async function boîteOuvrir(fenêtre: BrowserWindow | null, ctx: ContexteIpc): Promise<OpenOutcome> {
  const options = {
    title: 'Ouvrir un document',
    defaultPath: dossierCourant(),
    properties: ['openFile' as const],
    filters: [
      { name: 'Tous les documents', extensions: OPENABLE_EXTENSIONS },
      { name: 'Textes (Word, OpenDocument, PDF…)', extensions: APP_EXTENSIONS.text },
      { name: 'Tableurs (Excel, OpenDocument, CSV…)', extensions: APP_EXTENSIONS.sheet },
      { name: 'Présentations (PowerPoint, OpenDocument…)', extensions: APP_EXTENSIONS.slides },
      { name: 'Tous les fichiers', extensions: ['*'] },
    ],
  };
  const choix = fenêtre ? await dialog.showOpenDialog(fenêtre, options) : await dialog.showOpenDialog(options);
  if (choix.canceled || !choix.filePaths[0]) return { status: 'cancelled' };
  dernierDossier = dirname(choix.filePaths[0]);
  return lireDocument(choix.filePaths[0], ctx);
}

const estNatif = (type: string): boolean => (Object.values(NATIVE_KIND) as string[]).includes(type);

/** Vrai si ce chemin est bien un fichier du type demandé : on n'écrit jamais du Word dans un fichier Excel. */
const correspond = (chemin: string, kind: SaveKind): boolean =>
  extensionDe(chemin) === KIND_INFO[kind].extension || (['text', 'sheet', 'slides'] as const).some((a) => kindForFileName(chemin, a) === kind);

/** Un document ouvert dans un format qu'on sait écrire peut être réécrit à sa place. */
export const estRéinscriptible = (chemin: string): boolean => kindForFileName(chemin) !== null;

function validerChoix(valeur: unknown): PickRequest | null {
  if (typeof valeur !== 'object' || valeur === null) return null;
  const r = valeur as Partial<PickRequest>;
  if (typeof r.suggestedName !== 'string' || r.suggestedName.length > 300) return null;
  if (!Array.isArray(r.kinds) || !r.kinds.length || r.kinds.length > 20 || !r.kinds.every(isSaveKind)) return null;
  return { suggestedName: r.suggestedName, kinds: r.kinds };
}

function validerDemande(valeur: unknown): WindowRequest | null {
  if (typeof valeur !== 'object' || valeur === null) return null;
  const d = valeur as { type?: unknown; app?: unknown; template?: unknown; path?: unknown };
  if (d.type === 'open' || d.type === 'about' || d.type === 'updates') return { type: d.type };
  if (d.type === 'recent' && typeof d.path === 'string') return { type: 'recent', path: d.path };
  if (d.type === 'new' && isAppKind(d.app)) {
    const template = typeof d.template === 'string' && /^[a-z0-9-]{1,60}$/.test(d.template) ? d.template : undefined;
    return { type: 'new', app: d.app, ...(template ? { template } : {}) };
  }
  return null;
}

function validerEnregistrement(valeur: unknown): SaveRequest | null {
  if (typeof valeur !== 'object' || valeur === null) return null;
  const r = valeur as Partial<SaveRequest>;
  const cheminValide = r.path === null || typeof r.path === 'string';
  if (!cheminValide || typeof r.suggestedName !== 'string' || r.suggestedName.length > 300) return null;
  if (!isSaveKind(r.kind) || !(r.bytes instanceof Uint8Array) || r.bytes.byteLength > TAILLE_MAX_DOCUMENT) return null;
  return { path: r.path as string | null, suggestedName: r.suggestedName, kind: r.kind, bytes: r.bytes };
}

function validerÉtat(valeur: unknown): WindowState | null {
  if (typeof valeur !== 'object' || valeur === null) return null;
  const e = valeur as Partial<WindowState>;
  if (typeof e.id !== 'string' || typeof e.name !== 'string' || typeof e.dirty !== 'boolean') return null;
  if (e.path !== null && typeof e.path !== 'string') return null;
  return { id: e.id.slice(0, 64), name: e.name.slice(0, 200), dirty: e.dirty, path: e.path ?? null, app: isAppKind(e.app) ? e.app : null };
}

export function enregistrerIpc(ctx: ContexteIpc): void {
  /** Ne répond qu'aux pages de l'application elle-même, et retrouve la fenêtre qui parle. */
  const fenêtreDe = (événement: IpcMainInvokeEvent | IpcMainEvent): InfoFenêtre => {
    const cadre = événement.senderFrame;
    if (!cadre || cadre !== événement.sender.mainFrame || !cadre.url.startsWith('file://')) throw new Error('Expéditeur non autorisé.');
    const info = infoDe(BrowserWindow.fromWebContents(événement.sender));
    if (!info) throw new Error('Fenêtre inconnue.');
    return info;
  };

  ipcMain.handle(IPC.init, (événement) => {
    const info = fenêtreDe(événement);
    const demande = info.demande;
    info.demande = null;
    return demande;
  });

  ipcMain.handle(IPC.openDialog, async (événement): Promise<OpenOutcome> => {
    const info = fenêtreDe(événement);
    const résultat = await boîteOuvrir(info.fenêtre, ctx);
    if (résultat.status === 'opened' && estRéinscriptible(résultat.file.path)) info.cheminsAutorisés.add(résultat.file.path);
    return résultat;
  });

  ipcMain.handle(IPC.readRecent, async (événement, chemin: unknown): Promise<OpenOutcome> => {
    const info = fenêtreDe(événement);
    if (typeof chemin !== 'string' || !ctx.recents.has(chemin)) {
      return { status: 'error', message: 'Ce document ne fait plus partie des documents récents.' };
    }
    const résultat = await lireDocument(chemin, ctx);
    if (résultat.status === 'opened' && estRéinscriptible(chemin)) info.cheminsAutorisés.add(chemin);
    return résultat;
  });

  ipcMain.handle(IPC.forgetRecent, async (événement, chemin: unknown) => {
    fenêtreDe(événement);
    if (typeof chemin !== 'string') return;
    await ctx.recents.remove(chemin);
    ctx.reconstruireMenu();
  });

  ipcMain.on(IPC.request, (événement, valeur: unknown) => {
    const info = fenêtreDe(événement);
    const demande = validerDemande(valeur);
    if (!demande || (demande.type === 'recent' && !ctx.recents.has(demande.path))) return;
    ctx.demander?.(demande, info.fenêtre);
  });

  ipcMain.handle(IPC.pickSavePath, async (événement, valeur: unknown): Promise<PickOutcome> => {
    const info = fenêtreDe(événement);
    const demande = validerChoix(valeur);
    if (!demande) return { status: 'error', message: "La demande d'enregistrement est invalide." };
    const choix = await dialog.showSaveDialog(info.fenêtre, {
      title: 'Enregistrer sous',
      defaultPath: join(dossierCourant(), sanitizeFileName(demande.suggestedName)),
      filters: demande.kinds.map((k) => ({ name: `${KIND_INFO[k].label} (.${KIND_INFO[k].extension})`, extensions: [KIND_INFO[k].extension] })),
    });
    if (choix.canceled || !choix.filePath) return { status: 'cancelled' };
    // L'extension tapée par l'utilisateur choisit le format ; sans extension connue, c'est le premier format proposé.
    const kind = demande.kinds.find((k) => correspond(choix.filePath, k)) ?? demande.kinds[0];
    const chemin = correspond(choix.filePath, kind) ? choix.filePath : ensureExtension(choix.filePath, KIND_INFO[kind].extension);
    if (chemin !== choix.filePath && (await fs.stat(chemin).then(() => true, () => false))) {
      // La boîte du système n'a pas pu prévenir : elle ne connaissait pas encore l'extension.
      const { response } = await dialog.showMessageBox(info.fenêtre, {
        type: 'warning',
        buttons: ['Remplacer', 'Annuler'],
        defaultId: 1,
        cancelId: 1,
        title: fr.app,
        message: `« ${basename(chemin)} » existe déjà. Veux-tu le remplacer ?`,
      });
      if (response !== 0) return { status: 'cancelled' };
    }
    dernierDossier = dirname(chemin);
    info.cheminsAutorisés.add(chemin);
    return { status: 'picked', path: chemin, name: basename(chemin), kind };
  });

  ipcMain.handle(IPC.rename, async (événement, chemin: unknown, nom: unknown): Promise<SaveOutcome> => {
    const info = fenêtreDe(événement);
    if (typeof chemin !== 'string' || typeof nom !== 'string' || !info.cheminsAutorisés.has(chemin)) {
      return { status: 'error', message: 'Ce document ne peut pas être renommé.' };
    }
    const nouveau = join(dirname(chemin), `${sanitizeFileName(nom)}${extname(chemin)}`);
    if (nouveau === chemin) return { status: 'saved', path: chemin, name: basename(chemin) };
    try {
      // Sous Windows, changer seulement les majuscules désigne le même fichier : ce n'est pas un doublon.
      const même = nouveau.toLowerCase() === chemin.toLowerCase();
      if (!même && (await fs.stat(nouveau).then(() => true, () => false))) return { status: 'error', message: `Un fichier « ${basename(nouveau)} » existe déjà dans ce dossier.` };
      await fs.rename(chemin, nouveau);
    } catch (erreur) {
      return { status: 'error', message: describeFsError(erreur) };
    }
    info.cheminsAutorisés.delete(chemin);
    info.cheminsAutorisés.add(nouveau);
    await ctx.versions?.renommer(chemin, nouveau);
    await ctx.recents.remove(chemin);
    await ctx.recents.add(nouveau, basename(nouveau));
    ctx.reconstruireMenu();
    return { status: 'saved', path: nouveau, name: basename(nouveau) };
  });

  ipcMain.on(IPC.reveal, (événement, chemin: unknown) => {
    const info = fenêtreDe(événement);
    if (typeof chemin === 'string' && (info.cheminsAutorisés.has(chemin) || ctx.recents.has(chemin))) shell.showItemInFolder(chemin);
  });

  ipcMain.handle(IPC.listVersions, async (événement, chemin: unknown): Promise<VersionEntry[]> => {
    const info = fenêtreDe(événement);
    if (typeof chemin !== 'string' || !info.cheminsAutorisés.has(chemin)) return [];
    return (await ctx.versions?.list(chemin)) ?? [];
  });

  ipcMain.handle(IPC.readVersion, async (événement, chemin: unknown, id: unknown): Promise<OpenOutcome> => {
    const info = fenêtreDe(événement);
    if (typeof chemin !== 'string' || typeof id !== 'string' || !info.cheminsAutorisés.has(chemin) || !ctx.versions) {
      return { status: 'error', message: 'Cette version est introuvable.' };
    }
    try {
      return { status: 'opened', file: { path: chemin, name: basename(chemin), bytes: await ctx.versions.read(chemin, id) } };
    } catch (erreur) {
      return { status: 'error', message: describeFsError(erreur) };
    }
  });

  ipcMain.handle(IPC.save, async (événement, demande: unknown): Promise<SaveOutcome> => {
    const info = fenêtreDe(événement);
    const requête = validerEnregistrement(demande);
    if (!requête) return { status: 'error', message: "La demande d'enregistrement est invalide." };
    const extension = KIND_INFO[requête.kind].extension;
    let chemin = requête.path && info.cheminsAutorisés.has(requête.path) && correspond(requête.path, requête.kind) ? requête.path : null;
    const enPlace = chemin !== null;
    if (!chemin) {
      const choix = await dialog.showSaveDialog(info.fenêtre, {
        title: estNatif(requête.kind) ? 'Enregistrer le document' : 'Exporter le document',
        defaultPath: join(dossierCourant(), sanitizeFileName(requête.suggestedName)),
        filters: [{ name: KIND_INFO[requête.kind].label, extensions: [extension] }],
      });
      if (choix.canceled || !choix.filePath) return { status: 'cancelled' };
      chemin = ensureExtension(choix.filePath, extension);
      dernierDossier = dirname(chemin);
    }
    await ctx.versions?.garder(chemin); // l'ancien contenu reste dans l'historique
    try {
      await writeFileAtomic(chemin, requête.bytes);
    } catch (erreur) {
      return { status: 'error', message: describeFsError(erreur) };
    }
    if (enPlace || estNatif(requête.kind)) {
      info.cheminsAutorisés.add(chemin);
      await ctx.recents.add(chemin, basename(chemin));
      ctx.reconstruireMenu();
    }
    return { status: 'saved', path: chemin, name: basename(chemin) };
  });

  ipcMain.handle(IPC.exportPdf, async (événement, nomSuggéré: unknown): Promise<SaveOutcome> => {
    const info = fenêtreDe(événement);
    const nom = sanitizeFileName(typeof nomSuggéré === 'string' ? nomSuggéré : 'Document.pdf');
    const choix = await dialog.showSaveDialog(info.fenêtre, {
      title: 'Exporter en PDF',
      defaultPath: join(dossierCourant(), nom),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (choix.canceled || !choix.filePath) return { status: 'cancelled' };
    const chemin = ensureExtension(choix.filePath, 'pdf');
    try {
      const pdf = await info.fenêtre.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true });
      await writeFileAtomic(chemin, pdf);
    } catch (erreur) {
      return { status: 'error', message: describeFsError(erreur) };
    }
    dernierDossier = dirname(chemin);
    return { status: 'saved', path: chemin, name: basename(chemin) };
  });

  ipcMain.on(IPC.print, (événement) => {
    fenêtreDe(événement).fenêtre.webContents.print({ printBackground: true });
  });

  ipcMain.handle(IPC.listRecents, (événement) => {
    fenêtreDe(événement);
    return ctx.recents.entries();
  });

  ipcMain.on(IPC.windowState, (événement, valeur: unknown) => {
    const info = fenêtreDe(événement);
    const état = validerÉtat(valeur);
    if (!état) return;
    info.état = état;
    if (info.app !== état.app) {
      info.app = état.app ?? null;
      appliquerMenu(info); // chaque application a ses propres menus
    }
    info.fenêtre.setTitle(état.id === 'accueil' ? fr.app : `${état.dirty ? '• ' : ''}${état.name} — ${fr.app}`);
  });

  ipcMain.handle(IPC.writeRecovery, async (événement, id: unknown, nom: unknown, octets: unknown, app: unknown) => {
    fenêtreDe(événement);
    if (typeof id !== 'string' || typeof nom !== 'string' || !(octets instanceof Uint8Array) || octets.byteLength > TAILLE_MAX_DOCUMENT) {
      throw new Error('Demande de récupération invalide.');
    }
    const extension = KIND_INFO[NATIVE_KIND[isAppKind(app) ? app : 'text']].extension;
    await ctx.recovery.write(id, nom.slice(0, 200), octets, extension);
  });

  ipcMain.handle(IPC.clearRecovery, async (événement, id: unknown) => {
    fenêtreDe(événement);
    if (typeof id !== 'string') throw new Error('Demande de récupération invalide.');
    await ctx.recovery.clear(id);
  });

  ipcMain.on(IPC.closeWindow, (événement) => {
    const info = fenêtreDe(événement);
    info.peutFermer = true;
    info.fenêtre.close();
  });

  ipcMain.on(IPC.openExternal, (événement, url: unknown) => {
    fenêtreDe(événement);
    if (typeof url === 'string') ouvrirLienExterne(url);
  });
}
