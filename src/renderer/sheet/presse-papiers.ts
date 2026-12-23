import { lireTableaux, zoneEnHtml, type TableauLu } from '../../formats/sheet/html';
import type { Classeur } from '../../formats/sheet/classeur';
import { MAX_COLS, MAX_ROWS, type Range } from '../../formats/sheet/model';
import { COPIE_MAX, coller, collerTexte, copier, enTabulations, lireCharge, type Charge, type OptionsDeCollage } from '../../formats/sheet/outils';
import { fichiersMédia } from '../ui/media-picker';
import type { Grille } from './grid';

const TYPE = 'application/x-tto-sheet';

export interface RappelsPresse {
  changé(): void;
  image(fichier: File): void;
  média(fichier: File): void;
  prévenir(texte: string): void;
}

/** Copier, couper et coller : entre cellules avec les formules et les formats, et avec les autres logiciels. */
export class PressePapiers {
  /** La dernière copie faite ici, pour le collage spécial et le bouton Coller. */
  private copie: { marque: string; charge: Charge; coupée: { feuille: number; zone: Range } | null } | null = null;

  constructor(private readonly c: Classeur, private readonly grille: Grille, private readonly rappels: RappelsPresse) {}

  get plein(): boolean { return this.copie !== null; }

  /** Répond à l'évènement « copy » ou « cut » de la grille. */
  surCopie(e: ClipboardEvent, couper: boolean): void {
    if (!e.clipboardData) return;
    e.preventDefault();
    if (this.grille.zones.length > 1) { this.rappels.prévenir('Copie une seule zone à la fois.'); return; }
    const zone = this.c.borner(this.grille.range());
    const charge = copier(this.c, zone);
    const marque = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.copie = { marque, charge, coupée: couper ? { feuille: this.c.f.id, zone } : null };
    e.clipboardData.setData('text/plain', enTabulations(this.c, zone));
    // Les grandes zones partent sans mise en forme vers les autres logiciels : le reste serait trop lourd.
    const petite = charge.lignes * charge.colonnes <= COPIE_MAX;
    if (petite) e.clipboardData.setData('text/html', `<html><head><meta charset="utf-8"></head><body>${zoneEnHtml(this.c, zone)}</body></html>`);
    e.clipboardData.setData(TYPE, JSON.stringify({ marque, ...(petite ? { charge } : {}) }));
    this.grille.copiée = { feuille: this.c.f.id, zone };
    this.grille.placerSélection();
  }

  surCollage(e: ClipboardEvent, sansForme = false): void {
    const d = e.clipboardData;
    if (!d) return;
    e.preventDefault();
    let reçue: { marque?: unknown; charge?: unknown } = {};
    try { reçue = JSON.parse(d.getData(TYPE) || '{}') ?? {}; } catch { /* une copie venue d'ailleurs */ }
    const texte = d.getData('text/plain');
    if (this.copie && reçue.marque === this.copie.marque) { this.coller(sansForme ? { quoi: 'valeurs' } : {}); return; }
    const charge = reçue.charge ? lireCharge(reçue.charge) : null;
    if (charge) {
      // Copié dans une autre fenêtre : formules et formats suivent, et le collage spécial marche aussi.
      this.copie = { marque: String(reçue.marque), charge, coupée: null };
      this.coller(sansForme ? { quoi: 'valeurs' } : {});
      return;
    }
    const html = d.getData('text/html');
    if (html && !sansForme) {
      const tableau = lireTableaux(html)[0];
      if (tableau && (tableau.lignes > 1 || tableau.colonnes > 1)) { this.poserTableau(tableau); return; }
    }
    if (texte) {
      const { r, c } = this.grille.active;
      const z = collerTexte(this.c, texte, r, c);
      this.grille.choisir([z], { r, c });
      this.rappels.changé();
      return;
    }
    const média = fichiersMédia(d.files)[0];
    if (média) { this.rappels.média(média); return; }
    const image = [...d.files].find((f) => f.type.startsWith('image/'));
    if (image) this.rappels.image(image);
  }

  /** Colle la dernière copie faite dans l'application. */
  coller(options: OptionsDeCollage = {}): boolean {
    const x = this.copie;
    if (!x) return false;
    const { c, grille } = this;
    const entier = !options.quoi || options.quoi === 'tout';
    if (x.coupée && entier && !options.transposer && !options.operation) {
      const source = c.feuilles.find((f) => f.id === x.coupée!.feuille);
      const z = source && c.déplacer(x.coupée.zone, grille.range().r1, grille.range().c1, source, c.f);
      this.oublier();
      if (!z) return false;
      grille.choisir([z]);
      this.rappels.changé();
      return true;
    }
    const zones = grille.zones.map((z) => coller(c, x.charge, z, options));
    grille.choisir(zones, undefined, false);
    this.rappels.changé();
    return true;
  }
  /** Un tableau venu d'Excel, de LibreOffice, de Google Sheets ou d'une page web, avec ses couleurs. */
  private poserTableau(t: TableauLu): void {
    const { c } = this;
    const { r, c: k } = this.grille.active;
    if (r + t.lignes > MAX_ROWS || k + t.colonnes > MAX_COLS) { this.rappels.prévenir('Le tableau copié est trop grand pour tenir à cet endroit.'); return; }
    c.enBloc(() => {
      for (const x of t.cellules) c.poser(r + x.r, k + x.c, x.contenu);
      const styles = new Map(t.cellules.map((x) => [x.r * MAX_COLS + x.c, x.style]));
      c.styler([{ r1: r, c1: k, r2: r + t.lignes - 1, c2: k + t.colonnes - 1 }], (s, i, j) => styles.get((i - r) * MAX_COLS + j - k) ?? s);
    });
    if (t.fusions.length) c.changer({ fusions: [...c.f.fusions, ...t.fusions.map((z) => ({ r1: z.r1 + r, c1: z.c1 + k, r2: z.r2 + r, c2: z.c2 + k }))] });
    this.grille.choisir([{ r1: r, c1: k, r2: r + t.lignes - 1, c2: k + t.colonnes - 1 }], { r, c: k });
    this.rappels.changé();
  }

  /** Copie ou coupe depuis un bouton : le navigateur lance alors l'évènement habituel. */
  demander(quoi: 'copy' | 'cut'): void {
    this.grille.focaliser();
    document.execCommand(quoi);
  }
  /** Le bouton Coller : ce qui vient d'ailleurs, ou à défaut la dernière copie faite ici. */
  async demanderCollage(sansForme = false): Promise<void> {
    this.grille.focaliser();
    try {
      const [article] = await navigator.clipboard.read();
      const d = new DataTransfer();
      for (const type of article?.types ?? []) {
        const b = await article.getType(type);
        if (type.startsWith('image/')) d.items.add(new File([b], 'image.png', { type }));
        else d.setData(type, await b.text());
      }
      // La marque de nos copies ne passe pas par cette voie : on reconnaît la copie à son texte.
      if (this.copie && d.getData('text/plain').replace(/\r\n/g, '\n').trimEnd() === this.textePlein().trimEnd()) { this.coller(sansForme ? { quoi: 'valeurs' } : {}); return; }
      this.surCollage(new ClipboardEvent('paste', { clipboardData: d, cancelable: true }), sansForme);
    } catch {
      if (!this.coller(sansForme ? { quoi: 'valeurs' } : {})) this.rappels.prévenir('Colle avec Ctrl+V.');
    }
  }
  private textePlein(): string {
    const f = this.c.parNom(this.copie!.charge.feuille);
    return f ? enTabulations(this.c, this.copie!.charge.zone, f).replace(/\r\n/g, '\n') : '';
  }
  oublier(): void {
    this.copie = null;
    this.grille.copiée = null;
    this.grille.placerSélection();
  }
}
