import type { Editor } from '@tiptap/core';
import { BORDURES, CHAMPS, PAPIERS, bandeVide, nettoyerPage, type Bande, type MiseEnPage } from '../../shared/mise-en-page';
import { STYLES, listeDesStyles, miseEnForme, type MiseEnFormeDeStyle } from '../../shared/styles-texte';
import { ouvrirCorrections, ouvrirRognage, retoucher, type Retouche } from '../ui/retouche';
import { ouvrirFormulaire, type Champ, type Valeurs } from '../ui/formulaire';
import { chargerPolices, familleDe, optionsDePolices } from '../ui/polices';
import { el } from '../ui/dom';
import type { Notice } from '../document-controller';
import { ciblesDuDocument, lierVers, changerNoeud, changerPage, changerStyles, noeudAutour, pageDuDocument, policeCourante, statistiques, styleCourant, stylesDuDocument, tailleCourante } from './commandes-texte';
import { moteurDe } from './pages';

const nombre = (v: Valeurs[string]): number | null => (typeof v === 'number' ? v : null);
const cm = (mm: number): number => Math.round(mm * 10) / 100;
const mm = (v: Valeurs[string], défaut: number): number => (typeof v === 'number' ? v * 10 : défaut);
const nomsDePolices = async (): Promise<string[]> => { await chargerPolices(); return optionsDePolices().map((o) => o.valeur); };

// ---------- Page ----------

const champsDeBande = (onglet: string, id: string, b: Bande, nom: string): Champ[] =>
  (['gauche', 'centre', 'droite'] as const).map((où) => ({ id: `${id}_${où}`, libellé: `${nom} : ${où === 'centre' ? 'au centre' : `à ${où}`}`, type: 'texte', valeur: b[où], onglet, suggestions: CHAMPS.map(([c]) => c) }));
const lireBande = (v: Valeurs, id: string): Bande => ({ gauche: String(v[`${id}_gauche`] ?? ''), centre: String(v[`${id}_centre`] ?? ''), droite: String(v[`${id}_droite`] ?? '') });

/** Tout ce qui concerne la page : papier, marges, en-tête et pied, fond. */
export async function ouvrirMiseEnPage(éditeur: Editor, départ: 'Page' | 'En-tête et pied' | 'Fond' = 'Page'): Promise<void> {
  const p = pageDuDocument(éditeur);
  const paysage = p.largeur > p.hauteur;
  const papier = PAPIERS.find((x) => (Math.abs(x.largeur - p.largeur) < 1 && Math.abs(x.hauteur - p.hauteur) < 1) || (Math.abs(x.largeur - p.hauteur) < 1 && Math.abs(x.hauteur - p.largeur) < 1));
  const parOnglet: Record<string, Champ[]> = {
    Page: [
      { id: 'papier', libellé: 'Format du papier', type: 'choix', valeur: papier?.id ?? 'libre', options: [...PAPIERS.map((x): [string, string] => [x.id, x.nom]), ['libre', 'Autres dimensions']], onglet: 'Page', demi: true },
      { id: 'orientation', libellé: 'Orientation', type: 'choix', valeur: paysage ? 'paysage' : 'portrait', options: [['portrait', 'Portrait'], ['paysage', 'Paysage']], onglet: 'Page', demi: true, si: (v) => v.papier !== 'libre' },
      { id: 'largeur', libellé: 'Largeur', type: 'nombre', valeur: cm(p.largeur), min: 5, max: 120, pas: 0.1, unité: 'cm', onglet: 'Page', demi: true, si: (v) => v.papier === 'libre' },
      { id: 'hauteur', libellé: 'Hauteur', type: 'nombre', valeur: cm(p.hauteur), min: 5, max: 120, pas: 0.1, unité: 'cm', onglet: 'Page', demi: true, si: (v) => v.papier === 'libre' },
      ...(['haut', 'bas', 'gauche', 'droite'] as const).map((c): Champ => ({ id: `marge_${c}`, libellé: `Marge ${c === 'haut' ? 'du haut' : c === 'bas' ? 'du bas' : `de ${c}`}`, type: 'nombre', valeur: cm(p.marges[c]), min: 0, max: 50, pas: 0.1, unité: 'cm', onglet: 'Page', demi: true })),
    ],
    'En-tête et pied': [
      ...champsDeBande('En-tête et pied', 'entete', p.entete, 'En-tête'),
      ...champsDeBande('En-tête et pied', 'pied', p.pied, 'Pied de page'),
      { id: 'aide', libellé: '', type: 'note', aide: `Tu peux écrire ${CHAMPS.map(([c, nom]) => `${c} (${nom.toLowerCase()})`).join(', ')} : ces mots sont remplacés sur chaque page.`, onglet: 'En-tête et pied' },
      { id: 'premiereDifferente', libellé: 'Rien sur la première page', type: 'case', valeur: p.premiereDifferente, onglet: 'En-tête et pied' },
      { id: 'premierNumero', libellé: 'Numéro de la première page', type: 'nombre', valeur: p.premierNumero, min: 0, max: 9999, pas: 1, onglet: 'En-tête et pied', demi: true },
    ],
    Fond: [
      { id: 'filigrane', libellé: 'Filigrane (texte pâle en travers de la page)', type: 'texte', valeur: p.filigrane, exemple: 'BROUILLON', suggestions: ['BROUILLON', 'CONFIDENTIEL', 'COPIE', 'NE PAS DIFFUSER', 'SPÉCIMEN', 'URGENT'], onglet: 'Fond' },
      { id: 'fond', libellé: 'Couleur de la page', type: 'couleur', valeur: p.fond, aucune: 'Blanc', onglet: 'Fond' },
      { id: 'bordure', libellé: 'Un cadre autour de chaque page', type: 'case', valeur: p.bordure, onglet: 'Fond' },
    ],
  };
  const ordre = [départ, ...Object.keys(parOnglet).filter((o) => o !== départ)];
  const r = await ouvrirFormulaire({ titre: 'Mise en page', largeur: 560, champs: ordre.flatMap((o) => parOnglet[o]) });
  if (!r) return;
  const v = r.valeurs;
  const choisi = PAPIERS.find((x) => x.id === v.papier);
  let [largeur, hauteur] = choisi ? [choisi.largeur, choisi.hauteur] : [mm(v.largeur, p.largeur), mm(v.hauteur, p.hauteur)];
  if (choisi && (v.orientation === 'paysage') !== largeur > hauteur) [largeur, hauteur] = [hauteur, largeur];
  changerPage(éditeur, {
    largeur, hauteur,
    marges: { haut: mm(v.marge_haut, p.marges.haut), bas: mm(v.marge_bas, p.marges.bas), gauche: mm(v.marge_gauche, p.marges.gauche), droite: mm(v.marge_droite, p.marges.droite) },
    entete: lireBande(v, 'entete'), pied: lireBande(v, 'pied'), premiereDifferente: v.premiereDifferente === true, premierNumero: nombre(v.premierNumero) ?? 1,
    filigrane: String(v.filigrane ?? ''), fond: (v.fond as string | null) ?? null, bordure: v.bordure === true,
  });
}

/** Un clic : le numéro de page en haut ou en bas, à l'endroit choisi. */
export function numéroter(éditeur: Editor, bande: 'entete' | 'pied', où: keyof Bande, texte = '{page}'): void {
  const p = pageDuDocument(éditeur);
  const sans = (b: Bande): Bande => Object.fromEntries(Object.entries(b).map(([k, t]) => [k, /\{page\}/.test(t) ? '' : t])) as unknown as Bande;
  changerPage(éditeur, { entete: sans(p.entete), pied: sans(p.pied), ...{ [bande]: { ...sans(p[bande]), [où]: texte } } } as Partial<MiseEnPage>);
}
export function retirerNuméros(éditeur: Editor): void {
  const p = pageDuDocument(éditeur);
  const sans = (b: Bande): Bande => ({ ...bandeVide(), ...Object.fromEntries(Object.entries(b).map(([k, t]) => [k, /\{page\}/.test(t) ? '' : t])) });
  changerPage(éditeur, { entete: sans(p.entete), pied: sans(p.pied) });
}
export function tournerPage(éditeur: Editor, paysage: boolean): void {
  const p = pageDuDocument(éditeur);
  if (paysage === p.largeur > p.hauteur) return;
  const m = p.marges;
  // Les marges tournent avec la feuille.
  éditeur.view.dispatch(éditeur.state.tr.setDocAttribute('page', nettoyerPage({ ...p, largeur: p.hauteur, hauteur: p.largeur, marges: { haut: m.gauche, bas: m.droite, gauche: m.haut, droite: m.bas } })));
}

// ---------- Texte et paragraphe ----------

const ALIGNEMENTS: [string, string][] = [['', 'Celui du style'], ['left', 'À gauche'], ['center', 'Centré'], ['right', 'À droite'], ['justify', 'Justifié']];

export async function ouvrirPolice(éditeur: Editor): Promise<void> {
  const t = éditeur.getAttributes('textStyle') as { fontFamily?: string; fontSize?: string; color?: string; casse?: string; espacement?: number };
  const actif = (m: string) => éditeur.isActive(m);
  const r = await ouvrirFormulaire({
    titre: 'Police',
    champs: [
      { id: 'police', libellé: 'Police', type: 'texte', valeur: policeCourante(éditeur), suggestions: await nomsDePolices(), demi: true },
      { id: 'taille', libellé: 'Taille', type: 'nombre', valeur: tailleCourante(éditeur), min: 1, max: 400, pas: 0.5, unité: 'pt', demi: true },
      { id: 'couleur', libellé: 'Couleur du texte', type: 'couleur', valeur: t.color ?? null, aucune: 'Celle du style', demi: true },
      { id: 'surlignage', libellé: 'Surlignage', type: 'couleur', valeur: (éditeur.getAttributes('highlight').color as string | undefined) ?? null, aucune: 'Aucun', demi: true },
      { id: 'bold', libellé: 'Gras', type: 'case', valeur: actif('bold'), demi: true },
      { id: 'italic', libellé: 'Italique', type: 'case', valeur: actif('italic'), demi: true },
      { id: 'strike', libellé: 'Barré', type: 'case', valeur: actif('strike'), demi: true },
      { id: 'position', libellé: 'Position', type: 'choix', valeur: actif('superscript') ? 'superscript' : actif('subscript') ? 'subscript' : '', options: [['', 'Normale'], ['superscript', 'Exposant'], ['subscript', 'Indice']], demi: true },
      { id: 'souligne', libellé: 'Soulignement', type: 'choix', valeur: actif('underline') ? String(éditeur.getAttributes('underline').forme ?? 'simple') : '', options: [['', 'Aucun'], ['simple', 'Simple'], ['double', 'Double'], ['dotted', 'Pointillé'], ['dashed', 'Tirets'], ['wavy', 'Vagues']], demi: true },
      { id: 'casse', libellé: 'Lettres', type: 'choix', valeur: t.casse ?? '', options: [['', 'Normales'], ['majuscules', 'Tout en majuscules'], ['petites-capitales', 'Petites capitales']], demi: true },
      { id: 'espacement', libellé: 'Espacement des lettres', type: 'nombre', valeur: t.espacement ?? 0, min: -5, max: 50, pas: 0.1, unité: 'pt', demi: true },
    ],
  });
  if (!r) return;
  const v = r.valeurs;
  const c = éditeur.chain().focus();
  if (v.police && v.police !== policeCourante(éditeur)) c.setFontFamily(familleDe(String(v.police)));
  if (nombre(v.taille) && v.taille !== tailleCourante(éditeur)) c.setFontSize(`${v.taille}pt`);
  if (v.couleur) c.setColor(String(v.couleur)); else c.unsetColor();
  if (v.surlignage) c.setHighlight({ color: String(v.surlignage) }); else c.unsetHighlight();
  for (const m of ['bold', 'italic', 'strike']) if (v[m]) c.setMark(m); else c.unsetMark(m);
  c.unsetMark('superscript').unsetMark('subscript').unsetMark('underline');
  if (v.position) c.setMark(String(v.position));
  if (v.souligne) c.setMark('underline', { forme: v.souligne === 'simple' ? null : v.souligne });
  c.setMark('textStyle', { casse: v.casse || null, espacement: nombre(v.espacement) || null }).removeEmptyTextStyle().run();
}

export async function ouvrirParagraphe(éditeur: Editor): Promise<void> {
  const a = éditeur.state.selection.$from.parent.attrs as Record<string, unknown>;
  const f = miseEnForme(styleCourant(éditeur), stylesDuDocument(éditeur));
  const n = (clé: string, défaut = 0) => (typeof a[clé] === 'number' ? (a[clé] as number) : défaut);
  const départ = { avant: n('avant', f.avant ?? 0), apres: n('apres', f.apres ?? miseEnForme('normal', stylesDuDocument(éditeur)).apres ?? 0) };
  const première = n('premiere', 0);
  const r = await ouvrirFormulaire({
    titre: 'Paragraphe',
    champs: [
      { id: 'align', libellé: 'Alignement', type: 'choix', valeur: String(a.textAlign ?? ''), options: ALIGNEMENTS, demi: true },
      { id: 'interligne', libellé: 'Interligne', type: 'nombre', valeur: Number(a.lineHeight ?? f.interligne ?? 1.15), min: 0.5, max: 10, pas: 0.05, unité: 'lignes', demi: true },
      { id: 'retrait', libellé: 'Retrait à gauche', type: 'nombre', valeur: cm(n('retrait')), min: 0, max: 30, pas: 0.1, unité: 'cm', demi: true },
      { id: 'retraitDroit', libellé: 'Retrait à droite', type: 'nombre', valeur: cm(n('retraitDroit')), min: 0, max: 30, pas: 0.1, unité: 'cm', demi: true },
      { id: 'genre', libellé: 'Première ligne', type: 'choix', valeur: première > 0 ? 'alinea' : première < 0 ? 'suspendu' : '', options: [['', 'Comme les autres'], ['alinea', 'Rentrée (alinéa)'], ['suspendu', 'Sortie (suspendu)']], demi: true },
      { id: 'premiere', libellé: 'De', type: 'nombre', valeur: cm(Math.abs(première) || 12.5), min: 0, max: 20, pas: 0.1, unité: 'cm', demi: true, si: (v) => !!v.genre },
      { id: 'avant', libellé: 'Espace avant', type: 'nombre', valeur: départ.avant, min: 0, max: 200, pas: 1, unité: 'pt', demi: true },
      { id: 'apres', libellé: 'Espace après', type: 'nombre', valeur: départ.apres, min: 0, max: 200, pas: 1, unité: 'pt', demi: true },
      { id: 'bordure', libellé: 'Bordure', type: 'choix', valeur: String(a.bordure ?? ''), options: [['', 'Aucune'], ...Object.keys(BORDURES).map((b): [string, string] => [b, { cadre: 'Cadre', bas: 'Trait en bas', haut: 'Trait en haut', gauche: 'Trait à gauche' }[b] ?? b])], demi: true },
      { id: 'fond', libellé: 'Couleur de fond', type: 'couleur', valeur: (a.fond as string | null) ?? null, aucune: 'Aucune', demi: true },
    ],
  });
  if (!r) return;
  const v = r.valeurs;
  const c = éditeur.chain().focus();
  if (v.align) c.setTextAlign(String(v.align)); else c.unsetTextAlign();
  const interligne = nombre(v.interligne);
  if (interligne && interligne !== (f.interligne ?? 1.15)) c.setLineHeight(String(interligne)); else c.unsetLineHeight();
  const décalage = mm(v.premiere, 0) * (v.genre === 'suspendu' ? -1 : 1);
  c.setParagraphe({
    retrait: mm(v.retrait, 0) || null, retraitDroit: mm(v.retraitDroit, 0) || null, premiere: v.genre ? décalage || null : null,
    avant: v.avant === départ.avant && typeof a.avant !== 'number' ? null : nombre(v.avant), apres: v.apres === départ.apres && typeof a.apres !== 'number' ? null : nombre(v.apres),
    bordure: String(v.bordure ?? '') || null, fond: (v.fond as string | null) ?? null,
  }).run();
}

// ---------- Styles ----------

/** Modifie un style, ou en crée un : tous les paragraphes qui le portent suivent. */
export async function ouvrirStyle(éditeur: Editor, id: string | null, départ?: MiseEnFormeDeStyle): Promise<string | null> {
  const styles = stylesDuDocument(éditeur);
  const base = id ? miseEnForme(id, styles) : (départ ?? miseEnForme('normal', styles));
  const normal = miseEnForme('normal', styles);
  const deBase = STYLES.find((s) => s.id === id);
  const nom = id ? (listeDesStyles(styles).find((s) => s.id === id)?.nom ?? id) : '';
  const r = await ouvrirFormulaire({
    titre: id ? `Style « ${nom} »` : 'Nouveau style',
    intro: id ? 'Tous les paragraphes qui portent ce style changeront.' : undefined,
    autre: id ? (deBase ? "Remettre celui d'origine" : 'Supprimer le style') : undefined,
    champs: [
      ...(deBase ? [] : [{ id: 'nom', libellé: 'Nom', type: 'texte', valeur: nom, exemple: 'Encadré' } as Champ]),
      { id: 'police', libellé: 'Police', type: 'texte', valeur: base.police ?? normal.police ?? 'Arial', suggestions: await nomsDePolices(), demi: true },
      { id: 'taille', libellé: 'Taille', type: 'nombre', valeur: base.taille ?? normal.taille ?? 12, min: 1, max: 400, pas: 0.5, unité: 'pt', demi: true },
      { id: 'couleur', libellé: 'Couleur', type: 'couleur', valeur: base.couleur ?? null, aucune: 'Automatique', demi: true },
      { id: 'alignement', libellé: 'Alignement', type: 'choix', valeur: base.alignement ?? 'left', options: ALIGNEMENTS.slice(1), demi: true },
      { id: 'gras', libellé: 'Gras', type: 'case', valeur: base.gras ?? false, demi: true },
      { id: 'italique', libellé: 'Italique', type: 'case', valeur: base.italique ?? false, demi: true },
      { id: 'souligne', libellé: 'Souligné', type: 'case', valeur: base.souligne ?? false, demi: true },
      { id: 'majuscules', libellé: 'En majuscules', type: 'case', valeur: base.majuscules ?? false, demi: true },
      { id: 'interligne', libellé: 'Interligne', type: 'nombre', valeur: base.interligne ?? normal.interligne ?? 1.15, min: 0.5, max: 10, pas: 0.05, unité: 'lignes', demi: true },
      { id: 'premiere', libellé: 'Retrait de la première ligne', type: 'nombre', valeur: cm(base.premiere ?? 0), min: -20, max: 20, pas: 0.1, unité: 'cm', demi: true },
      { id: 'avant', libellé: 'Espace avant', type: 'nombre', valeur: base.avant ?? 0, min: 0, max: 200, pas: 1, unité: 'pt', demi: true },
      { id: 'apres', libellé: 'Espace après', type: 'nombre', valeur: base.apres ?? normal.apres ?? 0, min: 0, max: 200, pas: 1, unité: 'pt', demi: true },
      { id: 'retrait', libellé: 'Retrait à gauche', type: 'nombre', valeur: cm(base.retrait ?? 0), min: 0, max: 30, pas: 0.1, unité: 'cm', demi: true },
    ],
    vérifier: (v) => (!deBase && !String(v.nom ?? '').trim() ? 'Donne un nom à ce style.' : null),
  });
  if (!r) return null;
  if (r.bouton === 'autre') {
    const { [id!]: _retiré, ...restants } = styles;
    changerStyles(éditeur, restants);
    return id;
  }
  const v = r.valeurs;
  const forme: MiseEnFormeDeStyle = {};
  // N'écrit que ce qui diffère du style d'origine : le reste continue de suivre le style « Normal ».
  const garder = <K extends keyof MiseEnFormeDeStyle>(clé: K, valeur: MiseEnFormeDeStyle[K] | undefined, hérité: MiseEnFormeDeStyle[K] | undefined) => {
    if (valeur !== undefined && (valeur !== hérité || base[clé] !== undefined)) forme[clé] = valeur;
  };
  garder('police', String(v.police || '') || undefined, normal.police);
  garder('taille', nombre(v.taille) ?? undefined, normal.taille);
  if (v.couleur) forme.couleur = String(v.couleur);
  garder('alignement', v.alignement as MiseEnFormeDeStyle['alignement'], 'left');
  for (const clé of ['gras', 'italique', 'souligne', 'majuscules'] as const) garder(clé, v[clé] === true, false);
  garder('interligne', nombre(v.interligne) ?? undefined, normal.interligne);
  garder('premiere', mm(v.premiere, 0), 0);
  garder('avant', nombre(v.avant) ?? undefined, 0);
  garder('apres', nombre(v.apres) ?? undefined, normal.apres);
  garder('retrait', mm(v.retrait, 0), 0);
  if (!deBase) forme.nom = String(v.nom).trim();
  const clé = id ?? `s${Date.now().toString(36)}`;
  changerStyles(éditeur, { ...styles, [clé]: forme });
  return clé;
}

// ---------- Objets ----------

export async function ouvrirNote(éditeur: Editor, pos: number | null): Promise<void> {
  const noeud = pos === null ? null : éditeur.state.doc.nodeAt(pos);
  if (pos !== null && noeud?.type.name !== 'note') return;
  const r = await ouvrirFormulaire({ titre: noeud ? 'Note de bas de page' : 'Nouvelle note de bas de page', champs: [{ id: 'texte', libellé: 'Texte de la note', type: 'zone', valeur: String(noeud?.attrs.texte ?? ''), lignes: 4 }], valider: noeud ? 'Enregistrer' : 'Insérer', autre: noeud ? 'Supprimer la note' : undefined });
  if (!r) return;
  const texte = String(r.valeurs.texte ?? '').trim();
  if (noeud && pos !== null) {
    if (r.bouton === 'autre' || !texte) éditeur.view.dispatch(éditeur.state.tr.delete(pos, pos + 1));
    else éditeur.view.dispatch(éditeur.state.tr.setNodeAttribute(pos, 'texte', texte));
  } else if (texte) éditeur.chain().focus().insérerNote(texte).run();
}

/** Un lien vers un titre ou une légende du document. */
export async function ouvrirRenvoi(éditeur: Editor, notify: (n: Notice) => void): Promise<void> {
  const cibles = ciblesDuDocument(éditeur);
  if (!cibles.length) return notify({ kind: 'info', text: 'Ce document n’a encore ni titre ni légende à viser.' });
  const court = (t: string): string => (t.length > 70 ? `${t.slice(0, 69)}…` : t);
  const r = await ouvrirFormulaire({
    titre: 'Lien vers un endroit du document',
    champs: [{ id: 'cible', libellé: 'Titre ou légende', type: 'choix', options: cibles.map((c, i) => [String(i), `${'\u2003'.repeat(c.niveau - 1)}${court(c.texte)}`]) }],
    valider: 'Insérer le lien',
  });
  const cible = r && cibles[Number(r.valeurs.cible ?? 0)];
  if (cible) lierVers(éditeur, cible);
}

export async function ouvrirSommaire(éditeur: Editor): Promise<void> {
  const s = noeudAutour(éditeur, 'sommaire');
  if (!s) return void éditeur.chain().focus().insérerSommaire().run();
  const genre = s.attrs.genre ? String(s.attrs.genre) : '';
  if (genre) {
    const l = await ouvrirFormulaire({ titre: 'Liste des légendes', champs: [{ id: 'titre', libellé: 'Titre', type: 'texte', valeur: String(s.attrs.titre ?? '') }] });
    if (l) changerNoeud(éditeur, 'sommaire', { titre: String(l.valeurs.titre ?? '') });
    return;
  }
  const r = await ouvrirFormulaire({ titre: 'Sommaire', champs: [{ id: 'titre', libellé: 'Titre', type: 'texte', valeur: String(s.attrs.titre ?? '') }, { id: 'niveaux', libellé: 'Niveaux de titres à montrer', type: 'nombre', valeur: Number(s.attrs.niveaux), min: 1, max: 6, pas: 1 }] });
  if (r) changerNoeud(éditeur, 'sommaire', { titre: String(r.valeurs.titre ?? ''), niveaux: nombre(r.valeurs.niveaux) ?? 3 });
}

const HABILLAGE: [string, string][] = [['', 'Dans la ligne, avec le texte'], ['gauche', 'À gauche, le texte passe à droite'], ['droite', 'À droite, le texte passe à gauche'], ['centre', 'Seule au centre']];

export async function ouvrirImage(éditeur: Editor): Promise<void> {
  const image = noeudAutour(éditeur, 'image');
  if (!image) return;
  const dom = éditeur.view.nodeDOM(image.pos) as HTMLImageElement;
  const z = moteurDe(éditeur).zoom;
  const [l, h] = [dom.getBoundingClientRect().width / z, dom.getBoundingClientRect().height / z];
  const enCm = (px: number) => Math.round((px * 2.54 * 100) / 96) / 100;
  const r = await ouvrirFormulaire({
    titre: 'Image',
    autre: "Taille d'origine",
    champs: [
      { id: 'largeur', libellé: 'Largeur', type: 'nombre', valeur: enCm(l), min: 0.3, max: 100, pas: 0.1, unité: 'cm', demi: true },
      { id: 'hauteur', libellé: 'Hauteur', type: 'nombre', valeur: enCm(h), min: 0.3, max: 100, pas: 0.1, unité: 'cm', demi: true },
      { id: 'proportions', libellé: 'Garder les proportions', type: 'case', valeur: true },
      { id: 'habillage', libellé: 'Place dans le texte', type: 'choix', valeur: String(image.attrs.habillage ?? ''), options: HABILLAGE },
      { id: 'alt', libellé: "Description (pour ceux qui ne voient pas l'image)", type: 'texte', valeur: String(image.attrs.alt ?? '') },
    ],
  });
  if (!r) return;
  const commun = { habillage: String(r.valeurs.habillage ?? '') || null, alt: String(r.valeurs.alt ?? '') };
  if (r.bouton === 'autre') return changerNoeud(éditeur, 'image', { ...commun, width: null, height: null });
  const px = (v: Valeurs[string], défaut: number) => (typeof v === 'number' ? Math.round((v * 96) / 2.54) : Math.round(défaut));
  let [largeur, hauteur] = [px(r.valeurs.largeur, l), px(r.valeurs.hauteur, h)];
  if (r.valeurs.proportions) {
    if (Math.abs(largeur - l) >= 1) hauteur = Math.round((largeur * h) / l);
    else if (Math.abs(hauteur - h) >= 1) largeur = Math.round((hauteur * l) / h);
  }
  changerNoeud(éditeur, 'image', { ...commun, width: largeur, height: hauteur });
}

/** Retouche l'image choisie : elle est remplacée par le résultat, à la même place et à la même échelle. */
export async function retoucherImage(éditeur: Editor, quoi: 'rogner' | 'corriger' | Retouche, notify: (n: Notice) => void): Promise<void> {
  const image = noeudAutour(éditeur, 'image');
  if (!image) return;
  const src = String(image.attrs.src);
  let r: Retouche | null;
  if (quoi === 'rogner') r = await ouvrirRognage(src);
  else if (quoi === 'corriger') r = await ouvrirCorrections(src).then((réglages) => réglages && { réglages });
  else r = quoi;
  if (!r) return void éditeur.view.focus();
  try {
    const neuve = await retoucher(src, r);
    if (noeudAutour(éditeur, 'image')?.attrs.src !== src) return; // l'image a changé ou n'est plus choisie
    const [l, h] = [Number(image.attrs.width) || null, Number(image.attrs.height) || null];
    const [nl, nh] = [l && Math.round(l * (r.cadre?.l ?? 1)), h && Math.round(h * (r.cadre?.h ?? 1))];
    const couché = r.quart === 1 || r.quart === 3;
    changerNoeud(éditeur, 'image', { src: neuve, graphique: null, forme: null, width: couché ? nh : nl, height: couché ? nl : nh });
  } catch {
    notify({ kind: 'error', text: "Cette image n'a pas pu être retouchée." });
  }
}

export async function ouvrirZone(éditeur: Editor): Promise<void> {
  const z = noeudAutour(éditeur, 'zoneTexte');
  if (!z) return;
  const r = await ouvrirFormulaire({
    titre: 'Zone de texte',
    autre: "Retirer l'encadré",
    champs: [
      { id: 'habillage', libellé: 'Place dans la page', type: 'choix', valeur: String(z.attrs.habillage ?? ''), options: [['', 'Sur toute la largeur'], ['gauche', 'À gauche, le texte passe à droite'], ['droite', 'À droite, le texte passe à gauche'], ['centre', 'Au centre']] },
      { id: 'largeur', libellé: 'Largeur', type: 'nombre', valeur: Number(z.attrs.largeur ?? 100), min: 10, max: 100, pas: 1, unité: '% de la page', demi: true },
      { id: 'fond', libellé: 'Couleur de fond', type: 'couleur', valeur: (z.attrs.fond as string | null) ?? null, aucune: 'Aucune', demi: true },
      { id: 'bordure', libellé: 'Couleur du cadre', type: 'couleur', valeur: (z.attrs.bordure as string | null) ?? null, aucune: 'Sans cadre', demi: true },
    ],
  });
  if (!r) return;
  if (r.bouton === 'autre') {
    const noeud = éditeur.state.doc.nodeAt(z.pos)!;
    éditeur.view.dispatch(éditeur.state.tr.replaceWith(z.pos, z.pos + noeud.nodeSize, noeud.content));
    return;
  }
  const v = r.valeurs;
  changerNoeud(éditeur, 'zoneTexte', { habillage: v.habillage || null, largeur: v.largeur === 100 ? null : nombre(v.largeur), fond: v.fond ?? null, bordure: v.bordure ?? null });
}

// ---------- Caractères spéciaux et statistiques ----------

const SIGNES: [string, string][] = [
  ['Ponctuation', '« » “ ” ‘ ’ „ ‹ › – — … · • ‣ ¶ § † ‡ ¿ ¡ ‰ № ′ ″'],
  ['Lettres', 'À Â Æ Ç É È Ê Ë Î Ï Ô Œ Ù Û Ü Ÿ à â æ ç é è ê ë î ï ô œ ù û ü ÿ ñ Ñ ß ø Ø å Å ł š ž'],
  ['Maths', '± × ÷ ≈ ≠ ≤ ≥ ∞ √ ∑ ∏ ∫ ∂ ∆ ∇ ∈ ∉ ⊂ ∪ ∩ ∅ ∀ ∃ ⇒ ⇔ ∧ ∨ ¬ ° ¹ ² ³ ⁿ ½ ⅓ ¼ ¾ π'],
  ['Grec', 'α β γ δ ε ζ η θ ι κ λ μ ν ξ ο π ρ σ τ υ φ χ ψ ω Γ Δ Θ Λ Ξ Π Σ Φ Ψ Ω'],
  ['Flèches', '← → ↑ ↓ ↔ ↕ ⇐ ⇒ ⇑ ⇓ ⇔ ↦ ↩ ↪ ➔ ➜'],
  ['Symboles', '€ £ $ ¥ ¢ © ® ™ ✓ ✗ ☐ ☑ ☒ ★ ☆ ■ □ ▲ △ ● ○ ◆ ◇ ♪ ♫ ♀ ♂ ☎ ✉ ✂'],
];
/** La grille des caractères qu'on ne trouve pas au clavier. */
export function grilleDeSignes(choisir: (signe: string) => void): HTMLElement {
  const racine = el('div', 'signes');
  for (const [titre, liste] of SIGNES) {
    const groupe = el('div', 'signes-groupe');
    for (const s of liste.split(' ')) {
      const b = el('button', 'signe', s);
      b.type = 'button';
      b.title = s;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => choisir(s));
      groupe.append(b);
    }
    racine.append(el('h3', 'signes-titre', titre), groupe);
  }
  return racine;
}

export async function ouvrirStatistiques(éditeur: Editor): Promise<void> {
  const { from, to, empty } = éditeur.state.selection;
  const pages = moteurDe(éditeur).nombre;
  const tout = statistiques(éditeur, pages);
  const choix = empty ? null : statistiques(éditeur, pages, from, to);
  const table = el('table', 'statistiques');
  const f = (n: number) => n.toLocaleString('fr-FR');
  const ligne = (nom: string, a: string, b?: string) => {
    const tr = el('tr');
    tr.append(el('th', undefined, nom), el('td', undefined, a), ...(choix ? [el('td', undefined, b ?? '')] : []));
    table.append(tr);
  };
  if (choix) { const tr = el('tr'); tr.append(el('th'), el('th', undefined, 'Document'), el('th', undefined, 'Sélection')); table.append(tr); }
  ligne('Pages', f(tout.pages));
  ligne('Mots', f(tout.mots), choix ? f(choix.mots) : undefined);
  ligne('Signes, espaces compris', f(tout.signes), choix ? f(choix.signes) : undefined);
  ligne('Signes sans les espaces', f(tout.sansEspaces), choix ? f(choix.sansEspaces) : undefined);
  ligne('Paragraphes', f(tout.paragraphes), choix ? f(choix.paragraphes) : undefined);
  ligne('Temps de lecture', `environ ${tout.minutes} min`);
  await ouvrirFormulaire({ titre: 'Statistiques', champs: [{ id: 'table', libellé: '', type: 'libre', element: table }], valider: 'Fermer', annuler: 'Retour' });
}
