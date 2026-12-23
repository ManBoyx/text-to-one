/** Ce qu'une lecture n'a pas pu reprendre, dit en phrases courtes. */
export type Pertes = Map<string, number>;
export const noter = (pertes: Pertes, quoi: string): void => void pertes.set(quoi, (pertes.get(quoi) ?? 0) + 1);

const PHRASES: [string, (n: number) => string][] = [
  ['smartart', (n) => `${n > 1 ? `${n} graphiques SmartArt ont été convertis` : 'Un graphique SmartArt a été converti'} en formes : leur texte et leur aspect sont gardés, mais plus leur disposition automatique.`],
  ['emf', (n) => `${n > 1 ? `${n} images sont` : 'Une image est'} dans un format de dessin ancien (EMF, WMF ou PICT) que Text to One n'a pas su lire.`],
  ['image', (n) => `${n > 1 ? `${n} images manquent` : 'Une image manque'} dans le fichier ou ${n > 1 ? 'sont' : 'est'} dans un format inconnu.`],
  ['média', (n) => `${n > 1 ? `${n} sons ou vidéos` : 'Un son ou une vidéo'} n'${n > 1 ? 'ont' : 'a'} pas pu être repris (fichier extérieur ou format non lisible) : seule l'image reste.`],
  ['gros-média', () => 'Une vidéo ou un son de plus de 25 Mo n’a pas été repris : seule son image reste.'],
  ['graphique', (n) => `${n > 1 ? `${n} graphiques sont` : 'Un graphique est'} d'un type que Text to One ne connaît pas.`],
  ['objet', (n) => `${n > 1 ? `${n} objets venant` : 'Un objet venant'} d'un autre logiciel ne ${n > 1 ? 'peuvent' : 'peut'} plus être ${n > 1 ? 'modifiés' : 'modifié'} : ${n > 1 ? 'leur' : 'son'} image est gardée.`],
  ['controle', () => 'Les boutons et les champs de formulaire n’ont pas été repris.'],
  ['scene3d', () => 'Les objets en 3D n’ont pas été repris.'],
  ['formule', () => 'Les formules mathématiques sont reprises en texte simple.'],
  ['encre', () => 'Les dessins à main levée (encre) n’ont pas été repris.'],
  ['trajectoire', () => 'Les animations qui suivent une trajectoire sont remplacées par un mouvement simple.'],
  ['commentaire', () => 'Les commentaires n’ont pas été repris.'],
  ['macro', () => 'Les macros du fichier ne sont pas reprises : elles ne seront pas dans la copie enregistrée.'],
  ['diapo', (n) => `${n > 1 ? `${n} diapositives étaient illisibles` : 'Une diapositive était illisible'} et n'${n > 1 ? 'ont' : 'a'} pas pu être ${n > 1 ? 'reprises' : 'reprise'}.`],
];
export const phrasesDePerte = (pertes: Pertes): string[] => PHRASES.flatMap(([clé, phrase]) => (pertes.has(clé) ? [phrase(pertes.get(clé)!)] : []));
