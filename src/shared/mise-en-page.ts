import { Extension } from '@tiptap/core';
import { Document } from '@tiptap/extension-document';
import { nomDAncre } from './renvois';

/** Ce qui s'écrit à gauche, au centre et à droite d'un en-tête ou d'un pied de page ; les champs sont entre accolades. */
export interface Bande { gauche: string; centre: string; droite: string }

/** La page d'un document : dimensions en millimètres, telles qu'on la voit (une page en paysage est plus large que haute). */
export interface MiseEnPage {
  largeur: number;
  hauteur: number;
  marges: { haut: number; droite: number; bas: number; gauche: number };
  entete: Bande;
  pied: Bande;
  /** Ni en-tête ni pied sur la première page. */
  premiereDifferente: boolean;
  premierNumero: number;
  /** Texte pâle en travers de chaque page ; vide s'il n'y en a pas. */
  filigrane: string;
  /** Couleur de la page ; null pour du blanc. */
  fond: string | null;
  /** Un trait autour de chaque page. */
  bordure: boolean;
}

export const PAPIERS: { id: string; nom: string; largeur: number; hauteur: number }[] = [
  { id: 'a4', nom: 'A4 (21 × 29,7 cm)', largeur: 210, hauteur: 297 },
  { id: 'a3', nom: 'A3 (29,7 × 42 cm)', largeur: 297, hauteur: 420 },
  { id: 'a5', nom: 'A5 (14,8 × 21 cm)', largeur: 148, hauteur: 210 },
  { id: 'b5', nom: 'B5 (17,6 × 25 cm)', largeur: 176, hauteur: 250 },
  { id: 'lettre', nom: 'Lettre US (21,6 × 27,9 cm)', largeur: 215.9, hauteur: 279.4 },
  { id: 'legal', nom: 'Légal US (21,6 × 35,6 cm)', largeur: 215.9, hauteur: 355.6 },
  { id: 'enveloppe', nom: 'Enveloppe DL (22 × 11 cm)', largeur: 220, hauteur: 110 },
];
export const MARGES: { id: string; nom: string; marges: MiseEnPage['marges'] }[] = [
  { id: 'normales', nom: 'Normales (2,5 cm)', marges: { haut: 25, droite: 25, bas: 25, gauche: 25 } },
  { id: 'etroites', nom: 'Étroites (1,3 cm)', marges: { haut: 13, droite: 13, bas: 13, gauche: 13 } },
  { id: 'moyennes', nom: 'Moyennes (2,5 et 1,9 cm)', marges: { haut: 25, droite: 19, bas: 25, gauche: 19 } },
  { id: 'larges', nom: 'Larges (2,5 et 5 cm)', marges: { haut: 25, droite: 50, bas: 25, gauche: 50 } },
];

export const bandeVide = (): Bande => ({ gauche: '', centre: '', droite: '' });
export const pageParDéfaut = (): MiseEnPage => ({ largeur: 210, hauteur: 297, marges: { haut: 25, droite: 25, bas: 25, gauche: 25 }, entete: bandeVide(), pied: bandeVide(), premiereDifferente: false, premierNumero: 1, filigrane: '', fond: null, bordure: false });

export const estVide = (b: Bande): boolean => !b.gauche && !b.centre && !b.droite;
export const COULEUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i;

const nombre = (v: unknown, min: number, max: number, défaut: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v * 10) / 10)) : défaut);
const texte = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** Une mise en page sûre et complète à partir de données lues dans un fichier : bornée, sans champ manquant. */
export function nettoyerPage(brut: unknown): MiseEnPage {
  const d = pageParDéfaut();
  if (!brut || typeof brut !== 'object') return d;
  const p = brut as Partial<MiseEnPage>;
  const largeur = nombre(p.largeur, 50, 1200, d.largeur);
  const hauteur = nombre(p.hauteur, 50, 1200, d.hauteur);
  const marge = (côté: keyof MiseEnPage['marges'], taille: number) => nombre(p.marges?.[côté], 0, taille * 0.45, Math.min(25, taille * 0.2));
  const bande = (b: Partial<Bande> | undefined): Bande => ({ gauche: texte(b?.gauche), centre: texte(b?.centre), droite: texte(b?.droite) });
  return {
    largeur, hauteur,
    marges: { haut: marge('haut', hauteur), droite: marge('droite', largeur), bas: marge('bas', hauteur), gauche: marge('gauche', largeur) },
    entete: bande(p.entete), pied: bande(p.pied),
    premiereDifferente: p.premiereDifferente === true,
    premierNumero: Math.round(nombre(p.premierNumero, 0, 100000, 1)),
    filigrane: texte(p.filigrane, 60),
    fond: typeof p.fond === 'string' && COULEUR.test(p.fond) ? p.fond : null,
    bordure: p.bordure === true,
  };
}

/** Les champs qu'on peut écrire dans un en-tête ou un pied de page. */
export const CHAMPS: [string, string][] = [['{page}', 'Numéro de page'], ['{pages}', 'Nombre de pages'], ['{titre}', 'Nom du document'], ['{date}', 'Date du jour'], ['{heure}', 'Heure']];

export function remplirChamps(texte: string, v: { page: number; pages: number; titre: string }): string {
  if (!texte.includes('{')) return texte;
  const maintenant = new Date();
  const valeurs: Record<string, string> = { page: String(v.page), pages: String(v.pages), titre: v.titre, date: maintenant.toLocaleDateString('fr-FR'), heure: maintenant.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) };
  return texte.replace(/\{(page|pages|titre|date|heure)\}/g, (_, nom: string) => valeurs[nom]);
}

/** Un commentaire et ses réponses ; le passage commenté porte une marque avec le même identifiant. */
export interface Commentaire { auteur: string; date: string; texte: string; resolu?: boolean; reponses?: { auteur: string; date: string; texte: string }[] }

export function nettoyerCommentaires(brut: unknown): Record<string, Commentaire> {
  const sortie: Record<string, Commentaire> = {};
  if (!brut || typeof brut !== 'object') return sortie;
  for (const [id, c] of Object.entries(brut as Record<string, Partial<Commentaire>>).slice(0, 5000)) {
    if (!/^[\w-]{1,64}$/.test(id) || !c || typeof c !== 'object') continue;
    const un = (x: { auteur?: unknown; date?: unknown; texte?: unknown }) => ({ auteur: texte(x.auteur, 100), date: texte(x.date, 40), texte: texte(x.texte, 10_000) });
    sortie[id] = { ...un(c), ...(c.resolu === true ? { resolu: true } : {}), ...(Array.isArray(c.reponses) && c.reponses.length ? { reponses: c.reponses.slice(0, 500).map(un) } : {}) };
  }
  return sortie;
}

/** Le document lui-même porte sa mise en page, ses styles, ses commentaires et l'état du suivi des modifications. */
export const DocumentTexte = Document.extend({
  addAttributes() {
    return { page: { default: null, rendered: false }, styles: { default: null, rendered: false }, commentaires: { default: null, rendered: false }, suivi: { default: false, rendered: false }, sources: { default: null, rendered: false } };
  },
});

// ---------- Réglages de paragraphe ----------

export const MM_PAR_PX = 25.4 / 96;
const UNITÉS: Record<string, number> = { px: MM_PAR_PX, pt: 25.4 / 72, mm: 1, cm: 10, in: 25.4, em: 4.2, rem: 4.2 };
/** « 1.5cm » → 15 (millimètres) ; null si ce n'est pas une longueur. */
export function enMm(css: string): number | null {
  const m = /^(-?[\d.]+)(px|pt|mm|cm|in|em|rem)$/.exec(css.trim());
  return m ? Math.round(Number(m[1]) * UNITÉS[m[2]] * 10) / 10 : null;
}
const mm = (css: string): number | null => enMm(css) || null;
const pt = (css: string): number | null => {
  const v = enMm(css);
  return v === null || v < 0 ? null : Math.round(((v * 72) / 25.4) * 10) / 10;
};

export interface AttributsDeParagraphe {
  /** Le style nommé (« titre », « soustitre », ou un style créé par l'utilisateur) ; null pour le style de base. */
  style?: string | null;
  /** Le repère auquel mènent les liens « #nom ». */
  ancre?: string | null;
  /** Retraits en millimètres ; `premiere` peut être négatif (retrait suspendu). */
  retrait?: number | null;
  retraitDroit?: number | null;
  premiere?: number | null;
  /** Espaces en points. */
  avant?: number | null;
  apres?: number | null;
  fond?: string | null;
  bordure?: string | null;
}

export const BORDURES: Record<string, string> = { cadre: 'border:1px solid #555;padding:3pt 5pt', bas: 'border-bottom:1px solid #555;padding-bottom:1pt', haut: 'border-top:1px solid #555;padding-top:1pt', gauche: 'border-left:3px solid #555;padding-left:6pt' };

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    paragraphe: {
      /** Règle les attributs des paragraphes et titres sélectionnés (null remet la valeur du style). */
      setParagraphe: (attrs: AttributsDeParagraphe) => ReturnType;
      /** Décale les paragraphes sélectionnés d'un cran (12,5 mm) vers la droite ou la gauche. */
      décaler: (sens: 1 | -1) => ReturnType;
    };
  }
}

const TYPES = ['paragraph', 'heading'];

export const RéglagesDeParagraphe = Extension.create({
  name: 'reglagesDeParagraphe',
  addGlobalAttributes() {
    const css = (nom: string, propriété: string, unité: string, lire: (v: string) => number | null, clé: 'marginLeft' | 'marginRight' | 'textIndent' | 'marginTop' | 'marginBottom') => ({
      [nom]: {
        default: null,
        parseHTML: (e: HTMLElement) => (e.style[clé] ? lire(e.style[clé]) : null),
        renderHTML: (a: Record<string, unknown>) => (typeof a[nom] === 'number' ? { style: `${propriété}: ${a[nom]}${unité}` } : {}),
      },
    });
    return [
      {
        types: TYPES,
        attributes: {
          style: {
            default: null,
            parseHTML: (e: HTMLElement) => e.dataset.style ?? null,
            renderHTML: (a: Record<string, unknown>) => (a.style ? { 'data-style': a.style } : {}),
          },
          ancre: {
            default: null,
            keepOnSplit: false,
            parseHTML: (e: HTMLElement) => nomDAncre(e.dataset.ancre) ?? nomDAncre(e.id),
            renderHTML: (a: Record<string, unknown>) => (a.ancre ? { 'data-ancre': a.ancre } : {}),
          },
          ...css('retrait', 'margin-left', 'mm', mm, 'marginLeft'),
          ...css('retraitDroit', 'margin-right', 'mm', mm, 'marginRight'),
          ...css('premiere', 'text-indent', 'mm', mm, 'textIndent'),
          ...css('avant', 'margin-top', 'pt', pt, 'marginTop'),
          ...css('apres', 'margin-bottom', 'pt', pt, 'marginBottom'),
          fond: {
            default: null,
            parseHTML: (e: HTMLElement) => (COULEUR.test(e.style.backgroundColor) ? e.style.backgroundColor : null),
            renderHTML: (a: Record<string, unknown>) => (a.fond && COULEUR.test(String(a.fond)) ? { style: `background-color: ${a.fond}` } : {}),
          },
          bordure: {
            default: null,
            parseHTML: (e: HTMLElement) => (e.dataset.bordure && Object.hasOwn(BORDURES, e.dataset.bordure) ? e.dataset.bordure : null),
            renderHTML: (a: Record<string, unknown>) => (a.bordure && Object.hasOwn(BORDURES, String(a.bordure)) ? { 'data-bordure': a.bordure, style: BORDURES[String(a.bordure)] } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setParagraphe:
        (attrs) =>
        ({ commands }) =>
          TYPES.map((t) => commands.updateAttributes(t, attrs)).some(Boolean),
      décaler:
        (sens) =>
        ({ tr, state, dispatch }) => {
          const { from, to } = state.selection;
          let changé = false;
          state.doc.nodesBetween(from, to, (n, pos) => {
            if (!TYPES.includes(n.type.name)) return;
            const retrait = Math.max(0, Math.round((Number(n.attrs.retrait ?? 0) / 12.5 + sens) * 12.5 * 10) / 10) || null;
            if (retrait === (n.attrs.retrait ?? null)) return;
            if (dispatch) tr.setNodeAttribute(pos, 'retrait', retrait);
            changé = true;
          });
          return changé;
        },
    };
  },
});
