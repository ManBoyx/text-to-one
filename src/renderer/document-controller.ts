import type { JSONContent } from '@tiptap/core';
import type { DocumentCodec } from '../formats/codec';
import { FormatError, textCodec } from '../formats';
import { MotDePasseRequis } from '../formats/errors';
import type { Modèle } from '../modeles';
import type { Bridge, OpenedFile, SaveOutcome } from '../shared/bridge';
import { KIND_INFO, NATIVE_KIND, SAVE_KINDS, kindForFileName, type AppKind, type SaveKind } from '../shared/kinds';
import { stripExtension } from '../shared/names';
import { PROTÉGEABLES, déprotéger, estProtégé, protéger } from '../formats/protection';
import { fr } from './fr';
import { préférences } from './ui/preferences';

export interface Notice {
  kind: 'info' | 'warning' | 'error';
  text: string;
}

export interface DocState {
  name: string;
  dirty: boolean;
  path: string | null;
  /** Le type du fichier dans lequel « Enregistrer » écrit. */
  kind: SaveKind;
  /** Vrai pendant l'écriture du fichier. */
  saving: boolean;
  /** Vrai si le document s'enregistre chiffré, avec un mot de passe. */
  protégé: boolean;
}

/** « garder » le format du fichier malgré ce qui s'y perd, passer au format « propre » de l'application, ou renoncer (null). */
export type ChoixDeFormat = 'garder' | 'propre' | null;

export interface ControllerDeps<Doc = JSONContent> {
  bridge: Bridge;
  /** Comment lire et écrire les documents de l'application ; le traitement de texte par défaut. */
  codec?: DocumentCodec<Doc>;
  getDoc: () => Doc;
  setDoc: (doc: Doc) => void;
  notify: (notice: Notice) => void;
  onState?: (state: DocState) => void;
  newId?: () => string;
  /** Demande quoi faire quand le format du fichier ne garde pas tout. Sans réponse possible, on garde le format. */
  confirmerFormat?: (info: { kind: SaveKind; pertes: string[] }) => Promise<ChoixDeFormat>;
  /** Demande le mot de passe d'un fichier protégé ; null si l'utilisateur renonce. */
  demanderMotDePasse?: (info: { nom: string; refusé: boolean }) => Promise<string | null>;
}

/** Excel chiffre avec ce mot de passe connu de tous les classeurs seulement « protégés en écriture » : inutile de le demander. */
const MOT_DE_PASSE_D_EXCEL = 'VelvetSweatshop';

const messageDe = (erreur: unknown, défaut: string): string => (erreur instanceof Error ? erreur.message : défaut);

/** Le document courant d'une fenêtre : son nom, son chemin, s'il est modifié, et tout ce qu'on peut en faire. */
export class DocumentController<Doc = JSONContent> {
  readonly id: string;
  readonly app: AppKind;
  private readonly codec: DocumentCodec<Doc>;
  private readonly natif: SaveKind;
  private path: string | null = null;
  private name: string = fr.untitled;
  private kind: SaveKind;
  private dirty = false;
  private saving = false;
  private révision = 0;
  private minuteur: ReturnType<typeof setInterval> | null = null;
  /** Ce que l'ouverture n'a pas su reprendre : réécrire le fichier l'effacerait. */
  private pertesÀLOuverture: string[] = [];
  /** L'utilisateur a accepté d'écrire dans ce format : on ne lui redemande pas. */
  private formatAccepté = false;
  private motDePasse: string | null = null;

  constructor(private readonly deps: ControllerDeps<Doc>) {
    this.id = (deps.newId ?? (() => crypto.randomUUID()))();
    this.codec = deps.codec ?? (textCodec as unknown as DocumentCodec<Doc>);
    this.app = this.codec.app;
    this.natif = NATIVE_KIND[this.app];
    this.kind = this.natif;
    this.publier();
  }

  get state(): DocState {
    return { name: this.name, dirty: this.dirty, path: this.path, kind: this.kind, saving: this.saving, protégé: this.motDePasse !== null };
  }

  /** À appeler à chaque modification faite par l'utilisateur. */
  markDirty(): void {
    this.révision++;
    if (this.dirty) return;
    this.dirty = true;
    this.publier();
  }

  /** Part d'un modèle : le document prend son contenu et reste « neuf ». */
  openTemplate(modèle: Modèle): void {
    this.deps.setDoc(modèle.créer() as Doc);
    this.name = modèle.titre;
    this.dirty = false;
    this.révision++;
    this.publier();
  }

  async open(fichier: OpenedFile): Promise<boolean> {
    try {
      const ouvert = await this.déverrouiller(fichier.name, fichier.bytes);
      if (!ouvert) return false;
      const lu = await this.décoder(fichier.name, ouvert.octets);
      if (!lu) return false;
      const { doc, warnings, native } = lu;
      this.deps.setDoc(doc);
      this.motDePasse = ouvert.motDePasse;
      // Un format qu'on ne sait pas réécrire (.doc, .pdf…) n'a pas de chemin : Enregistrer proposera un nouveau fichier.
      const kind = native ? this.natif : kindForFileName(fichier.name, this.app);
      this.path = kind ? fichier.path : null;
      this.kind = kind ?? this.natif;
      this.pertesÀLOuverture = native ? [] : warnings;
      this.formatAccepté = false;
      this.name = stripExtension(fichier.name);
      this.dirty = false;
      this.révision++;
      this.publier();
      for (const texte of warnings) this.deps.notify({ kind: 'warning', text: texte });
      return true;
    } catch (erreur) {
      if (!(erreur instanceof FormatError)) console.error(erreur);
      const message = erreur instanceof FormatError ? erreur.message : fr.errors.openUnknown;
      this.deps.notify({ kind: 'error', text: message });
      return false;
    }
  }

  /** Rend le contenu lisible, en demandant le mot de passe s'il en faut un ; null si l'utilisateur renonce. */
  private async déverrouiller(nom: string, octets: Uint8Array): Promise<{ octets: Uint8Array; motDePasse: string | null } | null> {
    if (!(await estProtégé(octets))) return { octets, motDePasse: null };
    for (const connu of [this.motDePasse, MOT_DE_PASSE_D_EXCEL]) {
      const clair = connu === null ? null : await déprotéger(octets, connu);
      if (clair) return { octets: clair, motDePasse: connu === MOT_DE_PASSE_D_EXCEL ? null : connu };
    }
    for (let refusé = false; ; refusé = true) {
      const motDePasse = await this.demander(nom, refusé);
      if (motDePasse === null) return null;
      const clair = await déprotéger(octets, motDePasse);
      if (clair) return { octets: clair, motDePasse };
    }
  }

  private async demander(nom: string, refusé: boolean): Promise<string | null> {
    return (this.deps.demanderMotDePasse ?? (await import('./ui/mot-de-passe')).demanderMotDePasse)({ nom, refusé });
  }

  /** Lit le document ; un PDF protégé ne se déchiffre qu'à la lecture, d'où cette seconde demande. */
  private async décoder(nom: string, octets: Uint8Array): Promise<Awaited<ReturnType<DocumentCodec<Doc>['decode']>> | null> {
    let motDePasse: string | undefined;
    for (let refusé = false; ; refusé = true) {
      try {
        return await this.codec.decode(nom, octets, motDePasse);
      } catch (erreur) {
        if (!(erreur instanceof MotDePasseRequis)) throw erreur;
      }
      const réponse = await this.demander(nom, refusé);
      if (réponse === null) return null;
      motDePasse = réponse;
    }
  }

  /** Choisit le mot de passe des prochains enregistrements, ou le retire (null). */
  définirMotDePasse(motDePasse: string | null): void {
    this.motDePasse = motDePasse;
    this.formatAccepté = false; // un format accepté plus tôt ne sait peut-être pas protéger
    this.markDirty();
    this.publier();
  }

  private async encoder(kind: SaveKind, doc = this.deps.getDoc()): Promise<Uint8Array> {
    const octets = await this.codec.encode(kind, doc, this.name);
    return this.motDePasse !== null && PROTÉGEABLES.includes(kind) ? protéger(octets, this.motDePasse) : octets;
  }

  /** Un brouillon retrouvé après une fermeture inattendue : modifié, et sans chemin. */
  async openRecovered(nom: string, octets: Uint8Array): Promise<boolean> {
    const ouvert = await this.open({ path: '', name: `${nom}.${KIND_INFO[this.natif].extension}`, bytes: octets });
    if (ouvert) {
      this.path = null;
      this.dirty = true;
      this.publier();
    }
    return ouvert;
  }

  /** Remet une version précédente à l'écran ; le fichier ne change que si l'utilisateur enregistre ensuite. */
  async openVersion(id: string): Promise<boolean> {
    if (!this.path) return false;
    const résultat = await this.deps.bridge.readVersion(this.path, id);
    if (résultat.status !== 'opened') {
      if (résultat.status === 'error') this.deps.notify({ kind: 'error', text: résultat.message });
      return false;
    }
    try {
      const ouvert = await this.déverrouiller(résultat.file.name, résultat.file.bytes);
      if (!ouvert) return false;
      this.deps.setDoc((await this.codec.decode(résultat.file.name, ouvert.octets)).doc);
    } catch (erreur) {
      this.deps.notify({ kind: 'error', text: messageDe(erreur, fr.errors.openUnknown) });
      return false;
    }
    this.markDirty();
    this.deps.notify({ kind: 'info', text: fr.notice.versionOpened });
    return true;
  }

  /** Change le nom du document ; s'il est déjà enregistré, son fichier est renommé. */
  async rename(nom: string): Promise<boolean> {
    if (!this.path) {
      this.name = nom;
      this.publier();
      return true;
    }
    const résultat = await this.deps.bridge.rename(this.path, nom);
    if (résultat.status === 'error') this.deps.notify({ kind: 'error', text: résultat.message });
    if (résultat.status !== 'saved') return false;
    this.path = résultat.path;
    this.name = stripExtension(résultat.name);
    this.publier();
    return true;
  }

  /** Ce que ce format ne garderait pas du document. */
  private pertesVers(kind: SaveKind): string[] {
    if (kind === this.natif) return [];
    return [...(this.codec.pertes?.(kind, this.deps.getDoc()) ?? []), ...(this.motDePasse !== null && !PROTÉGEABLES.includes(kind) ? [fr.notice.passwordLost] : [])];
  }
  private pertes(): string[] {
    return this.kind === this.natif ? [] : [...new Set([...this.pertesÀLOuverture, ...this.pertesVers(this.kind)])];
  }

  async save(): Promise<boolean> {
    if (!this.path) return this.saveAs();
    if (this.kind !== this.natif && !this.formatAccepté) {
      const pertes = this.pertes();
      if (pertes.length || KIND_INFO[this.kind].fidélité === 'partielle') {
        const choix = this.deps.confirmerFormat ? await this.deps.confirmerFormat({ kind: this.kind, pertes }) : 'garder';
        if (choix === null) return false;
        if (choix === 'propre') return this.saveAs([this.natif]);
      }
      this.formatAccepté = true;
    }
    return this.écrire(this.path, this.kind);
  }

  /** Demande où enregistrer ; `kinds` limite les formats proposés (le premier est celui par défaut). */
  async saveAs(kinds?: SaveKind[]): Promise<boolean> {
    const proposés = kinds ?? [this.kind, ...SAVE_KINDS[this.app].filter((k) => k !== this.kind)];
    try {
      const choix = await this.deps.bridge.pickSavePath({ suggestedName: `${this.name}.${KIND_INFO[proposés[0]].extension}`, kinds: proposés });
      if (choix.status === 'error') this.deps.notify({ kind: 'error', text: fr.errors.save(choix.message) });
      if (choix.status !== 'picked') return false;
      const pertes = this.pertesVers(choix.kind);
      if (!(await this.écrire(choix.path, choix.kind))) return false;
      this.formatAccepté = true;
      this.pertesÀLOuverture = [];
      if (pertes.length) this.deps.notify({ kind: 'warning', text: fr.notice.lost(KIND_INFO[choix.kind].label, pertes) });
      return true;
    } catch (erreur) {
      this.deps.notify({ kind: 'error', text: fr.errors.save(messageDe(erreur, fr.errors.unknown)) });
      return false;
    }
  }

  private async écrire(chemin: string, kind: SaveKind): Promise<boolean> {
    const révisionEnvoyée = this.révision;
    this.saving = true;
    this.publier();
    try {
      const octets = await this.encoder(kind);
      const résultat = await this.deps.bridge.save({ path: chemin, suggestedName: `${this.name}.${KIND_INFO[kind].extension}`, kind, bytes: octets });
      this.saving = false;
      if (résultat.status !== 'saved') {
        this.publier();
        if (résultat.status === 'error') this.deps.notify({ kind: 'error', text: fr.errors.save(résultat.message) });
        return false;
      }
      this.path = résultat.path;
      this.kind = kind;
      this.name = stripExtension(résultat.name);
      this.dirty = this.révision !== révisionEnvoyée; // le texte a pu changer pendant l'enregistrement
      this.publier();
      if (!this.dirty) await this.deps.bridge.clearRecovery(this.id).catch(() => undefined);
      return true;
    } catch (erreur) {
      this.saving = false;
      this.publier();
      this.deps.notify({ kind: 'error', text: fr.errors.save(messageDe(erreur, fr.errors.unknown)) });
      return false;
    }
  }

  async exportAs(kind: SaveKind): Promise<boolean> {
    try {
      const pertes = this.pertesVers(kind);
      const octets = await this.encoder(kind);
      const résultat = await this.deps.bridge.save({
        path: null,
        suggestedName: `${this.name}.${KIND_INFO[kind].extension}`,
        kind,
        bytes: octets,
      });
      const réussi = this.conclureExport(résultat);
      if (réussi && pertes.length) this.deps.notify({ kind: 'warning', text: fr.notice.lost(KIND_INFO[kind].label, pertes) });
      return réussi;
    } catch (erreur) {
      this.deps.notify({ kind: 'error', text: fr.errors.export(messageDe(erreur, fr.errors.unknown)) });
      return false;
    }
  }

  async exportPdf(): Promise<boolean> {
    try {
      const réussi = this.conclureExport(await this.deps.bridge.exportPdf(`${this.name}.pdf`));
      if (réussi && this.motDePasse !== null) this.deps.notify({ kind: 'warning', text: fr.notice.lost('PDF', [fr.notice.passwordLost]) });
      return réussi;
    } catch (erreur) {
      this.deps.notify({ kind: 'error', text: fr.errors.export(messageDe(erreur, fr.errors.unknown)) });
      return false;
    }
  }

  private conclureExport(résultat: SaveOutcome): boolean {
    if (résultat.status === 'cancelled') return false;
    if (résultat.status === 'error') {
      this.deps.notify({ kind: 'error', text: fr.errors.export(résultat.message) });
      return false;
    }
    this.deps.notify({ kind: 'info', text: fr.notice.exported(résultat.name) });
    return true;
  }

  startAutosave(intervalle = 30_000): void {
    this.stopAutosave();
    this.minuteur = setInterval(() => void this.entretenir(), intervalle);
  }

  stopAutosave(): void {
    if (this.minuteur) clearInterval(this.minuteur);
    this.minuteur = null;
  }

  dispose(): void {
    this.stopAutosave();
  }

  /** Toutes les 30 secondes : dans le fichier si l'enregistrement automatique est permis et sans perte, sinon un brouillon. */
  private async entretenir(): Promise<void> {
    if (!this.dirty || this.saving) return;
    const sansPerte = this.kind === this.natif || this.formatAccepté || (KIND_INFO[this.kind].fidélité === 'complète' && !this.pertes().length);
    if (this.path && préférences().enregistrementAuto && sansPerte && (await this.écrire(this.path, this.kind))) return;
    await this.brouillon();
  }

  private async brouillon(): Promise<void> {
    try {
      const octets = await this.encoder(this.natif);
      await this.deps.bridge.writeRecovery(this.id, this.name, octets, this.app);
    } catch {
      // Le brouillon n'est qu'un filet de sécurité : on ne dérange pas l'utilisateur s'il échoue.
    }
  }

  private publier(): void {
    this.deps.onState?.(this.state);
    this.deps.bridge.setWindowState({ id: this.id, name: this.name, dirty: this.dirty, path: this.path, app: this.app });
  }
}
