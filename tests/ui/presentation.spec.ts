import { expect, test, type Page } from '@playwright/test';
import type { SlidesDoc } from '../../src/formats/slides/model';
import { documentVide, nouvelleDiapo } from '../../src/formats/slides/themes';
import { packSlides } from '../../src/formats/slides/ttp';
import { PNG_1PX } from '../formats/sample-doc';
import { envoyerMenu, installerFauxPont, journal, choisirDansListe, choisirCouleur, ongletDuRuban, cliquer } from './fake-bridge';

const objets = (page: Page) => page.locator('.stage-canvas .obj');
const objet = (page: Page, i: number) => objets(page).nth(i);

async function ouvrirPrésentation(page: Page, init: unknown = { type: 'new', app: 'slides' }) {
  await installerFauxPont(page, { init });
  await page.goto('/');
  await expect(page.locator('.stage-canvas')).toBeVisible();
}

const géométrie = (page: Page, i: number) => objet(page, i).evaluate((e) => ({ x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) }));

test.describe('présentations', () => {
  test('commence par une diapositive de titre et le dit dans la barre d\'état', async ({ page }) => {
    await ouvrirPrésentation(page);
    await expect(page.locator('.thumb')).toHaveCount(1);
    await expect(objets(page)).toHaveCount(2);
    await expect(objet(page, 0)).toHaveText('Titre de la présentation');
    await expect(page.locator('.status-count')).toHaveText('Diapositive 1 sur 1 · 2 objets');
    await expect.poll(async () => (await journal(page)).états.at(-1)).toMatchObject({ app: 'slides', name: 'Document sans titre', dirty: false });
  });

  test('sélectionne, déplace au clavier et à la souris, redimensionne, supprime', async ({ page }) => {
    await ouvrirPrésentation(page);
    await objet(page, 0).click();
    await expect(page.locator('.sel')).toBeVisible();
    const départ = await géométrie(page, 0);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    expect(await géométrie(page, 0)).toMatchObject({ x: départ.x + 1, y: départ.y + 10 });

    const boîte = (await objet(page, 0).boundingBox())!;
    await page.mouse.move(boîte.x + boîte.width / 2, boîte.y + boîte.height / 2);
    await page.mouse.down();
    await page.mouse.move(boîte.x + boîte.width / 2 + 60, boîte.y + boîte.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    const déplacé = await géométrie(page, 0);
    expect(déplacé.x).toBeGreaterThan(départ.x + 30);
    expect(déplacé.y).toBeGreaterThan(départ.y + 20);

    const poignée = (await page.locator('.handle-se').boundingBox())!;
    await page.mouse.move(poignée.x + poignée.width / 2, poignée.y + poignée.height / 2);
    await page.mouse.down();
    await page.mouse.move(poignée.x + 80, poignée.y + 40, { steps: 5 });
    await page.mouse.up();
    const agrandi = await géométrie(page, 0);
    expect(agrandi.w).toBeGreaterThan(déplacé.w + 40);
    expect(agrandi.h).toBeGreaterThan(déplacé.h + 15);

    await page.keyboard.press('Delete');
    await expect(objets(page)).toHaveCount(1);
    await expect(page.locator('.sel')).toBeHidden();
    await objet(page, 0).click();
    await page.mouse.click(5, 300); // un clic dans le vide désélectionne
  });

  test('modifie le texte sur place : double-clic, Entrée, Échap', async ({ page }) => {
    await ouvrirPrésentation(page);
    await objet(page, 0).dblclick();
    await expect(objet(page, 0).locator('.txt-corps')).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Mon nouveau titre');
    await page.keyboard.press('Escape');
    await expect(page.locator('.stage-canvas [contenteditable="true"]')).toHaveCount(0);
    await expect(objet(page, 0)).toHaveText('Mon nouveau titre');
    await expect(page.locator('.thumb .obj-text').first()).toHaveText('Mon nouveau titre');
    await expect.poll(async () => (await journal(page)).états.at(-1)?.dirty).toBe(true);
    await objet(page, 1).click();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('ligne un');
    await page.keyboard.press('Enter');
    await page.keyboard.type('ligne deux');
    await page.locator('.sl-panel').click({ position: { x: 100, y: 400 } }); // la perte de focus valide
    await expect(objet(page, 1)).toContainText('ligne un');
    await expect(objet(page, 1)).toContainText('ligne deux');
  });

  test('insère texte, rectangle, ellipse et met en forme', async ({ page }) => {
    await ouvrirPrésentation(page);
    await cliquer(page, '[data-action="slides:insert-rect"]');
    await cliquer(page, '[data-action="slides:insert-ellipse"]');
    await cliquer(page, '[data-action="slides:insert-text"]');
    await expect(objets(page)).toHaveCount(5);
    const texte = objet(page, 4).locator('.par span').first();
    await expect(texte).toHaveText('Texte');
    await cliquer(page, '[data-action="format:bold"]');
    await expect(texte).toHaveCSS('font-weight', '700');
    await cliquer(page, '[data-action="format:italic"]');
    await expect(texte).toHaveCSS('font-style', 'italic');
    await cliquer(page, '[data-action="format:underline"]');
    await expect(texte).toHaveCSS('text-decoration-line', 'underline');
    await cliquer(page, '[data-action="format:align-center"]');
    await expect(objet(page, 4).locator('.par')).toHaveCSS('text-align', 'center');
    await choisirDansListe(page, '.sl-size', '48');
    await expect(texte).toHaveCSS('font-size', '64px'); // 48 points
    await choisirCouleur(page, '.tb-text-color', '#e03131');
    await expect(texte).toHaveCSS('color', 'rgb(224, 49, 49)');

    await objet(page, 2).click({ position: { x: 25, y: 10 } }); // près du coin du rectangle : hors du texte, de l'ellipse et des poignées
    await choisirCouleur(page, '.tb-fill-color', '#2f9e44');
    await expect(objet(page, 2).locator('path').first()).toHaveCSS('fill', 'rgb(47, 158, 68)');
    await choisirCouleur(page, '.tb-stroke-color', '#000000');
    await expect(objet(page, 2).locator('path').nth(1)).toHaveCSS('stroke', 'rgb(0, 0, 0)');
    await expect(objet(page, 3).locator('path').first()).toHaveAttribute('d', /C/);

    await objet(page, 2).click({ position: { x: 25, y: 10 } });
    await cliquer(page, '[data-action="slides:bring-front"]');
    await expect(objet(page, 4).locator('path').first()).toHaveCSS('fill', 'rgb(47, 158, 68)');
    await cliquer(page, '[data-action="slides:duplicate-object"]');
    await expect(objets(page)).toHaveCount(6);
    await cliquer(page, '[data-action="slides:delete-object"]');
    await expect(objets(page)).toHaveCount(5);
  });

  test('gère les diapositives : ajouter, dupliquer, ordonner, supprimer, naviguer', async ({ page }) => {
    await ouvrirPrésentation(page);
    await cliquer(page, '[data-action="slides:new-slide"]');
    await expect(page.locator('.thumb')).toHaveCount(2);
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '1');
    await expect(objets(page)).toHaveCount(2);
    await expect(objet(page, 0)).toHaveText('Titre');
    await choisirDansListe(page, '.sl-layout', 'blank');
    await cliquer(page, '[data-action="slides:new-slide"]');
    await expect(objets(page)).toHaveCount(0);
    await expect(page.locator('.status-count')).toHaveText('Diapositive 3 sur 3 · 0 objet');
    await cliquer(page, '[data-action="slides:move-up"]');
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '1');
    await expect(page.locator('[data-action="slides:move-up"]').first()).toBeEnabled();
    await cliquer(page, '[data-action="slides:duplicate-slide"]');
    await expect(page.locator('.thumb')).toHaveCount(4);
    await page.locator('.thumb').first().click();
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '0');
    await expect(objet(page, 0)).toHaveText('Titre de la présentation');
    await page.locator('.stage').focus();
    await page.keyboard.press('PageDown');
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '1');
    await page.keyboard.press('PageUp');
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '0');
    await cliquer(page, '[data-action="slides:delete-slide"]');
    await expect(page.locator('.thumb')).toHaveCount(3);
    for (let i = 0; i < 3; i++) await cliquer(page, '[data-action="slides:delete-slide"]');
    await expect(page.locator('.thumb')).toHaveCount(1); // il reste toujours au moins une diapositive
    await expect(objets(page)).toHaveCount(0);
  });

  test('annule et rétablit', async ({ page }) => {
    await ouvrirPrésentation(page);
    await cliquer(page, '[data-action="slides:insert-rect"]');
    await expect(objets(page)).toHaveCount(3);
    await page.locator('.stage').focus();
    await page.keyboard.press('Control+z');
    await expect(objets(page)).toHaveCount(2);
    await page.keyboard.press('Control+y');
    await expect(objets(page)).toHaveCount(3);
    await cliquer(page, '[data-action="edit:undo"]');
    await expect(objets(page)).toHaveCount(2);
    await cliquer(page, '[data-action="slides:new-slide"]');
    await envoyerMenu(page, 'edit:undo');
    await expect(page.locator('.thumb')).toHaveCount(1);
  });

  test("change le fond de la diapositive", async ({ page }) => {
    await ouvrirPrésentation(page);
    await ongletDuRuban(page, 'conception');
    await choisirCouleur(page, '.tb-background', '#1971c2');
    await expect(page.locator('.stage-canvas')).toHaveCSS('background-color', 'rgb(25, 113, 194)');
    await expect(page.locator('.thumb .slide').first()).toHaveCSS('background-color', 'rgb(25, 113, 194)');
  });

  test('insère une image choisie sur le disque', async ({ page }) => {
    await ouvrirPrésentation(page);
    const [choix] = await Promise.all([page.waitForEvent('filechooser'), cliquer(page, '[data-action="slides:insert-image"]')]);
    await choix.setFiles({ name: 'point.png', mimeType: 'image/png', buffer: Buffer.from(PNG_1PX.split(',')[1], 'base64') });
    await expect(page.locator('.stage-canvas .obj-image img')).toHaveCount(1);
    await expect(page.locator('.stage-canvas .obj-image img')).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect(page.locator('.sel')).toBeVisible();
  });

  test('présente en plein écran : avancer, reculer, quitter', async ({ page }) => {
    await ouvrirPrésentation(page);
    await cliquer(page, '[data-action="slides:new-slide"]');
    await page.locator('.thumb').first().click();
    await cliquer(page, '[data-action="slides:present"]');
    await expect(page.locator('.present')).toBeVisible();
    await expect(page.locator('.present-count')).toHaveText('1 / 2');
    await expect(page.locator('.present .obj')).toHaveCount(2);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.present-count')).toHaveText('2 / 2');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.present-count')).toHaveText('1 / 2');
    await page.keyboard.press('End');
    await expect(page.locator('.present-count')).toHaveText('2 / 2');
    await page.keyboard.press('Escape');
    await expect(page.locator('.present')).toHaveCount(0);
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '1'); // on revient où l'on s'est arrêté
    await page.locator('.thumb').first().click();
    await envoyerMenu(page, 'slides:present');
    await page.locator('.present').click();
    await page.locator('.present').click();
    await expect(page.locator('.present')).toHaveCount(0); // avancer après la dernière diapositive ferme
  });

  test('enregistre en .ttp, exporte en PowerPoint et prépare le PDF', async ({ page }) => {
    await ouvrirPrésentation(page);
    await cliquer(page, '[data-action="slides:new-slide"]');
    await envoyerMenu(page, 'file:save');
    await envoyerMenu(page, 'file:export-pptx');
    await expect.poll(async () => (await journal(page)).enregistrements.length).toBe(2);
    const j = await journal(page);
    expect(j.enregistrements.find((e) => e.kind === 'ttp')).toMatchObject({ suggestedName: 'Document sans titre.ttp', signature: 'PK' });
    expect(j.enregistrements.find((e) => e.kind === 'pptx')?.signature).toBe('PK');
    await envoyerMenu(page, 'file:export-pdf');
    await expect.poll(async () => (await journal(page)).pdf).toEqual(['essai.pdf']); // le document a été enregistré sous « essai » par le faux pont
    await expect(page.locator('.print-slide')).toHaveCount(0); // le conteneur d'impression est vidé après l'export
  });

  test('ouvre une présentation .ttp avec ses images', async ({ page }) => {
    const doc: SlidesDoc = {
      ...documentVide(),
      slides: [
        { ...nouvelleDiapo('blank'), id: 's1', background: '#ffffff', objects: [{ id: 'i1', type: 'image', x: 10, y: 10, w: 100, h: 100, src: PNG_1PX, alt: 'un pixel' }] },
        nouvelleDiapo('content'),
      ],
    };
    await ouvrirPrésentation(page, { type: 'file', file: { path: '/d/Expo.ttp', name: 'Expo.ttp', bytes: Array.from(packSlides(doc)) } });
    await expect(page.locator('.thumb')).toHaveCount(2);
    await expect(page.locator('.stage-canvas .obj-image img')).toHaveAttribute('src', PNG_1PX);
    await expect.poll(async () => (await journal(page)).états.at(-1)).toMatchObject({ app: 'slides', name: 'Expo', dirty: false, path: '/d/Expo.ttp' });
  });

  test("un fichier PowerPoint ou invalide ramène à l'accueil avec un message clair", async ({ page }) => {
    await installerFauxPont(page, { init: { type: 'file', file: { path: '/d/x.ttp', name: 'x.ttp', bytes: [1, 2, 3] } } });
    await page.goto('/');
    await expect(page.locator('.home')).toBeVisible();
    await expect(page.locator('.toast-error')).toContainText("n'est pas une présentation Text to One valide");
  });

  test('ne déborde pas dans une fenêtre étroite', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 800 });
    await ouvrirPrésentation(page);
    const dépasse = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(dépasse).toBe(false);
    const dehors = await page.evaluate(() => [...document.querySelectorAll('.toolbar .tb-btn, .toolbar select')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length);
    expect(dehors).toBe(0);
    const scène = (await page.locator('.stage').boundingBox())!;
    const cadre = (await page.locator('.stage-frame').boundingBox())!;
    expect(cadre.x).toBeGreaterThanOrEqual(scène.x - 1);
    expect(cadre.x + cadre.width).toBeLessThanOrEqual(scène.x + scène.width + 1);
  });
});
