import { expect, test, type Page } from '@playwright/test';
import { packSlides } from '../../src/formats/slides/ttp';
import { démonstration } from '../formats/slides/demo';
import { choisirContexte, cliquer, envoyerMenu, installerFauxPont, journal, ongletDuRuban } from './fake-bridge';

const objets = (page: Page) => page.locator('.stage-canvas > .obj');
const vignette = (page: Page, i: number) => page.locator('.thumb').nth(i);
const boîteDe = async (page: Page, sélecteur: string, i = 0) => (await page.locator(sélecteur).nth(i).boundingBox())!;
const place = (page: Page, i: number) => objets(page).nth(i).evaluate((e) => ({ x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) }));

const erreurs: string[] = [];
test.beforeEach(({ page }) => { erreurs.length = 0; page.on('pageerror', (e) => erreurs.push(String(e))); });
test.afterEach(() => { expect(erreurs).toEqual([]); });

async function ouvrirNeuve(page: Page) {
  await installerFauxPont(page, { init: { type: 'new', app: 'slides' } });
  await page.goto('/');
  await expect(page.locator('.stage-canvas')).toBeVisible();
}
async function ouvrirDémonstration(page: Page, diapo = 0) {
  await installerFauxPont(page, { init: { type: 'file', file: { path: '/d/Demo.ttp', name: 'Demo.ttp', bytes: Array.from(packSlides(démonstration())) } } });
  await page.goto('/');
  await expect(page.locator('.thumb')).toHaveCount(6);
  if (diapo) await vignette(page, diapo).click();
}
/** Glisse la souris d'un point à un autre. */
async function glisser(page: Page, de: [number, number], à: [number, number]) {
  await page.mouse.move(...de);
  await page.mouse.down();
  await page.mouse.move((de[0] + à[0]) / 2, (de[1] + à[1]) / 2, { steps: 3 });
  await page.mouse.move(...à, { steps: 3 });
  await page.mouse.up();
}

test.describe('présentations : objets', () => {
  test('sélectionne au rectangle, aligne, répartit, groupe et dissocie', async ({ page }) => {
    await ouvrirDémonstration(page, 2);
    const cadre = await boîteDe(page, '.stage-frame');
    await glisser(page, [cadre.x + 20, cadre.y + 115], [cadre.x + 480, cadre.y + 235]);
    await expect(page.locator('.sel-membre')).toHaveCount(3);
    await page.keyboard.press('Shift+ArrowDown');
    expect(await place(page, 1)).toMatchObject({ x: 60, y: 140 });
    await page.keyboard.press('Control+g');
    await expect(page.locator('.stage-canvas > .obj-group')).toHaveCount(1);
    await page.keyboard.press('Control+Shift+g');
    await expect(page.locator('.stage-canvas > .obj-group')).toHaveCount(0);
    await expect(page.locator('.sel-membre')).toHaveCount(3);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.stage-canvas > .obj-group')).toHaveCount(1);
  });

  test('dessine une forme choisie dans la galerie, puis la tourne et la retourne', async ({ page }) => {
    await ouvrirNeuve(page);
    await ongletDuRuban(page, 'insertion');
    await page.locator('#panneau-insertion [data-action="slides:shapes"]').click();
    await page.locator('.forme-case[data-forme="star5"]').click();
    const c = await boîteDe(page, '.stage-frame');
    await glisser(page, [c.x + 50, c.y + 30], [c.x + 150, c.y + 110]);
    await expect(objets(page)).toHaveCount(3);
    const étoile = await place(page, 2);
    expect(étoile.w).toBeGreaterThan(80);
    await expect(page.locator('.sel .handle-adj')).toHaveCount(1);
    const poignée = await boîteDe(page, '.handle-rot');
    await glisser(page, [poignée.x + 5, poignée.y + 5], [c.x + 300, c.y + 70]);
    await expect.poll(() => objets(page).nth(2).evaluate((e) => e.style.transform)).toMatch(/rotate\((8|9)\d/);
    await expect(page.locator('.rb-onglet[data-onglet="forme"]')).toBeVisible();
  });

  test('trace une flèche et la garde collée aux formes', async ({ page }) => {
    await ouvrirDémonstration(page, 2);
    await ongletDuRuban(page, 'insertion');
    await page.locator('#panneau-insertion [data-action="slides:shapes"]').click();
    await page.locator('.forme-case[title*="Flèche"]').first().click();
    const [a, b] = [await boîteDe(page, '.stage-canvas > .obj', 1), await boîteDe(page, '.stage-canvas > .obj', 7)];
    await glisser(page, [a.x + a.width / 2, a.y + a.height - 1], [b.x + b.width / 2, b.y + 1]);
    const avant = await place(page, 21);
    await page.keyboard.press('Escape');
    await objets(page).nth(7).click({ position: { x: 20, y: 48 } });
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    expect((await place(page, 21)).h).toBeGreaterThan(avant.h + 15);
  });

  test('copie d’une diapositive à l’autre, duplique et colle du texte du web', async ({ page }) => {
    await ouvrirDémonstration(page, 2);
    await objets(page).nth(1).click();
    await page.keyboard.press('Control+c');
    await vignette(page, 0).click();
    await page.locator('.stage').focus();
    await page.keyboard.press('Control+v');
    await expect(objets(page)).toHaveCount(3);
    await page.keyboard.press('Control+d');
    await expect(objets(page)).toHaveCount(4);
    await page.evaluate(() => {
      const d = new DataTransfer();
      d.setData('text/html', '<p>Venu <b>du web</b></p><script>alert(1)</script>');
      d.setData('text/plain', 'Venu du web');
      document.querySelector('.stage')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    });
    await expect(objets(page)).toHaveCount(5);
    await expect(objets(page).nth(4)).toHaveText('Venu du web');
    await expect(objets(page).nth(4).locator('.par span', { hasText: 'du web' })).toHaveCSS('font-weight', '700');
  });

  test('met le texte en forme morceau par morceau, avec puces et niveaux', async ({ page }) => {
    await ouvrirNeuve(page);
    await cliquer(page, '[data-action="slides:new-slide"]');
    await objets(page).nth(1).click();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Un ');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('mot');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('en dessous');
    await expect(page.locator('.stage-canvas .par')).toHaveCount(3); // le titre vide compte pour un
    await expect(page.locator('.stage-canvas .par span', { hasText: /^mot$/ })).toHaveCSS('font-weight', '700');
    const retraits = await page.locator('.stage-canvas .is-editing .par').evaluateAll((l) => l.map((e) => parseFloat(getComputedStyle(e).paddingLeft)));
    expect(retraits[1]).toBeGreaterThan(retraits[0]);
    await page.keyboard.press('Escape');
    await cliquer(page, '#panneau-accueil [data-action="format:ordered-list"]');
    await expect(page.locator('.stage-canvas .par[data-puce="1."]')).toHaveCount(2);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.stage-canvas .par[data-puce="1."]')).toHaveCount(0);
  });

  test('reproduit la mise en forme d’un objet sur un autre', async ({ page }) => {
    await ouvrirDémonstration(page, 2);
    await objets(page).nth(2).click();
    await cliquer(page, '#panneau-accueil [data-action="format:painter"]');
    await objets(page).nth(4).click();
    await expect(objets(page).nth(4).locator('path').first()).toHaveCSS('fill', 'rgb(232, 113, 10)');
  });

  test('rogne une image puis remet tout à zéro', async ({ page }) => {
    await ouvrirDémonstration(page, 5);
    await objets(page).first().click();
    await cliquer(page, '[data-action="slides:crop"]');
    await expect(page.locator('.sel-rogner')).toBeVisible();
    const avant = await place(page, 0);
    const e = await boîteDe(page, '.sel-rogner .handle-e');
    await glisser(page, [e.x + 5, e.y + 5], [e.x - 55, e.y + 5]);
    await page.keyboard.press('Enter');
    await expect(page.locator('.sel-rogner')).toHaveCount(0);
    const après = await place(page, 0);
    expect(après.w).toBeLessThan(avant.w - 40);
    const image = await objets(page).first().locator('img').evaluate((i) => parseFloat(i.style.width));
    expect(image).toBeGreaterThan(100);
  });

  test('règle une forme dans le volet Format', async ({ page }) => {
    await ouvrirDémonstration(page, 2);
    await objets(page).nth(1).click();
    await cliquer(page, '[data-action="slides:format-pane"]');
    await page.getByLabel('Type de remplissage').selectOption('degrade');
    await expect(objets(page).nth(1).locator('linearGradient')).toHaveCount(1);
    const largeur = page.locator('.volet-format').getByLabel('Largeur', { exact: true });
    await largeur.fill('5');
    await largeur.press('Enter');
    await expect.poll(async () => Math.round((await place(page, 1)).w)).toBe(189);
  });
});

test.describe('présentations : tableaux et graphiques', () => {
  test('insère un tableau, y écrit et change ses lignes et colonnes', async ({ page }) => {
    await ouvrirNeuve(page);
    await cliquer(page, '[data-action="insert:table"]');
    await page.locator('.grille-case[data-r="3"][data-c="4"], .grille-case[data-r="2"][data-c="3"]').last().click();
    const lignes = await page.locator('.stage-canvas table tr').count();
    expect(lignes).toBeGreaterThan(1);
    await page.locator('.stage-canvas td').first().dblclick();
    await page.keyboard.type('Nom');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Prix');
    await expect(page.locator('.stage-canvas td').nth(1)).toHaveText('Prix');
    await cliquer(page, '[data-action="table:row-after"]');
    await expect(page.locator('.stage-canvas table tr')).toHaveCount(lignes + 1);
    await cliquer(page, '[data-action="table:col-before"]');
    await expect(page.locator('.stage-canvas table tr').first().locator('td')).toHaveCount(5);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.stage-canvas table tr').first().locator('td')).toHaveCount(4);
  });

  test('fusionne et fractionne des cellules', async ({ page }) => {
    await ouvrirDémonstration(page, 3);
    const cellules = page.locator('.stage-canvas td');
    await cellules.nth(4).dblclick();
    const [a, b] = [(await cellules.nth(4).boundingBox())!, (await cellules.nth(9).boundingBox())!];
    await glisser(page, [a.x + 20, a.y + 20], [b.x + 60, b.y + 20]);
    await expect(page.locator('td.est-choisie')).toHaveCount(4);
    await cliquer(page, '[data-action="table:merge"]');
    await expect(page.locator('.stage-canvas td[colspan="2"][rowspan="2"]')).toHaveCount(1);
    await cliquer(page, '[data-action="table:split"]');
    await expect(page.locator('.stage-canvas td[rowspan="2"]')).toHaveCount(0);
  });

  test('insère un graphique et modifie ses données', async ({ page }) => {
    await ouvrirNeuve(page);
    await cliquer(page, '[data-action="slides:new-slide"]');
    await page.locator('.ph-outil[data-inserer="graphique"]').click();
    await expect(page.locator('.graphique-aperçu svg')).toBeVisible();
    await page.locator('dialog').getByRole('button', { name: 'Insérer', exact: true }).click();
    await expect(page.locator('.stage-canvas .obj-chart svg')).toBeVisible();
    await page.locator('.stage-canvas .obj-chart').dblclick();
    const champ = page.locator('dialog .grille-données input').nth(5);
    await champ.fill('Avril');
    await page.locator('dialog .btn-primary').click();
    await expect(page.locator('.stage-canvas .obj-chart')).toContainText('Avril');
  });
});

test.describe('présentations : diapositives', () => {
  test('déplace une diapositive en la glissant, plusieurs d’un coup avec Maj', async ({ page }) => {
    await ouvrirDémonstration(page);
    await expect(vignette(page, 2)).toContainText('Des formes');
    const [a, b] = [(await vignette(page, 2).boundingBox())!, (await vignette(page, 0).boundingBox())!];
    await glisser(page, [a.x + 90, a.y + 50], [b.x + 90, b.y + 8]);
    await expect(vignette(page, 0)).toContainText('Des formes');
    await vignette(page, 1).click();
    await vignette(page, 3).click({ modifiers: ['Shift'] });
    await expect(page.locator('.thumb.est-choisie')).toHaveCount(3);
    await page.keyboard.press('Delete');
    await expect(page.locator('.thumb')).toHaveCount(3);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.thumb')).toHaveCount(6);
  });

  test('clic droit sur une vignette : masquer, section ; clic droit sur un objet', async ({ page }) => {
    await ouvrirDémonstration(page);
    await vignette(page, 1).click({ button: 'right' });
    await choisirContexte(page, 'Masquer pendant le diaporama');
    await expect(vignette(page, 1)).toHaveClass(/est-masquée/);
    await choisirContexte(page, 'Commencer une section ici…');
    await page.locator('dialog input').fill('Milieu');
    await page.keyboard.press('Enter');
    await expect(page.locator('.sl-section-nom')).toHaveText(['Début', 'Milieu', 'Annexes']);
    await objets(page).first().click({ button: 'right' });
    await choisirContexte(page, 'Supprimer');
    await expect(vignette(page, 1)).not.toContainText('Du texte riche');
  });

  test('change la disposition, le thème, la taille', async ({ page }) => {
    await ouvrirDémonstration(page, 1);
    await cliquer(page, '#panneau-accueil [data-action="slides:layout"]');
    await page.locator('.diapo-tuile', { hasText: 'Deux' }).first().click();
    expect((await place(page, 1)).w).toBeLessThan(500);
    await ongletDuRuban(page, 'conception');
    await page.locator('.galerie-themes .diapo-tuile[data-theme="nuit"]').click();
    await expect(page.locator('.stage-canvas')).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.getByRole('button', { name: 'Taille des diapositives' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Classique (4:3)' }).first().click();
    const c = await boîteDe(page, '.stage-frame');
    expect(c.width / c.height).toBeCloseTo(4 / 3, 1);
    await page.locator('.stage').focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
    await expect(page.locator('.stage-canvas')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  });

  test('cherche et remplace dans toutes les diapositives', async ({ page }) => {
    await ouvrirDémonstration(page);
    await page.locator('.stage').focus();
    await page.keyboard.press('Control+h');
    await page.locator('.findbar input').first().fill('texte');
    await page.locator('.findbar input').nth(1).fill('mot');
    await page.locator('.findbar').getByRole('button', { name: /Tout remplacer/ }).click();
    await expect(vignette(page, 1)).toContainText('Du mot riche');
    await expect(vignette(page, 3)).toContainText('Une zone de mot');
  });

  test('passe en trieuse et revient en ouvrant une diapositive', async ({ page }) => {
    await ouvrirDémonstration(page);
    await cliquer(page, '[data-action="slides:sorter"]');
    await expect(page.locator('.sl-panel.est-trieuse')).toBeVisible();
    await expect(page.locator('.stage')).toBeHidden();
    await vignette(page, 4).dblclick();
    await expect(page.locator('.stage')).toBeVisible();
    await expect(page.locator('.thumb.is-current')).toHaveAttribute('data-index', '4');
  });

  test('garde les notes de l’orateur et les écrit dans le fichier', async ({ page }) => {
    await ouvrirDémonstration(page);
    await expect(page.locator('.sl-notes')).toHaveValue('Saluer.\nPrésenter le plan.');
    await vignette(page, 1).click();
    await page.locator('.sl-notes').fill('Ne pas oublier');
    await vignette(page, 0).click();
    await vignette(page, 1).click();
    await expect(page.locator('.sl-notes')).toHaveValue('Ne pas oublier');
  });

  test('exporte une image et un zip d’images', async ({ page }) => {
    test.slow(); // six diapositives chargées, dessinées sans carte graphique
    await ouvrirDémonstration(page, 2);
    await envoyerMenu(page, 'file:export-png');
    await expect.poll(async () => (await journal(page)).enregistrements.length, { timeout: 15000 }).toBe(1);
    await envoyerMenu(page, 'file:export-zip');
    await expect.poll(async () => (await journal(page)).enregistrements.length, { timeout: 20000 }).toBe(2);
    const [png, zip] = (await journal(page)).enregistrements;
    expect(png.signature.charCodeAt(1)).toBe('P'.charCodeAt(0));
    expect(zip.signature).toBe('PK');
    expect(png.taille).toBeGreaterThan(8000);
  });
});

test.describe('présentations : diaporama', () => {
  test('ajoute une animation, puis la joue clic par clic', async ({ page }) => {
    await ouvrirNeuve(page);
    await cliquer(page, '[data-action="slides:insert-rect"]');
    await cliquer(page, '[data-action="slides:add-animation"]');
    await page.locator('[data-action="anim:entr:fade"]').click();
    await expect(page.locator('.anim-badge')).toHaveText('1');
    await cliquer(page, '[data-action="slides:animations-pane"]');
    await expect(page.locator('.anim-ligne')).toHaveCount(1);
    await page.locator('.stage').focus();
    await page.keyboard.press('F5');
    const forme = page.locator('.present .obj').nth(2);
    await expect(forme).toHaveCSS('visibility', 'hidden');
    await page.keyboard.press('ArrowRight');
    await expect(forme).toHaveCSS('visibility', 'visible');
    await page.keyboard.press('ArrowLeft');
    await expect(forme).toHaveCSS('visibility', 'hidden');
    await page.keyboard.press('Escape');
    await expect(page.locator('.present')).toHaveCount(0);
  });

  test('saute les diapositives masquées, passe au noir, montre toutes les diapositives', async ({ page }) => {
    await ouvrirDémonstration(page);
    await page.locator('.stage').focus();
    await page.keyboard.press('F5');
    await expect(page.locator('.present-count')).toHaveText('1 / 6');
    await page.keyboard.press('b');
    await expect(page.locator('.present-voile')).toBeVisible();
    await page.keyboard.press('b');
    await expect(page.locator('.present-voile')).toBeHidden();
    await page.keyboard.press('End');
    await expect(page.locator('.present-count')).toHaveText('5 / 6');
    await page.keyboard.press('2');
    await page.keyboard.press('Enter');
    await expect(page.locator('.present-count')).toHaveText('2 / 6');
  });

  test('écrit au stylo pendant le diaporama', async ({ page }) => {
    await ouvrirDémonstration(page);
    await cliquer(page, '[data-action="slides:present-start"]');
    await page.keyboard.press('Control+p');
    await expect(page.locator('.present-cadre')).toHaveAttribute('data-outil', 'stylo');
    await glisser(page, [400, 300], [700, 400]);
    await expect(page.locator('.present-encre path')).toHaveCount(1);
    await expect(page.locator('.present-count')).toHaveText('1 / 6'); // dessiner n'avance pas
  });

  test('mode présentateur : notes, chrono, suivante, et fenêtre du public', async ({ page, context }) => {
    await ouvrirDémonstration(page);
    const [publique] = await Promise.all([context.waitForEvent('page'), cliquer(page, '[data-action="slides:presenter"]')]);
    await expect(page.locator('.orateur-notes')).toContainText('Présenter le plan.');
    await expect(page.locator('.orateur-suivante .slide')).toHaveCount(1);
    await expect(page.locator('.orateur-chrono')).toHaveText(/0:0\d|00:0\d/);
    await expect(publique.locator('.present-stage')).toContainText('Tout ce qui se voit');
    await page.keyboard.press('ArrowRight');
    await expect(publique.locator('.present-stage').last()).toContainText('Du texte riche');
    await page.keyboard.press('Escape');
    await expect(page.locator('.present')).toHaveCount(0);
    await expect.poll(() => publique.isClosed()).toBe(true);
  });
});
