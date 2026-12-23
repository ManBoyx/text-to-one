# Text to One

Une suite bureautique libre pour Windows et Linux : un traitement de texte, un tableur et un logiciel de présentations.

![Écran d'accueil de Text to One](docs/captures/accueil-light.png)

| Application | Ouvre | Enregistre | Exporte |
| --- | --- | --- | --- |
| **Texte** | `.tto`, Word (`.docx` `.docm` `.dotx` `.dotm` `.doc` `.dot`), OpenDocument (`.odt` `.ott` `.fodt`), `.rtf`, page web, Markdown, texte brut, `.epub`, `.pdf` (le texte et les images) | `.tto`, `.docx`, `.odt`, `.rtf`, page web, Markdown, texte brut | PDF, `.epub` |
| **Tableur** | `.tts`, Excel (`.xlsx` `.xlsm` `.xltx` `.xltm` `.xlsb` `.xls` `.xlt`), OpenDocument (`.ods` `.ots` `.fods`), Numbers, `.csv`, `.tsv`, `.dbf`, `.slk`, `.dif` | `.tts`, `.xlsx`, `.ods`, `.xls`, `.csv`, `.tsv`, page web | PDF |
| **Présentations** | `.ttp`, PowerPoint (`.pptx` `.pptm` `.ppsx` `.ppsm` `.potx` `.potm` `.ppt` `.pps` `.pot`), OpenDocument (`.odp` `.otp` `.fodp`) | `.ttp`, `.pptx`, `.odp` | PDF, images PNG |

Les documents Google Docs, Sheets et Slides passent par **Fichier → Télécharger** (Word, Excel ou PowerPoint). Quand un format ne sait pas garder quelque chose, Text to One le dit **avant** d'enregistrer. Les macros ne sont jamais exécutées.

Tout est en français : les menus, l'interface, les noms de fonctions du tableur (`SOMME`, `SI`, `RECHERCHEV`…), le correcteur orthographique.

## Commun aux trois applications

- **Ruban** à onglets comme dans Office, avec une recherche de commandes (`Alt+Q`) : on tape ce qu'on veut faire, la commande arrive.
- **Page Fichier** : modèles, documents récents, enregistrer sous, exporter, imprimer avec aperçu, informations, options.
- **Modèles** : lettre, CV, lettre de motivation, prise de cours, fiche de révision, dissertation, exposé, compte rendu, budget, notes et moyennes, emploi du temps, planning de révisions, facture, calcul d'un prêt…
- **Enregistrement automatique**, récupération après un plantage, **versions précédentes** d'un document qu'on peut rouvrir.
- **Mot de passe** : ouvrir et créer des fichiers Word, Excel, PowerPoint et OpenDocument protégés, avec le chiffrement d'Office et de LibreOffice (AES-256). Les PDF protégés s'ouvrent aussi. Un mot de passe oublié ne se retrouve pas.
- **Copier-coller** depuis et vers Word, Excel, LibreOffice, Google Docs et les pages web, avec la mise en forme.
- **Sons et vidéos** dans les documents (25 Mo au plus par fichier).
- **Thèmes** clair, sombre, sept palettes et un thème à tes couleurs.
- Les fichiers restent sur ton ordinateur : pas de compte, pas de nuage, pas de publicité.

## Texte

![Le traitement de texte](docs/captures/editeur-light.png)

- **Vraies pages** à l'écran : format du papier, orientation, marges, règle, en-têtes et pieds de page, numéros de page, filigrane, cadre et couleur de page.
- **Styles** : titres, sous-titre, citation, légende, code, jeux de styles tout prêts et styles à toi ; modifier un style change tout le document.
- **Mise en forme** : polices, tailles, couleurs, petites capitales, espacement des lettres, retraits, interligne, espaces, bordures et fonds de paragraphe, listes à plusieurs niveaux et à cocher, colonnes, zones de texte, pinceau.
- **Tableaux** : fusion et fractionnement, couleurs, bordures, alignement, largeur des colonnes, tri, passage du texte au tableau et inversement.
- **Images** : habillage du texte, taille, rognage (rectangle, coins arrondis, ovale), rotation, lumière, contraste, couleurs, transparence, légende numérotée, description pour les personnes qui ne voient pas l'image.
- **Graphiques et formes** : dix types de graphiques avec leurs données, plus de 130 formes, flèches et bulles avec du texte ; dans Word, ils restent de vrais graphiques et de vraies formes modifiables.
- **Références** : sommaire et liste des figures qui se mettent à jour tout seuls, notes de bas de page, légendes numérotées, renvois vers un titre ou une figure, citations et bibliographie (ISO 690, APA ou numéros).
- **Relecture** : commentaires avec réponses, suivi des modifications (accepter, refuser), comparaison de deux documents, statistiques, correcteur orthographique, lecture à voix haute.
- **Publipostage** : une lettre, une liste Excel, Calc ou CSV, et un exemplaire par personne, avec aperçu.
- **Formules mathématiques** : le bouton Σ (`Ctrl+Alt+M`) ouvre un éditeur avec aperçu ; on peut aussi taper `$x^2$` dans le texte. Dans Word, elles restent de vraies équations modifiables.
- **Affichage** : plan du document, page web sans découpe, mode concentration, zoom.

## Tableur

![Le tableur](docs/captures/tableur-light.png)

- **Plus de 460 fonctions** en français, avec aide pendant la frappe, références en couleur, noms de zones et explication des erreurs.
- **Classeurs entiers** : plusieurs feuilles, formules entre feuilles, feuilles masquées, couleurs d'onglet, jusqu'à 1 048 576 lignes et 16 384 colonnes.
- **Graphiques** : colonnes, barres, lignes, aires, secteurs, anneau, nuage de points, radar ; ils suivent les données.
- **Analyser** : tri, filtres, tableaux avec style, tableaux croisés, valeur cible, suppression des doublons, répartition en colonnes.
- **Mise en forme** : formats de nombres et de dates (y compris personnalisés), bordures, fusion, rotation, styles de cellule, mise en forme conditionnelle (règles, barres de données, nuances, icônes).
- **Contrôler la saisie** : listes déroulantes, cases à cocher, limites de valeurs, messages d'aide.
- **Confort** : recopie intelligente (jours, mois, suites), collage spécial, volets figés, notes, liens, images, sons et vidéos.
- **Impression** : zone à imprimer, échelle, lignes répétées, en-tête et pied de page, aperçu.

## Présentations

![Les présentations](docs/captures/presentation-light.png)

- **Diapositives** : vignettes à glisser, sélection multiple, sections, diapositives masquées, trieuse, dispositions toutes prêtes, tailles 16:9, 4:3, A4 ou personnalisée, numéro, date et pied de page.
- **Thèmes** : neuf thèmes sobres (couleurs, polices, fond), modifiables, et des modèles prêts à remplir.
- **Texte** : plusieurs styles dans une même zone, puces et numéros à niveaux, interligne, colonnes, liens, ajustement automatique, reproduction de la mise en forme, rechercher et remplacer.
- **Objets** : plus de 130 formes, flèches qui restent collées aux formes, images (rogner, arrondir, luminosité, transparence), tableaux avec cellules fusionnées, graphiques, dégradés, ombres, rotation, groupes.
- **Placement** : repères intelligents, règle, quadrillage, aligner, répartir, ordre, volet Format.
- **Sons et vidéos** : lus pendant l'édition et la présentation, intégrés au `.pptx`.
- **Transitions et animations** : entrée, accent et sortie, au clic, avec ou après la précédente, réglées dans un volet.
- **Présenter** (`F5`) : pointeur, stylo, surligneur, écran noir, et mode présentateur (`Alt+F5`) avec notes, chrono et diapositive suivante pendant que le public voit l'autre fenêtre.
- **PowerPoint et OpenDocument** : tableaux et graphiques restent modifiables dans les fichiers `.pptx` et `.odp`. La plupart des éléments non repris sont signalés à l'ouverture.
- **Limites** : pas de commentaires ni d'objets 3D ; SmartArt devient des formes, les formules du texte simple.

## Ce qui n'est pas possible

- Travailler à plusieurs en même temps dans un document, comme dans Google Docs : Text to One n'a pas de serveur.
- Exécuter des macros (VBA) : elles sont ignorées, et Text to One le signale.
- Ouvrir les fichiers Word 95 et plus anciens, Pages et Keynote : Text to One explique quoi faire.
- Un PDF s'ouvre comme un texte à modifier, pas comme une copie exacte de la page.

## Installer

Les installateurs sont dans la page [Releases](../../releases) :

- **Windows** : `Text-to-One-Installation-x.y.z.exe`. Windows affichera « éditeur inconnu » : le programme n'est pas signé (la signature est payante). Clique sur « Informations complémentaires » puis « Exécuter quand même ».
- **Windows, sans installer** : `Text-to-One-x.y.z-Windows.zip` ; décompresse-le puis lance `Text to One.exe`.
- **Linux** : `Text-to-One-x.y.z.AppImage` (rends-le exécutable puis lance-le) ou `text-to-one_x.y.z_amd64.deb` (`sudo apt install ./text-to-one_x.y.z_amd64.deb`).

### Mises à jour

Le menu **Aide → Rechercher des mises à jour…** interroge la page des versions du dépôt (seule connexion faite, vers `api.github.com`, sans rien envoyer de toi ni de tes documents). Une vérification silencieuse a aussi lieu au démarrage, une fois par jour ; on la coupe dans le même menu (« Vérifier automatiquement au démarrage »). Quand une version plus récente existe :

- **AppImage** : « Mettre à jour » télécharge le nouveau fichier, vérifie son empreinte SHA-256 (donnée par GitHub) puis remplace l'ancien fichier et propose de redémarrer. Si l'empreinte ne correspond pas, ou si le dossier n'est pas modifiable, rien n'est changé.
- **Autres installations** (`.deb`, Windows) : le bouton ouvre la page de téléchargement.

## Développer

Il faut Node.js 22 ou plus récent.

```bash
npm install
npm start            # fabrique puis lance l'application
npm test             # tests des formats, du tableur, des présentations, du contrôleur et des fichiers
npm run test:ui      # tests de l'interface dans un navigateur
npm run test:e2e     # tests de la vraie application (demande un écran)
npm run dist         # fabrique les installateurs dans release/
```

Le texte repose sur [TipTap](https://tiptap.dev) (ProseMirror) et [docx](https://docx.js.org) pour l'export Word, le tableur sur [HyperFormula](https://hyperformula.handsontable.com), les anciens fichiers Excel sont lus par [SheetJS](https://sheetjs.com), les PDF par [PDF.js](https://mozilla.github.io/pdf.js/), et l'application tourne avec [Electron](https://www.electronjs.org).

## Licence

Text to One est un logiciel libre, distribué sous licence [GPL-3.0](LICENSE).
