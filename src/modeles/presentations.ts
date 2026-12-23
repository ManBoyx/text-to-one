import { corpsDeTexte, forme, nouvelId, tableau, zoneDeTexte, type ChartObject, type Slide, type SlidesDoc, type TableObject } from '../formats/slides/model';
import { documentVide, nouvelleDiapo, écrirePied } from '../formats/slides/themes';
import { miniature } from '../renderer/slides/render';
import type { Graphique } from '../shared/graphiques';
import type { Modèle } from './index';

export function aperçuPrésentation(doc: SlidesDoc): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'aperçu aperçu-diapo';
  cadre.append(miniature(doc, 0, 168));
  return cadre;
}

const faire = (id: string, titre: string, catégorie: string, créer: () => SlidesDoc): Modèle => ({ id, app: 'slides', titre, catégorie, créer, aperçu: () => aperçuPrésentation(créer()) });

/** Écrit une présentation : une disposition et les textes de ses emplacements, dans l'ordre (null laisse l'invite). */
function monter(thème: string, diapos: [string, (string | null)[], ((d: Slide, doc: SlidesDoc) => void)?][]): SlidesDoc {
  const doc = documentVide(thème);
  for (const [disposition, textes, plus] of diapos) {
    const d = nouvelleDiapo(disposition, doc);
    textes.forEach((t, i) => { const o = d.objects[i]; if (t !== null && o?.type === 'shape') o.text = corpsDeTexte(t); });
    plus?.(d, doc);
    doc.slides.push(d);
  }
  écrirePied(doc, doc.slides, { date: 'aucune', numéro: true, texte: '', sansTitre: true });
  return doc;
}
/** Met un graphique ou un tableau à la place d'un emplacement. */
const graphique = (rang: number, chart: Graphique) => (d: Slide): void => { const { x, y, w, h, ph } = d.objects[rang]; d.objects[rang] = { id: nouvelId(), type: 'chart', x, y, w, h, ph, chart } satisfies ChartObject; };
const grille = (rang: number, cellules: string[][]) => (d: Slide): void => {
  const { x, y, w, ph } = d.objects[rang];
  const t: TableObject = { ...tableau(cellules.length, cellules[0].length, x, y + 6, w, cellules.length * 42), ph };
  cellules.forEach((l, i) => l.forEach((v, j) => { t.rows[i].cells[j].text = corpsDeTexte(v, { size: 16 }, { anchor: 'middle' }); }));
  d.objects[rang] = t;
};
/** Trois étapes reliées, au milieu de la diapositive. */
const étapes = (noms: string[]) => (d: Slide): void => {
  const [l, e] = [250, 44];
  noms.forEach((n, i) => {
    const x = 60 + i * (l + e);
    const f = forme(i < noms.length - 1 ? 'homePlate' : 'roundRect', x, 210, l, 92, n);
    f.fill = `accent${i + 1}`;
    f.adj = i < noms.length - 1 ? [28000] : [12000];
    f.text!.levels = [{ align: 'center', color: 'bg1', size: 18, bold: true }];
    d.objects.push(f, zoneDeTexte(x, 320, l - 16, 90, 'Ce qui est prévu, par qui, et pour quand.', { size: 14, color: 'tx2' }));
  });
};

const modèles: Modèle[] = [
  faire('expose', 'Exposé', 'Études', () => monter('simple', [
    ['title', ["Titre de l'exposé", 'Ton nom, ta classe']],
    ['obj', ['Plan', 'Introduction\nPremière partie\nDeuxième partie\nConclusion']],
    ['secHead', ['Première partie', "L'idée principale en une phrase"]],
    ['obj', ['Ce qu’il faut retenir', 'Un fait précis, avec sa source\nUn exemple concret\nCe que cela change']],
    ['picTx', ['Une image qui parle', null, 'Explique ce que montre l’image et pourquoi elle est importante.']],
    ['obj', ['Conclusion', 'La réponse à la question de départ\nUne ouverture']],
    ['obj', ['Sources', 'Livre, auteur, année\nSite, adresse, date de consultation']],
  ])),
  faire('soutenance', 'Soutenance', 'Études', () => monter('marge', [
    ['title', ['Titre du mémoire', 'Prénom Nom · Directeur de recherche · Date']],
    ['obj', ['Question de recherche', 'Le contexte\nLe manque\nLa question']],
    ['twoTxTwoObj', ['Méthode', 'Terrain', 'Lieu et durée\nParticipants', 'Données', 'Entretiens\nQuestionnaires']],
    ['obj', ['Résultats', null], graphique(1, { type: 'barres', catégories: ['Hypothèse 1', 'Hypothèse 2', 'Hypothèse 3'], séries: [{ nom: 'Accord (%)', valeurs: [72, 48, 31] }], légende: 'aucune', étiquettes: true, grille: true })],
    ['obj', ['Limites et suites', "La taille de l'échantillon\nCe qui reste à vérifier\nLes prolongements"]],
    ['secHead', ['Merci', 'Questions et discussion']],
  ])),
  faire('cours', 'Cours', 'Études', () => monter('papier', [
    ['title', ['Titre du cours', 'Chapitre 1']],
    ['obj', ['Objectifs', 'Comprendre la notion\nSavoir la reconnaître\nSavoir s’en servir']],
    ['twoObj', ['Définition', 'La définition, en une phrase simple.', 'Un exemple\nUn contre-exemple']],
    ['obj', ['Exercice', 'Énoncé\nTemps : 10 minutes']],
    ['obj', ['À retenir', 'Le point essentiel\nCe qu’il faut savoir refaire']],
  ])),
  faire('bilan', 'Bilan de projet', 'Travail', () => monter('filet', [
    ['title', ['Bilan du projet', 'Équipe · Mois et année']],
    ['obj', ['En bref', 'Ce qui était prévu\nCe qui est fait\nCe qui reste']],
    ['obj', ['Avancement', null], graphique(1, { type: 'colonnes', catégories: ['Janvier', 'Février', 'Mars', 'Avril'], séries: [{ nom: 'Prévu', valeurs: [0.2, 0.45, 0.7, 1] }, { nom: 'Réalisé', valeurs: [0.18, 0.4, 0.74, 0.92] }], légende: 'bas', grille: true, format: 'pourcentage' })],
    ['obj', ['Budget', null], grille(1, [['Poste', 'Prévu', 'Dépensé', 'Reste'], ['Matériel', '4 000 €', '3 650 €', '350 €'], ['Prestations', '12 000 €', '9 800 €', '2 200 €'], ['Déplacements', '1 500 €', '1 720 €', '−220 €']])],
    ['titleOnly', ['Prochaines étapes'], étapes(['Terminer', 'Vérifier', 'Livrer'])],
  ])),
  faire('reunion', 'Réunion', 'Travail', () => monter('bandeau', [
    ['title', ['Réunion d’équipe', 'Date · Lieu']],
    ['obj', ['Ordre du jour', 'Tour de table\nPoint sur les sujets en cours\nDécisions à prendre\nQuestions diverses']],
    ['twoTxTwoObj', ['Sujet 1', 'Constat', 'Où on en est\nCe qui bloque', 'Décision', 'Ce qui est décidé\nQui s’en charge']],
    ['obj', ['Actions', null], grille(1, [['Action', 'Qui', 'Pour quand'], ['', '', ''], ['', '', ''], ['', '', '']])],
  ])),
  faire('proposition', 'Proposition commerciale', 'Travail', () => monter('cadre', [
    ['title', ['Proposition', 'Pour : nom du client']],
    ['twoObj', ['Ton besoin, notre réponse', 'Ce que tu cherches\nCe qui te gêne aujourd’hui', 'Ce que nous proposons\nCe que tu y gagnes']],
    ['titleOnly', ['Le déroulement'], étapes(['Cadrage', 'Réalisation', 'Suivi'])],
    ['obj', ['Tarif', null], grille(1, [['Prestation', 'Quantité', 'Prix'], ['Cadrage', '1', '0 €'], ['Réalisation', '1', '0 €'], ['Total', '', '0 €']])],
    ['secHead', ['Et maintenant ?', 'Nom · téléphone · adresse de courriel']],
  ])),
  faire('album', 'Album photo', 'Personnel', () => monter('nuit', [
    ['title', ['Nos photos', 'Lieu, année']],
    ['picTx', ['Un moment', null, 'Où, quand, avec qui.']],
    ['picTx', ['Un autre', null, 'Ce qu’on ne voit pas sur la photo.']],
    ['blank', []],
  ])),
  faire('affiche', 'Idée en grand', 'Personnel', () => monter('affiche', [
    ['title', ['Une idée, en grand', 'Une phrase pour la dire']],
    ['secHead', ['Le problème', 'En une ligne']],
    ['obj', ['La solution', 'Un premier point\nUn deuxième\nUn troisième']],
    ['secHead', ['À toi de jouer', 'Ce que tu demandes au public']],
  ])),
];

export default modèles;
