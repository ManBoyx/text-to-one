import { mixer } from '../../shared/themes';
import { MEDIA_MAX_BYTES } from '../../shared/media';
import { estLigne, formeConnue } from '../../shared/formes';
import { chercherImage } from '../doc-import';
import { FormatError } from '../errors';
import { bytesToDataUrl } from '../images';
import { PROTÉGÉ } from '../ooxml/paquet';
import { CLÉS_DE_COULEUR, enHex, type CléDeCouleur, type Couleur, type Thème } from './couleurs';
import { DispositionsLues, INVITES, prendrePlace, type MaîtreLu } from './dispositions-lues';
import { CLÉS_DE_LETTRES, CLÉS_DE_PARAGRAPHE, signesLisibles, écart } from './ecarts';
import { NIVEAU_DE_BASE, styleDeNiveau } from './heritage';
import { estVideTexte, MARGES_DE_TEXTE, MAX_OBJECTS, MAX_SLIDES, nouvelId, sansVide, type Anim, type AnimEffect, type Borders, type Cell, type Dash, type Direction, type Fill, type GroupObject, type ImageObject, type LevelStyle, type LineEnd, type Paragraph, type PictureFill, type Place, type Run, type RunStyle, type ShapeObject, type Slide, type SlideObject, type SlidesDoc, type Stroke, type TableObject, type TextBody, type TextLayout, type Transition } from './model';
import { couleurTransparente } from './dml';
import { dessinDeBloc } from './metafichiers';
import { noter, phrasesDePerte, type Pertes } from './pertes';
import { B, Flux, lireListe, lireOptions, lireRépertoire, P, type Bloc, type Propriétés } from './ppt-binaire';
import { convertirRéglages, estMotArt, lireTracéBinaire, nomDeForme } from './ppt-formes';
import { enStyle, lireNiveauxDeMasque, lireRègle, lireRéglagesSeuls, lireStyle9, lireStyleDeTexte, type Réglages, type Tronçon } from './ppt-texte';
import { animationDe, CÔTÉS_D_ANIMATION } from './pptx-timing';
import { documentVide, estPied, objetDePlace } from './themes';
import { nettoyerLien, nettoyerPolice, nettoyerPrésentation } from './ttp';

/** Lecture des présentations d'avant 2007 (.ppt, .pps, .pot). */

const INVALIDE = "Ce fichier PowerPoint est abîmé ou n'est pas une présentation.";
const TROP_ANCIEN = 'Ce fichier vient d’une version de PowerPoint antérieure à 1997 : Text to One ne sait pas l’ouvrir. Enregistre-le d’abord en .pptx avec PowerPoint ou LibreOffice.';

/** Les distances sont comptées en 576es de pouce ; les propriétés de dessin, en 914 400es. */
const UNITÉ = 6;
const EMU = 9525;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const fixe = (v: number): number => (v | 0) / 65536;

/** Les sortes de textes, et celle dont chacune dérive. */
const [TITRE, CORPS, NOTES, AUTRE, CORPS_CENTRÉ, TITRE_CENTRÉ] = [0, 1, 2, 4, 5, 6];
const PARENTE: Record<number, number> = { 5: 1, 6: 0, 7: 1, 8: 1 };

/** Le type d'emplacement de chaque numéro ; ceux des masques puis ceux des diapositives. */
const PLACES: Record<number, string> = { 1: 'title', 2: 'obj', 3: 'ctrTitle', 4: 'subTitle', 7: 'dt', 8: 'sldNum', 9: 'ftr', 13: 'title', 14: 'obj', 15: 'ctrTitle', 16: 'subTitle', 17: 'title', 18: 'obj', 19: 'obj', 20: 'obj', 21: 'obj', 22: 'obj', 23: 'obj', 24: 'obj', 25: 'obj', 26: 'pic' };

/** Le rang de chaque couleur dans le jeu de huit couleurs d'un masque. */
const CLÉS: CléDeCouleur[] = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'hlink', 'folHlink'];

interface Texte { sorte: number; texte: string; paras: Tronçon[]; lettres: Tronçon[]; règle: { marge?: number; retrait?: number; tabulation?: number }[]; champs: Map<number, 'slidenum' | 'date' | 'pied' | 'entete' | 'dateLibre'>; liens: { de: number; à: number; lien: string }[]; style9: ReturnType<typeof lireStyle9> }
interface Pied { date?: 'auto' | string; texte?: string; numéro: boolean; date0: boolean; texte0: boolean }
interface MaîtrePpt extends MaîtreLu {
  couleurs: string[];
  styles: Map<number, Réglages[]>;
  /** Les propriétés de dessin de ses formes, dont héritent celles des diapositives. */
  formes: Map<number, Propriétés>;
  parent?: MaîtrePpt;
}
type Boîte = { x: number; y: number; w: number; h: number };
/** Le passage des mesures d'un groupe à celles de la page. */
interface Repère { x: number; y: number; kx: number; ky: number }
const PAGE: Repère = { x: 0, y: 0, kx: 1 / UNITÉ, ky: 1 / UNITÉ };

/** Les propriétés d'une forme par-dessus celles de son modèle ; les réponses oui/non se complètent une à une. */
function hériter(propres: Propriétés, modèle: Propriétés | undefined): Propriétés {
  if (!modèle) return propres;
  const p: Propriétés = new Map([...modèle, ...propres]);
  for (const [clé, { v }] of propres) {
    const m = (clé & 0x3f) === 0x3f ? modèle.get(clé)?.v : undefined;
    if (m === undefined) continue;
    const réglé = v >>> 16;
    p.set(clé, { v: (((réglé | (m >>> 16)) << 16) | (v & réglé) | (m & 0xffff & ~réglé)) >>> 0 });
  }
  return p;
}

class LecteurPpt {
  readonly polices: string[] = [];
  readonly couleursDuDocument: string[] = [];
  /** Les réglages des textes ordinaires, communs à tout le fichier. */
  ordinaires: Réglages[] = [];
  readonly pertes: Pertes = new Map();
  readonly liens = new Map<number, string>();
  readonly médias = new Map<number, { type: number; son?: number }>();
  readonly sons = new Map<number, Uint8Array>();
  /** Identifiant PowerPoint d'une diapositive → le nôtre. */
  readonly ids = new Map<number, string>();
  readonly fiches: { où: number; taille: number; bloc: Bloc }[] = [];
  thème!: Thème;
  private readonly images = new Map<number, string | null>();
  private compte = 0;

  // État de la page en cours.
  maître: MaîtrePpt | undefined;
  couleurs: string[] = [];
  textes: Texte[] = [];
  readonly noms = new Map<number, string>();
  private raccords: { o: ShapeObject; bout: 'from' | 'to'; spid: number; site: number }[] = [];
  pied: Pied | undefined;

  constructor(readonly f: Flux, private readonly blip: Uint8Array) {}

  // ---------- Couleurs et images ----------

  /** Une couleur du thème si elle a gardé sa valeur dans ce masque, sinon la couleur elle-même. */
  duJeu(i: number): Couleur {
    const hex = this.couleurs[i] ?? this.couleursDuDocument[i] ?? '#000000';
    return this.thème.colors[CLÉS[i]] === hex ? CLÉS[i] : hex;
  }
  private hex = (v: number): string => `#${[v & 255, (v >> 8) & 255, (v >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  couleurDeTexte = (v: number): Couleur | undefined => { const i = v >>> 24; return i < 8 ? this.duJeu(i) : i === 0xfe ? this.hex(v) : undefined; };
  couleurDeDessin(v: number, p?: Propriétés): Couleur {
    const genre = v >>> 24;
    if (genre & 0x08) return this.duJeu(v & 7);
    if (genre & 0x10) {
      // « La couleur du fond, plus sombre de tant » : le calcul est écrit dans la couleur.
      const [base, op, n] = [v & 0xff, (v >> 8) & 0x0f, (v >> 16) & 0xff];
      const source = base === 0xf0 || base === 0xf7 ? P.fond : base === 0xf1 || base === 0xf3 ? P.trait : base === 0xf2 ? P.fond2 : base === 0xf4 ? P.ombre : undefined;
      if (source) {
        const lu = p?.get(source)?.v ?? 0xffffff;
        const c = enHex((lu >>> 24) & 0x10 ? '#808080' : this.couleurDeDessin(lu), this.thème);
        return op === 1 ? mixer('#000000', c, n / 255) : op === 2 ? mixer('#ffffff', c, n / 255) : c;
      }
      return ({ 5: '#ffffff', 8: '#000000', 15: '#c0c0c0', 16: '#808080', 17: '#808080', 20: '#ffffff' } as Record<number, string>)[base] ?? '#000000';
    }
    return this.hex(v);
  }

  image(n: number): string | null {
    if (!n) return null;
    let src = this.images.get(n);
    if (src === undefined) { src = this.lireImage(n); this.images.set(n, src); }
    return src;
  }
  private lireImage(n: number): string | null {
    const fiche = this.fiches[n - 1];
    if (!fiche) { noter(this.pertes, 'image'); return null; }
    const incluse = chercherImage(this.f.o, fiche.bloc.a + 36 + this.f.u8(fiche.bloc.a + 33), fiche.bloc.b);
    const lue = incluse ?? (fiche.où !== 0xffffffff && fiche.où < this.blip.length ? chercherImage(this.blip, fiche.où, this.blip.length) : null);
    if (lue) return bytesToDataUrl(lue.octets, lue.type);
    const bloc = new Flux(this.blip).bloc(fiche.où);
    const type = bloc?.type ?? 0;
    const dessin = bloc && dessinDeBloc(this.blip, bloc.a, bloc.b, bloc.rang, type);
    if (dessin) return dessin;
    noter(this.pertes, type >= 0xf01a && type <= 0xf01c ? 'emf' : 'image');
    return null;
  }

  // ---------- Textes ----------

  private police = (n: number | undefined): string | undefined => {
    const nom = n === undefined ? undefined : this.polices[n];
    return nom === undefined ? undefined : nom === this.thème.titleFont && nom !== this.thème.bodyFont ? '+titre' : nom === this.thème.bodyFont ? '+texte' : nom;
  };
  style(r: Réglages): LevelStyle { return enStyle(r, this.police, this.couleurDeTexte); }

  /** Tous les réglages d'un niveau : le texte ordinaire, la sorte de texte dans le masque, puis ses niveaux un à un. */
  niveau(sorte: number, n: number, m: MaîtrePpt | undefined = this.maître): Réglages {
    let r: Réglages = { ...this.ordinaires[0] };
    const appliquer = (liste: Réglages[] | undefined): void => { for (let i = 0; i <= n; i++) r = { ...r, ...liste?.[i] }; };
    const base = m?.parent ?? m;
    // Le masque peut avoir son propre texte ordinaire ; sinon, c'est celui du document.
    if (sorte === AUTRE || sorte === 3) { appliquer(this.ordinaires); appliquer(base?.styles.get(AUTRE)); return r; }
    const parent = PARENTE[sorte];
    if (parent !== undefined) appliquer(base?.styles.get(parent));
    appliquer(base?.styles.get(sorte));
    if (m && m !== base) { if (parent !== undefined) appliquer(m.styles.get(parent)); appliquer(m.styles.get(sorte)); }
    return r;
  }

  /** Les textes écrits à la suite dans une liste ou dans une forme. */
  lireTextes(blocs: Bloc[]): Texte[] {
    const { f } = this;
    const sortie: Texte[] = [];
    let t: Texte | undefined;
    let clic: string | undefined;
    for (const b of blocs) {
      if (b.type === B.sorte) { sortie.push((t = { sorte: f.u32(b.a), texte: '', paras: [], lettres: [], règle: [], champs: new Map(), liens: [], style9: [] })); continue; }
      if (!t) {
        if (b.type !== B.unicode && b.type !== B.octets) continue;
        sortie.push((t = { sorte: AUTRE, texte: '', paras: [], lettres: [], règle: [], champs: new Map(), liens: [], style9: [] }));
      }
      if (b.type === B.unicode) t.texte = f.utf16(b.a, b.b);
      else if (b.type === B.octets) t.texte = f.latin(b.a, b.b);
      else if (b.type === B.styleDeTexte) Object.assign(t, lireStyleDeTexte(f, b, t.texte.length));
      else if (b.type === B.règle) t.règle = lireRègle(f, b);
      else if (b.type === B.numéro) t.champs.set(f.u32(b.a), 'slidenum');
      else if (b.type === B.date || b.type === B.dateRtf) t.champs.set(f.u32(b.a), 'date');
      else if (b.type === B.dateLibre) t.champs.set(f.u32(b.a), 'dateLibre');
      else if (b.type === B.pied) t.champs.set(f.u32(b.a), 'pied');
      else if (b.type === B.entête) t.champs.set(f.u32(b.a), 'entete');
      else if (b.type === B.clic) clic = this.clic(b);
      else if (b.type === B.étendueDeLien && clic) { t.liens.push({ de: f.u32(b.a), à: f.u32(b.a + 4), lien: clic }); clic = undefined; }
    }
    return sortie;
  }
  private clic(b: Bloc): string | undefined {
    const a = this.f.premier(b, B.atomeClic);
    if (!a) return undefined;
    const [lien, action, saut] = [this.f.u32(a.a + 4), this.f.u8(a.a + 8), this.f.u8(a.a + 10)];
    if (action === 3) return ({ 1: '#suivante', 2: '#precedente', 3: '#premiere', 4: '#derniere', 6: '#fin' } as Record<number, string>)[saut];
    return action === 4 ? this.liens.get(lien) : undefined;
  }

  /** Le corps d'une forme, écrit par rapport à ce dont il hérite. */
  corps(t: Texte, mise: TextLayout, place?: TextLayout, notes = false): TextBody {
    const niveaux = Array.from({ length: 5 }, (_, n) => this.niveau(t.sorte, n));
    const styles = niveaux.map((r) => this.style(r));
    const corps: TextBody = { ...mise, paragraphs: [] };
    if (!place && !notes) {
      const max = Math.min(5, 1 + Math.max(0, ...t.paras.map((p) => p.niveau)));
      const levels = styles.slice(0, max).map((s) => écart({ ...NIVEAU_DE_BASE, ...s }, NIVEAU_DE_BASE, [...CLÉS_DE_LETTRES, ...CLÉS_DE_PARAGRAPHE]) as LevelStyle);
      if (levels.some((l) => Object.keys(l).length)) corps.levels = levels;
    }
    const texte = t.texte.replace(/\r$/, '');
    let [début, ip, finP, il, finL] = [0, 0, t.paras[0]?.n ?? Infinity, 0, t.lettres[0]?.n ?? Infinity];
    const compteurs: number[] = [];
    for (const ligne of texte.split('\r')) {
      while (début >= finP && ip + 1 < t.paras.length) finP += t.paras[++ip].n;
      const tr = t.paras[ip];
      const n = tr?.niveau ?? 0;
      const base = niveaux[n];
      while (début >= finL && il + 1 < t.lettres.length) finL += t.lettres[++il].n;
      const premier = t.lettres[il]?.r ?? {};
      const neuf = t.style9.length ? t.style9[premier.rang9 ?? 0] : undefined;
      const règle = t.règle[n];
      const voulu = this.style({ ...base, ...premier, ...tr?.r, ...règle, ...neuf });
      const hérité = styleDeNiveau(corps, { mise: place }, n) as LevelStyle;
      if (voulu.bullet && !voulu.bullet.color && voulu.bullet.char !== undefined && !base.aCouleur) delete voulu.bullet.color;
      if (voulu.bullet?.num) { const attendu = (compteurs[n] ?? 0) + 1; const vrai = neuf?.début && compteurs[n] === undefined ? neuf.début : attendu; if (vrai !== attendu) voulu.bullet.start = vrai; compteurs[n] = vrai; compteurs.length = n + 1; } else compteurs.length = Math.min(compteurs.length, n);
      const para = sansVide<Paragraph>({ ...écart({ ...NIVEAU_DE_BASE, ...voulu } as LevelStyle, hérité, CLÉS_DE_PARAGRAPHE), level: n || undefined, runs: [] });
      const lettres = (r: Réglages): RunStyle => écart({ ...NIVEAU_DE_BASE, ...this.style({ ...base, ...r }) } as LevelStyle, hérité, CLÉS_DE_LETTRES) as RunStyle;
      if (!ligne) { const fin = lettres(premier); if (Object.keys(fin).length) para.end = fin; }
      for (let i = début; i < début + ligne.length;) {
        while (i >= finL && il + 1 < t.lettres.length) finL += t.lettres[++il].n;
        const champ = t.champs.get(i);
        const bornes = [début + ligne.length, finL > i ? finL : Infinity, ...[...t.champs.keys()].filter((k) => k > i), ...t.liens.flatMap((l) => [l.de, l.à]).filter((k) => k > i)];
        const j = champ ? i + 1 : Math.min(...bornes);
        const r = t.lettres[il]?.r ?? {};
        const lien = t.liens.find((l) => i >= l.de && i < l.à)?.lien;
        const text = texte.slice(i, j).replace(/\u000b/g, '\n').replace(/[\u0000-\u0008\u000c-\u001f]/g, '');
        const signes = this.polices[r.policeDeSigne ?? -1];
        const écrit = signesLisibles(text, this.polices[r.police ?? premier.police ?? base.police ?? -1], signes);
        const run: Run = sansVide({ ...lettres(r), ...écrit, link: lien });
        if (lien) { if (run.color === undefined || run.color === hérité.color) delete run.color; delete run.underline; }
        if (champ === 'slidenum' || champ === 'date') { run.text = ''; run.field = champ; }
        else if (champ) { const d = this.pied?.date; if (champ === 'dateLibre' && d === 'auto') { run.text = ''; run.field = 'date'; } else run.text = champ === 'pied' ? (this.pied?.texte ?? '') : champ === 'dateLibre' ? (d ?? '') : ''; }
        const avant = para.runs[para.runs.length - 1];
        const { text: _a, ...x } = run;
        const { text: _b, ...y } = avant ?? { text: '' };
        if (avant && !run.field && !avant.field && JSON.stringify(x) === JSON.stringify(y)) avant.text += run.text;
        else if (run.text || run.field) para.runs.push(run);
        i = j;
      }
      corps.paragraphs.push(para);
      début += ligne.length + 1;
    }
    return corps;
  }

  // ---------- Aspect ----------

  private valeur(p: Propriétés, clé: number): number | undefined { return p.get(clé)?.v; }
  /** Une réponse oui/non ; chacune est rangée dans un même nombre avec un témoin « c'est réglé ». */
  private oui(p: Propriétés, clé: number, bit: number, sinon: boolean): boolean {
    const v = p.get(clé)?.v ?? 0;
    return v & (bit << 16) ? !!(v & bit) : sinon;
  }
  fond(p: Propriétés, page = false, sinon = true): Fill {
    if (!this.oui(p, P.fondOui, 0x10, sinon)) return null;
    const opacité = (clé: number): string => { const v = this.valeur(p, clé); return v === undefined || v >= 65536 ? '' : `/${Math.round((v / 65536) * 100)}`; };
    const c1 = this.couleurDeDessin(this.valeur(p, P.fond) ?? 0xffffff, p) + opacité(P.opacitéDeFond);
    const c2 = this.couleurDeDessin(this.valeur(p, P.fond2) ?? 0xffffff, p) + opacité(P.opacitéDeFond2);
    const genre = this.valeur(p, P.genreDeFond) ?? 0;
    if (genre === 9) return page ? 'bg1' : null;
    if (genre === 1) return mixer(enHex(c2, this.thème), enHex(c1, this.thème), 0.5);
    if (genre === 2 || genre === 3) {
      const src = this.image(p.get(P.imageDeFond)?.v ?? 0);
      const alpha = this.valeur(p, P.opacitéDeFond);
      return src ? sansVide<PictureFill>({ type: 'picture', src, tile: genre === 2 ? (true as const) : undefined, opacity: alpha !== undefined && alpha < 65536 ? r2(alpha / 65536) : undefined }) : c1;
    }
    if (genre >= 4 && genre <= 8) {
      const foyer = Math.max(-100, Math.min(100, (this.valeur(p, P.foyer) ?? 0) | 0));
      const angle = fixe(this.valeur(p, P.angleDeFond) ?? 0);
      const nuances = lireListe(p.get(P.nuances)?.complexe, 2).map(([c, pos]) => ({ pos: Math.max(0, Math.min(100, r2(fixe(pos) * 100))), color: this.couleurDeDessin(c >>> 0, p) })).sort((a, b) => a.pos - b.pos);
      let stops = nuances.length > 1 ? nuances : [{ pos: 0, color: c1 }, { pos: 100, color: c2 }];
      if (genre === 5 || genre === 6) {
        // Du centre (ou d'un coin) vers les bords.
        if (foyer >= 0 && foyer < 50) stops = stops.map((s) => ({ ...s, pos: 100 - s.pos })).reverse();
        return { type: 'gradient', angle: 0, radial: true, stops };
      }
      // Le foyer est l'endroit où la seconde couleur est atteinte ; à 0 ou à 100, le dégradé va d'un bord à l'autre.
      const milieu = Math.abs(foyer);
      if (milieu > 0 && milieu < 100) {
        const aller = stops.map((s) => ({ ...s, pos: r2((s.pos * milieu) / 100) }));
        const retour = [...stops].reverse().slice(1).map((s) => ({ ...s, pos: r2(milieu + ((100 - s.pos) * (100 - milieu)) / 100) }));
        stops = [...aller, ...retour];
        if (foyer < 0) { const n = stops.length; const teintes = [...nuances.length > 1 ? nuances : [{ color: c1 }, { color: c2 }]].map((s) => s.color); const inverse = [...teintes].reverse(); stops = stops.map((s, i) => ({ ...s, color: i < inverse.length ? inverse[i] : teintes[Math.min(teintes.length - 1, i - inverse.length + 1)] })).slice(0, n); }
      } else if (milieu === 0) stops = stops.map((s) => ({ ...s, pos: 100 - s.pos })).reverse();
      return { type: 'gradient', angle: (((90 - angle) % 360) + 360) % 360, stops };
    }
    return c1;
  }
  trait(p: Propriétés, sinon = true): Stroke | null {
    if (!this.oui(p, P.traitOui, 8, sinon)) return null;
    const opacité = this.valeur(p, P.opacitéDeTrait);
    const largeur = r2((this.valeur(p, P.largeur) ?? EMU) / EMU);
    const bout = (genre: number, l: number, h: number): LineEnd | undefined => {
      const type = ([undefined, 'triangle', 'stealth', 'diamond', 'oval', 'arrow'] as const)[this.valeur(p, genre) ?? 0];
      const taille = Math.max(this.valeur(p, l) ?? 1, this.valeur(p, h) ?? 1);
      return type && sansVide({ type, size: (['sm', undefined, 'lg'] as const)[taille] });
    };
    const tirets = ([undefined, 'sysDash', 'sysDot', 'dashDot', 'lgDashDotDot', 'dot', 'dash', 'lgDash', 'dashDot', 'lgDashDot', 'lgDashDotDot'] as (Dash | undefined)[])[this.valeur(p, P.tirets) ?? 0];
    return sansVide({ color: this.couleurDeDessin(this.valeur(p, P.trait) ?? 0, p) + (opacité !== undefined && opacité < 65536 ? `/${Math.round((opacité / 65536) * 100)}` : ''), width: Math.max(0.25, largeur || 1), dash: tirets, head: bout(P.début, P.débutL, P.débutH), tail: bout(P.fin, P.finL, P.finH), double: (this.valeur(p, P.styleDeTrait) ?? 0) === 1 && largeur >= 3 ? true : undefined });
  }
  private ombre(p: Propriétés): SlideObject['shadow'] {
    if (!this.oui(p, P.ombreOui, 2, false)) return undefined;
    const [dx, dy] = [(this.valeur(p, P.ombreX) ?? 25400) | 0, (this.valeur(p, P.ombreY) ?? 25400) | 0].map((v) => v / EMU);
    const opacité = this.valeur(p, P.opacitéOmbre);
    return { color: this.couleurDeDessin(this.valeur(p, P.ombre) ?? 0x808080, p) + (opacité !== undefined && opacité < 65536 ? `/${Math.round((opacité / 65536) * 100)}` : ''), blur: 0, distance: r2(Math.min(200, Math.hypot(dx, dy))), angle: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) };
  }
  private mise(p: Propriétés): TextLayout & { centré?: boolean } {
    const marge = (clé: number, d: number): number => { const v = this.valeur(p, clé); return v === undefined ? d : r2((v | 0) / EMU); };
    const inset: [number, number, number, number] = [marge(P.texteG, MARGES_DE_TEXTE[0]), marge(P.texteH, MARGES_DE_TEXTE[1]), marge(P.texteD, MARGES_DE_TEXTE[2]), marge(P.texteB, MARGES_DE_TEXTE[3])];
    const a = this.valeur(p, P.ancrage) ?? 0;
    const sens = this.valeur(p, P.sens) ?? 0;
    return sansVide({ anchor: a === 1 || a === 4 ? ('middle' as const) : a === 2 || a === 5 || a === 7 || a === 9 ? ('bottom' as const) : undefined, inset: inset.some((v, i) => Math.abs(v - MARGES_DE_TEXTE[i]) > 0.1) ? inset : undefined, wrap: this.valeur(p, P.renvoi) === 2 ? false : undefined, vert: sens === 2 ? ('vert270' as const) : sens === 1 || sens === 3 || sens === 5 ? ('vert' as const) : undefined, fit: this.oui(p, P.texte, 2, false) ? ('grow' as const) : undefined, centré: a >= 3 && a <= 5 ? true : undefined });
  }

  // ---------- Formes ----------

  private rectangle(b: Bloc | undefined, r: Repère): Boîte | null {
    const { f } = this;
    if (!b) return null;
    let [g, h, d, bas] = [0, 0, 0, 0];
    if (b.type === B.ancreEnfant) [g, h, d, bas] = [0, 4, 8, 12].map((k) => f.i32(b.a + k));
    else if (b.b - b.a >= 16) [h, g, d, bas] = [0, 4, 8, 12].map((k) => f.i32(b.a + k));
    else [h, g, d, bas] = [0, 2, 4, 6].map((k) => f.i16(b.a + k));
    return { x: r.x + Math.min(g, d) * r.kx, y: r.y + Math.min(h, bas) * r.ky, w: Math.abs(d - g) * r.kx, h: Math.abs(bas - h) * r.ky };
  }

  /** Les objets d'un groupe (ou de la page entière), avec ce qu'il faut savoir de leur emplacement. */
  objets(groupe: Bloc | undefined, repère: Repère, contexte: ContexteDeForme, profondeur = 0): SlideObject[] {
    const sortie: SlideObject[] = [];
    if (profondeur > 20) return sortie;
    let tête = true;
    for (const b of this.f.enfants(groupe)) {
      if (this.compte > MAX_OBJECTS * 20 || sortie.length >= MAX_OBJECTS) break;
      if (b.type === B.forme) {
        if (tête) { tête = false; continue; } // la première décrit le groupe lui-même
        const o = this.forme(b, repère, contexte, profondeur);
        if (o) { sortie.push(o); this.compte++; }
      } else if (b.type === B.groupe) {
        tête = false;
        const o = this.groupe(b, repère, contexte, profondeur);
        if (o) { sortie.push(o); this.compte++; }
      }
    }
    return sortie;
  }

  private identité(b: Bloc, p: Propriétés, spid: number): { id: string } & Partial<SlideObject> {
    const id = nouvelId();
    if (spid) this.noms.set(spid, id);
    const texte = (clé: number): string | undefined => { const o = p.get(clé)?.complexe; return o ? new Flux(o).utf16(0, o.length).replace(/\0.*$/s, '').trim().slice(0, 500) || undefined : undefined; };
    const clic = this.f.enfants(this.f.premier(b, B.données), B.clic).map((x) => this.clic(x)).find(Boolean);
    return sansVide({ id, name: texte(P.nom), alt: texte(P.description), link: clic, hidden: this.oui(p, P.cadreOui, 2, false) ? (true as const) : undefined });
  }

  /** Rotation et retournements. Un objet tourné d'un quart de tour est rangé couché : ses côtés sont échangés. */
  private pose(b: Boîte, p: Propriétés, drapeaux: number): Boîte & Pick<SlideObject, 'rot' | 'flipH' | 'flipV'> {
    const rot = ((fixe(p.get(P.rotation)?.v ?? 0) % 360) + 360) % 360;
    const couché = (rot >= 45 && rot < 135) || (rot >= 225 && rot < 315);
    const [w, h] = couché ? [b.h, b.w] : [b.w, b.h];
    // Ici le retournement vient après la rotation ; chez nous, avant : le sens s'inverse.
    const sens = !(drapeaux & 0x40) !== !(drapeaux & 0x80) ? (360 - rot) % 360 : rot;
    return sansVide({ x: r2(b.x + (b.w - w) / 2), y: r2(b.y + (b.h - h) / 2), w: r2(w), h: r2(h), rot: sens ? r2(sens) : undefined, flipH: drapeaux & 0x40 ? true : undefined, flipV: drapeaux & 0x80 ? true : undefined });
  }

  private groupe(g: Bloc, repère: Repère, contexte: ContexteDeForme, profondeur: number): SlideObject | null {
    const { f } = this;
    const tête = f.premier(g, B.forme);
    if (!tête) return null;
    const p = lireOptions(f, [f.premier(tête, B.options), f.premier(tête, B.options2), f.premier(tête, B.options3)]);
    const [atome, cadre] = [f.premier(tête, B.atomeForme), f.premier(tête, B.repère)];
    const boîte = this.rectangle(f.premier(tête, B.ancre) ?? f.premier(tête, B.ancreEnfant), repère);
    const [spid, drapeaux] = [f.u32(atome?.a ?? -1), f.u32((atome?.a ?? -9) + 4)];
    if (!boîte || drapeaux & 8) return null;
    const pose = this.pose(boîte, p, drapeaux);
    const [gx, gy, dx, by] = cadre ? [0, 4, 8, 12].map((k) => f.i32(cadre.a + k)) : [0, 0, 1, 1];
    const interne: Repère = { kx: pose.w / (dx - gx || 1), ky: pose.h / (by - gy || 1), x: 0, y: 0 };
    interne.x = -gx * interne.kx;
    interne.y = -gy * interne.ky;
    const identité = this.identité(tête, p, spid);
    if ((p.get(P.tableau)?.v ?? 0) & 1) {
      const t = this.tableau(g, interne, contexte, { ...identité, ...pose } as SlideObject);
      if (t) return t;
    }
    const children = this.objets(g, interne, contexte, profondeur + 1);
    if (!children.length) return null;
    return { ...identité, type: 'group', ...pose, children } as GroupObject;
  }

  private forme(b: Bloc, repère: Repère, contexte: ContexteDeForme, profondeur: number): SlideObject | null {
    const { f } = this;
    const atome = f.premier(b, B.atomeForme);
    if (!atome) return null;
    const [spid, drapeaux, genre] = [f.u32(atome.a), f.u32(atome.a + 4), atome.rang];
    if (drapeaux & (8 | 4 | 0x400)) return null; // effacée, racine, ou fond de page
    const propres = lireOptions(f, [f.premier(b, B.options), f.premier(b, B.options2), f.premier(b, B.options3)]);
    const données = f.premier(b, B.données);
    const place = f.premier(données, B.typeDePlace);
    const pied12 = f.premier(données, B.placePied12);
    const numéro = place ? f.u8(place.a + 4) : pied12 ? f.u8(pied12.a) : 0;
    const modèle = propres.get(P.modèle)?.v;
    const p = hériter(propres, modèle ? (this.maître?.formes.get(modèle) ?? this.maître?.parent?.formes.get(modèle)) : undefined);
    contexte.retenir?.(spid, p);
    const boîte = this.rectangle(f.premier(b, B.ancre) ?? f.premier(b, B.ancreEnfant), repère);
    if (!boîte) return null;
    const pose = this.pose(boîte, p, drapeaux);
    const identité = this.identité(b, p, spid);
    if (identité.hidden && contexte.masque) return null;
    if (profondeur === 0) this.animer(données, identité.id, contexte);

    // ----- Le texte
    const zone = f.premier(b, B.texteDeForme);
    const renvoi = f.premier(zone, B.renvoi);
    const blocs = f.enfants(zone);
    let texte: Texte | undefined = renvoi ? this.textes[f.u32(renvoi.a)] : this.lireTextes(blocs)[0];
    const s9 = f.descendants(données, B.style9)[0];
    if (texte && s9) texte = { ...texte, style9: lireStyle9(f, s9) };
    if (texte && renvoi) {
      const liens = this.lireTextes([{ type: B.sorte, rang: 0, a: -9, b: -9 }, ...blocs.filter((x) => x.type === B.clic || x.type === B.étendueDeLien)])[0]?.liens ?? [];
      if (liens.length) texte = { ...texte, liens: [...texte.liens, ...liens] };
    }
    const { centré, ...mise } = this.mise(p);

    // ----- Les emplacements
    const type = PLACES[numéro];
    if (type && contexte.emplacement) {
      const suite = contexte.emplacement({ type, numéro, boîte: pose, mise, sorte: texte?.sorte, texte, p });
      if (suite === null) return null;
      if (suite) {
        const o = sansVide({ ...objetDePlace(suite), ...pose, ...identité, ph: { ...suite.ph } }) as ShapeObject;
        const aspect = { fill: this.fond(p, false, false), stroke: this.trait(p, false) };
        const image = this.imageDe(p, genre, données, { ...identité, ...pose, ph: { ...suite.ph } } as SlideObject);
        if (image) return image;
        Object.assign(o, aspect);
        const héritée = Object.fromEntries(Object.entries(mise).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((suite.text as Record<string, unknown>)[k]))) as TextLayout;
        // Ce que la disposition règle et que la forme remet à l'ordinaire doit être dit.
        for (const [k, v] of [['anchor', 'top'], ['fit', 'none'], ['wrap', true], ['inset', [...MARGES_DE_TEXTE]]] as const) if (suite.text[k] !== undefined && mise[k] === undefined) (héritée as Record<string, unknown>)[k] = v;
        o.text = texte?.texte.replace(/\r$/, '') || texte?.champs.size ? this.corps(texte!, héritée, suite.text) : { ...héritée, paragraphs: [{ runs: [] }] };
        return o;
      }
    }
    const image = this.imageDe(p, genre, données, { ...identité, ...pose } as SlideObject);
    if (image) return image;

    // ----- Une forme ordinaire
    const nom = nomDeForme(genre) ?? 'rect';
    const libre = genre === 0 || p.has(P.points) ? lireTracéBinaire(p, Math.max(0.5, pose.w), Math.max(0.5, pose.h), genre) : undefined;
    const shape = formeConnue(nom) ? nom : 'rect';
    const adj = Array.from({ length: 8 }, (_, i) => { const v = p.get(P.réglage + i)?.v; return v === undefined ? undefined : v | 0; });
    const trait = estLigne(shape) && !libre;
    const o: ShapeObject = sansVide({ ...identité, type: 'shape', ...pose, shape: libre ? 'rect' : shape, adj: libre ? undefined : convertirRéglages(shape, adj, pose.w, pose.h), path: libre ? { w: Math.max(0.5, pose.w), h: Math.max(0.5, pose.h), parts: libre } : undefined, fill: trait ? null : this.fond(p, false, genre !== 202), stroke: this.trait(p, genre !== 202), shadow: this.ombre(p) }) as ShapeObject;
    if (estMotArt(genre)) return this.motArt(o, p);
    if (texte && (texte.texte.replace(/\r$/, '') || texte.champs.size)) {
      o.text = this.corps(texte, mise);
      if (centré) for (const x of o.text.paragraphs) if (!x.align && (o.text.levels?.[x.level ?? 0]?.align ?? 'left') === 'left') x.align = 'center';
    }
    if (genre === 202 || (genre === 1 && !o.fill && !o.stroke && o.text)) o.textBox = true;
    if (!o.fill && !o.stroke && estVideTexte(o.text) && !o.text?.paragraphs.some((x) => x.runs.some((r) => r.field)) && !o.link && !(o.path && trait)) return null;
    // PowerPoint range l'ombre d'une forme sans fond sous son texte : la nôtre suit la forme.
    if (!o.fill && !o.stroke) delete o.shadow;
    return o;
  }

  private imageDe(p: Propriétés, genre: number, données: Bloc | undefined, base: SlideObject): SlideObject | null {
    const n = p.get(P.image)?.v ?? 0;
    const ref = this.f.premier(données, B.référence);
    const objet = ref ? this.médias.get(this.f.u32(ref.a)) : undefined;
    if (!n && !objet) return null;
    if (objet?.son !== undefined) {
      const son = this.sons.get(objet.son);
      if (son && son.length <= MEDIA_MAX_BYTES) return { ...base, type: 'media', kind: 'audio', src: bytesToDataUrl(son, 'audio/wav'), title: base.name ?? 'Son', w: Math.max(base.w, 40), h: Math.max(base.h, 40) } as SlideObject;
    }
    if (objet) noter(this.pertes, objet.type === B.contrôle ? 'controle' : objet.type === B.ole || objet.type === B.objetLié ? 'objet' : 'média');
    const lue = this.image(n);
    if (!lue) return null;
    const perdue = p.get(P.transparente)?.v;
    const src = perdue === undefined || perdue >>> 24 ? lue : couleurTransparente(lue, this.hex(perdue));
    const rogner = [P.rognerG, P.rognerH, P.rognerD, P.rognerB].map((k) => Math.round(fixe(p.get(k)?.v ?? 0) * 1e5) / 1e5) as [number, number, number, number];
    const [contraste, lumière] = [p.get(P.contraste)?.v, p.get(P.luminosité)?.v];
    // Le contraste est un facteur (65536 = inchangé), la luminosité une part de 32768.
    const k = contraste === undefined ? 0 : contraste >= 65536 ? Math.round((1 - 65536 / contraste) * 100) : Math.round((contraste / 65536 - 1) * 100);
    const forme = nomDeForme(genre);
    return sansVide({ ...base, type: 'image', src, crop: rogner.some((v) => Math.abs(v) > 0.0005) && rogner[0] + rogner[2] < 1 && rogner[1] + rogner[3] < 1 ? rogner : undefined, contrast: k || undefined, brightness: lumière ? Math.max(-100, Math.min(100, Math.round(((lumière | 0) / 32768) * 100))) : undefined, gray: this.oui(p, P.imageOui, 4, false) || undefined, shape: forme && forme !== 'rect' && !estLigne(forme) && formeConnue(forme) ? forme : undefined, stroke: this.trait(p, false) ?? undefined, shadow: this.ombre(p) }) as ImageObject;
  }

  /** Un texte décoratif : il remplit sa boîte. */
  private motArt(o: ShapeObject, p: Propriétés): SlideObject | null {
    const lire = (clé: number): string => { const c = p.get(clé)?.complexe; return c ? new Flux(c).utf16(0, c.length).replace(/\0.*$/s, '') : ''; };
    const texte = lire(P.motArt).replace(/\r\n?|\u000b/g, '\n').trim();
    if (!texte) return null;
    const lignes = texte.split('\n');
    const plusLongue = Math.max(...lignes.map((l) => l.length), 1);
    const taille = Math.max(6, Math.min(400, Math.round(Math.min((o.h / lignes.length) * 0.62, (o.w / plusLongue) * 1.35))));
    const c = typeof o.fill === 'string' ? o.fill : o.fill?.type === 'gradient' ? o.fill.stops[0].color : 'tx1';
    const font = nettoyerPolice(lire(P.policeMotArt));
    return sansVide({ ...o, shape: 'rect', adj: undefined, path: undefined, textBox: true, fill: null, stroke: null, text: { anchor: 'middle', inset: [0, 0, 0, 0], wrap: false, paragraphs: lignes.map((l): Paragraph => ({ align: 'center', runs: [sansVide({ text: l, size: taille, color: c, font })] })) } }) as ShapeObject;
  }

  /** Un tableau : un groupe de rectangles (les cellules) et de traits (les bordures). */
  private tableau(g: Bloc, repère: Repère, contexte: ContexteDeForme, base: SlideObject): TableObject | null {
    const pièces = this.objets(g, repère, { ...contexte, emplacement: undefined }, 1);
    const brutes = this.f.enfants(g, B.forme).slice(1);
    const cadres: { b: Boîte; o?: ShapeObject }[] = [];
    // Une cellule vide n'a pas toujours d'objet : sa place compte quand même.
    for (const b of brutes) {
      const atome = this.f.premier(b, B.atomeForme);
      const boîte = this.rectangle(this.f.premier(b, B.ancreEnfant), repère);
      if (!atome || !boîte) continue;
      const id = this.noms.get(this.f.u32(atome.a));
      const o = pièces.find((x): x is ShapeObject => x.id === id && x.type === 'shape');
      if (atome.rang !== 20 && atome.rang !== 32) cadres.push({ b: boîte, o });
    }
    const traits = pièces.filter((o): o is ShapeObject => o.type === 'shape' && estLigne(o.shape));
    const uniques = (v: number[]): number[] => [...v].sort((a, b) => a - b).filter((x, i, t) => !i || x - t[i - 1] > 0.6);
    const xs = uniques(cadres.flatMap(({ b }) => [b.x, b.x + b.w]));
    const ys = uniques(cadres.flatMap(({ b }) => [b.y, b.y + b.h]));
    if (xs.length < 2 || ys.length < 2 || xs.length > 101 || ys.length > 1001) return null;
    const rang = (liste: number[], v: number): number => liste.reduce((m, x, i) => (Math.abs(x - v) < Math.abs(liste[m] - v) ? i : m), 0);
    const rows: TableObject['rows'] = ys.slice(1).map((y, i) => ({ h: r2(y - ys[i]), cells: xs.slice(1).map((): Cell => ({ text: { paragraphs: [{ runs: [] }] }, fill: null })) }));
    for (const { b, o } of cadres) {
      const [c0, c1, l0, l1] = [rang(xs, b.x), rang(xs, b.x + b.w), rang(ys, b.y), rang(ys, b.y + b.h)];
      const cellule = rows[l0]?.cells[c0];
      if (!cellule || c1 <= c0 || l1 <= l0) continue;
      if (o?.text) { const { fit: _f, ...reste } = o.text; cellule.text = reste; }
      cellule.fill = o?.fill ?? null;
      if (c1 - c0 > 1) cellule.colspan = c1 - c0;
      if (l1 - l0 > 1) cellule.rowspan = l1 - l0;
      for (let l = l0; l < l1; l++) for (let c = c0; c < c1; c++) if (l !== l0 || c !== c0) rows[l].cells[c].merged = true;
    }
    const border = (l: number, c: number, côté: keyof Borders, s: Stroke): void => { const x = rows[l]?.cells[c]; if (x) x.borders = { ...x.borders, [côté]: s }; };
    for (const t of traits) {
      if (!t.stroke) continue;
      const s: Stroke = sansVide({ color: t.stroke.color, width: t.stroke.width, dash: t.stroke.dash });
      if (t.w <= t.h) { const c = rang(xs, t.x); for (let l = rang(ys, t.y); l < rang(ys, t.y + t.h); l++) { border(l, c, 'l', s); border(l, c - 1, 'r', s); } }
      else { const l = rang(ys, t.y); for (let c = rang(xs, t.x); c < rang(xs, t.x + t.w); c++) { border(l, c, 't', s); border(l - 1, c, 'b', s); } }
    }
    const cols = xs.slice(1).map((x, i) => r2(x - xs[i]));
    return { ...base, type: 'table', x: r2(base.x + xs[0]), y: r2(base.y + ys[0]), w: r2(xs[xs.length - 1] - xs[0]), h: r2(ys[ys.length - 1] - ys[0]), cols, rows, look: { style: 'aucun', color: 'accent1' } } as TableObject;
  }

  // ---------- Animations ----------

  private animer(données: Bloc | undefined, id: string, contexte: ContexteDeForme): void {
    const a = this.f.premier(données, B.animations, B.animation);
    if (!a || !contexte.anims) return;
    const { f } = this;
    const [drapeaux, délai, ordre, construction, effet, sens] = [f.u32(a.a + 4), f.u32(a.a + 12), f.i16(a.a + 16), f.u8(a.a + 20), f.u8(a.a + 21), f.u8(a.a + 22)];
    if (ordre < 0) return;
    const effect: AnimEffect = ({ 0: 'appear', 5: 'fade', 6: 'fade', 10: 'wipe', 11: 'zoom', 12: 'fly', 13: 'split', 2: 'wipe', 3: 'wipe', 8: 'wipe', 9: 'wipe', 17: 'split', 18: 'split' } as Record<number, AnimEffect>)[effet] ?? 'fade';
    // Le sens dit d'où vient l'objet : gauche, haut, droite, bas ; les suivants sont des coins ou des variantes.
    const dir = (['l', 'u', 'r', 'd'] as Direction[])[effect === 'fly' && sens > 3 ? [0, 2, 0, 2, 0, 1, 2, 3][sens - 4] ?? 3 : sens & 3];
    contexte.anims.push({ ordre, a: sansVide<Anim>({ id: nouvelId(), target: id, kind: 'entr', effect, dir: effect === 'fly' || effect === 'wipe' ? dir : undefined, trigger: drapeaux & 4 ? 'after' : 'click', duration: 500, delay: drapeaux & 4 && délai ? Math.min(60000, délai) : undefined, byParagraph: construction >= 2 && construction <= 6 ? true : undefined }) });
  }

  /** Les animations de PowerPoint 2002 et suivants : un arbre dont chaque effet porte le même numéro que dans un .pptx. */
  animationsModernes(diapo: Bloc): Anim[] | null {
    const { f } = this;
    const racine = f.descendants(f.premier(diapo, B.étiquettes) ?? f.descendants(diapo, B.étiquettes)[0], B.donnéesÉtiquette).map((b) => f.premier(b, B.temps)).find(Boolean);
    if (!racine) return null;
    const anims: Anim[] = [];
    const entier = (b: Bloc): number => (f.u8(b.a) === 1 ? f.i32(b.a + 1) : f.u8(b.a));
    for (const n of [racine, ...f.descendants(racine, B.temps)]) {
      const props = new Map(f.enfants(f.premier(n, B.listeTemps), B.variable).map((v) => [v.rang, entier(v)]));
      const [effet, classe] = [props.get(9), props.get(0xb)];
      if (effet === undefined || classe === undefined || anims.length >= 500) continue;
      const vise = f.descendants(n, B.formeVisée)[0];
      const target = vise && this.noms.get(f.u32(vise.a + 8));
      if (!target) continue;
      const kind = ({ 1: 'entr', 2: 'exit', 3: 'emph', 4: 'emph' } as Record<number, Anim['kind']>)[classe];
      if (!kind) continue;
      if (classe === 4) noter(this.pertes, 'trajectoire');
      const parPara = f.u32(vise.a) === 2; // un passage du texte, non la forme entière
      const avant = anims[anims.length - 1];
      const effect = classe === 4 ? 'float' : animationDe(kind, effet);
      if (parPara && avant?.byParagraph && avant.target === target && avant.kind === kind) continue;
      const durées = f.descendants(n, B.atomeTemps).map((x) => f.u32(x.a + 24)).filter((d) => d > 1 && d <= 60000);
      anims.push(sansVide<Anim>({ id: nouvelId(), target, kind, effect, dir: /^(fly|wipe|float)$/.test(effect) ? (CÔTÉS_D_ANIMATION[props.get(0xa) ?? 0] ?? 'd') : undefined, trigger: ({ 2: 'with', 3: 'after' } as Record<number, Anim['trigger']>)[props.get(0x14) ?? 1] ?? 'click', duration: durées.length ? Math.max(...durées) : 500, byParagraph: parPara || undefined }));
    }
    return anims;
  }

  /** Colle les bouts des connecteurs aux formes qu'ils relient. */
  relier(dessin: Bloc | undefined, objets: SlideObject[]): void {
    const { f } = this;
    for (const r of f.enfants(f.premier(dessin, B.règles), B.raccord)) {
      const o = objets.find((x): x is ShapeObject => x.type === 'shape' && x.id === this.noms.get(f.u32(r.a + 12)));
      if (!o || !estLigne(o.shape)) continue;
      for (const [bout, k] of [['from', 0], ['to', 1]] as const) {
        const id = this.noms.get(f.u32(r.a + 4 + k * 4));
        const site = f.u32(r.a + 16 + k * 4);
        if (id && site < 4 && objets.some((x) => x.id === id)) o[bout] = { id, site };
      }
    }
  }
  /** Repart à neuf pour une autre page. */
  page(m: MaîtrePpt | undefined, couleurs: string[], textes: Texte[], pied: Pied | undefined): void {
    this.maître = m;
    this.couleurs = couleurs;
    this.textes = textes;
    this.pied = pied;
    this.noms.clear();
    this.raccords = [];
  }
}

interface ContexteDeForme {
  masque?: boolean;
  /** Dit où va le contenu d'un emplacement : une place, null pour l'écarter, undefined pour en faire une forme ordinaire. */
  emplacement?: (e: { type: string; numéro: number; boîte: Boîte; mise: TextLayout; sorte?: number; texte?: Texte; p: Propriétés }) => Place | null | undefined;
  retenir?: (spid: number, p: Propriétés) => void;
  anims?: { ordre: number; a: Anim }[];
}

function lireTransition(f: Flux, b: Bloc | undefined): { transition?: Transition; cachée: boolean } {
  if (!b) return { cachée: false };
  const [attente, sens, effet, drapeaux, vitesse] = [f.u32(b.a), f.u8(b.a + 8), f.u8(b.a + 9), f.u16(b.a + 10), f.u8(b.a + 12)];
  const type = ({ 0: sens || vitesse ? 'cut' : null, 1: 'random', 2: 'blinds', 3: 'blinds', 4: 'cover', 5: 'dissolve', 6: 'fade', 7: 'uncover', 8: 'blinds', 9: 'wipe', 10: 'wipe', 11: 'zoom', 13: 'split', 17: 'circle', 18: 'circle', 19: 'circle', 20: 'push', 21: 'push', 22: 'zoom', 23: 'fade', 26: 'circle', 27: 'circle' } as Record<number, Transition['type']>)[effet] ?? null;
  const après = drapeaux & 0x400 ? Math.min(3600000, attente) : undefined;
  const dir = /^(cover|uncover|wipe|push)$/.test(type ?? '') ? (['l', 'u', 'r', 'd'] as Direction[])[sens & 3] : undefined;
  return { cachée: !!(drapeaux & 4), transition: type || après !== undefined ? sansVide<Transition>({ type, dir, duration: [1000, 750, 500][vitesse] ?? 750, after: après, noClick: drapeaux & 1 ? undefined : true }) : undefined };
}

export default async function importerPpt(octets: Uint8Array): Promise<{ doc: SlidesDoc; warnings: string[] }> {
  const module = await import('cfb');
  const CFB = module.default ?? module;
  let boîte: ReturnType<typeof CFB.read>;
  try { boîte = CFB.read(octets, { type: 'array' }); } catch { throw new FormatError(INVALIDE); }
  // « Compatible PowerPoint 95 et 97 » : le fichier contient les deux versions, la plus récente est dans un sous-dossier.
  const double = boîte.FullPaths.some((x) => /PP97_DUALSTORAGE\/PowerPoint Document$/.test(x)) ? '/PP97_DUALSTORAGE/' : '';
  const flux = (nom: string): Uint8Array | null => { const e = CFB.find(boîte, double + nom); const c = e?.content as Uint8Array | number[] | undefined; return c?.length ? Uint8Array.from(c) : null; };
  const ancien = (): boolean => !!flux('PP40') || !!flux('Text_Content');
  if (flux('EncryptedPackage')) throw new FormatError(PROTÉGÉ);
  const principal = flux('PowerPoint Document');
  if (!principal) throw new FormatError(ancien() ? TROP_ANCIEN : INVALIDE);
  const actuel = flux('Current User');
  if (actuel && new Flux(actuel).u32(12) === 0xf3d1c4df) throw new FormatError(PROTÉGÉ);
  const f = new Flux(principal);

  // ----- Le répertoire des diapositives -----
  let r = actuel ? lireRépertoire(f, new Flux(actuel).u32(16)) : null;
  if (!r) {
    // Le renvoi est abîmé : la dernière version enregistrée se trouve en relisant tout le fichier.
    for (let i = 0; i + 8 <= principal.length;) { const b = f.bloc(i)!; if (b.type === B.édition) r = lireRépertoire(f, i) ?? r; i = Math.max(b.b, i + 8); }
  }
  const répertoire = r;
  if (!répertoire) {
    for (let i = 0; i + 8 <= principal.length;) { const b = f.bloc(i)!; if (b.type === B.document) break; if (b.type === 0) break; i = Math.max(b.b, i + 8); }
    throw new FormatError(ancien() ? TROP_ANCIEN : INVALIDE);
  }
  const page = (id: number): Bloc | null => { const où = répertoire.où.get(id); return où === undefined ? null : f.bloc(où); };
  const racine = page(répertoire.document)!;
  const l = new LecteurPpt(f, flux('Pictures') ?? new Uint8Array(0));
  const doc = documentVide('simple');
  const réglages = f.premier(racine, B.réglages);
  if (réglages) {
    doc.width = r2(Math.max(96, Math.min(5400, f.i32(réglages.a) / UNITÉ)) || 960);
    doc.height = r2(Math.max(96, Math.min(5400, f.i32(réglages.a + 4) / UNITÉ)) || 720);
  }

  // ----- Polices, textes ordinaires, images, liens, sons -----
  const env = f.premier(racine, B.environnement);
  for (const b of f.enfants(f.premier(env, B.polices), B.police)) l.polices[b.rang] = nettoyerPolice(f.utf16(b.a, b.a + 64).replace(/\0.*$/s, '')) ?? 'Arial';
  const autres = f.enfants(env, B.styles).find((b) => b.rang === AUTRE);
  l.ordinaires = autres ? lireNiveauxDeMasque(f, autres) : [];
  l.ordinaires[0] = { taille: 18, ...lireRéglagesSeuls(f, f.premier(env, B.paragraphesParDéfaut), 'paragraphe'), ...lireRéglagesSeuls(f, f.premier(env, B.lettresParDéfaut), 'lettres'), ...l.ordinaires[0] };
  const dessins = f.premier(racine, B.dessins, B.tousLesDessins);
  for (const b of f.enfants(f.premier(dessins, B.images), B.uneImage)) l.fiches.push({ où: f.u32(b.a + 28), taille: f.u32(b.a + 20), bloc: b });
  for (const s of f.descendants(f.premier(racine, B.sons), B.son)) {
    const [numéro, données] = [f.enfants(s, B.chaîne).find((c) => c.rang === 2), f.premier(s, B.donnéesDeSon)];
    if (numéro && données) l.sons.set(Number(f.utf16(numéro.a, numéro.b)), f.o.slice(données.a, données.b));
  }
  const listes = f.enfants(racine, B.textes);
  const liste = (rang: number): { ref: number; id: number; blocs: Bloc[] }[] => {
    const sortie: { ref: number; id: number; blocs: Bloc[] }[] = [];
    for (const b of f.enfants(listes.find((x) => x.rang === rang))) {
      if (b.type === B.persistant) sortie.push({ ref: f.u32(b.a), id: f.i32(b.a + 12), blocs: [] });
      else sortie[sortie.length - 1]?.blocs.push(b);
    }
    return sortie;
  };
  const [diapos, masques, notes] = [liste(0).slice(0, MAX_SLIDES), liste(1), liste(2)];
  for (const d of diapos) l.ids.set(d.id, nouvelId());
  for (const b of f.enfants(f.premier(racine, B.objets))) {
    if (b.type === B.lien) {
      const [atome, chaînes] = [f.premier(b, B.atomeLien), f.enfants(b, B.chaîne)];
      const lire = (n: number): string => { const c = chaînes.find((x) => x.rang === n); return c ? f.utf16(c.a, c.b).replace(/\0/g, '') : ''; };
      const [cible, endroit] = [lire(1).trim(), lire(3).trim()];
      const interne = /^(\d+),(\d+),/.exec(endroit) ?? /^(\d+),(\d+),/.exec(cible);
      const id = interne && l.ids.get(Number(interne[1]));
      const url = id ? `#${id}` : nettoyerLien(cible + (endroit && !cible.includes('#') && !interne ? `#${endroit}` : '')) ?? (/^www\./i.test(cible) ? nettoyerLien(`http://${cible}`) : undefined);
      if (atome && url) l.liens.set(f.u32(atome.a), url);
    } else {
      // Un objet incorporé, un son ou une vidéo : son numéro est dans le premier petit bloc qui le décrit.
      const atome = f.premier(b, 0xfc3) ?? f.premier(b, 0x1004) ?? f.premier(b, B.vidéo, 0x1004) ?? f.descendants(b, 0x1004)[0];
      const id = atome ? (atome.type === 0xfc3 ? f.u32(atome.a + 8) : f.u32(atome.a)) : undefined;
      const son = f.premier(b, B.atomeSonIncorporé);
      if (id !== undefined) l.médias.set(id, { type: b.type, ...(son ? { son: f.u32(son.a) } : {}) });
    }
  }
  if (f.descendants(racine, 0x3ff).length) noter(l.pertes, 'macro');

  // ----- Thème : les couleurs et les polices du masque principal -----
  const couleursDe = (b: Bloc | null): string[] | null => {
    const c = f.enfants(b, B.couleurs).find((x) => x.rang === 1);
    return c ? Array.from({ length: 8 }, (_, i) => `#${[0, 1, 2].map((k) => f.u8(c.a + i * 4 + k).toString(16).padStart(2, '0')).join('')}`) : null;
  };
  const blocs = new Map(masques.map((m) => [m.id, page(m.ref)]));
  const idMaître = (b: Bloc | null): number => { const a = f.premier(b, B.atomeDiapo); return a ? f.i32(a.a + 12) : 0; };
  const premierMaître = ((): Bloc | null => {
    const compte = new Map<number, number>();
    for (const d of diapos) { let m = idMaître(page(d.ref)); const bloc = blocs.get(m) ?? null; if (bloc?.type === B.diapo) m = idMaître(bloc); compte.set(m, (compte.get(m) ?? 0) + 1); }
    const id = [...compte].sort((a, b) => b[1] - a[1])[0]?.[0];
    return (id !== undefined ? blocs.get(id) : undefined) ?? [...blocs.values()].find((b) => b?.type === B.masque) ?? null;
  })();
  const jeu = couleursDe(premierMaître) ?? ['#ffffff', '#000000', '#808080', '#000000', '#bbe0e3', '#333399', '#009999', '#99cc00'];
  l.couleursDuDocument.push(...jeu);
  const stylesDe = (b: Bloc | null): Map<number, Réglages[]> => new Map(f.enfants(b, B.styles).map((x) => [x.rang, lireNiveauxDeMasque(f, x)]));
  const principalStyles = stylesDe(premierMaître);
  const policeDe = (sorte: number): string => l.polices[principalStyles.get(sorte)?.[0]?.police ?? l.ordinaires[0].police ?? 0] ?? 'Arial';
  doc.theme = { id: 'fichier', name: 'Thème du fichier', titleFont: policeDe(TITRE), bodyFont: policeDe(CORPS), colors: { ...Object.fromEntries(CLÉS.map((k, i) => [k, jeu[i]])), accent3: jeu[6], accent4: jeu[7], accent5: jeu[2], accent6: mixer(jeu[4], jeu[1], 0.75) } as Thème['colors'] };
  for (const c of CLÉS_DE_COULEUR) doc.theme.colors[c] ??= '#000000';
  l.thème = doc.theme;

  // ----- Fond, pieds de page -----
  const fondDePage = (dessin: Bloc | undefined): Fill | undefined => {
    const forme = f.enfants(f.premier(dessin, B.dessinDeDiapo), B.forme).find((b) => f.u32((f.premier(b, B.atomeForme)?.a ?? -9) + 4) & 0x400);
    return forme ? l.fond(lireOptions(f, [f.premier(forme, B.options), f.premier(forme, B.options2), f.premier(forme, B.options3)]), true) : undefined;
  };
  const lirePieds = (b: Bloc | undefined): Pied | undefined => {
    const a = f.premier(b, B.atomePieds);
    if (!a) return undefined;
    const v = f.u16(a.a + 2);
    const chaîne = (n: number): string | undefined => { const c = f.enfants(b, B.chaîne).find((x) => x.rang === n); return c ? f.utf16(c.a, c.b).replace(/\0/g, '') : undefined; };
    return { date: v & 2 ? 'auto' : (chaîne(0) ?? ''), texte: chaîne(2), numéro: !!(v & 8), date0: !!(v & 1), texte0: !!(v & 0x20) };
  };
  const piedsDuDocument = lirePieds(f.enfants(racine, B.pieds).find((b) => b.rang === 3));

  // ----- Masques -----
  const maîtres = new Map<number, MaîtrePpt>();
  const dessinDe = (b: Bloc | null): Bloc | undefined => f.premier(b, B.dessin);
  const lireMaître = (id: number, profondeur = 0): MaîtrePpt | undefined => {
    const connu = maîtres.get(id);
    if (connu) return connu;
    const b = blocs.get(id) ?? (profondeur ? null : premierMaître);
    if (!b) return undefined;
    const drapeaux = f.u16((f.premier(b, B.atomeDiapo)?.a ?? -99) + 20);
    const parent = b.type === B.diapo && profondeur < 3 ? lireMaître(idMaître(b), profondeur + 1) : undefined;
    const m: MaîtrePpt = { clé: String(id), nom: parent ? 'Diapositive de titre' : '', fond: 'bg1', décor: [], places: [], pieds: [], couleurs: (parent && drapeaux & 2 ? parent.couleurs : couleursDe(b)) ?? jeu, styles: stylesDe(b), formes: new Map(), parent };
    maîtres.set(id, m);
    const nom = f.enfants(b, B.chaîne).find((c) => c.rang === 3);
    if (nom && !parent) m.nom = f.utf16(nom.a, nom.b).replace(/\0/g, '').replace(/^(Default Design|Modèle par défaut|Office Theme|Thème Office)$/i, '').slice(0, 80);
    l.page(m, m.couleurs, l.lireTextes(masques.find((x) => x.id === id)?.blocs ?? []), piedsDuDocument);
    const dessin = dessinDe(b);
    m.fond = (parent && drapeaux & 4 ? parent.fond : fondDePage(dessin)) ?? parent?.fond ?? 'bg1';
    let rang = 0;
    m.décor = l.objets(f.premier(dessin, B.dessinDeDiapo, B.groupe), PAGE, {
      masque: true,
      retenir: (spid, p) => void m.formes.set(spid, p),
      emplacement: ({ type, boîte, mise, sorte, texte, p }) => {
        const pied = estPied(type);
        const titre = /itle$/.test(type) && type !== 'subTitle';
        const s = pied ? (texte?.sorte ?? AUTRE) : sorte ?? (type === 'ctrTitle' ? TITRE_CENTRÉ : type === 'subTitle' ? CORPS_CENTRÉ : titre ? TITRE : CORPS);
        const premier = texte?.lettres[0]?.r ?? {};
        const levels = Array.from({ length: pied || titre || type === 'subTitle' ? 1 : 5 }, (_, n) => l.style({ ...l.niveau(s, n, m), ...(pied ? { ...premier, ...texte?.paras[0]?.r } : {}), ...texte?.règle[n] }));
        const place = sansVide<Place>({ ph: sansVide({ type: type === 'ctrTitle' ? 'title' : type, idx: pied || titre ? undefined : ++rang }), ...boîte, prompt: INVITES[type] ?? 'Texte', text: { ...mise, levels }, fill: l.fond(p, false, false) ?? undefined, stroke: l.trait(p, false) ?? undefined });
        const { rot, ...reste } = place as Place & { flipH?: boolean; flipV?: boolean };
        delete (reste as { flipH?: boolean }).flipH;
        delete (reste as { flipV?: boolean }).flipV;
        const propre: Place = rot ? { ...reste, rot } : reste;
        (pied ? m.pieds : m.places).push(propre);
        return null;
      },
    });
    if (parent) { if (drapeaux & 1) m.décor = [...structuredClone(parent.décor), ...m.décor]; for (const p of parent.pieds) if (!m.pieds.some((x) => x.ph.type === p.ph.type)) m.pieds.push(structuredClone(p)); }
    return m;
  };
  const idPrincipal = [...blocs].find(([, b]) => b === premierMaître)?.[0] ?? 0;
  const m0 = lireMaître(idPrincipal);
  doc.background = m0?.fond ?? 'bg1';
  const dispositions = new DispositionsLues(masques.filter((m) => blocs.get(m.id)?.type === B.masque).length > 1, doc.background);

  // ----- Numérotations rangées à part, pour les textes du plan -----
  const plans = new Map<string, ReturnType<typeof lireStyle9>>();
  for (const e of f.descendants(f.premier(racine, B.liste), B.plan9)) {
    const enfants = f.enfants(e);
    enfants.forEach((b, i) => { if (b.type === B.entête9 && enfants[i + 1]?.type === B.style9) plans.set(`${f.i32(b.a)}-${f.u32(b.a + 4)}`, lireStyle9(f, enfants[i + 1])); });
  }

  // ----- Diapositives -----
  for (const d of diapos) {
    try {
      const b = page(d.ref);
      if (!b || b.type !== B.diapo) { noter(l.pertes, 'diapo'); continue; }
      const atome = f.premier(b, B.atomeDiapo);
      const [idM, idNotes, drapeaux] = [atome ? f.i32(atome.a + 12) : 0, atome ? f.i32(atome.a + 16) : 0, atome ? f.u16(atome.a + 20) : 7];
      const m = lireMaître(idM) ?? m0;
      const couleurs = (drapeaux & 2 ? undefined : couleursDe(b)) ?? m?.couleurs ?? jeu;
      const pied = lirePieds(f.enfants(b, B.pieds).find((x) => x.rang === 3) ?? f.premier(b, B.pieds)) ?? piedsDuDocument;
      l.page(m, couleurs, [], pied);
      const textes = l.lireTextes(d.blocs).map((t) => (t.style9.length ? t : { ...t, style9: plans.get(`${d.id}-${t.sorte}`) ?? [] }));
      l.textes = textes;
      const dessin = dessinDe(b);
      const racineDuDessin = f.premier(dessin, B.dessinDeDiapo, B.groupe);

      // Un premier passage relève les emplacements : la disposition en dépend.
      const demandées: Place[] = [];
      const demander = (type: string, boîte: Boîte, mise: TextLayout, sorte: number): Place => {
        const titre = /itle$/.test(type) && type !== 'subTitle';
        const levels = Array.from({ length: titre || type === 'subTitle' ? 1 : 5 }, (_, n) => l.style(l.niveau(sorte, n)));
        return { ph: titre ? { type: 'title' } : { type, idx: demandées.filter((p) => p.ph.type !== 'title').length + 1 }, x: boîte.x, y: boîte.y, w: boîte.w, h: boîte.h, prompt: INVITES[type] ?? 'Texte', text: { ...mise, levels } };
      };
      const muettes = new Map(l.pertes);
      l.objets(racineDuDessin, PAGE, { emplacement: ({ type, boîte, mise, sorte }) => { if (!estPied(type) && demandées.length < 40) demandées.push(demander(type, boîte, mise, sorte ?? (type === 'ctrTitle' ? TITRE_CENTRÉ : type === 'subTitle' ? CORPS_CENTRÉ : type === 'title' ? TITRE : CORPS))); return null; } });
      l.pertes.clear();
      for (const [k, v] of muettes) l.pertes.set(k, v);
      const layout = m ? dispositions.pour(m, demandées) : undefined;
      const libres = (layout?.places ?? []).filter((p) => !estPied(p.ph.type));
      l.noms.clear();
      const anims: { ordre: number; a: Anim }[] = [];
      const objects = l.objets(racineDuDessin, PAGE, {
        anims,
        emplacement: ({ type, boîte }) => (estPied(type) ? layout?.places.find((p) => p.ph.type === type) : prendrePlace(libres, type, boîte.x, boîte.y)),
      });
      l.relier(f.premier(dessin, B.dessinDeDiapo), objects);
      const fond = drapeaux & 4 ? undefined : fondDePage(dessin);
      const décor = !!(drapeaux & 1);
      if (pied && décor) for (const p of m?.pieds ?? []) {
        const type = p.ph.type;
        if (objects.some((o) => o.ph?.type === type)) continue;
        const run: Run | null = type === 'sldNum' && pied.numéro ? { text: '', field: 'slidenum' } : type === 'ftr' && pied.texte0 && pied.texte ? { text: pied.texte } : type === 'dt' && pied.date0 && pied.date ? (pied.date === 'auto' ? { text: '', field: 'date' } : { text: pied.date }) : null;
        const place = layout?.places.find((x) => x.ph.type === type);
        if (run && place) objects.push({ ...objetDePlace(place), text: { paragraphs: [{ runs: [run] }] } });
      }
      const { transition, cachée } = lireTransition(f, f.premier(b, B.transition));
      const modernes = l.animationsModernes(b);
      const connus = new Set(objects.map((o) => o.id));
      const suite = (modernes ?? anims.sort((x, y) => x.ordre - y.ordre).map((x) => x.a)).filter((a) => connus.has(a.target));
      if (f.descendants(b, B.commentaire).length) noter(l.pertes, 'commentaire');

      // ----- Notes -----
      let commentaire = '';
      const note = idNotes ? notes.find((n) => n.id === idNotes) : undefined;
      const blocNotes = note ? page(note.ref) : null;
      if (note && blocNotes) {
        l.page(m, couleurs, l.lireTextes(note.blocs), undefined);
        const formes = f.descendants(dessinDe(blocNotes), B.forme);
        for (const x of formes) {
          const n = f.premier(x, B.données, B.typeDePlace);
          if (!n || ![6, 12].includes(f.u8(n.a + 4))) continue;
          const zone = f.premier(x, B.texteDeForme);
          const renvoi = f.premier(zone, B.renvoi);
          const t = renvoi ? l.textes[f.u32(renvoi.a)] : l.lireTextes(f.enfants(zone))[0];
          if (t) commentaire += (commentaire ? '\n' : '') + t.texte.replace(/\r/g, '\n').replace(/\u000b/g, '\n').trim();
        }
        if (!commentaire) commentaire = l.textes.filter((t) => t.sorte === NOTES).map((t) => t.texte.replace(/[\r\u000b]/g, '\n').trim()).join('\n').trim();
      }
      doc.slides.push(sansVide<Slide>({ id: l.ids.get(d.id)!, layout: layout?.id, background: fond ?? undefined, objects, notes: commentaire || undefined, hidden: cachée || undefined, transition, anims: suite.length ? suite : undefined, noDecor: décor ? undefined : true }));
    } catch (e) {
      console.error(e);
      noter(l.pertes, 'diapo');
    }
  }

  // ----- Autres dispositions, pour les diapositives à venir -----
  for (const m of masques.slice(0, 40)) { const lu = lireMaître(m.id); if (lu) dispositions.garder(lu); }
  if (m0 && maîtres.size < 4) dispositions.compléter(m0, doc.width, doc.height);
  if (dispositions.toutes.length) doc.layouts = dispositions.toutes;
  if (!doc.slides.length && !masques.length) throw new FormatError(INVALIDE);
  return { doc: nettoyerPrésentation(structuredClone(doc)), warnings: phrasesDePerte(l.pertes) };
}
