import { test, type Page } from '@playwright/test';
import { emptySheet, type SheetDoc } from '../../src/formats/sheet/model';
import { packSheet } from '../../src/formats/sheet/tts';
import { corpsDeTexte, forme, type ShapeObject, type SlidesDoc } from '../../src/formats/slides/model';
import { documentVide, nouvelleDiapo } from '../../src/formats/slides/themes';
import { packSlides } from '../../src/formats/slides/ttp';
import { packTto } from '../../src/formats/tto';
import { sampleDoc } from '../formats/sample-doc';
import { installerFauxPont } from './fake-bridge';

// Ces captures illustrent le README. Elles ne se font que sur demande : CAPTURES=1 npm run test:ui
test.skip(!process.env.CAPTURES, 'captures seulement sur demande');

const FORMAT_EUROS = '#,##0.00 "€"';
const budget: SheetDoc = {
  ...emptySheet(),
  styles: [{}, { b: true, f: '#e9ebee' }, { b: true, f: '#e9ebee', a: 'right' }, { n: FORMAT_EUROS }, { b: true }, { b: true, n: FORMAT_EUROS, f: '#f4f5f7' }, { i: true, n: FORMAT_EUROS }],
  feuilles: [{
    nom: 'Budget',
    cellules: { A1: 'Produit', B1: 'Quantité', C1: 'Prix', D1: 'Total', A2: 'Stylos', B2: 120, C2: 1.5, D2: '=B2*C2', A3: 'Cahiers', B3: 45, C3: 3.2, D3: '=B3*C3', A4: 'Classeurs', B4: 18, C4: 7.9, D4: '=B4*C4', A5: 'Total', D5: '=SOMME(D2:D4)', A7: 'Marge (15 %)', D7: '=D5*0,15' },
    formats: { A1: 1, B1: 2, C1: 2, D1: 2, C2: 3, C3: 3, C4: 3, D2: 3, D3: 3, D4: 3, A5: 4, D5: 5, D7: 6 },
    colonnes: { '0': { l: 140 }, '3': { l: 130 } },
    objets: [{ id: 'g', r: 1, c: 5, dx: 0, dy: 0, l: 460, h: 280, graphique: { type: 'colonnes', titre: 'Total par produit', categories: 'Budget!A2:A4', series: [{ nom: '=Budget!D1', valeurs: 'Budget!D2:D4' }], legende: 'aucune' } }],
  }],
};

function présentation(): SlidesDoc {
  const doc = documentVide('simple');
  const ajouter = (genre: string, ...textes: string[]) => {
    const d = nouvelleDiapo(genre, doc);
    textes.forEach((t, i) => { (d.objects[i] as ShapeObject).text = corpsDeTexte(t); });
    doc.slides.push(d);
    return d;
  };
  ajouter('title', 'Bilan 2025', 'Assemblée générale');
  const résultats = ajouter('twoObj', 'Nos résultats', "Chiffre d'affaires : +12 %\nNouveaux clients : 340\nSatisfaction : 94 %");
  const { x, y, w, h, ph } = résultats.objects[2];
  résultats.objects[2] = { id: 'graphique', type: 'chart', x, y, w, h, ph, chart: { type: 'colonnes', catégories: ['2022', '2023', '2024', '2025'], séries: [{ nom: 'Clients', valeurs: [180, 230, 290, 340] }], légende: 'aucune', étiquettes: true, grille: true } };
  const étapes = ajouter('titleOnly', 'La suite');
  ['Printemps', 'Été', 'Automne'].forEach((nom, i) => { const f = forme('homePlate', 70 + i * 280, 210, 260, 100, nom); f.fill = `accent${i + 1}`; étapes.objects.push(f); });
  ajouter('secHead', 'Merci !', 'Des questions ?');
  return doc;
}

const ouvrir = async (page: Page, nom: string, octets: Uint8Array) => {
  await installerFauxPont(page, { init: { type: 'file', file: { path: `/docs/${nom}`, name: nom, bytes: Array.from(octets) } } });
  await page.goto('/');
};

for (const thème of ['light', 'dark'] as const) {
  test(`captures du thème ${thème}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: thème });
    await installerFauxPont(page, { recents: [{ path: '/docs/Bilan 2025.tto', name: 'Bilan 2025.tto' }, { path: '/docs/Budget.tts', name: 'Budget.tts' }, { path: '/docs/Assemblée.ttp', name: 'Assemblée.ttp' }] });
    await page.goto('/');
    await page.screenshot({ path: `docs/captures/accueil-${thème}.png` });

    await ouvrir(page, 'Bilan 2025.tto', packTto(sampleDoc));
    await page.locator('.ProseMirror h1').waitFor();
    await page.screenshot({ path: `docs/captures/editeur-${thème}.png` });

    await ouvrir(page, 'Budget.tts', packSheet(budget));
    await page.locator('.sg-cell').first().waitFor();
    await page.locator('.sg-cell[data-r="4"][data-c="3"]').click();
    await page.locator('.sg-cell[data-r="1"][data-c="1"]').click({ modifiers: ['Shift'] });
    await page.screenshot({ path: `docs/captures/tableur-${thème}.png` });

    await ouvrir(page, 'Assemblée.ttp', packSlides(présentation()));
    await page.locator('.stage-canvas .obj').first().waitFor();
    await page.locator('.thumb').nth(1).click();
    await page.locator('.stage-canvas .obj-chart').click();
    await page.screenshot({ path: `docs/captures/presentation-${thème}.png` });
  });
}
