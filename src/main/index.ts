import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import { fr } from '../renderer/fr';
import { APP_EXTENSIONS, OPENABLE_EXTENSIONS, type AppKind } from '../shared/kinds';
import { boîteOuvrir, enregistrerIpc, lireDocument, type ContexteIpc } from './ipc';
import { construireMenu } from './menu';
import { RecentsStore, fileStorage } from './recents';
import { RecoveryStore } from './recovery';
import { vérifierMisesÀJour, type DépendancesMisesÀJour } from './update-flow';
import { StockageMisesÀJour } from './update-settings';
import { VersionStore } from './versions';
import { appliquerMenu, créerFenêtre, définirFournisseurDeMenu, envoyerAction, fenêtreCible, initialiserFenêtres, ouvrirDemande, toutesLesFenêtres } from './windows';

const URL_DÉPÔT = 'https://github.com/ManBoyx/text-to-one';

// Les tests de l'application isolent ses données dans un dossier à part.
if (process.env.TTO_USER_DATA) app.setPath('userData', process.env.TTO_USER_DATA);
app.setAppUserModelId('io.github.manboyx.texttoone');

/** Les documents donnés en argument (double-clic dans l'explorateur). */
async function cheminsDocuments(argv: string[]): Promise<string[]> {
  const motif = new RegExp(`\\.(${OPENABLE_EXTENSIONS.join('|')})$`, 'i');
  // Certains bureaux Linux donnent une adresse file:// au lieu d'un chemin.
  const chemin = (a: string): string => { try { return a.startsWith('file://') ? fileURLToPath(a) : a; } catch { return a; } };
  const candidats = argv.slice(process.defaultApp ? 2 : 1).map(chemin).filter((a) => !a.startsWith('-') && motif.test(a));
  const existants: string[] = [];
  for (const chemin of candidats) {
    if (await fs.stat(chemin).then((s) => s.isFile(), () => false)) existants.push(chemin);
  }
  return existants;
}

async function démarrer(): Promise<void> {
  await app.whenReady();
  const données = app.getPath('userData');
  const recents = new RecentsStore(fileStorage(join(données, 'recents.json')));
  await recents.load();
  const recovery = new RecoveryStore(join(données, 'recovery'));
  initialiserFenêtres(recovery);
  const misesÀJour = new StockageMisesÀJour(join(données, 'mises-a-jour.json'));
  await misesÀJour.charger();
  const dépendancesMisesÀJour = (): DépendancesMisesÀJour => ({
    versionInstallée: app.getVersion(),
    titre: fr.app,
    stockage: misesÀJour,
    appImage: process.env.APPIMAGE,
    afficher: (options) => {
      const cible = fenêtreCible();
      return cible ? dialog.showMessageBox(cible, options) : dialog.showMessageBox(options);
    },
    ouvrirPage: (url) => void shell.openExternal(url),
    progression: (fraction) => {
      for (const fenêtre of BrowserWindow.getAllWindows()) fenêtre.setProgressBar(fraction);
    },
    redémarrer: (fichier) => {
      app.relaunch({ execPath: fichier });
      app.quit();
    },
  });

  const fabriquerMenu = (application: AppKind | null) =>
    construireMenu({
      récents: recents.entries(),
      envoyer: envoyerAction,
      nouveau: (type) => void créerFenêtre({ type: 'new', app: type }),
      ouvrir: () => void ouvrirDepuisBoîte(),
      ouvrirRécent: (chemin) => void ouvrirChemin(chemin),
      àPropos: () => void afficherÀPropos(),
      codeSource: () => void shell.openExternal(URL_DÉPÔT),
      chercherMiseÀJour: () => void vérifierMisesÀJour(dépendancesMisesÀJour(), true),
      vérificationAuto: misesÀJour.lire().auto,
      basculerVérificationAuto: () => {
        void misesÀJour.modifier({ auto: !misesÀJour.lire().auto }).then(() => reconstruireMenu());
      },
      développement: !app.isPackaged,
      app: application,
    });
  // Chaque fenêtre a les menus de son application ; la liste des récents se met à jour dans toutes.
  définirFournisseurDeMenu(fabriquerMenu);
  const reconstruireMenu = () => {
    Menu.setApplicationMenu(fabriquerMenu('text'));
    for (const info of toutesLesFenêtres()) appliquerMenu(info);
  };
  const contexte: ContexteIpc = {
    recents,
    recovery,
    reconstruireMenu,
    versions: new VersionStore(join(données, 'versions')),
    demander: (demande, fenêtre) => {
      if (demande.type === 'new') ouvrirDemande(demande, fenêtre);
      else if (demande.type === 'open') void ouvrirDepuisBoîte(fenêtre);
      else if (demande.type === 'recent') void ouvrirChemin(demande.path);
      else if (demande.type === 'about') void afficherÀPropos();
      else void vérifierMisesÀJour(dépendancesMisesÀJour(), true);
    },
  };

  async function ouvrirChemin(chemin: string): Promise<void> {
    const résultat = await lireDocument(chemin, contexte);
    if (résultat.status === 'opened') ouvrirDemande({ type: 'file', file: résultat.file }, fenêtreCible());
    else if (résultat.status === 'error') void dialog.showMessageBox({ type: 'error', title: fr.app, message: 'Impossible d’ouvrir ce document.', detail: résultat.message });
  }

  async function ouvrirDepuisBoîte(cible: BrowserWindow | null = fenêtreCible()): Promise<void> {
    const résultat = await boîteOuvrir(cible, contexte);
    if (résultat.status === 'opened') ouvrirDemande({ type: 'file', file: résultat.file }, cible);
    else if (résultat.status === 'error') void dialog.showMessageBox({ type: 'error', title: fr.app, message: 'Impossible d’ouvrir ce document.', detail: résultat.message });
  }

  async function afficherÀPropos(): Promise<void> {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'À propos',
      message: fr.app,
      detail: `Version ${app.getVersion()}\n\nSuite bureautique libre (texte, tableur et présentations), sous licence GPL-3.0.\n\n${URL_DÉPÔT}`,
      buttons: ['Fermer', 'Code source'],
      defaultId: 0,
    });
    if (response === 1) void shell.openExternal(URL_DÉPÔT);
  }

  /** Après une fermeture inattendue : propose de retrouver les documents non enregistrés. */
  async function proposerRécupération(): Promise<number> {
    const brouillons = await recovery.list();
    if (!brouillons.length) return 0;
    const { response } = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Récupérer', 'Supprimer'],
      defaultId: 0,
      cancelId: 1,
      title: fr.app,
      message:
        brouillons.length === 1
          ? 'Un document non enregistré a été retrouvé après une fermeture inattendue.'
          : `${brouillons.length} documents non enregistrés ont été retrouvés après une fermeture inattendue.`,
      detail: 'Veux-tu les récupérer ?',
    });
    if (response !== 0) {
      await recovery.clearAll();
      return 0;
    }
    for (const b of brouillons) {
      const type = (Object.keys(APP_EXTENSIONS) as AppKind[]).find((a) => APP_EXTENSIONS[a][0] === b.ext) ?? 'text';
      créerFenêtre({ type: 'recovered', id: b.id, name: b.name, app: type, bytes: b.bytes });
    }
    return brouillons.length;
  }

  enregistrerIpc(contexte);
  reconstruireMenu();
  app.on('window-all-closed', () => app.quit());
  app.on('second-instance', (_événement, argv) => {
    void (async () => {
      const chemins = await cheminsDocuments(argv);
      if (chemins.length) {
        for (const chemin of chemins) await ouvrirChemin(chemin);
        return;
      }
      const fenêtre = fenêtreCible();
      if (!fenêtre) créerFenêtre();
      else {
        if (fenêtre.isMinimized()) fenêtre.restore();
        fenêtre.focus();
      }
    })();
  });

  const récupérés = await proposerRécupération();
  const chemins = await cheminsDocuments(process.argv);
  for (const chemin of chemins) await ouvrirChemin(chemin);
  if (!récupérés && !chemins.length && !BrowserWindow.getAllWindows().length) créerFenêtre();

  // Une vérification par jour, discrète, seulement dans l'application installée (pas en développement ni dans les tests).
  if (app.isPackaged && !process.env.TTO_USER_DATA && misesÀJour.àVérifier()) {
    setTimeout(() => void vérifierMisesÀJour(dépendancesMisesÀJour(), false), 8000);
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else void démarrer();
