import { ChevronDown, EyeOff, Plus } from 'lucide';
import { el, icône } from '../ui/dom';
import { proposer } from '../ui/contexte';
import { créerPalette } from '../ui/color-button';
import { attacherPopup } from '../ui/popup';
import { créerMenu } from '../ui/menu';
import { demander } from '../ui/formulaire';
import { prêt, type Atelier } from './atelier';

/** Les onglets des feuilles, en bas de la fenêtre. */
export function créerOnglets(a: () => Atelier): { element: HTMLElement; actualiser(): void; renommer(i?: number): void } {
  const element = el('div', 'sh-onglets');
  const liste = el('div', 'sh-feuilles');
  liste.setAttribute('role', 'tablist');
  liste.setAttribute('aria-label', 'Feuilles du classeur');
  const bouton = (titre: string, contenu: Node, action: string): HTMLButtonElement => {
    const b = el('button', 'tb-btn');
    b.type = 'button';
    b.title = titre;
    b.dataset.action = action;
    b.setAttribute('aria-label', titre);
    b.append(contenu);
    return b;
  };
  const ajouter = bouton('Nouvelle feuille (Maj+F11)', icône(Plus, 16), 'sheet:add');
  const toutes = bouton('Toutes les feuilles', icône(ChevronDown, 16), 'sheet:list');
  ajouter.addEventListener('click', () => { if (!prêt(a())) return; a().c.ajouterFeuille(); a().changé(); a().grille.retrouver(); a().grille.focaliser(); });
  attacherPopup(toutes, (fermer) => créerMenu(a().c.feuilles.map((f, i) => ({ libellé: f.nom, cochée: i === a().c.active, ...(f.cachee ? { icône: EyeOff, titre: 'Feuille masquée : cliquer pour l’afficher' } : {}), faire: () => { if (f.cachee) { a().c.changer({ cachee: undefined }, f); a().changé(); } a().montrerFeuille(i); } })), fermer));
  element.append(toutes, ajouter, liste);
  let dessinée = '';

  const renommer = (i = a().c.active) => {
    const onglet = liste.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (!onglet) return;
    const champ = el('input', 'sh-feuille-nom');
    champ.value = a().c.feuilles[i].nom;
    champ.maxLength = 31;
    champ.setAttribute('aria-label', 'Nom de la feuille');
    champ.style.width = `${Math.max(60, onglet.offsetWidth)}px`;
    let fini = false;
    const finir = (garder: boolean) => {
      if (fini) return;
      fini = true;
      const nom = champ.value.trim();
      if (garder && nom && nom !== a().c.feuilles[i].nom) {
        const écrit = a().c.renommerFeuille(nom, i);
        if (écrit !== nom) a().notify({ kind: 'info', text: `La feuille s'appelle « ${écrit} » : ce nom était déjà pris ou contenait des signes interdits.` });
      }
      dessinée = '';
      a().changé();
      actualiser();
      a().grille.focaliser();
    };
    champ.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finir(true); else if (e.key === 'Escape') finir(false); });
    champ.addEventListener('blur', () => finir(true));
    onglet.replaceChildren(champ);
    champ.focus();
    champ.select();
  };
  const supprimer = async (i: number) => {
    const { c } = a();
    const f = c.feuilles[i];
    if (f.cellules.size || f.objets.length) {
      const choix = await demander({ titre: `Supprimer « ${f.nom} » ?`, texte: 'Son contenu disparaît du classeur. Ctrl+Z la fait revenir.', boutons: [{ id: 'non', libellé: 'Annuler' }, { id: 'oui', libellé: 'Supprimer', principal: true }] });
      if (choix !== 'oui') return;
    }
    if (!c.supprimerFeuille(i)) { a().notify({ kind: 'info', text: 'Un classeur garde toujours au moins une feuille visible.' }); return; }
    a().changé();
    a().grille.retrouver();
    a().grille.focaliser();
  };
  const colorer = (i: number, ancre: HTMLElement) => {
    attacherPopup(ancre, (fermer) => créerPalette({ courante: () => a().c.feuilles[i].couleur ?? null, aucune: 'Aucune couleur', appliquer: (x: string | null) => { a().c.changer({ couleur: x ?? undefined }, a().c.feuilles[i]); a().changé(); } }, fermer), { sansClic: true }).toggle();
  };

  function actualiser(): void {
    const { c } = a();
    const signe = c.feuilles.map((f) => `${f.id}:${f.nom}:${f.couleur ?? ''}:${f.cachee ?? ''}`).join('|') + `#${c.active}`;
    if (signe === dessinée) return;
    dessinée = signe;
    liste.replaceChildren(...c.feuilles.flatMap((f, i) => {
      if (f.cachee) return [];
      const b = el('button', 'sh-feuille', f.nom);
      b.type = 'button';
      b.dataset.i = String(i);
      b.draggable = true;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(i === c.active));
      if (f.couleur) { b.classList.add('est-colorée'); b.style.setProperty('--onglet', f.couleur); }
      b.addEventListener('mousedown', (e) => {
        // Pendant l'écriture d'une formule, changer de feuille sert à y désigner des cellules.
        if (a().saisie.estFormule) e.preventDefault();
      });
      b.addEventListener('click', () => { if (i !== a().c.active) a().montrerFeuille(i); });
      b.addEventListener('dblclick', () => renommer(i));
      b.addEventListener('contextmenu', () => {
        if (i !== a().c.active) a().montrerFeuille(i);
        const cachées = c.feuilles.filter((x) => x.cachee);
        proposer(a().bridge, [
          { libellé: 'Insérer une feuille', faire: () => ajouter.click() },
          { libellé: 'Dupliquer', faire: () => { a().c.dupliquerFeuille(i); a().changé(); a().grille.retrouver(); } },
          { libellé: 'Renommer…', faire: () => renommer(i) },
          { libellé: 'Supprimer', disponible: c.feuilles.filter((x) => !x.cachee).length > 1, faire: () => void supprimer(i) },
          null,
          { libellé: 'Couleur d’onglet…', faire: () => { const o = liste.querySelector<HTMLElement>(`[data-i="${i}"]`); if (o) colorer(i, o); } },
          { libellé: 'Déplacer à gauche', disponible: i > 0, faire: () => { a().c.déplacerFeuille(i, i - 1); a().changé(); } },
          { libellé: 'Déplacer à droite', disponible: i < c.feuilles.length - 1, faire: () => { a().c.déplacerFeuille(i, i + 1); a().changé(); } },
          null,
          { libellé: 'Masquer', disponible: c.feuilles.filter((x) => !x.cachee).length > 1, faire: () => { const suivante = c.feuilles.findIndex((x, k) => k !== i && !x.cachee); a().montrerFeuille(suivante); a().c.changer({ cachee: true }, c.feuilles[i]); a().changé(); } },
          { libellé: 'Afficher', disponible: cachées.length > 0, sous: cachées.map((x) => ({ libellé: x.nom, faire: () => { a().c.changer({ cachee: undefined }, x); a().changé(); a().montrerFeuille(a().c.feuilles.indexOf(x)); } })) },
        ]);
      });
      b.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('application/x-tto-feuille', String(i)); });
      b.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('application/x-tto-feuille')) { e.preventDefault(); b.classList.add('est-visée'); } });
      b.addEventListener('dragleave', () => b.classList.remove('est-visée'));
      b.addEventListener('drop', (e) => {
        const de = e.dataTransfer?.getData('application/x-tto-feuille');
        if (!de) return;
        e.preventDefault();
        a().c.déplacerFeuille(Number(de), i);
        a().changé();
      });
      return [b];
    }));
    liste.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  return { element, actualiser, renommer };
}
