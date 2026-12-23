import { clé } from '../../formats/sheet/classeur';
import { MAX_COLS, MAX_ROWS } from '../../formats/sheet/model';
import { proposer, type LigneDeContexte } from '../ui/contexte';
import { décalerCellules, effacer, fusionner, estFusionnée, insérer, masquer, ouvrirLien, supprimer, trierPar, filtrer } from './actions';
import type { Atelier } from './atelier';
import { ouvrirChoix, ouvrirCollageSpécial, ouvrirFormatDeCellule, ouvrirLienDeCellule, ouvrirNoteDeCellule, ouvrirObjet, ouvrirTaille } from './fenetres-tableur';

/** Le clic droit sur la grille : ce qu'on peut faire de l'endroit visé, ajouté au menu du système. */
export function brancherClicDroit(a: Atelier): void {
  a.grille.element.addEventListener('contextmenu', () => {
    const { c, grille } = a;
    if (a.saisie.active) return;
    const o = a.objets.courant;
    if (o) {
      proposer(a.bridge, [
        { libellé: o.graphique ? 'Modifier le graphique…' : 'Réglages…', faire: () => void ouvrirObjet(a, o) },
        { libellé: 'Dupliquer', faire: () => a.objets.dupliquer() },
        { libellé: 'Mettre devant', faire: () => a.objets.ordonner(true) },
        { libellé: 'Mettre derrière', faire: () => a.objets.ordonner(false) },
        null,
        { libellé: 'Supprimer', faire: () => a.objets.supprimer() },
      ]);
      return;
    }
    const z = grille.range();
    const [colonnes, lignes] = [z.r1 === 0 && z.r2 >= MAX_ROWS - 1, z.c1 === 0 && z.c2 >= MAX_COLS - 1];
    const { r, c: k } = grille.active;
    const collage: LigneDeContexte = { libellé: 'Collage spécial', disponible: a.presse.plein, sous: [
      { libellé: 'Valeurs', faire: () => void a.presse.coller({ quoi: 'valeurs' }) }, { libellé: 'Formules', faire: () => void a.presse.coller({ quoi: 'formules' }) }, { libellé: 'Mise en forme', faire: () => void a.presse.coller({ quoi: 'formats' }) },
      { libellé: 'Échanger lignes et colonnes', faire: () => void a.presse.coller({ transposer: true }) }, null, { libellé: 'Autres choix…', faire: () => void ouvrirCollageSpécial(a) },
    ] };
    if (colonnes !== lignes) {
      const axe = colonnes ? 'colonne' : 'ligne';
      const nom = colonnes ? 'colonne' : 'ligne';
      proposer(a.bridge, [
        collage, null,
        { libellé: `Insérer ${colonnes ? 'à gauche' : 'au-dessus'}`, faire: () => insérer(a, axe) },
        { libellé: `Insérer ${colonnes ? 'à droite' : 'en dessous'}`, faire: () => insérer(a, axe, true) },
        { libellé: 'Supprimer', faire: () => supprimer(a, axe) },
        { libellé: 'Effacer le contenu', faire: () => effacer(a) },
        null,
        { libellé: colonnes ? 'Largeur de colonne…' : 'Hauteur de ligne…', faire: () => void ouvrirTaille(a, axe) },
        { libellé: 'Taille automatique', faire: () => grille.ajuster(colonnes ? 'c' : 'r', colonnes ? z.c1 : z.r1) },
        { libellé: `Masquer la ${nom}`, faire: () => masquer(a, axe, true) },
        { libellé: `Afficher les ${nom}s masquées`, faire: () => masquer(a, axe, false) },
        null,
        ...(colonnes ? [{ libellé: 'Trier du plus petit au plus grand', faire: () => { grille.select({ r: 0, c: z.c1 }); trierPar(a, 1); } }, { libellé: 'Trier du plus grand au plus petit', faire: () => { grille.select({ r: 0, c: z.c1 }); trierPar(a, -1); } }, null] : []),
        { libellé: 'Format de cellule…', faire: () => void ouvrirFormatDeCellule(a) },
      ]);
      return;
    }
    const [lien, note] = [c.f.liens.has(clé(r, k)), c.f.notes.has(clé(r, k))];
    const flèche = grille.vue.querySelector<HTMLElement>('.sg-fleche');
    proposer(a.bridge, [
      collage, null,
      { libellé: 'Insérer', sous: [{ libellé: 'Ligne au-dessus', faire: () => insérer(a, 'ligne') }, { libellé: 'Ligne en dessous', faire: () => insérer(a, 'ligne', true) }, { libellé: 'Colonne à gauche', faire: () => insérer(a, 'colonne') }, { libellé: 'Colonne à droite', faire: () => insérer(a, 'colonne', true) }, null, { libellé: 'Cellules, en poussant vers le bas', faire: () => décalerCellules(a, 'bas') }, { libellé: 'Cellules, en poussant vers la droite', faire: () => décalerCellules(a, 'droite') }] },
      { libellé: 'Supprimer', sous: [{ libellé: 'La ligne', faire: () => supprimer(a, 'ligne') }, { libellé: 'La colonne', faire: () => supprimer(a, 'colonne') }, null, { libellé: 'Les cellules, en remontant celles du dessous', faire: () => décalerCellules(a, 'haut') }, { libellé: 'Les cellules, en ramenant celles de droite', faire: () => décalerCellules(a, 'gauche') }] },
      { libellé: 'Effacer', sous: [{ libellé: 'Le contenu', faire: () => effacer(a) }, { libellé: 'La mise en forme', faire: () => effacer(a, 'formats') }, { libellé: 'Tout', faire: () => effacer(a, 'tout') }] },
      null,
      ...(flèche ? [{ libellé: 'Choisir dans la liste…', faire: () => ouvrirChoix(a, flèche) }] : []),
      { libellé: 'Trier', sous: [{ libellé: 'Du plus petit au plus grand', faire: () => trierPar(a, 1) }, { libellé: 'Du plus grand au plus petit', faire: () => trierPar(a, -1) }] },
      { libellé: c.f.filtre ? 'Retirer le filtre' : 'Filtrer', faire: () => filtrer(a) },
      null,
      ...(estFusionnée(a) ? [{ libellé: 'Annuler la fusion', faire: () => fusionner(a, 'défaire') }] : grille.seule() ? [] : [{ libellé: 'Fusionner les cellules', faire: () => fusionner(a, 'tout') }]),
      ...(lien ? [{ libellé: 'Ouvrir le lien', faire: () => ouvrirLien(a, r, k) }] : []),
      { libellé: lien ? 'Modifier le lien…' : 'Lien…', faire: () => void ouvrirLienDeCellule(a) },
      { libellé: note ? 'Modifier la note…' : 'Ajouter une note…', faire: () => void ouvrirNoteDeCellule(a) },
      { libellé: 'Format de cellule…', faire: () => void ouvrirFormatDeCellule(a) },
    ]);
  });
}
