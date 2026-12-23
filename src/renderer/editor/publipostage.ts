import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { encodeDocument } from '../../formats';
import type { Bridge } from '../../shared/bridge';
import { KIND_INFO } from '../../shared/kinds';
import { CHAMP, champsUtilisés, fusionner, listeDepuis, valeurDe, type Liste } from '../../shared/publipostage';
import type { Notice } from '../document-controller';
import type { Entrée } from '../ui/menu';

interface État { liste: Liste | null; aperçu: number | null }
const cléPubli = new PluginKey<État>('publipostage');

/** Pendant le publipostage : les champs reconnus sont grisés, ou remplacés à l'écran par les valeurs d'une ligne. */
const greffon = (): Plugin<État> =>
  new Plugin<État>({
    key: cléPubli,
    state: { init: () => ({ liste: null, aperçu: null }), apply: (tr, avant) => (tr.getMeta(cléPubli) as État | undefined) ?? avant },
    props: {
      decorations(state) {
        const { liste, aperçu } = cléPubli.getState(state)!;
        if (!liste) return null;
        const vues: Decoration[] = [];
        state.doc.descendants((n, pos) => {
          if (!n.isText) return;
          for (const m of n.text!.matchAll(CHAMP)) {
            const v = valeurDe(liste, aperçu ?? 0, m[1]);
            if (v === null) continue;
            const [de, à] = [pos + m.index, pos + m.index + m[0].length];
            vues.push(Decoration.inline(de, à, { class: aperçu === null ? 'champ-publi' : 'champ-publi est-rempli' }));
            if (aperçu !== null) vues.push(Decoration.widget(à, () => Object.assign(document.createElement('span'), { className: 'champ-publi-valeur', textContent: v }), { side: -1, key: `${m[1]}:${v}`, marks: n.marks }));
          }
        });
        return DecorationSet.create(state.doc, vues);
      },
    },
  });

export const Publipostage = Extension.create({ name: 'publipostage', addProseMirrorPlugins: () => [greffon()] });

const étatDe = (éditeur: Editor): État => cléPubli.getState(éditeur.state) ?? { liste: null, aperçu: null };
const poser = (éditeur: Editor, é: État): void => éditeur.view.dispatch(éditeur.state.tr.setMeta(cléPubli, é).setMeta('addToHistory', false));
export const listeChoisie = (éditeur: Editor): boolean => étatDe(éditeur).liste !== null;
export const enAperçu = (éditeur: Editor): boolean => étatDe(éditeur).aperçu !== null;

/** Ouvre un classeur (Excel, Calc, CSV…) : sa feuille active sert de liste. */
export async function choisirListe(éditeur: Editor, bridge: Bridge, notify: (n: Notice) => void): Promise<void> {
  const choix = await bridge.openDialog();
  if (choix.status === 'error') return notify({ kind: 'error', text: choix.message });
  if (choix.status !== 'opened') return;
  const { name, bytes } = choix.file;
  try {
    const [{ sheetCodec }, { Classeur }] = await Promise.all([import('../../formats/sheet'), import('../../formats/sheet/classeur')]);
    const c = new Classeur((await sheetCodec.decode(name, bytes)).doc);
    const e = c.étendue();
    const cellules = Array.from({ length: Math.min(e.r + 1, 5001) }, (_, r) => Array.from({ length: Math.min(e.c + 1, 200) }, (_x, k) => c.texte(r, k)));
    const liste = listeDepuis(name, cellules);
    if (!liste) return notify({ kind: 'error', text: `« ${name} » doit avoir une première ligne avec le nom des colonnes, puis une ligne par personne.` });
    poser(éditeur, { liste, aperçu: null });
    notify({ kind: 'info', text: `${liste.lignes.length} ${liste.lignes.length > 1 ? 'lignes' : 'ligne'} dans « ${name} ». Place maintenant les champs dans ton texte.` });
  } catch (erreur) {
    notify({ kind: 'error', text: erreur instanceof Error && erreur.name === 'FormatError' ? erreur.message : 'Choisis un tableau : Excel, Calc, CSV ou Text to One.' });
  }
}

export function menuDesChamps(éditeur: Editor): Entrée[] {
  const { liste } = étatDe(éditeur);
  if (!liste) return [{ libellé: 'Choisis d’abord une liste', faire: () => undefined }];
  return liste.colonnes.map((nom) => ({ libellé: nom, faire: () => void éditeur.chain().focus().insertContent(`«${nom}»`).run() }));
}

export function basculerAperçu(éditeur: Editor): void {
  const é = étatDe(éditeur);
  if (é.liste) poser(éditeur, { ...é, aperçu: é.aperçu === null ? 0 : null });
}
export function changerDeLigne(éditeur: Editor, pas: 1 | -1): void {
  const é = étatDe(éditeur);
  if (!é.liste) return;
  const n = é.liste.lignes.length;
  poser(éditeur, { ...é, aperçu: é.aperçu === null ? 0 : (é.aperçu + pas + n) % n });
}

/** Écrit un document avec une copie par ligne. */
export async function terminer(éditeur: Editor, bridge: Bridge, nom: string, notify: (n: Notice) => void): Promise<void> {
  const { liste } = étatDe(éditeur);
  if (!liste) return;
  const doc = éditeur.getJSON();
  if (!champsUtilisés(doc, liste).length) return notify({ kind: 'info', text: 'Place d’abord au moins un champ dans ton texte, avec « Insérer un champ ».' });
  const titre = `${nom} - publipostage`;
  const choix = await bridge.pickSavePath({ suggestedName: `${titre}.docx`, kinds: ['docx', 'tto', 'odt', 'rtf'] });
  if (choix.status === 'error') return notify({ kind: 'error', text: choix.message });
  if (choix.status !== 'picked') return;
  try {
    const bytes = await encodeDocument(choix.kind, fusionner(doc, liste), titre);
    const r = await bridge.save({ path: choix.path, suggestedName: `${titre}.${KIND_INFO[choix.kind].extension}`, kind: choix.kind, bytes });
    if (r.status === 'error') return notify({ kind: 'error', text: r.message });
    if (r.status === 'saved') notify({ kind: 'info', text: `${liste.lignes.length} ${liste.lignes.length > 1 ? 'exemplaires écrits' : 'exemplaire écrit'} dans « ${r.name} ».` });
  } catch {
    notify({ kind: 'error', text: 'Le publipostage n’a pas pu être écrit.' });
  }
}
