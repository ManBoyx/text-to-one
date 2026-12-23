import { créerPalette } from './color-button';
import { el } from './dom';
import { attacherPopup } from './popup';

interface ChampCommun {
  id: string;
  libellé: string;
  aide?: string;
  /** Onglet de la fenêtre où ranger le champ (les onglets n'apparaissent que s'il y en a plusieurs). */
  onglet?: string;
  /** Montre le champ seulement si la condition est vraie (elle reçoit les valeurs en cours). */
  si?: (valeurs: Valeurs) => boolean;
  /** Demi-largeur : deux champs courts côte à côte. */
  demi?: boolean;
}
export type Valeur = string | number | boolean | null;
export type Valeurs = Record<string, Valeur>;
export type Champ = ChampCommun &
  (
    | { type: 'texte'; valeur?: string; exemple?: string; suggestions?: string[]; masqué?: boolean }
    | { type: 'zone'; valeur?: string; lignes?: number; exemple?: string }
    | { type: 'nombre'; valeur?: number | null; min?: number; max?: number; pas?: number; unité?: string }
    | { type: 'curseur'; valeur?: number; min: number; max: number; pas?: number; unité?: string }
    | { type: 'choix'; valeur?: string; options: [string, string][] }
    | { type: 'radio'; valeur?: string; options: [string, string][] }
    | { type: 'case'; valeur?: boolean }
    | { type: 'couleur'; valeur?: string | null; aucune?: string }
    | { type: 'date'; valeur?: string }
    | { type: 'note' }
    | { type: 'libre'; element: HTMLElement; valeur?: Valeur; lire?: () => Valeur }
  );

export interface OptionsFormulaire {
  titre: string;
  intro?: string;
  champs: Champ[];
  valider?: string;
  annuler?: string;
  /** Un troisième bouton, à gauche (« Supprimer », « Réinitialiser »…) : ferme la fenêtre et renvoie son nom dans `bouton`. */
  autre?: string;
  largeur?: number;
  /** Renvoie un message si les valeurs ne conviennent pas : la fenêtre reste alors ouverte. */
  vérifier?: (valeurs: Valeurs) => string | null;
  /** Appelé à chaque changement (aperçu). */
  surChangement?: (valeurs: Valeurs) => void;
  aperçu?: HTMLElement;
}

/** Une fenêtre de réglages, décrite par la liste de ses champs. Renvoie null si l'utilisateur annule. */
export function ouvrirFormulaire(o: OptionsFormulaire): Promise<{ valeurs: Valeurs; bouton: 'valider' | 'autre' } | null> {
  return new Promise((résoudre) => {
    const boîte = el('dialog', 'dialog formulaire');
    if (o.largeur) boîte.style.width = `min(${o.largeur}px, calc(100vw - 32px))`;
    const formulaire = el('form', 'dialog-form');
    formulaire.method = 'dialog';
    formulaire.noValidate = true;
    const titre = el('h2', 'dialog-title', o.titre);
    titre.id = 'formulaire-titre';
    boîte.setAttribute('aria-labelledby', titre.id);
    formulaire.append(titre);
    if (o.intro) formulaire.append(el('p', 'theme-intro', o.intro));

    const lecteurs = new Map<string, () => Valeur>();
    const lignes: { champ: Champ; element: HTMLElement }[] = [];
    const lire = (): Valeurs => Object.fromEntries([...lecteurs].map(([id, f]) => [id, f()]));
    const erreur = el('p', 'formulaire-erreur');
    erreur.setAttribute('role', 'alert');
    const actualiser = () => {
      const valeurs = lire();
      for (const l of lignes) l.element.hidden = (l.champ.si ? !l.champ.si(valeurs) : false) || (onglets.length > 1 && (l.champ.onglet ?? onglets[0]) !== ongletCourant);
      erreur.textContent = '';
      o.surChangement?.(valeurs);
    };

    const onglets = [...new Set(o.champs.map((c) => c.onglet).filter((x): x is string => !!x))];
    let ongletCourant = onglets[0];
    if (onglets.length > 1) {
      const barre = el('div', 'formulaire-onglets');
      barre.setAttribute('role', 'tablist');
      for (const nom of onglets) {
        const b = el('button', 'formulaire-onglet', nom);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(nom === ongletCourant));
        b.addEventListener('click', () => {
          ongletCourant = nom;
          for (const autre of barre.children) autre.setAttribute('aria-selected', String(autre === b));
          actualiser();
        });
        barre.append(b);
      }
      formulaire.append(barre);
    }

    const corps = el('div', 'formulaire-corps');
    for (const c of o.champs) {
      const ligne = el(c.type === 'radio' ? 'fieldset' : c.type === 'libre' || c.type === 'note' || c.type === 'couleur' ? 'div' : 'label', `champ champ-${c.type}${c.demi ? ' champ-demi' : ''}`);
      ligne.dataset.champ = c.id;
      const nom = el(c.type === 'radio' ? 'legend' : 'span', 'champ-libellé', c.libellé);
      if (c.type !== 'case' && c.libellé) ligne.append(nom);
      const suivre = (e: HTMLElement) => {
        e.addEventListener('input', actualiser);
        e.addEventListener('change', actualiser);
        e.addEventListener('keydown', (k) => k.stopPropagation());
      };
      switch (c.type) {
        case 'texte': {
          const e = el('input', 'dialog-input');
          e.type = c.masqué ? 'password' : 'text';
          e.value = c.valeur ?? '';
          e.placeholder = c.exemple ?? '';
          e.spellcheck = false;
          if (c.suggestions?.length) {
            const liste = el('datalist');
            liste.id = `liste-${c.id}`;
            liste.append(...c.suggestions.map((s) => Object.assign(el('option'), { value: s })));
            e.setAttribute('list', liste.id);
            ligne.append(liste);
          }
          suivre(e);
          ligne.append(e);
          lecteurs.set(c.id, () => e.value);
          break;
        }
        case 'zone': {
          const e = el('textarea', 'dialog-input champ-zone-texte');
          e.rows = c.lignes ?? 4;
          e.value = c.valeur ?? '';
          e.placeholder = c.exemple ?? '';
          suivre(e);
          ligne.append(e);
          lecteurs.set(c.id, () => e.value);
          break;
        }
        case 'nombre': {
          const groupe = el('span', 'champ-nombre-groupe');
          const e = el('input', 'dialog-input');
          e.type = 'number';
          e.value = c.valeur === null || c.valeur === undefined ? '' : String(c.valeur);
          if (c.min !== undefined) e.min = String(c.min);
          if (c.max !== undefined) e.max = String(c.max);
          e.step = String(c.pas ?? 'any');
          suivre(e);
          groupe.append(e);
          if (c.unité) groupe.append(el('span', 'champ-unité', c.unité));
          ligne.append(groupe);
          lecteurs.set(c.id, () => {
            if (e.value.trim() === '' || !Number.isFinite(e.valueAsNumber)) return null;
            return Math.max(c.min ?? -Infinity, Math.min(c.max ?? Infinity, e.valueAsNumber));
          });
          break;
        }
        case 'curseur': {
          const groupe = el('span', 'champ-nombre-groupe');
          const e = el('input', 'zoom-curseur');
          e.type = 'range';
          [e.min, e.max, e.step] = [String(c.min), String(c.max), String(c.pas ?? 1)];
          e.value = String(c.valeur ?? 0);
          const affiché = el('output', 'champ-unité champ-curseur-valeur');
          const écrire = () => void (affiché.textContent = `${e.value}${c.unité ? ` ${c.unité}` : ''}`);
          écrire();
          e.addEventListener('input', écrire);
          e.addEventListener('dblclick', () => { e.value = String(c.valeur ?? 0); écrire(); actualiser(); });
          suivre(e);
          groupe.append(e, affiché);
          ligne.append(groupe);
          lecteurs.set(c.id, () => e.valueAsNumber);
          break;
        }
        case 'choix': {
          const e = el('select', 'dialog-input');
          for (const [valeur, libellé] of c.options) e.append(Object.assign(el('option', undefined, libellé), { value: valeur }));
          e.value = c.valeur ?? c.options[0]?.[0] ?? '';
          suivre(e);
          ligne.append(e);
          lecteurs.set(c.id, () => e.value);
          break;
        }
        case 'radio': {
          for (const [valeur, libellé] of c.options) {
            const option = el('label', 'champ-option');
            const e = el('input');
            e.type = 'radio';
            e.name = c.id;
            e.value = valeur;
            e.checked = valeur === (c.valeur ?? c.options[0]?.[0]);
            suivre(e);
            option.append(e, el('span', undefined, libellé));
            ligne.append(option);
          }
          lecteurs.set(c.id, () => ligne.querySelector<HTMLInputElement>('input:checked')?.value ?? '');
          break;
        }
        case 'case': {
          const e = el('input');
          e.type = 'checkbox';
          e.checked = c.valeur ?? false;
          suivre(e);
          ligne.append(e, nom);
          lecteurs.set(c.id, () => e.checked);
          break;
        }
        case 'couleur': {
          let valeur = c.valeur ?? null;
          const b = el('button', 'champ-pastille');
          b.type = 'button';
          b.setAttribute('aria-label', c.libellé);
          const peindre = () => {
            b.style.setProperty('--pastille', valeur ?? 'transparent');
            b.classList.toggle('is-vide', !valeur);
            b.title = valeur ?? c.aucune ?? 'Aucune couleur';
          };
          peindre();
          attacherPopup(b, (fermer) =>
            créerPalette(
              {
                aucune: c.aucune ?? null,
                courante: () => valeur,
                appliquer: (couleur) => {
                  valeur = couleur;
                  peindre();
                  actualiser();
                },
              },
              fermer,
            ),
          );
          ligne.append(b);
          lecteurs.set(c.id, () => valeur);
          break;
        }
        case 'date': {
          const e = el('input', 'dialog-input');
          e.type = 'date';
          e.value = c.valeur ?? '';
          suivre(e);
          ligne.append(e);
          lecteurs.set(c.id, () => e.value);
          break;
        }
        case 'libre':
          ligne.append(c.element);
          c.element.addEventListener('input', actualiser);
          c.element.addEventListener('change', actualiser);
          if (c.lire) lecteurs.set(c.id, c.lire);
          break;
        case 'note':
          break;
      }
      if (c.aide) ligne.append(el('span', 'champ-aide', c.aide));
      lignes.push({ champ: c, element: ligne });
      corps.append(ligne);
    }
    formulaire.append(corps);
    if (o.aperçu) formulaire.append(o.aperçu);

    const actions = el('div', 'dialog-actions');
    let résultat: { valeurs: Valeurs; bouton: 'valider' | 'autre' } | null = null;
    if (o.autre) {
      const autre = el('button', 'btn dialog-autre', o.autre);
      autre.type = 'button';
      autre.addEventListener('click', () => {
        résultat = { valeurs: lire(), bouton: 'autre' };
        boîte.close();
      });
      actions.append(autre);
    }
    const annuler = el('button', 'btn', o.annuler ?? 'Annuler');
    annuler.type = 'button';
    annuler.addEventListener('click', () => boîte.close());
    const valider = el('button', 'btn btn-primary', o.valider ?? 'OK');
    valider.type = 'submit';
    actions.append(annuler, valider);
    formulaire.append(erreur, actions);
    formulaire.addEventListener('submit', (e) => {
      const valeurs = lire();
      const problème = o.vérifier?.(valeurs) ?? null;
      if (problème) {
        e.preventDefault();
        erreur.textContent = problème;
        return;
      }
      résultat = { valeurs, bouton: 'valider' };
    });
    boîte.append(formulaire);
    boîte.addEventListener('keydown', (e) => e.stopPropagation());
    boîte.addEventListener('close', () => {
      boîte.remove();
      résoudre(résultat);
    });
    document.body.append(boîte);
    actualiser();
    boîte.showModal();
    const premier = corps.querySelector<HTMLElement>('.champ:not([hidden]) :is(input, select, textarea)');
    premier?.focus();
    if (premier instanceof HTMLInputElement && premier.type === 'text') premier.select();
  });
}

/** Pose une question avec quelques boutons ; renvoie l'identifiant du bouton choisi, ou null (Échap). */
export function demander<T extends string>(o: { titre: string; texte: string; détails?: string[]; boutons: { id: T; libellé: string; principal?: boolean }[] }): Promise<T | null> {
  return new Promise((résoudre) => {
    const boîte = el('dialog', 'dialog question');
    const corps = el('div', 'dialog-form');
    const titre = el('h2', 'dialog-title', o.titre);
    titre.id = 'question-titre';
    boîte.setAttribute('aria-labelledby', titre.id);
    corps.append(titre, el('p', 'question-texte', o.texte));
    if (o.détails?.length) {
      const liste = el('ul', 'question-détails');
      liste.append(...o.détails.map((d) => el('li', undefined, d)));
      corps.append(liste);
    }
    const actions = el('div', 'dialog-actions');
    let choix: T | null = null;
    for (const b of o.boutons) {
      const bouton = el('button', b.principal ? 'btn btn-primary' : 'btn', b.libellé);
      bouton.type = 'button';
      bouton.addEventListener('click', () => {
        choix = b.id;
        boîte.close();
      });
      actions.append(bouton);
    }
    corps.append(actions);
    boîte.append(corps);
    boîte.addEventListener('keydown', (e) => e.stopPropagation());
    boîte.addEventListener('close', () => {
      boîte.remove();
      résoudre(choix);
    });
    document.body.append(boîte);
    boîte.showModal();
    actions.querySelector<HTMLElement>('.btn-primary')?.focus();
  });
}
