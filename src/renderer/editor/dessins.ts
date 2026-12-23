import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { dessinDImage } from '../../shared/blocs-texte';
import { estLigne } from '../../shared/formes';
import { FORME_NEUVE, dessinerForme, nettoyerForme, tailleDeForme, type FormeDeTexte } from '../../shared/formes-texte';
import { nettoyerGraphique } from '../../shared/graphiques';
import { el } from '../ui/dom';
import type { ChoixDeForme } from '../ui/formes';
import { ouvrirFormulaire } from '../ui/formulaire';
import { éditerGraphique } from '../ui/graphique';
import { changerNoeud, noeudAutour } from './commandes-texte';

/** Les graphiques et les formes d'un document texte : des images qui gardent leurs réglages. */

const attributs = (éditeur: Editor): Record<string, unknown> => noeudAutour(éditeur, 'image')?.attrs ?? {};
export const formeChoisie = (éditeur: Editor): FormeDeTexte | null => nettoyerForme(attributs(éditeur).forme);
export const dessinChoisi = (éditeur: Editor): 'graphique' | 'forme' | null => (attributs(éditeur).graphique ? 'graphique' : attributs(éditeur).forme ? 'forme' : null);

function poser(éditeur: Editor, attrs: Record<string, unknown>): void {
  éditeur.chain().focus().insertContent({ type: 'image', attrs: { ...attrs, src: dessinDImage(attrs) } }).run();
  // Le dessin reste choisi : ses réglages s'affichent aussitôt dans le ruban.
  const { state, view } = éditeur;
  const avant = state.selection.from - 1;
  if (avant >= 0 && state.doc.nodeAt(avant)?.type.name === 'image') view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, avant)));
}

export async function ouvrirGraphique(éditeur: Editor): Promise<void> {
  const départ = nettoyerGraphique(attributs(éditeur).graphique);
  const g = nettoyerGraphique(await éditerGraphique(départ));
  if (!g) return void éditeur.view.focus();
  if (départ) changerNoeud(éditeur, 'image', { graphique: g, ...(attributs(éditeur).alt === (départ.titre ?? '') ? { alt: g.titre ?? '' } : {}) });
  else poser(éditeur, { graphique: g, alt: g.titre ?? '', width: 480, height: 288 });
}

export function insérerForme(éditeur: Editor, c: ChoixDeForme): void {
  if (!('shape' in c)) return;
  const ligne = estLigne(c.shape);
  const forme: FormeDeTexte = { ...FORME_NEUVE, id: c.shape, ...(ligne ? { epaisseur: 1.5, ...(c.bouts ? { bouts: c.bouts } : {}) } : {}) };
  poser(éditeur, { forme, alt: '', ...tailleDeForme(forme, ligne ? 200 : 160, c.shape === 'line' ? 0 : ligne ? 60 : 100) });
}

/** Change un réglage de la forme choisie. */
export function changerForme(éditeur: Editor, quoi: Partial<FormeDeTexte>): void {
  const f = formeChoisie(éditeur);
  if (f) changerNoeud(éditeur, 'image', { forme: nettoyerForme({ ...f, ...(quoi.id ? { adj: undefined } : {}), ...quoi }) });
}

export async function ouvrirForme(éditeur: Editor): Promise<void> {
  const f = formeChoisie(éditeur);
  if (!f) return;
  const ligne = estLigne(f.id);
  const aperçu = el('div', 'graphique-aperçu forme-aperçu');
  const [l, h] = [Number(attributs(éditeur).width) || 160, Number(attributs(éditeur).height) || 100];
  const lire = (v: Record<string, unknown>): FormeDeTexte => nettoyerForme({
    ...f, texte: v.texte ?? '', taille: v.taille ?? f.taille, encre: v.encre ?? f.encre, fond: ligne ? f.fond : v.fond, trait: v.trait, epaisseur: typeof v.epaisseur === 'number' ? (v.epaisseur * 4) / 3 : f.epaisseur,
    bouts: ligne ? v.bouts || undefined : undefined,
  }) ?? f;
  const montrer = (x: FormeDeTexte): void => { aperçu.innerHTML = dessinerForme(x, l, h); };
  montrer(f);
  const r = await ouvrirFormulaire({
    titre: ligne ? 'Ligne' : 'Forme',
    aperçu,
    champs: [
      ...(ligne ? [{ id: 'bouts', libellé: 'Pointes', type: 'choix' as const, valeur: f.bouts ?? '', options: [['', 'Aucune'], ['fin', 'À la fin'], ['debut', 'Au début'], ['deux', 'Aux deux bouts']] as [string, string][] }] : [
        { id: 'texte', libellé: 'Texte dans la forme', type: 'zone' as const, valeur: f.texte, lignes: 2 },
        { id: 'taille', libellé: 'Taille du texte', type: 'nombre' as const, valeur: f.taille, min: 4, max: 200, unité: 'pt', demi: true },
        { id: 'encre', libellé: 'Couleur du texte', type: 'couleur' as const, valeur: f.encre, demi: true },
        { id: 'fond', libellé: 'Fond', type: 'couleur' as const, valeur: f.fond, aucune: 'Aucun fond', demi: true },
      ]),
      { id: 'trait', libellé: ligne ? 'Couleur' : 'Contour', type: 'couleur', valeur: f.trait, ...(ligne ? {} : { aucune: 'Aucun contour' }), demi: true },
      { id: 'epaisseur', libellé: 'Épaisseur du trait', type: 'nombre', valeur: Math.round(f.epaisseur * 75) / 100, min: 0.25, max: 30, pas: 0.25, unité: 'pt', demi: true },
    ],
    surChangement: (v) => montrer(lire(v)),
  });
  if (r) changerForme(éditeur, lire(r.valeurs));
  éditeur.view.focus();
}

/** Ouvre les réglages du graphique ou de la forme choisie ; faux si c'est une image ordinaire. */
export function modifierDessin(éditeur: Editor): boolean {
  const quoi = dessinChoisi(éditeur);
  if (quoi) void (quoi === 'graphique' ? ouvrirGraphique : ouvrirForme)(éditeur);
  return quoi !== null;
}
