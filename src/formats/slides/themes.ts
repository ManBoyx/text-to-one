import { SLIDE_H, SLIDE_W, corpsDeTexte, estVideTexte, nouvelId, sansVide, tousLesObjets, type Fill, type LevelStyle, type Place, type RunStyle, type ShapeObject, type Slide, type SlideLayout, type SlideObject, type SlidesDoc, type TextLayout } from './model';
import type { CléDeCouleur, Couleur, Thème } from './couleurs';

/** Les thèmes de la suite, la fabrication de leurs dispositions, et ce qui change quand on passe de l'un à l'autre. */

type Couleurs = Record<CléDeCouleur, string>;
const palette = (tx1: string, bg1: string, tx2: string, bg2: string, accents: string, hlink = accents.split(' ')[0]): Couleurs => {
  const a = accents.split(' ');
  return { tx1, bg1, tx2, bg2, accent1: a[0], accent2: a[1], accent3: a[2], accent4: a[3], accent5: a[4], accent6: a[5], hlink, folHlink: tx2 };
};

type StyleDeThème = {
  /** Où est le titre des diapositives courantes, et comment il s'écrit. */
  titre?: LevelStyle;
  /** Titre de la première diapositive et des sections. */
  ouverture?: LevelStyle & { anchor?: TextLayout['anchor'] };
  /** Décor de chaque sorte de disposition. */
  décor?: (kind: string, w: number, h: number) => SlideObject[];
  /** Espace gardé libre à gauche et en haut pour le décor. */
  gauche?: number;
};

const bande = (x: number, y: number, w: number, h: number, fill: Fill): ShapeObject => ({ id: nouvelId(), type: 'shape', shape: 'rect', x, y, w, h, fill, stroke: null });
const filet = (x: number, y: number, w: number, h: number, color: Couleur, width: number): ShapeObject => ({ id: nouvelId(), type: 'shape', shape: 'line', x, y, w, h, fill: null, stroke: { color, width } });
const enTête = (kind: string): boolean => !['title', 'secHead', 'blank', 'objTx', 'picTx'].includes(kind);

interface DéfThème extends Omit<Thème, 'colors'> {
  colors: Couleurs;
  style: StyleDeThème;
}

export const THÈMES: DéfThème[] = [
  { id: 'simple', name: 'Simple', titleFont: 'Arial', bodyFont: 'Arial', colors: palette('#1d2330', '#ffffff', '#5b6678', '#f1f3f6', '#2456d6 #e8710a #0c8599 #b7791f #7048e8 #c2255c'), style: { titre: { bold: true }, ouverture: { bold: true } } },
  { id: 'nuit', name: 'Nuit', titleFont: 'Arial', bodyFont: 'Arial', colors: palette('#f2f4f8', '#1b1f27', '#a9b4c4', '#2a303b', '#7aa2ff #ffb86b #5fd0d6 #f2c14e #b59cff #ff8fb0'), style: { titre: { bold: true }, ouverture: { bold: true } } },
  {
    id: 'papier', name: 'Papier', titleFont: 'Georgia', bodyFont: 'Georgia', colors: palette('#2f2a24', '#faf6ee', '#6f6455', '#efe7d8', '#9a4a14 #3f6b73 #b08a2e #6b4e71 #56713d #a33b3b'),
    style: { décor: (k, w, h) => (enTête(k) ? [filet(48, h * 0.2, w - 96, 0, 'tx2:40', 1)] : k === 'title' ? [filet(w / 2 - 60, h * 0.525, 120, 0, 'accent1', 2)] : []) },
  },
  {
    id: 'filet', name: 'Filet', titleFont: 'Trebuchet MS', bodyFont: 'Trebuchet MS', colors: palette('#22303c', '#ffffff', '#5f7081', '#eef2f5', '#1f6f8b #d9822b #5a7d3a #9c4f96 #c0392b #7a869a'),
    style: { titre: { bold: true }, ouverture: { align: 'left', bold: true }, décor: (k, w, h) => (enTête(k) ? [bande(48, h * 0.075, 5, h * 0.115, 'accent1'), filet(48, h * 0.905, w - 96, 0, 'bg2:-10', 1)] : k === 'title' || k === 'secHead' ? [bande(0, h - 14, w, 14, 'accent1')] : []), gauche: 18 },
  },
  {
    id: 'bandeau', name: 'Bandeau', titleFont: 'Arial', bodyFont: 'Arial', colors: palette('#243447', '#ffffff', '#51677d', '#e9eef3', '#2f5d8a #c96f2e #4b8b8b #a8872d #7a5c99 #b0484b'),
    style: { titre: { color: 'bg1', bold: true }, ouverture: { color: 'bg1', bold: true, align: 'left' }, décor: (k, w, h) => (enTête(k) ? [bande(0, 0, w, h * 0.2, 'tx1')] : k === 'title' || k === 'secHead' ? [bande(0, 0, w, h, 'tx1'), bande(0, h * 0.86, w, h * 0.14, 'accent1')] : []) },
  },
  {
    id: 'marge', name: 'Marge', titleFont: 'Verdana', bodyFont: 'Verdana', colors: palette('#2b2b2b', '#ffffff', '#6a6a6a', '#f2f2f0', '#3b5b52 #b5651d #4a6fa5 #a89132 #84576b #8c3b3b'),
    style: { ouverture: { align: 'left' }, décor: (k, w, h) => [bande(0, 0, k === 'title' || k === 'secHead' ? 60 : 20, h, 'accent1')], gauche: 24 },
  },
  {
    id: 'ardoise', name: 'Ardoise', titleFont: 'Georgia', bodyFont: 'Arial', colors: palette('#f5f6f7', '#2f3b47', '#c0cad3', '#3d4b59', '#f0b429 #7fb7be #e07a5f #a3c585 #c39bd3 #d8dee5'),
    style: { titre: { color: 'accent1' }, ouverture: { color: 'tx1' }, décor: (k, w, h) => (k === 'title' ? [filet(w / 2 - 80, h * 0.525, 160, 0, 'accent1', 2)] : []) },
  },
  {
    id: 'cadre', name: 'Cadre', titleFont: 'Times New Roman', bodyFont: 'Times New Roman', colors: palette('#1f1f1f', '#ffffff', '#5a5a5a', '#f4f1ea', '#7b2d26 #2d4a63 #8a7233 #4f6146 #6d4c6f #9a5b2f'),
    style: { titre: { align: 'center' }, décor: (_k, w, h) => [{ ...bande(16, 16, w - 32, h - 32, null), stroke: { color: 'tx2', width: 1 } }, { ...bande(21, 21, w - 42, h - 42, null), stroke: { color: 'tx2', width: 1 } }] },
  },
  {
    id: 'affiche', name: 'Affiche', titleFont: 'Impact', bodyFont: 'Arial', colors: palette('#111111', '#f4f3ef', '#555555', '#e4e2da', '#d7263d #1b4965 #f0a202 #2a7f62 #6c4ab6 #5c5c5c'),
    style: { titre: { size: 38 }, ouverture: { size: 66, align: 'left', anchor: 'bottom' }, décor: (k, w, h) => (k === 'title' || k === 'secHead' ? [bande(48, h * 0.1, 96, 10, 'accent1')] : []) },
  },
];

/** Des jeux de couleurs à appliquer sans changer le reste. */
export const PALETTES_DE_THÈME: { nom: string; colors: Couleurs }[] = [
  ...THÈMES.map((t) => ({ nom: t.name, colors: t.colors })),
  { nom: 'Bureau', colors: palette('#000000', '#ffffff', '#44546a', '#e7e6e6', '#4472c4 #ed7d31 #a5a5a5 #ffc000 #5b9bd5 #70ad47', '#0563c1') },
  { nom: 'Gris', colors: palette('#1a1a1a', '#ffffff', '#5c5c5c', '#efefef', '#3a3a3a #6b6b6b #8f8f8f #ababab #c4c4c4 #7d7d7d', '#1a1a1a') },
  { nom: 'Terre', colors: palette('#33271e', '#ffffff', '#6d5a4b', '#f3ede6', '#8c5a3c #c08a3e #6b7f4f #a3503b #4f6d7a #8a7966') },
  { nom: 'Mer', colors: palette('#0f2a3d', '#ffffff', '#47667c', '#e8f1f6', '#0b6e99 #17a398 #f4a259 #5b8e7d #bc4b51 #34556b') },
];
export const PAIRES_DE_POLICES: [string, string][] = [['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Georgia', 'Arial'], ['Georgia', 'Georgia'], ['Trebuchet MS', 'Trebuchet MS'], ['Verdana', 'Verdana'], ['Times New Roman', 'Times New Roman'], ['Impact', 'Arial'], ['Segoe UI', 'Segoe UI'], ['Cambria', 'Calibri']];

export const thèmeDe = (id: string): Thème => {
  const { style: _style, ...t } = THÈMES.find((x) => x.id === id) ?? THÈMES[0];
  return { ...t, colors: { ...t.colors } };
};

// ---------- Dispositions ----------

export const DISPOSITIONS: [string, string][] = [
  ['title', 'Diapositive de titre'], ['obj', 'Titre et contenu'], ['twoObj', 'Deux contenus'], ['twoTxTwoObj', 'Comparaison'], ['secHead', 'Titre de section'], ['titleOnly', 'Titre seul'], ['objTx', 'Contenu avec légende'], ['picTx', 'Image avec légende'], ['blank', 'Vide'],
];

const PUCES = ['•', '–', '•', '–', '•', '–', '•', '–', '•'];
const TAILLES = [20, 18, 16, 14, 14, 14, 14, 14, 14];
/** Les neuf niveaux d'un texte à puces. */
export const niveauxÀPuces = (échelle = 1, base = 0): LevelStyle[] =>
  TAILLES.map((t, i): LevelStyle => ({ font: '+texte', size: Math.max(8, Math.round((t + base) * échelle)), color: 'tx1', align: 'left', bullet: { char: PUCES[i] }, margin: Math.round(24 * (i + 1) * échelle), indent: -Math.round(24 * échelle), line: 1, before: i ? 4 : 7 }));

const niveauUnique = (s: LevelStyle): LevelStyle[] => [s];

/** Les dispositions courantes d'un thème, à la taille des diapositives. */
export function fabriquerDispositions(idThème: string, w: number, h: number): SlideLayout[] {
  const style = (THÈMES.find((t) => t.id === idThème) ?? THÈMES[0]).style;
  const [sx, sy] = [w / SLIDE_W, h / SLIDE_H];
  const k = Math.min(sx, sy);
  const t = (n: number) => Math.round(n * k);
  const { anchor: ancreOuverture, ...ouverture } = style.ouverture ?? {};
  const place = (type: string, idx: number | undefined, [x, y, l, e]: number[], prompt: string, text: TextLayout): Place => ({ ph: sansVide({ type, idx }), x: Math.round(x * sx), y: Math.round(y * sy), w: Math.round(l * sx), h: Math.round(e * sy), prompt, text: { inset: [9.6, 4.8, 9.6, 4.8], ...text } });
  const g = 48 + (style.gauche ?? 0);
  const l = SLIDE_W - g - 48;
  const titre = (boîte = [g, 28, l, 76]): Place => place('title', undefined, boîte, 'Titre', { anchor: 'middle', fit: 'shrink', levels: niveauUnique({ font: '+titre', color: 'tx1', align: 'left', line: 0.95, ...style.titre, size: t(style.titre?.size ?? 32) }) });
  const corps = (idx: number, boîte: number[], base = 0): Place => place('obj', idx, boîte, 'Texte', { anchor: 'top', fit: 'shrink', levels: niveauxÀPuces(k, base) });
  const texteSimple = (idx: number, boîte: number[], s: LevelStyle, anchor: TextLayout['anchor'] = 'top', prompt = 'Texte'): Place => place('body', idx, boîte, prompt, { anchor, fit: 'shrink', levels: niveauxÀPuces(k).map((n) => ({ ...n, bullet: null, margin: 0, indent: 0, ...s, size: t(s.size ?? 18) })) });
  const pied = (): Place[] => {
    const s = (align: LevelStyle['align']): TextLayout => ({ anchor: 'middle', levels: niveauUnique({ font: '+texte', size: Math.max(8, t(10)), color: 'tx2', align }) });
    return [place('dt', 10, [g, 496, 200, 28], 'Date', s('left')), place('ftr', 11, [g + l / 2 - 180, 496, 360, 28], 'Pied de page', s('center')), place('sldNum', 12, [SLIDE_W - 48 - 160, 496, 160, 28], 'N°', s('right'))];
  };
  const alignOuverture = ouverture.align ?? 'center';
  const places: Record<string, Place[]> = {
    title: [
      place('ctrTitle', undefined, [g + 48, 118, l - 96, 160], 'Titre de la présentation', { anchor: ancreOuverture ?? 'bottom', fit: 'shrink', levels: niveauUnique({ font: '+titre', color: 'tx1', align: 'center', line: 0.95, ...ouverture, size: t(ouverture.size ?? 44) }) }),
      place('subTitle', 1, [g + 48, 292, l - 96, 90], 'Sous-titre', { anchor: 'top', fit: 'shrink', levels: niveauxÀPuces(k).map((n) => ({ ...n, bullet: null, margin: 0, indent: 0, align: alignOuverture, color: ouverture.color ? `${ouverture.color}/80` : 'tx2', size: t(20) })) }),
    ],
    obj: [titre(), corps(1, [g, 122, l, 356])],
    twoObj: [titre(), corps(1, [g, 122, (l - 24) / 2, 356]), corps(2, [g + (l + 24) / 2, 122, (l - 24) / 2, 356])],
    twoTxTwoObj: [
      titre(), texteSimple(1, [g, 116, (l - 24) / 2, 46], { size: 20, bold: true }, 'bottom', 'Sous-titre'), corps(2, [g, 166, (l - 24) / 2, 312], -2),
      texteSimple(3, [g + (l + 24) / 2, 116, (l - 24) / 2, 46], { size: 20, bold: true }, 'bottom', 'Sous-titre'), corps(4, [g + (l + 24) / 2, 166, (l - 24) / 2, 312], -2),
    ],
    secHead: [
      place('title', undefined, [g + 32, 150, l - 64, 130], 'Titre de la section', { anchor: 'bottom', fit: 'shrink', levels: niveauUnique({ font: '+titre', color: 'tx1', line: 0.95, ...ouverture, align: 'left', size: t(Math.min(48, ouverture.size ?? 38)) }) }),
      texteSimple(1, [g + 32, 290, l - 64, 80], { size: 18, color: ouverture.color ? `${ouverture.color}/80` : 'tx2' }),
    ],
    titleOnly: [titre()],
    objTx: [{ ...titre([g, 60, 290, 110]), text: { ...titre().text, anchor: 'bottom', levels: niveauUnique({ ...titre().text.levels![0], color: style.titre?.color === 'bg1' ? 'tx1' : (style.titre?.color ?? 'tx1'), align: 'left', size: t(26) }) } }, corps(1, [g + 314, 60, l - 314, 410]), texteSimple(2, [g, 176, 290, 294], { size: 14 })],
    picTx: [{ ...titre([g, 60, 290, 110]), text: { ...titre().text, anchor: 'bottom', levels: niveauUnique({ ...titre().text.levels![0], color: style.titre?.color === 'bg1' ? 'tx1' : (style.titre?.color ?? 'tx1'), align: 'left', size: t(26) }) } }, place('pic', 1, [g + 314, 60, l - 314, 410], 'Image', { anchor: 'middle', levels: niveauUnique({ font: '+texte', size: t(18), color: 'tx2', align: 'center' }) }), texteSimple(2, [g, 176, 290, 294], { size: 14 })],
    blank: [],
  };
  return DISPOSITIONS.map(([kind, name]) => ({ id: kind, name, kind, objects: style.décor?.(kind, w, h) ?? [], places: [...places[kind], ...pied()] }));
}

/** Un document neuf, sans diapositive. */
export function documentVide(thème = 'simple', w = SLIDE_W, h = SLIDE_H): SlidesDoc {
  return { width: w, height: h, theme: thèmeDe(thème), background: 'bg1', layouts: fabriquerDispositions(thème, w, h), slides: [] };
}

export const estPied = (type: string | undefined): boolean => type === 'dt' || type === 'ftr' || type === 'sldNum';

/** L'objet qui remplit un emplacement de la disposition. */
export function objetDePlace(p: Place): ShapeObject {
  return sansVide<ShapeObject>({ id: nouvelId(), type: 'shape', shape: 'rect', textBox: true, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot, fill: null, stroke: null, ph: { ...p.ph }, text: { paragraphs: [{ runs: [] }] } });
}

const NOMS_COURTS: Record<string, string> = { title: 'title', content: 'obj', blank: 'blank' };
export const dispositionDe = (doc: SlidesDoc, id: string | undefined): SlideLayout | undefined => doc.layouts.find((l) => l.id === id);
export function trouverDisposition(doc: SlidesDoc, genre: string): SlideLayout | undefined {
  const g = NOMS_COURTS[genre] ?? genre;
  return doc.layouts.find((l) => l.id === g) ?? doc.layouts.find((l) => l.kind === g) ?? doc.layouts.find((l) => l.kind === 'obj') ?? doc.layouts[0];
}

/** Une diapositive neuve avec sa disposition (« title », « content », « blank », ou l'identifiant d'une disposition). */
export function nouvelleDiapo(genre = 'content', doc: SlidesDoc = documentVide()): Slide {
  const l = trouverDisposition(doc, genre);
  return { id: nouvelId(), ...(l ? { layout: l.id } : {}), objects: (l?.places ?? []).filter((p) => !estPied(p.ph.type)).map(objetDePlace) };
}

export function présentationParDéfaut(thème?: string): SlidesDoc {
  const doc = documentVide(thème);
  doc.slides.push(nouvelleDiapo('title', doc));
  return doc;
}

// ---------- Correspondance entre un objet et son emplacement ----------

const FAMILLE: Record<string, string> = { ctrTitle: 'title', title: 'title', subTitle: 'body', body: 'body', obj: 'body', pic: 'body', chart: 'body', tbl: 'body', media: 'body', dgm: 'body', clipArt: 'body', vertBody: 'body', vertTitle: 'title', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum', hdr: 'hdr' };
export const familleDePlace = (type: string): string => FAMILLE[type] ?? 'body';

/** L'emplacement qu'occupe un objet : même numéro d'abord, même genre ensuite. */
export function placeDe(l: SlideLayout | undefined, o: Pick<SlideObject, 'ph'>): Place | undefined {
  if (!l || !o.ph) return undefined;
  const { type, idx } = o.ph;
  const famille = familleDePlace(type);
  if (famille !== 'body') return l.places.find((p) => familleDePlace(p.ph.type) === famille);
  if (idx !== undefined) {
    const même = l.places.find((p) => p.ph.idx === idx && familleDePlace(p.ph.type) === 'body');
    if (même) return même;
  }
  return l.places.find((p) => p.ph.type === type && (idx === undefined || p.ph.idx === undefined)) ?? (idx === undefined ? l.places.find((p) => familleDePlace(p.ph.type) === famille) : undefined);
}

const proche = (a: number, b: number): boolean => Math.abs(a - b) < 1.5;
const aSaPlace = (o: SlideObject, p: Place): boolean => proche(o.x, p.x) && proche(o.y, p.y) && proche(o.w, p.w) && proche(o.h, p.h);
const poser = (o: SlideObject, p: Place): void => void Object.assign(o, { x: p.x, y: p.y, w: p.w, h: p.h, ph: { ...p.ph } });

/** Passe une diapositive à une autre disposition : les textes gardent leur contenu et vont à leur nouvelle place. */
export function appliquerDisposition(doc: SlidesDoc, d: Slide, id: string): void {
  const avant = dispositionDe(doc, d.layout);
  const après = dispositionDe(doc, id);
  if (!après) return;
  const libres = après.places.filter((p) => !estPied(p.ph.type));
  const pieds = après.places.filter((p) => estPied(p.ph.type));
  const reste: SlideObject[] = [];
  const estLibre = (o: SlideObject): boolean => o.type === 'shape' && estVideTexte(o.text);
  const prendre = (test: (p: Place) => boolean): Place | undefined => {
    const i = libres.findIndex(test);
    return i < 0 ? undefined : libres.splice(i, 1)[0];
  };
  const déplacés = new Set<SlideObject>();
  // Les titres d'abord, puis les contenus remplis, dans l'ordre.
  for (const passe of ['title', 'body'] as const) {
    for (const o of d.objects) {
      if (!o.ph || estPied(o.ph.type) || familleDePlace(o.ph.type) !== passe || déplacés.has(o) || estLibre(o)) continue;
      const p = prendre((x) => familleDePlace(x.ph.type) === passe && x.ph.idx === o.ph?.idx && x.ph.type !== 'pic') ?? prendre((x) => familleDePlace(x.ph.type) === passe && (x.ph.type !== 'pic' || o.type === 'image'));
      const ancienne = placeDe(avant, o);
      if (p) {
        if (o.type === 'shape' || !ancienne || aSaPlace(o, ancienne)) o.type === 'image' || o.type === 'chart' || o.type === 'table' || o.type === 'media' ? (o.ph = { ...p.ph }) : poser(o, p);
        déplacés.add(o);
      } else reste.push(o);
    }
  }
  d.objects = d.objects.filter((o) => {
    if (!o.ph) return true;
    if (estPied(o.ph.type)) {
      const p = pieds.find((x) => x.ph.type === o.ph!.type);
      if (p) poser(o, p);
      return !!p;
    }
    return déplacés.has(o) || reste.includes(o);
  });
  // Un contenu sans emplacement garde sa mise en forme, mais n'est plus lié à la disposition.
  for (const o of reste) détacher(avant, o);
  d.layout = id;
  d.objects.push(...libres.map(objetDePlace));
}

/** Un objet d'emplacement devient un objet ordinaire, avec la mise en forme qu'il avait. */
export function détacher(l: SlideLayout | undefined, o: SlideObject): void {
  const p = placeDe(l, o);
  if (p && o.type === 'shape' && o.text) o.text = { ...structuredClone(p.text), ...o.text, ...(o.text.levels || p.text.levels ? { levels: fondreNiveaux(p.text.levels, o.text.levels) } : {}) };
  delete o.ph;
}
export const fondreNiveaux = (base: LevelStyle[] | undefined, dessus: LevelStyle[] | undefined): LevelStyle[] => Array.from({ length: Math.max(base?.length ?? 0, dessus?.length ?? 0) }, (_, i) => ({ ...(base?.[i] ?? base?.[(base?.length ?? 1) - 1]), ...dessus?.[i] }));

/** Remet les objets d'emplacement à leur place et enlève leur mise en forme propre (« Réinitialiser »). */
export function réinitialiser(doc: SlidesDoc, d: Slide): void {
  const l = dispositionDe(doc, d.layout);
  for (const o of d.objects) {
    const p = placeDe(l, o);
    if (!p) continue;
    poser(o, p);
    if (o.type !== 'shape' || !o.text) continue;
    o.fill = null;
    o.stroke = null;
    delete o.rot;
    o.text = { paragraphs: o.text.paragraphs.map((x) => sansVide({ level: x.level, runs: x.runs.map((r) => sansVide({ text: r.text, field: r.field, link: r.link })) })) };
  }
}

/** Change le thème de tout le document : couleurs, polices, fond, dispositions. */
export function appliquerThème(doc: SlidesDoc, id: string): void {
  remplacerDispositions(doc, fabriquerDispositions(id, doc.width, doc.height));
  doc.theme = thèmeDe(id);
  doc.background = 'bg1';
}

function remplacerDispositions(doc: SlidesDoc, nouvelles: SlideLayout[]): void {
  const anciennes = new Map(doc.layouts.map((l) => [l.id, l]));
  for (const d of doc.slides) {
    const avant = anciennes.get(d.layout ?? '');
    const après = nouvelles.find((l) => l.id === d.layout) ?? nouvelles.find((l) => l.kind === avant?.kind) ?? nouvelles.find((l) => l.kind === 'blank') ?? nouvelles[0];
    if (!après) continue;
    for (const o of d.objects) {
      if (!o.ph) continue;
      const [p0, p1] = [placeDe(avant, o), placeDe(après, o)];
      if (!p1) détacher(avant, o);
      else if (p0 && aSaPlace(o, p0)) poser(o, p1);
      else o.ph = { ...p1.ph };
    }
    d.layout = après.id;
  }
  doc.layouts = nouvelles;
}

// ---------- Taille ----------

export const FORMATS: { id: string; nom: string; w: number; h: number }[] = [
  { id: '16:9', nom: 'Large (16:9)', w: 960, h: 540 },
  { id: '16:9-grand', nom: 'Large PowerPoint (33,87 × 19,05 cm)', w: 1280, h: 720 },
  { id: '4:3', nom: 'Classique (4:3)', w: 960, h: 720 },
  { id: '16:10', nom: 'Écran (16:10)', w: 960, h: 600 },
  { id: 'a4', nom: 'A4 paysage', w: 1123, h: 794 },
  { id: 'a4-portrait', nom: 'A4 portrait', w: 794, h: 1123 },
  { id: 'carre', nom: 'Carré', w: 810, h: 810 },
];

function agrandirStyle(s: RunStyle | undefined, k: number): void {
  if (s?.size) s.size = Math.round(s.size * k * 10) / 10;
}
/** Agrandit ou réduit des objets et leurs textes. */
export function mettreÀLÉchelle(objets: SlideObject[], k: number, dx = 0, dy = 0): void {
  for (const o of objets) {
    o.x = o.x * k + dx;
    o.y = o.y * k + dy;
    o.w *= k;
    o.h *= k;
    if ((o.type === 'shape' || o.type === 'image') && o.stroke) o.stroke.width *= k;
    if (o.shadow) Object.assign(o.shadow, { blur: o.shadow.blur * k, distance: o.shadow.distance * k });
    if (o.type === 'group') mettreÀLÉchelle(o.children, k);
    if (o.type === 'table') {
      o.cols = o.cols.map((c) => c * k);
      for (const r of o.rows) r.h *= k;
    }
    for (const corps of o.type === 'shape' && o.text ? [o.text] : o.type === 'table' ? o.rows.flatMap((r) => r.cells.map((c) => c.text)) : []) {
      if (corps.inset) corps.inset = corps.inset.map((v) => v * k) as [number, number, number, number];
      for (const n of corps.levels ?? []) agrandirNiveau(n, k);
      for (const p of corps.paragraphs) {
        agrandirNiveau(p, k);
        agrandirStyle(p.end, k);
        for (const r of p.runs) agrandirStyle(r, k);
      }
    }
  }
}
function agrandirNiveau(n: LevelStyle, k: number): void {
  agrandirStyle(n, k);
  for (const c of ['margin', 'indent', 'before', 'after', 'lineExact'] as const) if (n[c] && !(n[c]! < 0 && (c === 'before' || c === 'after'))) n[c] = Math.round(n[c]! * k * 10) / 10;
}

/** Change la taille des diapositives ; tout est réduit ou agrandi pour tenir, et recentré. */
export function changerTaille(doc: SlidesDoc, w: number, h: number): void {
  const k = Math.min(w / doc.width, h / doc.height);
  const [dx, dy] = [(w - doc.width * k) / 2, (h - doc.height * k) / 2];
  const connu = THÈMES.some((t) => t.id === doc.theme.id) && doc.layouts.every((l) => DISPOSITIONS.some(([id]) => id === l.id));
  const avant = new Map(doc.layouts.map((l) => [l.id, l]));
  const àSaPlace = new Set<SlideObject>();
  for (const d of doc.slides) for (const o of d.objects) {
    const p = placeDe(avant.get(d.layout ?? ''), o);
    if (p && aSaPlace(o, p)) àSaPlace.add(o);
  }
  for (const d of doc.slides) mettreÀLÉchelle(d.objects, k, dx, dy);
  const pleine = (o: SlideObject): boolean => o.w >= doc.width - 2 || o.h >= doc.height - 2;
  if (connu) doc.layouts = fabriquerDispositions(doc.theme.id, w, h);
  else for (const l of doc.layouts) {
    for (const o of l.objects) {
      // Un décor qui couvre toute la largeur doit continuer à la couvrir.
      if (pleine(o)) Object.assign(o, { x: (o.x * w) / doc.width, y: (o.y * h) / doc.height, w: (o.w * w) / doc.width, h: (o.h * h) / doc.height });
      else mettreÀLÉchelle([o], k, dx, dy);
    }
    for (const p of l.places) {
      Object.assign(p, { x: p.x * k + dx, y: p.y * k + dy, w: p.w * k, h: p.h * k });
      for (const n of p.text.levels ?? []) agrandirNiveau(n, k);
      if (p.text.inset) p.text.inset = p.text.inset.map((v) => v * k) as [number, number, number, number];
    }
  }
  for (const d of doc.slides) for (const o of d.objects) {
    const p = àSaPlace.has(o) ? placeDe(dispositionDe(doc, d.layout), o) : undefined;
    if (p) poser(o, p);
  }
  if (doc.guides) doc.guides = { v: doc.guides.v.map((x) => x * k + dx), h: doc.guides.h.map((y) => y * k + dy) };
  doc.width = w;
  doc.height = h;
}

// ---------- En-têtes et pieds ----------

export interface PiedDePage {
  date: 'aucune' | 'auto' | string;
  numéro: boolean;
  texte: string;
  sansTitre: boolean;
}

const champDe = (d: Slide, type: string): ShapeObject | undefined => d.objects.find((o): o is ShapeObject => o.type === 'shape' && o.ph?.type === type);
export function lirePied(doc: SlidesDoc, d: Slide): PiedDePage {
  const [dt, ftr] = [champDe(d, 'dt'), champDe(d, 'ftr')];
  const run = dt?.text?.paragraphs[0]?.runs[0];
  const pageDeTitre = doc.slides.filter((x) => dispositionDe(doc, x.layout)?.kind === 'title');
  return { date: !dt ? 'aucune' : run?.field ? 'auto' : (run?.text ?? ''), numéro: !!champDe(d, 'sldNum'), texte: ftr?.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ') ?? '', sansTitre: pageDeTitre.length > 0 && pageDeTitre.every((x) => !champDe(x, 'sldNum') && !champDe(x, 'ftr')) };
}
/** Pose, change ou retire la date, le pied de page et le numéro des diapositives données. */
export function écrirePied(doc: SlidesDoc, diapos: Slide[], p: PiedDePage): void {
  for (const d of diapos) {
    const l = dispositionDe(doc, d.layout);
    const rien = p.sansTitre && l?.kind === 'title';
    const contenus: [string, ShapeObject['text'] | null][] = [
      ['dt', p.date === 'aucune' || rien ? null : { paragraphs: [{ runs: [p.date === 'auto' ? { text: '', field: 'date' } : { text: p.date }] }] }],
      ['ftr', p.texte && !rien ? corpsDeTexte(p.texte) : null],
      ['sldNum', p.numéro && !rien ? { paragraphs: [{ runs: [{ text: '', field: 'slidenum' }] }] } : null],
    ];
    for (const [type, text] of contenus) {
      const existant = champDe(d, type);
      if (!text) d.objects = d.objects.filter((o) => o !== existant);
      else if (existant) existant.text = { ...existant.text, ...text };
      else {
        const place = l?.places.find((x) => x.ph.type === type) ?? fabriquerDispositions('simple', doc.width, doc.height)[1].places.find((x) => x.ph.type === type)!;
        const o = objetDePlace(place);
        if (!l?.places.some((x) => x.ph.type === type)) l?.places.push(structuredClone(place));
        d.objects.push({ ...o, text });
      }
    }
  }
}

/** Retire des animations ce qui vise un objet disparu. */
export function nettoyerAnimations(d: Slide): void {
  if (!d.anims) return;
  const ids = new Set([...tousLesObjets(d.objects)].map((o) => o.id));
  d.anims = d.anims.filter((a) => ids.has(a.target));
  if (!d.anims.length) delete d.anims;
}
