import { Minus, Plus } from 'lucide';
import { CLÉS_DE_COULEUR, NOMS_DE_COULEUR, type CléDeCouleur, type Thème } from '../../formats/slides/couleurs';
import { texteDe, titreDe, tousLesTextes, type ShapeObject } from '../../formats/slides/model';
import { espaceEnPoints } from '../../formats/slides/heritage';
import { FORMATS, changerTaille, lirePied, écrirePied } from '../../formats/slides/themes';
import { nettoyerLien } from '../../formats/slides/ttp';
import { TYPES_DE_GRAPHIQUE, dessinerGraphique, type Graphique, type TypeDeGraphique } from '../../shared/graphiques';
import { el, icône } from '../ui/dom';
import { ouvrirFormulaire, type Champ } from '../ui/formulaire';
import { optionsDePolices } from '../ui/polices';
import type { Atelier } from './atelier';
import { graphiqueAuxCouleurs } from './render';

/** Les fenêtres de réglages des présentations. */

const enCm = (px: number): number => Math.round((px / 96) * 254) / 100;
const enPx = (cm: number): number => Math.round((cm / 2.54) * 96 * 100) / 100;

export async function ouvrirTaille(a: Atelier): Promise<void> {
  const { width, height } = a.doc;
  const courant = FORMATS.find((f) => Math.abs(f.w - width) < 2 && Math.abs(f.h - height) < 2)?.id ?? 'autre';
  const r = await ouvrirFormulaire({
    titre: 'Taille des diapositives',
    intro: 'Le contenu est agrandi ou réduit pour tenir dans la nouvelle taille.',
    champs: [
      { id: 'format', libellé: 'Format', type: 'choix', valeur: courant, options: [...FORMATS.map((f): [string, string] => [f.id, f.nom]), ['autre', 'Personnalisé']] },
      { id: 'w', libellé: 'Largeur', type: 'nombre', valeur: enCm(width), min: 2.5, max: 140, unité: 'cm', demi: true, si: (v) => v.format === 'autre' },
      { id: 'h', libellé: 'Hauteur', type: 'nombre', valeur: enCm(height), min: 2.5, max: 140, unité: 'cm', demi: true, si: (v) => v.format === 'autre' },
    ],
    vérifier: (v) => (v.format === 'autre' && (!v.w || !v.h) ? 'Indique une largeur et une hauteur.' : null),
  });
  if (!r) return;
  const f = FORMATS.find((x) => x.id === r.valeurs.format);
  const [w, h] = f ? [f.w, f.h] : [enPx(Number(r.valeurs.w)), enPx(Number(r.valeurs.h))];
  if (Math.abs(w - width) > 0.5 || Math.abs(h - height) > 0.5) a.changer(() => changerTaille(a.doc, w, h), 'textes');
}

export async function ouvrirPied(a: Atelier): Promise<void> {
  const p = lirePied(a.doc, a.diapo);
  const r = await ouvrirFormulaire({
    titre: 'En-tête et pied de page',
    champs: [
      { id: 'date', libellé: 'Date', type: 'choix', valeur: p.date === 'aucune' || p.date === 'auto' ? p.date : 'fixe', options: [['aucune', 'Aucune'], ['auto', 'Date du jour, mise à jour'], ['fixe', 'Date fixe']] },
      { id: 'fixe', libellé: 'Texte de la date', type: 'texte', valeur: p.date === 'aucune' || p.date === 'auto' ? new Date().toLocaleDateString('fr-FR') : p.date, si: (v) => v.date === 'fixe' },
      { id: 'numero', libellé: 'Numéro de diapositive', type: 'case', valeur: p.numéro },
      { id: 'texte', libellé: 'Pied de page', type: 'texte', valeur: p.texte },
      { id: 'sansTitre', libellé: 'Ne rien montrer sur les diapositives de titre', type: 'case', valeur: p.sansTitre },
    ],
    valider: 'Appliquer partout',
    autre: a.choisies().length > 1 ? 'Aux diapositives choisies' : 'À cette diapositive',
  });
  if (!r) return;
  const v = r.valeurs;
  const pied = { date: v.date === 'fixe' ? String(v.fixe) : String(v.date), numéro: !!v.numero, texte: String(v.texte ?? '').trim(), sansTitre: !!v.sansTitre };
  const diapos = r.bouton === 'autre' ? a.choisies().map((i) => a.doc.slides[i]) : a.doc.slides;
  a.changer(() => écrirePied(a.doc, diapos, pied), 'tout');
}

/** Demande une adresse web, un courriel ou une diapositive ; « » retire le lien, null annule. */
export async function demanderLien(a: Atelier, courant: string | undefined): Promise<string | null> {
  const interne = courant?.startsWith('#');
  const bouts: [string, string][] = [['#suivante', 'Diapositive suivante'], ['#precedente', 'Diapositive précédente'], ['#premiere', 'Première diapositive'], ['#derniere', 'Dernière diapositive'], ['#fin', 'Fin du diaporama']];
  const r = await ouvrirFormulaire({
    titre: 'Lien',
    champs: [
      { id: 'genre', libellé: 'Vers', type: 'radio', valeur: interne ? 'diapo' : 'web', options: [['web', 'Une page web ou une adresse de courriel'], ['diapo', 'Une diapositive de cette présentation']] },
      { id: 'adresse', libellé: 'Adresse', type: 'texte', valeur: interne ? '' : (courant ?? ''), exemple: 'https://', si: (v) => v.genre === 'web' },
      { id: 'diapo', libellé: 'Diapositive', type: 'choix', valeur: interne ? courant : '#suivante', options: [...bouts, ...a.doc.slides.map((d, i): [string, string] => [`#${d.id}`, `${i + 1}. ${titreDe(d) || 'Sans titre'}`])], si: (v) => v.genre === 'diapo' },
    ],
    autre: courant ? 'Retirer le lien' : undefined,
    vérifier: (v) => (v.genre === 'web' && String(v.adresse).trim() && !adresseComplète(String(v.adresse)) ? "Cette adresse n'est pas autorisée. Utilise http, https ou mailto." : null),
  });
  if (!r) return null;
  if (r.bouton === 'autre') return '';
  return r.valeurs.genre === 'diapo' ? String(r.valeurs.diapo) : (adresseComplète(String(r.valeurs.adresse)) ?? '');
}
export function adresseComplète(saisie: string): string | undefined {
  const s = saisie.trim();
  return nettoyerLien(s) ?? (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(s) ? nettoyerLien(`mailto:${s}`) : /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(s) ? nettoyerLien(`https://${s}`) : undefined);
}

export async function ouvrirDescription(a: Atelier): Promise<void> {
  const o = a.scène.objetSélectionné();
  if (!o) return;
  const r = await ouvrirFormulaire({
    titre: 'Nom et texte de remplacement',
    champs: [
      { id: 'nom', libellé: "Nom de l'objet", type: 'texte', valeur: o.name ?? '' },
      { id: 'alt', libellé: 'Texte de remplacement', type: 'zone', valeur: o.alt ?? '', lignes: 3, aide: "Lu à voix haute à la place de l'objet pour qui ne le voit pas." },
    ],
  });
  if (r) a.scène.modifier((x) => { const [nom, alt] = [String(r.valeurs.nom).trim(), String(r.valeurs.alt).trim()]; if (nom) x.name = nom; else delete x.name; if (alt) x.alt = alt; else delete x.alt; });
}

export async function ouvrirThèmePersonnalisé(a: Atelier): Promise<void> {
  const t = a.doc.theme;
  const polices = optionsDePolices().map((o) => o.libellé);
  const champs: Champ[] = [
    { id: 'titre', libellé: 'Police des titres', type: 'texte', valeur: t.titleFont, suggestions: polices, demi: true },
    { id: 'texte', libellé: 'Police du texte', type: 'texte', valeur: t.bodyFont, suggestions: polices, demi: true },
    ...CLÉS_DE_COULEUR.map((c): Champ => ({ id: c, libellé: NOMS_DE_COULEUR[c], type: 'couleur', valeur: t.colors[c], demi: true })),
  ];
  const r = await ouvrirFormulaire({ titre: 'Personnaliser le thème', intro: 'Tout ce qui utilise les couleurs et les polices du thème change en même temps.', champs });
  if (!r) return;
  const v = r.valeurs;
  a.changer(() => {
    a.doc.theme = { ...t, titleFont: String(v.titre).trim() || t.titleFont, bodyFont: String(v.texte).trim() || t.bodyFont, colors: Object.fromEntries(CLÉS_DE_COULEUR.map((c) => [c, String(v[c] ?? t.colors[c])])) as Record<CléDeCouleur, string> } satisfies Thème;
  }, 'textes');
}

export async function demanderNom(titre: string, libellé: string, valeur: string): Promise<string | null> {
  const r = await ouvrirFormulaire({ titre, champs: [{ id: 'nom', libellé, type: 'texte', valeur }] });
  return r ? String(r.valeurs.nom).trim() : null;
}

export async function ouvrirNuméroDeDépart(a: Atelier): Promise<void> {
  const b = a.scène.étatDuTexte()?.bullet;
  const r = await ouvrirFormulaire({ titre: 'Numérotation', champs: [{ id: 'n', libellé: 'Commencer à', type: 'nombre', valeur: b?.start ?? 1, min: 1, max: 9999, pas: 1 }] });
  if (r) a.scène.puces({ ...(b?.num ? b : { num: 'arabicPeriod' }), start: Number(r.valeurs.n) || 1 });
}

export async function ouvrirParagraphe(a: Atelier): Promise<void> {
  const s = a.scène.étatDuTexte();
  if (!s) return;
  const [avant, après] = [espaceEnPoints(s.before, s.size ?? 18), espaceEnPoints(s.after, s.size ?? 18)];
  const r = await ouvrirFormulaire({
    titre: 'Paragraphe',
    champs: [
      { id: 'align', libellé: 'Alignement', type: 'choix', valeur: s.align ?? 'left', options: [['left', 'À gauche'], ['center', 'Centré'], ['right', 'À droite'], ['justify', 'Justifié']] },
      { id: 'margin', libellé: 'Retrait à gauche', type: 'nombre', valeur: enCm(s.margin ?? 0), min: 0, max: 20, pas: 0.1, unité: 'cm', demi: true },
      { id: 'indent', libellé: 'Première ligne', type: 'nombre', valeur: enCm(s.indent ?? 0), min: -10, max: 10, pas: 0.1, unité: 'cm', demi: true },
      { id: 'before', libellé: 'Espace avant', type: 'nombre', valeur: avant, min: 0, max: 200, unité: 'pt', demi: true },
      { id: 'after', libellé: 'Espace après', type: 'nombre', valeur: après, min: 0, max: 200, unité: 'pt', demi: true },
      { id: 'line', libellé: 'Interligne', type: 'nombre', valeur: Math.round((s.line ?? 1) * 100) / 100, min: 0.5, max: 5, pas: 0.05, aide: '1 pour un interligne simple', demi: true },
    ],
  });
  if (!r) return;
  const v = r.valeurs;
  a.scène.paragrapher(({ style }) => {
    const { lineExact: _l, ...reste } = style;
    return { style: { ...reste, align: v.align as 'left', margin: enPx(Number(v.margin)), indent: enPx(Number(v.indent)), before: Number(v.before) === avant ? style.before : Number(v.before), after: Number(v.after) === après ? style.after : Number(v.after), line: Number(v.line) || 1 } };
  });
}

// ---------- Graphiques ----------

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

export async function ouvrirGraphique(a: Atelier, départ: Graphique | null): Promise<Graphique | null> {
  const g = structuredClone(départ ?? GRAPHIQUE_NEUF);
  const aperçu = el('div', 'graphique-aperçu');
  let lire: () => Graphique = () => g;
  const dessiner = (): void => { aperçu.innerHTML = dessinerGraphique(graphiqueAuxCouleurs(lire(), a.doc.theme), 460, 240, { fond: '#ffffff' }); };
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

// ---------- Caractères ----------

const SIGNES = '« » “ ” ‘ ’ – — … • · ← ↑ → ↓ ↔ ⇒ ⇔ × ÷ ± ≈ ≠ ≤ ≥ ∞ √ ∑ ∏ ∫ ∂ ∆ µ π Ω α β γ δ ε θ λ σ φ ° ‰ ½ ¼ ¾ ² ³ € £ ¥ § ¶ © ® ™ ✓ ✗ ★ ☆ ■ □ ▲ △ ● ○ ◆ ◇ À É È Ç Œ œ Æ æ Ñ ñ'.split(' ');
export function grilleDeSignes(choisir: (signe: string) => void): HTMLElement {
  const grille = el('div', 'grille-signes');
  for (const s of SIGNES) {
    const b = el('button', 'signe', s);
    b.type = 'button';
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => choisir(s));
    grille.append(b);
  }
  return grille;
}

/** Le nom d'un objet dans les listes (animations, liens). */
export function nomDObjet(o: import('../../formats/slides/model').SlideObject): string {
  if (o.name && !/^(Google Shape|Shape|Rectangle|TextBox|Picture|Image|Espace réservé|ZoneTexte)\b/i.test(o.name)) return o.name;
  const texte = o.type === 'shape' ? texteDe(o.text) : o.type === 'group' ? [...tousLesTextes(o.children)].map((t) => texteDe(t.corps)).find((t) => t.trim()) ?? '' : '';
  const court = texte.replace(/\s+/g, ' ').trim().slice(0, 40);
  return court || { shape: (o as ShapeObject).textBox ? 'Zone de texte' : 'Forme', image: 'Image', media: 'Son ou vidéo', table: 'Tableau', chart: 'Graphique', group: 'Groupe' }[o.type];
}
