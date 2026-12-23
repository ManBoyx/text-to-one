import { appliquerDisposition, réinitialiser } from '../../formats/slides/themes';
import { proposer, type LigneDeContexte } from '../ui/contexte';
import { préférences, changerPréférences } from '../ui/preferences';
import type { Atelier } from './atelier';
import { ouvrirDescription, ouvrirNuméroDeDépart, ouvrirTaille } from './fenetres';
import { modifierGraphique, type OutilsPrésentation } from './ruban-presentations';
import { agirSurTableau } from './tableaux';

/** Le clic droit : sur une vignette, un objet, une cellule ou le fond de la diapositive. */
export function brancherClicDroit(a: Atelier, o: OutilsPrésentation, vignettes: HTMLElement, zone: HTMLElement): void {
  const { scène, bridge } = a;
  const choisir = (id: string): void => a.changer(() => { for (const i of a.choisies()) appliquerDisposition(a.doc, a.doc.slides[i], id); }, 'textes');
  const dispositions = (): LigneDeContexte => ({ libellé: 'Disposition', sous: a.doc.layouts.slice(0, 40).map((l) => ({ libellé: l.name, faire: () => choisir(l.id) })) });

  vignettes.addEventListener('contextmenu', () => {
    const n = a.choisies().length;
    proposer(bridge, [
      { libellé: 'Couper', faire: () => o.presse.couper() }, { libellé: 'Copier', faire: () => o.presse.copier() }, { libellé: 'Coller', faire: () => void o.presse.coller() }, null,
      { libellé: 'Nouvelle diapositive', faire: () => a.faire('slides:new-slide') }, { libellé: n > 1 ? `Dupliquer les ${n} diapositives` : 'Dupliquer la diapositive', faire: () => a.faire('slides:duplicate-slide') }, { libellé: n > 1 ? `Supprimer les ${n} diapositives` : 'Supprimer la diapositive', faire: () => a.faire('slides:delete-slide') }, null,
      dispositions(), { libellé: 'Réinitialiser la mise en page', faire: () => a.changer(() => { for (const i of a.choisies()) réinitialiser(a.doc, a.doc.slides[i]); }, 'textes') },
      { libellé: 'Commencer une section ici…', faire: () => o.section('ajouter') }, null, { libellé: a.diapo.hidden ? 'Montrer pendant le diaporama' : 'Masquer pendant le diaporama', faire: () => o.masquer() },
    ]);
  });

  zone.addEventListener('contextmenu', () => {
    const s = scène.sélection();
    if (!s.length) {
      return proposer(bridge, [
        { libellé: 'Coller', faire: () => void o.presse.coller() }, null, dispositions(), { libellé: 'Arrière-plan…', faire: () => o.format.montrerSection('fond') }, { libellé: 'Taille des diapositives…', faire: () => void ouvrirTaille(a) }, null,
        { libellé: préférences().regle ? 'Masquer la règle' : 'Afficher la règle', faire: () => changerPréférences({ regle: !préférences().regle }) }, { libellé: o.vue.grille ? 'Masquer le quadrillage' : 'Afficher le quadrillage', faire: () => o.changerVue('grille') }, { libellé: "Notes de l'orateur", faire: () => { if (!o.vue.notes) o.changerVue('notes'); } },
      ]);
    }
    const x = s[0];
    const seul = s.length === 1;
    const lignes: LigneDeContexte[] = [];
    if (scène.enSaisie) {
      const t = scène.étatDuTexte();
      lignes.push({ libellé: 'Lien…', faire: () => o.lien() });
      if (t?.bullet?.num) lignes.push({ libellé: 'Numéro de départ…', faire: () => void ouvrirNuméroDeDépart(a) });
      lignes.push(null);
    } else lignes.push({ libellé: 'Couper', faire: () => o.presse.couper() }, { libellé: 'Copier', faire: () => o.presse.copier() }, { libellé: 'Coller', faire: () => void o.presse.coller() }, { libellé: 'Dupliquer', faire: () => scène.dupliquer() }, { libellé: 'Supprimer', faire: () => scène.supprimer() }, null);
    if (seul && x.type === 'table') lignes.push(
      { libellé: 'Insérer', sous: [{ libellé: 'Une ligne au-dessus', faire: () => agirSurTableau(a, 'rangée-avant') }, { libellé: 'Une ligne au-dessous', faire: () => agirSurTableau(a, 'rangée-après') }, { libellé: 'Une colonne à gauche', faire: () => agirSurTableau(a, 'colonne-avant') }, { libellé: 'Une colonne à droite', faire: () => agirSurTableau(a, 'colonne-après') }] },
      { libellé: 'Supprimer les lignes', faire: () => agirSurTableau(a, 'retirer-rangées') }, { libellé: 'Supprimer les colonnes', faire: () => agirSurTableau(a, 'retirer-colonnes') }, { libellé: 'Fusionner les cellules', disponible: !!scène.cellules && (scène.cellules.r0 !== scène.cellules.r1 || scène.cellules.c0 !== scène.cellules.c1), faire: () => agirSurTableau(a, 'fusionner') }, null,
    );
    if (seul && x.type === 'chart') lignes.push({ libellé: 'Modifier les données…', faire: () => void modifierGraphique(a) }, null);
    if (seul && x.type === 'image') lignes.push({ libellé: scène.rogne ? 'Terminer le rognage' : 'Rogner', faire: () => scène.rogner() }, null);
    if (seul && x.type === 'shape' && !scène.enSaisie) lignes.push({ libellé: 'Modifier le texte', faire: () => scène.commencerSaisie(x.id, 'tout') }, null);
    lignes.push(
      { libellé: 'Ordre', sous: [{ libellé: 'Premier plan', faire: () => scène.ordonner('avant') }, { libellé: 'Avancer', faire: () => scène.ordonner('monter') }, { libellé: 'Reculer', faire: () => scène.ordonner('descendre') }, { libellé: 'Arrière-plan', faire: () => scène.ordonner('arrière') }] },
      ...(s.length > 1 ? [{ libellé: 'Grouper', faire: () => scène.grouper() }] : []), ...(s.some((y) => y.type === 'group') ? [{ libellé: 'Dissocier', faire: () => scène.dégrouper() }] : []),
      ...(scène.enSaisie ? [] : [{ libellé: 'Lien…', faire: () => o.lien() }]), null,
      ...(seul ? [{ libellé: 'Texte de remplacement…', faire: () => void ouvrirDescription(a) }] : []), { libellé: 'Animer…', faire: () => o.animations.ouvrir() }, { libellé: 'Format…', faire: () => o.format.ouvrir() },
    );
    proposer(bridge, lignes);
  });
}
