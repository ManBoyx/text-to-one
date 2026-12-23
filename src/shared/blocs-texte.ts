import { Plugin, PluginKey } from '@tiptap/pm/state';
import { dessinerForme, nettoyerForme } from './formes-texte';
import { dessinerGraphique, nettoyerGraphique } from './graphiques';
import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';
import { Image } from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableView } from '@tiptap/extension-table';
import { TextStyle } from '@tiptap/extension-text-style';
import { Underline } from '@tiptap/extension-underline';
import { TextSelection } from '@tiptap/pm/state';
import { COULEUR } from './mise-en-page';

const parmi = (liste: readonly string[], v: unknown): string | null => (typeof v === 'string' && liste.includes(v) ? v : null);
const couleur = (v: unknown): string | null => (typeof v === 'string' && COULEUR.test(v) ? v : null);

// ---------- Texte ----------

export const CASSES = ['majuscules', 'petites-capitales'] as const;
export const SOULIGNEMENTS = ['double', 'dotted', 'dashed', 'wavy'] as const;

/** Deux effets de caractères en plus de la police, de la taille et de la couleur : la casse affichée et l'espacement. */
export const EffetsDeTexte = Extension.create({
  name: 'effetsDeTexte',
  addExtensions: () => [TextStyle],
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          casse: {
            default: null,
            parseHTML: (e: HTMLElement) => (e.style.textTransform === 'uppercase' ? 'majuscules' : e.style.fontVariant.includes('small-caps') || e.style.fontVariantCaps === 'small-caps' ? 'petites-capitales' : null),
            renderHTML: (a: Record<string, unknown>) => (a.casse === 'majuscules' ? { style: 'text-transform: uppercase' } : a.casse === 'petites-capitales' ? { style: 'font-variant-caps: small-caps' } : {}),
          },
          espacement: {
            default: null,
            parseHTML: (e: HTMLElement) => {
              const m = /^(-?[\d.]+)(pt|px)$/.exec(e.style.letterSpacing);
              return m ? Math.round(Number(m[1]) * (m[2] === 'px' ? 0.75 : 1) * 10) / 10 || null : null;
            },
            renderHTML: (a: Record<string, unknown>) => (typeof a.espacement === 'number' ? { style: `letter-spacing: ${a.espacement}pt` } : {}),
          },
        },
      },
    ];
  },
});

export const Souligné = Underline.extend({
  addAttributes() {
    return {
      forme: {
        default: null,
        parseHTML: (e: HTMLElement) => parmi(SOULIGNEMENTS, e.style.textDecorationStyle),
        renderHTML: (a) => (a.forme ? { style: `text-decoration-style: ${a.forme}` } : {}),
      },
    };
  },
});

// ---------- Relecture ----------

/** Le passage auquel se rapporte un commentaire ; le commentaire lui-même est rangé dans les attributs du document. */
export const MarqueCommentaire = Mark.create({
  name: 'commentaire',
  inclusive: false,
  excludes: '', // plusieurs commentaires peuvent porter sur le même passage
  addAttributes: () => ({ id: { default: null, parseHTML: (e: HTMLElement) => e.dataset.commentaire ?? null, renderHTML: (a: Record<string, unknown>) => ({ 'data-commentaire': a.id }) } }),
  parseHTML: () => [{ tag: 'span[data-commentaire]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { class: 'commentaire' }), 0],
});

const attributsDeRévision = () => ({
  auteur: { default: '', parseHTML: (e: HTMLElement) => (e.dataset.auteur ?? '').slice(0, 100), renderHTML: (a: Record<string, unknown>) => ({ 'data-auteur': a.auteur }) },
  date: { default: '', parseHTML: (e: HTMLElement) => (e.dataset.date ?? '').slice(0, 40), renderHTML: (a: Record<string, unknown>) => ({ 'data-date': a.date }) },
});
/** Du texte ajouté pendant le suivi des modifications. */
export const Insertion = Mark.create({ name: 'insertion', excludes: 'insertion', inclusive: false, addAttributes: attributsDeRévision, parseHTML: () => [{ tag: 'ins[data-date]' }], renderHTML: ({ HTMLAttributes }) => ['ins', HTMLAttributes, 0] });
/** Du texte retiré pendant le suivi des modifications : il reste dans le document jusqu'à ce qu'on accepte. */
export const Suppression = Mark.create({ name: 'suppression', excludes: 'suppression', inclusive: false, addAttributes: attributsDeRévision, parseHTML: () => [{ tag: 'del[data-date]' }], renderHTML: ({ HTMLAttributes }) => ['del', HTMLAttributes, 0] });

// ---------- Notes et sommaire ----------

export const NOTE_MAX = 5000;

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blocsTexte: {
      insérerNote: (texte: string) => ReturnType;
      /** Le sommaire des titres, ou la liste des légendes d'un genre (« Figure », « Tableau »). */
      insérerSommaire: (attrs?: { titre?: string; genre?: string }) => ReturnType;
      insérerZone: () => ReturnType;
      /** Met les blocs sélectionnés en colonnes ; 1 les remet sur toute la largeur. */
      mettreEnColonnes: (nombre: number) => ReturnType;
    };
  }
}

/** Un appel de note de bas de page. Le numéro est calculé à l'affichage, d'après la place dans le document. */
export const Note = Node.create({
  name: 'note',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ texte: { default: '', parseHTML: (e: HTMLElement) => (e.dataset.note ?? '').slice(0, NOTE_MAX), renderHTML: (a: Record<string, unknown>) => ({ 'data-note': a.texte }) } }),
  parseHTML: () => [{ tag: 'sup[data-note]', priority: 60 }],
  renderHTML: ({ node, HTMLAttributes }) => ['sup', mergeAttributes(HTMLAttributes, { class: 'note', title: String(node.attrs.texte) })],
  addCommands() {
    return { insérerNote: (texte) => ({ commands }) => commands.insertContent({ type: this.name, attrs: { texte: texte.slice(0, NOTE_MAX) } }) };
  },
});

/** Un sommaire qui se met à jour tout seul : l'éditeur le dessine d'après les titres, les exports l'écrivent en clair. */
export const Sommaire = Node.create({
  name: 'sommaire',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({
    titre: { default: 'Sommaire', parseHTML: (e: HTMLElement) => (e.dataset.titre ?? '').slice(0, 200), renderHTML: (a: Record<string, unknown>) => ({ 'data-titre': a.titre }) },
    niveaux: { default: 3, parseHTML: (e: HTMLElement) => Math.min(6, Math.max(1, Number(e.dataset.niveaux) || 3)), renderHTML: (a: Record<string, unknown>) => ({ 'data-niveaux': a.niveaux }) },
    genre: { default: null, parseHTML: (e: HTMLElement) => (e.dataset.genre ?? '').slice(0, 40) || null, renderHTML: (a: Record<string, unknown>) => (a.genre ? { 'data-genre': a.genre } : {}) },
  }),
  parseHTML: () => [{ tag: 'nav[data-sommaire]' }],
  renderHTML: ({ HTMLAttributes }) => ['nav', mergeAttributes(HTMLAttributes, { 'data-sommaire': '' })],
  addCommands() {
    return {
      insérerSommaire:
        (attrs = {}) =>
        ({ chain }) =>
          chain()
            .insertContent({ type: this.name, attrs })
            .command(({ tr }) => {
              tr.setSelection(TextSelection.near(tr.doc.resolve(tr.selection.to), 1)); // on continue d'écrire après, sans risquer de l'effacer
              return true;
            })
            .run(),
    };
  },
});

// ---------- Zones et colonnes ----------

export const HABILLAGES = ['gauche', 'droite', 'centre'] as const;

/** Un encadré qui contient du texte : posé dans la page, ou à gauche ou à droite avec le texte autour. */
export const ZoneDeTexte = Node.create({
  name: 'zoneTexte',
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  draggable: true,
  addAttributes: () => ({
    habillage: { default: null, parseHTML: (e: HTMLElement) => parmi(HABILLAGES, e.dataset.habillage), renderHTML: (a: Record<string, unknown>) => (a.habillage ? { 'data-habillage': a.habillage } : {}) },
    /** Largeur en pour cent de la page. */
    largeur: { default: null, parseHTML: (e: HTMLElement) => Math.min(100, Math.max(10, parseFloat(e.style.width))) || null, renderHTML: (a: Record<string, unknown>) => (a.largeur ? { style: `width: ${a.largeur}%` } : {}) },
    fond: { default: null, parseHTML: (e: HTMLElement) => couleur(e.style.backgroundColor), renderHTML: (a: Record<string, unknown>) => (couleur(a.fond) ? { style: `background-color: ${a.fond}` } : {}) },
    bordure: { default: '#555555', parseHTML: (e: HTMLElement) => couleur(e.style.borderColor), renderHTML: (a: Record<string, unknown>) => ({ style: couleur(a.bordure) ? `border: 1px solid ${a.bordure}` : 'border: 0' }) },
  }),
  parseHTML: () => [{ tag: 'div[data-zone]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-zone': '', class: 'zone-texte' }), 0],
  addCommands() {
    return { insérerZone: () => ({ commands }) => commands.insertContent({ type: this.name, attrs: { largeur: 50, habillage: 'droite' }, content: [{ type: 'paragraph' }] }) };
  },
});

/** Des blocs en deux ou trois colonnes, comme dans un journal. */
export const Colonnes = Node.create({
  name: 'colonnes',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({
    nombre: { default: 2, parseHTML: (e: HTMLElement) => Math.min(4, Math.max(2, Number(e.dataset.colonnes) || 2)), renderHTML: (a: Record<string, unknown>) => ({ 'data-colonnes': a.nombre, style: `column-count: ${a.nombre}; column-gap: 8mm` }) },
    filet: { default: false, parseHTML: (e: HTMLElement) => e.dataset.filet === '1', renderHTML: (a: Record<string, unknown>) => (a.filet ? { 'data-filet': '1', style: 'column-rule: 1px solid #999' } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-colonnes]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { class: 'colonnes' }), 0],
  addCommands() {
    return {
      mettreEnColonnes:
        (nombre) =>
        ({ editor, commands }) => {
          if (nombre < 2) return commands.lift(this.name);
          return editor.isActive(this.name) ? commands.updateAttributes(this.name, { nombre }) : commands.wrapIn(this.name, { nombre });
        },
    };
  },
});

// ---------- Images et tableaux ----------

const IMAGE_ACCEPTÉE = /^data:image\/(png|jpeg|gif|webp|bmp|svg\+xml);/i;

/** Un graphique est une image qui garde ses données : tout logiciel la montre, et ici on peut la modifier. */
const écrit = <T>(nom: 'graphique' | 'forme', nettoyer: (brut: unknown) => T | null) => (e: HTMLElement): T | null => {
  try {
    return nettoyer(JSON.parse(e.dataset[nom] ?? 'null'));
  } catch {
    return null;
  }
};

/** L'image d'un graphique ou d'une forme, à la taille demandée ; null pour une image ordinaire. */
export function dessinDImage(a: Record<string, unknown>): string | null {
  const [l, h] = [Number(a.width) || 480, Number(a.height) || 288];
  const [graphique, forme] = [a.graphique ? nettoyerGraphique(a.graphique) : null, a.forme ? nettoyerForme(a.forme) : null];
  const svg = graphique ? dessinerGraphique(graphique, l, h) : forme ? dessinerForme(forme, l, h) : '';
  return svg && `data:image/svg+xml;base64,${btoa(Array.from(new TextEncoder().encode(svg), (c) => String.fromCharCode(c)).join(''))}` || null;
}

/** Seules les images intégrées au document sont acceptées : aucune image distante n'est jamais chargée. */
export const ImageIntégrée = Image.extend({
  parseHTML: () => [{ tag: 'img[src^="data:image/"]', getAttrs: (e) => (IMAGE_ACCEPTÉE.test((e as HTMLElement).getAttribute('src') ?? '') ? null : false) }],
  addAttributes() {
    return {
      ...this.parent?.(),
      habillage: { default: null, parseHTML: (e: HTMLElement) => parmi(HABILLAGES, e.dataset.habillage) ?? (e.style.float === 'left' ? 'gauche' : e.style.float === 'right' ? 'droite' : null), renderHTML: (a: Record<string, unknown>) => (a.habillage ? { 'data-habillage': a.habillage } : {}) },
      graphique: { default: null, parseHTML: écrit('graphique', nettoyerGraphique), renderHTML: (a: Record<string, unknown>) => (a.graphique ? { 'data-graphique': JSON.stringify(a.graphique) } : {}) },
      forme: { default: null, parseHTML: écrit('forme', nettoyerForme), renderHTML: (a: Record<string, unknown>) => (a.forme ? { 'data-forme': JSON.stringify(a.forme) } : {}) },
    };
  },
  /** Un graphique ou une forme se redessine quand sa taille ou ses réglages changent : le texte ne s'étire pas. */
  addProseMirrorPlugins() {
    const connus = new WeakMap<object, string | null>();
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey('dessins'),
        appendTransaction: (transactions, _avant, état) => {
          if (!transactions.some((t) => t.docChanged)) return null;
          const tr = état.tr;
          état.doc.descendants((n, pos) => {
            if (n.type.name !== 'image' || !(n.attrs.graphique || n.attrs.forme)) return;
            let src = connus.get(n.attrs);
            if (src === undefined) connus.set(n.attrs, (src = dessinDImage(n.attrs)));
            if (src && src !== n.attrs.src) tr.setNodeAttribute(pos, 'src', src);
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

export const BORDURES_DE_TABLEAU = ['aucune', 'exterieures', 'lignes'] as const;
export const VERTICAUX = ['middle', 'bottom'] as const;

/** Le tableau à l'écran : celui de TipTap ne reporte pas les bordures choisies. */
class VueDeTableau extends TableView {
  constructor(...args: ConstructorParameters<typeof TableView>) {
    super(...args);
    this.border(args[0].attrs.bordures);
  }
  private border(mode: unknown): void {
    if (mode) this.table.dataset.bordures = String(mode);
    else delete this.table.dataset.bordures;
  }
  override update(noeud: Parameters<TableView['update']>[0]): boolean {
    if (!super.update(noeud)) return false;
    this.border(noeud.attrs.bordures);
    return true;
  }
}

export const Tableau = Table.extend({
  addOptions() {
    return { ...this.parent!(), View: VueDeTableau };
  },
  addAttributes() {
    return { ...this.parent?.(), bordures: { default: null, parseHTML: (e: HTMLElement) => parmi(BORDURES_DE_TABLEAU, e.dataset.bordures) ?? (e.getAttribute('border') === '0' ? 'aucune' : null), renderHTML: (a: Record<string, unknown>) => (a.bordures ? { 'data-bordures': a.bordures } : {}) } };
  },
});

const attributsDeCellule = () => ({
  fond: { default: null, parseHTML: (e: HTMLElement) => couleur(e.style.backgroundColor), renderHTML: (a: Record<string, unknown>) => (couleur(a.fond) ? { style: `background-color: ${a.fond}` } : {}) },
  vertical: { default: null, parseHTML: (e: HTMLElement) => parmi(VERTICAUX, e.style.verticalAlign), renderHTML: (a: Record<string, unknown>) => (a.vertical ? { style: `vertical-align: ${a.vertical}` } : {}) },
});
export const Cellule = TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...attributsDeCellule() }; } });
export const CelluleDEntête = TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...attributsDeCellule() }; } });

/** Le dessin des puces : « disc » si rien n'est choisi. */
export const PUCES: Record<string, string> = { cercle: 'circle', carre: 'square', tiret: "'–  '", coche: "'✓  '", fleche: "'→  '" };
export const FormeDesPuces = Extension.create({
  name: 'formeDesPuces',
  addGlobalAttributes: () => [
    {
      types: ['bulletList'],
      attributes: {
        puce: {
          default: null,
          parseHTML: (e: HTMLElement) => parmi(Object.keys(PUCES), e.dataset.puce),
          renderHTML: (a: Record<string, unknown>) => (a.puce && Object.hasOwn(PUCES, String(a.puce)) ? { 'data-puce': a.puce, style: `list-style-type: ${PUCES[String(a.puce)]}` } : {}),
        },
      },
    },
  ],
});
