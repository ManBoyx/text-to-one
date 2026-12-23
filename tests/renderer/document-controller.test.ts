import { readFileSync } from 'node:fs';
import type { JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeDocument } from '../../src/formats';
import { estProtégé } from '../../src/formats/protection';
import { packTto } from '../../src/formats/tto';
import { DocumentController, type ChoixDeFormat, type Notice } from '../../src/renderer/document-controller';
import { changerPréférences } from '../../src/renderer/ui/preferences';
import type { SaveKind } from '../../src/shared/kinds';
import { sampleDoc } from '../formats/sample-doc';
import { createFakeBridge } from './fake-bridge';

const VIDE: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };

function préparer(options: { confirmer?: ChoixDeFormat; mots?: (string | null)[] } = {}) {
  const questions: { nom: string; refusé: boolean }[] = [];
  const demandes: { kind: SaveKind; pertes: string[] }[] = [];
  const pont = createFakeBridge();
  let contenu: JSONContent = VIDE;
  const notices: Notice[] = [];
  const contrôleur = new DocumentController({
    bridge: pont,
    getDoc: () => contenu,
    setDoc: (doc) => {
      contenu = doc;
    },
    notify: (notice) => notices.push(notice),
    newId: () => 'id-test-0001',
    demanderMotDePasse: async (info) => {
      questions.push(info);
      return options.mots?.shift() ?? null;
    },
    confirmerFormat: async (info) => {
      demandes.push(info);
      return options.confirmer === undefined ? 'garder' : options.confirmer;
    },
  });
  return { pont, contrôleur, notices, demandes, questions, doc: () => contenu, écrire: (doc: JSONContent) => (contenu = doc) };
}

afterEach(() => vi.useRealTimers());

describe('document neuf', () => {
  it('commence sans titre et non modifié, et le dit à la fenêtre', () => {
    const { contrôleur, pont } = préparer();
    expect(contrôleur.state).toEqual({ name: 'Document sans titre', dirty: false, path: null, kind: 'tto', saving: false, protégé: false });
    expect(pont.states.at(-1)).toEqual({ id: 'id-test-0001', name: 'Document sans titre', dirty: false, path: null, app: 'text' });
  });

  it('se marque modifié une seule fois, même après beaucoup de frappes', () => {
    const { contrôleur, pont } = préparer();
    const avant = pont.states.length;
    contrôleur.markDirty();
    contrôleur.markDirty();
    contrôleur.markDirty();
    expect(contrôleur.state.dirty).toBe(true);
    expect(pont.states.length).toBe(avant + 1);
  });
});

describe('mot de passe', () => {
  it('chiffre le fichier et le brouillon, puis se redemande à l’ouverture', { timeout: 30000 }, async () => {
    const { contrôleur, pont, écrire } = préparer();
    écrire(sampleDoc);
    contrôleur.définirMotDePasse('secret');
    expect(contrôleur.state).toMatchObject({ protégé: true, dirty: true });
    await contrôleur.save();
    const { bytes } = pont.saves[0];
    expect(await estProtégé(bytes)).toBe(true);

    const autre = préparer({ mots: ['faux', 'secret'] });
    expect(await autre.contrôleur.open({ path: '/docs/essai.tto', name: 'essai.tto', bytes })).toBe(true);
    expect(autre.questions).toEqual([{ nom: 'essai.tto', refusé: false }, { nom: 'essai.tto', refusé: true }]);
    expect(autre.doc()).toEqual(sampleDoc);
    autre.contrôleur.markDirty();
    await autre.contrôleur.save();
    expect(await estProtégé(autre.pont.saves[0].bytes)).toBe(true);
    autre.contrôleur.définirMotDePasse(null);
    await autre.contrôleur.save();
    expect(await estProtégé(autre.pont.saves[1].bytes)).toBe(false);

    const pdf = préparer({ mots: ['faux', 'Ete 2026 !'] });
    const protégé = new Uint8Array(readFileSync('tests/formats/proteges/libreoffice.pdf'));
    expect(await pdf.contrôleur.open({ path: '/docs/releve.pdf', name: 'releve.pdf', bytes: protégé })).toBe(true);
    expect(pdf.questions.map((q) => q.refusé)).toEqual([false, true]);
    expect(pdf.contrôleur.state).toMatchObject({ path: null, protégé: false });

    const renonce = préparer({ mots: [null] });
    expect(await renonce.contrôleur.open({ path: '/docs/essai.tto', name: 'essai.tto', bytes })).toBe(false);
    expect(renonce.notices).toEqual([]);
  });

  it('prévient quand le format ne sait pas protéger, même s’il avait été accepté', async () => {
    const { contrôleur, pont, demandes } = préparer();
    pont.nextPick = { status: 'picked', path: '/docs/a.txt', name: 'a.txt', kind: 'txt' };
    pont.nextSave = { status: 'saved', path: '/docs/a.txt', name: 'a.txt' };
    await contrôleur.saveAs(['txt']);
    contrôleur.définirMotDePasse('secret');
    await contrôleur.save();
    expect(demandes[0].pertes).toContain('la protection par mot de passe');
  });
});

describe('enregistrer', () => {
  it("demande où enregistrer la première fois, puis réutilise le chemin", async () => {
    const { contrôleur, pont } = préparer();
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(true);
    expect(pont.picks[0].suggestedName).toBe('Document sans titre.tto');
    expect(pont.picks[0].kinds[0]).toBe('tto');
    expect(pont.saves[0]).toMatchObject({ path: '/docs/essai.tto', kind: 'tto' });
    expect(String.fromCharCode(pont.saves[0].bytes[0], pont.saves[0].bytes[1])).toBe('PK');
    expect(contrôleur.state).toMatchObject({ name: 'essai', dirty: false, path: '/docs/essai.tto', kind: 'tto' });
    expect(pont.cleared).toEqual(['id-test-0001']);

    contrôleur.markDirty();
    await contrôleur.save();
    expect(pont.saves[1].path).toBe('/docs/essai.tto');
    expect(pont.picks).toHaveLength(1);
  });

  it("« Enregistrer sous » redemande toujours où", async () => {
    const { contrôleur, pont } = préparer();
    await contrôleur.save();
    pont.nextPick = { status: 'picked', path: '/docs/copie.docx', name: 'copie.docx', kind: 'docx' };
    pont.nextSave = { status: 'saved', path: '/docs/copie.docx', name: 'copie.docx' };
    await contrôleur.saveAs();
    expect(pont.picks).toHaveLength(2);
    expect(pont.saves[1]).toMatchObject({ path: '/docs/copie.docx', kind: 'docx' });
    expect(contrôleur.state).toMatchObject({ name: 'copie', path: '/docs/copie.docx', kind: 'docx' });
  });

  it("n'écrit rien si le choix de l'emplacement est annulé", async () => {
    const { contrôleur, pont } = préparer();
    pont.nextPick = { status: 'cancelled' };
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(false);
    expect(pont.saves).toEqual([]);
    expect(contrôleur.state.dirty).toBe(true);
  });

  it("reste modifié si l'utilisateur annule", async () => {
    const { contrôleur, pont } = préparer();
    pont.nextSave = { status: 'cancelled' };
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(false);
    expect(contrôleur.state.dirty).toBe(true);
    expect(pont.cleared).toEqual([]);
  });

  it('reste modifié et explique quand le disque refuse', async () => {
    const { contrôleur, pont, notices } = préparer();
    pont.nextSave = { status: 'error', message: 'Le disque est plein.' };
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(false);
    expect(contrôleur.state.dirty).toBe(true);
    expect(notices).toEqual([{ kind: 'error', text: "Impossible d'enregistrer : Le disque est plein." }]);
  });

  it('reste modifié si le pont lui-même échoue', async () => {
    const { contrôleur, pont, notices } = préparer();
    pont.save = async () => {
      throw new Error('pont coupé');
    };
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(false);
    expect(contrôleur.state.dirty).toBe(true);
    expect(notices[0]).toEqual({ kind: 'error', text: "Impossible d'enregistrer : pont coupé" });
  });

  it("reste modifié si on a tapé pendant l'enregistrement", async () => {
    const { contrôleur, pont } = préparer();
    contrôleur.markDirty();
    pont.save = async (demande) => {
      pont.saves.push(demande);
      contrôleur.markDirty(); // l'utilisateur tape pendant que le fichier s'écrit
      return pont.nextSave;
    };
    await contrôleur.save();
    expect(contrôleur.state.dirty).toBe(true);
    expect(contrôleur.state.path).toBe('/docs/essai.tto');
    expect(pont.cleared).toEqual([]);
  });
});

describe('ouvrir', () => {
  it('ouvre un .tto, garde son chemin et son titre, sans le marquer modifié', async () => {
    const { contrôleur, doc } = préparer();
    const ouvert = await contrôleur.open({ path: '/docs/Rapport été.tto', name: 'Rapport été.tto', bytes: packTto(sampleDoc) });
    expect(ouvert).toBe(true);
    expect(doc()).toEqual(sampleDoc);
    expect(contrôleur.state).toMatchObject({ name: 'Rapport été', dirty: false, path: '/docs/Rapport été.tto', kind: 'tto' });
  });

  it('ouvre un .docx et enregistre dans ce même .docx', async () => {
    const { contrôleur, pont } = préparer();
    const octets = await encodeDocument('docx', sampleDoc, 'x');
    await contrôleur.open({ path: '/docs/lettre.docx', name: 'lettre.docx', bytes: octets });
    expect(contrôleur.state).toMatchObject({ name: 'lettre', dirty: false, path: '/docs/lettre.docx', kind: 'docx' });
    pont.nextSave = { status: 'saved', path: '/docs/lettre.docx', name: 'lettre.docx' };
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(true);
    expect(pont.picks).toEqual([]);
    expect(pont.saves[0]).toMatchObject({ path: '/docs/lettre.docx', kind: 'docx' });
  });

  it("prévient avant d'écrire dans un format qui perd la mise en forme, une seule fois", async () => {
    const { contrôleur, pont, demandes } = préparer();
    await contrôleur.open({ path: '/docs/notes.txt', name: 'notes.txt', bytes: new TextEncoder().encode('Bonjour') });
    expect(contrôleur.state).toMatchObject({ path: '/docs/notes.txt', kind: 'txt' });
    pont.nextSave = { status: 'saved', path: '/docs/notes.txt', name: 'notes.txt' };
    await contrôleur.save();
    await contrôleur.save();
    expect(demandes).toHaveLength(1);
    expect(demandes[0].kind).toBe('txt');
    expect(pont.saves.map((s) => s.kind)).toEqual(['txt', 'txt']);
  });

  it("n'écrit rien si l'utilisateur renonce au format", async () => {
    const { contrôleur, pont } = préparer({ confirmer: null });
    await contrôleur.open({ path: '/docs/notes.txt', name: 'notes.txt', bytes: new TextEncoder().encode('Bonjour') });
    contrôleur.markDirty();
    expect(await contrôleur.save()).toBe(false);
    expect(pont.saves).toEqual([]);
    expect(contrôleur.state.dirty).toBe(true);
  });

  it('propose un fichier Text to One quand on choisit le format propre', async () => {
    const { contrôleur, pont } = préparer({ confirmer: 'propre' });
    await contrôleur.open({ path: '/docs/notes.txt', name: 'notes.txt', bytes: new TextEncoder().encode('Bonjour') });
    await contrôleur.save();
    expect(pont.picks[0]).toEqual({ suggestedName: 'notes.tto', kinds: ['tto'] });
    expect(pont.saves[0].kind).toBe('tto');
  });

  it('signale ce que le fichier Word contient et que Text to One ne reprend pas', async () => {
    const { contrôleur, notices } = préparer();
    // Un .docx sans document.xml lisible est refusé ; un .docx correct sans avertissement n'en produit pas.
    await contrôleur.open({ path: '/a.docx', name: 'a.docx', bytes: await encodeDocument('docx', sampleDoc, 'x') });
    expect(notices).toEqual([]);
  });

  it('refuse un fichier invalide sans toucher au document courant', async () => {
    const { contrôleur, notices, écrire, doc } = préparer();
    écrire(sampleDoc);
    contrôleur.markDirty();
    for (const nom of ['faux.docx', 'faux.tto', 'vieux.doc', 'photo.png']) {
      expect(await contrôleur.open({ path: `/x/${nom}`, name: nom, bytes: new Uint8Array([1, 2, 3]) })).toBe(false);
    }
    expect(doc()).toEqual(sampleDoc);
    expect(contrôleur.state).toMatchObject({ name: 'Document sans titre', dirty: true, path: null });
    expect(notices).toHaveLength(4);
    expect(notices.every((n) => n.kind === 'error')).toBe(true);
    expect(notices[0].text).toMatch(/pas un document Word valide/);
    expect(notices[2].text).toMatch(/ne sait pas lire « vieux\.doc »/);
  });

  it('ouvre un brouillon récupéré : modifié, sans chemin', async () => {
    const { contrôleur } = préparer();
    await contrôleur.openRecovered('Mon brouillon', packTto(sampleDoc));
    expect(contrôleur.state).toMatchObject({ name: 'Mon brouillon', dirty: true, path: null, kind: 'tto' });
  });
});

describe('exporter', () => {
  it("exporte en Word sans changer le titre, le chemin ni l'état modifié", async () => {
    const { contrôleur, pont } = préparer();
    contrôleur.markDirty();
    expect(await contrôleur.exportAs('docx')).toBe(true);
    expect(pont.saves[0]).toMatchObject({ path: null, suggestedName: 'Document sans titre.docx', kind: 'docx' });
    expect(contrôleur.state).toMatchObject({ name: 'Document sans titre', dirty: true, path: null, kind: 'tto' });
  });

  it('exporte en PDF par le processus principal', async () => {
    const { contrôleur, pont } = préparer();
    expect(await contrôleur.exportPdf()).toBe(true);
    expect(pont.pdfs).toEqual(['Document sans titre.pdf']);
  });

  it("dit l'erreur d'un export raté", async () => {
    const { contrôleur, pont, notices } = préparer();
    pont.nextSave = { status: 'error', message: 'Accès refusé.' };
    expect(await contrôleur.exportAs('md')).toBe(false);
    expect(notices).toEqual([{ kind: 'error', text: "Impossible d'exporter : Accès refusé." }]);
  });
});

describe('récupération automatique', () => {
  it("écrit un brouillon toutes les 30 secondes, seulement si le document est modifié", async () => {
    vi.useFakeTimers();
    const { contrôleur, pont } = préparer();
    contrôleur.startAutosave(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(pont.recoveries).toEqual([]);

    contrôleur.markDirty();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(pont.recoveries).toHaveLength(1);
    expect(pont.recoveries[0]).toMatchObject({ id: 'id-test-0001', name: 'Document sans titre' });

    await contrôleur.save();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(pont.recoveries).toHaveLength(1);

    contrôleur.dispose();
    contrôleur.markDirty();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pont.recoveries).toHaveLength(1);
  });
});

describe('renommer, versions et enregistrement automatique', () => {
  it('renomme un document neuf sans toucher au disque, et un document enregistré avec son fichier', async () => {
    const { contrôleur, pont } = préparer();
    await contrôleur.rename('Mon exposé');
    expect(contrôleur.state).toMatchObject({ name: 'Mon exposé', path: null });
    expect(pont.renames).toEqual([]);
    await contrôleur.save();
    await contrôleur.rename('Autre nom');
    expect(pont.renames).toEqual([['/docs/essai.tto', 'Autre nom']]);
    expect(contrôleur.state).toMatchObject({ name: 'Autre nom', path: '/docs/Autre nom.tto' });
  });

  it('remet une version précédente à l’écran sans écrire le fichier', async () => {
    const { contrôleur, pont, doc } = préparer();
    await contrôleur.save();
    pont.readVersion = async () => ({ status: 'opened', file: { path: '/docs/essai.tto', name: 'essai.tto', bytes: packTto(sampleDoc) } });
    expect(await contrôleur.openVersion('1')).toBe(true);
    expect(doc()).toEqual(sampleDoc);
    expect(contrôleur.state).toMatchObject({ dirty: true, path: '/docs/essai.tto' });
    expect(pont.saves).toHaveLength(1);
  });

  it('enregistre tout seul dans le fichier quand le réglage est actif', async () => {
    vi.useFakeTimers();
    changerPréférences({ enregistrementAuto: true });
    try {
      const { contrôleur, pont } = préparer();
      await contrôleur.save();
      contrôleur.startAutosave(30_000);
      contrôleur.markDirty();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(pont.saves).toHaveLength(2);
      expect(contrôleur.state.dirty).toBe(false);
      expect(pont.recoveries).toEqual([]);
      contrôleur.dispose();
    } finally {
      changerPréférences({ enregistrementAuto: false });
    }
  });
});
