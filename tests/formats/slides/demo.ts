import { celluleVide, corpsDeTexte, forme, ligne, tableau, zoneDeTexte, type ImageObject, type ShapeObject, type SlidesDoc } from '../../../src/formats/slides/model';
import { documentVide, nouvelleDiapo, écrirePied } from '../../../src/formats/slides/themes';

/** Un damier de 4 × 2 pixels : assez pour voir un rognage, un retournement ou un réglage. */
export const DAMIER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAGklEQVR4nGN4YGj4/4q1ZOEh/XkuDBAKIgQAk2MLW62HWKYAAAAASUVORK5CYII=';

const écrire = (o: unknown, texte: string): void => { (o as ShapeObject).text = corpsDeTexte(texte); };

/** Une présentation qui se sert de tout ce que le modèle sait garder. */
export function démonstration(thème = 'simple'): SlidesDoc {
  const doc = documentVide(thème);
  const d = (genre: string) => { const x = nouvelleDiapo(genre, doc); doc.slides.push(x); return x; };

  const s1 = d('title');
  écrire(s1.objects[0], 'Tout ce qui se voit');
  écrire(s1.objects[1], 'Une présentation d’essai');
  s1.notes = 'Saluer.\nPrésenter le plan.';
  s1.transition = { type: 'fade', duration: 700 };
  s1.section = 'Début';

  const s2 = d('obj');
  écrire(s2.objects[0], 'Du texte riche');
  (s2.objects[1] as ShapeObject).text = {
    paragraphs: [
      { runs: [{ text: 'Du ' }, { text: 'gras', bold: true }, { text: ', de l’' }, { text: 'italique', italic: true }, { text: ', du ' }, { text: 'souligné', underline: true }, { text: ', du ' }, { text: 'barré', strike: true }, { text: ' et du ' }, { text: 'surligné', highlight: '#ffe066' }] },
      { level: 1, runs: [{ text: 'Deuxième niveau, en ' }, { text: 'couleur du thème', color: 'accent2' }] },
      { level: 2, runs: [{ text: 'Troisième niveau : H' }, { text: '2', script: 'sub' }, { text: 'O et x' }, { text: '2', script: 'super' }] },
      { bullet: { num: 'arabicPeriod' }, runs: [{ text: 'Un numéro' }] },
      { bullet: { num: 'arabicPeriod' }, runs: [{ text: 'Un autre, avec un ' }, { text: 'lien', link: 'https://exemple.fr/page' }] },
      { bullet: null, margin: 0, indent: 0, align: 'right', runs: [{ text: 'À droite, sans puce, en Georgia', font: 'Georgia', size: 16 }] },
      { bullet: null, margin: 0, indent: 0, line: 1.5, before: 6, runs: [{ text: 'petites capitales', caps: 'small' }, { text: ' et ' }, { text: 'majuscules espacées', caps: 'all', spacing: 2, size: 14 }] },
    ],
  };
  s2.transition = { type: 'push', dir: 'l', duration: 500 };

  const s3 = d('titleOnly');
  écrire(s3.objects[0], 'Des formes');
  const noms = ['roundRect', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star5', 'rightArrow', 'wedgeRoundRectCallout', 'cloud', 'heart', 'chevron', 'can'];
  noms.forEach((n, i) => { const f = forme(n, 60 + (i % 6) * 143, 130 + Math.floor(i / 6) * 120, 120, 96, i < 2 ? 'Texte' : ''); f.fill = `accent${(i % 6) + 1}`; s3.objects.push(f); });
  const dégradé = forme('roundRect', 60, 380, 180, 100, 'Dégradé');
  dégradé.fill = { type: 'gradient', angle: 90, stops: [{ pos: 0, color: 'accent1' }, { pos: 100, color: 'accent4' }] };
  const ombre = forme('rect', 270, 380, 150, 100, 'Ombre');
  ombre.fill = 'bg1';
  ombre.stroke = { color: 'tx1', width: 2, dash: 'dash' };
  ombre.text!.levels = [{ align: 'center', color: 'tx1' }];
  ombre.shadow = { color: '#000000/40', blur: 8, distance: 6, angle: 45 };
  const tourné = forme('rightArrow', 460, 385, 150, 90, 'Tourné');
  tourné.rot = 30;
  const transparent = forme('ellipse', 640, 380, 110, 100);
  transparent.fill = '#e03131/45';
  s3.objects.push(dégradé, ombre, tourné, transparent, ligne('line', 770, 390, 120, 0, { tail: { type: 'triangle' } }), ligne('bentConnector3', 770, 410, 120, 60, { head: { type: 'oval' }, tail: { type: 'arrow' } }));

  const s4 = d('obj');
  écrire(s4.objects[0], 'Un tableau');
  const t = { ...tableau(4, 4, 58, 130, 844, 200), ph: s4.objects[1].ph };
  ['Produit', 'Avril', 'Mai', 'Total', 'Stylos', '120', '135', '255', 'Cahiers', '45', '61', '106', 'Fusionnée sur deux colonnes', '', 'Fond', 'Bord'].forEach((x, i) => { t.rows[Math.floor(i / 4)].cells[i % 4] = { ...t.rows[Math.floor(i / 4)].cells[i % 4], text: corpsDeTexte(x) }; });
  t.rows[3].cells[0].colspan = 2;
  t.rows[3].cells[1] = { ...celluleVide(), merged: true };
  t.rows[3].cells[2].fill = '#ffe066';
  t.rows[3].cells[3].borders = { b: { color: '#e03131', width: 3 }, t: { color: '#e03131', width: 3 }, l: { color: '#e03131', width: 3 }, r: { color: '#e03131', width: 3 } };
  s4.objects[1] = t;
  s4.objects.push(zoneDeTexte(58, 380, 500, 40, 'Une zone de texte, sous le tableau', { size: 16, italic: true, color: 'tx2' }));

  const s5 = d('twoObj');
  écrire(s5.objects[0], 'Des graphiques');
  const boîte = (i: number) => { const { x, y, w, h, ph } = s5.objects[i]; return { x, y, w, h, ph }; };
  s5.objects[1] = { id: 'g1', type: 'chart', ...boîte(1), chart: { type: 'colonnes', catégories: ['Janvier', 'Février', 'Mars'], séries: [{ nom: 'Ventes', valeurs: [12, 19, 15] }, { nom: 'Retours', valeurs: [2, 3, 1] }], légende: 'bas', grille: true, étiquettes: true } };
  s5.objects[2] = { id: 'g2', type: 'chart', ...boîte(2), chart: { type: 'secteurs', titre: 'Répartition', catégories: ['Nord', 'Sud', 'Est'], séries: [{ nom: 'Part', valeurs: [50, 30, 20] }], légende: 'droite' } };

  const s6 = d('blank');
  s6.background = 'accent1:-50';
  const image = (x: number, plus: Partial<ImageObject> = {}): ImageObject => ({ id: `im${x}`, type: 'image', x, y: 60, w: 200, h: 100, src: DAMIER, alt: 'damier', ...plus });
  s6.objects.push(image(60), image(300, { crop: [0.25, 0, 0.25, 0] }), image(540, { shape: 'ellipse', stroke: { color: 'bg1', width: 3 } }), image(780, { w: 120, opacity: 0.4, flipH: true }));
  const groupe = { id: 'gr', type: 'group' as const, x: 100, y: 230, w: 300, h: 160, rot: 10, children: [forme('rect', 0, 0, 140, 160, 'A'), forme('ellipse', 160, 20, 140, 120, 'B')] };
  s6.objects.push(groupe, zoneDeTexte(480, 230, 400, 200, 'Texte centré au milieu\net sur deux lignes', { size: 28, bold: true, align: 'center', color: 'bg1' }, { anchor: 'middle' }));
  s6.anims = [{ id: 'a1', target: 'im60', kind: 'entr', effect: 'fade', trigger: 'click', duration: 500 }, { id: 'a2', target: 'gr', kind: 'entr', effect: 'fly', dir: 'd', trigger: 'after', duration: 600, delay: 100 }, { id: 'a3', target: 'im300', kind: 'exit', effect: 'zoom', trigger: 'click', duration: 400 }];
  s6.hidden = true;
  s6.section = 'Annexes';
  écrirePied(doc, doc.slides, { date: 'aucune', numéro: true, texte: 'Pied de page', sansTitre: true });
  return doc;
}
