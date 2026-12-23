import type { JSONContent } from '@tiptap/core';
import { formuleEnMathML } from '../shared/math';
import { nettoyerGraphique } from '../shared/graphiques';
import { genreDeAdresse } from '../shared/media';
import { estVide, nettoyerCommentaires, nettoyerPage, type Bande, type Commentaire, type MiseEnPage } from '../shared/mise-en-page';
import { listeDesStyles, miseEnForme, nettoyerStyles, type MiseEnFormeDeStyle, type StylesDuDocument } from '../shared/styles-texte';
import { LÉGENDE, nomDAncre } from '../shared/renvois';
import { entréesDuSommaire } from '../shared/toc';
import { couleurEnHex, demiPoints } from './docx-export';
import { dataUrlToBytes, readImageSize } from './images';
import { écrireGraphiqueOdf } from './odf/graphique';
import { ConstructeurOdf, ESPACES_ODF, TYPES_ODF, enCm } from './odf/paquet';
import { échapper } from './xml';

type Noeud = JSONContent;
const enfants = (n: Noeud): Noeud[] => n.content ?? [];
const mmEnCm = (v: number): string => `${Math.round(v * 100) / 1000}cm`;
const hex = (c: unknown): string | null => { const h = couleurEnHex(c); return h ? `#${h.toLowerCase()}` : null; };
const nomDePolice = (f: unknown): string => String(f ?? '').split(',')[0].replace(/["']/g, '').trim();

/** Le nom d'un style dans le fichier : ceux de LibreOffice quand ils existent, pour qu'il les reconnaisse. */
const NOMS: Record<string, [string, string]> = {
  normal: ['Standard', 'Standard'], sansinterligne: ['Sans_20_interligne', 'Sans interligne'], titre: ['Title', 'Title'], soustitre: ['Subtitle', 'Subtitle'], citation: ['Quotations', 'Quotations'],
  legende: ['Caption', 'Caption'], code: ['Preformatted_20_Text', 'Preformatted Text'], ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`titre${n}`, [`Heading_20_${n}`, `Heading ${n}`]])),
};
const nomDeStyle = (id: string): string => NOMS[id]?.[0] ?? `TTO_5f_${id}`;

function propriétésDeTexte(f: { police?: string; taille?: number; couleur?: string | null; gras?: boolean; italique?: boolean; souligne?: boolean; majuscules?: boolean }): string {
  const a: string[] = [];
  if (f.police) a.push(`style:font-name="${échapper(nomDePolice(f.police))}" fo:font-family="${échapper(nomDePolice(f.police))}"`);
  if (f.taille) a.push(`fo:font-size="${f.taille}pt"`);
  if (f.couleur) a.push(`fo:color="${f.couleur}"`);
  if (f.gras !== undefined) a.push(`fo:font-weight="${f.gras ? 'bold' : 'normal'}"`);
  if (f.italique !== undefined) a.push(`fo:font-style="${f.italique ? 'italic' : 'normal'}"`);
  if (f.souligne !== undefined) a.push(f.souligne ? 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"' : 'style:text-underline-style="none"');
  if (f.majuscules !== undefined) a.push(`fo:text-transform="${f.majuscules ? 'uppercase' : 'none'}"`);
  return a.length ? `<style:text-properties ${a.join(' ')}/>` : '';
}

const ALIGNEMENTS: Record<string, string> = { left: 'start', center: 'center', right: 'end', justify: 'justify' };
const BORDURES: Record<string, string> = {
  cadre: 'fo:border="0.75pt solid #555555" fo:padding="0.1cm"', bas: 'fo:border-bottom="0.75pt solid #555555" fo:padding-bottom="0.03cm"', haut: 'fo:border-top="0.75pt solid #555555" fo:padding-top="0.03cm"', gauche: 'fo:border-left="2.25pt solid #555555" fo:padding-left="0.2cm"',
};

function attributsDeParagraphe(a: Record<string, unknown>): string[] {
  const r: string[] = [];
  const nombre = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const alignement = ALIGNEMENTS[String(a.alignement ?? '')];
  if (alignement) r.push(`fo:text-align="${alignement}"`);
  const interligne = nombre(a.interligne);
  if (interligne) r.push(`fo:line-height="${Math.round(interligne * 100)}%"`);
  const [avant, apres, retrait, droit, premiere] = [a.avant, a.apres, a.retrait, a.retraitDroit, a.premiere].map(nombre);
  if (avant !== null) r.push(`fo:margin-top="${avant}pt"`);
  if (apres !== null) r.push(`fo:margin-bottom="${apres}pt"`);
  if (retrait !== null) r.push(`fo:margin-left="${mmEnCm(retrait)}"`);
  if (droit !== null) r.push(`fo:margin-right="${mmEnCm(droit)}"`);
  if (premiere !== null) r.push(`fo:text-indent="${mmEnCm(premiere)}" style:auto-text-indent="false"`);
  const fond = hex(a.fond);
  if (fond) r.push(`fo:background-color="${fond}"`);
  if (a.bordure && BORDURES[String(a.bordure)]) r.push(BORDURES[String(a.bordure)]);
  return r;
}
const enParagraphe = (r: string[], dedans = ''): string => (r.length || dedans ? `<style:paragraph-properties ${r.join(' ')}${dedans ? `>${dedans}</style:paragraph-properties>` : '/>'}` : '');

const PUCES: Record<string, string> = { cercle: '◦', carre: '▪', tiret: '–', coche: '✓', fleche: '→' };

class Écriture {
  readonly paquet = new ConstructeurOdf(TYPES_ODF.texte);
  readonly page: MiseEnPage;
  readonly styles: StylesDuDocument;
  readonly commentaires: Record<string, Commentaire>;
  private readonly automatiques = new Map<string, { nom: string; corps: string }>();
  private readonly listes = new Map<string, string>();
  private readonly fins = new Map<string, Noeud>();
  private readonly commencés = new Set<string>();
  readonly séquences = new Set<string>();
  readonly révisions: string[] = [];
  private objets = 0;
  private notes = 0;
  private tableaux = 0;

  constructor(readonly doc: Noeud) {
    this.page = nettoyerPage(doc.attrs?.page);
    this.styles = nettoyerStyles(doc.attrs?.styles);
    this.commentaires = nettoyerCommentaires(doc.attrs?.commentaires);
    const parcourir = (n: Noeud) => {
      for (const m of n.marks ?? []) if (m.type === 'commentaire') this.fins.set(String(m.attrs?.id), n);
      enfants(n).forEach(parcourir);
    };
    parcourir(doc);
  }

  /** Un style automatique, réutilisé quand la même mise en forme revient. */
  auto(famille: string, préfixe: string, corps: string, parent = ''): string {
    const clé = `${famille}|${parent}|${corps}`;
    let connu = this.automatiques.get(clé);
    if (!connu) {
      const nom = `${préfixe}${this.automatiques.size + 1}`;
      connu = { nom, corps: `<style:style style:name="${nom}" style:family="${famille}"${parent ? ` style:parent-style-name="${parent}"` : ''}>${corps}</style:style>` };
      this.automatiques.set(clé, connu);
    }
    return connu.nom;
  }
  stylesAutomatiques(): string {
    return [...this.automatiques.values()].map((a) => a.corps).join('') + [...this.listes].map(([clé, nom]) => styleDeListe(nom, clé)).join('');
  }
  get largeurUtile(): number {
    return ((this.page.largeur - this.page.marges.gauche - this.page.marges.droite) / 25.4) * 96;
  }

  // ---------- Texte ----------

  private styleDeMarques(marques: Noeud['marks'] = []): string | null {
    const a: string[] = [];
    for (const m of marques) {
      const t = m.attrs ?? {};
      if (m.type === 'bold') a.push('fo:font-weight="bold"');
      else if (m.type === 'italic') a.push('fo:font-style="italic"');
      else if (m.type === 'underline') a.push(`style:text-underline-style="${{ dotted: 'dotted', dashed: 'dash', wavy: 'wave' }[String(t.forme)] ?? 'solid'}"${t.forme === 'double' ? ' style:text-underline-type="double"' : ''} style:text-underline-width="auto" style:text-underline-color="font-color"`);
      else if (m.type === 'strike') a.push('style:text-line-through-style="solid" style:text-line-through-type="single"');
      else if (m.type === 'superscript') a.push('style:text-position="super 58%"');
      else if (m.type === 'subscript') a.push('style:text-position="sub 58%"');
      else if (m.type === 'code') a.push('style:font-name="Courier New" fo:font-family="Courier New"');
      else if (m.type === 'highlight') a.push(`fo:background-color="${hex(t.color) ?? '#ffff00'}"`);
      else if (m.type === 'textStyle') {
        const couleur = hex(t.color);
        const taille = demiPoints(t.fontSize);
        if (couleur) a.push(`fo:color="${couleur}"`);
        if (t.fontFamily) a.push(`style:font-name="${échapper(nomDePolice(t.fontFamily))}" fo:font-family="${échapper(nomDePolice(t.fontFamily))}"`);
        if (taille) a.push(`fo:font-size="${taille / 2}pt"`);
        if (t.casse === 'majuscules') a.push('fo:text-transform="uppercase"');
        if (t.casse === 'petites-capitales') a.push('fo:font-variant="small-caps"');
        if (typeof t.espacement === 'number') a.push(`fo:letter-spacing="${t.espacement}pt"`);
      }
    }
    return a.length ? this.auto('text', 'T', `<style:text-properties ${a.join(' ')}/>`) : null;
  }

  private annotation(c: { auteur: string; date: string; texte: string }, nom: string, résolu = false): string {
    return `<office:annotation office:name="${nom}"${résolu ? ' loext:resolved="true"' : ''}><dc:creator>${échapper(c.auteur || 'Auteur')}</dc:creator><dc:date>${échapper((c.date || new Date(0).toISOString()).replace(/Z$/, ''))}</dc:date>${c.texte.split('\n').map((l) => `<text:p>${échapper(l)}</text:p>`).join('')}</office:annotation>`;
  }

  enLigne(n: Noeud): string {
    return enfants(n).map((c) => {
      let avant = '';
      let après = '';
      for (const m of c.marks ?? []) {
        const id = String(m.attrs?.id);
        const commentaire = m.type === 'commentaire' ? this.commentaires[id] : undefined;
        if (!commentaire) continue;
        if (!this.commencés.has(id)) {
          this.commencés.add(id);
          avant += this.annotation(commentaire, `c_${id}`, commentaire.resolu);
        }
        if (this.fins.get(id) === c) après += `<office:annotation-end office:name="c_${id}"/>${(commentaire.reponses ?? []).map((r, i) => this.annotation(r, `r_${id}_${i}`)).join('')}`;
      }
      return avant + this.morceau(c) + après;
    }).join('');
  }

  private morceau(c: Noeud): string {
    if (c.type === 'text') {
      const style = this.styleDeMarques(c.marks);
      let t = espaces(c.text ?? '');
      if (style) t = `<text:span text:style-name="${style}">${t}</text:span>`;
      const href = c.marks?.find((m) => m.type === 'link')?.attrs?.href;
      if (typeof href === 'string') t = `<text:a xlink:type="simple" xlink:href="${échapper(href)}" text:style-name="Internet_20_link">${t}</text:a>`;
      const révision = c.marks?.find((m) => m.type === 'insertion' || m.type === 'suppression');
      if (!révision) return t;
      const id = `ct${this.révisions.length + 1}`;
      const infos = `<office:change-info><dc:creator>${échapper(String(révision.attrs?.auteur || 'Auteur'))}</dc:creator><dc:date>${échapper(String(révision.attrs?.date || new Date(0).toISOString()).replace(/Z$/, ''))}</dc:date></office:change-info>`;
      if (révision.type === 'insertion') {
        this.révisions.push(`<text:changed-region xml:id="${id}" text:id="${id}"><text:insertion>${infos}</text:insertion></text:changed-region>`);
        return `<text:change-start text:change-id="${id}"/>${t}<text:change-end text:change-id="${id}"/>`;
      }
      this.révisions.push(`<text:changed-region xml:id="${id}" text:id="${id}"><text:deletion>${infos}<text:p>${t}</text:p></text:deletion></text:changed-region>`);
      return `<text:change text:change-id="${id}"/>`;
    }
    if (c.type === 'hardBreak') return '<text:line-break/>';
    if (c.type === 'image') return this.image(c);
    if (c.type === 'mathInline') return this.formule(String(c.attrs?.latex ?? ''), false);
    if (c.type === 'note') {
      this.notes++;
      return `<text:note text:id="ftn${this.notes}" text:note-class="footnote"><text:note-citation>${this.notes}</text:note-citation><text:note-body>${String(c.attrs?.texte ?? '').split('\n').map((l) => `<text:p text:style-name="Footnote">${échapper(l)}</text:p>`).join('')}</text:note-body></text:note>`;
    }
    return '';
  }

  private image(n: Noeud): string {
    const src = String(n.attrs?.src ?? '');
    const adresse = this.paquet.image(src);
    if (!adresse) return '';
    const naturelle = readImageSize(dataUrlToBytes(src)!.bytes) ?? { width: 300, height: 200 };
    let l = Number(n.attrs?.width) || naturelle.width;
    let h = Number(n.attrs?.height) || Math.round((l * naturelle.height) / naturelle.width);
    if (l > this.largeurUtile) {
      h = (h * this.largeurUtile) / l;
      l = this.largeurUtile;
    }
    const habillage = n.attrs?.habillage;
    const position = habillage === 'gauche' ? 'left' : habillage === 'droite' ? 'right' : 'center';
    const style = this.auto('graphic', 'fr', habillage
      ? `<style:graphic-properties style:wrap="${habillage === 'centre' ? 'none' : 'parallel'}" style:horizontal-pos="${position}" style:horizontal-rel="paragraph" style:vertical-pos="top" style:vertical-rel="paragraph" fo:margin-left="${habillage === 'droite' ? '0.32cm' : '0cm'}" fo:margin-right="${habillage === 'gauche' ? '0.32cm' : '0cm'}" fo:margin-bottom="0.16cm"/>`
      : '<style:graphic-properties style:vertical-pos="top" style:vertical-rel="baseline"/>', 'Graphics');
    const graphique = nettoyerGraphique(n.attrs?.graphique);
    let objet = '';
    if (graphique) {
      const chemin = `Object ${this.objets + 1}`;
      this.paquet.ajouter(`${chemin}/`, new Uint8Array(), 'application/vnd.oasis.opendocument.chart');
      this.paquet.ajouter(`${chemin}/content.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ESPACES_ODF} office:version="1.3">${écrireGraphiqueOdf(graphique, l, h)}</office:document-content>`, 'text/xml');
      objet = `<draw:object xlink:href="./${chemin}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>`;
    }
    return `<draw:frame draw:style-name="${style}" draw:name="${objet ? 'Graphique' : 'Image'}${++this.objets}" text:anchor-type="${habillage ? 'paragraph' : 'as-char'}" svg:width="${enCm(l)}" svg:height="${enCm(h)}">${objet}<draw:image xlink:href="${adresse}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${n.attrs?.alt ? `<svg:desc>${échapper(n.attrs.alt)}</svg:desc>` : ''}</draw:frame>`;
  }

  /** Une formule est un petit document à part (« objet »), en MathML ; LibreOffice la rouvre dans son éditeur. */
  private formule(latex: string, bloc: boolean): string {
    let mathml: string;
    try {
      mathml = /<math[\s\S]*<\/math>/.exec(formuleEnMathML(latex, bloc))![0];
    } catch {
      return échapper(latex);
    }
    const nom = `Object ${++this.objets}`;
    this.paquet.ajouter(`${nom}/content.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n${mathml.replace(/&nbsp;/g, '&#160;')}`, 'text/xml');
    this.paquet.ajouter(`${nom}/`, new Uint8Array(), 'application/vnd.oasis.opendocument.formula');
    const style = this.auto('graphic', 'fr', '<style:graphic-properties style:vertical-pos="middle" style:vertical-rel="text"/>', 'Formula');
    const longueur = Math.max(0.6, Math.min(16, latex.replace(/\\[a-z]+|[{}^_]/gi, '').length * 0.28));
    return `<draw:frame draw:style-name="${style}" draw:name="Formule${this.objets}" text:anchor-type="as-char" svg:width="${longueur}cm" svg:height="${bloc ? 1.1 : 0.55}cm"><draw:object xlink:href="./${nom}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/><svg:desc>${échapper(latex)}</svg:desc></draw:frame>`;
  }

  // ---------- Blocs ----------

  paragraphe(n: Noeud, contexte: { serré?: boolean; saut?: boolean } = {}): string {
    const a = n.attrs ?? {};
    const niveau = Math.min(6, Math.max(1, Number(a.level ?? 1)));
    const parent = n.type === 'heading' ? nomDeStyle(`titre${niveau}`) : a.style ? nomDeStyle(String(a.style)) : 'Standard';
    const r = attributsDeParagraphe({ ...(contexte.serré ? { avant: 0, apres: 0 } : {}), ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null)), alignement: a.textAlign, interligne: a.lineHeight });
    if (contexte.saut) r.push('fo:break-before="page"');
    const style = r.length ? this.auto('paragraph', 'P', enParagraphe(r), parent) : parent;
    const ancre = nomDAncre(a.ancre);
    const texte = (ancre ? `<text:bookmark text:name="${échapper(ancre)}"/>` : '') + (a.style === 'legende' ? this.légende(n) : this.enLigne(n));
    return n.type === 'heading' ? `<text:h text:style-name="${style}" text:outline-level="${niveau}">${texte}</text:h>` : `<text:p text:style-name="${style}">${texte}</text:p>`;
  }

  /** « Figure 2. … » : le numéro est une séquence, pour que LibreOffice sache refaire la liste des figures. */
  private légende(n: Noeud): string {
    const [premier, ...reste] = enfants(n);
    const l = premier?.type === 'text' && !premier.marks?.length ? LÉGENDE.exec(premier.text ?? '') : null;
    if (!l) return this.enLigne(n);
    this.séquences.add(l[1]);
    const numéro = `<text:sequence text:ref-name="ref${échapper(l[1].replace(/ /g, ''))}${l[3]}" text:name="${échapper(l[1])}" text:formula="ooow:${échapper(l[1])}+1" style:num-format="1">${l[3]}</text:sequence>`;
    return `${échapper(l[1])} ${numéro}${this.enLigne({ ...n, content: [{ type: 'text', text: premier.text!.slice(l[0].length) }, ...reste] })}`;
  }

  private liste(n: Noeud, niveau: number): string {
    const clé = n.type === 'orderedList' ? `n${String(n.attrs?.type ?? '')}` : n.type === 'taskList' ? 't' : `p${String(n.attrs?.puce ?? '')}`;
    if (!this.listes.has(clé)) this.listes.set(clé, `L${this.listes.size + 1}`);
    const début = Number(n.attrs?.start ?? 1);
    return `<text:list text:style-name="${this.listes.get(clé)}"${niveau === 0 ? ' text:continue-numbering="false"' : ''}>${enfants(n).map((item, i) => {
      const case_ = n.type === 'taskList' ? (item.attrs?.checked ? '☑ ' : '☐ ') : '';
      const contenu = enfants(item).map((b, j) => {
        if (['bulletList', 'orderedList', 'taskList'].includes(b.type ?? '')) return this.liste(b, niveau + 1);
        if (j === 0 && case_ && b.type === 'paragraph') return this.paragraphe({ ...b, content: [{ type: 'text', text: case_ }, ...enfants(b)] });
        return this.blocs([b]);
      }).join('');
      return `<text:list-item${i === 0 && début > 1 ? ` text:start-value="${début}"` : ''}>${contenu}</text:list-item>`;
    }).join('')}</text:list>`;
  }

  private tableau(n: Noeud): string {
    const nom = `Tableau${++this.tableaux}`;
    const lignes = enfants(n);
    const largeurs = enfants(lignes[0] ?? {}).flatMap((c) => { const k = Number(c.attrs?.colspan) || 1; const w = Array.isArray(c.attrs?.colwidth) ? (c.attrs.colwidth as number[]) : []; return Array.from({ length: k }, (_, i) => Number(w[i]) || 0); });
    const fixées = largeurs.reduce((s, l) => s + l, 0);
    const libres = largeurs.filter((l) => !l).length;
    const px = largeurs.map((l) => l || Math.max(20, (this.largeurUtile - fixées) / Math.max(1, libres)));
    const total = px.reduce((s, l) => s + l, 0);
    const style = this.auto('table', 'Ta', `<style:table-properties style:width="${enCm(total)}" table:align="${libres ? 'margins' : 'left'}" fo:margin-bottom="0.2cm"/>`);
    const mode = n.attrs?.bordures;
    const trait = '0.5pt solid #999999';
    const occupées: number[] = [];
    const rangée = (ligne: Noeud, i: number): string => {
      let c = 0;
      let sortie = '';
      const avancer = () => { while (occupées[c] > 0) { occupées[c]--; sortie += '<table:covered-table-cell/>'; c++; } };
      for (const cellule of enfants(ligne)) {
        avancer();
        const [k, r] = [Number(cellule.attrs?.colspan) || 1, Number(cellule.attrs?.rowspan) || 1];
        const fond = hex(cellule.attrs?.fond) ?? (cellule.type === 'tableHeader' ? '#f2f2f2' : null);
        const [haut, bas, gauche, droite] = [i === 0, i + r >= lignes.length, c === 0, c + k >= px.length];
        const bord = mode === 'aucune' ? 'fo:border="none"' : mode === 'lignes' ? `fo:border-top="${trait}" fo:border-bottom="${trait}" fo:border-left="none" fo:border-right="none"` : mode === 'exterieures' ? `fo:border-top="${haut ? trait : 'none'}" fo:border-bottom="${bas ? trait : 'none'}" fo:border-left="${gauche ? trait : 'none'}" fo:border-right="${droite ? trait : 'none'}"` : `fo:border="${trait}"`;
        const s = this.auto('table-cell', 'Ce', `<style:table-cell-properties ${bord} fo:padding="0.1cm" style:vertical-align="${cellule.attrs?.vertical ?? 'top'}"${fond ? ` fo:background-color="${fond}"` : ''}/>`);
        sortie += `<table:table-cell table:style-name="${s}" office:value-type="string"${k > 1 ? ` table:number-columns-spanned="${k}"` : ''}${r > 1 ? ` table:number-rows-spanned="${r}"` : ''}>${this.blocs(enfants(cellule), true)}</table:table-cell>`;
        for (let j = 0; j < k; j++) occupées[c + j] = r - 1;
        for (let j = 1; j < k; j++) sortie += '<table:covered-table-cell/>';
        c += k;
      }
      avancer();
      return `<table:table-row>${sortie}</table:table-row>`;
    };
    const entête = lignes.length > 1 && enfants(lignes[0]).every((c) => c.type === 'tableHeader');
    const rangées = lignes.map(rangée);
    const colonnes = px.map((l) => `<table:table-column table:style-name="${this.auto('table-column', 'Co', `<style:table-column-properties style:column-width="${enCm(l)}"/>`)}"/>`).join('');
    return `<table:table table:name="${nom}" table:style-name="${style}">${colonnes}${entête ? `<table:table-header-rows>${rangées[0]}</table:table-header-rows>${rangées.slice(1).join('')}` : rangées.join('')}</table:table>`;
  }

  private zone(n: Noeud): string {
    const a = n.attrs ?? {};
    const position = a.habillage === 'gauche' ? 'left' : a.habillage === 'droite' ? 'right' : 'center';
    const fond = hex(a.fond);
    const bord = hex(a.bordure);
    const style = this.auto('graphic', 'fr', `<style:graphic-properties style:wrap="${a.habillage === 'gauche' || a.habillage === 'droite' ? 'parallel' : 'none'}" style:horizontal-pos="${position}" style:horizontal-rel="paragraph" style:vertical-pos="top" style:vertical-rel="paragraph" fo:margin-left="0.3cm" fo:margin-right="0.3cm" fo:margin-bottom="0.2cm" fo:padding="0.2cm" fo:border="${bord ? `0.75pt solid ${bord}` : 'none'}"${fond ? ` fo:background-color="${fond}"` : ''}/>`, 'Frame');
    const largeur = this.largeurUtile * ((Number(a.largeur) || 100) / 100);
    return `<text:p text:style-name="${this.auto('paragraph', 'P', enParagraphe(attributsDeParagraphe({ avant: 0, apres: 0 })), 'Standard')}"><draw:frame draw:style-name="${style}" draw:name="Cadre${++this.objets}" text:anchor-type="paragraph" svg:width="${enCm(largeur)}"><draw:text-box fo:min-height="0.5cm">${this.blocs(enfants(n))}</draw:text-box></draw:frame></text:p>`;
  }

  private sommaire(n: Noeud): string {
    const niveaux = Number(n.attrs?.niveaux) || 3;
    const titre = String(n.attrs?.titre ?? '');
    const genre = n.attrs?.genre ? String(n.attrs.genre) : '';
    const droite = mmEnCm(this.page.largeur - this.page.marges.gauche - this.page.marges.droite);
    const styleDEntrée = (niveau: number) => this.auto('paragraph', 'P', enParagraphe([`fo:margin-left="${(niveau - 1) * 0.5}cm" fo:margin-top="0pt" fo:margin-bottom="2pt"`], `<style:tab-stops><style:tab-stop style:position="${droite}" style:type="right" style:leader-style="dotted" style:leader-text="."/></style:tab-stops>`), 'Standard');
    const styleDeTitre = this.auto('paragraph', 'P', '<style:text-properties fo:font-size="14pt" fo:font-weight="bold"/>', 'Standard');
    const modèle = Array.from({ length: niveaux }, (_, i) => `<text:table-of-content-entry-template text:outline-level="${i + 1}" text:style-name="${styleDEntrée(i + 1)}"><text:index-entry-text/><text:index-entry-tab-stop style:type="right" style:leader-char="."/><text:index-entry-page-number/></text:table-of-content-entry-template>`).join('');
    if (genre) {
      const [balise, entrées] = genre === 'Tableau' ? ['table-index', this.lignesDeSommaire(n, styleDEntrée)] : ['illustration-index', this.lignesDeSommaire(n, styleDEntrée)];
      const modèleDEntrée = `<text:${balise}-entry-template text:style-name="${styleDEntrée(1)}"><text:index-entry-text/><text:index-entry-tab-stop style:type="right" style:leader-char="."/><text:index-entry-page-number/></text:${balise}-entry-template>`;
      return `<text:${balise} text:name="Liste ${échapper(genre)}" text:protected="false"><text:${balise}-source text:caption-sequence-name="${échapper(genre)}" text:caption-sequence-format="text"><text:index-title-template text:style-name="${styleDeTitre}">${échapper(titre)}</text:index-title-template>${modèleDEntrée}</text:${balise}-source><text:index-body>${titre ? `<text:index-title text:name="Liste ${échapper(genre)} titre"><text:p text:style-name="${styleDeTitre}">${échapper(titre)}</text:p></text:index-title>` : ''}${entrées}</text:index-body></text:${balise}>`;
    }
    return `<text:table-of-content text:name="Sommaire" text:protected="false"><text:table-of-content-source text:outline-level="${niveaux}"><text:index-title-template text:style-name="${styleDeTitre}">${échapper(titre)}</text:index-title-template>${modèle}</text:table-of-content-source><text:index-body>${titre ? `<text:index-title text:name="Sommaire_Titre"><text:p text:style-name="${styleDeTitre}">${échapper(titre)}</text:p></text:index-title>` : ''}${this.lignesDeSommaire(n, styleDEntrée)}</text:index-body></text:table-of-content>`;
  }
  private lignesDeSommaire(n: Noeud, style: (niveau: number) => string): string {
    return entréesDuSommaire(this.doc, n).map((e) => `<text:p text:style-name="${style(e.niveau)}">${espaces(e.titre)}<text:tab/>${e.page ?? ''}</text:p>`).join('');
  }

  blocs(noeuds: Noeud[], serré = false): string {
    let saut = false;
    const sortie = noeuds.map((n): string => {
      const avecSaut = saut;
      const prendre = (xml: string) => { saut = false; return xml; };
      // Un saut de page s'écrit sur le paragraphe qui le suit ; devant un autre bloc, sur un paragraphe vide.
      const vide = () => (avecSaut ? this.paragraphe({ type: 'paragraph', attrs: { avant: 0, apres: 0 } }, { saut: true }) : '');
      switch (n.type) {
        case 'paragraph': case 'heading': return prendre(this.paragraphe(n, { serré, saut: avecSaut }));
        case 'pageBreak': {
          const avant = vide();
          saut = true;
          return avant;
        }
        case 'bulletList': case 'orderedList': case 'taskList': return prendre(vide() + this.liste(n, 0));
        case 'blockquote': return prendre(vide() + enfants(n).map((c) => (c.type === 'paragraph' ? this.paragraphe({ ...c, attrs: { ...c.attrs, style: 'citation' } }) : this.blocs([c]))).join(''));
        case 'codeBlock': return prendre(vide() + `<text:p text:style-name="${nomDeStyle('code')}">${enfants(n).map((c) => c.text ?? '').join('').split('\n').map(espaces).join('<text:line-break/>')}</text:p>`);
        case 'horizontalRule': return prendre(vide() + `<text:p text:style-name="Horizontal_20_Line"/>`);
        case 'table': return enfants(n).length ? prendre(vide() + this.tableau(n)) : '';
        case 'zoneTexte': return prendre(vide() + this.zone(n));
        case 'sommaire': return prendre(vide() + this.sommaire(n));
        case 'mathBlock': return prendre(vide() + `<text:p text:style-name="${this.auto('paragraph', 'P', enParagraphe(['fo:text-align="center"']), 'Standard')}">${this.formule(String(n.attrs?.latex ?? ''), true)}</text:p>`);
        case 'media': return prendre(vide() + `<text:p text:style-name="Standard">${échapper(`[${genreDeAdresse(String(n.attrs?.src ?? '')) === 'video' ? 'vidéo' : 'audio'} : ${String(n.attrs?.title ?? '') || 'sans titre'}]`)}</text:p>`);
        case 'colonnes': {
          const nombre = Number(n.attrs?.nombre) || 2;
          const style = this.auto('section', 'Sect', `<style:section-properties><style:columns fo:column-count="${nombre}" fo:column-gap="0.8cm">${n.attrs?.filet ? '<style:column-sep style:width="0.03cm" style:color="#999999" style:height="100%"/>' : ''}</style:columns></style:section-properties>`);
          return prendre(vide() + `<text:section text:style-name="${style}" text:name="Section${++this.objets}">${this.blocs(enfants(n))}</text:section>`);
        }
        default: return '';
      }
    }).join('');
    return (sortie + (saut ? this.paragraphe({ type: 'paragraph' }, { saut: true }) : '')) || '<text:p text:style-name="Standard"/>';
  }
}

/** Écrit les espaces multiples et les tabulations comme OpenDocument le demande. */
function espaces(t: string): string {
  return échapper(t).replace(/ {2,}|^ | $/g, (e) => (e.length === 1 ? '<text:s/>' : `<text:s text:c="${e.length}"/>`)).replace(/\t/g, '<text:tab/>');
}

function styleDeListe(nom: string, clé: string): string {
  const [genre, forme] = [clé[0], clé.slice(1)];
  const niveaux = Array.from({ length: 10 }, (_, i) => {
    const place = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${(i + 1) * 1.27}cm" fo:text-indent="-0.635cm" fo:margin-left="${(i + 1) * 1.27}cm"/></style:list-level-properties>`;
    if (genre === 'n') return `<text:list-level-style-number text:level="${i + 1}" style:num-suffix="." style:num-format="${forme || ['1', 'a', 'i'][i % 3]}">${place}</text:list-level-style-number>`;
    if (genre === 't') return `<text:list-level-style-number text:level="${i + 1}" style:num-format="">${place.replace('listtab', 'nothing').replace('-0.635cm', '0cm')}</text:list-level-style-number>`;
    return `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="${PUCES[forme] ?? ['•', '◦', '▪'][i % 3]}">${place}</text:list-level-style-bullet>`;
  }).join('');
  return `<text:list-style style:name="${nom}">${niveaux}</text:list-style>`;
}

function stylesCommuns(styles: StylesDuDocument): string {
  const style = (id: string, nom: string, f: MiseEnFormeDeStyle, plus = '') => {
    const niveau = /^titre(\d)$/.exec(id)?.[1];
    return `<style:style style:name="${nomDeStyle(id)}" style:display-name="${échapper(NOMS[id]?.[1] ?? nom)}" style:family="paragraph"${id === 'normal' ? '' : ' style:parent-style-name="Standard"'}${niveau ? ` style:default-outline-level="${niveau}" style:next-style-name="Standard"` : ''} style:class="text">${enParagraphe([...attributsDeParagraphe({ ...f }), ...(niveau ? ['fo:keep-with-next="always"'] : []), ...(plus ? [plus] : [])])}${propriétésDeTexte({ ...f, couleur: hex(f.couleur) ?? '#000000' })}</style:style>`;
  };
  return (
    `<style:default-style style:family="paragraph"><style:paragraph-properties fo:orphans="2" fo:widows="2" style:tab-stop-distance="1.25cm"/><style:text-properties style:use-window-font-color="true" fo:language="fr" fo:country="FR" fo:font-size="12pt"/></style:default-style>` +
    listeDesStyles(styles).map(({ id, nom }) => style(id, nom, miseEnForme(id, styles), id === 'citation' ? 'fo:border-left="2.25pt solid #aaaaaa" fo:padding-left="0.3cm"' : id === 'code' ? 'fo:background-color="#f3f3f3"' : '')).join('') +
    `<style:style style:name="Horizontal_20_Line" style:display-name="Horizontal Line" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.5cm" fo:border-bottom="0.5pt solid #999999"/><style:text-properties fo:font-size="6pt"/></style:style>` +
    `<style:style style:name="Footnote" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0pt" fo:margin-bottom="0pt"/><style:text-properties fo:font-size="10pt"/></style:style>` +
    `<style:style style:name="Header" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0pt" fo:margin-bottom="0pt"/></style:style><style:style style:name="Footer" style:family="paragraph" style:parent-style-name="Header"/>` +
    `<style:style style:name="Internet_20_link" style:display-name="Internet link" style:family="text"><style:text-properties fo:color="#0563c1" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"/></style:style>` +
    `<style:style style:name="Graphics" style:family="graphic"/><style:style style:name="Frame" style:family="graphic"/><style:style style:name="Formula" style:family="graphic"/>` +
    `<text:notes-configuration text:note-class="footnote" style:num-format="1" text:start-value="0" text:footnotes-position="page"/>`
  );
}

function bande(b: Bande, balise: 'header' | 'footer', style: string): string {
  const champ = (t: string) => t.split(/(\{(?:page|pages|titre|date|heure)\})/).filter(Boolean).map((m) => ({ '{page}': '<text:page-number text:select-page="current">1</text:page-number>', '{pages}': '<text:page-count>1</text:page-count>', '{date}': `<text:date>${new Date().toLocaleDateString('fr-FR')}</text:date>`, '{heure}': `<text:time>${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</text:time>`, '{titre}': '<text:title/>' })[m] ?? espaces(m)).join('');
  return `<style:${balise}><text:p text:style-name="${style}">${champ(b.gauche)}<text:tab/>${champ(b.centre)}<text:tab/>${champ(b.droite)}</text:p></style:${balise}>`;
}

/** Écrit un fichier .odt (LibreOffice Writer), avec sa mise en page, ses styles, ses notes, ses commentaires et ses modifications suivies. */
export function exporterOdt(doc: Noeud, titre: string): Uint8Array {
  const e = new Écriture(doc);
  const { page } = e;
  const corps = e.blocs(enfants(doc));
  const [haut, bas] = [page.marges.haut * 0.45, page.marges.bas * 0.45];
  const entête = !estVide(page.entete);
  const pied = !estVide(page.pied);
  const utile = page.largeur - page.marges.gauche - page.marges.droite;
  const fond = hex(page.fond);
  const bandeHauteur = (total: number, début: number) => `fo:min-height="${mmEnCm(Math.max(4, total - début))}"`;
  const mise = (nom: string, avecBandes: boolean) =>
    `<style:page-layout style:name="${nom}"><style:page-layout-properties fo:page-width="${mmEnCm(page.largeur)}" fo:page-height="${mmEnCm(page.hauteur)}" style:print-orientation="${page.largeur > page.hauteur ? 'landscape' : 'portrait'}" fo:margin-left="${mmEnCm(page.marges.gauche)}" fo:margin-right="${mmEnCm(page.marges.droite)}" ` +
    `fo:margin-top="${mmEnCm(avecBandes && entête ? haut : page.marges.haut)}" fo:margin-bottom="${mmEnCm(avecBandes && pied ? bas : page.marges.bas)}"${fond ? ` fo:background-color="${fond}"` : ''}${page.bordure ? ' fo:border="0.75pt solid #555555"' : ''}${page.premierNumero !== 1 ? ` style:first-page-number="${page.premierNumero}"` : ''}/>` +
    `<style:header-style>${avecBandes && entête ? `<style:header-footer-properties ${bandeHauteur(page.marges.haut, haut)} fo:margin-bottom="0cm" style:dynamic-spacing="false"/>` : ''}</style:header-style><style:footer-style>${avecBandes && pied ? `<style:header-footer-properties ${bandeHauteur(page.marges.bas, bas)} fo:margin-top="0cm" style:dynamic-spacing="false"/>` : ''}</style:footer-style></style:page-layout>`;
  const taquets = `<style:style style:name="Bande" style:family="paragraph" style:parent-style-name="Header"><style:paragraph-properties><style:tab-stops><style:tab-stop style:position="${mmEnCm(utile / 2)}" style:type="center"/><style:tab-stop style:position="${mmEnCm(utile)}" style:type="right"/></style:tab-stops></style:paragraph-properties></style:style>`;
  const bandes = `${entête ? bande(page.entete, 'header', 'Bande') : ''}${pied ? bande(page.pied, 'footer', 'Bande') : ''}`;
  const maîtresses = page.premiereDifferente && (entête || pied)
    ? `<style:master-page style:name="Standard" style:page-layout-name="pm2" style:next-style-name="Suite"/><style:master-page style:name="Suite" style:page-layout-name="pm1">${bandes}</style:master-page>`
    : `<style:master-page style:name="Standard" style:page-layout-name="pm1">${bandes}</style:master-page>`;
  return e.paquet.construire({
    titre,
    contenu: `<office:automatic-styles>${e.stylesAutomatiques()}</office:automatic-styles><office:body><office:text>${e.révisions.length || doc.attrs?.suivi === true ? `<text:tracked-changes text:track-changes="${doc.attrs?.suivi === true}">${e.révisions.join('')}</text:tracked-changes>` : ''}${e.séquences.size ? `<text:sequence-decls>${[...e.séquences].map((x) => `<text:sequence-decl text:display-outline-level="0" text:name="${échapper(x)}"/>`).join('')}</text:sequence-decls>` : ''}${corps}</office:text></office:body>`,
    styles: `<office:styles>${stylesCommuns(e.styles)}</office:styles><office:automatic-styles>${mise('pm1', true)}${mise('pm2', false)}${taquets}</office:automatic-styles><office:master-styles>${maîtresses}</office:master-styles>`,
  });
}
