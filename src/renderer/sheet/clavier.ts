import { validationDe } from '../../formats/sheet/regles';
import { MAX_COLS, MAX_ROWS } from '../../formats/sheet/model';
import { basculer, dater, effacer, filtrer, border, décalerCellules, insérer, masquer, remplir, somme, souligner, supprimer } from './actions';
import type { Atelier } from './atelier';
import { ouvrirChoix, ouvrirCollageSpécial, ouvrirFonctions, ouvrirFormatDeCellule, ouvrirLienDeCellule, ouvrirNoteDeCellule, gérerNoms } from './fenetres-tableur';

/** Les raccourcis de la grille, les mêmes que dans Excel. */
export function surTouche(a: Atelier, e: KeyboardEvent, annuler: () => void, rétablir: () => void): void {
  const { grille: g, c } = a;
  if (e.isComposing) return;
  if (a.objets.surTouche(e)) { e.preventDefault(); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  const altGr = e.getModifierState('AltGraph') || (e.ctrlKey && e.altKey);
  const { r, c: k } = g.active;
  const fait = (faire: () => unknown): void => { e.preventDefault(); void faire(); };
  const flèche = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key];

  if (flèche && e.altKey) {
    if (e.key === 'ArrowDown') { const b = g.vue.querySelector<HTMLElement>('.sg-fleche') ?? g.vue.querySelector<HTMLElement>(`.sg-cell[data-r="${r}"][data-c="${k}"] .sg-filtre`); if (b?.classList.contains('sg-fleche')) fait(() => ouvrirChoix(a, b)); else if (b) fait(() => b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))); }
    return;
  }
  if (flèche) return fait(() => (ctrl ? g.sauter(...flèche, e.shiftKey) : g.déplacer(...flèche, e.shiftKey)));
  switch (e.key) {
    case 'Enter': return fait(() => g.avancer(e.shiftKey ? -1 : 1, 0));
    case 'Tab': return fait(() => g.avancer(0, e.shiftKey ? -1 : 1));
    case 'Home': return fait(() => { const z = { r: ctrl ? 0 : e.shiftKey ? g.range().r2 : r, c: 0 }; if (e.shiftKey) g.select(g.active, z); else g.select(z); });
    case 'End': if (ctrl) fait(() => { const x = c.étendue(); const z = { r: Math.max(0, x.r), c: Math.max(0, x.c) }; if (e.shiftKey) g.select(g.active, z); else g.select(z); }); return;
    case 'PageDown': case 'PageUp': {
      const sens = e.key === 'PageDown' ? 1 : -1;
      if (ctrl) return fait(() => { let i = c.active + sens; while (c.feuilles[i]?.cachee) i += sens; if (c.feuilles[i]) a.montrerFeuille(i); });
      return fait(() => (e.altKey ? g.déplacer(0, sens * 8, e.shiftKey) : g.déplacer(sens * g.page, 0, e.shiftKey)));
    }
    case 'Delete': return fait(() => effacer(a));
    case 'Backspace': return fait(() => a.saisie.commencer(''));
    case 'Escape': if (a.presse.plein) fait(() => a.presse.oublier()); return;
    case 'F2': return fait(() => (e.shiftKey ? ouvrirNoteDeCellule(a) : a.saisie.commencer()));
    case 'F3': return fait(() => (ctrl ? gérerNoms(a) : e.shiftKey ? ouvrirFonctions(a) : undefined));
    case 'F9': return fait(() => { c.noms = [...c.noms]; a.rafraîchir(); });
    case 'F11': if (e.shiftKey) fait(() => { c.ajouterFeuille(); a.changé(); g.retrouver(); }); return;
  }
  if (e.altKey && !e.ctrlKey && !altGr) { if (e.key === '=') fait(() => somme(a)); return; }
  if (ctrl && !altGr) {
    const touche = e.key.toLowerCase();
    if (e.shiftKey) {
      switch (touche) {
        case 'l': return fait(() => filtrer(a));
        case 'v': return; // le collage sans mise en forme arrive par l'évènement « paste »
        case 'z': return fait(rétablir);
        case ' ': return fait(() => g.sélectionnerTableau());
        case '+': return fait(() => insérerIci(a));
        case ':': return fait(() => dater(a, true));
        case '(': return fait(() => masquer(a, 'ligne', false));
        case '&': case '7': return fait(() => border(a, 'exterieur', { t: 'thin', c: '#000000' }));
      }
    }
    switch (touche) {
      case 'a': return fait(() => g.sélectionnerTableau());
      case 'b': return fait(() => basculer(a, 'b'));
      case 'i': return fait(() => basculer(a, 'i'));
      case 'u': return fait(() => souligner(a));
      case 'd': return fait(() => remplir(a, 'bas'));
      case 'r': return fait(() => remplir(a, 'droite'));
      case 'k': return fait(() => ouvrirLienDeCellule(a));
      case 'f': return fait(() => a.chercher(false));
      case 'h': return fait(() => a.chercher(true));
      case 'z': return fait(annuler);
      case 'y': return fait(rétablir);
      case ' ': return fait(() => g.choisir(g.zones.map((z) => ({ r1: 0, c1: z.c1, r2: MAX_ROWS - 1, c2: z.c2 })), g.active, false));
      case ';': return fait(() => dater(a, false));
      case ':': return fait(() => dater(a, true));
      case '=': case '+': return fait(() => insérerIci(a));
      case '-': case '6': if (touche === '-' || e.code === 'Digit6') return fait(() => { const z = g.range(); if (z.r2 >= MAX_ROWS - 1) supprimer(a, 'colonne'); else if (z.c2 >= MAX_COLS - 1) supprimer(a, 'ligne'); else décalerCellules(a, 'haut'); }); return;
      case '`': return fait(() => { g.formules = !g.formules; a.rafraîchir(); });
    }
    // La rangée de chiffres, quelle que soit la disposition du clavier.
    if (e.code === 'Digit1' || touche === '1') return fait(() => ouvrirFormatDeCellule(a));
    if (e.code === 'Digit5' || touche === '5') return fait(() => basculer(a, 's'));
    if (e.code === 'Digit9') return fait(() => masquer(a, 'ligne', !e.shiftKey));
    if (e.code === 'Digit0') return fait(() => masquer(a, 'colonne', !e.shiftKey));
    if (e.altKey && touche === 'v') fait(() => ouvrirCollageSpécial(a));
    return;
  }
  if (e.key === ' ' && e.shiftKey) return fait(() => g.choisir(g.zones.map((z) => ({ r1: z.r1, c1: 0, r2: z.r2, c2: MAX_COLS - 1 })), g.active, false));
  if (e.key === ' ' && validationDe(c.f, r, k)?.type === 'case') return fait(() => g.basculerCase());
  // Écrire remplace le contenu. Une touche morte (^, ¨) ou une saisie composée continue dans la cellule.
  if (e.key === 'Dead' || e.key === 'Process') { a.saisie.commencer(''); return; }
  if (e.key.length === 1) fait(() => a.saisie.commencer(e.key));
}
function insérerIci(a: Atelier): void {
  const z = a.grille.range();
  if (z.r2 >= MAX_ROWS - 1) insérer(a, 'colonne');
  else if (z.c2 >= MAX_COLS - 1) insérer(a, 'ligne');
  else décalerCellules(a, 'bas');
}
