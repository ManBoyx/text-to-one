import { unzipSync } from 'fflate';
import { formeConnue } from '../../shared/formes';
import { MEDIA_MAX_BYTES, typeDeMédia, mimeDeMédiaParExt } from '../../shared/media';
import { luminance } from '../../shared/themes';
import { FormatError } from '../errors';
import { bytesToDataUrl } from '../images';
import { lireGraphiqueOdf } from '../odf/graphique';
import { enPixels, ouvrirOdf, type DocumentOdf } from '../odf/paquet';
import { signature } from '../signature';
import { attr, attrNombre, descendants, enfants, premier } from '../xml';
import { CLÉS_DE_COULEUR, enHex, type Thème } from './couleurs';
import { NIVEAU_DE_BASE, styleDeNiveau } from './heritage';
import { MAX_OBJECTS, MAX_SLIDES, estVideTexte, nouvelId, sansVide, type Anim, type AnimEffect, type Borders, type Cell, type Direction, type Fill, type ImageObject, type LevelStyle, type MediaObject, type Paragraph, type Place, type Run, type RunStyle, type ShapeObject, type Slide, type SlideLayout, type SlideObject, type SlidesDoc, type Stroke, type TableObject, type TextBody, type TextLayout, type Transition } from './model';
import { CÔTÉS_ODF, EFFETS_ODF, RÔLES, TRANSITIONS_ODF, retourner } from './odp-commun';
import { chemin, formeDeLibreOffice, lireGéométrie, nombres } from './odp-geometrie';
import { RIEN, Styles, hexOdf, lireThèmeOdf, type Aspect } from './odp-styles';
import { noter, phrasesDePerte, type Pertes } from './pertes';
import { documentVide, estPied, fabriquerDispositions, objetDePlace } from './themes';
import { nettoyerPolice, nettoyerPrésentation } from './ttp';

/** Lecture des présentations OpenDocument (.odp, .otp, .fodp) de LibreOffice, Google Slides ou PowerPoint. */

const INVALIDE = "Ce fichier n'est pas une présentation OpenDocument valide, ou il est endommagé.";
const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;

const INVITES: Record<string, string> = { title: 'Titre', ctrTitle: 'Titre de la présentation', subTitle: 'Sous-titre', pic: 'Image', dt: 'Date', ftr: 'Pied de page', sldNum: 'N°' };
const NOMS: Record<string, string> = { title: 'Diapositive de titre', obj: 'Titre et contenu', twoObj: 'Deux contenus', titleOnly: 'Titre seul', blank: 'Vide', secHead: 'Titre de section', objTx: 'Contenu avec légende', picTx: 'Image avec légende', twoTxTwoObj: 'Comparaison' };

interface Boîte { x: number; y: number; w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean }

/** Suit les transformations d'OpenDocument dans l'ordre où elles sont écrites. */
function transformer(texte: string, w: number, h: number): Boîte {
  let [a, b, c, d, e, f] = [1, 0, 0, 1, 0, 0];
  const puis = (A: number, B: number, C: number, D: number, E: number, F: number): void => { [a, b, c, d, e, f] = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F]; };
  for (const [, op, args] of texte.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const mots = args.trim().split(/[\s,]+/);
    const v = mots.map((m) => enPixels(m) ?? (Number.parseFloat(m) || 0));
    if (op === 'rotate') puis(Math.cos(-v[0]), Math.sin(-v[0]), -Math.sin(-v[0]), Math.cos(-v[0]), 0, 0);
    else if (op === 'translate') puis(1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0);
    else if (op === 'scale') puis(v[0] || 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0);
    else if (op === 'skewX') puis(1, 0, -Math.tan(v[0]), 1, 0, 0);
    else if (op === 'skewY') puis(1, -Math.tan(v[0]), 0, 1, 0, 0);
    else if (op === 'matrix' && v.length >= 6) puis(v[0], v[1], v[2], v[3], v[4], v[5]);
  }
  const [cx, cy] = [a * (w / 2) + c * (h / 2) + e, b * (w / 2) + d * (h / 2) + f];
  const [W, H] = [w * Math.hypot(a, b), h * Math.hypot(c, d)];
  const rot = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return sansVide({ x: r2(cx - W / 2), y: r2(cy - H / 2), w: r2(W), h: r2(H), rot: rot > 0.02 && rot < 359.98 ? r2(rot) : undefined, flipV: a * d - b * c < 0 ? true : undefined });
}

function boîteDe(e: Element, hauteurSiRien = 0): Boîte {
  const [w, h] = [enPixels(attr(e, 'width')) ?? 0, enPixels(attr(e, 'height')) ?? enPixels(attr(premier(e, 'text-box'), 'min-height')) ?? hauteurSiRien];
  const t = attr(e, 'transform');
  const [x, y] = [enPixels(attr(e, 'x')) ?? 0, enPixels(attr(e, 'y')) ?? 0];
  if (!t) return { x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
  const b = transformer(t, w, h);
  return { ...b, x: r2(b.x + x), y: r2(b.y + y) };
}

/** Le rectangle droit qui contient un objet, même tourné. */
function étendue(o: SlideObject): [number, number, number, number] {
  const a = ((o.rot ?? 0) * Math.PI) / 180;
  const [c, s] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
  const [w, h] = [o.w * c + o.h * s, o.w * s + o.h * c];
  const [cx, cy] = [o.x + o.w / 2, o.y + o.h / 2];
  return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
}

const CLÉS_DE_LETTRES = ['font', 'size', 'bold', 'italic', 'underline', 'strike', 'color', 'highlight', 'script', 'caps', 'spacing'] as const;
const CLÉS_DE_PARAGRAPHE = ['align', 'bullet', 'margin', 'indent', 'line', 'lineExact', 'before', 'after', 'rtl'] as const;
/** Ce qu'il faut écrire pour passer de ce qui est hérité à ce qui est voulu. */
function écart<T extends object, K extends keyof T>(voulu: T, hérité: Partial<T>, clés: readonly K[]): Partial<T> {
  const r: Partial<T> = {};
  for (const k of clés) {
    if (JSON.stringify(voulu[k]) === JSON.stringify(hérité[k])) continue;
    if (voulu[k] !== undefined) r[k] = voulu[k];
    else if (typeof hérité[k] === 'boolean') r[k] = false as T[K];
    else if (k === 'bullet' && hérité[k]) r[k] = null as T[K];
    else if (k === 'spacing' && hérité[k]) r[k] = 0 as T[K];
  }
  return r;
}

interface Maître {
  nom: string;
  affiché: string;
  fond: NonNullable<Fill>;
  décor: SlideObject[];
  places: Place[];
  pieds: Place[];
  /** Textes écrits en dur dans les pieds de page du masque. */
  textes: Map<string, TextBody>;
}

class LecteurOdp {
  /** Identifiants du fichier → nos objets, pour les animations et les connecteurs. */
  readonly noms = new Map<string, { id: string; paragraphe?: boolean }>();
  readonly raccords: { o: ShapeObject; bout: 'from' | 'to'; nom: string; colle: number }[] = [];
  private compte = 0;
  /** Le fond sous le texte : il décide de la couleur automatique. */
  sombre = false;

  constructor(private readonly odf: DocumentOdf, readonly styles: Styles, private readonly fichiers: Record<string, Uint8Array>, private readonly pertes: Pertes, readonly liens: Map<string, string>, private readonly nomDuMaître = '') {}

  // ---------- Texte ----------

  private lien(adresse: string | null): string | undefined {
    if (!adresse) return undefined;
    if (!adresse.startsWith('#')) return /^(https?:|mailto:)/i.test(adresse) ? adresse : undefined;
    const nom = decodeURIComponent(adresse.slice(1).replace(/%(?![0-9a-f]{2})/gi, '%25')).trim();
    const id = this.liens.get(nom) ?? this.liens.get(nom.replace(/^(slide|page|diapo\w*)\s*(\d+)$/i, 'page$2'));
    return id ? `#${id}` : undefined;
  }

  /** Le texte d'un paragraphe, sans mise en forme. */
  brut(p: Element): string { return this.morceaux(p, RIEN).runs.map((r) => r.texte).join(''); }

  private morceaux(p: Element, aspect: Aspect): { runs: { texte: string; aspect: Aspect; link?: string; field?: Run['field'] }[]; fin: Aspect } {
    const runs: { texte: string; aspect: Aspect; link?: string; field?: Run['field'] }[] = [];
    let blanc = true;
    let dernier = aspect;
    const ajouter = (texte: string, a: Aspect, link?: string, field?: Run['field']): void => { if (texte || field) runs.push({ texte, aspect: a, link, field }); };
    const suivre = (n: Node, a: Aspect, link: string | undefined, profondeur: number): void => {
      if (profondeur > 40) return;
      for (const x of Array.from(n.childNodes)) {
        if (x.nodeType === 3) {
          let s = (x.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' ');
          if (blanc && s.startsWith(' ')) s = s.slice(1);
          if (!s) continue;
          blanc = s.endsWith(' ');
          ajouter(s, a, link);
          continue;
        }
        if (x.nodeType !== 1) continue;
        const e = x as Element;
        const fin = (texte: string, field?: Run['field']): void => { ajouter(texte, a, link, field); blanc = false; };
        switch (e.localName) {
          case 's': fin(' '.repeat(Math.min(200, attrNombre(e, 'c') ?? 1))); break;
          case 'tab': fin('\t'); break;
          case 'line-break': fin('\n'); blanc = true; break;
          case 'page-number': fin('', 'slidenum'); break;
          case 'date': attr(e, 'fixed') === 'true' ? fin(e.textContent ?? '') : fin('', 'date'); break;
          case 'date-time': fin('', 'date'); break;
          case 'span': dernier = this.styles.aspect('text', attr(e, 'style-name'), a); suivre(e, dernier, link, profondeur + 1); break;
          case 'a': suivre(e, a, this.lien(attr(e, 'href')) ?? link, profondeur + 1); break;
          case 'annotation': noter(this.pertes, 'commentaire'); break;
          case 'annotation-end': case 'note': case 'soft-page-break': case 'bookmark': case 'ruby-text': case 'footer': case 'header': case 'list': break;
          default: suivre(e, a, link, profondeur + 1);
        }
      }
    };
    suivre(p, aspect, undefined, 0);
    return { runs, fin: dernier };
  }

  /**
   * Lit les paragraphes et les listes d'un cadre. `auNiveau` donne l'aspect de départ de chaque niveau ; ce que
   * l'emplacement (`mise`) dit déjà n'est pas répété.
   */
  corps(e: Element, auNiveau: (n: number) => Aspect, mise: TextLayout | undefined, plus: { cellule?: LevelStyle; titre?: boolean; id?: string; cadre?: boolean; plan?: boolean }): TextBody {
    const premierAspect = auNiveau(0);
    const { sombre } = this;
    const complet = (a: Aspect, liste: Element | undefined, n: number): LevelStyle => {
      const [p, l] = [this.styles.paragraphe(a.p), liste ? this.styles.niveauDeListe(liste, n) : undefined];
      const s: LevelStyle = { ...p, ...this.styles.lettres(a.t, sombre, plus.titre) };
      if (l) {
        // D'anciens fichiers répètent dans le paragraphe le retrait de la liste.
        const répété = Math.abs((p.margin ?? 0) - l.margin) < 1 && l.margin > 0;
        Object.assign(s, { bullet: l.bullet, margin: r1(l.margin + (répété ? 0 : (p.margin ?? 0))), indent: r1(répété ? l.indent : l.indent + (p.indent ?? 0)) });
      }
      return s;
    };
    const propres = this.styles.mise(premierAspect.g, premierAspect.p, plus.cadre ?? true);
    const corps: TextBody = { paragraphs: [], ...(mise ? écart(propres, mise, ['anchor', 'inset', 'fit', 'wrap', 'vert', 'columns'] as const) : propres) };
    if (mise && !('wrap' in propres) && mise.wrap === false) corps.wrap = true;
    if (!mise && !plus.cellule) {
      const s = complet(premierAspect, undefined, 0);
      corps.levels = [écart({ ...s, bullet: undefined }, NIVEAU_DE_BASE, [...CLÉS_DE_LETTRES, ...CLÉS_DE_PARAGRAPHE]) as LevelStyle];
    }
    const compteurs: (number | undefined)[] = [];
    const ajouter = (p: Element, liste: Element | undefined, n: number, sansPuce: boolean, départ: number | undefined): void => {
      if (corps.paragraphs.length > 5000) return;
      const niveau = Math.max(0, Math.min(8, n));
      if (plus.id) { const id = attr(p, 'id'); if (id) this.noms.set(id, { id: plus.id, paragraphe: true }); }
      const nomDeStyle = attr(p, 'style-name');
      const a = this.styles.aspect('paragraph', nomDeStyle, auNiveau(niveau));
      const voulu = complet(a, liste ?? (n >= 0 ? a.liste : undefined), niveau);
      if (sansPuce || n < 0) voulu.bullet = plus.plan || (liste && sansPuce) ? null : undefined;
      const hérité = { ...styleDeNiveau(corps, { mise, cellule: plus.cellule }, niveau) } as LevelStyle;
      if (voulu.bullet?.num) {
        const attendu = compteurs[niveau] !== undefined ? compteurs[niveau]! + 1 : 1;
        const vrai = départ ?? (compteurs[niveau] === undefined ? voulu.bullet.start : undefined) ?? attendu;
        voulu.bullet = sansVide({ ...voulu.bullet, start: vrai !== attendu ? vrai : undefined });
        compteurs[niveau] = vrai;
        compteurs.length = niveau + 1;
      } else compteurs.length = Math.min(compteurs.length, niveau);
      const { runs, fin: vide } = this.morceaux(p, a);
      const para = sansVide<Paragraph>({ ...écart(voulu, hérité, CLÉS_DE_PARAGRAPHE), level: niveau || undefined, runs: [] });
      for (const r of runs) {
        const base: Partial<LevelStyle> = r.link ? { ...hérité, color: 'hlink', underline: true } : hérité;
        const s = this.styles.lettres(r.aspect.t, sombre, plus.titre);
        const run = sansVide<Run>({ text: r.texte, field: r.field, ...(écart(s, base, CLÉS_DE_LETTRES) as RunStyle), link: r.link });
        if (r.link && s.underline === undefined) delete run.underline;
        const dernier = para.runs[para.runs.length - 1];
        const { text: _a, ...x } = run;
        const { text: _b, ...y } = dernier ?? { text: '' };
        if (dernier && !run.field && !dernier.field && JSON.stringify(x) === JSON.stringify(y)) dernier.text += run.text;
        else para.runs.push(run);
      }
      if (!para.runs.length) {
        const fin = écart(this.styles.lettres(vide.t, sombre, plus.titre), hérité, CLÉS_DE_LETTRES) as RunStyle;
        if (Object.keys(fin).length) para.end = fin;
      }
      corps.paragraphs.push(para);
    };
    const suivre = (x: Element, liste: Element | undefined, n: number, profondeur: number): void => {
      for (const b of enfants(x)) {
        if (b.localName === 'p' || b.localName === 'h') ajouter(b, liste, n, false, undefined);
        else if (b.localName === 'list' && profondeur < 20) {
          const l = this.styles.liste(attr(b, 'style-name')) ?? liste ?? auNiveau(Math.max(0, n + 1)).liste;
          for (const item of enfants(b)) {
            if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
            let départ = attrNombre(item, 'start-value');
            let premierDuPoint = true;
            for (const c of enfants(item)) {
              if (c.localName === 'p' || c.localName === 'h') { ajouter(c, l, n + 1, item.localName === 'list-header' || !premierDuPoint, départ); départ = undefined; premierDuPoint = false; }
              else if (c.localName === 'list') suivre({ children: [c] } as unknown as Element, l, n + 1, profondeur + 1);
            }
          }
        } else if (b.localName === 'section' || b.localName === 'text-box') suivre(b, liste, n, profondeur + 1);
      }
    };
    suivre(e, undefined, -1, 0);
    if (!corps.paragraphs.length) corps.paragraphs.push({ runs: [] });
    if (propres.fit === 'shrink' && !estVideTexte(corps)) corps.scale = 1;
    // Un cadre centré dont le texte est aligné à gauche : LibreOffice centre le bloc entier.
    const bloc = premierAspect.g['textarea-horizontal-align'];
    if ((bloc === 'center' || bloc === 'right') && corps.paragraphs.length === 1 && !corps.paragraphs[0].align && (corps.levels?.[0].align ?? 'left') === 'left' && (corps.wrap === false || !plus.cadre)) corps.paragraphs[0].align = bloc;
    return corps;
  }

  // ---------- Objets ----------

  private identité(e: Element, a: Aspect, action?: Element): Partial<SlideObject> & { id: string } {
    const id = nouvelId();
    const nom = attr(e, 'id');
    if (nom) this.noms.set(nom, { id });
    const clic = descendants(premier(action ?? e, 'event-listeners'), 'event-listener').find((x) => /click/.test(attr(x, 'event-name') ?? ''));
    const saut = { 'next-page': '#suivante', 'previous-page': '#precedente', 'first-page': '#premiere', 'last-page': '#derniere', stop: '#fin' }[attr(clic, 'action') ?? ''];
    return sansVide({ id, name: attr(e, 'name') || undefined, alt: [premier(e, 'title')?.textContent, premier(e, 'desc')?.textContent].filter(Boolean).join(' – ') || undefined, hidden: attr(e, 'display') === 'none' ? (true as const) : undefined, link: saut ?? this.lien(attr(clic, 'href')), shadow: this.styles.ombre(a.g), glow: this.styles.halo(a.g), locked: /position/.test(a.g.protect ?? '') ? (true as const) : undefined });
  }

  aspectDe(e: Element): Aspect {
    const p = attr(e, 'style-name');
    const présentation = Array.from(e.attributes).find((x) => x.localName === 'style-name' && x.prefix === 'presentation')?.value;
    const a = présentation ? this.styles.aspect('presentation', présentation) : this.styles.aspect(this.styles.a('graphic', p) ? 'graphic' : 'presentation', p);
    const texte = attr(e, 'text-style-name');
    return texte ? { ...this.styles.aspect('paragraph', texte, a), g: a.g } : a;
  }

  /** Les objets d'une page ou d'un groupe. `décor` : ceux d'une page maîtresse, sans ses emplacements d'exemple. */
  objets(parent: Element, places: (e: Element, rôle: string) => Place | undefined, profondeur = 0, lien?: string, décor = false): SlideObject[] {
    const sortie: SlideObject[] = [];
    if (profondeur > 20) return sortie;
    for (const e of enfants(parent)) {
      if (this.compte > MAX_OBJECTS) break;
      if (décor && RÔLES[attr(e, 'class') ?? '']) continue;
      if (e.localName === 'a') { sortie.push(...this.objets(e, places, profondeur + 1, this.lien(attr(e, 'href')))); continue; }
      const o = this.objet(e, places, profondeur);
      if (!o) continue;
      if (lien && !o.link) o.link = lien;
      this.compte++;
      sortie.push(o);
    }
    return sortie;
  }

  private objet(e: Element, places: (e: Element, rôle: string) => Place | undefined, profondeur: number): SlideObject | null {
    switch (e.localName) {
      case 'frame': return this.cadre(e, places);
      case 'g': return this.groupe(e, places, profondeur);
      case 'custom-shape': return this.formePersonnalisée(e);
      case 'rect': case 'ellipse': case 'circle': case 'line': case 'connector': case 'measure': case 'polyline': case 'polygon': case 'path': case 'regular-polygon': case 'caption': return this.formeSimple(e);
      case 'scene': noter(this.pertes, 'scene3d'); return null;
      case 'control': noter(this.pertes, 'controle'); return null;
      default: return null;
    }
  }

  private groupe(e: Element, places: (e: Element, rôle: string) => Place | undefined, profondeur: number): SlideObject | null {
    const children = this.objets(e, places, profondeur + 1);
    if (!children.length) return null;
    const id = this.identité(e, RIEN);
    if (children.length === 1) return { ...children[0], ...(id.name ? { name: id.name } : {}) };
    const b = children.map(étendue);
    const [x, y] = [Math.min(...b.map((v) => v[0])), Math.min(...b.map((v) => v[1]))];
    const [w, h] = [Math.max(...b.map((v) => v[2])) - x, Math.max(...b.map((v) => v[3])) - y];
    for (const c of children) { c.x = r2(c.x - x); c.y = r2(c.y - y); }
    return { ...id, type: 'group', x: r2(x), y: r2(y), w: r2(w), h: r2(h), children } as SlideObject;
  }

  /** Le texte d'une forme ordinaire : son style fait office de mise en forme par défaut. */
  private texteDeForme(e: Element, a: Aspect, id: string, fill: Fill, cadre: boolean): TextBody | undefined {
    const avant = this.sombre;
    if (typeof fill === 'string') this.sombre = luminance(enHex(fill, this.styles.thème)) < 0.18;
    const corps = this.corps(e, () => a, undefined, { id, cadre });
    this.sombre = avant;
    return estVideTexte(corps) && corps.paragraphs.every((p) => p.runs.every((r) => !r.field)) && !cadre ? undefined : corps;
  }

  private formeSimple(e: Element): SlideObject | null {
    const a = this.aspectDe(e);
    const id = this.identité(e, a);
    const genre = e.localName;
    const finir = (o: Partial<ShapeObject> & Boîte & { shape: string }, plein: boolean): ShapeObject => {
      const fill = plein ? this.styles.fond(a.g, '#729fcf') : null;
      const text = this.texteDeForme(e, a, id.id, fill, false);
      return sansVide({ ...id, type: 'shape', ...o, fill, stroke: this.styles.trait(a.g, 'solid'), text }) as ShapeObject;
    };
    if (genre === 'line' || genre === 'connector' || genre === 'measure') return this.ligne(e, finir);
    if (genre === 'rect' || genre === 'caption') {
      const b = boîteDe(e);
      const rayon = enPixels(attr(e, 'corner-radius')) ?? enPixels(a.g['corner-radius']) ?? 0;
      return finir({ ...b, shape: rayon > 0 ? 'roundRect' : 'rect', ...(rayon > 0 ? { adj: [Math.round(Math.min(0.5, rayon / Math.max(1, Math.min(b.w, b.h))) * 100000)] } : {}) }, true);
    }
    if (genre === 'ellipse' || genre === 'circle') {
      let b = boîteDe(e);
      const [cx, cy] = [enPixels(attr(e, 'cx')), enPixels(attr(e, 'cy'))];
      if (cx !== undefined && cy !== undefined && !b.w) {
        const [rx, ry] = [enPixels(attr(e, 'rx')) ?? enPixels(attr(e, 'r')) ?? 0, enPixels(attr(e, 'ry')) ?? enPixels(attr(e, 'r')) ?? 0];
        b = { x: r2(cx - rx), y: r2(cy - ry), w: r2(rx * 2), h: r2(ry * 2) };
      }
      const sorte = attr(e, 'kind') ?? 'full';
      if (sorte === 'full') return finir({ ...b, shape: 'ellipse' }, true);
      const angle = (nom: string): number => ((((360 - (attrNombre(e, nom) ?? 0)) % 360) + 360) % 360) * 60000;
      return finir({ ...b, shape: { section: 'pie', cut: 'chord' }[sorte] ?? 'arc', adj: [angle('end-angle'), angle('start-angle')] }, sorte !== 'arc');
    }
    // Tracés libres : polygone, ligne brisée, chemin.
    const b = boîteDe(e);
    const vue = nombres(attr(e, 'viewBox'));
    const fermé = genre === 'polygon' || genre === 'regular-polygon';
    let d = '';
    if (genre === 'regular-polygon') {
      const [n, étoile, creux] = [Math.max(3, Math.min(100, attrNombre(e, 'corners') ?? 5)), attr(e, 'concave') === 'true', 1 - (Number.parseFloat(attr(e, 'sharpness') ?? '50') || 0) / 100];
      const pts = Array.from({ length: étoile ? n * 2 : n }, (_, i) => { const t = (i * 2 * Math.PI) / (étoile ? n * 2 : n) - Math.PI / 2; const k = étoile && i % 2 ? creux : 1; return `${b.w / 2 + (b.w / 2) * k * Math.cos(t)} ${b.h / 2 + (b.h / 2) * k * Math.sin(t)}`; });
      d = `M${pts.join('L')}Z`;
    } else if (genre === 'path') d = chemin(attr(e, 'd'));
    else { const p = nombres(attr(e, 'points')); for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i]} ${p[i + 1]}`; if (fermé && d) d += 'Z'; }
    if (!d) return null;
    const [vx, vy, vw, vh] = [vue[0] ?? 0, vue[1] ?? 0, vue[2] || b.w || 1, vue[3] || b.h || 1];
    const [w, h] = [Math.max(b.w, 0.5), Math.max(b.h, 0.5)];
    const placé = d.replace(/(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/g, (_m, x: string, y: string) => `${r2(((Number(x) - vx) * w) / vw)} ${r2(((Number(y) - vy) * h) / vh)}`);
    const ouvert = !/Z/.test(placé);
    return finir({ ...b, w, h, shape: 'rect', path: { w, h, parts: [{ d: placé, ...(ouvert ? { fond: false } : {}) }] } }, !ouvert);
  }

  private ligne(e: Element, finir: (o: Partial<ShapeObject> & Boîte & { shape: string }, plein: boolean) => ShapeObject): ShapeObject {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((k) => enPixels(attr(e, k)) ?? 0);
    const type = e.localName === 'connector' ? (attr(e, 'type') ?? 'standard') : 'line';
    const plate = { x: r2(Math.min(x1, x2)), y: r2(Math.min(y1, y2)), w: r2(Math.abs(x2 - x1)), h: r2(Math.abs(y2 - y1)), ...(x2 < x1 ? { flipH: true } : {}), ...(y2 < y1 ? { flipV: true } : {}) };
    let o: ShapeObject;
    const pts = type === 'line' ? [] : nombres(chemin(attr(e, 'd')).replace(/[MLCZ]/g, ' ')).map((v) => (v / 2540) * 96);
    if (type === 'line' || pts.length < 6) o = finir({ ...plate, shape: e.localName === 'connector' ? (type === 'curve' ? 'curvedConnector3' : type === 'line' ? 'straightConnector1' : 'bentConnector3') : 'line' }, false);
    else {
      // Le tracé du fichier est relatif à une origine quelconque : on le recale sur le premier bout.
      const [dx, dy] = [x1 - pts[0], y1 - pts[1]];
      const n = pts.length;
      const recalé = Math.abs(pts[n - 2] + dx - x2) < 3 && Math.abs(pts[n - 1] + dy - y2) < 3;
      const horizontal = Math.abs(pts[3] - pts[1]) < 0.6;
      if (recalé && type !== 'curve' && n === 8 && horizontal && plate.w > 1) o = finir({ ...plate, shape: 'bentConnector3', adj: [Math.round(((pts[2] + dx - x1) / (x2 - x1)) * 100000)] }, false);
      else if (recalé && type === 'curve' && horizontal && plate.w > 1) o = finir({ ...plate, shape: 'curvedConnector3' }, false);
      else if (recalé && type !== 'curve' && n === 6 && horizontal) o = finir({ ...plate, shape: 'bentConnector2' }, false);
      else {
        const [xs, ys] = [pts.filter((_, i) => !(i % 2)), pts.filter((_, i) => i % 2)];
        const [mx, my] = [Math.min(...xs), Math.min(...ys)];
        const [w, h] = [Math.max(0.5, Math.max(...xs) - mx), Math.max(0.5, Math.max(...ys) - my)];
        const d = chemin(attr(e, 'd')).replace(/(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/g, (_m, x: string, y: string) => `${r2((Number(x) / 2540) * 96 - mx)} ${r2((Number(y) / 2540) * 96 - my)}`);
        o = finir({ x: r2(mx + dx), y: r2(my + dy), w: r2(w), h: r2(h), shape: 'rect', path: { w, h, parts: [{ d, fond: false }] } }, false);
      }
    }
    if (!o.path) for (const [bout, k] of [['from', 'start'], ['to', 'end']] as const) {
      const nom = attr(e, `${k}-shape`);
      if (nom) this.raccords.push({ o, bout, nom, colle: attrNombre(e, `${k}-glue-point`) ?? -1 });
    }
    if (e.localName === 'measure') o.stroke = { ...(o.stroke ?? { color: 'tx1', width: 1 }), head: { type: 'triangle' }, tail: { type: 'triangle' } };
    return o;
  }

  private formePersonnalisée(e: Element): SlideObject | null {
    const a = this.aspectDe(e);
    const id = this.identité(e, a);
    const b = boîteDe(e);
    const g = premier(e, 'enhanced-geometry');
    const fill = this.styles.fond(a.g, '#729fcf');
    const stroke = this.styles.trait(a.g, 'solid');
    const connue = g ? formeDeLibreOffice(g, b.w, b.h) : { shape: 'rect' };
    const nommée = connue && formeConnue(connue.shape) ? connue : undefined;
    const path = nommée || !g ? undefined : lireGéométrie(g, Math.max(b.w, 0.5), Math.max(b.h, 0.5));
    for (const [clé, sens] of [['mirror-horizontal', 'flipH'], ['mirror-vertical', 'flipV']] as const) if (attr(g, clé) === 'true') b[sens] = !b[sens] || undefined;
    // LibreOffice retourne le tracé, pas le dégradé qui le remplit.
    if (fill && typeof fill === 'object' && fill.type === 'gradient' && (b.flipH || b.flipV)) fill.angle = retourner(fill.angle, !!b.flipH, !!b.flipV);
    const géo = { shape: nommée?.shape ?? 'rect', adj: nommée?.adj, path };
    const text = this.texteDeForme(e, a, id.id, fill, false);
    // Une image découpée par une forme redevient une image, que l'on peut rogner et régler.
    if (fill && typeof fill === 'object' && fill.type === 'picture' && !fill.tile && !text && !path)
      return sansVide({ ...id, type: 'image', ...b, src: fill.src, opacity: fill.opacity, shape: géo.shape === 'rect' ? undefined : géo.shape, adj: géo.shape === 'rect' ? undefined : géo.adj, stroke: stroke ?? undefined }) as ImageObject;
    return sansVide({ ...id, type: 'shape', ...b, ...géo, fill, stroke, text }) as ShapeObject;
  }

  private cadre(e: Element, places: (e: Element, rôle: string) => Place | undefined): SlideObject | null {
    const a = this.aspectDe(e);
    const rôle = attr(e, 'class') ?? '';
    if (/^(page|handout|notes|header)$/.test(rôle)) return null;
    const place = RÔLES[rôle] ? places(e, rôle) : undefined;
    const id = this.identité(e, a);
    const b = boîteDe(e, place?.h);
    const ph = place ? { ph: { ...place.ph } } : {};
    const boîteDeTexte = premier(e, 'text-box');
    const vide = attr(e, 'placeholder') === 'true';
    const [tableau, objet, greffon] = [premier(e, 'table'), premier(e, 'object') ?? premier(e, 'object-ole'), premier(e, 'plugin')];
    if (vide && place) return sansVide({ ...objetDePlace(place), ...b, id: id.id }) as ShapeObject;
    if (tableau) return this.tableau(tableau, { ...id, ...b, ...ph });
    if (greffon) return this.média(e, greffon, { ...id, ...b, ...ph });
    if (objet) {
      const href = (attr(objet, 'href') ?? '').replace(/^\.\//, '').replace(/\/$/, '');
      const racine = premier(objet, 'document') ?? (href && !/^\w+:/.test(href) ? this.odf.partie(`${href}/content.xml`) : null);
      const lu = racine ? lireGraphiqueOdf(racine) : null;
      if (lu) return { ...id, type: 'chart', ...b, ...ph, chart: lu.graphique } as SlideObject;
      noter(this.pertes, descendants(racine, 'math').length ? 'formule' : 'objet');
    }
    const images = enfants(e, 'image');
    if (images.length || objet) {
      const src = images.map((i) => this.odf.image(i)).find(Boolean);
      if (!src) { noter(this.pertes, images.some((i) => /\.(emf|wmf|svm)$/i.test(attr(i, 'href') ?? '')) ? 'emf' : 'image'); return null; }
      const { g } = a;
      const pc = (k: string): number | undefined => { const v = Number.parseFloat(g[k] ?? ''); return Number.isFinite(v) && v ? v : undefined; };
      const opacité = pc('image-opacity');
      const miroir = g.mirror ?? '';
      return sansVide({ ...id, type: 'image', ...b, ...ph, src, crop: this.styles.rognage(g.clip, src), flipH: /horizontal/.test(miroir) ? true : undefined, flipV: /vertical/.test(miroir) ? true : undefined, stroke: this.styles.trait(g) ?? undefined, opacity: opacité !== undefined && opacité < 100 ? opacité / 100 : undefined, brightness: pc('luminance'), contrast: pc('contrast'), gray: g['color-mode'] === 'greyscale' || g['color-mode'] === 'mono' ? true : undefined }) as ImageObject;
    }
    if (!boîteDeTexte) return null;
    const fill = this.styles.fond(a.g);
    const stroke = this.styles.trait(a.g);
    const rayon = enPixels(attr(boîteDeTexte, 'corner-radius')) ?? 0;
    const forme = rayon > 0 ? { shape: 'roundRect', adj: [Math.round(Math.min(0.5, rayon / Math.max(1, Math.min(b.w, b.h))) * 100000)] } : { shape: 'rect' };
    if (!place) return sansVide({ ...id, type: 'shape', ...b, ...forme, textBox: true, fill, stroke, text: this.texteDeForme(boîteDeTexte, a, id.id, fill, true) }) as ShapeObject;
    const plan = rôle === 'outline';
    const avant = this.sombre;
    if (typeof fill === 'string') this.sombre = luminance(enHex(fill, this.styles.thème)) < 0.18;
    const text = this.corps(boîteDeTexte, (n) => (plan && n ? this.niveauDePlan(n, a) : a), place.text, { id: id.id, titre: rôle === 'title', cadre: true, plan });
    this.sombre = avant;
    return sansVide({ ...id, type: 'shape', ...b, ...forme, textBox: true, ...ph, fill: fill ?? null, stroke, text }) as ShapeObject;
  }
  /** L'aspect d'un niveau du plan : le style de la page maîtresse, avec la mise en page du cadre. */
  niveauDePlan(n: number, cadre: Aspect): Aspect {
    const nom = `${this.nomDuMaître}-outline${n + 1}`;
    if (!this.styles.a('presentation', nom)) return cadre;
    const a = this.styles.aspect('presentation', nom);
    return { ...a, g: cadre.g, liste: cadre.liste ?? a.liste };
  }

  private média(e: Element, greffon: Element, base: Boîte & { id: string }): SlideObject | null {
    const href = decodeURIComponent((attr(greffon, 'href') ?? '').replace(/%(?![0-9a-f]{2})/gi, '%25')).replace(/^(\.\/|vnd\.sun\.star\.Package:)/, '');
    const octets = this.fichiers[href];
    const type = typeDeMédia(href);
    const poster = enfants(e, 'image').map((i) => this.odf.image(i)).find(Boolean) ?? undefined;
    if (octets && type && mimeDeMédiaParExt(href.split('.').pop() ?? '') && octets.length <= MEDIA_MAX_BYTES) {
      const boucle = enfants(greffon, 'param').some((p) => attr(p, 'name') === 'Loop' && attr(p, 'value') === 'true');
      return sansVide({ ...base, type: 'media', kind: type.genre, src: bytesToDataUrl(octets, type.mime), title: (attr(e, 'name') || href.split('/').pop() || 'Média').slice(0, 200), poster: poster && poster.length > 200 ? poster : undefined, loop: boucle || undefined }) as MediaObject;
    }
    noter(this.pertes, octets && octets.length > MEDIA_MAX_BYTES ? 'gros-média' : 'média');
    return poster ? ({ ...base, type: 'image', src: poster } as ImageObject) : null;
  }

  private tableau(t: Element, base: Boîte & { id: string }): SlideObject | null {
    const { styles } = this;
    const répéter = (e: Element, clé: string): number => Math.max(1, Math.min(200, attrNombre(e, clé) ?? 1));
    const dans = (noms: string[], parent: Element): Element[] => enfants(parent).flatMap((x) => (noms.includes(x.localName) ? [x] : /^table-(header-)?(columns?|rows?)(-group)?s?$/.test(x.localName) ? dans(noms, x) : []));
    const cols = dans(['table-column'], t).flatMap((c) => Array.from({ length: répéter(c, 'number-columns-repeated') }, () => enPixels(styles.aspect('table-column', attr(c, 'style-name')).c['column-width']) ?? 0)).slice(0, 200);
    const rangs = dans(['table-row'], t).flatMap((r) => Array.from({ length: répéter(r, 'number-rows-repeated') }, () => r)).slice(0, 1000);
    if (!cols.length || !rangs.length) return null;
    const manque = cols.filter((c) => !c).length;
    if (manque) { const reste = Math.max(20 * manque, base.w - cols.reduce((s, c) => s + c, 0)) / manque; cols.forEach((c, i) => { if (!c) cols[i] = reste; }); }
    const modèle = styles.dessin('table-template', attr(t, 'template-name'));
    const oui = (nom: string): boolean => attr(t, nom) === 'true';
    const [R, C] = [rangs.length, cols.length];
    /** Le style que le modèle de tableau donne à une cellule. */
    const duModèle = (i: number, j: number): Aspect => {
      let a = styles.aspect('table-cell', null);
      const poser = (nom: string, si: boolean): void => { const s = si ? attr(premier(modèle, nom), 'style-name') : null; if (s) a = styles.aspect('table-cell', s, a); };
      if (!modèle) return a;
      poser('body', true);
      poser(i % 2 === (oui('use-first-row-styles') ? 0 : 1) ? 'even-rows' : 'odd-rows', oui('use-banding-rows-styles'));
      poser(j % 2 ? 'even-columns' : 'odd-columns', oui('use-banding-columns-styles'));
      poser('last-column', oui('use-last-column-styles') && j === C - 1);
      poser('first-column', oui('use-first-column-styles') && j === 0);
      poser('last-row', oui('use-last-row-styles') && i === R - 1);
      poser('first-row', oui('use-first-row-styles') && i === 0);
      return a;
    };
    const bord = (v: string | undefined): Stroke | null => {
      const m = /^([\d.]+\w+)\s+(\w+)\s+(#\w+)$/.exec(v?.trim() ?? '');
      const color = hexOdf(m?.[3]);
      return m && color && m[2] !== 'none' ? sansVide({ color, width: Math.max(0.5, r2(enPixels(m[1]) ?? 1)), dash: /dash/.test(m[2]) ? ('dash' as const) : /dot/.test(m[2]) ? ('dot' as const) : undefined }) : null;
    };
    const rows: TableObject['rows'] = rangs.map((r, i) => {
      const cells: Cell[] = [];
      for (const c of enfants(r)) {
        if (!/^(covered-)?table-cell$/.test(c.localName)) continue;
        for (let k = répéter(c, 'number-columns-repeated'); k > 0 && cells.length < C; k--) {
          if (c.localName === 'covered-table-cell') { cells.push({ text: { paragraphs: [{ runs: [] }] }, merged: true }); continue; }
          const a = styles.aspect('table-cell', attr(c, 'style-name') ?? attr(r, 'default-cell-style-name'), duModèle(i, cells.length));
          const g = { ...a.g, ...Object.fromEntries(['left', 'top', 'right', 'bottom'].flatMap((x) => (a.g[`padding-${x}`] === undefined && a.c[`padding-${x}`] ? [[`padding-${x}`, a.c[`padding-${x}`]]] : []))), 'auto-grow-height': 'false', ...(a.g['textarea-vertical-align'] ? {} : a.c['vertical-align'] ? { 'textarea-vertical-align': a.c['vertical-align'] } : {}) };
          const fill = a.g.fill ? styles.fond(a.g) : (hexOdf(a.c['background-color']) ?? null);
          const avant = this.sombre;
          if (typeof fill === 'string') this.sombre = luminance(enHex(fill, styles.thème)) < 0.18;
          const text = this.corps(c, () => ({ ...a, g }), undefined, { cadre: true, cellule: {} });
          this.sombre = avant;
          delete text.fit;
          const borders = sansVide<Borders>(Object.fromEntries((['l', 't', 'r', 'b'] as const).map((k2, n) => { const côté = ['left', 'top', 'right', 'bottom'][n]; return [k2, bord(a.p[`border-${côté}`] ?? a.c[`border-${côté}`])]; })));
          cells.push(sansVide<Cell>({ text, fill, borders, colspan: (attrNombre(c, 'number-columns-spanned') ?? 1) > 1 ? attrNombre(c, 'number-columns-spanned') : undefined, rowspan: (attrNombre(c, 'number-rows-spanned') ?? 1) > 1 ? attrNombre(c, 'number-rows-spanned') : undefined }));
        }
      }
      while (cells.length < C) cells.push({ text: { paragraphs: [{ runs: [] }] } });
      const s = styles.aspect('table-row', attr(r, 'style-name')).c;
      return { h: r2(enPixels(s['row-height']) ?? enPixels(s['min-row-height']) ?? base.h / R), cells };
    });
    return { ...base, type: 'table', cols: cols.map(r2), rows, w: r2(cols.reduce((s, c) => s + c, 0)), h: r2(rows.reduce((s, r) => s + r.h, 0)), look: { style: 'aucun', color: 'accent1' } } as TableObject;
  }
}

// ---------- Transitions et animations ----------

const millisecondes = (v: string | null | undefined): number | undefined => {
  const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(v ?? '');
  if (iso) return Math.round(((Number(iso[1] ?? 0) * 60 + Number(iso[2] ?? 0)) * 60 + Number(iso[3] ?? 0)) * 1000);
  const m = /^([\d.]+)(ms|s)?$/.exec(v ?? '');
  return m ? Math.round(Number(m[1]) * (m[2] === 'ms' ? 1 : 1000)) : undefined;
};

function lireTransition(page: Element, d: Record<string, string>): Transition | undefined {
  const après = d['transition-type'] === 'automatic' ? (millisecondes(d.duration) ?? 0) : undefined;
  const filtre = enfants(page, 'par').flatMap((p) => descendants(p, 'transitionFilter')).find((f) => !attr(f, 'targetElement'));
  const [genre, sous, envers] = filtre ? [attr(filtre, 'type'), attr(filtre, 'subtype'), attr(filtre, 'direction') === 'reverse'] : [d.type, d.subtype, d.direction === 'reverse'];
  const duration = millisecondes(attr(filtre, 'dur')) ?? { fast: 500, medium: 1000, slow: 2000 }[d['transition-speed'] ?? ''] ?? 700;
  let type: Transition['type'] = null;
  let dir: Direction | undefined;
  if (genre) {
    const exact = TRANSITIONS_ODF.find(([t, , g, s, e]) => t !== 'cut' && g === genre && s === sous && !!e === envers) ?? TRANSITIONS_ODF.find(([t, , g]) => t !== 'cut' && g === genre);
    [type, dir] = exact ? [exact[0], exact[1]] : [/wipe/i.test(genre) ? 'wipe' : 'fade', undefined];
    if (type === 'fade' && duration <= 20) type = 'cut';
  } else if (d['transition-style'] && d['transition-style'] !== 'none') {
    // Les noms de transition d'OpenOffice 1.
    const nom = d['transition-style'];
    type = /^fade/.test(nom) ? 'wipe' : /^move/.test(nom) ? 'cover' : /^uncover/.test(nom) ? 'uncover' : /dissolve/.test(nom) ? 'dissolve' : /random/.test(nom) ? 'random' : /stripes|checker/.test(nom) ? 'blinds' : /open|close/.test(nom) ? 'split' : 'fade';
    dir = /from-left/.test(nom) ? 'r' : /from-right/.test(nom) ? 'l' : /from-top/.test(nom) ? 'd' : /from-bottom/.test(nom) ? 'u' : undefined;
  }
  return type || après !== undefined ? sansVide<Transition>({ type, dir, duration, after: après }) : undefined;
}

function lireAnimations(page: Element, noms: LecteurOdp['noms'], pertes: Pertes): Anim[] {
  const anims: Anim[] = [];
  for (const e of descendants(page, 'par').concat(descendants(page, 'iterate'))) {
    const classe = attr(e, 'preset-class');
    if (!classe || anims.length >= 500) continue;
    const cible = descendants(e, '*').map((x) => noms.get(attr(x, 'targetElement') ?? '')).find(Boolean) ?? noms.get(attr(e, 'targetElement') ?? '');
    if (!cible) continue;
    const id = attr(e, 'preset-id') ?? '';
    if (classe === 'motion-path') noter(pertes, 'trajectoire');
    if (/media-call|ole-action/.test(classe)) continue;
    const kind: Anim['kind'] = classe === 'exit' ? 'exit' : classe === 'entrance' ? 'entr' : 'emph';
    const effect: AnimEffect = EFFETS_ODF.find(([k, , n]) => k === kind && n === id)?.[1]
      ?? (kind === 'emph' ? (/color|colour|brush|shimmer/.test(id) ? 'color' : /spin/.test(id) ? 'spin' : /grow|shrink/.test(id) ? 'grow' : 'pulse')
        : /appear/.test(id) ? 'appear' : /fly|crawl|peek|compress|stretch/.test(id) ? 'fly' : /zoom|expand|contract|magnify|unfold/.test(id) ? 'zoom' : /wipe|strips|blinds|checker|random-bars|ease/.test(id) ? 'wipe' : /split|box|diamond|circle|plus|wheel|wedge/.test(id) ? 'split' : /ascend|descend|rise|float|glide/.test(id) ? 'float' : /bounce/.test(id) ? 'bounce' : /spin|swivel|spiral|boomerang|pinwheel/.test(id) ? 'spin' : 'fade');
    const sous = attr(e, 'preset-sub-type') ?? '';
    const dir = (Object.entries(CÔTÉS_ODF) as [Direction, string][]).find(([, n]) => sous.startsWith(n))?.[0];
    const durées = descendants(e, '*').filter((x) => x.localName !== 'set').map((x) => (millisecondes(attr(x, 'dur')) ?? 0) + (millisecondes(attr(x, 'begin')) ?? 0));
    const délai = millisecondes(attr(e, 'begin'));
    const trigger = { 'with-previous': 'with', 'after-previous': 'after' }[attr(e, 'node-type') ?? ''] as Anim['trigger'] ?? 'click';
    // Un texte animé paragraphe par paragraphe donne une animation par paragraphe : on n'en garde qu'une.
    const avant = anims[anims.length - 1];
    if (cible.paragraphe && avant?.byParagraph && avant.target === cible.id && avant.effect === effect && avant.kind === kind) continue;
    anims.push(sansVide<Anim>({ id: nouvelId(), target: cible.id, kind, effect, dir: /^(fly|wipe)$/.test(effect) ? (dir ?? 'd') : undefined, trigger, duration: Math.max(1, ...durées.filter((x) => x > 1)) || 500, delay: délai || undefined, byParagraph: cible.paragraphe || undefined }));
  }
  // Les animations d'OpenOffice 1.
  for (const e of enfants(premier(page, 'animations'))) {
    const cible = noms.get(attr(e, 'shape-id') ?? '');
    const kind: Anim['kind'] | undefined = { 'show-shape': 'entr', 'show-text': 'entr', 'hide-shape': 'exit', 'hide-text': 'exit' }[e.localName] as Anim['kind'] | undefined;
    if (!cible || !kind) continue;
    const effet = attr(e, 'effect') ?? 'none';
    const dir = { left: 'l', right: 'r', top: 'u', bottom: 'd' }[/from-(left|right|top|bottom)/.exec(attr(e, 'direction') ?? '')?.[1] ?? ''] as Direction | undefined;
    anims.push(sansVide<Anim>({ id: nouvelId(), target: cible.id, kind, effect: effet === 'none' ? 'appear' : /move|hide|uncover/.test(effet) ? 'fly' : /fade/.test(effet) && dir ? 'wipe' : 'fade', dir, trigger: attr(e, 'play-full') === null ? 'click' : 'after', duration: 500 }));
  }
  return anims;
}

// ---------- Document ----------

/** Les couleurs d'un fichier qui ne décrit pas de thème : ses textes, son fond, et les fonds qu'il emploie le plus. */
function thèmeDéduit(racines: Element[], base: Thème, texte: string, fond: string, titre: string | undefined, corps: string | undefined): Thème {
  const compte = new Map<string, number>();
  for (const r of racines) for (const p of descendants(r, 'graphic-properties')) {
    const c = attr(p, 'fill') === 'none' ? undefined : hexOdf(attr(p, 'fill-color'));
    if (!c) continue;
    const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    if (Math.max(...v) - Math.min(...v) > 40) compte.set(c, (compte.get(c) ?? 0) + 1);
  }
  const vives = [...compte].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 6);
  const colors = { ...base.colors, tx1: texte, bg1: fond };
  if (luminance(fond) < 0.18) Object.assign(colors, { tx2: '#c9d1dc', bg2: '#3a4350' });
  vives.forEach((c, i) => { colors[`accent${i + 1}` as 'accent1'] = c; });
  return { id: 'fichier', name: 'Thème du fichier', colors, titleFont: titre ?? base.titleFont, bodyFont: corps ?? base.bodyFont };
}

export function importerOdp(octets: Uint8Array): { doc: SlidesDoc; warnings: string[] } {
  const odf = ouvrirOdf(octets, INVALIDE);
  const pertes: Pertes = new Map();
  const racineDesPages = premier(odf.contenu, 'body', 'presentation') ?? premier(odf.contenu, 'body', 'drawing');
  if (!racineDesPages) throw new FormatError(INVALIDE);
  let fichiers: Record<string, Uint8Array> = {};
  if (signature(octets) === 'zip') try { fichiers = unzipSync(octets, { filter: (f) => /\.\w{2,4}$/.test(f.name) && !!mimeDeMédiaParExt(f.name.split('.').pop() ?? '') && f.originalSize <= MEDIA_MAX_BYTES * 2 }); } catch { fichiers = {}; }
  if (Object.keys(fichiers).length === 0 && descendants(odf.contenu, 'script').some((s) => (s.textContent ?? '').trim())) noter(pertes, 'macro');

  const doc = documentVide('simple');
  const plat = odf.styles === odf.contenu;
  // Les styles automatiques du masque et ceux des diapositives portent les mêmes noms : on les lit à part.
  const duMasque = new Styles(odf, [odf.styles], doc.theme);
  const desPages = plat ? duMasque : new Styles(odf, [odf.styles, odf.contenu], doc.theme);
  const elMaîtres = enfants(premier(odf.styles, 'master-styles'), 'master-page');
  const pages = enfants(racineDesPages, 'page').slice(0, MAX_SLIDES);
  if (!pages.length && !elMaîtres.length) throw new FormatError(INVALIDE);
  const utilisés = new Set(pages.map((p) => attr(p, 'master-page-name') ?? ''));
  const principal = elMaîtres.find((m) => attr(m, 'name') === attr(pages[0], 'master-page-name')) ?? elMaîtres[0];

  // ----- Taille et thème -----
  const format = premier(duMasque.dessin('page-layout', attr(principal, 'page-layout-name')), 'page-layout-properties');
  doc.width = r1(enPixels(attr(format, 'page-width')) ?? 960);
  doc.height = r1(enPixels(attr(format, 'page-height')) ?? 540);
  // La page qui porte un titre et un texte décrit mieux le document qu'une page d'ouverture.
  const usages = new Map<string, number>();
  for (const p of pages) usages.set(attr(p, 'master-page-name') ?? '', (usages.get(attr(p, 'master-page-name') ?? '') ?? 0) + 1);
  const complète = (m: Element): number => (['title', 'outline'].every((r) => enfants(m, 'frame').some((f) => attr(f, 'class') === r)) ? 1 : 0);
  const modèle = [...elMaîtres].sort((a, b) => complète(b) - complète(a) || (usages.get(attr(b, 'name') ?? '') ?? 0) - (usages.get(attr(a, 'name') ?? '') ?? 0))[0] ?? principal;
  const nomPrincipal = attr(modèle, 'name') ?? '';
  const pageMaître = (m: Element | undefined): NonNullable<Fill> => {
    const d = duMasque.aspect('drawing-page', attr(m, 'style-name')).d;
    const g = duMasque.aspect('presentation', `${attr(m, 'name')}-background`).g;
    // Sans fond, une page de LibreOffice est blanche.
    return duMasque.fond(d.fill && d.fill !== 'none' ? d : g) ?? '#ffffff';
  };
  const policeDe = (suffixe: string): string | undefined => { const t = duMasque.aspect('presentation', `${nomPrincipal}-${suffixe}`).t; const l = duMasque.lettres(t, false); return l.font?.startsWith('+') ? undefined : nettoyerPolice(l.font); };
  const lu = lireThèmeOdf(modèle);
  const fondPrincipal = pageMaître(modèle);
  const polices = { titleFont: policeDe('title') ?? doc.theme.titleFont, bodyFont: policeDe('outline1') ?? doc.theme.bodyFont };
  let thème: Thème;
  if (lu) thème = { id: 'fichier', name: lu.nom, colors: { ...doc.theme.colors, ...lu.couleurs }, ...polices };
  else {
    const t = duMasque.aspect('presentation', `${nomPrincipal}-outline1`).t;
    const uni = typeof fondPrincipal === 'string' ? enHex(fondPrincipal, doc.theme) : undefined;
    const encre = t['use-window-font-color'] === 'true' ? undefined : hexOdf(t.color);
    const texte = encre ?? (uni && luminance(uni) < 0.18 ? '#ffffff' : '#000000');
    thème = thèmeDéduit([odf.contenu, ...(odf.styles && !plat ? [odf.styles] : [])], doc.theme, texte, uni ?? (luminance(texte) > 0.5 ? '#000000' : '#ffffff'), polices.titleFont, polices.bodyFont);
  }
  doc.theme = thème;
  doc.background = fondPrincipal;
  duMasque.prendre(thème, !!lu);
  desPages.prendre(thème, !!lu);
  const estSombre = (f: Fill, sinon: boolean): boolean => {
    const c = typeof f === 'string' ? f : f?.type === 'gradient' ? f.stops[Math.floor(f.stops.length / 2)].color : null;
    return c ? luminance(enHex(c, thème)) < 0.18 : sinon;
  };

  // ----- Pages maîtresses -----
  const idsDesPages = pages.map(() => nouvelId());
  const liens = new Map<string, string>();
  pages.forEach((p, i) => { liens.set(`page${i + 1}`, idsDesPages[i]); });
  pages.forEach((p, i) => { const n = attr(p, 'name'); if (n) liens.set(n, idsDesPages[i]); });
  const invite = (e: Element, type: string): string => {
    const t = (descendants(e, 'p')[0]?.textContent ?? '').replace(/\s+/g, ' ').trim();
    return t && t.length <= 60 && !/click|cliquez|klicken|clic |format/i.test(t) && !estPied(type) ? t : (INVITES[type] ?? 'Texte');
  };
  const maîtres = new Map<string, Maître>();
  const lireMaître = (e: Element): Maître => {
    const nom = attr(e, 'name') ?? '';
    const connu = maîtres.get(nom);
    if (connu) return connu;
    const fond = pageMaître(e);
    const lecteur = new LecteurOdp(odf, duMasque, fichiers, pertes, liens, nom);
    lecteur.sombre = estSombre(fond, luminance(thème.colors.tx1) > 0.5);
    const m: Maître = { nom, affiché: (attr(e, 'display-name') ?? nom).replace(/_20_/g, ' ').replace(/^(Default|Standard|Par défaut)$/, '') , fond, décor: lecteur.objets(e, () => undefined, 0, undefined, true), places: [], pieds: [], textes: new Map() };
    const cadres = enfants(e, 'frame').filter((f) => attr(f, 'class'));
    let rang = 0;
    for (const f of cadres) {
      const rôle = attr(f, 'class') ?? '';
      const type = RÔLES[rôle];
      if (!type || rôle === 'notes') continue;
      const a = lecteur.aspectDe(f);
      const boîte = boîteDe(f);
      const plan = rôle === 'outline';
      const niveau = (n: number): LevelStyle => {
        const x = plan && n ? lecteur.niveauDePlan(n, a) : a;
        const l = plan ? duMasque.niveauDeListe(x.liste ?? a.liste, n) : undefined;
        const p = duMasque.paragraphe(x.p);
        const s: LevelStyle = { ...p, ...duMasque.lettres(x.t, lecteur.sombre, rôle === 'title') };
        if (l) { const répété = Math.abs((p.margin ?? 0) - l.margin) < 1 && l.margin > 0; Object.assign(s, { bullet: l.bullet, margin: r1(l.margin + (répété ? 0 : (p.margin ?? 0))), indent: r1(répété ? l.indent : l.indent + (p.indent ?? 0)) }); }
        return sansVide(s);
      };
      const place = sansVide<Place>({ ph: sansVide({ type, idx: estPied(type) || type === 'title' ? undefined : ++rang }), x: boîte.x, y: boîte.y, w: boîte.w, h: boîte.h, rot: boîte.rot, prompt: invite(f, type), text: { ...duMasque.mise(a.g, a.p, true), levels: Array.from({ length: plan ? 9 : 1 }, (_, n) => niveau(n)) }, fill: duMasque.fond(a.g) ?? undefined, stroke: duMasque.trait(a.g) ?? undefined });
      if (!estPied(type)) { m.places.push(place); continue; }
      // La mise en forme d'un pied de page est écrite dans son texte d'exemple.
      const p = descendants(f, 'p')[0];
      if (p) {
        const ap = duMasque.aspect('paragraph', attr(p, 'style-name'), a);
        const at = duMasque.aspect('text', attr(premier(p, 'span'), 'style-name'), ap);
        place.text.levels = [sansVide({ ...duMasque.paragraphe(ap.p), ...duMasque.lettres(at.t, lecteur.sombre) })];
        const champ = descendants(f, 'footer').length + descendants(f, 'date-time').length + descendants(f, 'page-number').length;
        if (!champ && (f.textContent ?? '').trim()) m.textes.set(type, { paragraphs: [{ runs: [{ text: (f.textContent ?? '').trim() }] }] });
      }
      m.pieds.push(place);
    }
    maîtres.set(nom, m);
    return m;
  };

  // ----- Dispositions -----
  const dispositions: (SlideLayout & { maître: string; signature: string })[] = [];
  const signatureDe = (places: { ph: { type: string } }[]): string => places.map((p) => (p.ph.type === 'title' || p.ph.type === 'subTitle' ? p.ph.type : 'obj')).sort().join(' ');
  const genreDe = (s: string): string => (s === 'subTitle title' ? 'title' : s === 'title' ? 'titleOnly' : s === '' ? 'blank' : s === 'obj obj title' ? 'twoObj' : 'obj');
  const plusieurs = utilisés.size > 1 || elMaîtres.length > 3;
  const ajouterDisposition = (m: Maître, places: Place[], native: boolean): SlideLayout => {
    const signature = signatureDe(places);
    const kind = genreDe(signature);
    const simple = NOMS[kind] ?? 'Contenu';
    let name = native && m.affiché ? m.affiché : plusieurs && m.affiché ? `${m.affiché} – ${simple}` : simple;
    for (let i = 2; dispositions.some((d) => d.name === name); i++) name = `${name.replace(/ \d+$/, '')} ${i}`;
    const copie = places.map((p) => ({ ...structuredClone(p), ph: kind === 'title' && p.ph.type === 'title' ? { type: 'ctrTitle' } : { ...p.ph } }));
    const l = sansVide<SlideLayout>({ id: `d${dispositions.length + 1}`, name, kind, background: JSON.stringify(m.fond) === JSON.stringify(doc.background) ? undefined : m.fond, objects: structuredClone(m.décor).map((o) => ({ ...o, id: nouvelId() })), places: [...copie, ...structuredClone(m.pieds)] });
    dispositions.push({ ...l, maître: m.nom, signature });
    return dispositions[dispositions.length - 1];
  };
  /** Un emplacement que la page maîtresse n'a pas : il emprunte le style du masque qui porte ce rôle. */
  const placeInventée = (m: Maître, e: Element, rôle: string, idx: number): Place => {
    const type = RÔLES[rôle];
    const modèle = m.places.find((p) => p.ph.type === type) ?? (type === 'title' ? undefined : m.places.find((p) => p.ph.type === 'obj'));
    const b = boîteDe(e);
    const suffixe = { title: 'title', subTitle: 'subtitle' }[type] ?? 'outline1';
    const a = duMasque.aspect('presentation', `${m.nom}-${suffixe}`);
    const sombre = estSombre(m.fond, luminance(thème.colors.tx1) > 0.5);
    const seul = modèle && type !== 'subTitle' ? undefined : [sansVide({ ...duMasque.paragraphe(a.p), ...duMasque.lettres(a.t, sombre, type === 'title') })];
    return sansVide<Place>({ ph: type === 'title' ? { type } : { type, idx }, x: b.x, y: b.y, w: b.w, h: b.h, prompt: INVITES[type] ?? 'Texte', text: seul ? { ...duMasque.mise(a.g, a.p, true), levels: seul } : structuredClone(modèle!.text) });
  };
  const RÔLES_DE_CONTENU = /^(title|subtitle|outline|text|graphic|object|chart|table|orgchart)$/;
  const cadresDe = (page: Element): Element[] => enfants(page, 'frame').filter((f) => RÔLES_DE_CONTENU.test(attr(f, 'class') ?? '')).slice(0, 40);
  const dispositionPour = (m: Maître, page: Element): SlideLayout => {
    const rôles = cadresDe(page).map((f) => ({ ph: { type: RÔLES[attr(f, 'class')!] ?? 'obj' } }));
    const s = signatureDe(rôles);
    const native = dispositions.find((d) => d.maître === m.nom && d.signature === s);
    if (native) return native;
    if (signatureDe(m.places) === s) return ajouterDisposition(m, m.places, !dispositions.some((d) => d.maître === m.nom));
    let n = 0;
    return ajouterDisposition(m, cadresDe(page).map((f) => { const r = attr(f, 'class')!; return placeInventée(m, f, RÔLES[r] ? r : 'object', RÔLES[r] === 'title' ? 0 : ++n); }), false);
  };

  // ----- Diapositives -----
  const pieds = new Map(enfants(racineDesPages, 'footer-decl').map((e): [string, string] => [attr(e, 'name') ?? '', e.textContent ?? '']));
  const dates = new Map(enfants(racineDesPages, 'date-time-decl').map((e): [string, string | null] => [attr(e, 'name') ?? '', attr(e, 'source') === 'current-date' ? null : (e.textContent ?? '')]));
  const parNom = new Map<string, Slide>();
  pages.forEach((page, i) => {
    try {
      const elMaître = elMaîtres.find((m) => attr(m, 'name') === attr(page, 'master-page-name')) ?? principal;
      const m = elMaître ? lireMaître(elMaître) : null;
      const layout = m ? dispositionPour(m, page) : undefined;
      const d = desPages.aspect('drawing-page', attr(page, 'style-name')).d;
      const fond = d.fill && d.fill !== 'none' ? desPages.fond(d) : null;
      const lecteur = new LecteurOdp(odf, desPages, fichiers, pertes, liens, m?.nom);
      lecteur.sombre = estSombre(fond ?? m?.fond ?? doc.background, luminance(thème.colors.tx1) > 0.5);
      const libres = (layout?.places ?? []).filter((p) => !estPied(p.ph.type));
      // Chaque contenu prend l'emplacement libre de son genre le plus proche.
      const objects = lecteur.objets(page, (e, rôle) => {
        const type = RÔLES[rôle];
        if (estPied(type)) return layout?.places.find((p) => p.ph.type === type);
        const b = boîteDe(e);
        const même = (p: Place): boolean => (type === 'title' ? /title$/i.test(p.ph.type) && p.ph.type !== 'subTitle' : type === 'subTitle' ? p.ph.type === 'subTitle' : !/title$/i.test(p.ph.type));
        const choix = libres.filter(même).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
        return choix && libres.splice(libres.indexOf(choix), 1)[0];
      });
      const visible = d['background-objects-visible'] !== 'false';
      if (visible) for (const p of m?.pieds ?? []) {
        const [nom, clé] = { dt: ['use-date-time-name', 'display-date-time'], ftr: ['use-footer-name', 'display-footer'], sldNum: ['', 'display-page-number'] }[p.ph.type] as [string, string];
        if (objects.some((o) => o.ph?.type === p.ph.type)) continue;
        const montré = d[clé];
        const déclaré = p.ph.type === 'dt' ? dates.get(attr(page, nom) ?? '') : p.ph.type === 'ftr' ? pieds.get(attr(page, nom) ?? '') : undefined;
        const dur = m!.textes.get(p.ph.type);
        if (montré === 'false' || (p.ph.type === 'sldNum' && montré !== 'true' && !dur) || (p.ph.type !== 'sldNum' && déclaré === undefined && !dur) || déclaré === '') continue;
        const place = layout!.places.find((x) => x.ph.type === p.ph.type) ?? p;
        objects.push({ ...objetDePlace(place), text: dur && déclaré === undefined ? structuredClone(dur) : { paragraphs: (déclaré ?? '').split('\n').map((t): Paragraph => ({ runs: [p.ph.type === 'sldNum' ? { text: '', field: 'slidenum' } : p.ph.type === 'dt' && déclaré === null ? { text: '', field: 'date' } : { text: t }] })) } });
      }
      for (const { o, bout, nom, colle } of lecteur.raccords) {
        const cible = lecteur.noms.get(nom);
        const site = colle >= 4 ? colle - 4 : [0, 3, 2, 1][colle];
        if (cible && site !== undefined && site < 4 && objects.includes(o) && objects.some((x) => x.id === cible.id)) o[bout] = { id: cible.id, site };
      }
      const notes = enfants(premier(page, 'notes'), 'frame').filter((f) => attr(f, 'class') === 'notes' && attr(f, 'placeholder') !== 'true').flatMap((f) => descendants(f, 'p').map((p) => lecteur.brut(p))).join('\n').trim();
      if (enfants(page, 'annotation').length) for (const _ of enfants(page, 'annotation')) noter(pertes, 'commentaire');
      const anims = lireAnimations(page, lecteur.noms, pertes);
      const s = sansVide<Slide>({ id: idsDesPages[i], layout: layout?.id, background: fond ?? undefined, objects, notes: notes || undefined, hidden: d.visibility === 'hidden' ? true : undefined, transition: lireTransition(page, d), anims: anims.length ? anims : undefined, noDecor: visible ? undefined : true });
      parNom.set(attr(page, 'name') ?? `page${i + 1}`, s);
      doc.slides.push(s);
    } catch (e) {
      if (!(e instanceof FormatError)) console.error(e);
      noter(pertes, 'diapo');
    }
  });

  // ----- Autres dispositions, pour les diapositives à venir -----
  for (const m of elMaîtres.slice(0, 40)) {
    const lu2 = lireMaître(m);
    if (!dispositions.some((d) => d.maître === lu2.nom)) ajouterDisposition(lu2, lu2.places, true);
  }
  const m0 = principal ? maîtres.get(nomPrincipal) : undefined;
  if (m0 && maîtres.size < 4) {
    const usuelles = fabriquerDispositions('simple', doc.width, doc.height);
    for (const genre of ['title', 'obj', 'twoObj', 'titleOnly', 'blank']) {
      if (dispositions.some((d) => d.kind === genre)) continue;
      const u = usuelles.find((l) => l.id === genre)!;
      const places = u.places.filter((p) => !estPied(p.ph.type)).map((p) => {
        const titre = /title$/i.test(p.ph.type) && p.ph.type !== 'subTitle';
        const modèle = m0.places.find((x) => (titre ? x.ph.type === 'title' : x.ph.type === 'obj'));
        const mêmePlace = modèle && genre !== 'title' && (titre || genre === 'obj');
        const levels = modèle?.text.levels && (p.ph.type === 'subTitle' ? [{ ...modèle.text.levels[0], bullet: undefined, margin: 0, indent: 0, align: 'center' as const }] : modèle.text.levels);
        const haut = titre || !modèle || genre !== 'twoObj' ? {} : { y: modèle.y, h: modèle.h };
        return { ...p, ph: { ...p.ph, ...(titre ? { type: 'title' } : {}) }, ...(mêmePlace ? { x: modèle.x, y: modèle.y, w: modèle.w, h: modèle.h } : haut), text: { ...(modèle?.text ?? p.text), ...(levels ? { levels: structuredClone(levels) } : {}) } };
      });
      ajouterDisposition(m0, places, false);
    }
  }
  if (dispositions.length) doc.layouts = dispositions.map(({ maître: _m, signature: _s, ...l }) => l);

  // ----- Réglages -----
  for (const s of descendants(racineDesPages, 'section')) {
    const première = enfants(s, 'section-slide').map((e) => parNom.get(attr(e, 'name') ?? '')).find(Boolean);
    if (première && !première.section) première.section = (attr(s, 'name') || 'Section').slice(0, 200);
  }
  if (attr(premier(racineDesPages, 'settings'), 'endless') === 'true') doc.loop = true;
  for (const c of CLÉS_DE_COULEUR) doc.theme.colors[c] ??= '#000000';
  return { doc: nettoyerPrésentation(structuredClone(doc)), warnings: phrasesDePerte(pertes) };
}

export default importerOdp;
