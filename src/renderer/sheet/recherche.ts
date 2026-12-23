import { ChevronDown, ChevronUp, X } from 'lucide';
import { rechercher, remplacer, type OptionsDeRecherche, type Trouvé } from '../../formats/sheet/outils';
import { el, icône } from '../ui/dom';
import type { Atelier } from './atelier';

/** Rechercher et remplacer dans la feuille ou dans tout le classeur. */
export function créerRecherche(a: () => Atelier): { element: HTMLElement; ouvrir(remplacer: boolean): void; fermer(): void } {
  const barre = el('div', 'findbar');
  barre.hidden = true;
  barre.setAttribute('role', 'search');
  const champ = (étiquette: string): HTMLInputElement => {
    const c = el('input', 'find-input');
    c.type = 'text';
    c.placeholder = étiquette;
    c.setAttribute('aria-label', étiquette);
    c.spellcheck = false;
    return c;
  };
  const bouton = (classe: string, titre: string, contenu: Node | string, faire: () => void): HTMLButtonElement => {
    const b = el('button', classe);
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(contenu);
    b.addEventListener('click', faire);
    return b;
  };
  const [texte, par] = [champ('Rechercher'), champ('Remplacer par')];
  const compteur = el('span', 'find-count');
  compteur.setAttribute('aria-live', 'polite');
  const options: OptionsDeRecherche = {};
  let trouvés: Trouvé[] = [];
  let rang = -1;

  const chercher = () => { trouvés = rechercher(a().c, texte.value, options); };
  const montrer = () => {
    compteur.textContent = !texte.value ? '' : trouvés.length ? `${rang + 1} sur ${trouvés.length}` : 'Introuvable';
    const t = trouvés[rang];
    if (!t) return;
    if (t.feuille !== a().c.active) a().montrerFeuille(t.feuille);
    a().grille.select({ r: t.r, c: t.c });
  };
  const depuisIci = () => {
    chercher();
    const { r, c } = a().grille.active;
    rang = trouvés.findIndex((t) => t.feuille > a().c.active || (t.feuille === a().c.active && (t.r > r || (t.r === r && t.c >= c))));
    if (rang < 0 && trouvés.length) rang = 0;
    montrer();
  };
  const avancer = (sens: 1 | -1) => {
    const avant = trouvés[rang];
    chercher();
    if (!trouvés.length) { rang = -1; montrer(); return; }
    const ici = avant ? trouvés.findIndex((t) => t.feuille === avant.feuille && t.r === avant.r && t.c === avant.c) : -1;
    rang = ((ici < 0 ? rang - (sens > 0 ? 1 : 0) : ici) + sens + trouvés.length) % trouvés.length;
    montrer();
  };
  const remplacerIci = () => {
    const t = trouvés[rang];
    if (!t) { depuisIci(); return; }
    if (remplacer(a().c, [t], texte.value, par.value, options)) a().changé();
    avancer(1);
  };
  const toutRemplacer = () => {
    chercher();
    const n = remplacer(a().c, trouvés, texte.value, par.value, options);
    if (n) a().changé();
    a().notify({ kind: 'info', text: n ? `${n} cellule${n > 1 ? 's' : ''} modifiée${n > 1 ? 's' : ''}.` : 'Rien à remplacer.' });
    depuisIci();
  };

  const case_ = (libellé: string, clé: keyof OptionsDeRecherche): HTMLLabelElement => {
    const l = el('label', 'find-option');
    const c = el('input');
    c.type = 'checkbox';
    c.addEventListener('change', () => { options[clé] = c.checked; depuisIci(); });
    l.append(c, libellé);
    return l;
  };
  const fermer = () => { barre.hidden = true; a().grille.focaliser(); };
  const l1 = el('div', 'find-row');
  l1.append(texte, compteur, bouton('tb-btn', 'Précédent (Maj+Entrée)', icône(ChevronUp, 16), () => avancer(-1)), bouton('tb-btn', 'Suivant (Entrée)', icône(ChevronDown, 16), () => avancer(1)), bouton('tb-btn', 'Fermer (Échap)', icône(X, 16), fermer));
  const l2 = el('div', 'find-row');
  l2.append(par, bouton('btn', 'Remplacer', 'Remplacer', remplacerIci), bouton('btn', 'Tout remplacer', 'Tout remplacer', toutRemplacer));
  const l3 = el('div', 'find-row find-options');
  l3.append(case_('Respecter la casse', 'casse'), case_('Cellule entière', 'entier'), case_('Dans les formules', 'formules'), case_('Toutes les feuilles', 'partout'));
  barre.append(l1, l2, l3);
  texte.addEventListener('input', depuisIci);
  barre.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); fermer(); }
    else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text') { e.preventDefault(); if (e.target === par) remplacerIci(); else avancer(e.shiftKey ? -1 : 1); }
  });
  return {
    element: barre,
    ouvrir(avecRemplacement) {
      barre.hidden = false;
      l2.hidden = !avecRemplacement;
      texte.focus();
      texte.select();
      if (texte.value) depuisIci();
    },
    fermer,
  };
}
