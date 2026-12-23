import { cadreDuTexte, estLigne, formeDe, lireTracé, proportions, tracerForme, étirer, type Trait } from '../../shared/formes';
import { COULEURS_DE_SÉRIE, type Graphique } from '../../shared/graphiques';
import { écrireGraphiqueOdf } from '../odf/graphique';
import { ConstructeurOdf, ESPACES_ODF, TYPES_ODF, enCm } from '../odf/paquet';
import { dataUrlToBytes, readImageSize } from '../images';
import { échapper } from '../xml';
import { lireCouleur, résoudre, enHex, type Couleur } from './couleurs';
import { aspectDeCellule, dateDuJour, espaceEnPoints, fondSombre, miseEnPage, origineDe, pucesDe, styleDuParagraphe, traitCommun, type Origine } from './heritage';
import { IMAGE_UNIE, Médiathèque } from './images-export';
import { estVideTexte, texteDe, titreDe, tousLesObjets, type Anim, type Fill, type LevelStyle, type LineEnd, type Paragraph, type Place, type RunStyle, type ShapeObject, type Slide, type SlideLayout, type SlideObject, type SlidesDoc, type Stroke, type TableObject, type TextBody, type TextLayout, type Transition } from './model';
import { COULEURS_ODF, CÔTÉS_ODF, EFFETS_ODF, POINTES, TAILLES_DE_POINTE, TIRETÉS, TRANSITIONS_ODF, densité, placement, rôleDe, retourner, versLaPage, type Placement } from './odp-commun';
import { dispositionDe, estPied, fabriquerDispositions, familleDePlace } from './themes';

/** Écriture des présentations OpenDocument (.odp), pour LibreOffice, Google Slides et PowerPoint. */

type Attributs = Record<string, string | number | undefined | false>;
const attributs = (o: Attributs): string => Object.entries(o).map(([k, v]) => (v === undefined || v === false ? '' : ` ${k}="${échapper(String(v))}"`)).join('');
const nomDeStyle = (nom: string): string => nom.replace(/[^\p{L}\p{N}]/gu, (c) => `_${c.charCodeAt(0).toString(16)}_`);
const secondes = (ms: number): string => `${Math.round(ms) / 1000}s`;
const pt = (n: number): string => `${Math.round(n * 100) / 100}pt`;
const NUMÉROS: Record<string, [string, string]> = { arabic: ['1', '.'], alphaLc: ['a', '.'], alphaUc: ['A', '.'], romanLc: ['i', '.'], romanUc: ['I', '.'] };
const ALIGNEMENTS = { left: 'left', center: 'center', right: 'right', justify: 'justify' };
const EN_LIGNE = 'xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"';

/** Des styles automatiques, écrits une seule fois chacun. */
class Styles {
  private readonly connus = new Map<string, string>();
  readonly xml: string[] = [];
  constructor(private readonly préfixe: string) {}
  nom(famille: string, lettre: string, corps: string, plus: Attributs = {}): string {
    const clé = famille + attributs(plus) + corps;
    let nom = this.connus.get(clé);
    if (!nom) {
      nom = `${this.préfixe}${lettre}${this.connus.size + 1}`;
      this.connus.set(clé, nom);
      this.xml.push(famille === 'liste' ? `<text:list-style style:name="${nom}">${corps}</text:list-style>` : `<style:style style:name="${nom}" style:family="${famille}"${attributs(plus)}>${corps}</style:style>`);
    }
    return nom;
  }
}

/** Où l'on écrit : une diapositive ou une page maîtresse. */
interface Feuille {
  styles: Styles;
  maître: string;
  couche: 'layout' | 'backgroundobjects';
  diapo?: Slide;
  /** Les objets qu'une animation ou un connecteur désigne. */
  visés: Set<string>;
}

class RédacteurOdp {
  readonly paquet = new ConstructeurOdf(TYPES_ODF.présentation);
  /** Dégradés, images de fond, pointes et tiretés : ils vont dans les styles communs. */
  private readonly communs = new Map<string, { nom: string; xml: string }>();
  private objets = 0;
  readonly pages = new Map<string, string>();

  constructor(readonly doc: SlidesDoc, private readonly médias: Médiathèque) {}

  get définitions(): string { return [...this.communs.values()].map((x) => x.xml).join(''); }
  private commun(genre: string, clé: string, écrire: (nom: string) => string, nom = `${genre}${this.communs.size + 1}`): string {
    const connu = this.communs.get(genre + clé);
    if (connu) return connu.nom;
    this.communs.set(genre + clé, { nom, xml: écrire(nom) });
    return nom;
  }

  // ---------- Couleurs, fonds, traits ----------

  private couleur(c: Couleur): { hex: string; alpha: number } { return résoudre(c, this.doc.theme); }
  /** La couleur du thème derrière la valeur écrite : LibreOffice et nous la retrouvons à la relecture. */
  private duThème(balise: string, c: Couleur | undefined): string {
    if (!c) return '';
    const { base, nuance, mélange } = lireCouleur(c);
    const nom = COULEURS_ODF[base as keyof typeof COULEURS_ODF];
    // LibreOffice calcule autrement les mélanges d'Office : ceux-là restent des couleurs fixes.
    if (!nom || (mélange && nuance)) return '';
    const t = (type: string, v: number): string => `<loext:transformation loext:type="${type}" loext:value="${v * 100}"/>`;
    const suite = nuance ? t('lummod', 100 - Math.abs(nuance)) + (nuance > 0 ? t('lumoff', nuance) : '') : '';
    return `<loext:${balise} loext:theme-type="${nom}" loext:color-type="theme"${suite ? `>${suite}</loext:${balise}>` : '/>'}`;
  }
  private image(src: string): string | null {
    const copie = this.médias.copies.get(src);
    return this.paquet.image(copie && copie !== IMAGE_UNIE ? copie : src);
  }

  fond(f: Fill, opacité = 1): { a: Attributs; dedans: string } {
    const op = (v: number): string | undefined => (v * opacité < 0.995 ? `${Math.round(v * opacité * 100)}%` : undefined);
    if (!f) return { a: { 'draw:fill': 'none' }, dedans: '' };
    if (typeof f === 'string') {
      const { hex, alpha } = this.couleur(f);
      return { a: { 'draw:fill': 'solid', 'draw:fill-color': hex, 'draw:opacity': op(alpha) }, dedans: this.duThème('fill-complex-color', f) };
    }
    if (f.type === 'gradient') {
      const arrêts = [...f.stops].sort((x, y) => x.pos - y.pos).map((s) => ({ pos: s.pos / 100, ...this.couleur(s.color) }));
      // Un dégradé circulaire part du bord dans OpenDocument, du centre chez nous.
      const ordonnés = f.radial ? arrêts.map((s) => ({ ...s, pos: 1 - s.pos })).reverse() : arrêts;
      const angle = (((90 - f.angle) % 360) + 360) % 360;
      const nom = this.commun('Fondu', JSON.stringify([f.radial, angle, ordonnés]), (n) =>
        `<draw:gradient draw:name="${n}" draw:style="${f.radial ? 'radial" draw:cx="50%" draw:cy="50%' : 'linear'}" draw:start-color="${ordonnés[0].hex}" draw:end-color="${ordonnés[ordonnés.length - 1].hex}" draw:start-intensity="100%" draw:end-intensity="100%" draw:angle="${Math.round(angle * 10) / 10}deg" draw:border="0%">` +
        `${ordonnés.map((s) => `<loext:gradient-stop svg:offset="${Math.round(s.pos * 1000) / 1000}" loext:color-type="rgb" loext:color-value="${s.hex}"/>`).join('')}</draw:gradient>`);
      return { a: { 'draw:fill': 'gradient', 'draw:fill-gradient-name': nom, 'draw:opacity': op(arrêts.reduce((s, x) => s + x.alpha, 0) / arrêts.length) }, dedans: '' };
    }
    const image = this.image(f.src);
    if (!image) return { a: { 'draw:fill': 'none' }, dedans: '' };
    const nom = this.commun('Image', image, (n) => `<draw:fill-image draw:name="${n}" xlink:href="${image}" ${EN_LIGNE}/>`);
    return { a: { 'draw:fill': 'bitmap', 'draw:fill-image-name': nom, 'style:repeat': f.tile ? 'repeat' : 'stretch', 'draw:opacity': op(f.opacity ?? 1) }, dedans: '' };
  }

  trait(s: Stroke | null | undefined, opacité = 1): { a: Attributs; dedans: string } {
    if (!s || !s.width) return { a: { 'draw:stroke': 'none' }, dedans: '' };
    const { hex, alpha } = this.couleur(s.color);
    const tireté = s.dash && s.dash !== 'solid' ? TIRETÉS[s.dash] : null;
    const pointe = (b: LineEnd | undefined, bout: 'start' | 'end'): Attributs => {
      if (!b) return {};
      const p = POINTES[b.type];
      const nom = this.commun('Pointe', b.type, (n) => `<draw:marker draw:name="${n}" svg:viewBox="${p.vue}" svg:d="${p.d}"/>`, `Pointe_${b.type}`);
      return { [`draw:marker-${bout}`]: nom, [`draw:marker-${bout}-width`]: enCm(TAILLES_DE_POINTE[b.size ?? 'med'] * p.largeur * Math.max(s.width, 1.6)), [`draw:marker-${bout}-center`]: p.centrée ? 'true' : 'false' };
    };
    return {
      a: {
        'draw:stroke': tireté ? 'dash' : 'solid', 'draw:stroke-dash': tireté ? this.commun('Tirets', s.dash!, (n) => `<draw:stroke-dash draw:name="${n}" draw:style="rect" draw:dots1="${tireté[0]}" draw:dots1-length="${tireté[1]}00%"${tireté[2] ? ` draw:dots2="${tireté[2]}" draw:dots2-length="${tireté[3]}00%"` : ''} draw:distance="${tireté[4]}00%"/>`) : undefined,
        'svg:stroke-width': enCm(s.width), 'svg:stroke-color': hex, 'svg:stroke-opacity': alpha * opacité < 0.995 ? `${Math.round(alpha * opacité * 100)}%` : undefined, 'draw:stroke-linejoin': 'round', ...pointe(s.head, 'start'), ...pointe(s.tail, 'end'),
      },
      dedans: this.duThème('stroke-complex-color', s.color),
    };
  }

  private effets(o: Partial<Pick<SlideObject, 'shadow' | 'glow'>>): Attributs {
    const r: Attributs = {};
    if (o.shadow) {
      const { hex, alpha } = this.couleur(o.shadow.color);
      const a = (o.shadow.angle * Math.PI) / 180;
      Object.assign(r, { 'draw:shadow': 'visible', 'draw:shadow-offset-x': enCm(Math.cos(a) * o.shadow.distance), 'draw:shadow-offset-y': enCm(Math.sin(a) * o.shadow.distance), 'draw:shadow-color': hex, 'draw:shadow-opacity': `${Math.round(alpha * 100)}%`, 'loext:shadow-blur': enCm(o.shadow.blur) });
    }
    if (o.glow) {
      const { hex, alpha } = this.couleur(o.glow.color);
      Object.assign(r, { 'loext:glow-radius': enCm(o.glow.size), 'loext:glow-color': hex, 'loext:glow-transparency': `${Math.round((1 - alpha) * 100)}%` });
    }
    return r;
  }

  private miseEnPage(m: Pick<TextLayout, 'anchor' | 'inset' | 'fit' | 'wrap'>, h: number): Attributs {
    const [g, t, d, b] = m.inset ?? [9.6, 4.8, 9.6, 4.8];
    return {
      'draw:textarea-vertical-align': m.anchor ?? 'top', 'draw:textarea-horizontal-align': 'justify', 'fo:padding-left': enCm(g), 'fo:padding-top': enCm(t), 'fo:padding-right': enCm(d), 'fo:padding-bottom': enCm(b), 'fo:wrap-option': m.wrap === false ? 'no-wrap' : 'wrap',
      'draw:auto-grow-height': m.fit === 'grow' ? 'true' : 'false', 'draw:auto-grow-width': m.wrap === false ? 'true' : 'false', 'draw:fit-to-size': m.fit === 'shrink' ? 'shrink-to-fit' : 'false', 'style:shrink-to-fit': m.fit === 'shrink' ? 'true' : 'false', 'fo:min-height': m.fit === 'grow' ? enCm(Math.max(0, h - t - b)) : undefined,
    };
  }

  /** Le style complet d'un objet : fond, trait, effets et mise en page de son texte. */
  private aspect(f: Feuille, o: { fill?: Fill; stroke?: Stroke | null; opacity?: number } & Partial<Pick<SlideObject, 'shadow' | 'glow' | 'hidden' | 'locked'>>, texte: Attributs, mise: Pick<TextLayout, 'vert' | 'columns'> = {}, parent?: string): string {
    const [fd, tr] = [this.fond(o.fill ?? null, o.opacity ?? 1), this.trait(o.stroke, o.opacity ?? 1)];
    const a = { ...tr.a, ...fd.a, ...texte, ...this.effets(o), 'style:protect': o.locked ? 'position size' : undefined };
    const corps = `<style:graphic-properties${attributs(a)}>${tr.dedans}${fd.dedans}${mise.columns && mise.columns > 1 ? `<style:columns fo:column-count="${mise.columns}" fo:column-gap="${enCm(24)}"/>` : ''}</style:graphic-properties>${mise.vert ? `<style:paragraph-properties style:writing-mode="${mise.vert === 'vert270' ? 'bt-lr' : 'tb-rl'}"/>` : ''}`;
    return parent ? f.styles.nom('presentation', 'pr', corps, { 'style:parent-style-name': parent }) : f.styles.nom('graphic', 'gr', corps, { 'style:parent-style-name': 'standard' });
  }

  // ---------- Texte ----------

  propriétésDeTexte(s: RunStyle): string {
    const { hex, alpha } = this.couleur(s.color ?? 'tx1');
    const police = s.font === '+titre' ? this.doc.theme.titleFont : !s.font || s.font === '+texte' ? this.doc.theme.bodyFont : s.font;
    const taille = pt(s.size ?? 18);
    const [graisse, pente] = [s.bold ? 'bold' : 'normal', s.italic ? 'italic' : 'normal'];
    return `<style:text-properties${attributs({
      'fo:font-family': /[^\w-]/.test(police) ? `'${police}'` : police, 'fo:font-size': taille, 'style:font-size-asian': taille, 'style:font-size-complex': taille, 'fo:font-weight': graisse, 'style:font-weight-asian': graisse, 'style:font-weight-complex': graisse, 'fo:font-style': pente, 'style:font-style-asian': pente, 'style:font-style-complex': pente,
      'fo:color': hex, 'loext:opacity': alpha < 1 ? `${Math.round(alpha * 100)}%` : undefined, 'fo:background-color': s.highlight ? this.couleur(s.highlight).hex : undefined, 'style:text-underline-style': s.underline || (s.link && s.underline !== false) ? 'solid' : 'none', 'style:text-underline-width': 'auto', 'style:text-underline-color': 'font-color',
      'style:text-line-through-style': s.strike ? 'solid' : 'none', 'style:text-line-through-type': s.strike ? 'single' : undefined, 'style:text-position': s.script ? `${s.script} 66%` : '0% 100%', 'fo:font-variant': s.caps === 'all' ? undefined : s.caps === 'small' ? 'small-caps' : 'normal', 'fo:text-transform': s.caps === 'small' ? undefined : s.caps === 'all' ? 'uppercase' : 'none', 'fo:letter-spacing': s.spacing ? pt(s.spacing) : 'normal',
    })}>${this.duThème('char-complex-color', s.color ?? 'tx1')}</style:text-properties>`;
  }

  propriétésDeParagraphe(s: LevelStyle, taille: number, enListe: boolean): string {
    return `<style:paragraph-properties${attributs({
      'fo:margin-left': enCm(enListe ? 0 : (s.margin ?? 0)), 'fo:margin-right': '0cm', 'fo:text-indent': enCm(enListe ? 0 : Math.max(s.indent ?? 0, -(s.margin ?? 0))), 'fo:margin-top': pt(espaceEnPoints(s.before, taille)), 'fo:margin-bottom': pt(espaceEnPoints(s.after, taille)),
      'fo:line-height': s.lineExact ? pt(s.lineExact) : `${Math.round((s.line ?? 1) * 100)}%`, 'fo:text-align': ALIGNEMENTS[s.align ?? 'left'], 'style:writing-mode': s.rtl ? 'rl-tb' : undefined, 'style:tab-stop-distance': s.tab ? enCm(s.tab) : undefined,
    })}/>`;
  }

  /** La définition d'un niveau de liste ; sans puce, elle ne sert qu'à garder le niveau et le retrait. */
  niveauDeListe(s: LevelStyle, n: number, encre?: RunStyle): string {
    const [m, i] = [s.margin ?? 0, Math.max(s.indent ?? 0, -(s.margin ?? 0))];
    const retraits = `<style:list-level-properties text:space-before="${enCm(m + Math.min(0, i))}" text:min-label-width="${enCm(Math.max(0, -i))}"/>`;
    const b = s.bullet;
    if (!b) return `<text:list-level-style-number text:level="${n}" style:num-format=""><style:list-level-properties text:space-before="${enCm(m)}" text:min-label-width="0cm"/></text:list-level-style-number>`;
    const police = b.font && !b.font.startsWith('+') ? b.font : b.char ? 'Arial' : undefined;
    const c = b.color ?? encre?.color ?? s.color ?? 'tx1';
    const aspect = `<style:text-properties${attributs({ 'fo:font-family': police && (/[^\w-]/.test(police) ? `'${police}'` : police), 'fo:color': this.couleur(c).hex, 'fo:font-size': `${b.size ?? 100}%` })}/>`;
    if (!b.num) return `<text:list-level-style-bullet text:level="${n}" text:bullet-char="${échapper([...(b.char ?? '•')][0])}">${retraits}${aspect}</text:list-level-style-bullet>`;
    const [format, suffixe] = NUMÉROS[b.num.replace(/(Period|ParenR|Plain)$/, '')] ?? NUMÉROS.arabic;
    return `<text:list-level-style-number text:level="${n}" style:num-format="${format}"${attributs({ 'style:num-suffix': b.num.endsWith('ParenR') ? ')' : b.num.endsWith('Plain') ? undefined : suffixe })}>${retraits}${aspect}</text:list-level-style-number>`;
  }

  private lien(adresse: string): string | null {
    if (!adresse.startsWith('#')) return adresse;
    const page = this.pages.get(adresse.slice(1));
    return page ? `#${page}` : null;
  }

  private morceaux(p: Paragraph, base: LevelStyle, f: Feuille): string {
    return p.runs.map((r) => {
      const { text, field, ...propre } = r;
      const { align: _a, bullet: _b, margin: _m, indent: _i, line: _l, lineExact: _x, before: _v, after: _p, rtl: _r, tab: _t, ...hérité } = base;
      const style = f.styles.nom('text', 'T', this.propriétésDeTexte({ ...hérité, ...(r.link && !r.color ? { color: 'hlink' } : {}), ...propre }));
      const brut = échapper(text).replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`).replace(/^ /, '<text:s/>').replaceAll('\t', '<text:tab/>').replaceAll('\n', '<text:line-break/>');
      const dedans = field === 'slidenum' ? '<text:page-number>&lt;numéro&gt;</text:page-number>' : field === 'date' ? `<text:date text:date-value="${new Date().toISOString().slice(0, 10)}">${dateDuJour()}</text:date>` : brut;
      const cible = r.link ? this.lien(r.link) : null;
      return `<text:span text:style-name="${style}">${cible ? `<text:a xlink:href="${échapper(cible)}" xlink:type="simple">${dedans}</text:a>` : dedans}</text:span>`;
    }).join('');
  }

  paragraphes(corps: TextBody | undefined, origine: Origine, f: Feuille): string {
    if (!corps) return '';
    const numéros = pucesDe(corps, origine);
    const compteurs: number[] = [];
    return corps.paragraphs.map((p, k) => {
      const base = styleDuParagraphe(corps, p, origine);
      const niveau = Math.min(8, p.level ?? 0);
      const tête = p.runs[0] ?? p.end;
      const puce = base.bullet && numéros[k] ? base.bullet : null;
      const enListe = !!puce || niveau > 0;
      const taille = Math.max(...(p.runs.length ? p.runs.map((r) => r.size ?? base.size) : [p.end?.size ?? base.size]));
      const style = f.styles.nom('paragraph', 'P', this.propriétésDeParagraphe(base, taille, enListe) + (p.runs.length ? '' : this.propriétésDeTexte({ ...base, ...p.end })));
      const texte = `<text:p text:style-name="${style}">${this.morceaux(p, base, f)}</text:p>`;
      compteurs.length = Math.min(compteurs.length, niveau + (puce?.num ? 1 : 0));
      if (!enListe) return texte;
      const liste = f.styles.nom('liste', 'L', Array.from({ length: niveau + 1 }, (_, i) => this.niveauDeListe(i === niveau ? { ...base, bullet: puce } : { margin: 0, indent: 0 }, i + 1, tête)).join(''));
      let départ = '';
      if (puce?.num) {
        const n = compteurs[niveau] !== undefined ? compteurs[niveau] + 1 : (puce.start ?? 1);
        compteurs[niveau] = n;
        départ = ` text:start-value="${n}"`;
      }
      let xml = `<text:list-item${départ}>${texte}</text:list-item>`;
      for (let i = 0; i < niveau; i++) xml = `<text:list-item><text:list>${xml}</text:list></text:list-item>`;
      return `<text:list text:style-name="${liste}">${xml}</text:list>`;
    }).join('');
  }

  // ---------- Objets ----------

  private boîte(p: Placement): string {
    const taille = `svg:width="${enCm(p.w)}" svg:height="${enCm(p.h)}"`;
    if (!p.rot) return `${taille} svg:x="${enCm(p.cx - p.w / 2)}" svg:y="${enCm(p.cy - p.h / 2)}"`;
    const [x, y] = versLaPage({ ...p, flipH: false, flipV: false }, 0, 0);
    return `${taille} draw:transform="rotate (${-Math.round(p.rot * Math.PI / 180 * 1e6) / 1e6}) translate (${enCm(x)} ${enCm(y)})"`;
  }

  private action(o: SlideObject): string {
    if (!o.link) return '';
    const saut = { '#suivante': 'next-page', '#precedente': 'previous-page', '#premiere': 'first-page', '#derniere': 'last-page', '#fin': 'stop' }[o.link];
    const cible = saut ? null : this.lien(o.link);
    if (!saut && !cible) return '';
    return `<office:event-listeners><presentation:event-listener xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0" xmlns:dom="http://www.w3.org/2001/xml-events" script:event-name="dom:click" presentation:action="${saut ?? 'show'}"${cible ? ` xlink:href="${échapper(cible)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onRequest"` : ''}/></office:event-listeners>`;
  }

  objet(o: SlideObject, f: Feuille, groupe?: Placement): string {
    const p = placement(o, groupe);
    const id = f.visés.has(o.id) ? ` xml:id="${nomDeStyle(`o_${o.id}`)}" draw:id="${nomDeStyle(`o_${o.id}`)}"` : '';
    const commun = (style = ''): string => `${o.name ? ` draw:name="${échapper(o.name)}"` : ''}${style}${id} draw:layer="${f.couche}"${o.hidden ? ' draw:display="none"' : ''}`;
    const rôle = (r: string): string => (o.ph && !groupe ? ` presentation:class="${r}" presentation:user-transformed="true"` : '');
    const suite = `${this.action(o)}${o.alt ? `<svg:desc>${échapper(o.alt)}</svg:desc>` : ''}`;
    switch (o.type) {
      case 'shape': return this.forme(o, p, f, commun, suite);
      case 'group': {
        const enfants = o.children.map((x) => this.objet({ ...x, ...(o.opacity !== undefined ? { opacity: (x.opacity ?? 1) * o.opacity } : {}) } as SlideObject, f, p)).join('');
        return enfants ? `<draw:g${commun()}>${suite}${enfants}</draw:g>` : '';
      }
      case 'image': {
        const image = this.image(o.src);
        if (!image) return '';
        // LibreOffice ne sait retourner une image que de gauche à droite : de haut en bas, c'est la même chose avec un demi-tour.
        if (p.flipV) Object.assign(p, { flipV: false, flipH: !p.flipH, rot: (p.rot + 180) % 360 });
        if (o.shape && o.shape !== 'rect') {
          const style = this.aspect(f, { ...o, fill: { type: 'picture', src: o.src } }, {});
          return `<draw:custom-shape${commun(` draw:style-name="${style}"`)} ${this.boîte(p)}>${suite}<text:p/>${this.géométrie({ shape: o.shape ?? 'rect', adj: o.adj, w: o.w, h: o.h }, p)}</draw:custom-shape>`;
        }
        const octets = dataUrlToBytes(this.médias.copies.get(o.src) ?? o.src)?.bytes;
        const taille = octets && readImageSize(octets);
        const [dx, dy] = octets ? densité(octets) : [96, 96];
        const rogner = o.crop && taille ? `rect(${[o.crop[1] * taille.height / dy, o.crop[2] * taille.width / dx, o.crop[3] * taille.height / dy, o.crop[0] * taille.width / dx].map((v) => enCm(v * 96)).join(', ')})` : undefined;
        const tr = this.trait(o.stroke, o.opacity ?? 1);
        const style = f.styles.nom('graphic', 'gr', `<style:graphic-properties${attributs({ ...tr.a, 'draw:fill': 'none', ...this.effets(o), 'fo:clip': rogner, 'draw:image-opacity': o.opacity !== undefined && o.opacity < 1 ? `${Math.round(o.opacity * 100)}%` : undefined, 'draw:luminance': o.brightness ? `${o.brightness}%` : undefined, 'draw:contrast': o.contrast ? `${o.contrast}%` : undefined, 'draw:color-mode': o.gray ? 'greyscale' : undefined, 'style:mirror': p.flipH ? 'horizontal' : undefined })}>${tr.dedans}</style:graphic-properties>`, { 'style:parent-style-name': 'standard' });
        return `<draw:frame${commun(` draw:style-name="${style}"`)} ${this.boîte(p)}${rôle('graphic')}><draw:image xlink:href="${image}" ${EN_LIGNE}/>${suite}</draw:frame>`;
      }
      case 'media': {
        const fichier = this.médias.son(o.src, 'Media');
        const aperçu = this.image(o.poster ?? IMAGE_UNIE);
        if (!fichier) return '';
        this.paquet.ajouter(fichier.nom, fichier.octets, fichier.mime);
        const params = Object.entries({ Loop: !!o.loop, Mute: false, VolumeDB: 0, Zoom: 'fit' }).map(([k, v]) => `<draw:param draw:name="${k}" draw:value="${v}"/>`).join('');
        return `<draw:frame${commun(` draw:style-name="${this.aspect(f, {}, {})}"`).replace(/ draw:name="[^"]*"/, '')} draw:name="${échapper(o.title || 'Média')}" ${this.boîte(p)}><draw:plugin xlink:href="${fichier.nom}" ${EN_LIGNE} draw:mime-type="application/vnd.sun.star.media">${params}</draw:plugin>${aperçu ? `<draw:image xlink:href="${aperçu}" ${EN_LIGNE}/>` : ''}${suite}</draw:frame>`;
      }
      case 'table':
        return `<draw:frame${commun(` draw:style-name="${this.aspect(f, {}, {})}"`)} ${this.boîte(p)}${rôle('table')}>${this.tableau(o, f)}${suite}</draw:frame>`;
      case 'chart': {
        const nom = `Object ${++this.objets}`;
        this.paquet.ajouter(`${nom}/`, new Uint8Array(), 'application/vnd.oasis.opendocument.chart');
        this.paquet.ajouter(`${nom}/content.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ESPACES_ODF} office:version="1.3">${this.graphique(o.chart, o.w, o.h, f.diapo)}</office:document-content>`, 'text/xml');
        return `<draw:frame${commun(` draw:style-name="${this.aspect(f, {}, {})}"`)} ${this.boîte(p)}${rôle('chart')}><draw:object xlink:href="./${nom}" ${EN_LIGNE}/>${suite}</draw:frame>`;
      }
    }
  }

  /** Un graphique sans fond propre, aux couleurs du thème, que LibreOffice montre comme nous. */
  private graphique(g: Graphique, w: number, h: number, diapo?: Slide): string {
    const accent = (i: number): string => enHex(i < 6 ? `accent${i + 1}` : `accent${i - 5}:35`, this.doc.theme);
    const circulaire = g.type === 'secteurs' || g.type === 'anneau';
    let xml = écrireGraphiqueOdf({ ...g, séries: g.séries.map((s, i) => ({ ...s, couleur: s.couleur ?? accent(i % 12) })) }, w, h);
    if (circulaire) xml = COULEURS_DE_SÉRIE.reduce((s, c, i) => s.replaceAll(`draw:fill-color="${c}"/>`, `draw:fill-color="${accent(i)}" draw:stroke="solid" svg:stroke-width="0.053cm" svg:stroke-color="${enHex(diapo?.background && typeof diapo.background === 'string' ? diapo.background : 'bg1', this.doc.theme)}"/>`), xml);
    const encre = diapo && fondSombre(this.doc, diapo) ? '#e6e6e6' : '#333333';
    const texte = (taille: number, gras = ''): string => `<style:text-properties fo:color="${encre}" fo:font-size="${taille}pt"${gras}/>`;
    const style = (nom: string, corps: string): string => `<style:style style:name="${nom}" style:family="chart">${corps}</style:style>`;
    return xml.replace('draw:fill="solid" draw:fill-color="#ffffff"/>', 'draw:fill="none"/>')
      .replace(/<style:text-properties fo:font-size="(\d+)pt"\/>/g, (_m, t: string) => texte(Number(t) - 2, ' fo:font-weight="bold"'))
      .replace(/(<style:chart-properties chart:display-label="true")([^>]*\/>)/g, `$1 chart:tick-marks-major-outer="false" chart:gap-width="60"$2<style:graphic-properties svg:stroke-width="0.026cm" svg:stroke-color="#8c8d8f"/>${texte(11)}`)
      .replace(/(chart:data-label-number="[^"]*"\/><style:graphic-properties[^>]*\/>)/g, `$1${texte(11)}`)
      .replace('</office:automatic-styles>', `${style('chLegende', `<style:graphic-properties draw:stroke="none" draw:fill="none"/>${texte(11)}`)}${style('chMur', '<style:graphic-properties draw:stroke="none" draw:fill="none"/>')}${style('chSens', '<style:chart-properties chart:visible="false" chart:reverse-direction="true"/>')}</office:automatic-styles>`)
      .replace('<chart:legend ', '<chart:legend chart:style-name="chLegende" ')
      .replace('</chart:axis>', `</chart:axis>${circulaire ? '<chart:axis chart:dimension="y" chart:name="primary-y" chart:style-name="chSens"/>' : ''}`)
      .replace('</chart:plot-area>', '<chart:wall chart:style-name="chMur"/></chart:plot-area>');
  }

  /** Le tracé d'une forme, dans un repère en centièmes de millimètre (LibreOffice y compte la zone de texte). */
  private géométrie(o: Pick<ShapeObject, 'shape' | 'adj' | 'path' | 'w' | 'h'>, p: Pick<Placement, 'flipH' | 'flipV'>): string {
    const [w, h] = [Math.max(o.w, 0.01), Math.max(o.h, 0.01)];
    const traits: Trait[] = o.path ? o.path.parts.map((t) => ({ ...t, d: étirer(t.d, w / o.path!.w, h / o.path!.h) })) : tracerForme(o.shape, w, h, o.adj);
    const c = (v: number): number => Math.round((v / 96) * 2540);
    const chemin = (tons: boolean): string => traits.map((t) => `${lireTracé(t.d).map(([l, v]) => [l, ...v.map(c)].join(' ')).join(' ')}${t.fond === false ? ' F' : ''}${t.trait === false ? ' S' : ''}${tons && t.ton ? (t.ton < 0 ? (t.ton > -0.3 ? ' I' : ' H') : t.ton < 0.3 ? ' K' : ' J') : ''} N`).join(' ');
    const zone = o.path ? [0, 0, w, h] : cadreDuTexte(o.shape, w, h, o.adj);
    const adj = o.path ? [] : proportions(formeDe(o.shape), o.adj);
    return `<draw:enhanced-geometry svg:viewBox="0 0 ${c(w)} ${c(h)}" draw:type="${o.path ? 'non-primitive' : `ooxml-${échapper(o.shape)}`}"${adj.length ? ` draw:modifiers="${adj.map((v) => Math.round(v)).join(' ')}"` : ''} draw:text-areas="${zone.map(c).join(' ')}"${p.flipH ? ' draw:mirror-horizontal="true"' : ''}${p.flipV ? ' draw:mirror-vertical="true"' : ''} draw:enhanced-path="${chemin(false)}"${traits.some((t) => t.ton) ? ` xmlns:drawooo="http://openoffice.org/2010/draw" drawooo:enhanced-path="${chemin(true)}"` : ''}/>`;
  }

  private forme(o: ShapeObject, p: Placement, f: Feuille, commun: (style?: string) => string, suite: string): string {
    const origine = f.diapo ? origineDe(this.doc, f.diapo, o) : {};
    const mise = miseEnPage(o.text, origine);
    if (estLigne(o.shape) && !o.path && estVideTexte(o.text)) return this.ligne(o, p, f, commun, suite);
    const texte = this.paragraphes(o.text, origine, f);
    const rôle = f.diapo && o.ph && !estPied(o.ph.type) ? rôleDe(o.ph.type) : undefined;
    const place = rôle ? dispositionDe(this.doc, f.diapo?.layout)?.places.find((x) => x.ph.type === o.ph!.type && x.ph.idx === o.ph!.idx) : undefined;
    const [fill, stroke] = [o.fill ?? place?.fill ?? null, o.stroke ?? place?.stroke ?? null];
    if (o.shape === 'rect' && !o.path && (o.textBox || rôle) && !p.flipH && !p.flipV) {
      const vide = estVideTexte(o.text);
      const parent = rôle && ['title', 'subtitle', 'outline'].includes(rôle) ? `${f.maître}-${rôle === 'outline' ? 'outline1' : rôle}` : undefined;
      const style = this.aspect(f, { ...o, fill, stroke }, this.miseEnPage(mise, o.h), mise, parent);
      const réservé = rôle ? ` presentation:class="${rôle}"${vide ? ' presentation:placeholder="true"' : ''} presentation:user-transformed="true"` : '';
      return `<draw:frame${commun(` ${parent ? 'presentation' : 'draw'}:style-name="${style}"`)} ${this.boîte(p)}${réservé}><draw:text-box>${vide && rôle ? '' : texte}</draw:text-box>${suite}</draw:frame>`;
    }
    const redressé = fill && typeof fill === 'object' && fill.type === 'gradient' && (p.flipH || p.flipV) ? { ...fill, angle: retourner(fill.angle, p.flipH, p.flipV) } : fill;
    const style = this.aspect(f, { ...o, fill: redressé, stroke }, this.miseEnPage(mise, o.h), mise);
    return `<draw:custom-shape${commun(` draw:style-name="${style}"`)} ${this.boîte(p)}>${suite}${texte || '<text:p/>'}${this.géométrie(o, p)}</draw:custom-shape>`;
  }

  /** Un emplacement de la page maîtresse, avec son texte d'exemple. */
  cadreDePlace(o: ShapeObject, p: Place, f: Feuille, rôle: string, dedans: string, parent: string): string {
    const style = this.aspect(f, { fill: p.fill ?? null, stroke: p.stroke ?? null }, this.miseEnPage(p.text, p.h), p.text, `${f.maître}-${parent}`);
    return `<draw:frame presentation:style-name="${style}" draw:layer="backgroundobjects" ${this.boîte(placement(o))} presentation:class="${rôle}" presentation:user-transformed="true"><draw:text-box>${dedans}</draw:text-box></draw:frame>`;
  }

  private ligne(o: ShapeObject, p: Placement, f: Feuille, commun: (style?: string) => string, suite: string): string {
    const style = this.aspect(f, { ...o, fill: null }, {});
    const points = lireTracé(tracerForme(o.shape, o.w, o.h, o.adj)[0].d).map(([l, v]): [string, number[]] => [l, v.flatMap((_, i) => (i % 2 ? [] : versLaPage(p, v[i], v[i + 1])))]);
    const [x1, y1] = points[0][1];
    const [x2, y2] = points[points.length - 1][1].slice(-2);
    const bouts = `svg:x1="${enCm(x1)}" svg:y1="${enCm(y1)}" svg:x2="${enCm(x2)}" svg:y2="${enCm(y2)}"`;
    const attache = (b: 'start' | 'end', a: ShapeObject['from']): string => (a && f.visés.has(a.id) ? ` draw:${b}-shape="${nomDeStyle(`o_${a.id}`)}" draw:${b}-glue-point="${[0, 3, 2, 1][a.site] ?? 0}"` : '');
    const attaches = attache('start', o.from) + attache('end', o.to);
    if (/^(line|lineInv)$/.test(o.shape) || (o.shape === 'straightConnector1' && !attaches)) return `<draw:line${commun(` draw:style-name="${style}"`)} ${bouts}>${suite}<text:p/></draw:line>`;
    const mm = (v: number): number => Math.round((v / 96) * 2540);
    const type = o.shape.startsWith('straight') ? 'line' : o.shape.startsWith('curved') ? 'curve' : 'standard';
    const xs = points.flatMap(([, v]) => v.filter((_, i) => !(i % 2)));
    const ys = points.flatMap(([, v]) => v.filter((_, i) => i % 2));
    const d = points.map(([l, v]) => l + v.map(mm).join(' ')).join('');
    return `<draw:connector${commun(` draw:style-name="${style}"`)} draw:type="${type}" ${bouts}${attaches} svg:d="${d}" svg:viewBox="0 0 ${mm(Math.max(...xs) - Math.min(...xs)) + 1} ${mm(Math.max(...ys) - Math.min(...ys)) + 1}">${suite}<text:p/></draw:connector>`;
  }

  private tableau(t: TableObject, f: Feuille): string {
    const colonnes = t.cols.map((w) => `<table:table-column table:style-name="${f.styles.nom('table-column', 'co', `<style:table-column-properties style:column-width="${enCm(w)}" style:use-optimal-column-width="false"/>`)}"/>`).join('');
    const rangs = t.rows.map((r, i) => {
      const cellules = r.cells.map((cel, j) => {
        if (cel.merged) return '<table:covered-table-cell/>';
        const a = aspectDeCellule(t, i, j);
        const [bas, droite] = [i + (cel.rowspan ?? 1), j + (cel.colspan ?? 1)];
        const bord = (côté: 'l' | 't' | 'r' | 'b', vi: number, vj: number, opposé: 'l' | 't' | 'r' | 'b'): string => {
          const v = t.rows[vi]?.cells[vj];
          const s = v && !v.merged ? traitCommun(a.borders[côté], aspectDeCellule(t, vi, vj).borders[opposé], cel.borders?.[côté] !== undefined, v.borders?.[opposé] !== undefined) : a.borders[côté];
          return s ? `${pt(s.width * 0.75)} ${s.dash && s.dash !== 'solid' ? 'dashed' : 'solid'} ${this.couleur(s.color).hex}` : 'none';
        };
        const bords = attributs({ 'fo:border-left': bord('l', i, j - 1, 'r'), 'fo:border-right': bord('r', i, droite, 'l'), 'fo:border-top': bord('t', i - 1, j, 'b'), 'fo:border-bottom': bord('b', bas, j, 't') });
        const fd = this.fond(a.fill);
        const [g, h, d, b] = cel.text.inset ?? [9.6, 4.8, 9.6, 4.8];
        const marges = attributs({ 'fo:padding-left': enCm(g), 'fo:padding-top': enCm(h), 'fo:padding-right': enCm(d), 'fo:padding-bottom': enCm(b) });
        const style = f.styles.nom('table-cell', 'ce', `<loext:graphic-properties${attributs({ ...fd.a, 'draw:textarea-vertical-align': cel.text.anchor ?? 'top' })}${marges}>${fd.dedans}</loext:graphic-properties><style:table-cell-properties${typeof a.fill === 'string' ? ` fo:background-color="${this.couleur(a.fill).hex}"` : ''}${bords} style:vertical-align="${cel.text.anchor ?? 'top'}"${marges}/><style:paragraph-properties${bords}/>`);
        const fusion = attributs({ 'table:number-columns-spanned': (cel.colspan ?? 1) > 1 || (cel.rowspan ?? 1) > 1 ? (cel.colspan ?? 1) : undefined, 'table:number-rows-spanned': (cel.colspan ?? 1) > 1 || (cel.rowspan ?? 1) > 1 ? (cel.rowspan ?? 1) : undefined });
        return `<table:table-cell table:style-name="${style}"${fusion}>${this.paragraphes(cel.text, { cellule: a.style }, f)}</table:table-cell>`;
      }).join('');
      return `<table:table-row table:style-name="${f.styles.nom('table-row', 'ro', `<style:table-row-properties style:row-height="${enCm(r.h)}" style:use-optimal-row-height="false"/>`)}">${cellules}</table:table-row>`;
    }).join('');
    return `<table:table>${colonnes}${rangs}</table:table>`;
  }

  // ---------- Transitions et animations ----------

  animations(d: Slide, page: string): string {
    const t = d.transition;
    const passage = t?.type ? transitionOdf(t) : null;
    const xml = passage ? `<anim:par smil:begin="${page}.begin"><anim:transitionFilter smil:dur="${passage.durée}" smil:type="${passage.type}" smil:subtype="${passage.sous}"${passage.envers ? ' smil:direction="reverse"' : ''}/></anim:par>` : '';
    const anims = (d.anims ?? []).filter((a) => [...tousLesObjets(d.objects)].some((o) => o.id === a.target));
    if (!xml && !anims.length) return '';
    // Un clic contient des groupes qui se suivent ; chaque groupe contient des effets simultanés.
    const clics: { début: number; effets: Anim[] }[][] = [];
    for (const a of anims) {
      if (a.trigger === 'click' || !clics.length) clics.push([{ début: 0, effets: [] }]);
      const clic = clics[clics.length - 1];
      let bloc = clic[clic.length - 1];
      if (a.trigger === 'after' && bloc.effets.length) clic.push((bloc = { début: bloc.début + Math.max(...bloc.effets.map((x) => (x.delay ?? 0) + x.duration)), effets: [] }));
      bloc.effets.push(a);
    }
    const suite = clics.map((clic) => `<anim:par smil:begin="next" smil:fill="hold">${clic.map((b) => `<anim:par smil:begin="${secondes(b.début)}" smil:fill="hold">${b.effets.map(effetOdf).join('')}</anim:par>`).join('')}</anim:par>`).join('');
    return `<anim:par smil:dur="indefinite" smil:restart="never" presentation:node-type="timing-root">${xml}<anim:seq smil:dur="indefinite" presentation:node-type="main-sequence">${suite}</anim:seq></anim:par>`;
  }
}

function transitionOdf(t: Transition): { type: string; sous: string; envers: boolean; durée: string } | null {
  const x = TRANSITIONS_ODF.find(([type, dir]) => type === t.type && dir === (t.dir ?? dir)) ?? TRANSITIONS_ODF.find(([type]) => type === t.type);
  return x ? { type: x[2], sous: x[3], envers: !!x[4], durée: t.type === 'cut' ? '0.01s' : secondes(Math.max(50, t.duration)) } : null;
}

function effetOdf(a: Anim): string {
  const cible = `smil:targetElement="${nomDeStyle(`o_${a.target}`)}"`;
  const dur = secondes(Math.max(1, a.duration));
  const sortie = a.kind === 'exit';
  const visible = (v: string, début: number): string => `<anim:set smil:begin="${secondes(début)}" smil:dur="0.001s" smil:fill="hold" ${cible} smil:attributeName="visibility" smil:to="${v}"/>`;
  const filtre = (type: string, sous: string, envers = false): string => `<anim:transitionFilter smil:dur="${dur}" ${cible} smil:type="${type}" smil:subtype="${sous}"${envers ? ' smil:direction="reverse"' : ''}${sortie ? ' smil:mode="out"' : ''}/>`;
  const animer = (attribut: string, de: string, à: string): string => `<anim:animate smil:dur="${dur}" smil:fill="hold" ${cible} smil:attributeName="${attribut}" smil:values="${sortie ? `${à};${de}` : `${de};${à}`}" smil:keyTimes="0;1"/>`;
  const tourner = (degrés: number, plus = ''): string => `<anim:animateTransform smil:dur="${dur}" smil:fill="hold"${plus} ${cible} smil:attributeName="transform" svg:type="rotate" smil:by="${degrés}"/>`;
  const dir = a.dir ?? 'd';
  let corps: string;
  if (a.kind === 'emph') {
    corps = a.effect === 'spin' ? tourner(360) : a.effect === 'teeter' ? tourner(6, ' smil:autoReverse="true"') : a.effect === 'color' ? `<anim:animateColor smil:dur="${dur}" smil:fill="hold" ${cible} smil:attributeName="color" smil:to="#c9211e" anim:color-interpolation="rgb"/>`
      : a.effect === 'blink' ? `<anim:animate smil:dur="${dur}" ${cible} smil:attributeName="visibility" smil:values="hidden;visible" smil:keyTimes="0;0.5" smil:calcMode="discrete"/>`
        : `<anim:animateTransform smil:dur="${dur}" smil:fill="hold"${a.effect === 'grow' ? '' : ' smil:autoReverse="true"'} ${cible} smil:attributeName="transform" svg:type="scale" smil:to="${a.effect === 'grow' ? '1.5,1.5' : '1.05,1.05'}"/>`;
  } else {
    const bord = { l: ['x', '0-width/2', 'x'], r: ['x', '1+width/2', 'x'], u: ['y', '0-height/2', 'y'], d: ['y', '1+height/2', 'y'] }[dir] as [string, string, string];
    corps = a.effect === 'appear' ? '' : a.effect === 'fly' ? animer(...bord) : a.effect === 'wipe' ? filtre('barWipe', dir === 'l' || dir === 'r' ? 'leftToRight' : 'topToBottom', dir === 'r' || dir === 'd') : a.effect === 'split' ? filtre('barnDoorWipe', 'vertical')
      : a.effect === 'zoom' ? animer('width', '0', 'width') + animer('height', '0', 'height') : filtre('fade', 'crossfade') + (a.effect === 'float' ? animer('y', dir === 'u' ? 'y-0.1' : 'y+0.1', 'y') : a.effect === 'bounce' ? animer('y', 'y-0.2', 'y') : a.effect === 'spin' ? tourner(360) : '');
    corps = sortie ? corps + visible('hidden', a.effect === 'appear' ? 0 : a.duration - 1) : visible('visible', 0) + corps;
  }
  const préréglage = EFFETS_ODF.find(([g, e]) => g === a.kind && e === a.effect)?.[2] ?? `ooo-${a.kind === 'entr' ? 'entrance-fade-in' : sortie ? 'exit-fade-out' : 'emphasis-flicker'}`;
  const sous = /^(fly|wipe)$/.test(a.effect) ? ` presentation:preset-sub-type="${CÔTÉS_ODF[dir]}"` : a.effect === 'split' ? ' presentation:preset-sub-type="vertical-in"' : a.effect === 'zoom' ? ' presentation:preset-sub-type="in"' : '';
  return `<anim:par smil:begin="${secondes(a.delay ?? 0)}" smil:fill="hold" presentation:node-type="${{ click: 'on-click', with: 'with-previous', after: 'after-previous' }[a.trigger]}" presentation:preset-class="${{ entr: 'entrance', exit: 'exit', emph: 'emphasis' }[a.kind]}" presentation:preset-id="${préréglage}"${sous}>${corps}</anim:par>`;
}

/** Les objets que visent une animation ou un connecteur : eux seuls portent un identifiant. */
function visés(d: Slide): Set<string> {
  const v = new Set((d.anims ?? []).map((a) => a.target));
  for (const o of tousLesObjets(d.objects)) if (o.type === 'shape') for (const a of [o.from, o.to]) if (a) v.add(a.id);
  return v;
}

export async function exporterOdp(doc: SlidesDoc, titre: string): Promise<Uint8Array> {
  const r = new RédacteurOdp(doc, await Médiathèque.préparer(doc));
  const dispositions: SlideLayout[] = doc.layouts.length ? doc.layouts : fabriquerDispositions('simple', doc.width, doc.height);
  const [W, H] = [doc.width, doc.height];

  // ----- Pages maîtresses : une par disposition -----
  const maîtres = new Map<string, string>();
  for (const l of dispositions) {
    let nom = l.name.trim() || 'Disposition';
    for (let i = 2; [...maîtres.values()].includes(nom); i++) nom = `${l.name} ${i}`;
    maîtres.set(l.id, nom);
  }
  const auto = new Styles('M');
  const communs: string[] = [];
  const pageDeFond = (f: Fill, styles: Styles, plus: Attributs = {}): string => {
    const x = r.fond(f);
    return styles.nom('drawing-page', 'dp', `<style:drawing-page-properties${attributs({ 'draw:background-size': 'border', ...x.a, ...plus })}>${x.dedans}</style:drawing-page-properties>`);
  };
  const couleurs = `<loext:theme loext:name="${échapper(doc.theme.name)}"><loext:theme-colors loext:name="${échapper(doc.theme.name)}">${Object.entries(COULEURS_ODF).map(([k, n]) => `<loext:color loext:name="${n}" loext:color="${doc.theme.colors[k as keyof typeof COULEURS_ODF]}"/>`).join('')}</loext:theme-colors></loext:theme>`;
  const maîtresses = dispositions.map((l) => {
    const affiché = maîtres.get(l.id)!;
    const nom = nomDeStyle(affiché);
    const f: Feuille = { styles: auto, maître: nom, couche: 'backgroundobjects', visés: new Set() };
    const place = (famille: string): Place | undefined => l.places.find((p) => (famille === 'subTitle' ? p.ph.type === 'subTitle' : p.ph.type !== 'subTitle' && familleDePlace(p.ph.type) === famille));
    const style = (suffixe: string, corps: string, parent?: string): void => void communs.push(`<style:style style:name="${nom}-${suffixe}" style:display-name="${échapper(`${affiché}-${suffixe}`)}" style:family="presentation"${parent ? ` style:parent-style-name="${nom}-${parent}"` : ''}>${corps}</style:style>`);
    const mise = (p: Place | undefined, liste = ''): string => `<style:graphic-properties draw:stroke="none" draw:fill="none"${attributs({ 'draw:textarea-vertical-align': p?.text.anchor ?? 'top', 'draw:auto-grow-height': 'false', 'style:shrink-to-fit': p?.text.fit === 'shrink' ? 'true' : 'false' })}>${liste}</style:graphic-properties>`;
    const texte = (n: LevelStyle, enListe: boolean): string => r.propriétésDeParagraphe(n, n.size ?? 18, enListe) + r.propriétésDeTexte(n);
    const [titreDuMaître, sousTitre, corps] = [place('title'), place('subTitle'), place('body')];
    style('title', mise(titreDuMaître) + texte(titreDuMaître?.text.levels?.[0] ?? { font: '+titre', size: 32 }, false));
    style('subtitle', mise(sousTitre) + texte(sousTitre?.text.levels?.[0] ?? { size: 20 }, false));
    const niveaux = Array.from({ length: 9 }, (_, i): LevelStyle => corps?.text.levels?.[i] ?? corps?.text.levels?.[corps.text.levels.length - 1] ?? { size: 18 });
    niveaux.forEach((n, i) => style(`outline${i + 1}`, (i ? '' : mise(corps, `<text:list-style style:name="${nom}-outline1">${niveaux.map((x, k) => r.niveauDeListe(x, k + 1)).join('')}</text:list-style>`)) + texte(n, true), i ? `outline${i}` : undefined));
    style('notes', `<style:graphic-properties draw:stroke="none" draw:fill="none"/>${texte({ size: 14 }, false)}`);
    style('background', '<style:graphic-properties draw:stroke="none" draw:fill="none"/>');
    style('backgroundobjects', '<style:graphic-properties draw:shadow="hidden"/>');
    const places = l.places.map((p) => {
      const rôle = rôleDe(p.ph.type);
      const base = p.text.levels?.[0] ?? {};
      const contenu = { 'date-time': '<presentation:date-time/>', footer: '<presentation:footer/>', 'page-number': '<text:page-number>&lt;numéro&gt;</text:page-number>' }[rôle];
      const enListe = !contenu && !!base.bullet;
      const p1 = auto.nom('paragraph', 'P', r.propriétésDeParagraphe(base, base.size ?? 18, enListe));
      const t1 = auto.nom('text', 'T', r.propriétésDeTexte(base));
      const ligne = `<text:p text:style-name="${p1}"><text:span text:style-name="${t1}">${contenu ?? échapper(p.prompt ?? '')}</text:span></text:p>`;
      const dedans = enListe ? `<text:list text:style-name="${auto.nom('liste', 'L', r.niveauDeListe(base, 1))}"><text:list-item>${ligne}</text:list-item></text:list>` : ligne;
      const o: ShapeObject = { id: '', type: 'shape', shape: 'rect', textBox: true, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot, fill: null, stroke: null };
      return r.cadreDePlace(o, p, f, rôle, dedans, contenu ? 'backgroundobjects' : rôle === 'title' || rôle === 'subtitle' ? rôle : 'outline1');
    }).join('');
    const décor = l.objects.map((o) => r.objet(o, f)).join('');
    return `<style:master-page style:name="${nom}" style:display-name="${échapper(affiché)}" style:page-layout-name="PM1" draw:style-name="${pageDeFond(l.background ?? doc.background ?? 'bg1', auto)}">${couleurs}${décor}${places}<presentation:notes style:page-layout-name="PM2"><draw:page-thumbnail presentation:style-name="${nom}-title" draw:layer="backgroundobjects" svg:width="15cm" svg:height="${enCm((15 / 2.54) * 96 * (H / W))}" svg:x="3cm" svg:y="2cm" presentation:class="page"/><draw:frame presentation:style-name="${nom}-notes" draw:layer="backgroundobjects" svg:width="16.8cm" svg:height="13.4cm" svg:x="2.1cm" svg:y="14.1cm" presentation:class="notes" presentation:placeholder="true"><draw:text-box/></draw:frame></presentation:notes></style:master-page>`;
  }).join('');

  // ----- Diapositives -----
  const styles = new Styles('');
  const [pieds, dates] = [new Map<string, string>(), new Map<string, string>()];
  const nommer = (m: Map<string, string>, texte: string, p: string): string => { if (!m.has(texte)) m.set(texte, `${p}${m.size + 1}`); return m.get(texte)!; };
  for (const [i, d] of doc.slides.entries()) {
    const nom = titreDe(d).replace(/[#.]/g, ' ').trim().slice(0, 60);
    r.pages.set(d.id, nom && ![...r.pages.values()].includes(nom) ? nom : nom ? `${nom} (${i + 1})` : `page${i + 1}`);
  }
  const pages = doc.slides.map((d, i) => {
    const maître = maîtres.get(d.layout ?? '') ?? maîtres.get(dispositions.find((l) => l.kind === 'blank')?.id ?? '') ?? [...maîtres.values()][0];
    const id = `page_${i + 1}`;
    const f: Feuille = { styles, maître: nomDeStyle(maître), couche: 'layout', diapo: d, visés: visés(d) };
    const pied = (type: string): ShapeObject | undefined => d.objects.find((o): o is ShapeObject => o.type === 'shape' && o.ph?.type === type);
    const [dt, ftr, num] = [pied('dt'), pied('ftr'), pied('sldNum')];
    const auto = dt?.text?.paragraphs.some((p) => p.runs.some((x) => x.field === 'date'));
    const t = d.transition;
    const passage = t?.type ? transitionOdf(t) : null;
    const style = pageDeFond(d.background ?? null, styles, {
      ...(d.background ? {} : { 'draw:fill': undefined, 'draw:background-size': undefined }), 'presentation:background-visible': 'true', 'presentation:background-objects-visible': d.noDecor ? 'false' : 'true', 'presentation:visibility': d.hidden ? 'hidden' : undefined,
      'presentation:display-footer': ftr ? 'true' : 'false', 'presentation:display-page-number': num ? 'true' : 'false', 'presentation:display-date-time': dt ? 'true' : 'false', 'presentation:transition-type': t?.after !== undefined ? 'automatic' : undefined, 'presentation:duration': t?.after !== undefined ? `PT${Math.round(t.after) / 1000}S` : undefined,
      'presentation:transition-speed': passage ? (t!.duration <= 450 ? 'fast' : t!.duration <= 850 ? 'medium' : 'slow') : undefined, 'smil:type': passage?.type, 'smil:subtype': passage?.sous, 'smil:direction': passage?.envers ? 'reverse' : undefined,
    });
    const décl = attributs({ 'presentation:use-footer-name': ftr ? nommer(pieds, texteDe(ftr.text), 'pied') : undefined, 'presentation:use-date-time-name': dt ? nommer(dates, auto ? '' : texteDe(dt.text), 'date') : undefined });
    const objets = d.objects.filter((o) => !(o.ph && estPied(o.ph.type))).map((o) => r.objet(o, f)).join('');
    const notes = `<presentation:notes><draw:page-thumbnail draw:layer="layout" svg:width="15cm" svg:height="${enCm((15 / 2.54) * 96 * (H / W))}" svg:x="3cm" svg:y="2cm" draw:page-number="${i + 1}" presentation:class="page"/><draw:frame presentation:style-name="${f.maître}-notes" draw:layer="layout" svg:width="16.8cm" svg:height="13.4cm" svg:x="2.1cm" svg:y="14.1cm" presentation:class="notes"${d.notes ? '' : ' presentation:placeholder="true"'}><draw:text-box>${(d.notes ?? '').split('\n').filter((_, k, l) => l.length > 1 || l[k]).map((x) => `<text:p>${échapper(x)}</text:p>`).join('')}</draw:text-box></draw:frame></presentation:notes>`;
    return `<draw:page draw:name="${échapper(r.pages.get(d.id)!)}" draw:style-name="${style}" draw:master-page-name="${f.maître}"${décl} xml:id="${id}" draw:id="${id}">${objets}${r.animations(d, id)}${notes}</draw:page>`;
  }).join('');
  const déclarations = [...pieds].map(([texte, nom]) => `<presentation:footer-decl presentation:name="${nom}">${échapper(texte)}</presentation:footer-decl>`).join('') + [...dates].map(([texte, nom]) => (texte ? `<presentation:date-time-decl presentation:name="${nom}" presentation:source="fixed">${échapper(texte)}</presentation:date-time-decl>` : `<presentation:date-time-decl presentation:name="${nom}" presentation:source="current-date" style:data-style-name="D1"/>`)).join('');
  let sections = '';
  for (const [i, d] of doc.slides.entries()) {
    if (d.section !== undefined || (!i && doc.slides.some((x) => x.section !== undefined))) sections += `${sections ? '</loext:section>' : ''}<loext:section loext:name="${échapper(d.section ?? 'Début')}" loext:identifier="{7E107E10-0000-4000-8000-${String(i + 1).padStart(12, '0')}}">`;
    if (sections) sections += `<loext:section-slide loext:name="${échapper(r.pages.get(d.id)!)}"/>`;
  }
  if (sections) sections = `<loext:section-list>${sections}</loext:section></loext:section-list>`;
  const réglages = doc.loop ? '<presentation:settings presentation:endless="true" presentation:pause="PT0S" presentation:mouse-visible="false"/>' : '<presentation:settings presentation:mouse-visible="false"/>';

  const page = (nom: string, w: number, h: number): string => `<style:page-layout style:name="${nom}"><style:page-layout-properties fo:margin-top="0cm" fo:margin-bottom="0cm" fo:margin-left="0cm" fo:margin-right="0cm" fo:page-width="${enCm(w)}" fo:page-height="${enCm(h)}" style:print-orientation="${w >= h ? 'landscape' : 'portrait'}"/></style:page-layout>`;
  const défaut = `<style:default-style style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none" fo:wrap-option="wrap"/><style:paragraph-properties style:writing-mode="lr-tb"/>${r.propriétésDeTexte({}).replace('<style:text-properties', '<style:text-properties fo:language="fr" fo:country="FR"')}</style:default-style>`;
  const couches = `<draw:layer-set>${['layout', 'background', 'backgroundobjects', 'controls', 'measurelines'].map((n) => `<draw:layer draw:name="${n}"/>`).join('')}</draw:layer-set>`;
  const dateFrançaise = '<number:date-style style:name="D1" number:automatic-order="true"><number:day number:style="long"/><number:text>/</number:text><number:month number:style="long"/><number:text>/</number:text><number:year number:style="long"/></number:date-style>';
  return r.paquet.construire({
    titre,
    contenu: `<office:automatic-styles>${dateFrançaise}${styles.xml.join('')}</office:automatic-styles><office:body><office:presentation>${déclarations}${pages}${sections}${réglages}</office:presentation></office:body>`,
    styles: `<office:styles>${r.définitions}${défaut}<style:style style:name="standard" style:family="graphic"/>${communs.join('')}</office:styles><office:automatic-styles>${page('PM1', W, H)}${page('PM2', 793.7, 1122.5)}${auto.xml.join('')}</office:automatic-styles><office:master-styles>${couches}${maîtresses}</office:master-styles>`,
  });
}

export default exporterOdp;
