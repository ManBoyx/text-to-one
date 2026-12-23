import type { JSONContent } from '@tiptap/core';
import { bandeVide, nettoyerPage, pageParDéfaut, type Bande } from '../shared/mise-en-page';
import { regrouper } from './apparence';
import { FormatError, MotDePasseRequis } from './errors';
import { bytesToDataUrl } from './images';
import { adresseSûre, assemblerListes, enDocument, fusionnerTextes, type BlocÀPlat } from './listes';

/**
 * Un PDF ne contient ni paragraphes ni tableaux : seulement des morceaux de texte et des traits posés à des endroits précis.
 * On réunit les morceaux en lignes puis en paragraphes d'après leur place, leur taille et leur police, et les traits en tableaux.
 */

type Noeud = JSONContent;
type Marque = NonNullable<Noeud['marks']>[number];
interface Morceau {
  texte: string; x: number; y: number; largeur: number; taille: number; police: string; rang: number;
  gras: boolean; italique: boolean; couleur?: string; lien?: string; note?: string;
  /** Niveau de titre donné par la structure du PDF, quand il en a une. */
  titre?: number;
  /** Décor de page (en-tête, pied) d'après la structure du PDF. */
  décor?: boolean;
}
interface Ligne { morceaux: Morceau[]; x: number; droite: number; y: number; taille: number; page: number; texte: string; rang: number }
interface Image { x: number; y: number; largeur: number; hauteur: number; page: number; src: string }
interface Cellule { colonne: number; rangée: number; colspan: number; rowspan: number; fond?: string; lignes: Ligne[] }
interface Tableau { xs: number[]; ys: number[]; cellules: Cellule[]; rang: number; page: number }
interface Trait { a: number; b: number; à: number } // de a à b, à la hauteur (ou l'abscisse) « à »
interface Dessin { horizontaux: Trait[]; verticaux: Trait[]; fonds: { x1: number; y1: number; x2: number; y2: number; couleur: string }[]; couleurs: { x: number; y: number; couleur: string }[] }
interface PageLue { largeur: number; hauteur: number; lignes: Ligne[]; images: Image[]; tableaux: Tableau[]; notes: Map<string, string> }

const PAGES_MAX = 1500;

export default async function importerPdf(octets: Uint8Array, motDePasse?: string): Promise<{ doc: Noeud; warnings: string[] }> {
  const [pdfjs, travailleur] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs')]);
  // La lecture se fait ici même, sans fichier de travail à part : la page n'a le droit de charger que ses propres scripts.
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = travailleur;
  const tâche = pdfjs.getDocument({ data: octets.slice(), password: motDePasse, isEvalSupported: false, disableFontFace: true, fontExtraProperties: true, verbosity: 0 } as Parameters<typeof pdfjs.getDocument>[0]);
  let pdf: Awaited<typeof tâche.promise>;
  try {
    pdf = await tâche.promise;
  } catch (erreur) {
    if ((erreur as Error).name === 'PasswordException') throw new MotDePasseRequis('Ce PDF est protégé par un mot de passe.');
    throw new FormatError("Ce fichier n'est pas un PDF valide, ou il est abîmé.");
  }
  try {
    const pages: PageLue[] = [];
    let perdues = 0;
    for (let n = 1; n <= Math.min(pdf.numPages, PAGES_MAX); n++) {
      const page = await pdf.getPage(n);
      const vue = page.getViewport({ scale: 1 });
      const [contenu, liste, notes] = await Promise.all([page.getTextContent({ includeMarkedContent: true }), page.getOperatorList(), page.getAnnotations().catch(() => [])]);
      const liens = (notes as { url?: string; rect?: number[] }[]).filter((a) => adresseSûre(a.url) && a.rect).map((a) => ({ url: a.url!, rect: a.rect! }));
      const dessin = lireDessin(pdfjs, liste, vue);
      const noms = new Map<string, string>();
      const morceaux: Morceau[] = [];
      const balises: string[] = [];
      for (const m of contenu.items) {
        if (!('str' in m)) {
          if (m.type === 'endMarkedContent') balises.pop();
          else balises.push((m as { tag?: string }).tag ?? '');
          continue;
        }
        const [a, b, c, d, x, y] = pdfjs.Util.transform(vue.transform, m.transform) as number[];
        if (!m.str || Math.abs(b) > Math.abs(a) * 0.3) continue; // un texte penché ou vertical (filigrane, marge)
        const taille = Math.round(Math.hypot(c, d) * 2) / 2 || m.height;
        if (!m.str.trim() && m.width > taille * 1.5) continue; // une grande espace n'est qu'un vide entre deux colonnes
        if (!noms.has(m.fontName)) {
          let nom = '';
          try {
            nom = page.commonObjs.has(m.fontName) ? String((page.commonObjs.get(m.fontName) as { name?: string }).name ?? '') : '';
          } catch {
            // police absente : on fait sans
          }
          noms.set(m.fontName, nom);
        }
        const nom = noms.get(m.fontName)!;
        const [e, f] = [m.transform[4] + m.width / 2, m.transform[5]] as [number, number];
        const titre = balises.map((t) => /^H([1-6])$/.exec(t)?.[1]).find(Boolean);
        const couleur = dessin.couleurs.find((t) => Math.abs(t.x - x) < 1 && Math.abs(t.y - y) < 1)?.couleur;
        morceaux.push({
          texte: m.str, x, y, largeur: m.width, taille, rang: morceaux.length, police: famille(nom, contenu.styles[m.fontName]?.fontFamily),
          gras: /bold|black|heavy|semibold|demi|[-,]bd\b/i.test(nom), italique: /italic|oblique|slanted|[-,]it\b/i.test(nom),
          lien: liens.find((l) => e >= l.rect[0] && e <= l.rect[2] && f >= l.rect[1] - 3 && f <= l.rect[3])?.url,
          ...(couleur && !/^#(000000|ffffff)$/i.test(couleur) ? { couleur } : {}),
          ...(titre ? { titre: Math.min(4, Number(titre)) } : {}), ...(balises.includes('Artifact') ? { décor: true } : {}),
        });
      }
      const images = await lireImages(pdfjs, page, liste, vue, n);
      perdues += images.perdues;
      const tableaux = trouverTableaux(dessin, n);
      const hors = morceaux.filter((m) => !ranger(m, tableaux, morceaux));
      for (const t of tableaux) for (const c of t.cellules) c.lignes = enLignes((c as { morceaux?: Morceau[] }).morceaux ?? [], n);
      const lignes = enLignes(hors, n);
      pages.push({ largeur: vue.width, hauteur: vue.height, lignes, images: images.liste, tableaux: tableaux.filter((t) => t.cellules.some((c) => c.lignes.length)), notes: new Map() });
      page.cleanup();
    }
    if (pages.every((p) => !p.lignes.length && !p.tableaux.length)) return await enImages(pdf, pages);
    const warnings = ["Un PDF ne dit pas où sont ses paragraphes, ses titres et ses tableaux : Text to One les a devinés. Vérifie la mise en page."];
    if (perdues) warnings.push(perdues === 1 ? "1 image n'a pas pu être reprise." : `${perdues} images n'ont pas pu être reprises.`);
    if (pdf.numPages > PAGES_MAX) warnings.push(`Seules les ${PAGES_MAX} premières pages ont été reprises.`);
    return { doc: assembler(pages), warnings };
  } finally {
    await tâche.destroy();
  }
}

/** « ABCDEF+TimesNewRomanPS-BoldMT » → « Times New Roman ». */
function famille(nom: string, générique = ''): string {
  const net = nom.replace(/^[A-Z]{6}\+/, '').replace(/[-,].*$/, '').replace(/(PS)?MT$|PS$/, '').replace(/(Bold|Italic|Regular|Oblique)+$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  if (net && !/^(g_|font|cid|F\d|T\d)/i.test(net)) return /^helvetica$/i.test(net) ? 'Arial' : /^(times|times roman)$/i.test(net) ? 'Times New Roman' : net;
  return /mono/.test(générique) ? 'Courier New' : /sans/.test(générique) ? 'Arial' : 'Times New Roman';
}

// ---------- Traits, fonds et couleurs ----------

type Liste = Awaited<ReturnType<PagePdf['getOperatorList']>>;
type Vue = ReturnType<PagePdf['getViewport']>;

/** Suit les ordres de dessin de la page : les traits droits, les fonds de couleur, et la couleur de chaque texte. */
function lireDessin(pdfjs: Pdfjs, liste: Liste, vue: Vue): Dessin {
  const { OPS, Util } = pdfjs;
  const sortie: Dessin = { horizontaux: [], verticaux: [], fonds: [], couleurs: [] };
  let état = { repère: vue.transform as number[], couleur: '#000000', interligne: 0 };
  const pile: (typeof état)[] = [];
  let ligne = [1, 0, 0, 1, 0, 0];
  const point = (x: number, y: number) => { const m = état.repère; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; };
  const trait = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.abs(y1 - y2) < 1 && Math.abs(x1 - x2) > 5) sortie.horizontaux.push({ a: Math.min(x1, x2), b: Math.max(x1, x2), à: (y1 + y2) / 2 });
    else if (Math.abs(x1 - x2) < 1 && Math.abs(y1 - y2) > 5) sortie.verticaux.push({ a: Math.min(y1, y2), b: Math.max(y1, y2), à: (x1 + x2) / 2 });
  };
  const noterCouleur = () => {
    const [x, y] = point(ligne[4], ligne[5]);
    sortie.couleurs.push({ x, y, couleur: état.couleur });
  };
  const tracé = (ordre: number, données: ArrayLike<number>) => {
    const plein = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(ordre);
    const contour = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(ordre);
    if (!plein && !contour) return;
    let points: number[][] = [];
    let courbe = false;
    const finir = (fermé: boolean) => {
      if (points.length > 1 && !courbe) {
        if (contour) for (let i = 1; i < points.length + (fermé ? 1 : 0); i++) { const [p, q] = [points[i - 1], points[i % points.length]]; trait(p[0], p[1], q[0], q[1]); }
        if (plein) {
          const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
          const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          if (y2 - y1 <= 3 && x2 - x1 > 5) trait(x1, (y1 + y2) / 2, x2, (y1 + y2) / 2);
          else if (x2 - x1 <= 3 && y2 - y1 > 5) trait((x1 + x2) / 2, y1, (x1 + x2) / 2, y2);
          else sortie.fonds.push({ x1, y1, x2, y2, couleur: état.couleur });
        }
      }
      points = [];
      courbe = false;
    };
    for (let i = 0; i < données.length; ) {
      const quoi = données[i++];
      if (quoi === 0) { finir(false); points.push(point(données[i], données[i + 1])); i += 2; }
      else if (quoi === 1) { points.push(point(données[i], données[i + 1])); i += 2; }
      else if (quoi === 2) { courbe = true; i += 6; }
      else if (quoi === 3) { courbe = true; i += 4; }
      else finir(true);
    }
    finir(false);
  };
  for (let i = 0; i < liste.fnArray.length; i++) {
    const v = liste.argsArray[i] as unknown[] | null;
    const n = v as number[];
    switch (liste.fnArray[i]) {
      case OPS.save: pile.push({ ...état }); break;
      case OPS.restore: état = pile.pop() ?? état; break;
      case OPS.transform: état.repère = Util.transform(état.repère, Array.from(n)) as number[]; break;
      case OPS.paintFormXObjectBegin: pile.push({ ...état }); if (v?.[0]) état.repère = Util.transform(état.repère, Array.from(v[0] as number[])) as number[]; break;
      case OPS.paintFormXObjectEnd: état = pile.pop() ?? état; break;
      case OPS.setFillRGBColor: état.couleur = typeof v?.[0] === 'string' ? v[0] : état.couleur; break;
      case OPS.setFillColorN: case OPS.shadingFill: état.couleur = '#000000'; break;
      case OPS.beginText: ligne = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setTextMatrix: ligne = Array.from((v?.length === 1 ? Object.values(v[0] as object) : v) as number[]); break;
      case OPS.setLeading: état.interligne = n[0]; break;
      case OPS.setLeadingMoveText: état.interligne = -n[1]; ligne = Util.transform(ligne, [1, 0, 0, 1, n[0], n[1]]) as number[]; break;
      case OPS.moveText: ligne = Util.transform(ligne, [1, 0, 0, 1, n[0], n[1]]) as number[]; break;
      case OPS.nextLine: ligne = Util.transform(ligne, [1, 0, 0, 1, 0, -état.interligne]) as number[]; break;
      case OPS.showText: case OPS.showSpacedText: noterCouleur(); break;
      case OPS.constructPath: if ((v?.[1] as unknown[])?.[0]) tracé(v![0] as number, (v![1] as ArrayLike<number>[])[0]); break;
    }
  }
  return sortie;
}

/** Les tableaux : des traits qui se croisent et enferment au moins deux cases. */
function trouverTableaux(dessin: Dessin, page: number): Tableau[] {
  const PRÈS = 3;
  const traits = [...dessin.horizontaux.map((t) => ({ ...t, h: true })), ...dessin.verticaux.map((t) => ({ ...t, h: false }))];
  if (traits.length < 5 || traits.length > 6000) return [];
  const groupe = traits.map((_, i) => i);
  const chef = (i: number): number => (groupe[i] === i ? i : (groupe[i] = chef(groupe[i])));
  const touche = (h: Trait, v: Trait) => v.à >= h.a - PRÈS && v.à <= h.b + PRÈS && h.à >= v.a - PRÈS && h.à <= v.b + PRÈS;
  const [hs, vs] = [traits.map((t, i) => ({ t, i })).filter((x) => x.t.h), traits.map((t, i) => ({ t, i })).filter((x) => !x.t.h)];
  for (const h of hs) for (const v of vs) if (touche(h.t, v.t)) groupe[chef(h.i)] = chef(v.i);
  const ensembles = new Map<number, typeof traits>();
  traits.forEach((t, i) => ensembles.set(chef(i), [...(ensembles.get(chef(i)) ?? []), t]));
  const uniques = (valeurs: number[]) => [...valeurs].sort((a, b) => a - b).reduce<number[]>((l, v) => (l.length && v - l[l.length - 1] < 4 ? l : [...l, v]), []);
  const sortie: Tableau[] = [];
  for (const ensemble of ensembles.values()) {
    const [h, v] = [ensemble.filter((t) => t.h), ensemble.filter((t) => !t.h)];
    const [xs, ys] = [uniques(v.map((t) => t.à)), uniques(h.map((t) => t.à))];
    if (xs.length < 2 || ys.length < 2 || (xs.length - 1) * (ys.length - 1) < 2 || xs.length > 60 || ys.length > 300) continue;
    const couvre = (liste: Trait[], à: number, milieu: number) => liste.some((t) => Math.abs(t.à - à) < 4 && t.a <= milieu && t.b >= milieu);
    const pris = new Set<string>();
    const cellules: Cellule[] = [];
    for (let r = 0; r < ys.length - 1; r++) for (let c = 0; c < xs.length - 1; c++) {
      if (pris.has(`${r}/${c}`)) continue;
      const [milieuX, milieuY] = [(xs[c] + xs[c + 1]) / 2, (ys[r] + ys[r + 1]) / 2];
      let [colspan, rowspan] = [1, 1];
      while (c + colspan < xs.length - 1 && !pris.has(`${r}/${c + colspan}`) && !couvre(v, xs[c + colspan], milieuY)) colspan++;
      while (r + rowspan < ys.length - 1 && !couvre(h, ys[r + rowspan], milieuX)) rowspan++;
      for (let i = 0; i < rowspan; i++) for (let j = 0; j < colspan; j++) pris.add(`${r + i}/${c + j}`);
      const fond = dessin.fonds.filter((f) => f.x1 <= milieuX && f.x2 >= milieuX && f.y1 <= milieuY && f.y2 >= milieuY && f.x2 - f.x1 < (xs[xs.length - 1] - xs[0]) * 1.1).pop()?.couleur;
      cellules.push({ colonne: c, rangée: r, colspan, rowspan, lignes: [], ...(fond && !/^#f{6}$/i.test(fond) ? { fond: fond.toLowerCase() } : {}) });
    }
    if (cellules.length > 1) sortie.push({ xs, ys, cellules, rang: Infinity, page });
  }
  return sortie;
}

/** Range un morceau dans la case qui le contient ; faux s'il est hors de tout tableau. */
function ranger(m: Morceau, tableaux: Tableau[], tous: Morceau[]): boolean {
  const [x, y] = [m.x + Math.min(m.largeur / 2, 20), m.y - m.taille * 0.3];
  for (const t of tableaux) {
    const c = t.cellules.find((k) => x >= t.xs[k.colonne] - 1 && x < t.xs[k.colonne + k.colspan] + 1 && y >= t.ys[k.rangée] - 1 && y < t.ys[k.rangée + k.rowspan] + 1) as (Cellule & { morceaux?: Morceau[] }) | undefined;
    if (!c) continue;
    (c.morceaux ??= []).push(m);
    t.rang = Math.min(t.rang, tous.indexOf(m));
    return true;
  }
  return false;
}

// ---------- Lignes et paragraphes ----------

function enLignes(morceaux: Morceau[], page: number): Ligne[] {
  const lignes: Ligne[] = [];
  let courante: Ligne | null = null;
  for (const original of morceaux) {
    const m = { ...original };
    if (!m.texte.trim() && !courante) continue;
    const même: boolean = !!courante && Math.abs(courante.y - m.y) < Math.max(courante.taille, m.taille) * 0.5;
    // Une case à cocher ou une puce est parfois dessinée après le texte qu'elle précède.
    if (même && courante && m.texte.trim() && m.x + m.largeur <= courante.x + 2 && courante.x - m.x - m.largeur < 40) {
      m.texte = `${m.texte.trimEnd()} `;
      courante.morceaux.unshift(m);
      courante.x = m.x;
      continue;
    }
    if (!courante || !même || m.x < courante.droite - courante.taille * 0.6) {
      if (!m.texte.trim()) continue;
      courante = { morceaux: [], x: m.x, droite: m.x, y: m.y, taille: m.taille, page, texte: '', rang: m.rang };
      lignes.push(courante);
    }
    const écart = m.x - courante.droite;
    const avant = courante.morceaux[courante.morceaux.length - 1];
    if (avant && écart > m.taille * 2.2 && m.texte.trim()) avant.texte = `${avant.texte.trimEnd()}\t`;
    else if (avant && écart > m.taille * 0.16 && !/\s$/.test(avant.texte) && !/^\s/.test(m.texte)) avant.texte += ' ';
    // Une espace seule porte parfois une autre police que les mots voisins : elle prend celle de l'avant.
    if (avant && !m.texte.trim()) Object.assign(m, { police: avant.police, taille: avant.taille, gras: avant.gras, italique: avant.italique, y: avant.y, couleur: avant.couleur });
    courante.morceaux.push(m);
    if (m.texte.trim()) {
      courante.droite = Math.max(courante.droite, m.x + m.largeur);
      if (m.taille > courante.taille) [courante.taille, courante.y] = [m.taille, m.y];
    }
  }
  for (const l of lignes) l.texte = l.morceaux.map((m) => m.texte).join('').trim();
  return lignes.filter((l) => l.texte);
}

/** Les en-têtes et pieds de page : le même texte, au même endroit, sur plusieurs pages (ou un décor signalé comme tel). Ils sortent du texte. */
function retirerBandes(pages: PageLue[]): { entete: Bande; pied: Bande; premiereDifferente: boolean; premierNumero: number } {
  const résultat = { entete: bandeVide(), pied: bandeVide(), premiereDifferente: false, premierNumero: 1 };
  const clé = (l: Ligne) => `${l.texte.replace(/\d+/g, '#')}|${Math.round(l.x / 40)}`;
  for (const haut of [true, false]) {
    const vues = new Map<string, { page: number; ligne: Ligne }[]>();
    pages.forEach((p, page) => {
      for (const ligne of p.lignes) {
        if (haut ? ligne.y > p.hauteur * 0.14 : ligne.y < p.hauteur * 0.87) continue;
        vues.set(clé(ligne), [...(vues.get(clé(ligne)) ?? []), { page, ligne }]);
      }
    });
    for (const liste of vues.values()) {
      const [{ page: première, ligne: modèle }] = liste;
      const constante = liste.every((x) => Math.abs(x.ligne.y - modèle.y) < 4);
      const décor = liste.every((x) => x.ligne.morceaux.every((m) => m.décor || !m.texte.trim()));
      if (!constante || !(décor || (liste.length >= 2 && liste.length >= (pages.length - 1) * 0.6) || liste.length >= 6)) continue;
      for (const { page, ligne } of liste) pages[page].lignes.splice(pages[page].lignes.indexOf(ligne), 1);
      if (pages.length > 1 && première === 1) résultat.premiereDifferente = true;
      // Un nombre qui avance avec les pages est le numéro de page ; un nombre égal à leur total est ce total.
      const nombres = liste.map((x) => x.ligne.texte.match(/\d+/g)?.map(Number) ?? []);
      let k = -1;
      const texte = modèle.texte.replace(/\d+/g, (tel) => {
        k++;
        const décalage = nombres[0][k] - première;
        if (liste.length > 1 && nombres.every((n, i) => n[k] - liste[i].page === décalage)) { résultat.premierNumero = Math.max(0, décalage); return '{page}'; }
        return nombres.every((n) => n[k] === pages.length) && pages.length > 1 && k > 0 ? '{pages}' : tel;
      });
      const bande = haut ? résultat.entete : résultat.pied;
      const poser = (où: keyof Bande, t: string) => { bande[où] = bande[où] ? `${bande[où]} ${t}` : t; };
      const parties = texte.split('\t').map((t) => t.trim());
      const largeur = pages[première].largeur;
      if (parties.length === 1) { const milieu = (modèle.x + modèle.droite) / 2 / largeur; poser(Math.abs(milieu - 0.5) < 0.08 ? 'centre' : milieu < 0.5 ? 'gauche' : 'droite', parties[0]); }
      else if (parties.length === 2) { poser('gauche', parties[0]); poser('droite', parties[1]); }
      else { poser('gauche', parties[0]); poser('centre', parties.slice(1, -1).join(' ')); poser('droite', parties[parties.length - 1]); }
    }
  }
  return résultat;
}

/** Les notes de bas de page : de petites lignes numérotées tout en bas, avec le même numéro en exposant dans le texte. */
function retirerNotes(p: PageLue, corps: number): void {
  const appels = new Map<string, Morceau>();
  const lignes = [...p.lignes, ...p.tableaux.flatMap((t) => t.cellules.flatMap((c) => c.lignes))];
  for (const l of lignes) l.morceaux.forEach((m, i) => { if (i && m.taille < l.taille * 0.85 && m.y < l.y - 0.5 && /^\d{1,3}$/.test(m.texte.trim())) appels.set(m.texte.trim(), m); });
  if (!appels.size) return;
  const enBas = p.lignes.filter((l) => l.morceaux[l.morceaux.length - 1].taille < corps - 0.4 && l.y > p.hauteur * 0.45).sort((a, b) => a.y - b.y);
  let numéro = '';
  for (const l of enBas) {
    const début = /^(\d{1,3})[\s.)]*(?=\S)/.exec(l.texte);
    if (début && appels.has(début[1]) && !p.notes.has(début[1])) {
      numéro = début[1];
      p.notes.set(numéro, l.texte.slice(début[0].length));
    } else if (numéro) p.notes.set(numéro, `${p.notes.get(numéro)} ${l.texte}`);
    else continue;
    p.lignes.splice(p.lignes.indexOf(l), 1);
  }
  for (const [n, texte] of p.notes) appels.get(n)!.note = texte;
}

const PUCE = /^([•◦▪▫●○■□‣⁃∙·*–—-]|[\uf0b7\uf0a7\uf0d8\uf0fc])[\s\t]+/;
const NUMÉRO = /^(\d{1,3}|[a-z]|[ivx]{1,4})([.)])[\s\t]+(?=\S)/;

interface Cadre { corps: number; police: string; niveau: (t: number) => number; largeur: number; marge: number; droite: number; cellule: boolean }

function assembler(pages: PageLue[]): Noeud {
  const bandes = retirerBandes(pages);
  const toutes = pages.flatMap((p) => [...p.lignes, ...p.tableaux.flatMap((t) => t.cellules.flatMap((c) => c.lignes))]);
  // La taille du texte ordinaire : celle qui porte le plus de lettres.
  const poids = new Map<number, number>();
  const polices = new Map<string, number>();
  for (const l of toutes) for (const m of l.morceaux) {
    poids.set(m.taille, (poids.get(m.taille) ?? 0) + m.texte.length);
    polices.set(m.police, (polices.get(m.police) ?? 0) + m.texte.length);
  }
  const plus = <T,>(m: Map<T, number>, défaut: T): T => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? défaut;
  const corps = plus(poids, 12);
  const police = plus(polices, 'Arial');
  for (const p of pages) retirerNotes(p, corps);
  const lignes = pages.flatMap((p) => p.lignes);
  const balisé = lignes.some((l) => l.morceaux.some((m) => m.titre));
  const grandes = [...new Set(lignes.filter((l) => l.taille > corps * 1.12 && l.texte.length > 1).map((l) => l.taille))].sort((a, b) => b - a);
  const niveau = (t: number) => (balisé ? 0 : Math.min(4, grandes.findIndex((g) => Math.abs(g - t) < 0.6) + 1));
  const marge = Math.min(...lignes.map((l) => l.x), ...pages.flatMap((p) => p.tableaux.map((t) => t.xs[0])));
  const droite = Math.max(...lignes.map((l) => l.droite), ...pages.flatMap((p) => p.tableaux.map((t) => t.xs[t.xs.length - 1])));

  const éléments: BlocÀPlat[] = [];
  let groupe: Ligne[] = [];
  let dernierTableau: { source: Tableau; noeud: Noeud } | null = null;
  const cadre = (p: PageLue): Cadre => ({ corps, police, niveau, largeur: p.largeur, marge, droite, cellule: false });
  const finir = () => {
    if (groupe.length) éléments.push(paragraphe(groupe, cadre(pages[groupe[0].page - 1])));
    if (groupe.length) dernierTableau = null;
    groupe = [];
  };
  for (const p of pages) {
    const suite: (Ligne | Image | Tableau)[] = [...p.lignes];
    for (const t of p.tableaux) {
      const où = suite.findIndex((s) => 'texte' in s && s.rang > t.rang);
      suite.splice(où < 0 ? suite.length : où, 0, t);
    }
    // Chaque image prend place avant la première ligne qui se trouve sous elle.
    for (const image of p.images) {
      const où = suite.findIndex((s) => ('texte' in s ? s.y : 'ys' in s ? s.ys[0] : 0) > image.y + image.hauteur * 0.6);
      suite.splice(où < 0 ? suite.length : où, 0, image);
    }
    for (const s of suite) {
      if ('ys' in s) {
        finir();
        const noeud = tableau(s, { corps, police, niveau: () => 0, largeur: 0, marge: 0, droite: 0, cellule: true });
        // Un tableau coupé par un changement de page se recolle.
        const avant: { source: Tableau; noeud: Noeud } | null = dernierTableau;
        if (avant && avant.source.page === s.page - 1 && avant.source.xs.length === s.xs.length && avant.source.xs.every((x, i) => Math.abs(x - s.xs[i]) < 3)) {
          const [entête, ...reste] = noeud.content!;
          avant.noeud.content!.push(...(JSON.stringify(entête) === JSON.stringify(avant.noeud.content![0]) ? reste : noeud.content!));
          avant.source = { ...avant.source, page: s.page };
        } else {
          éléments.push({ kind: 'bloc', noeuds: [noeud] });
          dernierTableau = { source: s, noeud };
        }
        continue;
      }
      if ('src' in s) {
        finir();
        dernierTableau = null;
        const centrée = Math.abs(s.x + s.largeur / 2 - p.largeur / 2) < p.largeur * 0.04 && s.largeur < p.largeur * 0.8;
        éléments.push({ kind: 'bloc', noeuds: [{ type: 'paragraph', ...(centrée ? { attrs: { textAlign: 'center' } } : {}), content: [{ type: 'image', attrs: { src: s.src, alt: '', width: Math.round((s.largeur * 4) / 3), height: Math.round((s.hauteur * 4) / 3) } }] }] });
        continue;
      }
      const avant = groupe[groupe.length - 1];
      if (avant && !continuation(avant, s, groupe, pages[avant.page - 1].lignes)) finir();
      groupe.push(s);
    }
  }
  finir();

  const première = pages[0];
  const enMm = (pt: number) => (pt * 25.4) / 72;
  const page = pageParDéfaut();
  page.largeur = enMm(première.largeur);
  page.hauteur = enMm(première.hauteur);
  const haut = Math.min(...lignes.map((l) => l.y - l.taille), ...pages.flatMap((p) => p.tableaux.map((t) => t.ys[0])));
  const bas = Math.max(...lignes.map((l) => l.y), ...pages.flatMap((p) => p.tableaux.map((t) => t.ys[t.ys.length - 1])));
  const borner = (v: number) => Math.min(35, Math.max(10, enMm(v)));
  page.marges = { haut: borner(haut), bas: borner(première.hauteur - bas), gauche: borner(marge), droite: borner(première.largeur - droite) };
  Object.assign(page, bandes);
  const doc = enDocument(regrouper(assemblerListes(éléments)));
  const tailles = balisé ? [1, 2, 3, 4].map((n) => lignes.find((l) => l.morceaux.some((m) => m.titre === n))) : grandes.slice(0, 4).map((t) => lignes.find((l) => l.taille === t));
  const titres = Object.fromEntries(tailles.flatMap((l, i) => {
    const m = l?.morceaux.find((x) => x.texte.trim());
    return m ? [[`titre${i + 1}`, { police: m.police, taille: l!.taille, couleur: m.couleur ?? '#000000', gras: m.gras, italique: m.italique, interligne: 1.1, avant: Math.round(l!.taille * 0.8), apres: Math.round(l!.taille * 0.35) }]] : [];
  }));
  doc.attrs = { page: nettoyerPage(page), styles: { normal: { police, taille: corps, interligne: 1.15, avant: 0, apres: Math.round(corps * 0.5) }, ...titres } };
  return doc;
}

function tableau(t: Tableau, cadre: Cadre): Noeud {
  const rangées: Noeud[] = [];
  const entête = t.ys.length > 2 && t.cellules.filter((c) => c.rangée === 0).every((c) => c.fond || (c.lignes.length && c.lignes.every((l) => l.morceaux.every((m) => m.gras || !m.texte.trim()))));
  for (let r = 0; r < t.ys.length - 1; r++) {
    const cellules = t.cellules.filter((c) => c.rangée === r).map((c): Noeud => {
      const [x1, x2] = [t.xs[c.colonne], t.xs[c.colonne + c.colspan]];
      const dedans: Cadre = { ...cadre, largeur: x1 + x2, marge: x1 + 4, droite: x2 - 4 };
      const éléments: BlocÀPlat[] = [];
      let groupe: Ligne[] = [];
      for (const l of c.lignes) {
        const avant = groupe[groupe.length - 1];
        if (avant && !continuation(avant, l, groupe, c.lignes, x2 - 6)) { éléments.push(paragraphe(groupe, dedans)); groupe = []; }
        groupe.push(l);
      }
      if (groupe.length) éléments.push(paragraphe(groupe, dedans));
      const blocs = regrouper(assemblerListes(éléments));
      const largeurs = Array.from({ length: c.colspan }, (_, i) => Math.max(30, Math.round(((t.xs[c.colonne + i + 1] - t.xs[c.colonne + i]) * 4) / 3)));
      return { type: entête && r === 0 ? 'tableHeader' : 'tableCell', attrs: { colspan: c.colspan, rowspan: c.rowspan, colwidth: largeurs, ...(c.fond ? { fond: c.fond } : {}) }, content: blocs.length ? blocs : [{ type: 'paragraph' }] };
    });
    if (cellules.length) rangées.push({ type: 'tableRow', content: cellules });
  }
  return { type: 'table', content: rangées };
}

const estMono = (police: string): boolean => /mono|courier|consol|menlo|typewriter|cmtt/i.test(police);
const estCode = (l: Ligne): boolean => l.morceaux.every((m) => estMono(m.police));

/** Où s'arrête le texte à droite : au bord de la colonne si les lignes voisines sont toutes de la même longueur, sinon à celui de la page. */
function bordDroit(l: Ligne, groupe: Ligne[], voisines: Ligne[]): number {
  const i = voisines.indexOf(l);
  const proches = voisines.slice(Math.max(0, i - 6), i + 7).filter((x) => Math.abs(x.x - l.x) < 20 && Math.abs(x.taille - l.taille) < 0.6);
  const max = Math.max(...proches.map((x) => x.droite));
  if (proches.length >= 5 && proches.filter((x) => x.droite - x.x > (max - x.x) * 0.82).length >= proches.length * 0.7) return max;
  return Math.max(...voisines.filter((x) => Math.abs(x.x - groupe[0].x) < 60).map((x) => x.droite));
}

/** Cette ligne prolonge-t-elle le paragraphe ? */
function continuation(avant: Ligne, l: Ligne, groupe: Ligne[], voisines: Ligne[], bord?: number): boolean {
  if (Math.abs(avant.taille - l.taille) > 0.6 || PUCE.test(l.texte) || NUMÉRO.test(l.texte) || /^[☐☑☒]/.test(l.texte)) return false;
  if (estCode(avant) || estCode(l)) return false; // chaque ligne de code reste une ligne
  if ((avant.morceaux[0].titre ?? 0) !== (l.morceaux[0].titre ?? 0) || /\.{6,}\s*\d*$/.test(avant.texte)) return false;
  const droite = bord ?? bordDroit(avant, groupe, voisines);
  // La ligne d'avant est pleine si le premier mot de celle-ci n'aurait pas tenu au bout.
  const mot = ((l.texte.split(/\s/)[0].length + 1) / Math.max(1, l.texte.length)) * (l.droite - l.x);
  const pleine = avant.droite + mot > droite - 4;
  if (avant.page !== l.page) return pleine && !/[.!?:»”]$/.test(avant.texte) && /^[\p{Ll}\d(]/u.test(l.texte);
  const saut = l.y - avant.y;
  if (saut <= 0) return pleine && /^\p{Ll}/u.test(l.texte); // colonne suivante
  if (saut > avant.taille * 2.1) return false;
  const habituel = groupe.length > 1 ? avant.y - groupe[groupe.length - 2].y : null;
  if (habituel && saut > habituel * 1.25) return false;
  if (/\t/.test(avant.texte) && /\t/.test(l.texte)) return false; // les rangées d'un tableau sans traits
  if (Math.abs((avant.x + avant.droite) / 2 - (l.x + l.droite) / 2) < 4 && Math.abs(avant.x - l.x) > 6) return true; // centrées toutes les deux
  if (groupe.length > 1 && l.x - avant.x > l.taille * 0.9) return false; // un alinéa
  return pleine || (/^\p{Ll}/u.test(l.texte) && !/[.!?:]$/.test(avant.texte));
}

function paragraphe(lignes: Ligne[], c: Cadre): BlocÀPlat {
  const t = lignes[0].taille;
  const longueur = lignes.reduce((n, l) => n + l.texte.length, 0);
  const titre = c.cellule || longueur > 250 ? 0 : (lignes[0].morceaux.find((m) => m.titre)?.titre ?? (t > c.corps * 1.12 ? c.niveau(t) : 0));
  if (!c.cellule && !titre && !estMono(c.police) && estCode(lignes[0]) && lignes[0].texte.length > 2) {
    const retrait = Math.max(0, Math.round((lignes[0].x - c.marge) / (t * 0.6)));
    return { kind: 'bloc', noeuds: [{ type: 'codeBlock', content: [{ type: 'text', text: `${' '.repeat(Math.min(40, retrait))}${lignes[0].texte.replace(/\t/g, '  ')}` }] }] };
  }
  const morceaux: Noeud[] = [];
  lignes.forEach((l, i) => {
    l.morceaux.forEach((m, j) => {
      if (m.note !== undefined) return void morceaux.push({ type: 'note', attrs: { texte: m.note } });
      let texte = m.texte;
      if (j === l.morceaux.length - 1 && i < lignes.length - 1) {
        // Un mot coupé en fin de ligne est recollé ; sinon le passage à la ligne vaut une espace.
        if (/\p{L}[-\u00ad]\s*$/u.test(texte) && /^\p{Ll}/u.test(lignes[i + 1].texte)) texte = texte.replace(/[-\u00ad]\s*$/, '');
        else texte = `${texte.trimEnd()} `;
      }
      const marques: Marque[] = [];
      const attrs: Record<string, unknown> = {};
      const décalé = m.taille < l.taille * 0.85 && Math.abs(m.y - l.y) > 0.5 && m.texte.trim();
      if (m.gras && !titre) marques.push({ type: 'bold' });
      if (m.italique && !titre) marques.push({ type: 'italic' });
      if (décalé) marques.push({ type: m.y < l.y ? 'superscript' : 'subscript' });
      else if (!titre && m.texte.trim().length > 1 && Math.abs(m.taille - c.corps) >= 0.8) attrs.fontSize = `${m.taille}pt`;
      if (m.police !== c.police && m.texte.trim() && !titre && !/emoji|symbol|dingbats/i.test(m.police)) attrs.fontFamily = m.police;
      if (m.couleur && !titre && !m.lien) attrs.color = m.couleur;
      if (Object.keys(attrs).length) marques.push({ type: 'textStyle', attrs });
      if (m.lien) marques.push({ type: 'link', attrs: { href: m.lien } });
      morceaux.push({ type: 'text', text: texte, ...(marques.length ? { marks: marques } : {}) });
    });
  });
  let contenu = fusionnerTextes(morceaux);
  const retirer = (n: number) => {
    // Enlève les n premiers signes, même répartis sur plusieurs morceaux.
    while (n > 0 && contenu.length) {
      const texte = contenu[0].text ?? '';
      if (texte.length <= n) contenu = contenu.slice(1);
      else contenu[0] = { ...contenu[0], text: texte.slice(n) };
      n -= Math.max(1, texte.length);
    }
  };
  if (contenu[0]?.text) contenu[0].text = contenu[0].text.trimStart();
  const dernier = contenu[contenu.length - 1];
  if (dernier?.text) dernier.text = dernier.text.trimEnd();
  const net = () => contenu.filter((n) => n.type !== 'text' || n.text);
  const milieu = c.largeur / 2;
  const centré = lignes.every((l) => Math.abs((l.x + l.droite) / 2 - milieu) < 6 && l.x > c.marge + (c.cellule ? 6 : 24));
  const àDroite = !centré && lignes.every((l) => l.x > milieu && Math.abs(l.droite - c.droite) < 6);
  const justifié = lignes.length > 3 && lignes.slice(0, -1).filter((l) => Math.abs(l.droite - c.droite) < 2).length > lignes.length * 0.7;
  const alignement = centré ? 'center' : àDroite ? 'right' : justifié ? 'justify' : null;
  const avec = alignement ? { attrs: { textAlign: alignement } } : {};
  if (titre) return { kind: 'bloc', noeuds: [{ type: 'heading', attrs: { level: titre, ...(alignement ? { textAlign: alignement } : {}) }, content: net() }] };

  const début = contenu.map((n) => n.text ?? '').join('');
  const puce = PUCE.exec(début);
  const numéro = puce ? null : NUMÉRO.exec(début);
  if (puce || numéro) {
    retirer((puce ?? numéro)![0].length);
    const profondeur = Math.min(5, Math.max(0, Math.round((lignes[0].x - c.marge) / 24) - 1));
    return { kind: 'liste', noeud: { type: 'paragraph', content: net() }, clé: puce ? 'puces' : 'numéros', niveau: profondeur, type: puce ? 'puces' : 'numérotée', début: numéro && /\d/.test(numéro[1]) ? Number(numéro[1]) : 1, attrs: numéro && /[a-z]/.test(numéro[1]) ? { type: 'a' } : undefined };
  }
  return { kind: 'bloc', noeuds: [{ type: 'paragraph', ...avec, content: net() }] };
}

// ---------- Images ----------

type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
type PagePdf = Awaited<ReturnType<Awaited<ReturnType<Pdfjs['getDocument']>['promise']>['getPage']>>;

const toile = (l: number, h: number): HTMLCanvasElement | null => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = l;
  c.height = h;
  return c;
};
async function enPng(c: HTMLCanvasElement): Promise<string | null> {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
  return blob ? bytesToDataUrl(new Uint8Array(await blob.arrayBuffer()), 'image/png') : null;
}

async function lireImages(pdfjs: Pdfjs, page: PagePdf, liste: Liste, vue: Vue, n: number): Promise<{ liste: Image[]; perdues: number }> {
  const { OPS, Util } = pdfjs;
  const sortie: Image[] = [];
  let perdues = 0;
  let repère = [1, 0, 0, 1, 0, 0];
  const pile: number[][] = [];
  for (let i = 0; i < liste.fnArray.length; i++) {
    const [ordre, valeurs] = [liste.fnArray[i], liste.argsArray[i]];
    if (ordre === OPS.save) pile.push(repère);
    else if (ordre === OPS.restore) repère = pile.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (ordre === OPS.transform) repère = Util.transform(repère, valeurs as number[]);
    else if (ordre === OPS.paintImageXObject) {
      const [x1, y1] = vue.convertToViewportPoint(repère[4], repère[5]) as [number, number];
      const [x2, y2] = vue.convertToViewportPoint(repère[4] + repère[0] + repère[2], repère[5] + repère[1] + repère[3]) as [number, number];
      const [x, y, largeur, hauteur] = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
      if (largeur < 12 || hauteur < 12) continue; // un filet, un point de décor
      const nom = String((valeurs as unknown[])[0]);
      const objets = nom.startsWith('g_') ? page.commonObjs : page.objs;
      const image = await new Promise<{ width: number; height: number; bitmap?: ImageBitmap; data?: Uint8ClampedArray; kind?: number } | null>((ok) => {
        const délai = setTimeout(() => ok(null), 3000);
        objets.get(nom, (o: unknown) => { clearTimeout(délai); ok(o as never); });
      });
      const src = image && (await peindre(image));
      if (src) sortie.push({ x, y, largeur, hauteur, page: n, src });
      else perdues++;
    }
  }
  return { liste: sortie, perdues };
}

async function peindre(image: { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8ClampedArray; kind?: number }): Promise<string | null> {
  const c = toile(image.width, image.height);
  const g = c?.getContext('2d');
  if (!c || !g) return null;
  if (image.bitmap) g.drawImage(image.bitmap, 0, 0);
  else if (image.data) {
    const points = g.createImageData(image.width, image.height);
    const { data, kind } = image;
    if (kind === 3) points.data.set(data.subarray(0, points.data.length));
    else if (kind === 2) for (let i = 0, j = 0; j < points.data.length; i += 3, j += 4) points.data.set([data[i], data[i + 1], data[i + 2], 255], j);
    else {
      const largeur = (image.width + 7) >> 3;
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) { const v = (data[y * largeur + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0; points.data.set([v, v, v, 255], (y * image.width + x) * 4); }
    }
    g.putImageData(points, 0, 0);
  } else return null;
  return enPng(c);
}

/** Un PDF numérisé n'a pas de texte : chaque page devient une image. */
async function enImages(pdf: Awaited<ReturnType<Pdfjs['getDocument']>['promise']>, pages: PageLue[]): Promise<{ doc: Noeud; warnings: string[] }> {
  const blocs: Noeud[] = [];
  const MAX = 60;
  for (let n = 1; n <= Math.min(pages.length, MAX); n++) {
    const page = await pdf.getPage(n);
    const vue = page.getViewport({ scale: Math.min(2, 1600 / pages[n - 1].largeur) });
    const c = toile(Math.round(vue.width), Math.round(vue.height));
    const g = c?.getContext('2d');
    if (!c || !g) throw new FormatError('Ce PDF ne contient pas de texte : ses pages sont des images.');
    await page.render({ canvas: c, canvasContext: g, viewport: vue }).promise;
    const src = await enPng(c);
    if (blocs.length) blocs.push({ type: 'pageBreak' });
    if (src) blocs.push({ type: 'paragraph', attrs: { apres: 0 }, content: [{ type: 'image', attrs: { src, alt: `Page ${n}`, width: Math.round((pages[n - 1].largeur * 4) / 3) - 76 } }] });
  }
  const page = pageParDéfaut();
  page.largeur = (pages[0].largeur * 25.4) / 72;
  page.hauteur = (pages[0].hauteur * 25.4) / 72;
  page.marges = { haut: 10, bas: 10, gauche: 10, droite: 10 };
  const doc = enDocument(blocs);
  doc.attrs = { page: nettoyerPage(page) };
  return { doc, warnings: ['Ce PDF ne contient pas de texte (il a sans doute été numérisé) : ses pages sont reprises en images.', ...(pages.length > MAX ? [`Seules les ${MAX} premières pages ont été reprises.`] : [])] };
}
