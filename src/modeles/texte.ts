import type { JSONContent } from '@tiptap/core';
import { generateHTML } from '@tiptap/html';
import { buildExtensions } from '../shared/schema';
import type { Modèle } from './index';

const LARGEUR = 168;
const LARGEUR_PAGE = 794; // A4 à 96 points par pouce

/** La première page du document, réduite. */
export function aperçuTexte(doc: JSONContent): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'aperçu aperçu-texte';
  const page = document.createElement('div');
  page.className = 'document aperçu-page';
  page.style.transform = `scale(${LARGEUR / LARGEUR_PAGE})`;
  page.innerHTML = generateHTML(doc, buildExtensions());
  page.inert = true;
  cadre.append(page);
  return cadre;
}

const texte = (t: string, ...marques: string[]): JSONContent => ({ type: 'text', text: t, ...(marques.length ? { marks: marques.map((type) => ({ type })) } : {}) });
const p = (contenu: string | JSONContent[] = '', attrs?: Record<string, unknown>): JSONContent => ({
  type: 'paragraph',
  ...(attrs ? { attrs } : {}),
  ...(contenu.length ? { content: typeof contenu === 'string' ? [texte(contenu)] : contenu } : {}),
});
const h = (level: number, t: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [texte(t)] });
const puces = (...lignes: string[]): JSONContent => ({ type: 'bulletList', content: lignes.map((l) => ({ type: 'listItem', content: [p(l)] })) });

const faire = (id: string, titre: string, catégorie: string, contenu: () => JSONContent[]): Modèle => {
  const créer = (): JSONContent => ({ type: 'doc', content: contenu() });
  return { id, app: 'text', titre, catégorie, créer, aperçu: () => aperçuTexte(créer()) };
};

const modèles: Modèle[] = [
  faire('lettre', 'Lettre', 'Courrier', () => [
    p([texte('Prénom Nom', 'bold')]),
    p('12 rue de l’Exemple, 75000 Paris'),
    p(),
    p('Nom du destinataire', { textAlign: 'right' }),
    p('Ville, le 1er janvier', { textAlign: 'right' }),
    p(),
    p([texte('Objet : ', 'bold'), texte('résumé de la demande en quelques mots')]),
    p(),
    p('Madame, Monsieur,'),
    p('Présente ici la raison de ton courrier, puis ce que tu demandes.'),
    p('Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'),
    p(),
    p('Signature', { textAlign: 'right' }),
  ]),
  faire('fiche-revision', 'Fiche de révision', 'Études', () => [
    h(1, 'Matière — Titre du chapitre'),
    h(2, 'L’essentiel'),
    puces('Première idée à retenir', 'Deuxième idée à retenir', 'Troisième idée à retenir'),
    h(2, 'Définitions'),
    p([texte('Notion : ', 'bold'), texte('sa définition en une phrase.')]),
    h(2, 'Dates et formules'),
    puces('Date ou formule importante'),
    h(2, 'Questions pour s’entraîner'),
    { type: 'orderedList', content: ['Première question ?', 'Deuxième question ?'].map((q) => ({ type: 'listItem', content: [p(q)] })) },
  ]),
];

export default modèles;
