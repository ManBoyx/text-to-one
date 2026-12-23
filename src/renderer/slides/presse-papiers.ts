import { cloner, corpsDeTexte, estVideTexte, nouvelId, renommer, sansVide, tableau, texteDe, tousLesTextes, zoneDeTexte, type ImageObject, type Paragraph, type ShapeObject, type Slide, type SlideObject } from '../../formats/slides/model';
import { détacher, dispositionDe, trouverDisposition } from '../../formats/slides/themes';
import { diapositive, nettoyerObjet } from '../../formats/slides/ttp';
import type { Atelier } from './atelier';
import { htmlEnParagraphes, htmlEnTableau } from './coller';
import { adresseComplète } from './fenetres';
import { fichiersImage, lireImage, tailleNaturelle } from './images';
import { englobante } from './reperes';

const TYPE = 'application/x-text-to-one-diapos';
const échapper = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface Charge { objets?: SlideObject[]; diapos?: (Slide & { genre?: string })[]; origine?: string }

export interface PressePapiers {
  copier(): void;
  couper(): void;
  coller(): Promise<void>;
  poserImages(fichiers: File[], point?: { x: number; y: number }): Promise<void>;
  dispose(): void;
}

/** Pose une image au centre (ou au point donné), réduite pour tenir ; elle remplit un emplacement vide s'il y en a un. */
export async function poserImage(a: Atelier, src: string, place: ShapeObject | null, point?: { x: number; y: number }): Promise<void> {
  const { w, h } = await tailleNaturelle(src);
  const { width, height } = a.doc;
  if (place) {
    const k = Math.max(place.w / w, place.h / h);
    const image: ImageObject = { id: nouvelId(), type: 'image', src, x: place.x, y: place.y, w: place.w, h: place.h, alt: '', ph: place.ph };
    // Un emplacement d'image est rempli et l'image rognée ; un emplacement de contenu garde l'image entière.
    if (place.ph?.type === 'pic') { const [cx, cy] = [(1 - place.w / (w * k)) / 2, (1 - place.h / (h * k)) / 2]; if (cx > 0.001 || cy > 0.001) image.crop = [cx, cy, cx, cy]; } else {
      const m = Math.min(place.w / w, place.h / h);
      Object.assign(image, { w: w * m, h: h * m, x: place.x + (place.w - w * m) / 2, y: place.y + (place.h - h * m) / 2 });
    }
    remplacer(a, place, image);
    return;
  }
  const k = Math.min(1, (width * 0.62) / w, (height * 0.72) / h);
  const [l, e] = [Math.round(w * k), Math.round(h * k)];
  a.scène.ajouter({ id: nouvelId(), type: 'image', x: Math.round(point ? point.x - l / 2 : (width - l) / 2), y: Math.round(point ? point.y - e / 2 : (height - e) / 2), w: l, h: e, src, alt: '' });
}
/** Met un objet à la place d'un emplacement vide. */
export function remplacer(a: Atelier, place: ShapeObject, objet: SlideObject): void {
  a.scène.terminerSaisie();
  a.changer(() => { const l = a.diapo.objects; const i = l.indexOf(place); if (i >= 0) l[i] = objet; else l.push(objet); });
  a.scène.sélectionner(objet.id);
  a.scène.element.focus({ preventScroll: true });
}

export function brancherPressePapiers(a: Atelier, dansVignettes: () => boolean, supprimerDiapos: () => void): PressePapiers {
  /** La dernière copie, pour le bouton « Coller » quand le système ne laisse pas lire le presse-papiers. */
  let dernière: { charge: string | null; html: string; texte: string } | null = null;
  let collages = 0;

  const préparer = (): typeof dernière => {
    if (dansVignettes()) {
      const diapos = a.choisies().map((i) => ({ ...a.doc.slides[i], genre: dispositionDe(a.doc, a.doc.slides[i].layout)?.kind }));
      const texte = diapos.map((d) => [...tousLesTextes(d.objects)].map((t) => texteDe(t.corps)).filter(Boolean).join('\n')).join('\n\n');
      return { charge: JSON.stringify({ diapos } satisfies Charge), html: '', texte };
    }
    const s = a.scène.sélection();
    if (!s.length) return null;
    const p = a.scène.cellules;
    if (s.length === 1 && s[0].type === 'table' && p) {
      const rangs = s[0].rows.slice(p.r0, p.r1 + 1).map((r) => r.cells.slice(p.c0, p.c1 + 1).map((c) => texteDe(c.text)));
      return { charge: null, texte: rangs.map((r) => r.map((c) => c.replace(/\n/g, ' ')).join('\t')).join('\n'), html: `<table>${rangs.map((r) => `<tr>${r.map((c) => `<td>${échapper(c)}</td>`).join('')}</tr>`).join('')}</table>` };
    }
    // Les objets sont copiés à leur place réelle, avec la mise en forme que leur donnait la disposition.
    const l = dispositionDe(a.doc, a.diapo.layout);
    const objets = s.map((o) => { const c = structuredClone(o); const pose = a.scène.pose(o); Object.assign(c, { x: pose.x, y: pose.y, w: pose.w, h: pose.h }); détacher(l, c); return c; });
    const texte = [...tousLesTextes(objets)].map((t) => texteDe(t.corps)).filter(Boolean).join('\n');
    return { charge: JSON.stringify({ objets, origine: a.diapo.id } satisfies Charge), html: '', texte };
  };

  const collerCharge = (json: string): boolean => {
    let c: Charge;
    try { c = JSON.parse(json) as Charge; } catch { return false; }
    if (Array.isArray(c.diapos) && c.diapos.length) {
      const ids = new Set(a.doc.layouts.map((l) => l.id));
      const neuves = c.diapos.slice(0, 500).map((d) => { const layout = d.layout && ids.has(d.layout) ? d.layout : trouverDisposition(a.doc, d.genre ?? 'blank')?.id; return cloner(diapositive({ ...d, layout }, ids)); });
      const après = Math.max(...a.choisies()) + 1;
      a.changer(() => a.doc.slides.splice(après, 0, ...neuves), 'tout');
      a.choisir(neuves.map((_, i) => après + i), après);
      return true;
    }
    if (!Array.isArray(c.objets)) return false;
    const objets = c.objets.slice(0, 1000).map((o) => nettoyerObjet(o)).filter((o): o is SlideObject => !!o);
    if (!objets.length) return false;
    renommer(objets);
    // Sur la même diapositive, chaque collage se décale un peu ; ailleurs, l'objet garde sa place.
    const pas = c.origine === a.diapo.id ? 18 * ++collages : 0;
    for (const o of objets) { o.x += pas; o.y += pas; }
    const b = englobante(objets);
    if (b.x > a.doc.width - 10 || b.y > a.doc.height - 10 || b.x + b.w < 10 || b.y + b.h < 10) for (const o of objets) { o.x += (a.doc.width - b.w) / 2 - b.x; o.y += (a.doc.height - b.h) / 2 - b.y; }
    a.scène.ajouter(...objets);
    return true;
  };

  const collerTexte = (html: string, texte: string): boolean => {
    const cellules = html ? htmlEnTableau(html) : null;
    if (cellules) {
      const [r, c] = [cellules.length, cellules[0].length];
      const [w, h] = [Math.min(a.doc.width * 0.85, c * 150), Math.min(a.doc.height * 0.7, r * 34)];
      const t = tableau(r, c, (a.doc.width - w) / 2, (a.doc.height - h) / 2, w, h);
      cellules.forEach((l, i) => l.forEach((v, j) => { t.rows[i].cells[j].text = corpsDeTexte(v, r > 8 ? { size: 12 } : {}); }));
      a.scène.ajouter(t);
      return true;
    }
    const paragraphes: Paragraph[] = html ? htmlEnParagraphes(html) : texte.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => ({ runs: l ? [{ text: l }] : [] }));
    if (!paragraphes.some((p) => p.runs.length)) return false;
    const adresse = paragraphes.length === 1 && paragraphes[0].runs.length === 1 && /^https?:/.test(texte.trim()) ? adresseComplète(texte) : undefined;
    if (adresse) paragraphes[0].runs[0].link = adresse;
    // Un emplacement vide choisi reçoit le texte ; sinon une zone neuve.
    const o = a.scène.objetSélectionné();
    if (o?.type === 'shape' && estVideTexte(o.text) && o.text) { a.scène.modifier((x) => { if (x.type === 'shape' && x.text) x.text.paragraphs = paragraphes.map((p) => sansVide(p)); }, true); return true; }
    const large = Math.min(a.doc.width * 0.7, Math.max(160, ...paragraphes.map((p) => p.runs.reduce((n, r) => n + r.text.length, 0) * 10)));
    const z = zoneDeTexte((a.doc.width - large) / 2, a.doc.height * 0.3, large, 40);
    z.text = { ...z.text, paragraphs: paragraphes };
    a.scène.ajouter(z);
    return true;
  };

  const poserImages = async (fichiers: File[], point?: { x: number; y: number }): Promise<void> => {
    let n = 0;
    for (const f of fichiersImage(fichiers)) {
      const src = await lireImage(f, a.notifier);
      if (src) await poserImage(a, src, point || n ? null : a.scène.placeVide(/^(pic|obj)$/), point && { x: point.x + 16 * n, y: point.y + 16 * n });
      n++;
    }
  };

  /** Un champ, le texte en cours de saisie et les fenêtres gèrent eux-mêmes leur presse-papiers. */
  const ailleurs = (e: Event): boolean => !a.scène.element.isConnected || !!document.querySelector('dialog[open], .present, .coulisses') || !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
  const surCopie = (e: ClipboardEvent): void => {
    if (ailleurs(e)) return;
    const c = préparer();
    if (!c || !e.clipboardData) return;
    e.preventDefault();
    dernière = c;
    collages = 0;
    if (c.charge) e.clipboardData.setData(TYPE, c.charge);
    if (c.html) e.clipboardData.setData('text/html', c.html);
    e.clipboardData.setData('text/plain', c.texte);
    if (e.type !== 'cut') return;
    if (dansVignettes()) supprimerDiapos(); else { if (c.charge) { collages = -1; } a.scène.supprimer(); }
  };
  const surCollage = (e: ClipboardEvent): void => {
    if (ailleurs(e) || !e.clipboardData) return;
    const d = e.clipboardData;
    const [charge, html, texte] = [d.getData(TYPE), d.getData('text/html'), d.getData('text/plain')];
    const fichiers = fichiersImage(d.files);
    e.preventDefault();
    if (charge && collerCharge(charge)) return;
    if (fichiers.length && (!texte.trim() || /^https?:\S+$/.test(texte.trim()))) return void poserImages(fichiers);
    if (html || texte) collerTexte(html, texte);
  };
  document.addEventListener('copy', surCopie);
  document.addEventListener('cut', surCopie);
  document.addEventListener('paste', surCollage);

  const commande = (nom: 'copy' | 'cut'): void => {
    // execCommand passe par l'évènement ci-dessus et remplit le vrai presse-papiers.
    if (!dansVignettes() && !a.scène.enSaisie) a.scène.element.focus({ preventScroll: true });
    document.execCommand(nom);
  };
  return {
    copier: () => commande('copy'),
    couper: () => commande('cut'),
    async coller() {
      const texte = await navigator.clipboard?.readText?.().catch(() => null) ?? null;
      if (a.scène.éditeur) { const t = texte ?? dernière?.texte; if (t) a.scène.éditeur.écrire(t); return; }
      if (dernière && (texte === null || texte.replace(/\r/g, '') === dernière.texte)) { if (dernière.charge && collerCharge(dernière.charge)) return; collerTexte(dernière.html, dernière.texte); return; }
      if (texte) collerTexte('', texte);
      else a.notifier({ kind: 'info', text: 'Le presse-papiers est vide. Pour une image, utilise Ctrl+V.' });
    },
    poserImages,
    dispose() {
      document.removeEventListener('copy', surCopie);
      document.removeEventListener('cut', surCopie);
      document.removeEventListener('paste', surCollage);
    },
  };
}
