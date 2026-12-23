import type { Page } from '@playwright/test';

export interface OptionsPont {
  /** Ce que le processus principal répondrait à « init » : { type: 'new' }, un fichier… (octets en tableau de nombres). */
  init?: unknown;
  recents?: { path: string; name: string; date?: number }[];
}

export interface Journal {
  enregistrements: { path: string | null; suggestedName: string; kind: string; taille: number; signature: string; octets: number[] }[];
  états: { id: string; name: string; dirty: boolean; path: string | null }[];
  secours: { id: string; name: string; taille: number }[];
  effacés: string[];
  fermetures: number;
  liens: string[];
  pdf: string[];
  impressions: number;
  choix: { suggestedName: string; kinds: string[] }[];
  demandes: { type: string; app?: string; template?: string }[];
  oubliés: string[];
  renommages: [string, string][];
  contextes: { id?: string; label?: string }[][];
}

/** Installe dans la page un faux pont qui remplace celui du processus principal, et note ce qu'on lui demande. */
export async function installerFauxPont(page: Page, options: OptionsPont = {}): Promise<void> {
  await page.addInitScript((opts) => {
    type Rappel = (valeur: unknown) => void;
    const menus: Rappel[] = [];
    const ouvertures: Rappel[] = [];
    const contextes: Rappel[] = [];
    // Playwright transmet les octets sous forme de tableaux de nombres : on les remet en Uint8Array.
    const octets = (v: any) => {
      if (v?.file && Array.isArray(v.file.bytes)) v.file.bytes = Uint8Array.from(v.file.bytes);
      if (v && Array.isArray(v.bytes)) v.bytes = Uint8Array.from(v.bytes);
      return v;
    };
    const journal = { enregistrements: [] as any[], états: [] as any[], secours: [] as any[], effacés: [] as string[], fermetures: 0, liens: [] as string[], pdf: [] as string[], impressions: 0, choix: [] as any[], demandes: [] as any[], oubliés: [] as string[], renommages: [] as any[], contextes: [] as any[] };
    const scénario: any = {
      prochainEnregistrement: { status: 'saved', path: '/docs/essai.tto', name: 'essai.tto' },
      prochaineOuverture: { status: 'cancelled' },
      /** null : le premier format proposé, dans /docs/essai.<extension>. */
      prochainChoix: null,
      versions: [],
    };
    (window as any).__faux = {
      journal,
      scénario,
      menu: (action: string) => menus.forEach((rappel) => rappel(action)),
      contexte: (id: string) => contextes.forEach((rappel) => rappel(id)),
      ouvrir: (demande: unknown) => ouvertures.forEach((rappel) => rappel(octets(demande))),
    };
    (window as any).tto = {
      init: async () => octets(opts.init ?? null),
      openDialog: async () => octets(scénario.prochaineOuverture),
      readRecent: async () => octets(scénario.prochaineOuverture),
      forgetRecent: async (chemin: string) => {
        journal.oubliés.push(chemin);
      },
      request: (demande: unknown) => {
        journal.demandes.push(demande);
      },
      pickSavePath: async (demande: any) => {
        journal.choix.push(demande);
        const kind = demande.kinds[0];
        return scénario.prochainChoix ?? { status: 'picked', path: `/docs/essai.${kind}`, name: `essai.${kind}`, kind };
      },
      rename: async (chemin: string, nom: string) => {
        journal.renommages.push([chemin, nom]);
        const nouveau = nom + chemin.slice(chemin.lastIndexOf('.'));
        return { status: 'saved', path: `/docs/${nouveau}`, name: nouveau };
      },
      reveal: () => undefined,
      listVersions: async () => scénario.versions,
      readVersion: async () => octets(scénario.prochaineOuverture),
      save: async (demande: any) => {
        journal.enregistrements.push({
          path: demande.path,
          suggestedName: demande.suggestedName,
          kind: demande.kind,
          taille: demande.bytes.length,
          signature: String.fromCharCode(demande.bytes[0], demande.bytes[1]),
          octets: Array.from(demande.bytes),
        });
        return scénario.prochainEnregistrement;
      },
      exportPdf: async (nom: string) => {
        journal.pdf.push(nom);
        return { status: 'saved', path: `/docs/${nom}`, name: nom };
      },
      print: () => {
        journal.impressions++;
      },
      listRecents: async () => opts.recents ?? [],
      setWindowState: (état: unknown) => {
        journal.états.push(état);
      },
      writeRecovery: async (id: string, name: string, octetsÉcrits: Uint8Array) => {
        journal.secours.push({ id, name, taille: octetsÉcrits.length });
      },
      clearRecovery: async (id: string) => {
        journal.effacés.push(id);
      },
      closeWindow: () => {
        journal.fermetures++;
      },
      openExternal: (url: string) => {
        journal.liens.push(url);
      },
      prepareContextMenu: (lignes: unknown[]) => {
        journal.contextes.push(lignes);
      },
      onContextAction: (rappel: Rappel) => {
        contextes.push(rappel);
      },
      onMenu: (rappel: Rappel) => {
        menus.push(rappel);
      },
      onOpenRequest: (rappel: Rappel) => {
        ouvertures.push(rappel);
      },
    };
  }, options);
}

export const journal = (page: Page): Promise<Journal> => page.evaluate(() => (window as any).__faux.journal);
export const envoyerMenu = (page: Page, action: string): Promise<void> => page.evaluate((a) => (window as any).__faux.menu(a), action);
/** Choisit une ligne ajoutée au menu du clic droit, d'après son libellé. */
export const choisirContexte = (page: Page, libellé: string): Promise<void> =>
  page.evaluate((cherché) => {
    const chercher = (lignes: any[]): string | undefined => lignes.map((l) => (l.label === cherché ? l.id : chercher(l.sub ?? []))).find(Boolean);
    const id = chercher((window as any).__faux.journal.contextes.at(-1) ?? []);
    if (!id) throw new Error(`« ${cherché} » absent du clic droit`);
    (window as any).__faux.contexte(id);
  }, libellé);
export const règler = (page: Page, nom: string, valeur: unknown): Promise<void> =>
  page.evaluate(([n, v]) => { (window as any).__faux.scénario[n as string] = v; }, [nom, valeur]);

/** Choisit une valeur dans une liste du ruban (police, taille, style…). */
export async function choisirDansListe(page: Page, liste: string, valeur: string): Promise<void> {
  await page.locator(`${liste} .liste-chevron`).click();
  await page.locator(`.liste-option[data-valeur="${valeur.replace(/"/g, '\\"')}"]`).click();
}

/** Ouvre la palette d'un bouton de couleur du ruban et choisit une teinte. */
export async function choisirCouleur(page: Page, bouton: string, couleur: string): Promise<void> {
  await page.locator(`${bouton} .rb-flèche`).click();
  await page.locator('.color-popup').getByRole('button', { name: couleur, exact: true }).first().click();
}

/** Passe à un onglet du ruban. */
export const ongletDuRuban = (page: Page, id: string): Promise<void> => page.locator(`.rb-onglet[data-onglet="${id}"]`).click();

/** Clique un bouton du ruban, en ouvrant d'abord l'onglet où il est rangé. */
export async function cliquer(page: Page, sélecteur: string): Promise<void> {
  const cible = page.locator(sélecteur).first();
  const onglet = await cible.evaluate((e) => {
    const panneau = e.closest<HTMLElement>('.rb-panneau');
    return panneau?.hidden ? panneau.id.replace('panneau-', '') : null;
  });
  if (onglet) await ongletDuRuban(page, onglet);
  await cible.click();
}
