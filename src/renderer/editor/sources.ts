import type { Editor } from '@tiptap/core';
import { NORMES, nettoyerBibliographie, type Bibliographie, type Norme, type Source } from '../../shared/bibliographie';
import { ouvrirFormulaire, type Valeurs } from '../ui/formulaire';
import type { Entrée } from '../ui/menu';
import { changerNoeud, noeudAutour } from './commandes-texte';

export const bibliographieDe = (éditeur: Editor): Bibliographie => nettoyerBibliographie(éditeur.state.doc.attrs.sources);
function changer(éditeur: Editor, b: Bibliographie): void {
  éditeur.view.dispatch(éditeur.state.tr.setDocAttribute('sources', nettoyerBibliographie(b)));
  éditeur.view.focus();
}

const TYPES: [Source['type'], string][] = [['livre', 'Livre'], ['article', 'Article'], ['site', 'Page web'], ['autre', 'Autre']];
const nomCourt = (s: Source): string => {
  const t = [s.auteur.split(/[,;]/)[0].trim(), s.titre, s.annee].filter(Boolean).join(', ') || 'Source sans titre';
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
};

/** La fiche d'une source ; renvoie son identifiant, ou null si l'utilisateur renonce. */
export async function ouvrirSource(éditeur: Editor, id: string | null): Promise<string | null> {
  const s = id ? bibliographieDe(éditeur).sources[id] : undefined;
  const pour = (...types: Source['type'][]) => (v: Valeurs): boolean => types.includes(v.type as Source['type']);
  const aujourdhui = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const r = await ouvrirFormulaire({
    titre: s ? 'Modifier la source' : 'Nouvelle source',
    champs: [
      { id: 'type', libellé: 'Genre', type: 'choix', valeur: s?.type ?? 'livre', options: TYPES, demi: true },
      { id: 'annee', libellé: 'Année', type: 'texte', valeur: s?.annee ?? '', demi: true },
      { id: 'auteur', libellé: 'Auteur', type: 'texte', valeur: s?.auteur ?? '', exemple: 'Hugo, Victor ; Dumas, Alexandre' },
      { id: 'titre', libellé: 'Titre', type: 'texte', valeur: s?.titre ?? '' },
      { id: 'revue', libellé: 'Journal ou nom du site', type: 'texte', valeur: s?.revue ?? '', si: pour('article', 'site') },
      { id: 'editeur', libellé: 'Éditeur', type: 'texte', valeur: s?.editeur ?? '', demi: true, si: pour('livre', 'autre') },
      { id: 'ville', libellé: 'Ville', type: 'texte', valeur: s?.ville ?? '', demi: true, si: pour('livre', 'autre') },
      { id: 'pages', libellé: 'Pages', type: 'texte', valeur: s?.pages ?? '', exemple: '12-18', si: pour('article') },
      { id: 'url', libellé: 'Adresse web', type: 'texte', valeur: s?.url ?? '' },
      { id: 'consulte', libellé: 'Consulté le', type: 'texte', valeur: s ? s.consulte : '', exemple: aujourdhui, si: pour('site') },
    ],
    valider: s ? 'Enregistrer' : 'Ajouter',
  });
  if (!r) return null;
  const v = Object.fromEntries(Object.entries(r.valeurs).map(([c, x]) => [c, String(x ?? '').trim()])) as unknown as Source;
  if (!v.titre && !v.auteur && !v.url) return null;
  const clé = id ?? `s${Date.now().toString(36)}`;
  const b = bibliographieDe(éditeur);
  changer(éditeur, { ...b, sources: { ...b.sources, [clé]: v } });
  return clé;
}

const citer = (éditeur: Editor, source: string): void => void éditeur.chain().focus().insertContent({ type: 'citation', attrs: { source } }).run();

export function menuDesCitations(éditeur: Editor): Entrée[] {
  const sources = Object.entries(bibliographieDe(éditeur).sources);
  return [
    ...sources.map(([id, s]): Entrée => ({ libellé: nomCourt(s), faire: () => citer(éditeur, id) })),
    ...(sources.length ? [{ séparateur: true as const }] : []),
    { libellé: 'Nouvelle source…', action: 'cite:new', faire: () => void ouvrirSource(éditeur, null).then((id) => id && citer(éditeur, id)) },
  ];
}
export function menuDesSources(éditeur: Editor): Entrée[] {
  const b = bibliographieDe(éditeur);
  const retirer = (id: string): void => {
    const { [id]: _retirée, ...sources } = b.sources;
    changer(éditeur, { ...b, sources });
  };
  const sources = Object.entries(b.sources);
  return [
    ...sources.map(([id, s]): Entrée => ({ libellé: nomCourt(s), sous: [{ libellé: 'Modifier…', faire: () => void ouvrirSource(éditeur, id) }, { libellé: 'Supprimer', faire: () => retirer(id) }] })),
    ...(sources.length ? [{ séparateur: true as const }] : []),
    { libellé: 'Nouvelle source…', faire: () => void ouvrirSource(éditeur, null) },
  ];
}
export const menuDesNormes = (éditeur: Editor): Entrée[] => {
  const b = bibliographieDe(éditeur);
  return NORMES.map(([norme, nom]): Entrée => ({ libellé: nom, cochée: b.norme === norme, faire: () => changer(éditeur, { ...b, norme: norme as Norme }) }));
};

/** La source et la page de la citation choisie. */
export async function ouvrirCitation(éditeur: Editor): Promise<void> {
  const c = noeudAutour(éditeur, 'citation');
  if (!c) return;
  const sources = Object.entries(bibliographieDe(éditeur).sources);
  const r = await ouvrirFormulaire({
    titre: 'Citation',
    champs: [
      { id: 'source', libellé: 'Source', type: 'choix', valeur: String(c.attrs.source), options: sources.map(([id, s]) => [id, nomCourt(s)]) },
      { id: 'pages', libellé: 'Page (facultatif)', type: 'texte', valeur: String(c.attrs.pages ?? ''), exemple: '12' },
    ],
  });
  if (r) changerNoeud(éditeur, 'citation', { source: String(r.valeurs.source ?? ''), pages: String(r.valeurs.pages ?? '').trim() });
}
export async function ouvrirBibliographie(éditeur: Editor): Promise<void> {
  const n = noeudAutour(éditeur, 'bibliographie');
  if (!n) return void éditeur.chain().focus().insertContent({ type: 'bibliographie' }).run();
  const r = await ouvrirFormulaire({ titre: 'Bibliographie', champs: [{ id: 'titre', libellé: 'Titre', type: 'texte', valeur: String(n.attrs.titre ?? '') }] });
  if (r) changerNoeud(éditeur, 'bibliographie', { titre: String(r.valeurs.titre ?? '') });
}

