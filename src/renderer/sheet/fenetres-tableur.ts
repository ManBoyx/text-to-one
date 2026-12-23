import { ArrowDownAZ, ArrowUpZA, FunnelX } from 'lucide';
import { clé, estFormule, type Feuille } from '../../formats/sheet/classeur';
import { catalogue } from '../../formats/sheet/fonctions';
import { graphiqueDepuis, résoudreGraphique } from '../../formats/sheet/graphique';
import {
  TRAITS, colName, contient, impressionParDéfaut, lireRéférence, lireZone, lireZones, seCroisent, uneSeule, écrireRéférence, écrireZone,
  type Bord, type GraphiqueDeFeuille, type Impression, type Objet, type Range, type RègleDeFormat, type Style, type Validation, type ConditionDeFiltre,
} from '../../formats/sheet/model';
import { FORMATS_COURANTS, codeDepuisFrançais, codeEnFrançais, formater } from '../../formats/sheet/nombres';
import { aDesTitres, appliquerFiltre, croiser, découper, supprimerDoublons, trier, valeursDuFiltre, type FonctionCroisée, type OptionsDeCollage } from '../../formats/sheet/outils';
import { choixDeListe, décrireRègle, validationDe } from '../../formats/sheet/regles';
import { texteEnCss } from '../../formats/sheet/css';
import { TYPES_DE_GRAPHIQUE, dessinerGraphique } from '../../shared/graphiques';
import { CHAMPS, MARGES, PAPIERS } from '../../shared/mise-en-page';
import { el, icône } from '../ui/dom';
import { ouvrirFormulaire, type Champ, type Valeurs } from '../ui/formulaire';
import { créerMenu } from '../ui/menu';
import { chargerPolices, familleDe, optionsDePolices } from '../ui/polices';
import { attacherPopup } from '../ui/popup';
import { préférences } from '../ui/preferences';
import { border, styleActif, tableau, trierPar } from './actions';
import { prêt, type Atelier } from './atelier';
import { iconeDeRègle } from './grid';
import { commeSaisie } from './saisie';

const texte = (v: unknown): string => String(v ?? '').trim();
const nombre = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const sélection = (a: Atelier): string => a.grille.zones.map((z) => écrireZone(z)).join(' ');
const actuelle = (a: Atelier): Range => a.c.borner(a.grille.range());

// ---------- Format de cellule ----------

const CÔTÉS_DE_BORDURE: [string, string][] = [['garder', 'Ne pas changer'], ['aucune', 'Aucune'], ['toutes', 'Toutes'], ['exterieur', 'Contour'], ['interieur', 'Intérieur'], ['horizontales', 'Traits horizontaux'], ['verticales', 'Traits verticaux'], ['haut', 'En haut'], ['bas', 'En bas'], ['gauche', 'À gauche'], ['droite', 'À droite']];
export const NOMS_DE_TRAIT: [Bord['t'], string][] = TRAITS.map((t) => [t, { thin: 'Fin', medium: 'Moyen', thick: 'Épais', dashed: 'Tirets', dotted: 'Pointillés', double: 'Double' }[t]]);

export async function ouvrirFormatDeCellule(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  await chargerPolices();
  const s = styleActif(a);
  const { r, c } = a.grille.active;
  const code = a.c.code(r, c) ?? 'General';
  const v = a.c.valeur(r, c);
  const connu = FORMATS_COURANTS.find((f) => f.code === code);
  const aperçu = el('div', 'fc-aperçu');
  const enCode = (x: Valeurs): string => (x.format === 'perso' ? codeDepuisFrançais(texte(x.code)) || 'General' : (FORMATS_COURANTS.find((f) => f.id === x.format)?.code ?? 'General'));
  const enStyle = (x: Valeurs): Style => ({
    ...s, n: enCode(x) === 'General' ? undefined : enCode(x),
    a: x.a === 'auto' ? undefined : (x.a as Style['a']), v: x.v === 'bas' ? undefined : (x.v as Style['v']), w: x.w ? true : undefined, r: nombre(x.r) || undefined, d: nombre(x.d) || undefined,
    p: texte(x.p) || undefined, t: nombre(x.t) === a.c.taille ? undefined : nombre(x.t), b: x.b ? true : undefined, i: x.i ? true : undefined, u: x.u === 'non' ? undefined : (x.u as Style['u']), s: x.s ? true : undefined,
    c: texte(x.c) || undefined, f: texte(x.f) || undefined,
  });
  const réponse = await ouvrirFormulaire({
    titre: 'Format de cellule', largeur: 560, aperçu, valider: 'Appliquer',
    champs: [
      { id: 'format', onglet: 'Nombre', libellé: 'Catégorie', type: 'choix', valeur: connu?.id ?? (code === 'General' ? 'general' : 'perso'), options: [...FORMATS_COURANTS.map((f): [string, string] => [f.id, f.nom]), ['perso', 'Personnalisé…']] },
      { id: 'code', onglet: 'Nombre', libellé: 'Code du format', type: 'texte', valeur: codeEnFrançais(code), si: (x) => x.format === 'perso', suggestions: ['# ##0,00', '# ##0 "km"', '0,0 %', 'jj/mm/aaaa', 'jjjj j mmmm', 'mmmm aaaa', 'hh:mm:ss', '[Rouge]-# ##0;# ##0', '00000'], aide: '0 = chiffre obligatoire, # = chiffre facultatif, « texte » entre guillemets, j m a h pour les dates.' },
      { id: 'a', onglet: 'Alignement', libellé: 'Horizontal', type: 'choix', demi: true, valeur: s.a ?? 'auto', options: [['auto', 'Automatique'], ['left', 'Gauche'], ['center', 'Centré'], ['right', 'Droite'], ['justify', 'Justifié']] },
      { id: 'v', onglet: 'Alignement', libellé: 'Vertical', type: 'choix', demi: true, valeur: s.v ?? 'bas', options: [['top', 'Haut'], ['middle', 'Milieu'], ['bas', 'Bas']] },
      { id: 'd', onglet: 'Alignement', libellé: 'Retrait', type: 'nombre', demi: true, valeur: s.d ?? 0, min: 0, max: 15 },
      { id: 'r', onglet: 'Alignement', libellé: 'Rotation', type: 'nombre', demi: true, valeur: s.r ?? 0, min: -90, max: 90, unité: 'degrés' },
      { id: 'w', onglet: 'Alignement', libellé: 'Renvoyer le texte à la ligne', type: 'case', valeur: !!s.w },
      { id: 'p', onglet: 'Police', libellé: 'Police', type: 'texte', demi: true, valeur: s.p ?? a.c.police, suggestions: optionsDePolices().map((o) => o.valeur) },
      { id: 't', onglet: 'Police', libellé: 'Taille', type: 'nombre', demi: true, valeur: s.t ?? a.c.taille, min: 1, max: 400, unité: 'pt' },
      { id: 'b', onglet: 'Police', libellé: 'Gras', type: 'case', demi: true, valeur: !!s.b },
      { id: 'i', onglet: 'Police', libellé: 'Italique', type: 'case', demi: true, valeur: !!s.i },
      { id: 's', onglet: 'Police', libellé: 'Barré', type: 'case', demi: true, valeur: !!s.s },
      { id: 'u', onglet: 'Police', libellé: 'Souligné', type: 'choix', demi: true, valeur: s.u ?? 'non', options: [['non', 'Aucun'], ['simple', 'Simple'], ['double', 'Double']] },
      { id: 'c', onglet: 'Police', libellé: 'Couleur', type: 'couleur', valeur: s.c ?? null, aucune: 'Automatique' },
      { id: 'quoi', onglet: 'Bordure', libellé: 'Bordures', type: 'choix', valeur: 'garder', options: CÔTÉS_DE_BORDURE },
      { id: 'trait', onglet: 'Bordure', libellé: 'Trait', type: 'choix', demi: true, valeur: 'thin', options: NOMS_DE_TRAIT },
      { id: 'teinte', onglet: 'Bordure', libellé: 'Couleur du trait', type: 'couleur', demi: true, valeur: '#000000' },
      { id: 'f', onglet: 'Remplissage', libellé: 'Couleur de fond', type: 'couleur', valeur: s.f ?? null, aucune: 'Aucune' },
    ],
    vérifier: (x) => { try { formater(1234.5, enCode(x)); return null; } catch { return 'Ce code de format ne se lit pas.'; } },
    surChangement: (x) => {
      const st = enStyle(x);
      let t = '';
      try { t = v === null ? formater(1234.5, st.n).texte : typeof v === 'object' ? v.error : formater(v, st.n).texte; } catch { t = '?'; }
      const e = el('span', '', t);
      e.style.cssText = `${texteEnCss({ ...st, t: Math.min(st.t ?? a.c.taille, 32), p: undefined })}font-family:${familleDe(st.p ?? a.c.police)};padding:4px 10px;`;
      aperçu.replaceChildren(e);
    },
  });
  if (!réponse) return;
  const x = réponse.valeurs;
  const neuf = enStyle(x);
  // Seuls les réglages touchés s'appliquent : la sélection peut mélanger plusieurs styles.
  const patch: Partial<Style> = {};
  for (const k of ['n', 'a', 'v', 'w', 'r', 'd', 'p', 't', 'b', 'i', 'u', 's', 'c', 'f'] as const) if (neuf[k] !== s[k] && !(k === 'p' && !s.p && neuf.p === a.c.police)) Object.assign(patch, { [k]: neuf[k] });
  if (Object.keys(patch).length) a.c.styler(a.grille.zones, patch);
  if (x.quoi !== 'garder') a.c.border(a.grille.zones, x.quoi as Parameters<typeof border>[1], { t: x.trait as Bord['t'], c: texte(x.teinte) || '#000000' });
  a.changé();
}

export async function ouvrirTaille(a: Atelier, axe: 'ligne' | 'colonne'): Promise<void> {
  if (!prêt(a)) return;
  const z = a.grille.range();
  const actuel = axe === 'ligne' ? a.grille.hauteur(z.r1) : a.c.largeur(z.c1);
  const r = await ouvrirFormulaire({ titre: axe === 'ligne' ? 'Hauteur de ligne' : 'Largeur de colonne', largeur: 340, autre: 'Automatique', champs: [{ id: 'n', libellé: axe === 'ligne' ? 'Hauteur' : 'Largeur', type: 'nombre', valeur: Math.round(actuel), min: 4, max: 1500, unité: 'pixels' }] });
  if (!r) return;
  if (r.bouton === 'autre') { if (axe === 'ligne') { a.c.réglerLignes(z.r1, Math.min(z.r2, a.c.étendue().r + 200), { h: undefined }); a.changé(); } else for (let k = z.c1; k <= Math.min(z.c2, a.c.étendue().c); k++) a.grille.ajuster('c', k); return; }
  const n = nombre(r.valeurs.n);
  if (!n) return;
  for (const x of a.grille.zones) if (axe === 'ligne') a.c.réglerLignes(x.r1, Math.min(x.r2, Math.max(x.r1, a.c.étendue().r + 200)), { h: n, m: undefined }); else a.c.réglerColonnes(x.c1, x.c2, { l: n, m: undefined });
  a.changé();
}

// ---------- Mise en forme conditionnelle ----------

export const APPARENCES: [string, string, Style][] = [
  ['rouge', 'Rouge clair, texte rouge foncé', { c: '#9c0006', f: '#ffc7ce' }], ['jaune', 'Jaune, texte brun', { c: '#7f6000', f: '#ffeb9c' }], ['vert', 'Vert clair, texte vert foncé', { c: '#006100', f: '#c6efce' }],
  ['fondrouge', 'Fond rouge clair', { f: '#ffc7ce' }], ['texterouge', 'Texte rouge', { c: '#c00000' }], ['gras', 'Texte en gras', { b: true }],
];
const TYPES_DE_RÈGLE: [string, string][] = [['valeur', 'Valeur de la cellule'], ['texte', 'Texte de la cellule'], ['date', 'Date'], ['doublons', 'Valeurs en double'], ['uniques', 'Valeurs uniques'], ['rang', 'Plus grandes ou plus petites valeurs'], ['moyenne', 'Par rapport à la moyenne'], ['vide', 'Cellules vides'], ['nonvide', 'Cellules remplies'], ['formule', 'Une formule'], ['echelle', 'Échelle de couleurs'], ['barres', 'Barres de données'], ['icones', 'Jeu d’icônes']];
const COMPARAISONS: [string, string][] = [['>', 'supérieur à'], ['<', 'inférieur à'], ['>=', 'supérieur ou égal à'], ['<=', 'inférieur ou égal à'], ['=', 'égal à'], ['<>', 'différent de'], ['entre', 'compris entre'], ['horsde', 'en dehors de']];

export async function ouvrirRègle(a: Atelier, base: Partial<RègleDeFormat> = {}, rang = -1): Promise<void> {
  if (!prêt(a)) return;
  const est = (...t: string[]) => (x: Valeurs) => t.includes(String(x.type));
  const g = base;
  const [bas, milieu, haut] = g.bornes?.length === 3 ? g.bornes : [g.bornes?.[0], undefined, g.bornes?.[1]];
  const stylé = est('valeur', 'texte', 'date', 'doublons', 'uniques', 'rang', 'moyenne', 'vide', 'nonvide', 'formule');
  const connue = APPARENCES.find(([, , s]) => JSON.stringify(s) === JSON.stringify(g.style));
  const r = await ouvrirFormulaire({
    titre: rang < 0 ? 'Nouvelle règle de mise en forme' : 'Modifier la règle', largeur: 520, valider: rang < 0 ? 'Ajouter' : 'Appliquer',
    champs: [
      { id: 'zone', libellé: 'Cellules concernées', type: 'texte', valeur: g.zone ?? sélection(a) },
      { id: 'type', libellé: 'Condition', type: 'choix', valeur: g.type ?? 'valeur', options: TYPES_DE_RÈGLE },
      { id: 'op', libellé: 'La valeur est', type: 'choix', valeur: g.type === 'valeur' ? (g.op ?? '>') : '>', options: COMPARAISONS, si: est('valeur') },
      { id: 'opt', libellé: 'Le texte', type: 'choix', valeur: g.type === 'texte' ? (g.op ?? 'contient') : 'contient', options: [['contient', 'contient'], ['sans', 'ne contient pas'], ['debut', 'commence par'], ['fin', 'finit par'], ['=', 'est exactement']], si: est('texte') },
      { id: 'opd', libellé: 'La date est', type: 'choix', valeur: g.type === 'date' ? (g.op ?? 'aujourdhui') : 'aujourdhui', options: [['aujourdhui', 'aujourd’hui'], ['hier', 'hier'], ['demain', 'demain'], ['semaine', 'cette semaine'], ['mois', 'ce mois-ci']], si: est('date') },
      { id: 'a', libellé: 'Valeur', type: 'texte', demi: true, valeur: g.type === 'formule' ? '' : (g.a ?? ''), exemple: '10, ou =B2', si: est('valeur', 'texte') },
      { id: 'b', libellé: 'et', type: 'texte', demi: true, valeur: g.b ?? '', si: (x) => x.type === 'valeur' && (x.op === 'entre' || x.op === 'horsde') },
      { id: 'formule', libellé: 'Formule vraie ou fausse', type: 'texte', valeur: g.type === 'formule' ? (g.a ?? '') : '=', exemple: '=$C2>100', aide: 'Écrite pour la première cellule de la zone ; elle se décale pour les autres.', si: est('formule') },
      { id: 'opr', libellé: 'Montrer', type: 'choix', demi: true, valeur: g.op === 'bas' ? 'bas' : 'haut', options: [['haut', 'les plus grandes'], ['bas', 'les plus petites']], si: est('rang') },
      { id: 'n', libellé: 'Combien', type: 'nombre', demi: true, valeur: g.n ?? 10, min: 1, max: 1000, si: est('rang') },
      { id: 'pct', libellé: 'En pourcentage du total', type: 'case', valeur: !!g.pct, si: est('rang') },
      { id: 'opm', libellé: 'Montrer', type: 'choix', valeur: g.op === 'dessous' ? 'dessous' : 'dessus', options: [['dessus', 'au-dessus de la moyenne'], ['dessous', 'sous la moyenne']], si: est('moyenne') },
      { id: 'style', libellé: 'Apparence', type: 'choix', valeur: g.style ? (connue?.[0] ?? 'perso') : 'rouge', options: [...APPARENCES.map(([id, nom]): [string, string] => [id, nom]), ['perso', 'Personnalisée…']], si: stylé },
      { id: 'c', libellé: 'Texte', type: 'couleur', demi: true, valeur: g.style?.c ?? null, aucune: 'Ne pas changer', si: (x) => stylé(x) && x.style === 'perso' },
      { id: 'f', libellé: 'Fond', type: 'couleur', demi: true, valeur: g.style?.f ?? null, aucune: 'Ne pas changer', si: (x) => stylé(x) && x.style === 'perso' },
      { id: 'gras', libellé: 'Gras', type: 'case', valeur: !!g.style?.b, si: (x) => stylé(x) && x.style === 'perso' },
      { id: 'c1', libellé: 'Plus petite valeur', type: 'couleur', demi: true, valeur: bas?.c ?? '#f8696b', si: est('echelle') },
      { id: 'c3', libellé: 'Plus grande valeur', type: 'couleur', demi: true, valeur: haut?.c ?? '#63be7b', si: est('echelle') },
      { id: 'c2', libellé: 'Milieu', type: 'couleur', valeur: g.type === 'echelle' ? (milieu?.c ?? null) : '#ffeb84', aucune: 'Sans couleur au milieu', si: est('echelle') },
      { id: 'couleur', libellé: 'Couleur des barres', type: 'couleur', valeur: g.couleur ?? '#5b9bd5', si: est('barres') },
      { id: 'jeu', libellé: 'Icônes', type: 'choix', valeur: g.jeu ?? 'fleches', options: [['fleches', 'Flèches'], ['feux', 'Feux'], ['signes', 'Signes'], ['etoiles', 'Étoiles']], si: est('icones') },
    ],
    vérifier: (x) => {
      if (!lireZones(texte(x.zone)).length) return 'La zone ne se lit pas : écris par exemple A2:A20.';
      if ((x.type === 'valeur' || x.type === 'texte') && !texte(x.a)) return 'Il manque la valeur à comparer.';
      if (x.type === 'formule' && !/^=./.test(texte(x.formule))) return 'La formule commence par =.';
      return null;
    },
  });
  if (!r) return;
  const x = r.valeurs;
  const type = x.type as RègleDeFormat['type'];
  const n: RègleDeFormat = { zone: texte(x.zone).toUpperCase(), type };
  if (type === 'valeur') Object.assign(n, { op: x.op, a: texte(x.a), ...(x.op === 'entre' || x.op === 'horsde' ? { b: texte(x.b) } : {}) });
  if (type === 'texte') Object.assign(n, { op: x.opt, a: texte(x.a) });
  if (type === 'date') n.op = x.opd as RègleDeFormat['op'];
  if (type === 'formule') n.a = texte(x.formule);
  if (type === 'rang') Object.assign(n, { op: x.opr, n: nombre(x.n) ?? 10, ...(x.pct ? { pct: true } : {}) });
  if (type === 'moyenne') n.op = x.opm as RègleDeFormat['op'];
  if (stylé(x)) n.style = x.style === 'perso' ? { ...(x.c ? { c: texte(x.c) } : {}), ...(x.f ? { f: texte(x.f) } : {}), ...(x.gras ? { b: true as const } : {}) } : APPARENCES.find(([id]) => id === x.style)![2];
  if (type === 'echelle') n.bornes = [{ t: 'min', c: texte(x.c1) }, ...(x.c2 ? [{ t: 'centile' as const, v: 50, c: texte(x.c2) }] : []), { t: 'max', c: texte(x.c3) }];
  if (type === 'barres') n.couleur = texte(x.couleur);
  if (type === 'icones') n.jeu = x.jeu as RègleDeFormat['jeu'];
  poserRègle(a, n, rang);
}
export function poserRègle(a: Atelier, g: RègleDeFormat, rang = -1): void {
  const { regles } = a.c.f;
  a.c.changer({ regles: rang < 0 ? [g, ...regles] : regles.map((x, i) => (i === rang ? g : x)) });
  a.changé();
}
export function retirerRègles(a: Atelier, partout: boolean): void {
  a.c.changer({ regles: partout ? [] : a.c.f.regles.filter((g) => !lireZones(g.zone).some((z) => a.grille.zones.some((x) => seCroisent(x, z)))) });
  a.changé();
}
/** Une fenêtre qui montre une liste avec, sur chaque ligne, de quoi modifier et supprimer. */
async function ouvrirGestion<T>(o: { titre: string; vide: string; lire: () => readonly T[]; écrire: (x: T) => [string, string, HTMLElement?]; modifier: (x: T, i: number) => Promise<void>; supprimer: (x: T, i: number) => void; monter?: (i: number) => void; ajouter?: () => Promise<void> }): Promise<void> {
  for (;;) {
    let suite: (() => Promise<void> | void) | null = null;
    const liste = el('div', 'gestion');
    const fermer = () => liste.closest('dialog')?.close();
    const bouton = (libellé: string, faire: () => Promise<void> | void): HTMLButtonElement => { const b = el('button', 'btn', libellé); b.type = 'button'; b.addEventListener('click', () => { suite = faire; fermer(); }); return b; };
    const lignes = o.lire();
    if (!lignes.length) liste.append(el('p', 'theme-intro', o.vide));
    lignes.forEach((x, i) => {
      const l = el('div', 'gestion-ligne');
      const [titre, détail, vue] = o.écrire(x);
      const t = el('div', 'gestion-texte');
      t.append(el('strong', '', titre), el('span', '', détail));
      if (vue) l.append(vue);
      l.append(t, ...(o.monter && i ? [bouton('Monter', () => o.monter!(i))] : []), bouton('Modifier', () => o.modifier(x, i)), bouton('Supprimer', () => o.supprimer(x, i)));
      liste.append(l);
    });
    const r = await ouvrirFormulaire({ titre: o.titre, largeur: 640, champs: [{ id: 'l', libellé: '', type: 'libre', element: liste }], valider: 'Fermer', ...(o.ajouter ? { autre: 'Ajouter…' } : {}) });
    if (r?.bouton === 'autre' && o.ajouter) { await o.ajouter(); continue; }
    const faire = suite as (() => Promise<void> | void) | null;
    if (!faire) return;
    await faire();
  }
}
export const gérerRègles = (a: Atelier): Promise<void> => ouvrirGestion({
  titre: 'Règles de mise en forme', vide: 'Cette feuille n’a pas encore de règle.', lire: () => a.c.f.regles,
  écrire: (g) => {
    const v = el('span', 'règle-aperçu', g.type === 'echelle' || g.type === 'barres' || g.type === 'icones' ? '' : 'Aa');
    if (g.type === 'echelle') v.style.background = `linear-gradient(90deg, ${(g.bornes ?? []).map((b) => b.c).filter(Boolean).join(',')})`;
    else if (g.type === 'barres') v.style.background = `linear-gradient(90deg, ${g.couleur} 60%, transparent 60%)`;
    else if (g.type === 'icones') v.append(...([0, 1, 2] as const).map((n) => iconeDeRègle(g.jeu ?? 'feux', n)));
    else v.style.cssText = texteEnCss(g.style ?? {});
    return [décrireRègle(g), g.zone, v];
  },
  modifier: (g, i) => ouvrirRègle(a, g, i),
  supprimer: (_g, i) => { a.c.changer({ regles: a.c.f.regles.filter((_, k) => k !== i) }); a.changé(); },
  monter: (i) => { const l = [...a.c.f.regles]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; a.c.changer({ regles: l }); a.changé(); },
  ajouter: () => ouvrirRègle(a),
});

// ---------- Validation des données ----------

export async function ouvrirValidation(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const { r, c } = a.grille.active;
  const v = validationDe(a.c.f, r, c);
  const type = (...t: string[]) => (x: Valeurs) => t.includes(String(x.type));
  const nombres = type('nombre', 'entier', 'date', 'texte');
  const réponse = await ouvrirFormulaire({
    titre: 'Validation des données', largeur: 500, valider: 'Appliquer', ...(v ? { autre: 'Retirer la règle' } : {}),
    champs: [
      { id: 'zone', onglet: 'Règle', libellé: 'Cellules', type: 'texte', valeur: v?.zone ?? sélection(a) },
      { id: 'type', onglet: 'Règle', libellé: 'Autoriser', type: 'choix', valeur: v?.type ?? 'liste', options: [['liste', 'Une liste de choix'], ['case', 'Une case à cocher'], ['entier', 'Un nombre entier'], ['nombre', 'Un nombre'], ['date', 'Une date'], ['texte', 'Un texte, selon sa longueur'], ['formule', 'Une formule']] },
      { id: 'liste', onglet: 'Règle', libellé: 'Choix', type: 'zone', lignes: 4, valeur: v?.type === 'liste' ? (v.a?.startsWith('=') ? v.a : (v.a ?? '').split(';').join('\n')) : '', exemple: 'Un choix par ligne, ou une zone : =D1:D10', si: type('liste') },
      { id: 'op', onglet: 'Règle', libellé: 'Condition', type: 'choix', valeur: v?.op ?? 'entre', options: COMPARAISONS, si: nombres },
      { id: 'a', onglet: 'Règle', libellé: 'Valeur', type: 'texte', demi: true, valeur: v && v.type !== 'liste' && v.type !== 'formule' ? (v.a ?? '') : '', si: nombres },
      { id: 'b', onglet: 'Règle', libellé: 'et', type: 'texte', demi: true, valeur: v?.b ?? '', si: (x) => nombres(x) && (x.op === 'entre' || x.op === 'horsde') },
      { id: 'formule', onglet: 'Règle', libellé: 'Formule vraie ou fausse', type: 'texte', valeur: v?.type === 'formule' ? (v.a ?? '=') : '=', si: type('formule') },
      { id: 'souple', onglet: 'Messages', libellé: 'Si la valeur ne convient pas', type: 'choix', valeur: v?.souple ? 'oui' : 'non', options: [['non', 'La refuser'], ['oui', 'Prévenir seulement']] },
      { id: 'erreur', onglet: 'Messages', libellé: 'Message d’erreur', type: 'texte', valeur: v?.erreur ?? '' },
      { id: 'aide', onglet: 'Messages', libellé: 'Aide montrée quand on choisit la cellule', type: 'texte', valeur: v?.aide ?? '' },
    ],
    vérifier: (x) => (!lireZones(texte(x.zone)).length ? 'La zone ne se lit pas : écris par exemple B2:B20.' : x.type === 'liste' && !texte(x.liste) ? 'Écris au moins un choix.' : nombres(x) && !texte(x.a) ? 'Il manque une valeur.' : null),
  });
  if (!réponse) return;
  const x = réponse.valeurs;
  const zone = texte(x.zone).toUpperCase();
  const zones = lireZones(réponse.bouton === 'autre' ? v!.zone : zone);
  // Une cellule ne suit qu'une règle : la nouvelle remplace celles qu'elle recouvre entièrement et passe devant les autres.
  const reste = a.c.f.validations.filter((w) => w !== v && !lireZones(w.zone).every((q) => zones.some((z) => contient(z, q.r1, q.c1) && contient(z, q.r2, q.c2))));
  if (réponse.bouton === 'autre') { a.c.changer({ validations: reste }); a.changé(); return; }
  const n: Validation = { zone, type: x.type as Validation['type'] };
  if (n.type === 'liste') n.a = texte(x.liste).startsWith('=') ? texte(x.liste) : texte(x.liste).split(/\n|;/).map((t) => t.trim()).filter(Boolean).join(';');
  else if (n.type === 'formule') n.a = texte(x.formule);
  else if (n.type !== 'case') Object.assign(n, { op: x.op, a: texte(x.a), ...(x.op === 'entre' || x.op === 'horsde' ? { b: texte(x.b) } : {}) });
  if (texte(x.aide)) n.aide = texte(x.aide);
  if (texte(x.erreur)) n.erreur = texte(x.erreur);
  if (x.souple === 'oui') n.souple = true;
  a.c.changer({ validations: [n, ...reste] });
  if (n.type === 'case') a.c.enBloc(() => { for (const z of zones.map((q) => a.c.borner(q))) for (let i = z.r1; i <= z.r2; i++) for (let k = z.c1; k <= z.c2; k++) if (a.c.contenu(i, k) === undefined) a.c.poser(i, k, false); });
  a.changé();
}
/** Des cases à cocher dans la sélection, en un clic. */
export function poserCases(a: Atelier): void {
  if (!prêt(a)) return;
  const zones = a.grille.zones.map((z) => a.c.borner(z));
  a.c.changer({ validations: [{ zone: zones.map(écrireZone).join(' '), type: 'case' }, ...a.c.f.validations] });
  a.c.enBloc(() => { for (const z of zones) for (let i = z.r1; i <= z.r2; i++) for (let k = z.c1; k <= z.c2; k++) if (typeof a.c.contenu(i, k) !== 'boolean') a.c.poser(i, k, false); });
  a.changé();
}
export function ouvrirChoix(a: Atelier, ancre: HTMLElement): void {
  const { r, c } = a.grille.active;
  const v = validationDe(a.c.f, r, c);
  if (v?.type !== 'liste') return;
  const actuel = a.c.texte(r, c);
  attacherPopup(ancre, (fermer) => créerMenu(choixDeListe(a.c, a.c.f, v).slice(0, 500).map((t) => ({ libellé: t, cochée: t === actuel, faire: () => { a.c.saisir(r, c, commeSaisie(t)); a.changé(); a.grille.focaliser(); } })), fermer), { sansClic: true }).toggle();
}

// ---------- Tri et filtre ----------

const nomDeColonne = (a: Atelier, z: Range, k: number, titres: boolean): string => (titres && a.c.texte(z.r1, k)) || `Colonne ${colName(k)}`;
export async function ouvrirTri(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (z.r1 === z.r2) { a.notify({ kind: 'info', text: 'Place-toi dans un tableau à trier.' }); return; }
  const titres = aDesTitres(a.c, z);
  a.grille.choisir([z], undefined, false);
  const colonnes = Array.from({ length: Math.min(200, z.c2 - z.c1 + 1) }, (_, i): [string, string] => [String(z.c1 + i), nomDeColonne(a, z, z.c1 + i, titres)]);
  const niveau = (n: number, départ: string): Champ[] => [
    { id: `k${n}`, libellé: n === 1 ? 'Trier par' : 'Puis par', type: 'choix', demi: true, valeur: départ, options: n === 1 ? colonnes : [['', '(rien)'], ...colonnes] },
    { id: `s${n}`, libellé: 'Ordre', type: 'choix', demi: true, valeur: '1', options: [['1', 'Croissant (A à Z, 0 à 9)'], ['-1', 'Décroissant (Z à A, 9 à 0)']] },
  ];
  const dedans = a.grille.active.c >= z.c1 && a.grille.active.c <= z.c2 ? a.grille.active.c : z.c1;
  const r = await ouvrirFormulaire({ titre: 'Trier', largeur: 520, intro: `Zone ${écrireZone(z)}`, valider: 'Trier', champs: [{ id: 'titres', libellé: 'La première ligne contient les titres', type: 'case', valeur: titres }, ...niveau(1, String(dedans)), ...niveau(2, ''), ...niveau(3, '')] });
  if (!r) return;
  const x = r.valeurs;
  const message = trier(a.c, z, [1, 2, 3].filter((n) => x[`k${n}`] !== '').map((n) => ({ colonne: Number(x[`k${n}`]), sens: Number(x[`s${n}`]) as 1 | -1 })), !!x.titres);
  if (message) a.notify({ kind: 'info', text: message });
  else a.changé();
}

/** Le menu d'une colonne filtrée : tri, condition, valeurs à garder. */
export function ouvrirFiltre(a: Atelier, r: number, c: number, ancre: HTMLElement): void {
  const { filtre } = a.c.f;
  const z = filtre && lireZone(filtre.zone);
  if (!z || r !== z.r1) return;
  const k = c - z.c1;
  const actuel = filtre!.colonnes[k];
  const valeurs = valeursDuFiltre(a.c, k);
  const gardées = new Set(actuel?.valeurs ?? valeurs.map((v) => v.texte));
  const appliquer = (x: { valeurs?: string[]; cond?: ConditionDeFiltre } | null) => {
    const colonnes = { ...filtre!.colonnes };
    if (x) colonnes[k] = x; else delete colonnes[k];
    a.c.changer({ filtre: { ...filtre!, colonnes } });
    appliquerFiltre(a.c);
    a.changé();
    a.grille.focaliser();
  };
  attacherPopup(ancre, (fermer) => {
    const boîte = el('div', 'filtre');
    const ligne = (libellé: string, i: Parameters<typeof icône>[0], faire: () => void, disponible = true) => { const b = el('button', 'popup-item menu-item'); b.type = 'button'; b.disabled = !disponible; b.append(icône(i, 16), el('span', '', libellé)); b.addEventListener('click', () => { fermer(); faire(); }); return b; };
    const trierIci = (sens: 1 | -1) => { a.grille.choisir([z], { r: z.r1, c }, false); trierPar(a, sens, c); a.grille.select({ r: z.r1, c }); };
    boîte.append(ligne('Trier du plus petit au plus grand', ArrowDownAZ, () => trierIci(1)), ligne('Trier du plus grand au plus petit', ArrowUpZA, () => trierIci(-1)), ligne('Effacer le filtre de cette colonne', FunnelX, () => appliquer(null), !!actuel));
    const cond = el('div', 'filtre-condition');
    const op = el('select', 'dialog-input');
    op.setAttribute('aria-label', 'Condition');
    for (const [v, t] of [['', 'Sans condition'], ['contient', 'contient'], ['sans', 'ne contient pas'], ['debut', 'commence par'], ['fin', 'finit par'], ...COMPARAISONS, ['vide', 'est vide'], ['nonvide', 'n’est pas vide']]) { const o = el('option', '', t); o.value = v; op.append(o); }
    op.value = actuel?.cond?.op ?? '';
    const [ca, cb] = [actuel?.cond?.a, actuel?.cond?.b].map((v) => { const i = el('input', 'dialog-input'); i.type = 'text'; i.value = v ?? ''; i.setAttribute('aria-label', 'Valeur de la condition'); return i; });
    const montrer = () => { ca.hidden = !op.value || op.value === 'vide' || op.value === 'nonvide'; cb.hidden = op.value !== 'entre' && op.value !== 'horsde'; };
    op.addEventListener('change', () => { montrer(); if (!ca.hidden) ca.focus(); });
    montrer();
    cond.append(op, ca, cb);
    const cherche = el('input', 'dialog-input');
    cherche.type = 'search';
    cherche.placeholder = 'Chercher une valeur';
    cherche.setAttribute('aria-label', 'Chercher une valeur');
    const liste = el('div', 'filtre-valeurs');
    const case_ = (libellé: string, cochée: boolean, changer: (v: boolean) => void, détail = ''): HTMLLabelElement => { const l = el('label', 'filtre-valeur'); const i = el('input'); i.type = 'checkbox'; i.checked = cochée; i.addEventListener('change', () => changer(i.checked)); l.append(i, el('span', '', libellé), el('small', '', détail)); return l; };
    const dessiner = () => {
      const q = cherche.value.toLowerCase();
      const vues = valeurs.filter((v) => v.texte.toLowerCase().includes(q));
      liste.replaceChildren(
        case_(q ? 'Tout ce qui est trouvé' : 'Tout', vues.every((v) => gardées.has(v.texte)), (oui) => { for (const v of vues) if (oui) gardées.add(v.texte); else gardées.delete(v.texte); dessiner(); }),
        ...vues.slice(0, 1000).map((v) => case_(v.texte || '(vide)', gardées.has(v.texte), (oui) => { if (oui) gardées.add(v.texte); else gardées.delete(v.texte); (liste.querySelector('input') as HTMLInputElement).checked = vues.every((w) => gardées.has(w.texte)); }, String(v.nombre))),
      );
      if (vues.length > 1000) liste.append(el('small', '', `${vues.length - 1000} autres valeurs : précise la recherche.`));
    };
    cherche.addEventListener('input', dessiner);
    dessiner();
    const valider = () => {
      const q = cherche.value.toLowerCase();
      // Avec une recherche, seules les valeurs trouvées et cochées restent, comme dans Excel.
      const choisies = valeurs.filter((v) => gardées.has(v.texte) && (!q || v.texte.toLowerCase().includes(q))).map((v) => v.texte);
      fermer();
      const x = { ...(choisies.length < valeurs.length ? { valeurs: choisies } : {}), ...(op.value ? { cond: { op: op.value as ConditionDeFiltre['op'], ...(ca.hidden ? {} : { a: ca.value }), ...(cb.hidden ? {} : { b: cb.value }) } } : {}) };
      appliquer(Object.keys(x).length ? x : null);
    };
    const actions = el('div', 'filtre-actions');
    const ok = el('button', 'btn btn-primary', 'Filtrer');
    ok.type = 'button';
    ok.addEventListener('click', valider);
    const non = el('button', 'btn', 'Annuler');
    non.type = 'button';
    non.addEventListener('click', fermer);
    actions.append(non, ok);
    boîte.append(cond, cherche, liste, actions);
    boîte.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); valider(); } });
    setTimeout(() => cherche.focus());
    return boîte;
  }, { sansClic: true }).toggle();
}

export async function ouvrirDoublons(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (z.r1 === z.r2) { a.notify({ kind: 'info', text: 'Place-toi dans un tableau.' }); return; }
  const titres = aDesTitres(a.c, z);
  const colonnes = Array.from({ length: Math.min(60, z.c2 - z.c1 + 1) }, (_, i) => z.c1 + i);
  const r = await ouvrirFormulaire({
    titre: 'Supprimer les doublons', intro: `Zone ${écrireZone(z)}. Deux lignes sont en double quand les colonnes cochées sont identiques.`, valider: 'Supprimer les doublons',
    champs: [{ id: 'titres', libellé: 'La première ligne contient les titres', type: 'case', valeur: titres }, ...colonnes.map((k): Champ => ({ id: `c${k}`, libellé: nomDeColonne(a, z, k, titres), type: 'case', valeur: true, demi: true }))],
    vérifier: (x) => (colonnes.some((k) => x[`c${k}`]) ? null : 'Coche au moins une colonne.'),
  });
  if (!r) return;
  const n = supprimerDoublons(a.c, z, colonnes.filter((k) => r.valeurs[`c${k}`]), !!r.valeurs.titres);
  if (n) a.changé();
  a.notify({ kind: 'info', text: n ? `${n} ligne${n > 1 ? 's' : ''} en double supprimée${n > 1 ? 's' : ''}.` : 'Aucun doublon.' });
}
export async function ouvrirDécoupage(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const r = await ouvrirFormulaire({
    titre: 'Répartir en colonnes', intro: 'Le texte de chaque cellule se partage dans les colonnes de droite.', valider: 'Répartir',
    champs: [{ id: 's', libellé: 'Séparateur', type: 'choix', valeur: ';', options: [[';', 'Point-virgule'], [',', 'Virgule'], ['\t', 'Tabulation'], [' ', 'Espace'], ['-', 'Tiret'], ['autre', 'Autre…']] }, { id: 'autre', libellé: 'Lequel', type: 'texte', valeur: '|', si: (x) => x.s === 'autre' }],
  });
  if (!r) return;
  const s = r.valeurs.s === 'autre' ? String(r.valeurs.autre) : String(r.valeurs.s);
  if (!s) return;
  const n = découper(a.c, a.grille.range(), s === ' ' ? /\s+/ : s);
  if (n > 1) a.changé();
  else a.notify({ kind: 'info', text: 'Ce séparateur n’apparaît pas dans la sélection.' });
}

// ---------- Graphiques et objets ----------

export function insérerGraphique(a: Atelier, type: GraphiqueDeFeuille['type']): void {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (uneSeule(z) && a.c.valeur(z.r1, z.c1) === null) { a.notify({ kind: 'info', text: 'Sélectionne d’abord les données du graphique, avec leurs titres.' }); return; }
  const g = graphiqueDepuis(a.c, z, type);
  const plusieurs = g.series.length > 1 || type === 'secteurs' || type === 'anneau';
  a.objets.ajouter({ l: 480, h: 290, graphique: { ...g, legende: plusieurs ? 'bas' : 'aucune' } });
}
const séries = (g: GraphiqueDeFeuille): string => g.series.map((s) => [s.nom ?? '', s.valeurs, ...(s.x ? [s.x] : [])].join(' ; ')).join('\n');
function lireSéries(t: string, avant: GraphiqueDeFeuille, feuille: string): GraphiqueDeFeuille['series'] | null {
  const ref = (x: string): string | null => { const r = lireRéférence(x.replace(/^=/, '')); return r && écrireRéférence(r.feuille ?? feuille, r.zone); };
  const lues = t.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => {
    const p = l.split(';').map((x) => x.trim());
    const [nom, valeurs, x] = p.length === 1 ? ['', p[0], undefined] : [p[0], p[1], p[2]];
    const v = ref(valeurs);
    if (!v) return null;
    const n = nom.startsWith('=') ? ref(nom) : null;
    return { ...(nom ? { nom: n ? `=${n}` : nom } : {}), valeurs: v, ...(x && ref(x) ? { x: ref(x)! } : {}), ...(avant.series[i]?.couleur ? { couleur: avant.series[i].couleur } : {}) };
  });
  return lues.length && lues.every(Boolean) ? (lues as GraphiqueDeFeuille['series']) : null;
}
export async function ouvrirGraphique(a: Atelier, o: Objet): Promise<void> {
  const g = o.graphique!;
  const aperçu = el('div', 'graphique-aperçu');
  const nom = a.c.f.nom;
  const lire = (x: Valeurs): GraphiqueDeFeuille | null => {
    const type = x.type as GraphiqueDeFeuille['type'];
    const s = lireSéries(texte(x.series), g, nom);
    if (!s) return null;
    const cat = texte(x.categories) ? lireRéférence(texte(x.categories).replace(/^=/, '')) : null;
    const couleurs = s.map((y, i) => (i < 8 && `t${i}` in x ? { ...y, couleur: x[`t${i}`] ? texte(x[`t${i}`]) : undefined } : y));
    return {
      type, series: couleurs.map((y) => { const { couleur, ...reste } = y; return couleur ? { ...reste, couleur } : reste; }), legende: x.legende as GraphiqueDeFeuille['legende'],
      ...(cat ? { categories: écrireRéférence(cat.feuille ?? nom, cat.zone) } : {}), ...(texte(x.titre) ? { titre: texte(x.titre) } : {}), ...(x.etiquettes ? { etiquettes: true } : {}), ...(texte(x.titreX) ? { titreX: texte(x.titreX) } : {}), ...(texte(x.titreY) ? { titreY: texte(x.titreY) } : {}),
      ...(x.grille ? {} : { sansGrille: true }), ...(nombre(x.min) !== undefined ? { min: nombre(x.min) } : {}), ...(nombre(x.max) !== undefined ? { max: nombre(x.max) } : {}),
    };
  };
  const axes = (x: Valeurs) => !['secteurs', 'anneau', 'radar'].includes(String(x.type));
  const r = await ouvrirFormulaire({
    titre: 'Graphique', largeur: 620, aperçu, valider: 'Appliquer',
    champs: [
      { id: 'type', onglet: 'Apparence', libellé: 'Type', type: 'choix', demi: true, valeur: g.type, options: TYPES_DE_GRAPHIQUE },
      { id: 'legende', onglet: 'Apparence', libellé: 'Légende', type: 'choix', demi: true, valeur: g.legende ?? 'bas', options: [['aucune', 'Aucune'], ['bas', 'En bas'], ['droite', 'À droite'], ['haut', 'En haut']] },
      { id: 'titre', onglet: 'Apparence', libellé: 'Titre', type: 'texte', valeur: g.titre ?? '' },
      { id: 'etiquettes', onglet: 'Apparence', libellé: 'Écrire les valeurs', type: 'case', demi: true, valeur: !!g.etiquettes },
      { id: 'grille', onglet: 'Apparence', libellé: 'Lignes de repère', type: 'case', demi: true, valeur: !g.sansGrille, si: axes },
      { id: 'categories', onglet: 'Données', libellé: 'Libellés de l’axe', type: 'texte', valeur: g.categories ?? '', exemple: 'A2:A10' },
      { id: 'series', onglet: 'Données', libellé: 'Séries', type: 'zone', lignes: 4, valeur: séries(g), aide: 'Une par ligne : nom ; valeurs (et, pour un nuage de points, ; valeurs de X). Le nom peut être une cellule : =B1.' },
      { id: 'titreX', onglet: 'Axes', libellé: 'Titre de l’axe horizontal', type: 'texte', demi: true, valeur: g.titreX ?? '', si: axes },
      { id: 'titreY', onglet: 'Axes', libellé: 'Titre de l’axe vertical', type: 'texte', demi: true, valeur: g.titreY ?? '', si: axes },
      { id: 'min', onglet: 'Axes', libellé: 'Minimum', type: 'nombre', demi: true, valeur: g.min ?? null, si: axes },
      { id: 'max', onglet: 'Axes', libellé: 'Maximum', type: 'nombre', demi: true, valeur: g.max ?? null, si: axes },
      ...g.series.slice(0, 8).map((s, i): Champ => ({ id: `t${i}`, onglet: 'Couleurs', libellé: résoudreGraphique(a.c, g).graphique.séries[i]?.nom ?? `Série ${i + 1}`, type: 'couleur', demi: true, valeur: s.couleur ?? null, aucune: 'Automatique' })),
    ],
    vérifier: (x) => (lire(x) ? null : 'Une série ne se lit pas : écris par exemple « Ventes ; B2:B10 ».'),
    surChangement: (x) => { const n = lire(x); if (n) aperçu.innerHTML = dessinerGraphique(résoudreGraphique(a.c, n).graphique, 520, 250); },
  });
  if (r) { const n = lire(r.valeurs); if (n) a.objets.régler(o.id, { graphique: n }); }
}
export async function ouvrirObjet(a: Atelier, o: Objet): Promise<void> {
  if (o.graphique) return ouvrirGraphique(a, o);
  const image = !!o.image;
  const r = await ouvrirFormulaire({
    titre: image ? 'Image' : 'Zone de texte', valider: 'Appliquer',
    champs: [
      ...(image ? [{ id: 'alt', libellé: 'Description de l’image', type: 'texte', valeur: o.alt ?? '' } as Champ] : [{ id: 'texte', libellé: 'Texte', type: 'zone', lignes: 4, valeur: o.texte ?? '' } as Champ, { id: 'fond', libellé: 'Fond', type: 'couleur', demi: true, valeur: o.fond ?? null, aucune: 'Transparent' } as Champ, { id: 'bord', libellé: 'Contour', type: 'couleur', demi: true, valeur: o.bord ?? null, aucune: 'Aucun' } as Champ]),
      { id: 'l', libellé: 'Largeur', type: 'nombre', demi: true, valeur: o.l, min: 24, max: 4000, unité: 'px' },
      { id: 'h', libellé: 'Hauteur', type: 'nombre', demi: true, valeur: o.h, min: 24, max: 4000, unité: 'px' },
    ],
  });
  if (!r) return;
  const x = r.valeurs;
  a.objets.régler(o.id, { l: nombre(x.l) ?? o.l, h: nombre(x.h) ?? o.h, ...(image ? { alt: texte(x.alt) || undefined } : { texte: String(x.texte ?? ''), fond: texte(x.fond) || undefined, bord: texte(x.bord) || undefined }) });
}

// ---------- Tableau croisé ----------

export async function ouvrirCroisé(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const z = tableau(a);
  if (z.r2 - z.r1 < 1 || z.c2 === z.c1) { a.notify({ kind: 'info', text: 'Place-toi dans un tableau qui a une ligne de titres.' }); return; }
  const colonnes = Array.from({ length: Math.min(100, z.c2 - z.c1 + 1) }, (_, i): [string, string] => [String(i), nomDeColonne(a, z, z.c1 + i, true)]);
  // La première colonne de nombres est sans doute celle à additionner.
  const chiffrée = colonnes.findIndex((_, i) => typeof a.c.valeur(z.r1 + 1, z.c1 + i) === 'number');
  const r = await ouvrirFormulaire({
    titre: 'Tableau croisé', intro: `Résume ${écrireZone(z)} dans une nouvelle feuille.`, valider: 'Créer',
    champs: [
      { id: 'l1', libellé: 'Une ligne par', type: 'choix', demi: true, valeur: '0', options: colonnes }, { id: 'l2', libellé: 'puis par', type: 'choix', demi: true, valeur: '', options: [['', '(rien)'], ...colonnes] },
      { id: 'k', libellé: 'Une colonne par', type: 'choix', valeur: '', options: [['', '(rien)'], ...colonnes] },
      { id: 'f', libellé: 'Calcul', type: 'choix', demi: true, valeur: chiffrée < 0 ? 'nombre' : 'somme', options: [['somme', 'Somme'], ['nombre', 'Nombre'], ['moyenne', 'Moyenne'], ['min', 'Plus petite valeur'], ['max', 'Plus grande valeur']] },
      { id: 'v', libellé: 'de', type: 'choix', demi: true, valeur: String(Math.max(0, chiffrée)), options: colonnes },
    ],
  });
  if (!r) return;
  const x = r.valeurs;
  croiser(a.c, z, { lignes: [Number(x.l1), ...(x.l2 !== '' && x.l2 !== x.l1 ? [Number(x.l2)] : [])], colonnes: x.k === '' ? null : Number(x.k), valeur: Number(x.v), fonction: x.f as FonctionCroisée });
  a.changé();
  a.grille.retrouver();
}

// ---------- Noms, fonctions, valeur cible ----------

const modifierNom = async (a: Atelier, ancien?: { nom: string; ref: string }): Promise<void> => {
  const r = await ouvrirFormulaire({
    titre: ancien ? 'Modifier le nom' : 'Nommer une zone', valider: ancien ? 'Appliquer' : 'Ajouter',
    champs: [{ id: 'nom', libellé: 'Nom', type: 'texte', valeur: ancien?.nom ?? '', exemple: 'Taux_TVA' }, { id: 'ref', libellé: 'Correspond à', type: 'texte', valeur: ancien?.ref ?? écrireRéférence(a.c.f.nom, actuelle(a), true) }],
    vérifier: (x) => { const ref = texte(x.ref); if (!ref) return 'Indique une zone, une valeur ou une formule.'; return a.c.nommer(texte(x.nom), ref, ancien?.nom); },
  });
  if (r) a.changé();
};
export const ajouterNom = (a: Atelier): Promise<void> => (prêt(a) ? modifierNom(a) : Promise.resolve());
export const gérerNoms = (a: Atelier): Promise<void> => ouvrirGestion({
  titre: 'Gestionnaire de noms', vide: 'Un nom remplace une adresse dans les formules : =Prix*Taux_TVA.', lire: () => a.c.noms, écrire: (n) => [n.nom, n.ref], modifier: (n) => modifierNom(a, n),
  supprimer: (n) => { a.c.nommer(n.nom, null); a.changé(); }, ajouter: () => modifierNom(a),
});

export async function ouvrirFonctions(a: Atelier): Promise<void> {
  const fiches = catalogue();
  const boîte = el('div', 'fonctions');
  const cherche = el('input', 'dialog-input');
  cherche.type = 'search';
  cherche.placeholder = 'Chercher : somme, date, arrondi…';
  cherche.setAttribute('aria-label', 'Chercher une fonction');
  const catégorie = el('select', 'dialog-input');
  catégorie.setAttribute('aria-label', 'Catégorie');
  for (const c of ['Toutes', ...new Set(fiches.map((f) => f.catégorie))]) catégorie.append(el('option', '', c));
  const liste = el('div', 'fonctions-liste');
  liste.setAttribute('role', 'listbox');
  const aide = el('div', 'fonctions-aide');
  let choisie = '';
  const plat = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const montrer = (nom: string) => {
    choisie = nom;
    for (const b of liste.children) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.nom === nom));
    const f = fiches.find((x) => x.nom === nom);
    aide.replaceChildren(...(f ? [el('strong', '', `${f.nom}(${f.arguments})`), el('p', '', f.aide)] : []));
  };
  const dessiner = () => {
    const q = plat(cherche.value.trim());
    const vues = fiches.filter((f) => (catégorie.value === 'Toutes' || f.catégorie === catégorie.value) && (plat(f.nom).includes(q) || plat(f.aide).includes(q))).sort((x, y) => Number(!plat(x.nom).startsWith(q)) - Number(!plat(y.nom).startsWith(q)));
    liste.replaceChildren(...vues.map((f) => { const b = el('button', 'fonction', f.nom); b.type = 'button'; b.dataset.nom = f.nom; b.setAttribute('role', 'option'); b.addEventListener('click', () => montrer(f.nom)); b.addEventListener('dblclick', () => { montrer(f.nom); boîte.closest('form')?.requestSubmit(); }); return b; }));
    montrer(vues[0]?.nom ?? '');
  };
  cherche.addEventListener('input', dessiner);
  catégorie.addEventListener('change', dessiner);
  dessiner();
  const haut = el('div', 'fonctions-haut');
  haut.append(cherche, catégorie);
  boîte.append(haut, liste, aide);
  setTimeout(() => cherche.focus());
  const r = await ouvrirFormulaire({ titre: 'Insérer une fonction', largeur: 560, champs: [{ id: 'f', libellé: '', type: 'libre', element: boîte }], valider: 'Insérer', vérifier: () => (choisie ? null : 'Choisis une fonction.') });
  if (r) a.saisie.insérerFonction(choisie);
}

/** Cherche la valeur d'une cellule qui donne le résultat voulu dans une autre. */
export async function ouvrirValeurCible(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const cellule = (t: unknown) => { const r = lireRéférence(texte(t)); return r && !r.feuille && uneSeule(r.zone) ? { r: r.zone.r1, c: r.zone.c1 } : null; };
  const r = await ouvrirFormulaire({
    titre: 'Valeur cible', intro: 'Trouve ce qu’il faut écrire dans une cellule pour qu’une formule donne le résultat voulu.', valider: 'Chercher',
    champs: [{ id: 'f', libellé: 'La formule de', type: 'texte', valeur: écrireZone(actuelle(a)).split(':')[0], demi: true }, { id: 'v', libellé: 'doit donner', type: 'nombre', valeur: 0, pas: 0.01, demi: true }, { id: 'x', libellé: 'en changeant', type: 'texte', valeur: '', exemple: 'B2' }],
    vérifier: (x) => { const [f, y] = [cellule(x.f), cellule(x.x)]; if (!f || !y) return 'Écris une adresse de cellule, comme B2.'; const t = a.c.contenu(f.r, f.c); return typeof t !== 'string' || !estFormule(t) ? 'La première cellule doit contenir une formule.' : typeof a.c.contenu(y.r, y.c) === 'string' ? 'La cellule à changer doit contenir un nombre.' : null; },
  });
  if (!r) return;
  const [f, y, cible] = [cellule(r.valeurs.f)!, cellule(r.valeurs.x)!, nombre(r.valeurs.v) ?? 0];
  const essai = (v: number): number => { a.c.poser(y.r, y.c, v); const s = a.c.valeur(f.r, f.c); return typeof s === 'number' ? s - cible : NaN; };
  const départ = Number(a.c.valeur(y.r, y.c) ?? 0) || 0;
  let [x0, x1] = [départ, départ ? départ * 1.01 : 1];
  let [y0, y1] = [essai(x0), essai(x1)];
  let trouvé = Math.abs(y0) < 1e-9 ? x0 : null;
  for (let n = 0; trouvé === null && n < 100 && Number.isFinite(y1); n++) {
    if (Math.abs(y1) <= 1e-9 * Math.max(1, Math.abs(cible))) { trouvé = x1; break; }
    if (y1 === y0) break;
    const x2 = x1 - (y1 * (x1 - x0)) / (y1 - y0);
    [x0, y0, x1] = [x1, y1, x2];
    y1 = essai(x1);
  }
  if (trouvé === null && Number.isFinite(y1) && Math.abs(y1) < 1e-6 * Math.max(1, Math.abs(cible))) trouvé = x1;
  if (trouvé === null) { a.c.abandonner(); a.rafraîchir(); a.notify({ kind: 'info', text: 'Aucune valeur trouvée.' }); return; }
  a.c.poser(y.r, y.c, Number(trouvé.toPrecision(12)));
  a.changé();
  a.notify({ kind: 'info', text: `Trouvé : ${a.c.texte(y.r, y.c)}. Ctrl+Z pour revenir.` });
}

// ---------- Mise en page ----------

export const impressionDe = (a: Atelier): Impression => a.c.f.impression ?? impressionParDéfaut();
export function réglerImpression(a: Atelier, patch: Partial<Impression>): void {
  a.c.changer({ impression: { ...impressionDe(a), ...patch } });
  a.changé();
}
export async function ouvrirMiseEnPage(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const i = impressionDe(a);
  const marge = (id: 'haut' | 'bas' | 'gauche' | 'droite', libellé: string): Champ => ({ id: `m_${id}`, onglet: 'Page', libellé, type: 'nombre', demi: true, valeur: i.marges[id], min: 0, max: 100, unité: 'mm' });
  const bande = (id: 'entete' | 'pied', nom: string): Champ[] => (['gauche', 'centre', 'droite'] as const).map((c): Champ => ({ id: `${id}_${c}`, onglet: 'En-tête et pied', libellé: `${nom}, ${c === 'centre' ? 'au centre' : `à ${c}`}`, type: 'texte', valeur: i[id][c], suggestions: [...CHAMPS.map(([x]) => x), 'Page {page} sur {pages}', '{feuille}'] }));
  const zoneOk = (t: unknown) => !texte(t) || !!lireZone(texte(t).toUpperCase());
  const r = await ouvrirFormulaire({
    titre: 'Mise en page', largeur: 560, valider: 'Appliquer',
    champs: [
      { id: 'papier', onglet: 'Page', libellé: 'Papier', type: 'choix', demi: true, valeur: i.papier, options: PAPIERS.map((p): [string, string] => [p.id, p.nom]) },
      { id: 'sens', onglet: 'Page', libellé: 'Orientation', type: 'choix', demi: true, valeur: i.paysage ? 'paysage' : 'portrait', options: [['portrait', 'Portrait'], ['paysage', 'Paysage']] },
      { id: 'ajuster', onglet: 'Page', libellé: 'Mise à l’échelle', type: 'choix', demi: true, valeur: i.ajuster ?? 'non', options: [['largeur', 'Toutes les colonnes sur une page'], ['page', 'Toute la feuille sur une page'], ['non', 'Choisir l’échelle']] },
      { id: 'echelle', onglet: 'Page', libellé: 'Échelle', type: 'nombre', demi: true, valeur: i.echelle, min: 10, max: 400, unité: '%', si: (x) => x.ajuster === 'non' },
      marge('haut', 'Marge du haut'), marge('bas', 'Marge du bas'), marge('gauche', 'Marge de gauche'), marge('droite', 'Marge de droite'),
      { id: 'centrer', onglet: 'Page', libellé: 'Centrer dans la largeur', type: 'case', valeur: i.centrer },
      ...bande('entete', 'En-tête'), ...bande('pied', 'Pied'),
      { id: 'zone', onglet: 'Feuille', libellé: 'Zone à imprimer', type: 'texte', valeur: i.zone ?? '', exemple: 'Vide : tout. Sinon A1:F40' },
      { id: 'repeter', onglet: 'Feuille', libellé: 'Lignes répétées en haut de chaque page', type: 'texte', valeur: i.repeter ?? '', exemple: '1:1' },
      { id: 'quadrillage', onglet: 'Feuille', libellé: 'Imprimer le quadrillage', type: 'case', valeur: i.quadrillage },
      { id: 'entetes', onglet: 'Feuille', libellé: 'Imprimer les lettres et les numéros', type: 'case', valeur: i.entetes },
    ],
    vérifier: (x) => (!zoneOk(x.zone) ? 'La zone à imprimer ne se lit pas.' : !zoneOk(x.repeter) ? 'Les lignes à répéter ne se lisent pas : écris par exemple 1:2.' : null),
  });
  if (!r) return;
  const x = r.valeurs;
  const lire = (id: 'entete' | 'pied') => ({ gauche: String(x[`${id}_gauche`] ?? ''), centre: String(x[`${id}_centre`] ?? ''), droite: String(x[`${id}_droite`] ?? '') });
  réglerImpression(a, {
    papier: String(x.papier), paysage: x.sens === 'paysage', ajuster: x.ajuster === 'non' ? null : (x.ajuster as 'largeur' | 'page'), echelle: nombre(x.echelle) ?? 100, centrer: !!x.centrer, quadrillage: !!x.quadrillage, entetes: !!x.entetes,
    marges: { haut: nombre(x.m_haut) ?? 0, bas: nombre(x.m_bas) ?? 0, gauche: nombre(x.m_gauche) ?? 0, droite: nombre(x.m_droite) ?? 0 }, entete: lire('entete'), pied: lire('pied'),
    zone: texte(x.zone).toUpperCase() || undefined, repeter: texte(x.repeter).toUpperCase() || undefined,
  });
}
// ---------- Collage spécial, liens, notes ----------

export async function ouvrirCollageSpécial(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  if (!a.presse.plein) { a.notify({ kind: 'info', text: 'Copie d’abord des cellules.' }); return; }
  const r = await ouvrirFormulaire({
    titre: 'Collage spécial', valider: 'Coller',
    champs: [
      { id: 'quoi', libellé: 'Coller', type: 'radio', valeur: 'tout', options: [['tout', 'Tout'], ['valeurs', 'Les valeurs'], ['formules', 'Les formules'], ['formats', 'La mise en forme'], ['valeursformats', 'Les valeurs et la mise en forme'], ['sansbordures', 'Tout sauf les bordures'], ['largeurs', 'Les largeurs de colonnes'], ['notes', 'Les notes'], ['liaison', 'Un lien vers les cellules copiées']] },
      { id: 'op', libellé: 'Calcul avec ce qui est déjà là', type: 'choix', valeur: '', options: [['', 'Aucun'], ['+', 'Ajouter'], ['-', 'Soustraire'], ['*', 'Multiplier'], ['/', 'Diviser']] },
      { id: 'transposer', libellé: 'Échanger lignes et colonnes', type: 'case', valeur: false, demi: true }, { id: 'vides', libellé: 'Ignorer les cellules vides', type: 'case', valeur: false, demi: true },
    ],
  });
  if (!r) return;
  const x = r.valeurs;
  a.presse.coller({ quoi: x.quoi as OptionsDeCollage['quoi'], ...(x.op ? { operation: x.op as OptionsDeCollage['operation'] } : {}), transposer: !!x.transposer, ignorerVides: !!x.vides });
}
export async function ouvrirLienDeCellule(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const { r, c } = a.grille.active;
  const actuel = a.c.f.liens.get(clé(r, c));
  const x = await ouvrirFormulaire({
    titre: 'Lien', valider: 'Appliquer', ...(actuel ? { autre: 'Retirer le lien' } : {}),
    champs: [{ id: 't', libellé: 'Texte', type: 'texte', valeur: a.c.texte(r, c) }, { id: 'l', libellé: 'Adresse', type: 'texte', valeur: actuel ?? '', exemple: 'https://… ou une adresse e-mail' }],
    vérifier: (v) => (texte(v.l) ? null : 'Indique une adresse.'),
  });
  if (!x) return;
  if (x.bouton === 'autre') a.c.lier(r, c, null);
  else {
    let l = texte(x.valeurs.l);
    if (/^[^\s@/]+@[^\s@/]+\.\w+$/.test(l)) l = `mailto:${l}`;
    else if (!/^[a-z]+:|^#/i.test(l)) l = `https://${l}`;
    if (!/^(https?|mailto|tel):|^#/i.test(l)) { a.notify({ kind: 'error', text: 'Seules les adresses web, e-mail et téléphone sont permises.' }); return; }
    const t = texte(x.valeurs.t);
    if (t !== a.c.texte(r, c) || !t) a.c.saisir(r, c, t || l.replace(/^mailto:/, ''));
    a.c.lier(r, c, l);
    a.c.styler([{ r1: r, c1: c, r2: r, c2: c }], { c: '#0563c1', u: 'simple' });
  }
  a.changé();
}
export async function ouvrirNoteDeCellule(a: Atelier): Promise<void> {
  if (!prêt(a)) return;
  const { r, c } = a.grille.active;
  const n = a.c.f.notes.get(clé(r, c));
  const x = await ouvrirFormulaire({ titre: `Note de ${colName(c)}${r + 1}`, valider: 'Enregistrer', ...(n ? { autre: 'Supprimer la note' } : {}), champs: [{ id: 't', libellé: 'Note', type: 'zone', lignes: 4, valeur: n?.texte ?? '' }] });
  if (!x) return;
  const t = texte(x.valeurs.t);
  a.c.noter(r, c, x.bouton === 'autre' || !t ? null : { auteur: n?.auteur ?? préférences().auteur, texte: t });
  a.changé();
}
/** Toutes les notes de la feuille, pour passer de l'une à l'autre. */
export function noteSuivante(a: Atelier, sens: 1 | -1): void {
  const toutes = [...a.c.f.notes.keys()].sort((x, y) => x - y);
  if (!toutes.length) { a.notify({ kind: 'info', text: 'Cette feuille n’a pas de note.' }); return; }
  const ici = clé(a.grille.active.r, a.grille.active.c);
  const k = sens > 0 ? (toutes.find((x) => x > ici) ?? toutes[0]) : ([...toutes].reverse().find((x) => x < ici) ?? toutes[toutes.length - 1]);
  const largeur = clé(1, 0);
  a.grille.select({ r: Math.floor(k / largeur), c: k % largeur });
}
/** « B:D », « 3 »… tapé dans la zone Nom. */
export function lireAdresse(a: Atelier, t: string): { feuille: number; zones: Range[] } | null {
  const nommé = a.c.noms.find((n) => n.nom.toLowerCase() === t.toLowerCase());
  const morceaux = (nommé?.ref ?? t).split(/[;\s]+(?![^']*'!)/).filter(Boolean);
  let feuille = a.c.active;
  const zones: Range[] = [];
  for (const m of nommé ? [nommé.ref] : morceaux) {
    const r = lireRéférence(m);
    if (!r) return null;
    if (r.feuille) { const i = a.c.feuilles.findIndex((f: Feuille) => f.nom.toLowerCase() === r.feuille!.toLowerCase()); if (i < 0) return null; feuille = i; }
    zones.push(r.zone);
  }
  return zones.length ? { feuille, zones } : null;
}
