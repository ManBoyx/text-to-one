import { expect, test, type Page } from '@playwright/test';
import { packTto } from '../../src/formats/tto';
import { envoyerMenu, installerFauxPont, journal } from './fake-bridge';

const ouvrirInformations = async (page: Page) => {
  await page.getByRole('button', { name: 'Fichier', exact: true }).first().click();
  await expect(page.locator('.coulisses')).toBeVisible();
};

test('protéger un document, puis le rouvrir avec son mot de passe', async ({ page }) => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mes notes privées' }] }] };
  await installerFauxPont(page, { init: { type: 'file', file: { path: '/docs/Notes.tto', name: 'Notes.tto', bytes: Array.from(packTto(doc)) } } });
  await page.goto('/');
  await expect(page.locator('.ProseMirror')).toContainText('Mes notes privées');

  await ouvrirInformations(page);
  await page.locator('[data-action="mot-de-passe"]').click();
  const boîte = page.locator('dialog.formulaire');
  await expect(boîte.locator('input[type="password"]')).toHaveCount(2);
  await boîte.locator('input').first().fill('Été 2026 !');
  await boîte.locator('input').last().fill('autre chose');
  await boîte.getByRole('button', { name: 'Protéger' }).click();
  await expect(boîte).toContainText('Les deux mots de passe sont différents.');
  await boîte.locator('input').last().fill('Été 2026 !');
  await boîte.getByRole('button', { name: 'Protéger' }).click();
  await expect(boîte).toHaveCount(0);
  await envoyerMenu(page, 'file:save');
  await expect.poll(async () => (await journal(page)).enregistrements.length).toBe(1);
  const { octets } = (await journal(page)).enregistrements[0];
  expect(octets.slice(0, 4)).toEqual([0xd0, 0xcf, 0x11, 0xe0]); // l'enveloppe chiffrée d'Office

  await ouvrirInformations(page);
  await expect(page.locator('[data-action="mot-de-passe"]')).toContainText('Changer ou retirer');

  await installerFauxPont(page, { init: { type: 'file', file: { path: '/docs/Notes.tto', name: 'Notes.tto', bytes: octets } } });
  await page.goto('/');
  await expect(boîte).toContainText('Fichier protégé');
  await boîte.locator('input').fill('faux');
  await page.keyboard.press('Enter');
  await expect(boîte).toContainText('Ce n’est pas le bon mot de passe');
  await boîte.locator('input').fill('Été 2026 !');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ProseMirror')).toContainText('Mes notes privées');
});
