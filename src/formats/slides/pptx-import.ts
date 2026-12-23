import { formeConnue } from '../../shared/formes';
import { MEDIA_MAX_BYTES, mimeDeMédiaParExt } from '../../shared/media';
import { FormatError } from '../errors';
import { bytesToDataUrl } from '../images';
import type { Graphique } from '../../shared/graphiques';
import { lireGraphique } from '../ooxml/graphique';
import { lireThème } from '../ooxml/couleurs';
import { PaquetOoxml, type Relation } from '../ooxml/paquet';
import { attr, attrNombre, descendants, enfants, estOui, premier } from '../xml';
import { CLÉS_DE_COULEUR, nuancer, type CléDeCouleur, type Thème } from './couleurs';
import { DEGRÉ, enPx, fondDeThème, lireCorps, lireCouleurDml, lireEffets, lireFond, lireImage, lireLien, lireMise, lireNiveaux, lireParagraphes, lireStyle, lireTrait, perdre, type Effets, type Lecture } from './dml';
import { lireTracéLibre } from './geometrie';
import { NIVEAU_DE_BASE, aspectDeCellule, traitCommun } from './heritage';
import { estVideTexte, forme, nouvelId, sansVide, texteDe, tousLesObjets, type Anim, type AnimEffect, type Borders, type Cell, type Fill, type GroupObject, type ImageObject, type LevelStyle, type MediaObject, type Place, type Placeholder, type ShapeObject, type Slide, type SlideLayout, type SlideObject, type SlidesDoc, type Stroke, type TableLook, type TableObject, type TextLayout, type Transition, type TransitionType } from './model';
import { nettoyerPolice, nettoyerPrésentation } from './ttp';
import { documentVide, familleDePlace, objetDePlace, placeDe } from './themes';

/** Lecture des fichiers PowerPoint récents (.pptx, .pptm, .ppsx, .potx…). */

const INVALIDE = "Ce fichier n'est pas une présentation PowerPoint valide, ou il est endommagé.";

interface Masque {
  l: Lecture;
  racine: Element;
  niveaux: { title: LevelStyle[]; body: LevelStyle[]; other: LevelStyle[] };
}
interface Page {
  l: Lecture;
  /** Niveaux de départ des formes ordinaires. */
  niveaux: LevelStyle[];
  disposition?: SlideLayout;
  /** Numéro du fichier → notre identifiant, pour les connecteurs et les animations. */
  noms: Map<string, string>;
}
interface Boîte { x: number; y: number; w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean }

const lireXfrm = (e: Element | undefined): Boîte | undefined => {
  const [off, ext] = [premier(e, 'off'), premier(e, 'ext')];
  if (!off && !ext) return undefined;
  const rot = ((attrNombre(e, 'rot') ?? 0) / DEGRÉ + 360) % 360;
  return sansVide({ x: enPx(attrNombre(off, 'x')), y: enPx(attrNombre(off, 'y')), w: enPx(attrNombre(ext, 'cx')), h: enPx(attrNombre(ext, 'cy')), rot: rot ? Math.round(rot * 100) / 100 : undefined, flipH: attr(e, 'flipH') !== null && estOui(e, 'flipH') ? true : undefined, flipV: attr(e, 'flipV') !== null && estOui(e, 'flipV') ? true : undefined });
};
const lirePh = (sp: Element): Placeholder | undefined => {
  const nv = enfants(sp).find((e) => /^nv.*Pr$/.test(e.localName));
  const ph = premier(nv, 'nvPr', 'ph');
  return ph ? sansVide({ type: attr(ph, 'type') ?? 'obj', idx: attrNombre(ph, 'idx') }) : undefined;
};

// ---------- Objets ----------

class LecteurDePage {
  constructor(private readonly page: Page, private readonly surMasque = false) {}

  private identité(e: Element, l: Lecture): Partial<SlideObject> & { id: string } {
    const nv = enfants(e).find((x) => /^nv.*Pr$/.test(x.localName));
    const c = premier(nv, 'cNvPr');
    const id = nouvelId();
    const numéro = attr(c, 'id');
    if (numéro && !this.page.noms.has(numéro)) this.page.noms.set(numéro, id);
    return sansVide({ id, name: attr(c, 'name') || undefined, alt: attr(c, 'descr') || undefined, hidden: attr(c, 'hidden') !== null && estOui(c, 'hidden') ? (true as const) : undefined, link: lireLien(premier(c, 'hlinkClick'), l) });
  }

  objets(arbre: Element | undefined, l: Lecture): SlideObject[] {
    return enfants(arbre).flatMap((e) => this.objet(e, l));
  }

  private objet(e: Element, l: Lecture): SlideObject[] {
    switch (e.localName) {
      case 'sp': return this.forme(e, l);
      case 'cxnSp': return this.forme(e, l);
      case 'pic': return this.image(e, l);
      case 'grpSp': return this.groupe(e, l);
      case 'graphicFrame': return this.cadre(e, l);
      case 'contentPart': perdre(l, 'encre'); return [];
      case 'AlternateContent': {
        // La première version comprise ; sinon le dessin de repli, qui est là pour ça.
        const choix = enfants(e, 'Choice').find((c) => enfants(c).some((x) => /^(sp|pic|grpSp|cxnSp)$/.test(x.localName)) && !descendants(c, 'contentPart').length && !/^(p14|cx\d?|am3d|v|ma)$/.test(attr(c, 'Requires') ?? ''));
        const repli = premier(e, 'Fallback');
        return enfants(choix ?? repli ?? enfants(e, 'Choice')[0]).flatMap((x) => this.objet(x, l));
      }
      default: return [];
    }
  }

  private forme(sp: Element, l: Lecture): SlideObject[] {
    const ph = lirePh(sp);
    // Sur un masque ou une disposition, un emplacement n'est pas un dessin : il est lu à part.
    if (ph && this.surMasque) return [];
    const spPr = premier(sp, 'spPr');
    const place = ph && placeDe(this.page.disposition, { ph });
    const boîte = lireXfrm(premier(spPr, 'xfrm')) ?? (place && { x: place.x, y: place.y, w: place.w, h: place.h, rot: place.rot });
    if (!boîte) return ph && !premier(sp, 'txBody') ? [] : ph ? [{ ...objetDePlace({ ph, x: 40, y: 40, w: 400, h: 60, text: {} }), ...this.identité(sp, l), text: lireCorps(premier(sp, 'txBody'), l, [], null) } as ShapeObject] : [];
    const style = lireStyle(premier(sp, 'style'), l);
    const geom = premier(spPr, 'prstGeom');
    const libre = premier(spPr, 'custGeom');
    const nom = attr(geom, 'prst') ?? 'rect';
    const fill = lireFond(spPr, l);
    const stroke = lireTrait(premier(spPr, 'ln'), l, style.stroke);
    const adj = enfants(premier(geom, 'avLst'), 'gd').reduce<number[]>((a, g) => {
      const v = Number(/^val\s+(-?[\d.]+)/.exec(attr(g, 'fmla') ?? '')?.[1]);
      if (Number.isFinite(v)) a[Math.max(0, Number(/(\d+)$/.exec(attr(g, 'name') ?? '')?.[1] ?? 1) - 1)] = v;
      return a;
    }, []);
    const txBody = premier(sp, 'txBody');
    const niveaux = this.page.niveaux.map((n) => (style.encre && !ph ? { ...n, color: style.encre } : n));
    // La couleur d'un style de forme l'emporte sur celle de l'emplacement.
    const dePlace = this.niveauxDe(place).map((n) => (style.encre ? { ...n, color: style.encre } : n));
    const zone = attr(premier(sp, 'nvSpPr', 'cNvSpPr'), 'txBox');
    const connecteur = sp.localName === 'cxnSp';
    const o = sansVide<ShapeObject>({
      ...this.identité(sp, l), type: 'shape', ...boîte, shape: formeConnue(nom) ? nom : 'rect', adj: adj.length ? Array.from(adj, (v) => v ?? NaN) : undefined,
      path: libre && lireTracéLibre(libre, boîte.w * 9525, boîte.h * 9525), fill: (fill === undefined ? style.fill : fill) ?? null, stroke: stroke ?? null, ph,
      text: txBody ? lireCorps(txBody, l, ph ? dePlace : niveaux, ph ? this.niveauxDe(place) : null) : undefined,
      textBox: zone === '1' || zone === 'true' || (ph && nom === 'rect' && !libre) ? true : undefined, ...this.effets(spPr, l, style.effets),
    });
    if (ph && !o.text) o.text = { paragraphs: [{ runs: [] }] };
    if (o.adj && o.adj.some(Number.isNaN)) o.adj = o.adj.map((v) => (Number.isNaN(v) ? 50000 : v));
    if (libre && !o.path) o.shape = 'rect';
    const txXfrm = lireXfrm(premier(sp, 'txXfrm'));
    // SmartArt : le texte a son propre cadre, posé au même endroit que la forme ou à côté.
    if (txXfrm && o.text && !estVideTexte(o.text) && (Math.abs(txXfrm.x - o.x) > 3 || Math.abs(txXfrm.w - o.w) > o.w * 0.25)) {
      const texte = o.text;
      delete o.text;
      return [o, { id: nouvelId(), type: 'shape', shape: 'rect', textBox: true, ...txXfrm, fill: null, stroke: null, text: texte }];
    }
    if (connecteur) {
      const attache = (n: string) => { const c = premier(sp, 'nvCxnSpPr', 'cNvCxnSpPr', n); return c ? { id: `?${attr(c, 'id')}`, site: attrNombre(c, 'idx') ?? 0 } : undefined; };
      Object.assign(o, sansVide({ from: attache('stCxn'), to: attache('endCxn') }));
    }
    return [o];
  }
  private niveauxDe(place: Place | undefined): LevelStyle[] {
    const n = place?.text.levels ?? [];
    return Array.from({ length: 9 }, (_, i) => ({ ...NIVEAU_DE_BASE, ...(n[i] ?? n[n.length - 1]) }));
  }
  private effets(spPr: Element | undefined, l: Lecture, style: Effets): Effets {
    return premier(spPr, 'effectLst') ? lireEffets(spPr, l) : style;
  }

  private image(pic: Element, l: Lecture): SlideObject[] {
    const ph = lirePh(pic);
    if (ph && this.surMasque) return [];
    const spPr = premier(pic, 'spPr');
    const place = ph && placeDe(this.page.disposition, { ph });
    const boîte = lireXfrm(premier(spPr, 'xfrm')) ?? (place && { x: place.x, y: place.y, w: place.w, h: place.h });
    if (!boîte) return [];
    const fond = premier(pic, 'blipFill');
    const blip = premier(fond, 'blip');
    const src = lireImage(l, blip);
    const id = this.identité(pic, l);
    const média = this.média(pic, l, src);
    if (média) return [sansVide<MediaObject>({ ...id, ...boîte, type: 'media', ...média })];
    if (!src) {
      perdre(l, /\.(emf|wmf)$/i.test(l.p.relations(l.partie).get(attr(blip, 'embed') ?? '')?.cible ?? '') ? 'emf' : 'image');
      return [this.repère({ ...boîte, ...id }, 'Image non reprise')];
    }
    const r = premier(fond, 'srcRect');
    const crop = ['l', 't', 'r', 'b'].map((n) => (attrNombre(r, n) ?? 0) / 100000) as [number, number, number, number];
    const nom = attr(premier(spPr, 'prstGeom'), 'prst') ?? 'rect';
    const adj = enfants(premier(spPr, 'prstGeom', 'avLst'), 'gd').map((g) => Number(/^val\s+(-?[\d.]+)/.exec(attr(g, 'fmla') ?? '')?.[1] ?? 0));
    const lum = premier(blip, 'lum');
    const alpha = attrNombre(premier(blip, 'alphaModFix'), 'amt');
    const réglages = descendants(blip, 'brightnessContrast')[0];
    const pour = (v: number | undefined): number | undefined => (v ? Math.max(-100, Math.min(100, Math.round(v / 1000))) : undefined);
    return [sansVide<ImageObject>({
      ...id, ...boîte, type: 'image', src, ph, crop: crop.some((v) => Math.abs(v) > 0.0005) && crop[0] + crop[2] < 1 && crop[1] + crop[3] < 1 ? crop : undefined, shape: nom !== 'rect' && formeConnue(nom) ? nom : undefined, adj: adj.length ? adj : undefined,
      stroke: lireTrait(premier(spPr, 'ln'), l, lireStyle(premier(pic, 'style'), l).stroke) ?? undefined, brightness: pour(attrNombre(lum, 'bright') ?? attrNombre(réglages, 'bright')), contrast: pour(attrNombre(lum, 'contrast') ?? attrNombre(réglages, 'contrast')), gray: premier(blip, 'grayscl') ? true : undefined,
      opacity: alpha !== undefined && alpha < 100000 ? alpha / 100000 : undefined, ...this.effets(spPr, l, {}),
    })];
  }

  private média(pic: Element, l: Lecture, poster: string | null): Pick<MediaObject, 'kind' | 'src' | 'title' | 'poster'> | null {
    const nv = premier(pic, 'nvPicPr', 'nvPr');
    const fichier = premier(nv, 'videoFile') ?? premier(nv, 'audioFile') ?? premier(nv, 'wavAudioFile') ?? premier(nv, 'quickTimeFile');
    if (!fichier) return null;
    const relations = l.p.relations(l.partie);
    const candidats = [descendants(nv, 'media')[0], fichier].map((e) => relations.get(attr(e, 'embed') ?? attr(e, 'link') ?? '')).filter((r): r is Relation => !!r);
    for (const r of candidats) {
      const octets = r.externe ? undefined : l.p.fichiers[r.cible];
      const mime = mimeDeMédiaParExt(r.cible.split('.').pop() ?? '');
      if (!octets || !mime) continue;
      if (octets.length > MEDIA_MAX_BYTES) { perdre(l, 'gros-média'); return null; }
      return sansVide({ kind: mime.startsWith('video/') ? ('video' as const) : ('audio' as const), src: bytesToDataUrl(octets, mime), title: attr(premier(pic, 'nvPicPr', 'cNvPr'), 'name') ?? '', poster: poster && poster.length > 400 ? poster : undefined });
    }
    perdre(l, 'média');
    return null;
  }

  private groupe(e: Element, l: Lecture): SlideObject[] {
    const pr = premier(e, 'grpSpPr');
    const xfrm = premier(pr, 'xfrm');
    const boîte = lireXfrm(xfrm);
    const id = this.identité(e, l);
    const fond = lireFond(pr, l);
    const enfantsLus = this.objets(e, fond !== undefined ? { ...l, fondDeGroupe: fond } : l);
    if (!enfantsLus.length) return [];
    const [chOff, chExt] = [premier(xfrm, 'chOff'), premier(xfrm, 'chExt')];
    const [cx, cy, cw, ch] = [enPx(attrNombre(chOff, 'x')), enPx(attrNombre(chOff, 'y')), enPx(attrNombre(chExt, 'cx')), enPx(attrNombre(chExt, 'cy'))];
    if (!boîte || (!boîte.w && !boîte.h)) return enfantsLus;
    const [sx, sy] = [cw ? boîte.w / cw : 1, ch ? boîte.h / ch : 1];
    for (const o of enfantsLus) {
      o.x = (o.x - cx) * sx;
      o.y = (o.y - cy) * sy;
      // Un objet tourné d'un quart de tour échange ses côtés.
      const couché = Math.abs((((o.rot ?? 0) % 180) + 180) % 180 - 90) < 45;
      if (couché && Math.abs(sx - sy) > 0.001) {
        const [px, py] = [o.x + (o.w * sx) / 2, o.y + (o.h * sy) / 2];
        this.étirer(o, sy, sx);
        o.x = px - o.w / 2;
        o.y = py - o.h / 2;
      } else this.étirer(o, sx, sy);
    }
    return [sansVide<GroupObject>({ ...id, ...boîte, type: 'group', children: enfantsLus, ...lireEffets(pr, l) })];
  }
  /** Un groupe étire ses formes, jamais la taille de leur texte. */
  private étirer(o: SlideObject, sx: number, sy: number): void {
    if (sx === 1 && sy === 1) return;
    o.w *= sx;
    o.h *= sy;
    if (o.type === 'group') for (const c of o.children) { c.x *= sx; c.y *= sy; this.étirer(c, sx, sy); }
    if (o.type === 'table') { o.cols = o.cols.map((x) => x * sx); for (const r of o.rows) r.h *= sy; }
  }

  private cadre(e: Element, l: Lecture): SlideObject[] {
    const ph = lirePh(e);
    const place = ph && placeDe(this.page.disposition, { ph });
    const boîte = lireXfrm(premier(e, 'xfrm')) ?? (place && { x: place.x, y: place.y, w: place.w, h: place.h }) ?? { x: 40, y: 40, w: 400, h: 300 };
    const base = { ...this.identité(e, l), ...boîte, ...(ph ? { ph } : {}) };
    const données = premier(e, 'graphic', 'graphicData');
    const tbl = premier(données, 'tbl');
    if (tbl) return [{ ...this.tableau(tbl, l), ...base, h: Math.max(boîte.h, 1) } as TableObject];
    const relations = l.p.relations(l.partie);
    const graphique = premier(données, 'chart');
    if (graphique) {
      const cible = relations.get(attr(graphique, 'id') ?? '')?.cible;
      let lu: ReturnType<typeof lireGraphique> = null;
      try { lu = cible ? lireGraphique(l.p.racine(cible), l.thème) : null; } catch { lu = null; }
      if (lu) {
        // Une série à la couleur de son rang suit le thème : ce n'est pas une couleur choisie.
        lu.graphique.séries.forEach((s, i) => { if (s.couleur && s.couleur === l.thème.couleurs[`accent${(i % 6) + 1}`]) delete s.couleur; });
        colorerSelonStyle(lu.graphique, attrNombre(descendants(l.p.racine(cible!), 'style')[0], 'val') ?? 2, l);
        return [{ ...base, type: 'chart', chart: lu.graphique }];
      }
      perdre(l, 'graphique');
      return [this.repère(base, 'Graphique non repris')];
    }
    const schéma = premier(données, 'relIds');
    if (schéma) return this.smartArt(schéma, base, l);
    // Objet d'un autre logiciel (Excel, équation…) : PowerPoint en garde toujours une image.
    const image = descendants(données, 'pic')[0];
    if (image) {
      perdre(l, 'objet');
      const [lue] = this.image(image, l);
      if (lue) return [Object.assign(lue, { x: base.x, y: base.y, w: base.w, h: base.h })];
    }
    perdre(l, 'objet');
    return [this.repère(base, 'Objet non repris')];
  }
  private repère(base: { id: string } & Boîte, texte: string): SlideObject {
    const f = forme('rect', base.x, base.y, base.w, base.h, texte);
    return { ...f, ...base, fill: '#f1f3f6', stroke: { color: '#a9b1bd', width: 1, dash: 'dash' }, text: { ...f.text!, fit: 'shrink', levels: [{ align: 'center', color: '#5b6678', size: 14 }] } };
  }

  private smartArt(ids: Element, base: { id: string } & Boîte, l: Lecture): SlideObject[] {
    const relations = l.p.relations(l.partie);
    const données = relations.get(attr(ids, 'dm') ?? '')?.cible;
    const racine = données ? l.p.racine(données) : null;
    const dessin = relations.get(attr(descendants(racine, 'dataModelExt')[0], 'relId') ?? '')?.cible ?? (données ? données.replace(/data(\d*)\.xml$/, 'drawing$1.xml') : '');
    const arbre = premier(dessin ? l.p.racine(dessin) : null, 'spTree');
    perdre(l, 'smartart');
    if (arbre) {
      const children = this.objets(arbre, { ...l, partie: dessin });
      if (children.length) return [{ ...base, type: 'group', children }];
    }
    // Pas de dessin de repli : au moins le texte, en liste.
    const textes = descendants(racine, 'pt').filter((p) => !/^(pres|parTrans|sibTrans)$/.test(attr(p, 'type') ?? '')).map((p) => descendants(p, 't').map((t) => t.textContent).join('')).filter(Boolean);
    const f = forme('rect', base.x, base.y, base.w, base.h, textes.join('\n'));
    return textes.length ? [{ ...f, ...base, fill: null, textBox: true, text: { ...f.text!, anchor: 'top', fit: 'shrink', levels: [{ bullet: { char: '•' }, margin: 24, indent: -24 }] } }] : [];
  }

  private tableau(tbl: Element, l: Lecture): Pick<TableObject, 'type' | 'cols' | 'rows' | 'look'> {
    const pr = premier(tbl, 'tblPr');
    const cols = enfants(premier(tbl, 'tblGrid'), 'gridCol').map((g) => Math.max(1, enPx(attrNombre(g, 'w'))));
    const vrai = (n: string): true | undefined => (attr(pr, n) !== null && estOui(pr, n) ? true : undefined);
    const options = { header: vrai('firstRow'), banded: vrai('bandRow'), firstCol: vrai('firstCol'), lastRow: vrai('lastRow'), lastCol: vrai('lastCol') };
    const guid = premier(pr, 'tableStyleId')?.textContent?.trim().toUpperCase() ?? '';
    const défini = enfants(l.p.racine('ppt/tableStyles.xml'), 'tblStyle').find((s) => attr(s, 'styleId')?.toUpperCase() === guid);
    const maison = /^Text to One - (clair|fonce|moyen|grille) - (\S+)$/.exec(attr(défini, 'styleName') ?? '');
    const connu = maison ? { style: maison[1] as TableLook['style'], color: maison[2] } : STYLES_DE_TABLEAU[guid];
    const look: TableLook | undefined = connu && sansVide({ ...connu, ...options });
    const style = look ? undefined : défini;
    const lignes = enfants(tbl, 'tr');
    const rows = lignes.map((tr, r) => {
      const cells = enfants(tr, 'tc').slice(0, cols.length).map((tc, c): Cell => {
        const tcPr = premier(tc, 'tcPr');
        const parties = style ? partiesDuStyle(style, options, r, c, lignes.length, cols.length) : [];
        let fill = lireFond(tcPr, l);
        const borders: Borders = {};
        for (const [k, nom] of [['l', 'lnL'], ['t', 'lnT'], ['r', 'lnR'], ['b', 'lnB']] as const) {
          const t = lireTrait(premier(tcPr, nom), l);
          if (t !== undefined) borders[k] = t;
        }
        const encre: LevelStyle = {};
        for (const partie of parties) {
          const tcStyle = premier(partie.e, 'tcStyle');
          const f = fill === undefined ? (lireFond(premier(tcStyle, 'fill'), l) ?? (premier(tcStyle, 'fillRef') ? lireCouleurDml(premier(tcStyle, 'fillRef'), l) : undefined)) : undefined;
          if (f !== undefined) fill = f;
          for (const k of ['l', 't', 'r', 'b'] as const) {
            if (borders[k] !== undefined) continue;
            const bord = premier(tcStyle, 'tcBdr', partie.côtés[k]);
            const t = lireTrait(premier(bord, 'ln'), l, premier(bord, 'lnRef') ? { color: lireCouleurDml(premier(bord, 'lnRef'), l) ?? 'tx1', width: 1 } : undefined);
            if (t !== undefined) borders[k] = t;
          }
          const tx = premier(partie.e, 'tcTxStyle');
          if (attr(tx, 'b') === 'on') encre.bold ??= true;
          if (attr(tx, 'i') === 'on') encre.italic ??= true;
          encre.color ??= lireCouleurDml(tx, l) ?? lireCouleurDml(premier(tx, 'fontRef'), l) ?? undefined;
        }
        const niveaux = Array.from({ length: 9 }, () => sansVide<LevelStyle>({ ...NIVEAU_DE_BASE, ...(connu ? { color: undefined } : {}), ...encre }));
        const text = lireCorps(premier(tc, 'txBody'), l, niveaux, null);
        if (connu && text.levels) { for (const n of text.levels) if (n.color === undefined) delete n.color; if (!text.levels.some((n) => Object.keys(n).length)) delete text.levels; }
        const marges = ['marL', 'marT', 'marR', 'marB'].map((n) => attrNombre(tcPr, n));
        const mise = sansVide<TextLayout>({ anchor: ({ ctr: 'middle', b: 'bottom' } as const)[attr(tcPr, 'anchor') ?? ''], inset: marges.some((v) => v !== undefined) ? [enPx(marges[0] ?? 91440), enPx(marges[1] ?? 45720), enPx(marges[2] ?? 91440), enPx(marges[3] ?? 45720)] : undefined, vert: attr(tcPr, 'vert') === 'vert270' ? 'vert270' : /^(vert|eaVert)$/.test(attr(tcPr, 'vert') ?? '') ? 'vert' : undefined });
        delete text.fit;
        return sansVide<Cell>({ text: { ...text, ...mise }, fill, borders: Object.keys(borders).length ? borders : undefined, colspan: (attrNombre(tc, 'gridSpan') ?? 1) > 1 ? attrNombre(tc, 'gridSpan') : undefined, rowspan: (attrNombre(tc, 'rowSpan') ?? 1) > 1 ? attrNombre(tc, 'rowSpan') : undefined, merged: ['hMerge', 'vMerge'].some((n) => attr(tc, n) !== null && estOui(tc, n)) || undefined });
      });
      while (cells.length < cols.length) cells.push({ text: { paragraphs: [{ runs: [] }] } });
      return { h: Math.max(1, enPx(attrNombre(tr, 'h'))), cells };
    });
    const t = { type: 'table' as const, cols, rows, ...(look ? { look } : {}) };
    // Ce que chaque cellule répète du style du tableau n'est pas un choix à garder : elle doit suivre le style.
    if (look) rows.forEach((r, i) => r.cells.forEach((cellule, j) => {
      const a = aspectDeCellule({ ...t, rows: rows.map((x, k) => (k === i ? { ...x, cells: x.cells.map((y, m) => (m === j ? { ...y, fill: undefined, borders: undefined } : y)) } : x)) } as TableObject, i, j);
      if (cellule.fill !== undefined && JSON.stringify(cellule.fill) === JSON.stringify(a.fill)) delete cellule.fill;
      const voisins = { l: [i, j - 1, 'r'], t: [i - 1, j, 'b'], r: [i, j + (cellule.colspan ?? 1), 'l'], b: [i + (cellule.rowspan ?? 1), j, 't'] } as const;
      for (const k of ['l', 't', 'r', 'b'] as const) {
        const [vi, vj, o] = voisins[k];
        const nu = rows[vi]?.cells[vj] ? aspectDeCellule({ ...t, rows: rows.map((x) => ({ ...x, cells: x.cells.map(({ fill: _f, borders: _b, ...y }) => y) })) } as TableObject, vi, vj).borders[o] : null;
        const attendu = traitCommun(a.borders[k], nu, false, false);
        if (cellule.borders?.[k] !== undefined && JSON.stringify(arrondi(cellule.borders[k])) === JSON.stringify(arrondi(attendu))) delete cellule.borders[k];
      }
      if (cellule.borders && !Object.keys(cellule.borders).length) delete cellule.borders;
      for (const p of cellule.text.paragraphs) for (const r of [...p.runs, ...(p.end ? [p.end] : [])]) for (const c of ['bold', 'color'] as const) if (a.style[c] !== undefined && r[c] === a.style[c]) delete r[c];
    }));
    return t;
  }
}

/** Les anciens styles de graphique « d'une seule couleur » vont du plus foncé au plus clair d'une couleur du thème. */
function colorerSelonStyle(g: Graphique, style: number, l: Lecture): void {
  const rang = (style - 1) % 8;
  if (style > 48 || rang === 1 || g.type === 'secteurs' || g.type === 'anneau') return;
  const base = rang ? l.thème.couleurs[`accent${rang - 1}`] : (l.thème.couleurs.dk1 ?? '#000000');
  g.séries.forEach((s, i) => {
    const part = -70 + (140 * (i + 1)) / (g.séries.length + 1);
    s.couleur ??= nuancer(base, part, true);
  });
}

const arrondi = (s: Stroke | null): unknown => s && { ...s, width: Math.round(s.width * 10) };

/** Les styles de tableau les plus courants, que nous savons dessiner nous-mêmes. */
export const STYLES_DE_TABLEAU: Record<string, Pick<TableLook, 'style' | 'color'>> = {
  '{2D5ABB26-0587-4C30-8999-92F81FD0307C}': { style: 'aucun', color: 'tx1' }, '{5940675A-B579-460E-94D1-54222C63F5DA}': { style: 'grille', color: 'tx1' }, '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}': { style: 'moyen', color: 'tx1' },
  '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': { style: 'moyen', color: 'accent1' }, '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': { style: 'moyen', color: 'accent2' }, '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': { style: 'moyen', color: 'accent3' },
  '{00A15C55-8517-42AA-B614-E9B94910E393}': { style: 'moyen', color: 'accent4' }, '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': { style: 'moyen', color: 'accent5' }, '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': { style: 'moyen', color: 'accent6' },
};

type Côtés = Record<'l' | 't' | 'r' | 'b', string>;
/** Les parties d'un style de tableau qui touchent une cellule, de la plus précise à la plus générale. */
function partiesDuStyle(style: Element, o: Partial<Record<'header' | 'banded' | 'firstCol' | 'lastRow' | 'lastCol', boolean>>, r: number, c: number, R: number, C: number): { e: Element | undefined; côtés: Côtés }[] {
  const entête = o.header && r === 0;
  const total = o.lastRow && r === R - 1;
  const bords = (a: { g?: boolean; d?: boolean; h?: boolean; b?: boolean }): Côtés => ({ l: a.g ? 'left' : 'insideV', r: a.d ? 'right' : 'insideV', t: a.h ? 'top' : 'insideH', b: a.b ? 'bottom' : 'insideH' });
  const ligne = bords({ g: c === 0, d: c === C - 1, h: true, b: true });
  const colonne = bords({ g: true, d: true, h: r === 0, b: r === R - 1 });
  const parties: [string, boolean | undefined, Côtés][] = [
    ['firstRow', entête, ligne], ['lastRow', total, ligne], ['firstCol', o.firstCol && c === 0, colonne], ['lastCol', o.lastCol && c === C - 1, colonne],
    [(r - (o.header ? 1 : 0)) % 2 === 0 ? 'band1H' : 'band2H', o.banded && !entête && !total, ligne], ['wholeTbl', true, bords({ g: c === 0, d: c === C - 1, h: r === 0, b: r === R - 1 })],
  ];
  return parties.filter(([, oui]) => oui).map(([nom, , côtés]) => ({ e: premier(style, nom), côtés }));
}

// ---------- Transitions et animations ----------

const NOMS_DE_TRANSITION: Record<string, TransitionType> = { fade: 'fade', push: 'push', wipe: 'wipe', split: 'split', cover: 'cover', pull: 'uncover', cut: 'cut', zoom: 'zoom', dissolve: 'dissolve', circle: 'circle', blinds: 'blinds', random: 'random', flip: 'flip', pan: 'push', reveal: 'fade', doors: 'split', diamond: 'circle', plus: 'circle', wheel: 'circle', wedge: 'circle', checker: 'dissolve', comb: 'blinds', strips: 'wipe', randomBar: 'blinds', newsflash: 'zoom', warp: 'zoom', flythrough: 'zoom', gallery: 'push', conveyor: 'push', switch: 'flip', prism: 'flip', vortex: 'dissolve', shred: 'dissolve', ripple: 'circle', honeycomb: 'dissolve', glitter: 'dissolve', window: 'split', ferris: 'push', flash: 'fade' };
function lireTransition(racine: Element): Transition | undefined {
  const directe = premier(racine, 'transition');
  const alternative = enfants(racine, 'AlternateContent').find((a) => descendants(a, 'transition').length);
  const choix = premier(alternative, 'Choice', 'transition');
  const repli = premier(alternative, 'Fallback', 'transition');
  const e = directe ?? choix ?? repli;
  if (!e) return undefined;
  const effet = enfants(e).find((x) => NOMS_DE_TRANSITION[x.localName]) ?? enfants(repli).find((x) => NOMS_DE_TRANSITION[x.localName]) ?? enfants(e).find((x) => !/^(sndAc|extLst)$/.test(x.localName));
  const durée = attrNombre(e, 'dur') ?? { slow: 1000, med: 700, fast: 400 }[attr(e, 'spd') ?? 'fast'] ?? 500;
  const dir = /^([lrud])/.exec(attr(effet, 'dir') ?? '')?.[1] as Transition['dir'];
  const t = sansVide<Transition>({ type: effet ? (NOMS_DE_TRANSITION[effet.localName] ?? 'fade') : null, dir, duration: durée, after: attrNombre(e, 'advTm'), noClick: attr(e, 'advClick') !== null && !estOui(e, 'advClick') ? true : undefined });
  return t.type || t.after !== undefined || t.noClick ? t : undefined;
}

const ENTRÉES: Record<number, AnimEffect> = { 1: 'appear', 2: 'fly', 3: 'split', 10: 'fade', 16: 'split', 22: 'wipe', 23: 'zoom', 26: 'bounce', 31: 'zoom', 42: 'float', 47: 'float', 37: 'float', 53: 'zoom', 12: 'fly', 18: 'wipe', 21: 'wipe', 45: 'zoom', 49: 'spin' };
const ACCENTS: Record<number, AnimEffect> = { 6: 'grow', 8: 'spin', 26: 'pulse', 32: 'teeter', 35: 'blink', 1: 'color', 3: 'color', 7: 'color', 19: 'color', 21: 'color', 27: 'color' };
const CÔTÉS: Record<number, Anim['dir']> = { 1: 'u', 2: 'r', 4: 'd', 8: 'l', 3: 'r', 6: 'd', 9: 'u', 12: 'l' };
function lireAnimations(racine: Element, noms: Map<string, string>, connus: Set<string>, l: Lecture): Anim[] {
  const anims: Anim[] = [];
  const paragraphes = new Set(descendants(premier(racine, 'timing', 'bldLst'), 'bldP').filter((b) => /^(p|cust)$/.test(attr(b, 'build') ?? '')).map((b) => attr(b, 'spid') ?? ''));
  for (const c of descendants(premier(racine, 'timing'), 'cTn')) {
    const classe = attr(c, 'presetClass');
    const déclenche = attr(c, 'nodeType');
    if (!classe || !/^(clickEffect|withEffect|afterEffect)$/.test(déclenche ?? '')) continue;
    if (classe === 'mediacall' || classe === 'verb') continue;
    const cible = descendants(c, 'spTgt')[0];
    const spid = attr(cible, 'spid') ?? '';
    const target = noms.get(spid);
    if (!target || !connus.has(target)) continue;
    const kind = classe === 'path' ? 'emph' : (classe as Anim['kind']);
    if (!/^(entr|emph|exit)$/.test(kind)) continue;
    if (classe === 'path') perdre(l, 'trajectoire');
    const parParagraphe = descendants(cible, 'pRg').length > 0;
    const précédente = anims[anims.length - 1];
    if (parParagraphe && précédente?.target === target && précédente.kind === kind && précédente.byParagraph) continue;
    const n = attrNombre(c, 'presetID') ?? 1;
    const effect = classe === 'path' ? 'float' : (kind === 'emph' ? ACCENTS[n] : ENTRÉES[n]) ?? (kind === 'emph' ? 'pulse' : 'fade');
    const durées = descendants(premier(c, 'childTnLst'), 'cTn').map((x) => attrNombre(x, 'dur') ?? 0).filter((d) => d > 1);
    const délai = attrNombre(premier(c, 'stCondLst', 'cond'), 'delay');
    anims.push(sansVide<Anim>({ id: nouvelId(), target, kind, effect, dir: /^(fly|wipe|float)$/.test(effect) ? (CÔTÉS[attrNombre(c, 'presetSubtype') ?? 0] ?? (effect === 'float' ? 'd' : 'd')) : undefined, trigger: déclenche === 'clickEffect' ? 'click' : déclenche === 'withEffect' ? 'with' : 'after', duration: durées.length ? Math.min(60000, Math.max(...durées)) : 500, delay: délai || undefined, byParagraph: parParagraphe && paragraphes.has(spid) ? true : parParagraphe || undefined }));
  }
  return anims;
}

/** Les sons et vidéos qui partent seuls ou recommencent sans fin. */
function lireLecteurs(racine: Element, noms: Map<string, string>, objets: Map<string, SlideObject>): void {
  for (const c of descendants(premier(racine, 'timing'), 'cTn')) {
    const parent = c.parentElement?.localName;
    const auto = attr(c, 'presetClass') === 'mediacall' && attr(c, 'presetID') === '1' && attr(c, 'nodeType') !== 'clickEffect';
    if (!auto && parent !== 'cMediaNode') continue;
    const o = objets.get(noms.get(attr(descendants(auto ? c : c.parentElement!, 'spTgt')[0], 'spid') ?? '') ?? '');
    if (o?.type !== 'media') continue;
    if (auto) o.autoplay = true;
    else if (attr(c, 'repeatCount') === 'indefinite') o.loop = true;
  }
}

// ---------- Présentation ----------

const cloner = <T,>(v: T): T => structuredClone(v);
const PHRASES: [string, (n: number) => string][] = [
  ['smartart', (n) => `${n > 1 ? `${n} graphiques SmartArt ont été convertis` : 'Un graphique SmartArt a été converti'} en formes : leur texte et leur aspect sont gardés, mais plus leur disposition automatique.`],
  ['emf', (n) => `${n > 1 ? `${n} images sont` : 'Une image est'} dans un format de dessin Windows (EMF ou WMF) que Text to One ne sait pas afficher.`],
  ['image', (n) => `${n > 1 ? `${n} images manquent` : 'Une image manque'} dans le fichier ou ${n > 1 ? 'sont' : 'est'} dans un format inconnu.`],
  ['média', (n) => `${n > 1 ? `${n} sons ou vidéos` : 'Un son ou une vidéo'} n'${n > 1 ? 'ont' : 'a'} pas pu être repris (fichier extérieur ou format non lisible) : seule l'image reste.`],
  ['gros-média', () => 'Une vidéo ou un son de plus de 25 Mo n’a pas été repris : seule son image reste.'],
  ['graphique', (n) => `${n > 1 ? `${n} graphiques sont` : 'Un graphique est'} d'un type que Text to One ne connaît pas.`],
  ['objet', (n) => `${n > 1 ? `${n} objets venant` : 'Un objet venant'} d'un autre logiciel ne ${n > 1 ? 'peuvent' : 'peut'} plus être ${n > 1 ? 'modifiés' : 'modifié'} : ${n > 1 ? 'leur' : 'son'} image est gardée.`],
  ['formule', () => 'Les formules mathématiques sont reprises en texte simple.'],
  ['encre', () => 'Les dessins à main levée (encre) n’ont pas été repris.'],
  ['trajectoire', () => 'Les animations qui suivent une trajectoire sont remplacées par un mouvement simple.'],
  ['commentaire', () => 'Les commentaires n’ont pas été repris.'],
  ['macro', () => 'Les macros du fichier ne sont pas reprises : elles ne seront pas dans la copie enregistrée.'],
  ['diapo', (n) => `${n > 1 ? `${n} diapositives étaient illisibles` : 'Une diapositive était illisible'} et n'${n > 1 ? 'ont' : 'a'} pas pu être ${n > 1 ? 'reprises' : 'reprise'}.`],
];
export const phrasesDePerte = (pertes: Map<string, number>): string[] => PHRASES.flatMap(([clé, phrase]) => (pertes.has(clé) ? [phrase(pertes.get(clé)!)] : []));

const INVITES: Record<string, string> = { title: 'Titre', ctrTitle: 'Titre de la présentation', subTitle: 'Sous-titre', pic: 'Image', dt: 'Date', ftr: 'Pied de page', sldNum: 'N°' };

export function importerPptx(octets: Uint8Array): { doc: SlidesDoc; warnings: string[] } {
  const p = new PaquetOoxml(octets, INVALIDE);
  const principale = p.principale() ?? 'ppt/presentation.xml';
  const racine = p.racine(principale);
  if (racine?.localName !== 'presentation') throw new FormatError(INVALIDE);
  const pertes = new Map<string, number>();
  const taille = premier(racine, 'sldSz');
  const [width, height] = [enPx(attrNombre(taille, 'cx') ?? 9144000), enPx(attrNombre(taille, 'cy') ?? 6858000)];

  const relations = p.relations(principale);
  const fiches = enfants(premier(racine, 'sldIdLst'), 'sldId').map((e) => ({ numéro: e.getAttribute('id') ?? '', partie: relations.get(Array.from(e.attributes).find((a) => a.localName === 'id' && a.name !== 'id')?.value ?? '')?.cible ?? '' })).filter((f) => p.fichiers[f.partie]);
  const diapos = new Map(fiches.map((f) => [f.partie, nouvelId()]));

  // ----- Masques -----
  const masques = new Map<string, Masque>();
  const texteParDéfaut = premier(racine, 'defaultTextStyle');
  let principal: string | null = null;
  const masque = (partie: string): Masque | null => {
    const connu = masques.get(partie);
    if (connu) return connu;
    const r = p.racine(partie);
    if (!r) return null;
    principal ??= partie;
    const partieThème = p.liée(partie, 'theme');
    const racineThème = partieThème ? p.racine(partieThème) : null;
    const carte = Object.fromEntries(Array.from(premier(r, 'clrMap')?.attributes ?? []).map((a) => [a.localName, a.value]));
    const l: Lecture = { p, partie, thème: lireThème(racineThème), racineThème, carte, principal: principal === partie, diapos, pertes };
    const styles = premier(r, 'txStyles');
    const m: Masque = { l, racine: r, niveaux: niveauxDuMasque(styles, l) };
    masques.set(partie, m);
    return m;
  };
  /** Un second masque a ses propres couleurs et polices : elles sont alors écrites en clair, pas par leur nom. */
  function niveauxDuMasque(styles: Element | undefined, l: Lecture): Masque['niveaux'] {
    const nu = Array.from({ length: 9 }, () => ({ ...NIVEAU_DE_BASE, ...(l.principal ? {} : { color: l.thème.couleurs[l.carte.tx1 ?? 'dk1'] ?? '#000000', font: nettoyerPolice(l.thème.policeTexte) ?? '+texte' }) }));
    return { title: lireNiveaux(premier(styles, 'titleStyle'), l, nu), body: lireNiveaux(premier(styles, 'bodyStyle'), l, nu), other: lireNiveaux(premier(styles, 'otherStyle'), l, lireNiveaux(texteParDéfaut, l, nu)) };
  }
  const fondDePage = (r: Element, l: Lecture): Fill | undefined => {
    const bg = premier(r, 'cSld', 'bg');
    if (!bg) return undefined;
    const ref = premier(bg, 'bgRef');
    if (ref) return fondDeThème(attrNombre(ref, 'idx') ?? 1001, { ...l, phClr: lireCouleurDml(ref, l) ?? 'bg1' });
    return lireFond(premier(bg, 'bgPr'), l) ?? undefined;
  };

  // ----- Dispositions -----
  const dispositions = new Map<string, SlideLayout>();
  const niveauxDe = new Map<SlideLayout | undefined, Masque['niveaux']>();
  /** `page` : une diapositive qui change la correspondance des couleurs a droit à sa propre variante de la disposition. */
  const disposition = (partie: string, page?: Element): SlideLayout | undefined => {
    const remplacée = page && premier(page, 'clrMapOvr', 'overrideClrMapping');
    const clé = remplacée ? `${partie} ${Array.from(remplacée.attributes).map((a) => a.value).join(' ')}` : partie;
    const connue = dispositions.get(clé);
    if (connue) return connue;
    const r = p.racine(partie);
    const partieMasque = p.liée(partie, 'slideMaster');
    let m = partieMasque ? masque(partieMasque) : null;
    if (!r || !m) return undefined;
    const l: Lecture = { ...m.l, partie, ...surcharge(remplacée ? page : r, m.l) };
    if (l.carte !== m.l.carte) m = { racine: m.racine, l: { ...m.l, carte: l.carte, principal: false }, niveaux: niveauxDuMasque(premier(m.racine, 'txStyles'), l) };
    const { niveaux, racine: racineMasque, l: lMasque } = m;
    const phMasque = (type: string): Element | undefined => descendants(premier(racineMasque, 'cSld', 'spTree'), 'sp').find((sp) => { const ph = lirePh(sp); return ph && familleDePlace(ph.type) === familleDePlace(type); });
    const places = descendants(premier(r, 'cSld', 'spTree'), 'sp').flatMap((sp): Place[] => {
      const ph = lirePh(sp);
      if (!ph) return [];
      const du = phMasque(ph.type);
      const boîte = lireXfrm(premier(sp, 'spPr', 'xfrm')) ?? lireXfrm(premier(du, 'spPr', 'xfrm')) ?? { x: width * 0.1, y: height * 0.1, w: width * 0.8, h: height * 0.2 };
      const famille = familleDePlace(ph.type);
      const base = famille === 'title' ? niveaux.title : famille === 'body' ? niveaux.body : niveaux.other;
      const siens = lireNiveaux(premier(sp, 'txBody', 'lstStyle'), l, lireNiveaux(premier(du, 'txBody', 'lstStyle'), lMasque, base));
      const invite = attr(premier(sp, 'nvSpPr', 'nvPr', 'ph'), 'hasCustomPrompt') === '1' ? texteDe({ paragraphs: lireParagraphes(premier(sp, 'txBody'), l) }).split('\n')[0] : undefined;
      return [sansVide<Place>({
        ph, x: boîte.x, y: boîte.y, w: boîte.w, h: boîte.h, rot: boîte.rot, prompt: invite || (INVITES[ph.type] ?? 'Texte'), text: { ...lireMise(premier(du, 'txBody', 'bodyPr')), ...lireMise(premier(sp, 'txBody', 'bodyPr')), levels: famille === 'body' ? siens : [siens[0]] },
        fill: lireFond(premier(sp, 'spPr'), l) ?? undefined, stroke: lireTrait(premier(sp, 'spPr', 'ln'), l) ?? undefined,
      })];
    });
    const lecteur = (l2: Lecture): LecteurDePage => new LecteurDePage({ l: l2, niveaux: niveaux.other, noms: new Map() }, true);
    const décorDuMasque = attr(r, 'showMasterSp') === '0' ? [] : lecteur(lMasque).objets(premier(racineMasque, 'cSld', 'spTree'), lMasque);
    const d = sansVide<SlideLayout>({ id: `l${dispositions.size + 1}`, name: attr(premier(r, 'cSld'), 'name') || 'Disposition', kind: ({ tx: 'obj' } as Record<string, string>)[attr(r, 'type') ?? ''] ?? attr(r, 'type') ?? 'cust', background: fondDePage(r, l) ?? fondDePage(racineMasque, lMasque), objects: [...décorDuMasque, ...lecteur(l).objets(premier(r, 'cSld', 'spTree'), l)], places });
    dispositions.set(clé, d);
    niveauxDe.set(d, niveaux);
    return d;
  };
  /** Une page peut remplacer la correspondance des couleurs de son masque : ses noms de couleur ne sont alors plus ceux du document. */
  function surcharge(r: Element, l: Lecture): Partial<Lecture> {
    const o = premier(r, 'clrMapOvr', 'overrideClrMapping');
    return o ? { carte: Object.fromEntries(Array.from(o.attributes).map((a) => [a.localName, a.value])), principal: false } : { carte: l.carte };
  }

  // ----- Diapositives -----
  const slides: Slide[] = [];
  for (const { partie } of fiches) {
    try {
      const r = p.racine(partie)!;
      const partieDisposition = p.liée(partie, 'slideLayout');
      const d = partieDisposition ? disposition(partieDisposition, r) : undefined;
      const m = partieDisposition ? masques.get(p.liée(partieDisposition, 'slideMaster') ?? '') : undefined;
      const base: Lecture = m?.l ?? { p, partie, thème: lireThème(null), racineThème: null, carte: {}, principal: false, diapos, pertes };
      const l: Lecture = { ...base, partie, ...surcharge(r, base) };
      const noms = new Map<string, string>();
      const lecteur = new LecteurDePage({ l, niveaux: niveauxDe.get(d)?.other ?? lireNiveaux(texteParDéfaut, l, Array.from({ length: 9 }, () => ({ ...NIVEAU_DE_BASE }))), disposition: d, noms });
      const objects = lecteur.objets(premier(r, 'cSld', 'spTree'), l);
      const parId = new Map([...tousLesObjets(objects)].map((o) => [o.id, o]));
      for (const o of parId.values()) {
        if (o.type !== 'shape') continue;
        for (const b of ['from', 'to'] as const) {
          const a = o[b];
          if (!a) continue;
          const cible = parId.get(noms.get(a.id.slice(1)) ?? '');
          const ronde = cible?.type === 'shape' && /^(ellipse|flowChartConnector)$/.test(cible.shape);
          const site = ronde ? a.site / 2 : a.site;
          if (cible && objects.includes(cible) && objects.includes(o) && Number.isInteger(site) && site < 4) o[b] = { id: cible.id, site };
          else delete o[b];
        }
      }
      lireLecteurs(r, noms, parId);
      const partieNotes = p.liée(partie, 'notesSlide');
      const corpsDesNotes = descendants(partieNotes ? p.racine(partieNotes) : null, 'sp').find((sp) => lirePh(sp)?.type === 'body');
      const notes = corpsDesNotes ? texteDe({ paragraphs: lireParagraphes(premier(corpsDesNotes, 'txBody'), l) }).trim() : '';
      if (p.liée(partie, 'comments')) perdre(l, 'commentaire');
      const anims = lireAnimations(r, noms, new Set(parId.keys()), l);
      slides.push(sansVide<Slide>({ id: diapos.get(partie)!, layout: d?.id, background: fondDePage(r, l), objects, notes: notes || undefined, hidden: attr(r, 'show') === '0' || attr(r, 'show') === 'false' ? true : undefined, transition: lireTransition(r), anims: anims.length ? anims : undefined, noDecor: attr(r, 'showMasterSp') === '0' || attr(r, 'showMasterSp') === 'false' ? true : undefined }));
    } catch (e) {
      if (!(e instanceof FormatError)) console.error(e);
      pertes.set('diapo', (pertes.get('diapo') ?? 0) + 1);
    }
  }

  // Les autres dispositions du masque principal restent proposées pour les nouvelles diapositives.
  const partieMasque = principal ?? enfants(premier(racine, 'sldMasterIdLst'), 'sldMasterId').map((e) => relations.get(attrRelation(e))?.cible).find((c) => c && p.fichiers[c]) ?? null;
  const m = partieMasque ? masque(partieMasque) : null;
  if (partieMasque) for (const r of p.relations(partieMasque).values()) if (r.type === 'slideLayout' && dispositions.size < 60) try { disposition(r.cible); } catch { /* une disposition abîmée n'empêche pas d'ouvrir le reste */ }

  const doc = documentVide('simple', width, height);
  if (m) {
    const { thème, carte } = m.l;
    const theme: Thème = { id: 'fichier', name: attr(m.l.racineThème, 'name') || 'Thème du fichier', colors: { ...doc.theme.colors }, titleFont: nettoyerPolice(thème.policeTitres) ?? 'Calibri', bodyFont: nettoyerPolice(thème.policeTexte) ?? 'Calibri' };
    for (const c of CLÉS_DE_COULEUR) theme.colors[c] = thème.couleurs[carte[c] ?? ({ tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' } as Partial<Record<CléDeCouleur, string>>)[c] ?? c] ?? theme.colors[c];
    doc.theme = theme;
    doc.background = fondDePage(m.racine, m.l) ?? 'bg1';
  }
  if (dispositions.size) doc.layouts = [...dispositions.values()];
  doc.slides = slides;

  // ----- Sections, lecture en boucle, macros -----
  const parNuméro = new Map(fiches.map((f) => [f.numéro, diapos.get(f.partie)!]));
  for (const s of descendants(premier(racine, 'extLst'), 'section')) {
    const première = descendants(s, 'sldId').map((e) => slides.find((d) => d.id === parNuméro.get(attr(e, 'id') ?? ''))).find(Boolean);
    if (première && !première.section) première.section = (attr(s, 'name') || 'Section').slice(0, 200);
  }
  const propriétés = p.liée(principale, 'presProps');
  const défilement = premier(propriétés ? p.racine(propriétés) : null, 'showPr');
  if (défilement && attr(défilement, 'loop') !== null && estOui(défilement, 'loop')) doc.loop = true;
  if (Object.keys(p.fichiers).some((f) => /vbaProject\.bin$/i.test(f))) pertes.set('macro', 1);
  return { doc: nettoyerPrésentation(cloner(doc)), warnings: phrasesDePerte(pertes) };
}
const attrRelation = (e: Element): string => Array.from(e.attributes).find((a) => a.localName === 'id' && a.name !== 'id')?.value ?? '';

export default importerPptx;
