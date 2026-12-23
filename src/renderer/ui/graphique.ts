import { Minus, Plus } from 'lucide';
import { TYPES_DE_GRAPHIQUE, dessinerGraphique, type Graphique, type TypeDeGraphique } from '../../shared/graphiques';
import { el, icône } from './dom';
import { ouvrirFormulaire } from './formulaire';

export const GRAPHIQUE_NEUF: Graphique = {
  type: 'colonnes', catégories: ['Trimestre 1', 'Trimestre 2', 'Trimestre 3', 'Trimestre 4'], légende: 'bas', grille: true,
  séries: [{ nom: 'Série 1', valeurs: [43, 25, 35, 45] }, { nom: 'Série 2', valeurs: [24, 44, 18, 28] }],
};
const lireNombre = (s: string): number | null => {
  const net = s.replace(/[\s\u00a0\u202f€$%]/g, '').replace(',', '.');
  return net && Number.isFinite(Number(net)) ? Number(net) : null;
};

/** La grille des données d'un graphique : catégories à gauche, séries en haut ; on peut y coller depuis un tableur. */
function grilleDeDonnées(g: Graphique, surChangement: () => void): { element: HTMLElement; lire(): Pick<Graphique, 'catégories' | 'séries'> } {
  let cases: string[][] = [['', ...g.séries.map((s) => s.nom)], ...g.catégories.map((c, i) => [c, ...g.séries.map((s) => (s.valeurs[i] === null || s.valeurs[i] === undefined ? '' : String(s.valeurs[i]).replace('.', ',')))])];
  if (cases.length < 2) cases.push(['', ...g.séries.map(() => '')]);
  const element = el('div', 'grille-données');
  const table = el('table');
  const dessiner = (): void => {
    table.replaceChildren(...cases.map((r, i) => {
      const tr = el('tr');
      tr.append(...r.map((v, j) => {
        const td = el(i && j ? 'td' : 'th');
        if (!i && !j) return td;
        const c = el('input');
        c.value = v;
        c.dataset.r = String(i);
        c.dataset.c = String(j);
        c.spellcheck = false;
        c.setAttribute('aria-label', !i ? `Nom de la série ${j}` : !j ? `Catégorie ${i}` : `Série ${j}, catégorie ${i}`);
        td.append(c);
        return td;
      }));
      return tr;
    }));
  };
  const taille = (r: number, c: number): void => {
    cases = Array.from({ length: Math.max(2, Math.min(200, r)) }, (_, i) => Array.from({ length: Math.max(2, Math.min(21, c)) }, (_x, j) => cases[i]?.[j] ?? (i === 0 && j ? `Série ${j}` : '')));
    dessiner();
    surChangement();
  };
  element.addEventListener('input', (e) => { const c = e.target as HTMLInputElement; if (c.dataset.r) cases[Number(c.dataset.r)][Number(c.dataset.c)] = c.value; });
  element.addEventListener('paste', (e) => {
    const c = e.target as HTMLInputElement;
    const texte = e.clipboardData?.getData('text/plain') ?? '';
    if (!c.dataset.r || !/[\t\n]/.test(texte.trim())) return;
    e.preventDefault();
    const rangs = texte.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const [r0, c0] = [Number(c.dataset.r), Number(c.dataset.c)];
    taille(Math.max(cases.length, r0 + rangs.length), Math.max(cases[0].length, c0 + Math.max(...rangs.map((x) => x.length))));
    rangs.forEach((l, i) => l.forEach((v, j) => { if (cases[r0 + i]?.[c0 + j] !== undefined) cases[r0 + i][c0 + j] = v.trim(); }));
    dessiner();
    surChangement();
  });
  element.addEventListener('keydown', (e) => {
    const c = e.target as HTMLInputElement;
    const [r, k] = [Number(c.dataset.r), Number(c.dataset.c)];
    const vers = e.key === 'Enter' || e.key === 'ArrowDown' ? [r + 1, k] : e.key === 'ArrowUp' ? [r - 1, k] : null;
    if (!vers || !c.dataset.r) return;
    e.preventDefault();
    if (e.key === 'Enter' && r + 1 >= cases.length) taille(cases.length + 1, cases[0].length);
    element.querySelector<HTMLInputElement>(`input[data-r="${vers[0]}"][data-c="${vers[1]}"]`)?.focus();
  });
  const outils = el('div', 'grille-outils');
  for (const [titre, signe, dr, dc] of [['Ligne', Plus, 1, 0], ['Ligne', Minus, -1, 0], ['Série', Plus, 0, 1], ['Série', Minus, 0, -1]] as const) {
    const b = el('button', 'btn');
    b.type = 'button';
    b.append(icône(signe, 14), el('span', undefined, titre));
    b.setAttribute('aria-label', `${dr + dc > 0 ? 'Ajouter' : 'Retirer'} une ${titre.toLowerCase()}`);
    b.title = b.getAttribute('aria-label')!;
    b.addEventListener('click', () => taille(cases.length + dr, cases[0].length + dc));
    outils.append(b);
  }
  const cadre = el('div', 'grille-cadre');
  cadre.append(table);
  element.append(cadre, outils);
  dessiner();
  return {
    element,
    lire: () => {
      let fin = cases.length;
      while (fin > 2 && cases[fin - 1].every((v) => !v.trim())) fin--;
      const lignes = cases.slice(1, fin);
      return { catégories: lignes.map((r) => r[0]), séries: cases[0].slice(1).map((nom, j) => ({ ...(g.séries[j]?.couleur ? { couleur: g.séries[j].couleur } : {}), nom, valeurs: lignes.map((r) => lireNombre(r[j + 1] ?? '')) })) };
    },
  };
}

/** La fenêtre d'un graphique ; `peindre` lui donne les couleurs du document qui le reçoit. */
export async function éditerGraphique(départ: Graphique | null, peindre: (g: Graphique) => Graphique = (g) => g): Promise<Graphique | null> {
  const g = structuredClone(départ ?? GRAPHIQUE_NEUF);
  const aperçu = el('div', 'graphique-aperçu');
  let lire: () => Graphique = () => g;
  const dessiner = (): void => { aperçu.innerHTML = dessinerGraphique(peindre(lire()), 460, 240, { fond: '#ffffff' }); };
  const grille = grilleDeDonnées(g, () => dessiner());
  let valeurs: Record<string, unknown> = {};
  lire = () => {
    const v = valeurs;
    const borne = (x: unknown): number | undefined => (typeof x === 'number' ? x : undefined);
    const neuf: Graphique = { ...g, ...grille.lire(), type: (v.type as TypeDeGraphique) ?? g.type, titre: String(v.titre ?? g.titre ?? '').trim() || undefined, légende: (v.legende as Graphique['légende']) ?? g.légende, étiquettes: (v.etiquettes as boolean) ?? g.étiquettes, grille: (v.grille as boolean) ?? g.grille, titreX: String(v.titreX ?? '').trim() || undefined, titreY: String(v.titreY ?? '').trim() || undefined, min: borne(v.min), max: borne(v.max), format: (v.format as Graphique['format']) ?? g.format };
    return Object.fromEntries(Object.entries(neuf).filter(([, x]) => x !== undefined)) as unknown as Graphique;
  };
  const r = await ouvrirFormulaire({
    titre: départ ? 'Modifier le graphique' : 'Insérer un graphique',
    largeur: 720,
    champs: [
      { id: 'type', onglet: 'Données', libellé: 'Type', type: 'choix', valeur: g.type, options: TYPES_DE_GRAPHIQUE, demi: true },
      { id: 'titre', onglet: 'Données', libellé: 'Titre', type: 'texte', valeur: g.titre ?? '', demi: true },
      { id: 'donnees', onglet: 'Données', libellé: 'Données', type: 'libre', element: grille.element, aide: 'Tu peux coller ici des cellules copiées dans un tableur.' },
      { id: 'legende', onglet: 'Aspect', libellé: 'Légende', type: 'choix', valeur: g.légende ?? 'bas', options: [['bas', 'En bas'], ['droite', 'À droite'], ['haut', 'En haut'], ['aucune', 'Aucune']], demi: true },
      { id: 'format', onglet: 'Aspect', libellé: 'Nombres', type: 'choix', valeur: g.format ?? 'nombre', options: [['nombre', 'Nombre'], ['pourcentage', 'Pourcentage'], ['euro', 'Euros']], demi: true },
      { id: 'titreX', onglet: 'Aspect', libellé: 'Titre des catégories', type: 'texte', valeur: g.titreX ?? '', demi: true },
      { id: 'titreY', onglet: 'Aspect', libellé: 'Titre des valeurs', type: 'texte', valeur: g.titreY ?? '', demi: true },
      { id: 'min', onglet: 'Aspect', libellé: 'Minimum', type: 'nombre', valeur: g.min ?? null, demi: true },
      { id: 'max', onglet: 'Aspect', libellé: 'Maximum', type: 'nombre', valeur: g.max ?? null, demi: true },
      { id: 'etiquettes', onglet: 'Aspect', libellé: 'Écrire les valeurs', type: 'case', valeur: g.étiquettes ?? false },
      { id: 'grille', onglet: 'Aspect', libellé: 'Lignes de repère', type: 'case', valeur: g.grille ?? true },
    ],
    aperçu,
    valider: départ ? 'Appliquer' : 'Insérer',
    surChangement: (v) => { valeurs = v; dessiner(); },
  });
  if (!r) return null;
  valeurs = r.valeurs;
  return lire();
}
