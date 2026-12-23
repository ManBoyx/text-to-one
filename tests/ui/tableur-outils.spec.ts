import { expect, test, type Page } from '@playwright/test';
import { emptySheet, type SheetDoc } from '../../src/formats/sheet/model';
import { packSheet, unpackSheet } from '../../src/formats/sheet/tts';
import { choisirContexte, cliquer, envoyerMenu, installerFauxPont, journal, ongletDuRuban } from './fake-bridge';

const cellule = (page: Page, r: number, c: number) => page.locator(`.sg-cell[data-r="${r}"][data-c="${c}"]`);
const colonne = async (page: Page, c: number, de: number, à: number) => Promise.all(Array.from({ length: à - de + 1 }, (_, i) => cellule(page, de + i, c).innerText()));

/** Un petit tableau de ventes : de quoi trier, filtrer, résumer et dessiner. */
const VENTES = [['Mois', 'Ville', 'Ventes'], ['Janvier', 'Lyon', 120], ['Janvier', 'Paris', 200], ['Février', 'Lyon', 90], ['Février', 'Paris', 260]] as const;
const ventes = (plus: Partial<SheetDoc['feuilles'][number]> = {}): SheetDoc => ({
  ...emptySheet(), feuilles: [{ nom: 'Ventes', cellules: Object.fromEntries(VENTES.flatMap((l, r) => l.map((v, c) => [`${'ABC'[c]}${r + 1}`, v]))), ...plus }],
});

async function ouvrir(page: Page, doc: SheetDoc = emptySheet()) {
  await installerFauxPont(page, { init: { type: 'file', file: { path: '/d/Essai.tts', name: 'Essai.tts', bytes: Array.from(packSheet(doc)) } } });
  await page.goto('/');
  await expect(page.locator('.sg')).toBeVisible();
}
async function saisir(page: Page, r: number, c: number, ...valeurs: string[]) {
  await cellule(page, r, c).click();
  for (const v of valeurs) { await page.keyboard.type(v); await page.keyboard.press('Enter'); }
}
const choisir = async (page: Page, r1: number, c1: number, r2: number, c2: number) => { await cellule(page, r1, c1).click(); await cellule(page, r2, c2).click({ modifiers: ['Shift'] }); };

test.describe('tableur : feuilles', () => {
  test('ajoute, renomme, change et supprime une feuille ; les formules suivent le nom', async ({ page }) => {
    await ouvrir(page, ventes());
    await cliquer(page, '[data-action="sheet:add"]');
    await expect(page.locator('.sh-feuille')).toHaveCount(2);
    await saisir(page, 0, 0, '=SOMME(Ventes!C2:C5)');
    await expect(cellule(page, 0, 0)).toHaveText('670');
    await page.locator('.sh-feuille', { hasText: 'Ventes' }).dblclick();
    await page.locator('.sh-feuille-nom').fill('Chiffres 2026');
    await page.keyboard.press('Enter');
    await page.locator('.sh-feuille').last().click();
    await cellule(page, 0, 0).click();
    await expect(page.locator('.sh-input')).toHaveValue("=SOMME('Chiffres 2026'!C2:C5)");
    await page.locator('.sh-feuille').last().click({ button: 'right' });
    await choisirContexte(page, 'Supprimer');
    await page.locator('dialog button', { hasText: 'Supprimer' }).click();
    await expect(page.locator('.sh-feuille')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.sh-feuille')).toHaveCount(2);
  });

  test('écrit une formule en cliquant les cellules d’une autre feuille', async ({ page }) => {
    await ouvrir(page, { ...ventes(), feuilles: [ventes().feuilles[0], { nom: 'Bilan', cellules: {} }], active: 1 });
    await cellule(page, 0, 0).click();
    await page.keyboard.type('=');
    await page.locator('.sh-feuille').first().click();
    await cellule(page, 1, 2).click();
    await page.keyboard.type('+1');
    await page.keyboard.press('Enter');
    await expect(page.locator('.sh-feuille[aria-selected="true"]')).toHaveText('Bilan');
    await expect(cellule(page, 0, 0)).toHaveText('121');
  });
});

test.describe('tableur : données', () => {
  test('trie, avec la ligne de titres à sa place, puis annule', async ({ page }) => {
    await ouvrir(page, ventes());
    await cellule(page, 2, 2).click();
    await cliquer(page, '[data-action="sheet:sort-asc"]');
    expect(await colonne(page, 2, 0, 4)).toEqual(['Ventes', '90', '120', '200', '260']);
    expect(await colonne(page, 1, 0, 4)).toEqual(['Ville', 'Lyon', 'Lyon', 'Paris', 'Paris']);
    await cliquer(page, '[data-action="sheet:sort-desc"]');
    expect(await colonne(page, 2, 0, 4)).toEqual(['Ventes', '260', '200', '120', '90']);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect(await colonne(page, 2, 0, 4)).toEqual(['Ventes', '120', '200', '90', '260']);
  });

  test('filtre une colonne et retrouve toutes les lignes', async ({ page }) => {
    await ouvrir(page, ventes());
    await cellule(page, 1, 1).click();
    await page.keyboard.press('Control+Shift+L');
    await cellule(page, 0, 1).locator('.sg-filtre').click();
    await page.locator('.filtre-valeur', { hasText: 'Paris' }).click();
    await page.locator('.filtre-actions button', { hasText: 'Filtrer' }).click();
    await expect(cellule(page, 2, 0)).toHaveCount(0);
    await expect(cellule(page, 1, 0)).toBeVisible();
    await expect(cellule(page, 3, 0)).toBeVisible();
    await expect(cellule(page, 0, 1).locator('.sg-filtre')).toHaveClass(/est-actif/);
    await page.locator('.sg-body').focus();
    await page.keyboard.press('Control+Shift+L');
    await expect(cellule(page, 2, 0)).toBeVisible();
    await expect(page.locator('.sg-filtre')).toHaveCount(0);
  });

  test('résume dans un tableau croisé sur une nouvelle feuille', async ({ page }) => {
    await ouvrir(page, ventes());
    await cellule(page, 1, 1).click();
    await cliquer(page, '[data-action="sheet:pivot"]');
    await page.locator('dialog button', { hasText: 'Créer' }).click();
    await expect(page.locator('.sh-feuille')).toHaveCount(2);
    await expect(page.locator('.sg-cell', { hasText: '320' })).toBeVisible();
    await expect(page.locator('.sg-cell', { hasText: '350' })).toBeVisible();
    await expect(page.locator('.sg-cell', { hasText: '670' })).toBeVisible();
  });

  test('une liste de choix se déroule et refuse le reste', async ({ page }) => {
    await ouvrir(page, ventes({ validations: [{ zone: 'B2:B5', type: 'liste', a: 'Lyon;Paris;Nantes' }] }));
    await cellule(page, 1, 1).click();
    await page.locator('.sg-fleche').click();
    await page.locator('.popup').getByText('Nantes', { exact: true }).click();
    await expect(cellule(page, 1, 1)).toHaveText('Nantes');
    await saisir(page, 2, 1, 'Brest');
    await expect(page.locator('dialog')).toBeVisible();
    await page.locator('dialog button', { hasText: 'Annuler' }).click();
    await expect(cellule(page, 2, 1)).toHaveText('Paris');
  });

  test('colore les cellules selon une règle', async ({ page }) => {
    await ouvrir(page, ventes({ regles: [{ zone: 'C2:C5', type: 'valeur', op: '>', a: '150', style: { f: '#ffc7ce' } }] }));
    await expect(cellule(page, 2, 2)).toHaveCSS('background-color', 'rgb(255, 199, 206)');
    await expect(cellule(page, 1, 2)).not.toHaveCSS('background-color', 'rgb(255, 199, 206)');
    await saisir(page, 1, 2, '500');
    await expect(cellule(page, 1, 2)).toHaveCSS('background-color', 'rgb(255, 199, 206)');
  });
});

test.describe('tableur : écrire vite', () => {
  test('la poignée prolonge une série', async ({ page }) => {
    await ouvrir(page);
    await saisir(page, 0, 0, '1', '3');
    await choisir(page, 0, 0, 1, 0);
    await expect(page.locator('.sg-range')).toBeVisible();
    const poignée = (await page.locator('.sg-poignee').boundingBox())!;
    const but = (await cellule(page, 4, 0).boundingBox())!;
    await page.mouse.move(poignée.x + 4, poignée.y + 4);
    await page.mouse.down();
    await page.mouse.move(but.x + 20, but.y + 10, { steps: 5 });
    await page.mouse.up();
    expect(await colonne(page, 0, 0, 4)).toEqual(['1', '3', '5', '7', '9']);
  });

  test('propose les fonctions, complète et ferme la parenthèse', async ({ page }) => {
    await ouvrir(page);
    await saisir(page, 0, 0, '4', '6');
    await cellule(page, 2, 0).click();
    await page.keyboard.type('=MOYEN');
    await expect(page.locator('.sh-suggestion').first()).toContainText('MOYENNE');
    await page.keyboard.press('Tab');
    await expect(page.locator('.sg-editor')).toHaveValue('=MOYENNE(');
    await page.keyboard.type('A1:A2');
    await page.keyboard.press('Enter');
    await expect(cellule(page, 2, 0)).toHaveText('5');
    await cellule(page, 2, 0).click();
    await expect(page.locator('.sh-input')).toHaveValue('=MOYENNE(A1:A2)');
  });

  test('F4 fige une référence, F2 modifie', async ({ page }) => {
    await ouvrir(page);
    await cellule(page, 0, 0).click();
    await page.keyboard.type('=B1');
    await page.keyboard.press('F4');
    await expect(page.locator('.sg-editor')).toHaveValue('=$B$1');
    await page.keyboard.press('F4');
    await expect(page.locator('.sg-editor')).toHaveValue('=B$1');
    await page.keyboard.press('Enter');
    await cellule(page, 0, 0).click();
    await page.keyboard.press('F2');
    await page.keyboard.type('+2');
    await page.keyboard.press('Enter');
    await expect(cellule(page, 0, 0)).toHaveText('2');
  });

  test('copie une formule en décalant ses références, coupe et colle', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await ouvrir(page);
    await saisir(page, 0, 0, '1', '2', '3');
    await saisir(page, 0, 1, '=A1*10');
    await cellule(page, 0, 1).click();
    await page.keyboard.press('Control+c');
    await expect(page.locator('.sg-copie')).toBeVisible();
    await choisir(page, 1, 1, 2, 1);
    await page.keyboard.press('Control+v');
    expect(await colonne(page, 1, 0, 2)).toEqual(['10', '20', '30']);
    await cellule(page, 0, 0).click();
    await page.keyboard.press('Control+x');
    await cellule(page, 0, 3).click();
    await page.keyboard.press('Control+v');
    await expect(cellule(page, 0, 0)).toHaveText('');
    await expect(cellule(page, 0, 1)).toHaveText('10');
    await cellule(page, 0, 1).click();
    await expect(page.locator('.sh-input')).toHaveValue('=D1*10');
  });

  test('comprend les dates, les pourcentages et la monnaie', async ({ page }) => {
    await ouvrir(page);
    await saisir(page, 0, 0, '24/12/2026', '15%', '12,50 €', '=A1+1');
    await expect(cellule(page, 0, 0)).toHaveText('24/12/2026');
    await expect(cellule(page, 1, 0)).toHaveText('15%');
    await expect(cellule(page, 2, 0)).toHaveText(/^12,50\s€$/);
    await expect(cellule(page, 3, 0)).toHaveText('25/12/2026');
  });

  test('cherche et remplace partout', async ({ page }) => {
    await ouvrir(page, ventes());
    await cellule(page, 0, 0).click();
    await page.keyboard.press('Control+h');
    await page.locator('.find-input').first().fill('paris');
    await expect(page.locator('.find-count')).toContainText('2');
    await page.locator('.find-input').nth(1).fill('Lille');
    await page.locator('.findbar button', { hasText: /^Tout/ }).click();
    expect(await colonne(page, 1, 0, 4)).toEqual(['Ville', 'Lyon', 'Lille', 'Lyon', 'Lille']);
  });
});

test.describe('tableur : présentation de la feuille', () => {
  test('fusionne et sépare des cellules', async ({ page }) => {
    await ouvrir(page, ventes());
    await choisir(page, 0, 0, 0, 2);
    const largeur = (await cellule(page, 0, 0).boundingBox())!.width;
    await cliquer(page, '[data-action="sheet:merge"]');
    const oui = page.locator('dialog button.btn-primary');
    if (await oui.count()) await oui.click();
    await expect.poll(async () => (await cellule(page, 0, 0).boundingBox())!.width).toBeGreaterThan(largeur * 2.5);
    await expect(cellule(page, 0, 1)).toHaveCount(0);
    await expect(cellule(page, 0, 0)).toHaveCSS('text-align', 'center');
    await cliquer(page, '[data-action="sheet:merge"]');
    await expect(cellule(page, 0, 1)).toBeVisible();
  });

  test('garde les titres figés en défilant', async ({ page }) => {
    await ouvrir(page, ventes({ figer: { l: 1, c: 1 } }));
    await page.locator('.sg-body').evaluate((e) => { e.scrollTop = 21 * 60; e.scrollLeft = 900; });
    await expect(cellule(page, 65, 13)).toBeVisible();
    await expect(cellule(page, 0, 0)).toHaveText('Mois');
    await expect(cellule(page, 0, 0)).toBeInViewport();
    await expect(page.locator('.sg-colheads .sg-head').first()).toHaveText('A');
  });

  test('crée un graphique, le déplace, puis le supprime', async ({ page }) => {
    await ouvrir(page, ventes());
    await cellule(page, 1, 2).click();
    await cliquer(page, '[data-action="sheet:chart-colonnes"]');
    const objet = page.locator('.sg-objet.est-graphique');
    await expect(objet).toHaveClass(/est-choisi/);
    await expect(objet.locator('svg').first()).toBeVisible();
    await expect(page.locator('.rb-onglet[data-onglet="objet"]')).toBeVisible();
    const avant = (await objet.boundingBox())!;
    await page.mouse.move(avant.x + 40, avant.y + 12);
    await page.mouse.down();
    await page.mouse.move(avant.x + 140, avant.y + 72, { steps: 4 });
    await page.mouse.up();
    const après = (await objet.boundingBox())!;
    expect(après.x - avant.x).toBeCloseTo(100, -1);
    expect(après.y - avant.y).toBeCloseTo(60, -1);
    await page.keyboard.press('Delete');
    await expect(objet).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(objet).toHaveCount(1);
  });

  test('affiche une note au survol et en ajoute une par le clic droit', async ({ page }) => {
    await ouvrir(page, ventes({ notes: { C2: { auteur: 'Zoé', texte: 'à vérifier' } } }));
    await cellule(page, 1, 2).hover();
    await expect(page.locator('.sh-bulle')).toContainText('à vérifier');
    await cellule(page, 3, 2).click({ button: 'right' });
    await choisirContexte(page, 'Ajouter une note…');
    await page.locator('dialog textarea').fill('à revoir');
    await page.locator('dialog button.btn-primary').click();
    await expect(cellule(page, 3, 2).locator('.sg-note')).toHaveCount(1);
  });

  test('masque une colonne et insère une ligne par le clic droit', async ({ page }) => {
    await ouvrir(page, ventes());
    await page.locator('.sg-colheads .sg-head[data-c="1"]').click({ button: 'right' });
    await choisirContexte(page, 'Masquer la colonne');
    await expect(cellule(page, 0, 1)).toHaveCount(0);
    await expect(cellule(page, 0, 2)).toBeVisible();
    await page.locator('.sg-rowheads .sg-head[data-r="1"]').click({ button: 'right' });
    await choisirContexte(page, 'Insérer au-dessus');
    await expect(cellule(page, 1, 0)).toHaveText('');
    await expect(cellule(page, 2, 0)).toHaveText('Janvier');
  });

  test('prépare des pages à imprimer', async ({ page }) => {
    await ouvrir(page, ventes());
    await ongletDuRuban(page, 'mise-en-page');
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('.print-feuilles .print-page')).toHaveCount(1);
    await expect(page.locator('.print-feuilles')).toContainText('Février');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.print-feuilles')).toHaveCount(0);
  });

  test('tout se retrouve dans le fichier enregistré', async ({ page }) => {
    await ouvrir(page, ventes());
    await cellule(page, 0, 0).click();
    await page.keyboard.press('Control+b');
    await cliquer(page, '[data-action="sheet:add"]');
    await saisir(page, 0, 0, '=Ventes!C2');
    await envoyerMenu(page, 'file:save');
    await expect.poll(async () => (await journal(page)).enregistrements.length).toBe(1);
    const doc = unpackSheet(Uint8Array.from((await journal(page)).enregistrements[0].octets));
    expect(doc.feuilles.map((f) => f.nom)).toEqual(['Ventes', 'Feuille 2']);
    expect(doc.styles[doc.feuilles[0].formats!.A1].b).toBe(true);
    expect(doc.feuilles[1].cellules.A1).toBe('=Ventes!C2');
  });
});
