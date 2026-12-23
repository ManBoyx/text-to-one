import { luminance } from '../../shared/themes';
import { dataUrlToBytes, readImageSize } from '../images';
import { enPixels, enPoints, type DocumentOdf } from '../odf/paquet';
import { attr, attrNombre, enfants, premier } from '../xml';
import { CLÉS_DE_COULEUR, enHex, nettoyerCouleur, avecOpacité, type CléDeCouleur, type Couleur, type Thème } from './couleurs';
import { MARGES_DE_TEXTE, sansVide, type Bullet, type Fill, type LevelStyle, type LineEnd, type NumStyle, type RunStyle, type Shadow, type Stroke, type TextLayout } from './model';
import { COULEURS_ODF, POINTES, TIRETÉS, densité } from './odp-commun';
import { nettoyerPolice } from './ttp';

/** Les styles d'OpenDocument : retrouver ce que vaut un style une fois ses parents remontés, et le dire à notre façon. */

type Propriétés = Record<string, string>;
/** Propriétés réunies : graphique, paragraphe, texte, cellule (ou rangée, colonne) et page. */
export interface Aspect { g: Propriétés; p: Propriétés; t: Propriétés; c: Propriétés; d: Propriétés; liste?: Element }
export const RIEN: Aspect = { g: {}, p: {}, t: {}, c: {}, d: {} };

const GENRES: Record<string, keyof Omit<Aspect, 'liste'>> = { 'graphic-properties': 'g', 'paragraph-properties': 'p', 'text-properties': 't', 'table-cell-properties': 'c', 'table-column-properties': 'c', 'table-row-properties': 'c', 'drawing-page-properties': 'd' };
const QUATRE: Record<string, string[]> = { padding: ['left', 'top', 'right', 'bottom'], border: ['left', 'top', 'right', 'bottom'], margin: ['left', 'top', 'right', 'bottom'] };
const CLÉS_ODF = Object.fromEntries(Object.entries(COULEURS_ODF).map(([k, v]) => [v, k])) as Record<string, CléDeCouleur>;

/** « #abc », « #AABBCC » → « #aabbcc ». */
export const hexOdf = (v: string | null | undefined): string | undefined => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v?.trim() ?? '');
  return m ? `#${(m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]).toLowerCase()}` : undefined;
};
const pourcent = (v: string | undefined): number | undefined => { const m = /^(-?[\d.]+)%$/.exec(v?.trim() ?? ''); return m ? Number(m[1]) : undefined; };
const arrondi = (n: number, k = 100): number => Math.round(n * k) / k;

export class Styles {
  private readonly styles = new Map<string, Element>();
  private readonly listes = new Map<string, Element>();
  private readonly dessins = new Map<string, Element>();
  private readonly polices = new Map<string, string>();
  private readonly connus = new Map<string, Aspect>();
  /** Faux quand le fichier ne dit rien de son thème : ses couleurs restent alors écrites en clair. */
  thèmeConnu = false;

  constructor(private readonly odf: DocumentOdf, racines: (Element | null | undefined)[], public thème: Thème) {
    for (const racine of racines) {
      if (!racine) continue;
      for (const f of enfants(premier(racine, 'font-face-decls'), 'font-face')) this.polices.set(attr(f, 'name') ?? '', attr(f, 'font-family') ?? attr(f, 'name') ?? '');
      for (const bloc of ['styles', 'automatic-styles']) for (const e of enfants(premier(racine, bloc))) {
        const nom = attr(e, 'name') ?? '';
        if (e.localName === 'style') this.styles.set(`${attr(e, 'family')}|${nom}`, e);
        else if (e.localName === 'default-style') this.styles.set(`${attr(e, 'family')}|`, e);
        else if (e.localName === 'list-style') this.listes.set(nom, e);
        else if (/^(gradient|fill-image|hatch|marker|stroke-dash|opacity|table-template|page-layout)$/.test(e.localName)) this.dessins.set(`${e.localName}|${nom}`, e);
      }
    }
  }
  /** Change le thème : ce qui a été calculé avec l'ancien ne vaut plus. */
  prendre(thème: Thème, connu: boolean): void { this.thème = thème; this.thèmeConnu = connu; this.connus.clear(); }
  dessin(genre: string, nom: string | null | undefined): Element | undefined { return nom ? this.dessins.get(`${genre}|${nom}`) : undefined; }
  liste(nom: string | null | undefined): Element | undefined { return nom ? this.listes.get(nom) : undefined; }
  a(famille: string, nom: string | null | undefined): boolean { return !!nom && this.styles.has(`${famille}|${nom}`); }
  * élémentsDe(famille: string): Generator<Element> { for (const [clé, e] of this.styles) if (clé.startsWith(`${famille}|`)) yield e; }

  /** Un style avec tout ce qu'il hérite, posé sur `base`. */
  aspect(famille: string, nom: string | null | undefined, base?: Aspect, profondeur = 0): Aspect {
    if (base) return this.poser(base, famille, nom, profondeur);
    const clé = `${famille}|${nom ?? ''}`;
    const connu = this.connus.get(clé);
    if (connu) return connu;
    const défaut = famille === 'graphic' || famille === 'presentation' ? this.styles.get('graphic|') : undefined;
    const a = this.poser(défaut ? this.ajouter(RIEN, défaut) : RIEN, famille, nom, 0);
    this.connus.set(clé, a);
    return a;
  }
  private poser(base: Aspect, famille: string, nom: string | null | undefined, profondeur: number): Aspect {
    const e = nom ? this.styles.get(`${famille}|${nom}`) : undefined;
    if (!e || profondeur > 30) return base;
    const parent = attr(e, 'parent-style-name');
    const dessous = parent && parent !== nom ? this.poser(this.a(famille, parent) || !this.a('graphic', parent) ? base : this.poser(base, 'graphic', parent, profondeur + 1), famille, parent, profondeur + 1) : base;
    return this.ajouter(dessous, e);
  }

  private ajouter(base: Aspect, style: Element): Aspect {
    const r: Aspect = { g: { ...base.g }, p: { ...base.p }, t: { ...base.t }, c: { ...base.c }, d: { ...base.d }, ...(base.liste ? { liste: base.liste } : {}) };
    const liste = attr(style, 'list-style-name');
    if (liste) r.liste = this.listes.get(liste) ?? r.liste;
    for (const bloc of enfants(style)) {
      const genre = GENRES[bloc.localName];
      if (!genre) continue;
      const cible = r[genre];
      for (const { localName: nom, value } of Array.from(bloc.attributes)) {
        if (QUATRE[nom]) for (const côté of QUATRE[nom]) cible[`${nom}-${côté}`] = value;
        else if (nom === 'font-size' && value.endsWith('%')) cible[nom] = `${((enPoints(cible[nom]) ?? 18) * Number.parseFloat(value)) / 100}pt`;
        else cible[nom] = value;
        // Une couleur écrite remplace celle, automatique ou du thème, qui venait du parent.
        if (nom === 'color') { delete cible['use-window-font-color']; delete cible['!color']; }
        if (nom === 'font-name') delete cible['font-family'];
        if (nom === 'fill-color') delete cible['!fill-color'];
        if (nom === 'stroke-color') delete cible['!stroke-color'];
      }
      if (attr(bloc, 'use-window-font-color') === 'true') delete cible['!color'];
      for (const e of enfants(bloc)) {
        const couleur = { 'char-complex-color': '!color', 'fill-complex-color': '!fill-color', 'stroke-complex-color': '!stroke-color' }[e.localName];
        const c = couleur && this.deThème(e, cible[couleur.slice(1)]);
        if (c) cible[couleur] = c;
        if (e.localName === 'list-style') r.liste = e;
        if (e.localName === 'columns') { cible['column-count'] = attr(e, 'column-count') ?? '1'; }
      }
    }
    return r;
  }

  // ---------- Couleurs, fonds et traits ----------

  /** La couleur du thème derrière une couleur écrite, si elles s'accordent. */
  private deThème(e: Element, écrite: string | undefined): Couleur | undefined {
    const base = CLÉS_ODF[attr(e, 'theme-type') ?? ''];
    if (!base || !this.thèmeConnu) return undefined;
    let [mod, off, autre] = [1, 0, false];
    for (const t of enfants(e, 'transformation')) {
      const v = (attrNombre(t, 'value') ?? 0) / 10000;
      const type = attr(t, 'type');
      if (type === 'lummod') mod *= v;
      else if (type === 'lumoff') off += v;
      else if (type !== 'alpha') autre = true;
    }
    if (autre || (off && Math.abs(mod + off - 1) > 0.02)) return undefined;
    const c = `${base}${off ? `:${Math.round(off * 100)}` : mod < 1 ? `:${Math.round((mod - 1) * 100)}` : ''}`;
    const [vue, dite] = [enHex(c, this.thème), hexOdf(écrite)];
    const écart = dite ? Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(vue.slice(i, i + 2), 16) - parseInt(dite.slice(i, i + 2), 16)))) : 0;
    return écart > 6 ? undefined : c;
  }
  private avec(c: Couleur, opacité: number | undefined): Couleur { return opacité !== undefined && opacité < 99.5 ? avecOpacité(c, Math.max(0, opacité)) : c; }
  couleur(p: Propriétés, clé: string): Couleur | undefined { return p[`!${clé}`] ?? hexOdf(p[clé]); }

  fond(p: Propriétés, siRien: Fill = null): Fill {
    const genre = p.fill ?? (siRien ? 'solid' : 'none');
    const opacité = pourcent(p.opacity);
    if (genre === 'solid') {
      const c = this.couleur(p, 'fill-color') ?? '#729fcf';
      const voile = this.dessin('opacity', p['opacity-name']);
      if (voile) {
        const [a, b] = [pourcent(attr(voile, 'start') ?? '') ?? 100, pourcent(attr(voile, 'end') ?? '') ?? 100];
        const radial = /radial|ellipsoid|square|rectangular/.test(attr(voile, 'style') ?? '');
        return { type: 'gradient', angle: this.angle(voile), ...(radial ? { radial } : {}), stops: [{ pos: 0, color: this.avec(c, radial ? b : a) }, { pos: 100, color: this.avec(c, radial ? a : b) }] };
      }
      return this.avec(c, opacité);
    }
    if (genre === 'gradient') {
      const d = this.dessin('gradient', p['fill-gradient-name']);
      return d ? this.dégradé(d, opacité) : this.couleur(p, 'fill-color') ?? null;
    }
    if (genre === 'hatch') {
      const c = hexOdf(attr(this.dessin('hatch', p['fill-hatch-name']), 'color')) ?? '#808080';
      const dessous = p['fill-hatch-solid'] === 'true' ? this.couleur(p, 'fill-color') : undefined;
      return dessous ?? avecOpacité(c, 25);
    }
    if (genre === 'bitmap') {
      const e = this.dessin('fill-image', p['fill-image-name']);
      const src = e && this.odf.image(e);
      if (src) return sansVide({ type: 'picture' as const, src, tile: p.repeat === 'repeat' ? true : undefined, opacity: opacité !== undefined && opacité < 99.5 ? opacité / 100 : undefined });
      return this.couleur(p, 'fill-color') ?? null;
    }
    return null;
  }
  private angle(e: Element): number {
    const brut = attr(e, 'angle') ?? '0';
    // Les anciens fichiers comptent en dixièmes de degré, sans unité.
    const degrés = /^-?[\d.]+$/.test(brut) ? Number(brut) / 10 : /rad$/.test(brut) ? (Number.parseFloat(brut) * 180) / Math.PI : Number.parseFloat(brut) || 0;
    return (((90 - degrés) % 360) + 360) % 360;
  }
  private dégradé(e: Element, opacité?: number): Fill {
    const genre = attr(e, 'style') ?? 'linear';
    const force = (c: string | undefined, clé: string): string => {
      const [h, k] = [c ?? '#000000', (pourcent(attr(e, clé) ?? '') ?? 100) / 100];
      return `#${[1, 3, 5].map((i) => Math.round(Math.min(255, parseInt(h.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('')}`;
    };
    let stops = enfants(e, 'gradient-stop').map((s) => ({ pos: (attrNombre(s, 'offset') ?? 0) * 100, color: hexOdf(attr(s, 'color-value')) ?? '#000000' }));
    if (stops.length < 2) stops = [{ pos: 0, color: force(hexOdf(attr(e, 'start-color')), 'start-intensity') }, { pos: 100, color: force(hexOdf(attr(e, 'end-color')), 'end-intensity') }];
    const bord = pourcent(attr(e, 'border') ?? '') ?? 0;
    stops = stops.map((s) => ({ ...s, pos: arrondi(bord + (s.pos * (100 - bord)) / 100) }));
    // Un dégradé axial ou circulaire part du bord et finit au centre.
    if (genre === 'axial') stops = [...stops.map((s) => ({ ...s, pos: arrondi(s.pos / 2) })), ...[...stops].reverse().map((s) => ({ ...s, pos: arrondi(100 - s.pos / 2) }))];
    const radial = /radial|ellipsoid|square|rectangular/.test(genre);
    if (radial) stops = stops.map((s) => ({ ...s, pos: arrondi(100 - s.pos) })).reverse();
    return { type: 'gradient', angle: radial ? 0 : this.angle(e), ...(radial ? { radial } : {}), stops: stops.map((s) => ({ ...s, color: this.avec(s.color, opacité) })) };
  }

  trait(p: Propriétés, siRien: 'none' | 'solid' = 'none'): Stroke | null {
    const genre = p.stroke ?? siRien;
    if (genre === 'none') return null;
    const width = Math.max(enPixels(p['stroke-width']) ?? 0, 1);
    const bout = (côté: 'start' | 'end'): LineEnd | undefined => {
      const nom = p[`marker-${côté}`];
      if (!nom) return undefined;
      const d = (attr(this.dessin('marker', nom), 'd') ?? '').replace(/\s+/g, '').toLowerCase();
      const lisible = nom.replace(/_20_/g, ' ');
      const type = (Object.keys(POINTES).find((t) => nom === `Pointe_${t}` || POINTES[t].d.toLowerCase() === d) ?? (/stealth|concave/i.test(lisible) ? 'stealth' : /open|line arrow|dimension/i.test(lisible) ? 'arrow' : /circle|oval/i.test(lisible) ? 'oval' : /diamond|square 45/i.test(lisible) ? 'diamond' : 'triangle')) as LineEnd['type'];
      const k = (enPixels(p[`marker-${côté}-width`]) ?? width * 3) / Math.max(width, 1.6);
      return sansVide({ type, size: k < 2.5 ? ('sm' as const) : k > 4.2 ? ('lg' as const) : undefined });
    };
    const d = genre === 'dash' ? this.dessin('stroke-dash', p['stroke-dash']) : undefined;
    let dash: Stroke['dash'];
    if (genre === 'dash') {
      const long = (clé: string, défaut: number): number => { const v = attr(d, clé); return v === null ? défaut : v.endsWith('%') ? Number.parseFloat(v) / 100 : (enPixels(v) ?? défaut * width) / width; };
      const vu = [attrNombre(d, 'dots1') ?? 1, long('dots1-length', 1), attrNombre(d, 'dots2') ?? 0, attrNombre(d, 'dots2') ? long('dots2-length', 1) : 0, long('distance', 1)];
      // LibreOffice peut écrire le point avant le long : on met toujours le long d'abord.
      const rangé = vu[2] && vu[3] > vu[1] ? [vu[2], vu[3], vu[0], vu[1], vu[4]] : vu;
      const écart = (m: readonly number[]): number => m.reduce((s, x, i) => s + Math.abs(x - rangé[i]) * (i % 2 || i === 4 ? 1 : 6), 0);
      dash = (Object.entries(TIRETÉS) as [NonNullable<Stroke['dash']>, number[]][]).sort((a, b) => écart(a[1]) - écart(b[1]))[0][0];
    }
    return sansVide<Stroke>({ color: this.avec(this.couleur(p, 'stroke-color') ?? '#000000', pourcent(p['stroke-opacity'])), width: arrondi(width), dash, head: bout('start'), tail: bout('end') });
  }

  ombre(p: Propriétés): Shadow | undefined {
    if (p.shadow !== 'visible') return undefined;
    const [x, y] = [enPixels(p['shadow-offset-x']) ?? 0, enPixels(p['shadow-offset-y']) ?? 0];
    return { color: this.avec(hexOdf(p['shadow-color']) ?? '#808080', pourcent(p['shadow-opacity'])), blur: arrondi(enPixels(p['shadow-blur']) ?? 0, 10), distance: arrondi(Math.hypot(x, y), 10), angle: arrondi(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, 10) };
  }
  halo(p: Propriétés): { color: Couleur; size: number } | undefined {
    const size = enPixels(p['glow-radius']);
    return size ? { color: this.avec(hexOdf(p['glow-color']) ?? '#ffd966', 100 - (pourcent(p['glow-transparency']) ?? 0)), size: arrondi(size, 10) } : undefined;
  }

  // ---------- Texte ----------

  private police(t: Propriétés): string | undefined {
    const brute = t['font-family'] ?? (t['font-name'] ? (this.polices.get(t['font-name']) ?? t['font-name']) : undefined);
    return nettoyerPolice(brute?.split(/[,;]/)[0].replace(/['"]/g, ''));
  }
  /** La mise en forme des lettres ; `sombre` dit si le fond l'est, pour la couleur automatique. */
  lettres(t: Propriétés, sombre: boolean, titre = false): RunStyle {
    const police = this.police(t);
    const auto = t['use-window-font-color'] === 'true';
    const [clair, noir] = ['#ffffff', '#000000'];
    let color: Couleur = auto ? (sombre ? clair : noir) : (this.couleur(t, 'color') ?? (sombre ? clair : noir));
    const même = (['tx1', 'bg1'] as const).find((k) => enHex(k, this.thème) === color || (auto && Math.abs(luminance(enHex(k, this.thème)) - luminance(color)) < 0.12));
    if (même) color = même;
    const opacité = auto ? undefined : pourcent(t.opacity);
    const position = /^(super|sub|-?[\d.]+%)/.exec(t['text-position'] ?? '')?.[1];
    const souligné = (clé: string): boolean => !!t[clé] && t[clé] !== 'none';
    return sansVide<RunStyle>({
      font: !police ? '+texte' : police === (titre ? this.thème.titleFont : this.thème.bodyFont) ? (titre ? '+titre' : '+texte') : police === this.thème.titleFont ? '+titre' : police === this.thème.bodyFont ? '+texte' : police,
      size: arrondi(enPoints(t['font-size']) ?? 18, 10), bold: t['font-weight'] === 'bold' || Number(t['font-weight']) >= 600 || undefined, italic: /italic|oblique/.test(t['font-style'] ?? '') || undefined,
      underline: souligné('text-underline-style') || (t['text-underline-type'] === 'single' && !t['text-underline-style']) || undefined, strike: souligné('text-line-through-style') || (!!t['text-line-through-type'] && t['text-line-through-type'] !== 'none') || undefined,
      color: this.avec(color, opacité), highlight: hexOdf(t['background-color']), script: position === 'super' || (Number.parseFloat(position ?? '') > 0) ? 'super' : position === 'sub' || Number.parseFloat(position ?? '') < 0 ? 'sub' : undefined,
      caps: t['font-variant'] === 'small-caps' ? 'small' : t['text-transform'] === 'uppercase' ? 'all' : undefined, spacing: arrondi(enPoints(t['letter-spacing']) ?? 0) || undefined,
    });
  }

  /** La puce et les retraits d'un niveau de liste. */
  niveauDeListe(liste: Element | undefined, niveau: number): { bullet: Bullet | null; margin: number; indent: number } | undefined {
    const e = enfants(liste).find((x) => /^list-level-style-/.test(x.localName) && Number(attr(x, 'level')) === niveau + 1);
    if (!e) return undefined;
    const r = premier(e, 'list-level-properties');
    const étiquette = premier(r, 'list-level-label-alignment');
    const [avant, large] = [enPixels(attr(r, 'space-before')) ?? 0, enPixels(attr(r, 'min-label-width')) ?? 0];
    const [margin, indent] = étiquette && attr(étiquette, 'margin-left') ? [enPixels(attr(étiquette, 'margin-left')) ?? 0, enPixels(attr(étiquette, 'text-indent')) ?? 0] : [avant + large, -large];
    const t = premier(e, 'text-properties');
    const props = Object.fromEntries(Array.from(t?.attributes ?? []).map((a) => [a.localName, a.value]));
    const taille = pourcent(props['font-size']);
    const police = this.police(props);
    const color = props['use-window-font-color'] === 'true' ? undefined : hexOdf(props.color);
    const commun = { color, size: taille && Math.abs(taille - 100) > 1 ? taille : undefined };
    let bullet: Bullet | null = null;
    if (e.localName === 'list-level-style-number') {
      const format = attr(e, 'num-format') ?? '';
      const suffixe = attr(e, 'num-suffix') ?? '';
      const genre = { 1: 'arabic', a: 'alphaLc', A: 'alphaUc', i: 'romanLc', I: 'romanUc' }[format];
      const fin = suffixe.includes(')') && !/^roman/.test(genre ?? '') ? 'ParenR' : suffixe || genre !== 'arabic' ? 'Period' : 'Plain';
      const départ = attrNombre(e, 'start-value');
      bullet = genre ? sansVide<Bullet>({ num: `${genre}${fin}` as NumStyle, start: départ && départ > 1 ? départ : undefined, ...commun }) : null;
    } else {
      const car = attr(e, 'bullet-char') ?? (e.localName === 'list-level-style-image' ? '•' : '');
      const lisible = puceLisible(car, police);
      bullet = lisible.trim() ? sansVide<Bullet>({ char: lisible, ...commun, font: police && !/symbol|wingding|webding|dingbat/i.test(police) && police !== this.thème.bodyFont && police !== 'Arial' ? police : undefined }) : null;
    }
    return { bullet, margin: arrondi(margin, 10), indent: arrondi(indent, 10) };
  }

  paragraphe(p: Propriétés): LevelStyle {
    const ligne = p['line-height'] ?? 'normal';
    const [margin, indent] = [enPixels(p['margin-left']) ?? 0, enPixels(p['text-indent']) ?? 0];
    return sansVide<LevelStyle>({
      align: { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify' }[p['text-align'] ?? 'left'] as LevelStyle['align'] ?? 'left', margin: arrondi(margin, 10), indent: arrondi(indent, 10),
      before: arrondi(enPoints(p['margin-top']) ?? 0, 10), after: arrondi(enPoints(p['margin-bottom']) ?? 0, 10), line: (pourcent(ligne) ?? 100) / 100, lineExact: enPoints(ligne) ?? enPoints(p['line-height-at-least']), rtl: /^rl/.test(p['writing-mode'] ?? '') || undefined, tab: écartDeTabulation(p['tab-stop-distance']),
    });
  }

  mise(g: Propriétés, p: Propriétés, cadre: boolean): TextLayout {
    const marge = (c: string, i: number): number => arrondi(enPixels(g[`padding-${c}`]) ?? (cadre ? MARGES_DE_TEXTE[i] : 0));
    const ancre = g['textarea-vertical-align'];
    const sens = p['writing-mode'] ?? g['writing-mode'];
    const réduit = g['fit-to-size'] === 'shrink-to-fit' || g['shrink-to-fit'] === 'true';
    const colonnes = Number(g['column-count']);
    return sansVide<TextLayout>({
      anchor: ancre === 'middle' ? 'middle' : ancre === 'bottom' ? 'bottom' : 'top', inset: [marge('left', 0), marge('top', 1), marge('right', 2), marge('bottom', 3)], fit: réduit ? 'shrink' : g['auto-grow-height'] === 'true' || (cadre && !g['auto-grow-height']) ? 'grow' : 'none',
      wrap: (cadre ? g['auto-grow-width'] === 'true' : g['wrap-option'] === 'no-wrap') ? false : undefined, vert: sens === 'tb-rl' ? 'vert' : sens === 'bt-lr' ? 'vert270' : undefined, columns: colonnes > 1 ? colonnes : undefined,
    });
  }

  // ---------- Images ----------

  /** Les parties rognées d'une image, que le fichier donne en longueurs. */
  rognage(clip: string | undefined, src: string): [number, number, number, number] | undefined {
    const m = /^rect\(([^)]*)\)$/.exec(clip?.trim() ?? '');
    const octets = m && dataUrlToBytes(src)?.bytes;
    const taille = octets && readImageSize(octets);
    if (!m || !octets || !taille) return undefined;
    const [dx, dy] = densité(octets);
    const [h, d, b, g] = m[1].trim().split(/[\s,]+/).map((v) => enPixels(v) ?? 0);
    const [l, e] = [(taille.width / dx) * 96, (taille.height / dy) * 96];
    const r = [g / l, h / e, d / l, b / e].map((v) => arrondi(v, 1e5)) as [number, number, number, number];
    return r.some((v) => Math.abs(v) > 0.0005) && r[0] + r[2] < 1 && r[1] + r[3] < 1 ? r : undefined;
  }
}

const écartDeTabulation = (v: string | undefined): number | undefined => { const t = enPixels(v) ?? 0; return t < 4 || Math.abs(t - 96) < 0.5 || Math.abs(t - 47.24) < 0.5 ? undefined : arrondi(t, 10); };

/** Les puces des polices de symboles, en caractères que toutes les polices ont. */
export function puceLisible(car: string, police = ''): string {
  const c = car.codePointAt(0) ?? 0;
  if (DINGBATS.test(police)) { const d = c & 0xff; return d > 0x20 && d < 0x7f ? (d === 0x6c ? '●' : d === 0x6e ? '■' : d === 0x73 ? '▲' : d === 0x74 ? '▼' : d === 0x75 ? '◆' : String.fromCharCode(0x2700 + d - 0x20)) : [...car][0] === '•' ? '•' : c >= 0xa1 && c <= 0xff ? String.fromCharCode(0x2760 + d - 0xa0) : '•'; }
  if (c < 0xe000 || c > 0xf8ff) return /wingding/i.test(police) && c < 0x100 ? (WINGDINGS[c] ?? '•') : /symbol$/i.test(police) && !/open/i.test(police) && c === 0xb7 ? '•' : [...car][0] ?? '';
  return (c >= 0xf000 ? WINGDINGS[c - 0xf000] : ({ 0xe00a: '▪', 0xe00c: '▶', 0xe006: '➔' } as Record<number, string>)[c]) ?? '•';
}
const DINGBATS = /dingbats|monotype sorts/i;
const WINGDINGS: Record<number, string> = { 0x6c: '●', 0x6d: '❍', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x74: '◆', 0x75: '◆', 0x76: '❖', 0x77: '◆', 0x9f: '•', 0xa7: '▪', 0xa8: '◻', 0xb7: '•', 0xd8: '➢', 0xe0: '→', 0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfe: '☑', 0x2d: '–' };

/** Les couleurs du thème écrites par LibreOffice dans une page maîtresse. */
export function lireThèmeOdf(maître: Element | undefined): { nom: string; couleurs: Partial<Record<CléDeCouleur, string>> } | null {
  const e = premier(maître, 'theme');
  const bloc = premier(e, 'theme-colors') ?? e;
  const couleurs: Partial<Record<CléDeCouleur, string>> = {};
  for (const c of enfants(bloc, 'color')) {
    const clé = CLÉS_ODF[attr(c, 'name') ?? ''];
    const hex = nettoyerCouleur(hexOdf(attr(c, 'color')));
    if (clé && hex) couleurs[clé] = hex;
  }
  return CLÉS_DE_COULEUR.every((k) => couleurs[k]) ? { nom: attr(e, 'name') || 'Thème du fichier', couleurs } : null;
}
