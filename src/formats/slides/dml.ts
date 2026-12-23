import { toRgb } from '../../shared/themes';
import { dataUrlToBytes, readImageSize } from '../images';
import type { PaquetOoxml } from '../ooxml/paquet';
import { CORRESPONDANCE, couleurDrawingML, type ThèmeOffice } from '../ooxml/couleurs';
import { attr, attrNombre, descendants, enfants, estOui, premier } from '../xml';
import { avecOpacité, lireCouleur, nuancer, écrireCouleur, type Couleur, type CouleurLue } from './couleurs';
import { signesLisibles } from './ecarts';
import { dessinWindows } from './metafichiers';
import { dessinPict } from './pict';
import { sansVide, type Bullet, type Dash, type Fill, type GradientStop, type LevelStyle, type LineEnd, type NumStyle, type Paragraph, type Run, type RunStyle, type Shadow, type Stroke, type TextBody, type TextLayout } from './model';
import { nettoyerLien, nettoyerPolice } from './ttp';

/** Lecture des morceaux de DrawingML communs aux formes, aux tableaux et aux dispositions. */

export const PX = 9525;
export const enPx = (emu: number | undefined): number => Math.round(((emu ?? 0) / PX) * 100) / 100;

/** Ce qu'il faut pour comprendre une couleur, une image ou un lien d'une partie du fichier. */
export interface Lecture {
  p: PaquetOoxml;
  /** La partie lue (diapositive, disposition, masque) : ses relations donnent les images et les liens. */
  partie: string;
  thème: ThèmeOffice;
  /** Racine du thème, pour ses fonds, traits et effets tout faits. */
  racineThème: Element | null;
  carte: Record<string, string>;
  /** Le thème de cette partie est celui du document : ses couleurs gardent leur nom. */
  principal: boolean;
  /** Couleur que remplace « phClr » dans un style de thème. */
  phClr?: Couleur;
  /** Fond du groupe parent. */
  fondDeGroupe?: Fill;
  /** Diapositives du fichier, pour les liens internes. */
  diapos: Map<string, string>;
  /** Ce qui n'a pas pu être repris, avec le nombre de fois. */
  pertes: Map<string, number>;
}
export const perdre = (c: Lecture, quoi: string): void => void c.pertes.set(quoi, (c.pertes.get(quoi) ?? 0) + 1);

const enHexa = (c: Couleur, l: Lecture): string => {
  const { base, nuance, mélange } = lireCouleur(c);
  return nuancer(base.startsWith('#') ? base : (l.thème.couleurs[l.carte[base] ?? CORRESPONDANCE[base] ?? base] ?? '#000000'), nuance, mélange);
};

/** Une couleur DrawingML ; elle garde son nom de thème quand sa nuance s'écrit simplement. */
export function lireCouleurDml(parent: Element | null | undefined, l: Lecture): Couleur | null {
  const e = enfants(parent).find((x) => /^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(x.localName));
  if (!e) return null;
  if (e.localName === 'schemeClr' && (l.principal || attr(e, 'val') === 'phClr')) {
    let nom = attr(e, 'val') ?? '';
    let départ: CouleurLue = { base: '', nuance: 0, opacité: 100 };
    if (nom === 'phClr') départ = lireCouleur(l.phClr ?? 'tx1');
    else {
      if (/^(dk|lt)[12]$/.test(nom)) nom = Object.keys(l.carte).find((k) => l.carte[k] === nom) ?? nom;
      départ.base = nom;
    }
    if (/^(tx[12]|bg[12]|accent[1-6]|hlink|folHlink)$/.test(départ.base) || départ.base.startsWith('#')) {
      let [mod, off, opacité, simple, mélange] = [1, 0, départ.opacité, true, 0];
      for (const m of enfants(e)) {
        const v = (attrNombre(m, 'val') ?? 0) / 100000;
        if (m.localName === 'lumMod') mod *= v;
        else if (m.localName === 'lumOff') off += v;
        else if (m.localName === 'alpha') opacité = Math.round(opacité * v);
        else if ((m.localName === 'tint' || m.localName === 'shade') && !mélange && v > 0 && v <= 1) mélange = Math.round((1 - v) * 100) * (m.localName === 'tint' ? 1 : -1);
        else simple = false;
      }
      if (simple && mélange && !départ.nuance && mod === 1 && !off) return écrireCouleur({ base: départ.base, nuance: mélange, mélange: true, opacité });
      const nuance = off ? off : mod - 1;
      if (mélange) simple = false;
      if (simple && mod <= 1 && (!off || Math.abs(mod + off - 1) < 0.011) && (!départ.nuance || !nuance)) return écrireCouleur({ base: départ.base, mélange: départ.mélange, nuance: départ.nuance || Math.max(-99, Math.min(99, Math.round(nuance * 100))), opacité });
    }
  }
  const c = couleurDrawingML(parent, l.thème, l.carte, enHexa(l.phClr ?? 'tx1', l));
  return c && (c.alpha < 1 ? avecOpacité(c.hex, c.alpha * 100) : c.hex);
}

// ---------- Fonds, traits, effets ----------

export function lireImage(l: Lecture, blip: Element | undefined): string | null {
  // Un SVG joint à l'image vaut mieux que sa copie en pixels.
  const svg = descendants(blip, 'svgBlip')[0];
  for (const e of [svg, blip]) {
    const r = l.p.relations(l.partie).get(attr(e, 'embed') ?? '');
    const image = r && !r.externe ? (l.p.image(r.cible) ?? dessinDuFichier(l, r.cible)) : null;
    if (image) return bicolore(sansFond(image, premier(blip, 'clrChange'), l), premier(blip, 'duotone'), l);
  }
  return null;
}

const dessins = new WeakMap<object, Map<string, string | null>>();
/** Un vieux dessin (EMF, WMF, PICT) du fichier, refait une seule fois en SVG. */
function dessinDuFichier(l: Lecture, chemin: string): string | null {
  if (!/\.(emf|wmf|emz|wmz|pict|pct)$/i.test(chemin) || !l.p.fichiers[chemin]) return null;
  let faits = dessins.get(l.p);
  if (!faits) dessins.set(l.p, (faits = new Map()));
  if (!faits.has(chemin)) faits.set(chemin, /pi?ct$/i.test(chemin) ? dessinPict(l.p.fichiers[chemin]) : dessinWindows(l.p.fichiers[chemin]));
  return faits.get(chemin)!;
}

/** Une image en deux tons (les fonds de nombreux thèmes) : ses gris passent d'une couleur à l'autre. */
function bicolore(src: string, duotone: Element | undefined, l: Lecture): string {
  const tons = enfants(duotone).map((e) => {
    const boîte = e.ownerDocument.createElement('boite');
    boîte.append(e.cloneNode(true));
    const c = lireCouleurDml(boîte, l);
    return c && toRgb(enHexa(c, l)).map((v) => Math.round((v / 255) * 1000) / 1000);
  });
  const [a, b] = tons;
  if (!a || !b) return src;
  return filtrer(src, `<feColorMatrix values="${'.2126 .7152 .0722 0 0 '.repeat(3)}0 0 0 1 0"/><feComponentTransfer>${['R', 'G', 'B'].map((n, i) => `<feFunc${n} type="table" tableValues="${a[i]} ${b[i]}"/>`).join('')}</feComponentTransfer>`);
}

/** L'image, vue à travers un filtre SVG. */
function filtrer(src: string, filtre: string): string {
  const octets = dataUrlToBytes(src);
  if (!octets) return src;
  const cadre = /svg/.test(octets.mime) ? /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(new TextDecoder().decode(octets.bytes.subarray(0, 2000))) : null;
  const taille = cadre ? { width: Number(cadre[1]), height: Number(cadre[2]) } : readImageSize(octets.bytes);
  if (!taille?.width || !taille.height) return src;
  const { width: w, height: h } = taille;
  return `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><filter id="t" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${filtre}</filter><image width="${w}" height="${h}" preserveAspectRatio="none" href="${src}" filter="url(#t)"/></svg>`)}`;
}

/** Rend transparente une couleur de l'image, à peu de chose près. */
export function couleurTransparente(src: string, hexa: string): string {
  const table = (v: number): string => Array.from({ length: 64 }, (_, i) => (Math.abs(i - Math.min(63, Math.floor(v / 4))) < 1 ? 1 : 0)).join(' ');
  return filtrer(src, `<feComponentTransfer>${['R', 'G', 'B'].map((n, i) => `<feFunc${n} type="discrete" tableValues="${table(toRgb(hexa)[i])}"/>`).join('')}</feComponentTransfer><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1 -1 -1 0 3" result="m"/><feComposite operator="in" in="SourceGraphic" in2="m"/>`);
}
function sansFond(src: string, change: Element | undefined, l: Lecture): string {
  const [de, vers] = [premier(change, 'clrFrom'), premier(change, 'clrTo')];
  const alpha = descendants(vers, 'alpha')[0];
  const c = alpha && (attrNombre(alpha, 'val') ?? 0) < 1000 ? lireCouleurDml(de, l) : null;
  return c ? couleurTransparente(src, enHexa(c, l)) : src;
}

/** undefined : rien n'est dit ; null : aucun fond. */
export function lireFond(parent: Element | null | undefined, l: Lecture): Fill | undefined {
  for (const e of enfants(parent)) {
    switch (e.localName) {
      case 'noFill': return null;
      case 'solidFill': return lireCouleurDml(e, l) ?? undefined;
      case 'grpFill': return l.fondDeGroupe;
      case 'pattFill': return lireCouleurDml(premier(e, attr(e, 'prst')?.match(/^pct([5-9]|10|20)$/) ? 'bgClr' : 'fgClr'), l) ?? undefined;
      case 'gradFill': {
        const stops = enfants(premier(e, 'gsLst'), 'gs').flatMap((g): GradientStop[] => {
          const color = lireCouleurDml(g, l);
          return color ? [{ pos: (attrNombre(g, 'pos') ?? 0) / 1000, color }] : [];
        }).sort((a, b) => a.pos - b.pos);
        if (stops.length < 2) return stops[0]?.color ?? undefined;
        const lin = premier(e, 'lin');
        return sansVide({ type: 'gradient' as const, angle: Math.round((attrNombre(lin, 'ang') ?? 0) / 600) / 100, radial: premier(e, 'path') ? true : undefined, stops });
      }
      case 'blipFill': {
        const src = lireImage(l, premier(e, 'blip'));
        if (!src) return undefined;
        const alpha = attrNombre(premier(e, 'blip', 'alphaModFix'), 'amt');
        return sansVide({ type: 'picture' as const, src, tile: premier(e, 'tile') ? true : undefined, opacity: alpha !== undefined && alpha < 100000 ? alpha / 100000 : undefined });
      }
    }
  }
  return undefined;
}

const TIRETS: Record<string, Dash> = { dot: 'dot', sysDot: 'sysDot', dash: 'dash', sysDash: 'sysDash', lgDash: 'lgDash', dashDot: 'dashDot', lgDashDot: 'lgDashDot', lgDashDotDot: 'lgDashDotDot', sysDashDot: 'dashDot', sysDashDotDot: 'lgDashDotDot' };
const bout = (e: Element | undefined): LineEnd | undefined => {
  const type = attr(e, 'type');
  return type && /^(triangle|arrow|stealth|diamond|oval)$/.test(type) ? sansVide({ type: type as LineEnd['type'], size: attr(e, 'len') === 'sm' ? ('sm' as const) : attr(e, 'len') === 'lg' ? ('lg' as const) : undefined }) : undefined;
};
/** Un trait ; ce qu'il ne dit pas vient de `base` (le style du thème). */
export function lireTrait(ln: Element | undefined, l: Lecture, base?: Stroke | null): Stroke | null | undefined {
  if (!ln) return base;
  const fond = lireFond(ln, l);
  if (fond === null) return null;
  const color = typeof fond === 'string' ? fond : fond?.type === 'gradient' ? fond.stops.reduce((a, s) => (lireCouleur(s.color).opacité > lireCouleur(a).opacité ? s.color : a), fond.stops[0].color) : base?.color;
  if (!color) return base === undefined ? undefined : null;
  const tiret = attr(premier(ln, 'prstDash'), 'val') ?? (premier(ln, 'custDash') ? 'dash' : undefined);
  return sansVide<Stroke>({ color, width: attrNombre(ln, 'w') !== undefined ? Math.max(0.5, enPx(attrNombre(ln, 'w'))) : (base?.width ?? 1), dash: tiret ? TIRETS[tiret] : base?.dash, head: premier(ln, 'headEnd') ? bout(premier(ln, 'headEnd')) : base?.head, tail: premier(ln, 'tailEnd') ? bout(premier(ln, 'tailEnd')) : base?.tail, double: attr(ln, 'cmpd') && attr(ln, 'cmpd') !== 'sng' ? true : undefined });
}

export interface Effets {
  shadow?: Shadow;
  glow?: { color: Couleur; size: number };
  reflection?: boolean;
}
export function lireEffets(e: Element | undefined, l: Lecture): Effets {
  const liste = premier(e, 'effectLst');
  const ombre = premier(liste, 'outerShdw') ?? premier(liste, 'prstShdw');
  const halo = premier(liste, 'glow');
  return sansVide<Effets>({
    shadow: ombre && { color: lireCouleurDml(ombre, l) ?? '#000000/40', blur: enPx(attrNombre(ombre, 'blurRad')), distance: enPx(attrNombre(ombre, 'dist')), angle: Math.round((attrNombre(ombre, 'dir') ?? 0) / DEGRÉ) },
    glow: halo && { color: lireCouleurDml(halo, l) ?? 'accent1/40', size: enPx(attrNombre(halo, 'rad')) },
    reflection: premier(liste, 'reflection') ? true : undefined,
  });
}
export const DEGRÉ = 60000;

/** L'aspect donné par `p:style` : un fond, un trait et des effets rangés dans le thème. */
export function lireStyle(style: Element | undefined, l: Lecture): { fill?: Fill; stroke?: Stroke | null; effets: Effets; encre?: Couleur } {
  if (!style) return { effets: {} };
  const schéma = premier(l.racineThème, 'themeElements', 'fmtScheme');
  const avec = (nom: string): [number, Lecture] => {
    const ref = premier(style, nom);
    return [attrNombre(ref, 'idx') ?? 0, { ...l, phClr: lireCouleurDml(ref, l) ?? 'accent1' }];
  };
  const [iFond, lFond] = avec('fillRef');
  const [iTrait, lTrait] = avec('lnRef');
  const [iEffet, lEffet] = avec('effectRef');
  const modèleDeTrait = iTrait ? enfants(premier(schéma, 'lnStyleLst'))[iTrait - 1] : undefined;
  return {
    fill: iFond ? fondDeThème(iFond, lFond) : undefined,
    stroke: modèleDeTrait ? lireTrait(modèleDeTrait, lTrait, { color: lTrait.phClr!, width: 1 }) : iTrait ? { color: lTrait.phClr!, width: [1, 2, 3][iTrait - 1] ?? 1 } : undefined,
    effets: iEffet ? lireEffets(enfants(premier(schéma, 'effectStyleLst'))[iEffet - 1], lEffet) : {},
    encre: lireCouleurDml(premier(style, 'fontRef'), l) ?? undefined,
  };
}
/** Le fond n° idx du thème : 1 à 3 pour les formes, 1001 et suivants pour les diapositives. */
export function fondDeThème(idx: number, l: Lecture): Fill | undefined {
  const schéma = premier(l.racineThème, 'themeElements', 'fmtScheme');
  const e = enfants(premier(schéma, idx > 1000 ? 'bgFillStyleLst' : 'fillStyleLst'))[idx > 1000 ? idx - 1001 : idx - 1];
  if (!e) return l.phClr;
  const boîte = e.ownerDocument.createElement('boite');
  boîte.append(e.cloneNode(true));
  // Les images d'un fond de thème sont rangées à côté du thème, pas de la diapositive.
  const partieThème = l.p.liée(l.partie, 'theme') ?? l.p.liée(l.p.liée(l.partie, 'slideMaster') ?? l.p.liée(l.p.liée(l.partie, 'slideLayout') ?? '-', 'slideMaster') ?? '-', 'theme');
  return lireFond(boîte, e.localName === 'blipFill' && partieThème ? { ...l, partie: partieThème } : l) ?? l.phClr;
}

// ---------- Texte ----------

const NUMÉROS: [RegExp, NumStyle][] = [[/^arabicPlain/, 'arabicPlain'], [/^arabic.*Paren/, 'arabicParenR'], [/^arabic/, 'arabicPeriod'], [/^alphaLc.*Paren/, 'alphaLcParenR'], [/^alphaLc/, 'alphaLcPeriod'], [/^alphaUc.*Paren/, 'alphaUcParenR'], [/^alphaUc/, 'alphaUcPeriod'], [/^romanLc/, 'romanLcPeriod'], [/^romanUc/, 'romanUcPeriod']];
const ALIGNEMENTS: Record<string, LevelStyle['align']> = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify', justLow: 'justify', thaiDist: 'justify' };

function police(e: Element | undefined, l: Lecture): string | undefined {
  const nom = attr(e, 'typeface');
  if (!nom) return undefined;
  if (nom.startsWith('+mj')) return l.principal ? '+titre' : nettoyerPolice(l.thème.policeTitres);
  if (nom.startsWith('+mn')) return l.principal ? '+texte' : nettoyerPolice(l.thème.policeTexte);
  return nettoyerPolice(nom);
}

/** L'adresse d'un clic : page web, courriel ou diapositive du document. */
export function lireLien(e: Element | undefined, l: Lecture): string | undefined {
  if (!e) return undefined;
  const r = l.p.relations(l.partie).get(attr(e, 'id') ?? '');
  const action = attr(e, 'action') ?? '';
  if (/hlinksldjump/.test(action) || (r && !r.externe && r.type === 'slide')) return r && l.diapos.has(r.cible) ? `#${l.diapos.get(r.cible)}` : undefined;
  const saut = /hlinkshowjump\?jump=(\w+)/.exec(action)?.[1];
  if (saut) return `#${{ nextslide: 'suivante', previousslide: 'precedente', firstslide: 'premiere', lastslide: 'derniere', endshow: 'fin' }[saut] ?? 'suivante'}`;
  return r?.externe ? nettoyerLien(r.cible) : undefined;
}

export function lireMorceau(rPr: Element | undefined, l: Lecture): RunStyle {
  if (!rPr) return {};
  const barre = attr(rPr, 'strike');
  const souligné = attr(rPr, 'u');
  const base = attrNombre(rPr, 'baseline') ?? 0;
  const fond = lireFond(rPr, l);
  const taille = attrNombre(rPr, 'sz');
  return sansVide<RunStyle>({
    font: police(premier(rPr, 'latin'), l), size: taille ? taille / 100 : undefined, bold: attr(rPr, 'b') === null ? undefined : estOui(rPr, 'b'), italic: attr(rPr, 'i') === null ? undefined : estOui(rPr, 'i'),
    underline: souligné === null ? undefined : souligné !== 'none', strike: barre === null ? undefined : barre !== 'noStrike', color: typeof fond === 'string' ? fond : fond && fond.type === 'gradient' ? fond.stops[0].color : undefined, highlight: lireCouleurDml(premier(rPr, 'highlight'), l) ?? undefined,
    script: base > 0 ? 'super' : base < 0 ? 'sub' : undefined, caps: attr(rPr, 'cap') === 'all' ? 'all' : attr(rPr, 'cap') === 'small' ? 'small' : undefined, spacing: attrNombre(rPr, 'spc') ? attrNombre(rPr, 'spc')! / 100 : undefined, link: lireLien(premier(rPr, 'hlinkClick'), l),
  });
}

/** L'écart des tabulations ; des taquets posés à la main, on ne garde que le premier. */
function taquet(pPr: Element, parent: LevelStyle): number | undefined {
  const posé = Math.min(...enfants(premier(pPr, 'tabLst'), 'tab').map((t) => attrNombre(t, 'pos') ?? 0).filter((v) => v > 0));
  const v = Number.isFinite(posé) ? Math.max(4, enPx(posé) - Math.max(0, enPx(attrNombre(pPr, 'marL') ?? 0))) : attrNombre(pPr, 'defTabSz') ? enPx(attrNombre(pPr, 'defTabSz')) : undefined;
  return !v || (Math.abs(v - 96) < 0.5 && parent.tab === undefined) ? undefined : v;
}

/** Les propriétés d'un paragraphe ou d'un niveau ; `parent` complète une puce dont seule la couleur ou la taille change. */
export function lireParagraphe(pPr: Element | undefined, l: Lecture, parent: LevelStyle = {}, taille = 18): LevelStyle {
  if (!pPr) return {};
  // En pourcentage de la ligne, l'espace reste lié à la taille du texte (voir `espaceEnPoints`).
  const espace = (nom: string): number | undefined => {
    const e = premier(pPr, nom);
    const pts = attrNombre(premier(e, 'spcPts'), 'val');
    const pct = attrNombre(premier(e, 'spcPct'), 'val') ?? parseFloat(attr(premier(e, 'spcPct'), 'val') ?? '');
    return pts !== undefined ? pts / 100 : Number.isFinite(pct) ? -Math.round(/%/.test(attr(premier(e, 'spcPct'), 'val') ?? '') ? pct : pct / 1000) || 0 : undefined;
  };
  const interligne = premier(pPr, 'lnSpc');
  const pct = attr(premier(interligne, 'spcPct'), 'val');
  let bullet: Bullet | null | undefined;
  if (premier(pPr, 'buNone')) bullet = null;
  else {
    const [car, num, blip] = [premier(pPr, 'buChar'), premier(pPr, 'buAutoNum'), premier(pPr, 'buBlip')];
    const pctPuce = attrNombre(premier(pPr, 'buSzPct'), 'val');
    const propre = sansVide<Bullet>({ color: lireCouleurDml(premier(pPr, 'buClr'), l) ?? undefined, size: pctPuce ? Math.round(pctPuce / 1000) : undefined, font: police(premier(pPr, 'buFont'), l) });
    const { char: _c, num: _n, start: _s, ...hérité } = parent.bullet ?? {};
    if (car) bullet = { ...hérité, ...propre, char: (attr(car, 'char') ?? '•').slice(0, 4) || '•' };
    else if (blip) bullet = { ...hérité, ...propre, char: '•' };
    else if (num) bullet = sansVide({ ...hérité, ...propre, num: NUMÉROS.find(([m]) => m.test(attr(num, 'type') ?? ''))?.[1] ?? 'arabicPeriod', start: attrNombre(num, 'startAt') });
    else if (Object.keys(propre).length && parent.bullet) bullet = { ...parent.bullet, ...propre };
  }
  return sansVide<LevelStyle>({
    align: ALIGNEMENTS[attr(pPr, 'algn') ?? ''], bullet, margin: attrNombre(pPr, 'marL') === undefined ? undefined : Math.max(0, enPx(attrNombre(pPr, 'marL'))), indent: attrNombre(pPr, 'indent') === undefined ? undefined : enPx(attrNombre(pPr, 'indent')),
    line: pct ? Math.max(0.1, /%/.test(pct) ? parseFloat(pct) / 100 : Number(pct) / 100000) : undefined, lineExact: attrNombre(premier(interligne, 'spcPts'), 'val') ? attrNombre(premier(interligne, 'spcPts'), 'val')! / 100 : undefined,
    before: espace('spcBef'), after: espace('spcAft'), rtl: attr(pPr, 'rtl') !== null && estOui(pPr, 'rtl') ? true : undefined, tab: taquet(pPr, parent),
  });
}

/** Fusionne une liste de styles (`lstStyle`, `titleStyle`…) par-dessus des niveaux déjà connus. */
export function lireNiveaux(liste: Element | undefined, l: Lecture, base: LevelStyle[] = []): LevelStyle[] {
  return Array.from({ length: 9 }, (_, i) => {
    const pPr = premier(liste, `lvl${i + 1}pPr`);
    const parent = base[i] ?? {};
    const morceau = lireMorceau(premier(pPr, 'defRPr'), l);
    return { ...parent, ...lireParagraphe(pPr, l, parent, morceau.size ?? parent.size), ...morceau };
  });
}

export function lireMise(bodyPr: Element | undefined): TextLayout {
  if (!bodyPr) return {};
  const [g, h, d, b] = ['lIns', 'tIns', 'rIns', 'bIns'].map((n) => attrNombre(bodyPr, n));
  const vert = attr(bodyPr, 'vert');
  return sansVide<TextLayout>({
    anchor: { t: 'top' as const, ctr: 'middle' as const, b: 'bottom' as const }[attr(bodyPr, 'anchor') ?? ''], inset: [g, h, d, b].some((v) => v !== undefined) ? [enPx(g ?? 91440), enPx(h ?? 45720), enPx(d ?? 91440), enPx(b ?? 45720)] : undefined,
    fit: premier(bodyPr, 'normAutofit') ? 'shrink' : premier(bodyPr, 'spAutoFit') ? 'grow' : premier(bodyPr, 'noAutofit') ? 'none' : undefined, wrap: attr(bodyPr, 'wrap') === 'none' ? false : attr(bodyPr, 'wrap') === 'square' ? true : undefined,
    vert: vert === 'vert270' ? 'vert270' : vert && vert !== 'horz' ? 'vert' : undefined, columns: (attrNombre(bodyPr, 'numCol') ?? 1) > 1 ? attrNombre(bodyPr, 'numCol') : undefined,
  });
}

/** Les paragraphes d'un texte. `niveaux` sert aux puces dont seul un détail change. */
export function lireParagraphes(txBody: Element | undefined, l: Lecture, niveaux: LevelStyle[] = []): Paragraph[] {
  const liste = enfants(txBody, 'p').map((p): Paragraph => {
    const pPr = premier(p, 'pPr');
    const level = Math.max(0, Math.min(8, attrNombre(pPr, 'lvl') ?? 0));
    const runs: Run[] = [];
    const ajouter = (e: Element): void => {
      if (e.localName === 'r' || e.localName === 'fld') {
        const type = attr(e, 'type') ?? '';
        const text = premier(e, 't')?.textContent ?? '';
        const style = lireMorceau(premier(e, 'rPr'), l);
        const field = e.localName === 'fld' ? (type === 'slidenum' ? ('slidenum' as const) : /^datetime/.test(type) ? ('date' as const) : undefined) : undefined;
        const signes = attr(premier(premier(e, 'rPr'), 'sym'), 'typeface') ?? undefined;
        if (text || field) runs.push(sansVide<Run>({ field, ...style, ...signesLisibles((field ? '' : text).replace(/\v|_x000B_/g, '\n'), style.font, signes) }));
      } else if (e.localName === 'br') {
        const dernier = runs[runs.length - 1];
        if (dernier && !dernier.field) dernier.text += '\n';
        else runs.push({ text: '\n', ...lireMorceau(premier(e, 'rPr'), l) });
      } else if (e.localName === 'AlternateContent') enfants(premier(e, 'Fallback') ?? premier(e, 'Choice')).forEach(ajouter);
      else if (e.localName === 'm') {
        const text = descendants(e, 't').map((t) => t.textContent).join('');
        if (text) runs.push({ text });
        perdre(l, 'formule');
      }
    };
    enfants(p).forEach(ajouter);
    const fin = lireMorceau(premier(p, 'endParaRPr'), l);
    delete fin.link;
    const taille = runs[0]?.size ?? fin.size ?? niveaux[level]?.size;
    return sansVide<Paragraph>({ ...lireParagraphe(pPr, l, niveaux[level], taille), level: level || undefined, runs, end: !runs.length && Object.keys(fin).length ? fin : undefined });
  });
  return liste.length ? liste : [{ runs: [] }];
}

/** Ne garde des niveaux que ceux qui servent et ce qui les distingue de `défaut`. */
export function réduireNiveaux(niveaux: LevelStyle[], utiles: number, défaut: (n: number) => LevelStyle): LevelStyle[] | undefined {
  const réduits = niveaux.slice(0, utiles + 1).map((n, i) => {
    const base = défaut(i) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(n).filter(([k, v]) => !(v === null && base[k] === undefined) && JSON.stringify(v) !== JSON.stringify(base[k]))) as LevelStyle;
  });
  return réduits.some((n) => Object.keys(n).length) ? réduits : undefined;
}

export function lireCorps(txBody: Element | undefined, l: Lecture, niveaux: LevelStyle[], hérité: LevelStyle[] | null): TextBody {
  const bodyPr = premier(txBody, 'bodyPr');
  const propres = lireNiveaux(premier(txBody, 'lstStyle'), l, niveaux);
  const paragraphs = lireParagraphes(txBody, l, propres);
  const max = Math.max(0, ...paragraphs.map((p) => p.level ?? 0));
  const NU: LevelStyle = { font: '+texte', size: 18, color: 'tx1', align: 'left', line: 1, before: 0, after: 0, margin: 0, indent: 0 };
  const échelle = attrNombre(premier(bodyPr, 'normAutofit'), 'fontScale');
  // PowerPoint a aussi resserré les lignes pour que tout tienne.
  const serré = 1 - Math.min(0.5, (attrNombre(premier(bodyPr, 'normAutofit'), 'lnSpcReduction') ?? 0) / 100000);
  if (serré < 1) for (const p of paragraphs) if (!p.lineExact) p.line = Math.round((p.line ?? propres[p.level ?? 0]?.line ?? 1) * serré * 1000) / 1000;
  return sansVide<TextBody>({ ...lireMise(bodyPr), levels: réduireNiveaux(propres, max, (n) => (hérité ? { ...NU, ...hérité[n] } : NU)), paragraphs, scale: échelle && échelle < 100000 ? échelle / 100000 : undefined });
}
