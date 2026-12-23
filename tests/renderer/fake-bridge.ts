import type { Bridge, PickOutcome, PickRequest, SaveOutcome, SaveRequest, VersionEntry, WindowRequest, WindowState } from '../../src/shared/bridge';

/** Un pont de test : il note tout ce qu'on lui demande et répond ce qu'on lui a préparé. */
export interface FakeBridge extends Bridge {
  saves: SaveRequest[];
  picks: PickRequest[];
  requests: WindowRequest[];
  renames: [string, string][];
  versions: VersionEntry[];
  states: WindowState[];
  recoveries: { id: string; name: string; size: number; app: string }[];
  cleared: string[];
  pdfs: string[];
  closed: number;
  prints: number;
  nextSave: SaveOutcome;
  nextPick: PickOutcome;
  nextPdf: SaveOutcome;
}

export function createFakeBridge(): FakeBridge {
  const pont: FakeBridge = {
    saves: [],
    picks: [],
    requests: [],
    renames: [],
    versions: [],
    nextPick: { status: 'picked', path: '/docs/essai.tto', name: 'essai.tto', kind: 'tto' },
    states: [],
    recoveries: [],
    cleared: [],
    pdfs: [],
    closed: 0,
    prints: 0,
    nextSave: { status: 'saved', path: '/docs/essai.tto', name: 'essai.tto' },
    nextPdf: { status: 'saved', path: '/docs/essai.pdf', name: 'essai.pdf' },
    init: async () => null,
    openDialog: async () => ({ status: 'cancelled' }),
    readRecent: async () => ({ status: 'cancelled' }),
    forgetRecent: async () => undefined,
    request: (demande) => {
      pont.requests.push(demande);
    },
    pickSavePath: async (demande) => {
      pont.picks.push(demande);
      return pont.nextPick;
    },
    rename: async (chemin, nom) => {
      pont.renames.push([chemin, nom]);
      const nouveau = `${nom}${/\.[a-z0-9]+$/i.exec(chemin)?.[0] ?? ''}`;
      return { status: 'saved', path: chemin.replace(/[^/]+$/, nouveau), name: nouveau };
    },
    reveal: () => undefined,
    listVersions: async () => pont.versions,
    readVersion: async () => ({ status: 'cancelled' }),
    save: async (demande) => {
      pont.saves.push(demande);
      return pont.nextSave;
    },
    exportPdf: async (nom) => {
      pont.pdfs.push(nom);
      return pont.nextPdf;
    },
    print: () => {
      pont.prints++;
    },
    listRecents: async () => [],
    setWindowState: (état) => {
      pont.states.push(état);
    },
    writeRecovery: async (id, name, bytes, app) => {
      pont.recoveries.push({ id, name, size: bytes.length, app });
    },
    clearRecovery: async (id) => {
      pont.cleared.push(id);
    },
    closeWindow: () => {
      pont.closed++;
    },
    openExternal: () => undefined,
    onMenu: () => undefined,
    prepareContextMenu: () => undefined,
    onContextAction: () => undefined,
    onOpenRequest: () => undefined,
  };
  return pont;
}
