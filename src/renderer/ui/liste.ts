import { ChevronDown } from 'lucide';
import { el, icône } from './dom';
import { attacherPopup } from './popup';

export interface Option {
  valeur: string;
  libellé: string;
  /** Style de l'aperçu dans la liste (la police écrite dans sa propre police, par exemple). */
  style?: Partial<CSSStyleDeclaration>;
  /** Intertitre affiché au-dessus de la première option du groupe. */
  groupe?: string;
}

export interface DéfListe {
  titre: string;
  classe?: string;
  largeur?: number;
  options: () => Option[];
  /** La valeur courante ; une chaîne vide quand la sélection en mélange plusieurs. */
  valeur: () => string;
  choisir: (valeur: string) => void;
  /** Permet de taper une valeur ; renvoie la valeur à appliquer, ou null si elle ne convient pas. */
  libre?: (saisie: string) => string | null;
  /** Comment écrire la valeur courante quand elle n'est pas dans la liste. */
  écrire?: (valeur: string) => string;
  disponible?: () => boolean;
}

/** Une liste déroulante avec aperçu, où l'on peut aussi taper (police, taille, style, format…). */
export function créerListe(d: DéfListe): { element: HTMLElement; refresh(): void } {
  const boîte = el('div', `liste ${d.classe ?? ''}`.trim());
  if (d.largeur) boîte.style.width = `${d.largeur}px`;
  const champ = el('input', 'liste-champ');
  champ.type = 'text';
  champ.title = d.titre;
  champ.setAttribute('aria-label', d.titre);
  champ.setAttribute('role', 'combobox');
  champ.spellcheck = false;
  champ.readOnly = !d.libre;
  const chevron = el('span', 'liste-chevron');
  chevron.append(icône(ChevronDown, 14));
  boîte.append(champ, chevron);

  const refresh = () => {
    const valeur = d.valeur();
    const option = d.options().find((o) => o.valeur === valeur);
    boîte.dataset.valeur = valeur;
    if (document.activeElement !== champ || !d.libre) champ.value = option?.libellé ?? d.écrire?.(valeur) ?? valeur;
    const actif = d.disponible?.() ?? true;
    champ.disabled = !actif;
    boîte.classList.toggle('is-disabled', !actif);
  };

  const popup = attacherPopup(
    boîte,
    (fermer) => {
      const liste = el('div', 'liste-options');
      liste.setAttribute('role', 'listbox');
      liste.setAttribute('aria-label', d.titre);
      const courante = d.valeur();
      let groupe: string | undefined;
      for (const o of d.options()) {
        if (o.groupe !== groupe) {
          groupe = o.groupe;
          if (groupe) liste.append(el('div', 'menu-titre', groupe));
        }
        const b = el('button', 'liste-option', o.libellé);
        b.type = 'button';
        b.dataset.valeur = o.valeur;
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', String(o.valeur === courante));
        if (o.style) Object.assign(b.style, o.style);
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => {
          fermer();
          champ.blur();
          d.choisir(o.valeur);
        });
        liste.append(b);
      }
      requestAnimationFrame(() => liste.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' }));
      return liste;
    },
    { sansClic: true, largeurDuBouton: true },
  );

  boîte.addEventListener('mousedown', (e) => {
    if (champ.disabled) return;
    // Sans saisie possible, un clic ne doit pas retirer la sélection du document.
    if (!d.libre || (e.target as HTMLElement).closest('.liste-chevron')) e.preventDefault();
  });
  boîte.addEventListener('click', (e) => {
    if (champ.disabled) return;
    if (d.libre && !(e.target as HTMLElement).closest('.liste-chevron')) champ.select();
    popup.toggle();
  });
  const validerSaisie = () => {
    const valeur = d.libre?.(champ.value.trim()) ?? null;
    popup.close();
    champ.blur();
    if (valeur !== null && valeur !== d.valeur()) d.choisir(valeur);
    refresh();
  };
  champ.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && d.libre) {
      e.preventDefault();
      validerSaisie();
    } else if (e.key === 'Escape') {
      popup.close();
      champ.blur();
      refresh();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (!d.libre && (e.key === 'Enter' || e.key === ' '))) {
      e.preventDefault();
      const options = d.options();
      if (!options.length) return;
      if (e.key === 'Enter' || e.key === ' ') return popup.toggle();
      const rang = options.findIndex((o) => o.valeur === d.valeur());
      const suivant = options[Math.max(0, Math.min(options.length - 1, rang + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (suivant) d.choisir(suivant.valeur);
      refresh();
      champ.focus();
    }
  });
  champ.addEventListener('blur', refresh);
  refresh();
  return { element: boîte, refresh };
}
