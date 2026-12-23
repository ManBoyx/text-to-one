import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { extname, join } from 'node:path';
import type { VersionEntry } from '../shared/bridge';

const VERSIONS_MAX = 30;
const TAILLE_MAX = 60 * 1024 * 1024;
const TOTAL_MAX = 300 * 1024 * 1024;
/** Deux enregistrements rapprochés ne donnent qu'une version : sinon l'historique se remplirait en quelques minutes. */
const INTERVALLE = 5 * 60 * 1000;
const ID_VALIDE = /^\d{10,16}\.[a-z0-9]{1,10}$/;

/**
 * L'historique des versions : avant de remplacer un fichier, l'application en garde l'ancien contenu.
 * C'est aussi le filet de sécurité quand on enregistre par-dessus un document Word ou Excel.
 */
export class VersionStore {
  /** Les fichiers déjà protégés depuis le démarrage : le premier remplacement est toujours gardé, même tout de suite après un autre. */
  private readonly vus = new Set<string>();

  constructor(
    private readonly dossier: string,
    private readonly maintenant: () => number = Date.now,
  ) {}

  private dossierDe(chemin: string): string {
    return join(this.dossier, createHash('sha256').update(chemin).digest('hex').slice(0, 32));
  }

  /** Garde le contenu actuel du fichier, avant qu'il soit remplacé. Une erreur ici ne doit jamais empêcher d'enregistrer. */
  async garder(chemin: string): Promise<void> {
    try {
      const infos = await fs.stat(chemin);
      if (!infos.isFile() || infos.size === 0 || infos.size > TAILLE_MAX) return;
      const versions = await this.list(chemin);
      const premier = !this.vus.has(chemin);
      this.vus.add(chemin);
      if (!premier && versions.length && this.maintenant() - versions[0].date < INTERVALLE) return;
      const dossier = this.dossierDe(chemin);
      await fs.mkdir(dossier, { recursive: true });
      const extension = extname(chemin).slice(1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      await fs.copyFile(chemin, join(dossier, `${this.maintenant()}.${extension}`));
      await this.alléger(chemin);
    } catch {
      // Le fichier n'existe pas encore, ou le disque refuse : on enregistre quand même.
    }
  }

  async list(chemin: string): Promise<VersionEntry[]> {
    const dossier = this.dossierDe(chemin);
    const noms = await fs.readdir(dossier).catch(() => [] as string[]);
    const versions: VersionEntry[] = [];
    for (const id of noms.filter((n) => ID_VALIDE.test(n))) {
      const infos = await fs.stat(join(dossier, id)).catch(() => null);
      if (infos) versions.push({ id, date: Number(id.split('.')[0]), size: infos.size });
    }
    return versions.sort((a, b) => b.date - a.date);
  }

  async read(chemin: string, id: string): Promise<Uint8Array> {
    if (!ID_VALIDE.test(id)) throw new Error('Cette version est introuvable.');
    return new Uint8Array(await fs.readFile(join(this.dossierDe(chemin), id)));
  }

  /** Quand le document est renommé, son historique le suit. */
  async renommer(ancien: string, nouveau: string): Promise<void> {
    await fs.rename(this.dossierDe(ancien), this.dossierDe(nouveau)).catch(() => undefined);
  }

  private async alléger(chemin: string): Promise<void> {
    let total = 0;
    const versions = await this.list(chemin);
    for (const [i, version] of versions.entries()) {
      total += version.size;
      if (i >= VERSIONS_MAX || (i > 0 && total > TOTAL_MAX)) await fs.rm(join(this.dossierDe(chemin), version.id), { force: true });
    }
  }
}
