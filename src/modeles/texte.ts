import type { JSONContent } from '@tiptap/core';
import { generateHTML } from '@tiptap/html';
import { pageParDéfaut, type MiseEnPage } from '../shared/mise-en-page';
import { buildExtensions } from '../shared/schema';
import { cssDesStyles, type StylesDuDocument } from '../shared/styles-texte';
import type { Modèle } from './index';

const LARGEUR = 168;
const LARGEUR_PAGE = 794; // A4 à 96 points par pouce

let vignettes = 0;

/** La première page du document, réduite. */
export function aperçuTexte(doc: JSONContent): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'aperçu aperçu-texte';
  const page = document.createElement('div');
  page.className = 'document aperçu-page';
  page.style.transform = `scale(${LARGEUR / LARGEUR_PAGE})`;
  const fin = doc.content!.findIndex((n) => n.type === 'pageBreak');
  page.innerHTML = generateHTML({ ...doc, content: fin > 0 ? doc.content!.slice(0, fin) : doc.content }, buildExtensions());
  const repère = `aperçu-${++vignettes}`;
  page.classList.add(repère);
  const style = document.createElement('style');
  style.textContent = cssDesStyles((doc.attrs?.styles ?? {}) as StylesDuDocument, `.${repère}`);
  cadre.append(style);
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
const numéros = (...lignes: string[]): JSONContent => ({ type: 'orderedList', content: lignes.map((l) => ({ type: 'listItem', content: [p(l)] })) });
const cases = (...lignes: string[]): JSONContent => ({ type: 'taskList', content: lignes.map((l) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(l)] })) });
const cellule = (type: 'tableCell' | 'tableHeader', largeur: number, contenu: JSONContent[]): JSONContent => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: [largeur] }, content: contenu });
/** Un tableau : ses largeurs de colonnes, ses titres, puis ses lignes. */
const tableau = (largeurs: number[], titres: string[], ...lignes: string[][]): JSONContent => ({
  type: 'table',
  content: [
    { type: 'tableRow', content: titres.map((t, i) => cellule('tableHeader', largeurs[i], [p(t)])) },
    ...lignes.map((l) => ({ type: 'tableRow', content: l.map((t, i) => cellule('tableCell', largeurs[i], [p(t)])) })),
  ],
});
/** Deux colonnes sans trait : une date ou un mot à gauche, le détail à droite. */
const côteÀCôte = (...lignes: [string, JSONContent[]][]): JSONContent => ({
  type: 'table', attrs: { bordures: 'aucune' },
  content: lignes.map(([gauche, droite]) => ({ type: 'tableRow', content: [cellule('tableCell', 150, [p(gauche)]), cellule('tableCell', 455, droite)] })),
});
const encadré = (...contenu: JSONContent[]): JSONContent => ({ type: 'zoneTexte', attrs: { fond: '#f3f4f6', bordure: '#c9ced6' }, content: contenu });
const suivante: JSONContent = { type: 'pageBreak' };

type Réglages = { page?: Partial<MiseEnPage>; styles?: StylesDuDocument };
const pied = (centre: string, plus: Partial<MiseEnPage> = {}): Partial<MiseEnPage> => ({ ...pageParDéfaut(), pied: { gauche: '', centre, droite: '' }, ...plus });

const faire = (id: string, titre: string, catégorie: string, contenu: () => JSONContent[], réglages: Réglages = {}): Modèle => {
  const créer = (): JSONContent => ({ type: 'doc', ...(Object.keys(réglages).length ? { attrs: { ...réglages } } : {}), content: contenu() });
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
    numéros('Première question ?', 'Deuxième question ?'),
  ]),
  faire('cours', 'Prise de cours', 'Études', () => [
    p('Matière — Titre du cours', { style: 'titre' }),
    p('Chapitre 1 · 1er septembre', { style: 'soustitre' }),
    h(2, 'I. Première partie'),
    h(3, 'A. Première idée'),
    p('Note ici l’explication du professeur, avec tes propres mots.'),
    puces('Un exemple vu en classe', 'Un deuxième exemple'),
    encadré(p([texte('À retenir', 'bold')]), p('La phrase ou la formule à connaître par cœur.')),
    h(3, 'B. Deuxième idée'),
    p([texte('Vocabulaire : ', 'bold'), texte('un mot nouveau et sa définition.')]),
    h(2, 'II. Deuxième partie'),
    p('La suite du cours.'),
    h(2, 'À faire pour la prochaine fois'),
    cases('Relire le cours', 'Faire les exercices', 'Préparer une question'),
  ], { page: pied('Page {page} sur {pages}') }),
  faire('dissertation', 'Dissertation', 'Études', () => [
    p([texte('Prénom Nom · Classe')]),
    p('Sujet : recopie ici le sujet, mot pour mot.', { style: 'titre' }),
    h(1, 'Introduction'),
    p('Une phrase d’accroche, puis le sens du sujet et de ses mots importants.', { premiere: 10 }),
    p('La question à laquelle tu réponds, puis l’annonce des deux ou trois parties.', { premiere: 10 }),
    h(1, 'I. Première partie'),
    p('Une idée, expliquée puis appuyée par un exemple précis.', { premiere: 10 }),
    { type: 'blockquote', content: [p('Une citation courte, avec son auteur et son œuvre.')] },
    p('Une phrase qui mène à la partie suivante.', { premiere: 10 }),
    h(1, 'II. Deuxième partie'),
    p('Une idée qui complète ou discute la première.', { premiere: 10 }),
    h(1, 'Conclusion'),
    p('Ta réponse à la question, puis une ouverture.', { premiere: 10 }),
  ], { page: pied('{page}'), styles: { normal: { police: 'Times New Roman', taille: 12, interligne: 1.5, apres: 6, alignement: 'justify' }, titre: { taille: 18, alignement: 'center' }, titre1: { taille: 14 } } }),
  faire('expose', 'Exposé ou rapport', 'Études', () => [
    p(), p(), p(), p(),
    p('Titre de l’exposé', { style: 'titre', textAlign: 'center' }),
    p('Sous-titre ou question posée', { style: 'soustitre', textAlign: 'center' }),
    p(), p(),
    p('Prénom Nom', { textAlign: 'center' }),
    p('Matière · Classe · Année', { textAlign: 'center' }),
    suivante,
    { type: 'sommaire', attrs: { titre: 'Sommaire', niveaux: 2 } },
    suivante,
    h(1, 'Introduction'),
    p('Pourquoi ce sujet, et ce que tu vas montrer.'),
    h(1, 'Première partie'),
    h(2, 'Un premier point'),
    p('Explique le point, puis donne une source ou un chiffre.'),
    tableau([200, 200, 200], ['Élément', 'Valeur', 'Source'], ['', '', ''], ['', '', '']),
    p('Tableau 1 : ce que montrent ces chiffres.', { style: 'legende' }),
    h(2, 'Un deuxième point'),
    p('La suite de l’explication.'),
    h(1, 'Conclusion'),
    p('Ce qu’il faut retenir, en quelques phrases.'),
    h(1, 'Sources'),
    puces('Auteur, Titre du livre, éditeur, année', 'Nom du site, titre de la page, date de consultation'),
  ], { page: pied('Page {page} sur {pages}', { premiereDifferente: true }) }),
  faire('cv', 'CV', 'Travail', () => [
    p('Prénom Nom', { style: 'titre' }),
    p('Le métier ou le stage recherché', { style: 'soustitre' }),
    p('06 00 00 00 00 · prenom.nom@exemple.fr · Ville'),
    h(2, 'Expérience'),
    côteÀCôte(
      ['2025 – 2026', [p([texte('Poste occupé', 'bold'), texte(' — Entreprise, Ville')]), p('Ce que tu y as fait, avec un résultat concret.')]],
      ['Été 2025', [p([texte('Stage ou emploi', 'bold'), texte(' — Entreprise, Ville')]), p('Tes tâches en une ligne.')]],
    ),
    h(2, 'Formation'),
    côteÀCôte(
      ['2026', [p([texte('Diplôme préparé', 'bold'), texte(' — Établissement, Ville')])]],
      ['2023', [p([texte('Diplôme obtenu', 'bold'), texte(' — Établissement, Ville')])]],
    ),
    h(2, 'Compétences'),
    puces('Langues : français, anglais (niveau)', 'Informatique : logiciels connus', 'Permis, premiers secours…'),
    h(2, 'Centres d’intérêt'),
    p('Sport, musique, association : ce qui te ressemble.'),
  ], { page: { ...pageParDéfaut(), marges: { haut: 18, droite: 20, bas: 18, gauche: 20 } }, styles: { normal: { taille: 10.5, apres: 3 }, titre2: { taille: 13, avant: 14, apres: 5 } } }),
  faire('lettre-motivation', 'Lettre de motivation', 'Travail', () => [
    p([texte('Prénom Nom', 'bold')]),
    p('Adresse · Téléphone · E-mail'),
    p(),
    p([texte('Entreprise', 'bold')], { textAlign: 'right' }),
    p('À l’attention de Madame ou Monsieur Nom', { textAlign: 'right' }),
    p('Ville, le 1er janvier', { textAlign: 'right' }),
    p(),
    p([texte('Objet : ', 'bold'), texte('candidature au poste de…')]),
    p('Madame, Monsieur,'),
    p('Dis d’abord ce qui t’attire dans cette entreprise et dans ce poste.'),
    p('Montre ensuite, avec un ou deux exemples, ce que tu sais faire et ce que tu y apporterais.'),
    p('Un entretien me permettrait de vous en dire plus.'),
    p('Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'),
    p('Prénom Nom', { textAlign: 'right' }),
  ]),
  faire('compte-rendu', 'Compte rendu de réunion', 'Travail', () => [
    p('Compte rendu de réunion', { style: 'titre' }),
    p('Sujet de la réunion', { style: 'soustitre' }),
    côteÀCôte(['Date', [p('1er janvier, 14 h')]], ['Présents', [p('Prénom Nom, Prénom Nom')]], ['Absents', [p('Prénom Nom')]]),
    h(2, 'Points abordés'),
    numéros('Premier point : ce qui a été dit', 'Deuxième point : ce qui a été dit'),
    h(2, 'Décisions'),
    puces('Ce qui a été décidé'),
    h(2, 'À faire'),
    tableau([300, 170, 130], ['Quoi', 'Qui', 'Pour quand'], ['', '', ''], ['', '', '']),
    p(),
    p('Prochaine réunion : date et lieu.'),
  ], { page: pied('Page {page} sur {pages}') }),
];

export default modèles;
