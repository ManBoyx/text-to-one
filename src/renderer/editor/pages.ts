import { Extension, type Editor } from '@tiptap/core';
import type { Node as NoeudPM } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { MM_PAR_PX, estVide, nettoyerPage, remplirChamps, type Bande, type MiseEnPage } from '../../shared/mise-en-page';
import { appel, nettoyerBibliographie, ordre, référence } from '../../shared/bibliographie';
import { LÉGENDE } from '../../shared/renvois';
import { cssDesStyles, nettoyerStyles } from '../../shared/styles-texte';
import { el } from '../ui/dom';

/**
 * Les pages à l'écran. Le document reste d'un seul tenant pour l'éditeur ; entre deux pages, une « cale » occupe la place
 * qui reste, les notes, le pied, l'intervalle gris et l'en-tête de la page suivante. À l'impression, la page change au même endroit.
 */

type Genre = 'bloc' | 'ligne' | 'rangee';
export interface Coupure { pos: number; genre: Genre; colonnes?: number }
interface Trouvée extends Coupure { y: number }
interface ÉtatPages { coupures: Coupure[]; décorations: DecorationSet; actif: boolean }

export const cléPages = new PluginKey<ÉtatPages>('pages');
const PX = 1 / MM_PAR_PX;
const FILET_NOTES = 16;

export interface OptionsDePages {
  /** Le nom du document, pour le champ {titre}. */
  titre: () => string;
  /** Appelé quand le nombre de pages, ou la page du curseur, a pu changer. */
  surPages: () => void;
  /** Double-clic dans la marge du haut ou du bas. */
  modifierBande: (laquelle: 'entete' | 'pied') => void;
  modifierNote: (pos: number) => void;
}

const faireCale = (genre: Genre | 'debut' | 'fin', rang: number, colonnes = 1): HTMLElement => {
  const corps = el('div', 'cale-corps');
  if (genre !== 'debut') {
    const fin = el('div', 'cale-fin');
    fin.append(el('ol', 'notes-page'), el('div', 'bande bande-pied'));
    corps.append(fin);
  }
  if (genre !== 'debut' && genre !== 'fin') corps.append(el('div', 'cale-fente'));
  if (genre !== 'fin') {
    const début = el('div', 'cale-debut');
    début.append(el('div', 'fond-page'), el('div', 'bande bande-entete'));
    corps.append(début);
  }
  let cale: HTMLElement;
  if (genre === 'rangee') {
    cale = el('tr', 'cale cale-rangee');
    const cellule = el('td');
    cellule.colSpan = colonnes;
    cellule.append(corps);
    cale.append(cellule);
  } else {
    cale = el(genre === 'ligne' ? 'span' : 'div', `cale cale-${{ debut: 'premiere', fin: 'derniere', ligne: 'ligne', bloc: 'bloc' }[genre]}`);
    cale.append(corps);
  }
  cale.dataset.rang = String(rang);
  cale.contentEditable = 'false';
  cale.setAttribute('aria-hidden', 'true');
  return cale;
};

const décorer = (doc: NoeudPM, coupures: Coupure[], actif: boolean): DecorationSet => {
  const commun = { ignoreSelection: true, stopEvent: () => false };
  const liste = [
    Decoration.widget(0, () => faireCale('debut', 0), { ...commun, side: -10, key: 'cale-debut' }),
    ...(actif ? coupures.map((c, i) => Decoration.widget(c.pos, () => faireCale(c.genre, i + 1, c.colonnes), { ...commun, side: -5, key: `cale-${c.genre}-${i + 1}-${c.colonnes ?? 0}` })) : []),
    Decoration.widget(doc.content.size, () => faireCale('fin', actif ? coupures.length + 1 : 1), { ...commun, side: 10, key: `cale-fin-${actif ? coupures.length + 1 : 1}` }),
  ];
  return DecorationSet.create(doc, liste);
};

const mêmes = (a: Coupure[], b: Coupure[]): boolean => a.length === b.length && a.every((c, i) => c.pos === b[i].pos && c.genre === b[i].genre && c.colonnes === b[i].colonnes);

export class MoteurDePages {
  private attente = 0;
  private minuterie: ReturnType<typeof setTimeout> | null = null;
  private durée = 0;
  private mesure = el('ol', 'notes-page notes-mesure');
  private hauteursDeNotes = new Map<string, number>();
  private cales: { haut: number; cumul: number }[] = [];
  private origine = 0;
  private notes: { pos: number; texte: string; numéro: number }[] = [];
  private docDesNotes: NoeudPM | null = null;
  private feuilleDeStyle = new CSSStyleSheet();
  private clésDeStyle = '';
  page: MiseEnPage = nettoyerPage(null);
  zoom = 1;

  constructor(private vue: EditorView, private feuille: HTMLElement, private options: OptionsDePages) {
    this.feuille.append(this.mesure);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.feuilleDeStyle];
    this.vue.dom.addEventListener('load', this.demander, true);
    this.vue.dom.addEventListener('loadedmetadata', this.demander, true);
    void document.fonts?.ready.then(() => { this.hauteursDeNotes.clear(); this.demander(); });
    this.appliquerStyles();
    this.demander();
  }

  get actif(): boolean { return cléPages.getState(this.vue.state)?.actif ?? false; }
  get coupures(): Coupure[] { return cléPages.getState(this.vue.state)?.coupures ?? []; }
  get nombre(): number { return this.coupures.length + 1; }
  /** La page (à partir de 1) où se trouve une position. */
  pageDe(pos: number): number { return 1 + this.coupures.filter((c) => c.pos <= pos).length; }

  détruire(): void {
    cancelAnimationFrame(this.attente);
    if (this.minuterie) clearTimeout(this.minuterie);
    this.vue.dom.removeEventListener('load', this.demander, true);
    this.vue.dom.removeEventListener('loadedmetadata', this.demander, true);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== this.feuilleDeStyle);
    this.mesure.remove();
  }

  /** Demande un nouveau calcul, à la prochaine image (un peu plus tard si le document est très long). */
  demander = (): void => {
    if (this.attente || this.minuterie) return;
    const lancer = () => {
      this.minuterie = null;
      this.attente = requestAnimationFrame(() => { this.attente = 0; this.calculer(); });
    };
    if (this.durée > 30) this.minuterie = setTimeout(lancer, Math.min(600, this.durée * 4));
    else lancer();
  };

  /** Reporte la mise en page et les styles du document sur la feuille. */
  appliquerStyles(): void {
    const { page, styles } = this.vue.state.doc.attrs as { page: unknown; styles: unknown };
    this.page = nettoyerPage(page);
    const p = this.page;
    const clé = JSON.stringify([page, styles]);
    if (clé === this.clésDeStyle) return;
    this.clésDeStyle = clé;
    const v = (nom: string, valeur: string) => this.feuille.style.setProperty(nom, valeur);
    v('--page-largeur', `${p.largeur}mm`);
    v('--page-hauteur', `${p.hauteur}mm`);
    for (const côté of ['haut', 'droite', 'bas', 'gauche'] as const) v(`--marge-${côté}`, `${p.marges[côté]}mm`);
    v('--page-fond', p.fond ?? '#ffffff');
    this.feuille.classList.toggle('avec-bordure', p.bordure);
    this.feuilleDeStyle.replaceSync(`${cssDesStyles(nettoyerStyles(styles), '.document')}\n@page{size:${p.largeur}mm ${p.hauteur}mm;margin:0}`);
    this.hauteursDeNotes.clear();
  }

  // ---------- Mesures ----------

  private rect(e: Element): { haut: number; bas: number } {
    const r = e.getBoundingClientRect();
    return { haut: this.naturel(r.top), bas: Math.max(this.naturel(r.bottom), this.basDesFlottants(e)) };
  }
  private flottants = false;
  /** Une image à côté du texte peut descendre plus bas que son paragraphe. */
  private basDesFlottants(e: Element): number {
    if (!this.flottants) return -Infinity;
    let bas = -Infinity;
    for (const f of e.querySelectorAll('[data-habillage="gauche"], [data-habillage="droite"]')) bas = Math.max(bas, this.naturel(f.getBoundingClientRect().bottom));
    return bas;
  }
  /** Une hauteur à l'écran, ramenée à celle qu'elle aurait sans les cales ni le zoom. */
  private naturel(y: number): number {
    const brut = (y - this.origine) / this.zoom;
    let [a, b] = [0, this.cales.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.cales[m].haut < brut - 0.5) a = m + 1;
      else b = m;
    }
    return brut - (a ? this.cales[a - 1].cumul : 0);
  }
  private relever(): void {
    this.origine = this.feuille.getBoundingClientRect().top;
    this.flottants = this.vue.dom.querySelector('img[data-habillage]') !== null;
    let cumul = 0;
    this.cales = [...this.vue.dom.querySelectorAll('.cale')].map((c) => {
      const r = c.getBoundingClientRect();
      cumul += r.height / this.zoom;
      return { haut: (r.top - this.origine) / this.zoom, cumul };
    });
  }

  private listerNotes(): void {
    const { doc } = this.vue.state;
    if (doc === this.docDesNotes) return;
    this.docDesNotes = doc;
    this.notes = [];
    doc.descendants((n, pos) => {
      if (n.type.name === 'note') this.notes.push({ pos, texte: String(n.attrs.texte), numéro: this.notes.length + 1 });
    });
  }
  private hauteurDesNotes(de: number, à: number): number {
    let somme = 0;
    for (const n of this.notes) {
      if (n.pos < de || n.pos >= à) continue;
      let h = this.hauteursDeNotes.get(n.texte);
      if (h === undefined) {
        this.mesure.replaceChildren(el('li', undefined, n.texte || ' '));
        h = this.mesure.getBoundingClientRect().height / this.zoom;
        this.hauteursDeNotes.set(n.texte, h);
      }
      somme += h;
    }
    return somme ? somme + FILET_NOTES : 0;
  }

  /** Les lignes d'un paragraphe, de haut en bas. */
  private lignes(dom: HTMLElement): { haut: number; bas: number }[] {
    const rects: { haut: number; bas: number }[] = [];
    const ajouter = (r: DOMRect) => { if (r.height) rects.push({ haut: this.naturel(r.top), bas: this.naturel(r.bottom) }); };
    const marcheur = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => {
      if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      const e = n as HTMLElement;
      if (e.classList.contains('cale')) return NodeFilter.FILTER_REJECT;
      if (e.matches('img, br, .math-inline')) { if (!e.dataset.habillage) for (const r of e.getClientRects()) ajouter(r); return NodeFilter.FILTER_REJECT; }
      return NodeFilter.FILTER_SKIP;
    });
    const portée = document.createRange();
    for (let n = marcheur.nextNode(); n; n = marcheur.nextNode()) {
      portée.selectNodeContents(n);
      for (const r of portée.getClientRects()) ajouter(r);
    }
    rects.sort((a, b) => a.haut + a.bas - b.haut - b.bas);
    const lignes: { haut: number; bas: number }[] = [];
    for (const r of rects) {
      const l = lignes[lignes.length - 1];
      const milieu = (r.haut + r.bas) / 2;
      if (l && (milieu < l.bas - 1 || (l.haut + l.bas) / 2 > r.haut + 1)) { l.haut = Math.min(l.haut, r.haut); l.bas = Math.max(l.bas, r.bas); }
      else lignes.push({ ...r });
    }
    return lignes;
  }
  /** La position du premier signe de la ligne qui commence à cette hauteur. */
  private débutDeLigne(node: NoeudPM, pos: number, ligne: { haut: number; bas: number }): number {
    let [a, b] = [pos + 1, pos + 1 + node.content.size];
    while (a < b) {
      const m = (a + b) >> 1;
      const c = this.vue.coordsAtPos(m, 1);
      if (this.naturel((c.top + c.bottom) / 2) > ligne.haut) b = m;
      else a = m + 1;
    }
    return a;
  }

  // ---------- Recherche des coupures ----------

  private trouver(): Coupure[] {
    const { doc } = this.vue.state;
    this.relever();
    this.listerNotes();
    const utile = (this.page.hauteur - this.page.marges.haut - this.page.marges.bas) * PX;
    const sortie: Coupure[] = [];
    const dom = (pos: number) => this.vue.nodeDOM(pos) as HTMLElement | null;
    const premier = dom(0);
    if (!premier) return [];
    let page = { pos: 0, y: this.rect(premier).haut };
    const tient = (bas: number, fin: number) => bas - page.y + this.hauteurDesNotes(page.pos, fin) <= utile + 0.6;
    const couper = (c: Trouvée) => {
      sortie.push({ pos: c.pos, genre: c.genre, ...(c.colonnes ? { colonnes: c.colonnes } : {}) });
      page = { pos: c.pos, y: c.y };
    };

    const dansParagraphe = (n: NoeudPM, pos: number, e: HTMLElement): Trouvée | null => {
      const toutes = this.lignes(e);
      const lignes = toutes.filter((l) => l.bas > page.y + 1);
      if (pos > page.pos && this.basDesFlottants(e) - page.y > utile + 0.6) return null; // l'image part avec tout son paragraphe
      const entamé = pos < page.pos; // la suite d'un paragraphe commencé à la page d'avant
      let k = lignes.findIndex((l) => l.bas - page.y > utile + 0.6);
      if (k < 0) k = lignes.length;
      for (; k >= 0; k--) {
        const reste = lignes.length - k;
        // Jamais une ligne seule en bas ou en haut d'une page.
        if (reste < 2 && lignes.length > 3) k = lignes.length - 2;
        if (k < (entamé || pos <= page.pos ? 1 : 2) || k >= lignes.length) return null;
        const où = this.débutDeLigne(n, pos, lignes[k]);
        if (où <= page.pos || où <= pos + 1) return null;
        if (tient(lignes[k - 1].bas, où)) return { pos: où, genre: 'ligne', y: lignes[k].haut };
      }
      return null;
    };
    const dansTableau = (n: NoeudPM, pos: number): Trouvée | null => {
      const carte = TableMap.get(n);
      let où = pos + 1;
      let meilleure: Trouvée | null = null;
      for (let r = 0; r < n.childCount; r++) {
        const rangée = n.child(r);
        const e = dom(où);
        const { haut, bas } = e ? this.rect(e) : { haut: 0, bas: 0 };
        // Une case qui descend sur plusieurs rangées ne se coupe pas.
        const libre = r > 0 && !Array.from({ length: carte.width }, (_, c) => carte.map[r * carte.width + c] === carte.map[(r - 1) * carte.width + c]).some(Boolean);
        if (libre && où > page.pos) meilleure = { pos: où, genre: 'rangee', colonnes: carte.width, y: haut };
        if (où + rangée.nodeSize > page.pos && !tient(bas, où + rangée.nodeSize)) {
          const seulementEntête = r === 1 && n.child(0).firstChild?.type.name === 'tableHeader';
          return meilleure && !(seulementEntête && pos > page.pos) ? meilleure : null;
        }
        où += rangée.nodeSize;
      }
      return null;
    };
    const dans = (n: NoeudPM, pos: number, e: HTMLElement): Trouvée | null => {
      if (n.isTextblock) return dansParagraphe(n, pos, e);
      if (n.type.name === 'table') return dansTableau(n, pos);
      if (!/^(bulletList|orderedList|taskList|listItem|taskItem|blockquote)$/.test(n.type.name)) return null;
      let où = pos + 1;
      for (let i = 0; i < n.childCount; i++) {
        const enfant = n.child(i);
        const d = dom(où);
        if (d && où + enfant.nodeSize > page.pos) {
          const { haut, bas } = this.rect(d);
          if (!tient(bas, où + enfant.nodeSize)) return dans(enfant, où, d) ?? (i > 0 && où > page.pos ? { pos: où, genre: 'bloc', y: haut } : null);
        }
        où += enfant.nodeSize;
      }
      return null;
    };

    const débuts: number[] = [];
    doc.forEach((n, pos, i) => {
      débuts.push(pos);
      const e = dom(pos);
      if (!e) return;
      if (n.type.name === 'pageBreak') {
        const suivant = pos + n.nodeSize;
        const d = suivant < doc.content.size ? dom(suivant) : null;
        if (d) couper({ pos: suivant, genre: 'bloc', y: this.rect(d).haut });
        return;
      }
      for (let garde = 0; garde < 2000; garde++) {
        if (tient(this.rect(e).bas, pos + n.nodeSize)) return;
        const c = dans(n, pos, e);
        if (c) { couper(c); continue; }
        if (pos <= page.pos) return; // trop grand pour une page : il dépasse
        // Un titre reste avec ce qui le suit.
        let k = i;
        while (k > 0 && débuts[k - 1] > page.pos && doc.child(k - 1).type.name === 'heading') k--;
        const d = dom(débuts[k])!;
        couper({ pos: débuts[k], genre: 'bloc', y: this.rect(d).haut });
      }
    });
    return sortie;
  }

  // ---------- Affichage ----------

  /** Refait les pages maintenant. */
  calculer(): void {
    if (this.vue.isDestroyed) return;
    if (this.vue.composing) return void setTimeout(this.demander, 200);
    const début = performance.now();
    this.appliquerStyles();
    this.sommaires();
    this.sources();
    const état = cléPages.getState(this.vue.state)!;
    if (état.actif) {
      const vues: Coupure[][] = [];
      for (let passe = 0; passe < 5; passe++) {
        const trouvées = this.trouver();
        if (mêmes(trouvées, this.coupures) || vues.some((v) => mêmes(v, trouvées))) break;
        vues.push(trouvées);
        this.vue.dispatch(this.vue.state.tr.setMeta(cléPages, { coupures: trouvées }).setMeta('addToHistory', false));
      }
    } else if (état.coupures.length) this.vue.dispatch(this.vue.state.tr.setMeta(cléPages, { coupures: [] }).setMeta('addToHistory', false));
    this.remplir();
    this.sommaires();
    this.sources();
    this.garderCurseurVisible();
    this.durée = performance.now() - début;
    this.options.surPages();
  }

  private remplir(): void {
    this.listerNotes();
    const cales = [...this.vue.dom.querySelectorAll<HTMLElement>('.cale')];
    const bords = [0, ...this.coupures.map((c) => c.pos), Infinity];
    const [z, p] = [this.zoom, this.page];
    const hauteur = p.hauteur * PX;
    const gauche = this.feuille.getBoundingClientRect().left;
    // D'abord toutes les lectures, ensuite toutes les écritures : la page n'est mise en forme qu'une fois.
    const lus = cales.map((c) => {
      const [corps, fin, début] = [c.querySelector<HTMLElement>('.cale-corps')!, c.querySelector<HTMLElement>('.cale-fin'), c.querySelector<HTMLElement>('.cale-debut')];
      return { corps, fin, début, dx: (corps.getBoundingClientRect().left - gauche) / z, hautFin: fin ? fin.getBoundingClientRect().top / z : 0, hautDébut: début ? début.getBoundingClientRect().top / z : 0 };
    });
    const pages = lus.length - 1;
    lus.forEach((l, i) => {
      if (Math.abs(l.dx) > 0.3) l.corps.style.marginLeft = `${Math.round(((parseFloat(l.corps.style.marginLeft) || 0) - l.dx) * 100) / 100}px`;
      if (l.fin && i > 0) {
        const libre = hauteur - (l.hautFin - lus[i - 1].hautDébut);
        const h = this.actif ? (libre > 0 ? libre : p.marges.bas * PX) : p.marges.bas * PX;
        l.fin.style.setProperty('--hauteur', `${Math.round(h * 100) / 100}px`);
        this.écrireNotes(l.fin.querySelector('.notes-page')!, bords[i - 1], bords[i]);
        this.écrireBande(l.fin.querySelector('.bande')!, p.pied, i, pages);
      }
      if (l.début) {
        this.écrireBande(l.début.querySelector('.bande')!, p.entete, i + 1, pages);
        const fond = l.début.querySelector<HTMLElement>('.fond-page')!;
        if (fond.textContent !== p.filigrane) fond.replaceChildren(...(p.filigrane ? [el('span', 'filigrane', p.filigrane)] : []));
        if (p.filigrane) fond.style.setProperty('--filigrane', `${Math.round(Math.min(p.largeur * 0.24, (p.largeur * 1.35) / p.filigrane.length) * 10) / 10}mm`);
      }
    });
  }
  private écrireNotes(liste: HTMLElement, de: number, à: number): void {
    const notes = this.notes.filter((n) => n.pos >= de && n.pos < à);
    const clé = JSON.stringify(notes.map((n) => [n.numéro, n.texte]));
    liste.hidden = !notes.length;
    notes.forEach((n, i) => { const li = liste.children[i] as HTMLElement | undefined; if (li) li.dataset.pos = String(n.pos); });
    if (liste.dataset.contenu === clé) return;
    liste.dataset.contenu = clé;
    liste.replaceChildren(...notes.map((n) => {
      const li = el('li', undefined, n.texte || ' ');
      li.value = n.numéro;
      li.dataset.pos = String(n.pos);
      li.title = 'Cliquer pour modifier la note';
      return li;
    }));
  }
  private écrireBande(e: HTMLElement, bande: Bande, page: number, pages: number): void {
    const caché = page === 1 && this.page.premiereDifferente;
    const valeurs = { page: page - 1 + this.page.premierNumero, pages, titre: this.options.titre() };
    const textes = caché || estVide(bande) ? [] : [bande.gauche, bande.centre, bande.droite].map((t) => remplirChamps(t, valeurs));
    const clé = textes.join('\u0001');
    if (e.dataset.contenu === clé && e.childElementCount === textes.length) return;
    e.dataset.contenu = clé;
    e.replaceChildren(...textes.map((t) => el('span', undefined, t)));
  }

  /** Les titres du document, avec leur page. */
  titres(niveaux = 6): { pos: number; niveau: number; texte: string; page: number }[] {
    const sortie: { pos: number; niveau: number; texte: string; page: number }[] = [];
    this.vue.state.doc.descendants((n, pos) => {
      if (n.type.name === 'heading' && n.attrs.level <= niveaux && n.textContent.trim()) sortie.push({ pos, niveau: Number(n.attrs.level), texte: n.textContent.trim(), page: this.pageDe(pos) });
      return !n.isTextblock;
    });
    return sortie;
  }
  /** Les légendes d'un genre (« Figure », « Tableau »), avec leur page. */
  légendes(genre: string): { pos: number; niveau: number; texte: string; page: number }[] {
    const sortie: { pos: number; niveau: number; texte: string; page: number }[] = [];
    this.vue.state.doc.descendants((n, pos) => {
      if (n.type.name === 'paragraph' && n.attrs.style === 'legende' && LÉGENDE.exec(n.textContent.trim())?.[1] === genre) sortie.push({ pos, niveau: 1, texte: n.textContent.trim(), page: this.pageDe(pos) });
      return !n.isTextblock;
    });
    return sortie;
  }
  /** Les sommaires suivent les titres et leurs pages. */
  private sommaires(): void {
    for (const nav of this.vue.dom.querySelectorAll<HTMLElement>('nav[data-sommaire]')) {
      const entrées = nav.dataset.genre ? this.légendes(nav.dataset.genre) : this.titres(Number(nav.dataset.niveaux) || 3);
      const décalage = this.page.premierNumero - 1;
      const clé = JSON.stringify([nav.dataset.titre, nav.dataset.genre, this.actif, entrées.map((e) => [e.texte, e.niveau, e.page + décalage])]);
      if (nav.dataset.contenu === clé) { [...nav.querySelectorAll<HTMLElement>('li')].forEach((li, i) => (li.dataset.pos = String(entrées[i]?.pos))); continue; }
      nav.dataset.contenu = clé;
      const liste = el('ul');
      for (const e of entrées) {
        const li = el('li', `niveau-${e.niveau}`);
        li.dataset.pos = String(e.pos);
        li.append(el('span', 'sommaire-texte', e.texte), el('span', 'sommaire-points'), ...(this.actif ? [el('span', 'sommaire-page', String(e.page + décalage))] : []));
        liste.append(li);
      }
      nav.replaceChildren(...(nav.dataset.titre ? [el('p', 'sommaire-titre', nav.dataset.titre)] : []), entrées.length ? liste : el('p', 'sommaire-vide', nav.dataset.genre ? 'Ajoute des légendes (Références > Légende) : elles apparaîtront ici.' : 'Donne le style « Titre 1 », « Titre 2 »… à tes titres : ils apparaîtront ici.'));
    }
  }

  /** Les citations et la bibliographie suivent les sources du document et la norme choisie. */
  private sources(): void {
    const appels = [...this.vue.dom.querySelectorAll<HTMLElement>('cite.citation')];
    const listes = [...this.vue.dom.querySelectorAll<HTMLElement>('section[data-bibliographie]')];
    if (!appels.length && !listes.length) return;
    const b = nettoyerBibliographie(this.vue.state.doc.attrs.sources);
    const citées = appels.map((e) => e.dataset.source ?? '');
    for (const e of appels) {
      const texte = appel(b, e.dataset.source ?? '', e.dataset.pages ?? '', citées);
      if (e.textContent !== texte) e.textContent = texte;
    }
    const clé = JSON.stringify([b, ordre(b, citées)]);
    for (const liste of listes) {
      if (liste.dataset.contenu === clé + liste.dataset.titre) continue;
      liste.dataset.contenu = clé + liste.dataset.titre;
      const lignes = ordre(b, citées).map((id, i) => {
        const p = el('p', 'reference');
        p.append(...référence(b, id, i + 1).map((m) => (m.italique ? el('em', '', m.texte) : document.createTextNode(m.texte))));
        return p;
      });
      liste.replaceChildren(...(liste.dataset.titre ? [el('h1', '', liste.dataset.titre)] : []), ...(lignes.length ? lignes : [el('p', 'sommaire-vide', 'Ajoute des sources (Références > Citation) : elles apparaîtront ici.')]));
    }
  }

  private dernièreTête = -1;
  /** Quand une ligne passe à la page suivante pendant la frappe, le curseur doit rester à l'écran. */
  private garderCurseurVisible(): void {
    const { head, empty } = this.vue.state.selection;
    if (!empty || !this.vue.hasFocus() || head === this.dernièreTête) return;
    this.dernièreTête = head;
    const zone = this.feuille.parentElement!.getBoundingClientRect();
    const c = this.vue.coordsAtPos(head);
    if (c.bottom > zone.bottom) this.feuille.parentElement!.scrollTop += c.bottom - zone.bottom + 40;
    else if (c.top < zone.top) this.feuille.parentElement!.scrollTop -= zone.top - c.top + 40;
  }
}

export const Pages = Extension.create<{ options: OptionsDePages | null; feuille: HTMLElement | null }, { moteur: MoteurDePages | null }>({
  name: 'pages',
  addOptions: () => ({ options: null, feuille: null }),
  addStorage: () => ({ moteur: null }),
  addProseMirrorPlugins() {
    const { options, feuille } = this.options;
    if (!options || !feuille) return [];
    const storage = this.storage;
    return [
      new Plugin<ÉtatPages>({
        key: cléPages,
        state: {
          init: (_, état) => ({ coupures: [], actif: true, décorations: décorer(état.doc, [], true) }),
          apply(tr, ancien) {
            const méta = tr.getMeta(cléPages) as { coupures?: Coupure[]; actif?: boolean } | undefined;
            if (méta) {
              const actif = méta.actif ?? ancien.actif;
              const coupures = méta.coupures ?? ancien.coupures;
              return { coupures, actif, décorations: décorer(tr.doc, coupures, actif) };
            }
            if (!tr.docChanged) return ancien;
            // En attendant le prochain calcul, les cales suivent le texte.
            const décorations = ancien.décorations.map(tr.mapping, tr.doc);
            const coupures = ancien.coupures.map((c) => ({ ...c, pos: tr.mapping.map(c.pos, -1) }));
            return { ...ancien, coupures, décorations };
          },
        },
        props: {
          decorations: (état) => cléPages.getState(état)!.décorations,
          handleDOMEvents: {
            mousedown(vue, e) {
              const cible = e.target as HTMLElement;
              const entrée = cible.closest<HTMLElement>('nav[data-sommaire] li[data-pos]');
              const note = cible.closest<HTMLElement>('.notes-page li[data-pos]');
              const cale = cible.closest<HTMLElement>('.cale');
              if (entrée && e.button === 0) {
                e.preventDefault();
                const tr = vue.state.tr;
                vue.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Number(entrée.dataset.pos) + 1))).scrollIntoView());
                vue.focus();
                return true;
              }
              if (!cale) return false;
              e.preventDefault();
              if (note) { options.modifierNote(Number(note.dataset.pos)); return true; }
              // Un clic dans une marge place le curseur au texte le plus proche.
              const { coupures } = cléPages.getState(vue.state)!;
              const rang = Number(cale.dataset.rang);
              const enBas = !!cible.closest('.cale-fin');
              const pos = rang === 0 ? 0 : (coupures[rang - 1]?.pos ?? vue.state.doc.content.size);
              const tr = vue.state.tr;
              vue.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos), enBas && rang ? -1 : 1)));
              vue.focus();
              return true;
            },
            dblclick(_vue, e) {
              const cible = e.target as HTMLElement;
              if (!cible.closest('.cale')) return false;
              if (cible.closest('.cale-debut')) options.modifierBande('entete');
              else if (cible.closest('.cale-fin')) options.modifierBande('pied');
              return true;
            },
          },
        },
        view(vue) {
          const moteur = new MoteurDePages(vue, feuille, options);
          storage.moteur = moteur;
          return {
            update(v, avant) {
              if (v.state.doc !== avant.doc) moteur.demander();
              else if (!v.state.selection.eq(avant.selection)) options.surPages();
            },
            destroy() { moteur.détruire(); storage.moteur = null; },
          };
        },
      }),
    ];
  },
});

export const moteurDe = (éditeur: Editor): MoteurDePages => (éditeur.storage as unknown as { pages: { moteur: MoteurDePages } }).pages.moteur;
