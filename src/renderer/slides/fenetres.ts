import { CLÉS_DE_COULEUR, NOMS_DE_COULEUR, type CléDeCouleur, type Thème } from '../../formats/slides/couleurs';
import { texteDe, titreDe, tousLesTextes, type ShapeObject } from '../../formats/slides/model';
import { espaceEnPoints } from '../../formats/slides/heritage';
import { FORMATS, changerTaille, lirePied, écrirePied } from '../../formats/slides/themes';
import { nettoyerLien } from '../../formats/slides/ttp';
import type { Graphique } from '../../shared/graphiques';
import { el } from '../ui/dom';
import { ouvrirFormulaire, type Champ } from '../ui/formulaire';
import { éditerGraphique } from '../ui/graphique';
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

export const ouvrirGraphique = (a: Atelier, départ: Graphique | null): Promise<Graphique | null> => éditerGraphique(départ, (g) => graphiqueAuxCouleurs(g, a.doc.theme));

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
