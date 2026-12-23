# Text to One 2.0 : cahier des charges

But : une suite très inspirée d'Office et de Google Docs / Sheets / Slides, qui ouvre et réécrit les fichiers des autres.

## Règles communes
- Tout en français (interface, messages, commentaires, commits). Tutoiement. Aucune emoji : icônes lucide.
- Interface neutre : la couleur seulement sur le logo. Pas de dégradé, pas de vert décoratif, pas de grande carte colorée.
- CSP `script-src 'self'` : pas d'eval, rien de chargé depuis Internet.
- Un fichier ouvert est une donnée non fiable : pas de HTML brut inséré, adresses filtrées, tailles bornées.
- `import()` : toujours lire `.default` ou un nom ASCII. Un export accentué lu par `import()` est éliminé à la construction.
- Ce qu'un format ne garde pas se déclare dans `codec.pertes(kind, doc)` ; ce qu'une ouverture n'a pas repris, dans `warnings`.
- Commits sans ligne de co-auteur. Ne rien pousser, ne rien publier.
- Commandes lourdes : une à la fois, par `~/Projets/raccord/outils/doux`, sans fenêtre ni son sur le bureau.

## Socle (fait)
- `ui/cadre.ts` : en-tête + ruban + page Fichier. `ui/ruban.ts` : onglets, groupes, onglets contextuels (`visible`).
- `ui/{menu,liste,color-button,formulaire,volet,zoom,polices,popup,preferences}.ts`.
- `formats/{xml,signature}.ts`, `formats/ooxml/{paquet,couleurs,graphique}.ts`, `formats/odf/paquet.ts`.
- `shared/graphiques.ts` : modèle et dessin SVG des graphiques.
- `modeles/{texte,tableur,presentations}.ts` : modèles de l'accueil.
- Tests d'interface : `cliquer`, `choisirDansListe`, `choisirCouleur`, `ongletDuRuban` dans `tests/ui/fake-bridge.ts`.

## Texte — `renderer/editor`, `formats/*.ts`, `shared/schema.ts`, `modeles/texte.ts`
- Formats lus : odt, ott, fodt, rtf, html, md, epub, doc, pdf (texte), docm, dotx. Écrits : odt, rtf, epub, docx enrichi.
- Pages à l'écran, en-têtes et pieds, numéros, taille, orientation, marges, colonnes, filigrane.
- Styles modifiables, notes de bas de page, sommaire tenu à jour, plan, commentaires, suivi des modifications.
- Tableaux complets, images redimensionnables et habillées, caractères spéciaux, reproduire la mise en forme, casse, statistiques.

## Tableur — `renderer/sheet`, `formats/sheet`, `modeles/tableur.ts`
- Plusieurs feuilles, fusion, bordures, renvoi à la ligne, polices, hauteurs, masquer, figer, tri, filtre.
- Mise en forme conditionnelle, validation, dates, formats personnalisés, noms, notes, images, graphiques, tableau croisé simple.
- Poignée de recopie, somme automatique, assistant de fonctions, autocomplétion, rechercher, collage spécial, doublons, impression.
- xlsx complet, ods, et par SheetJS (`@e965/xlsx`, à la demande) : xls, xlsb, numbers, dbf, slk, dif. csv, tsv, html.

## Présentations — `renderer/slides`, `formats/slides`, `modeles/presentations.ts`
- Texte riche, polices, thèmes, dispositions, 30 formes et plus, lignes, flèches, tableaux, graphiques, rotation.
- Multi-sélection, groupes, alignement, repères, ombre, dégradé, transitions, animations, notes, mode présentateur, trieuse.
- pptx (lecture et écriture), odp, ppt (lecture), pdf, png, zip d'images.

## Fin
Intégration, relecture, essais croisés avec LibreOffice, README, version 2.0.0, publication, installation.
