import { expect, test, type Page } from '@playwright/test';
import { packTto, unpackTto } from '../../src/formats/tto';
import { choisirContexte, cliquer, installerFauxPont, journal, ongletDuRuban } from './fake-bridge';

type Noeud = Record<string, unknown>;
const t = (text: string, ...marks: Noeud[]): Noeud => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (texte: string, attrs?: Noeud): Noeud => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [t(texte)] });
const titre = (texte: string, level = 1): Noeud => ({ type: 'heading', attrs: { level }, content: [t(texte)] });
const PHRASE = 'Le chat noir traverse la rue pendant que la pluie tombe sur les toits de la ville endormie. ';
const POINT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkMPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

async function ouvrir(page: Page, content: Noeud[], attrs: Noeud = {}): Promise<void> {
  const doc = { type: 'doc', attrs, content };
  await installerFauxPont(page, { init: { type: 'file', file: { path: '/docs/Rapport.tto', name: 'Rapport.tto', bytes: Array.from(packTto(doc as never)) } } });
  await page.goto('/');
  await page.locator('.document > :nth-child(2)').waitFor();
}
const document_ = (page: Page) => page.locator('.document');
/** Sélectionne un passage du document. */
async function choisir(page: Page, passage: string): Promise<void> {
  await page.evaluate((cherché) => {
    const m = document.createTreeWalker(document.querySelector('.document')!, NodeFilter.SHOW_TEXT);
    for (let n = m.nextNode(); n; n = m.nextNode()) {
      const i = (n as Text).data.indexOf(cherché);
      if (i < 0) continue;
      (document.querySelector('.document') as HTMLElement).focus();
      getSelection()!.setBaseAndExtent(n, i, n, i + cherché.length);
      return;
    }
    throw new Error(`« ${cherché} » introuvable`);
  }, passage);
  await page.waitForTimeout(60);
}
const entrée = (page: Page, libellé: string | RegExp) => page.locator('.popup .menu-item', { hasText: libellé }).first().click();
const valider = (page: Page) => page.locator('dialog[open] button[type="submit"]').click();
const page1 = (page: Page) => page.locator('.status-page');

test.describe('pages', () => {
  const long = (n: number) => Array.from({ length: n }, (_, i) => p(`${i + 1}. ${PHRASE.repeat(4)}`));

  test('un long texte se répartit en pages de la bonne hauteur, et le PDF en a autant', async ({ page }) => {
    await ouvrir(page, [titre('Début'), ...long(30), titre('Fin'), p('Dernier')]);
    await expect(page1(page)).toHaveText(/^Page 1 sur [3-5]$/);
    const hauteurs = await page.evaluate(() => {
      const débuts = [...document.querySelectorAll('.cale-debut')].map((e) => e.getBoundingClientRect().top);
      return [...document.querySelectorAll('.cale-fin')].map((e, i) => e.getBoundingClientRect().bottom - débuts[i]);
    });
    for (const h of hauteurs) expect(Math.abs(h - (297 * 96) / 25.4)).toBeLessThan(0.6);
    const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(hauteurs.length);
  });

  test('la page se met en paysage et ses marges tournent avec elle', async ({ page }) => {
    await ouvrir(page, [p('Un'), p('Deux')]);
    await cliquer(page, '.tb-marges');
    await entrée(page, 'Étroites');
    await cliquer(page, '.tb-orientation');
    await entrée(page, 'Paysage');
    await expect.poll(() => page.locator('.sheet').evaluate((e) => Math.round((e as HTMLElement).offsetWidth))).toBe(Math.round((297 * 96) / 25.4));
    expect(await document_(page).evaluate((e) => Math.round(parseFloat(getComputedStyle(e).paddingLeft)))).toBe(Math.round((13 * 96) / 25.4));
  });

  test("numéros de page, en-tête avec le nom du document, rien sur la première page", async ({ page }) => {
    await ouvrir(page, [...long(20)]);
    await cliquer(page, '.tb-numeros');
    await entrée(page, 'Page 1 sur 5');
    await expect(page.locator('.bande-pied').first()).toHaveText(/^Page 1 sur [2-4]$/);
    await expect(page.locator('.bande-pied').nth(1)).toHaveText(/^Page 2 sur [2-4]$/);
    await cliquer(page, '[data-action="page:bandes"]');
    await page.locator('dialog[open]').getByLabel('En-tête : à gauche').fill('{titre}');
    await page.locator('dialog[open]').getByLabel('Rien sur la première page').check();
    await valider(page);
    await expect(page.locator('.bande-entete').nth(1)).toHaveText('Rapport');
    await expect(page.locator('.bande-entete').first()).toHaveText('');
    await expect(page.locator('.bande-pied').first()).toHaveText('');
  });

  test('la vue sans pages retire les coupures, puis les remet', async ({ page }) => {
    await ouvrir(page, long(20));
    await expect(page.locator('.cale-fente').first()).toBeAttached();
    await cliquer(page, '[data-action="view:web"]');
    await expect(page.locator('.cale-fente')).toHaveCount(0);
    await expect(page1(page)).toBeHidden();
    await cliquer(page, '[data-action="view:web"]');
    await expect(page.locator('.cale-fente').first()).toBeAttached();
  });

  test('Ctrl+Entrée commence une nouvelle page', async ({ page }) => {
    await ouvrir(page, [p('Un'), p('Deux')]);
    await document_(page).locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Enter');
    await expect(page1(page)).toHaveText(/ sur 2$/);
  });
});

test.describe('styles et texte', () => {
  test('la galerie applique un style ; le modifier change tous les titres', async ({ page }) => {
    await ouvrir(page, [p('Premier titre'), p('Texte'), titre('Autre titre')]);
    await document_(page).locator('p').first().click();
    await page.locator('.galerie-styles [data-style="titre1"]').click();
    await expect(document_(page).locator('h1')).toHaveCount(2);
    await cliquer(page, '.tb-style');
    await entrée(page, 'Modifier « Titre 1 »');
    await page.locator('dialog[open]').getByLabel('Taille').fill('40');
    await valider(page);
    for (const h of await document_(page).locator('h1').all()) await expect(h).toHaveCSS('font-size', '53.3333px');
  });

  test('un nouveau style garde la mise en forme de la sélection', async ({ page }) => {
    await ouvrir(page, [p('Encadré'), p('Suite')]);
    await choisir(page, 'Encadré');
    await cliquer(page, '[data-action="format:bold"]');
    await cliquer(page, '.tb-style');
    await entrée(page, 'Nouveau style');
    await page.locator('dialog[open]').getByLabel('Nom').fill('À retenir');
    await valider(page);
    await expect(page.locator('.galerie-styles .style-tuile', { hasText: 'À retenir' })).toHaveAttribute('aria-pressed', 'true');
    await document_(page).locator('p').nth(1).click();
    await page.locator('.galerie-styles .style-tuile', { hasText: 'À retenir' }).click();
    await expect(document_(page).locator('p').nth(1)).toHaveCSS('font-weight', '700');
  });

  test('la casse, puis le pinceau', async ({ page }) => {
    await ouvrir(page, [{ type: 'paragraph', content: [t('le '), t('chat', { type: 'bold' }), t(' noir')] }, p('autre passage')]);
    await choisir(page, 'chat');
    await page.locator('.document').press('Control+a');
    await page.getByRole('button', { name: 'Majuscules et minuscules' }).click();
    await entrée(page, 'Majuscule À Chaque Mot');
    await expect(document_(page).locator('p').first()).toHaveText('Le Chat Noir');
    await expect(document_(page).locator('strong')).toHaveText('Chat');
    await choisir(page, 'Chat');
    await page.locator('[data-action="format:painter"]').click();
    await document_(page).getByText('Passage').dblclick({ position: { x: 60, y: 8 } });
    await expect(document_(page).locator('strong')).toHaveCount(2);
    await expect(page.locator('[data-action="format:painter"]')).toHaveAttribute('aria-pressed', 'false');
  });

  test('la frappe corrige la typographie, sauf si on le refuse', async ({ page }) => {
    await ouvrir(page, [p('A'), p('B')]);
    await document_(page).locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' "oui" ... --> (c)');
    await expect(document_(page).locator('p').first()).toHaveText('A «\u00a0oui\u00a0» … → ©');
    await cliquer(page, '[aria-label="Corriger la typographie pendant la frappe"]');
    await document_(page).locator('p').nth(1).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' "non"...');
    await expect(document_(page).locator('p').nth(1)).toHaveText('B "non"...');
  });

  test('paragraphe : retraits, espaces et bordure par la fenêtre de réglages', async ({ page }) => {
    await ouvrir(page, [p('Un'), p('Deux')]);
    await document_(page).locator('p').first().click();
    await page.getByRole('button', { name: 'Tous les réglages de paragraphe' }).click();
    const d = page.locator('dialog[open]');
    await d.getByLabel('Retrait à gauche').fill('2');
    await d.getByLabel('Espace après').fill('30');
    await d.getByLabel('Bordure').selectOption('cadre');
    await valider(page);
    const un = document_(page).locator('p').first();
    await expect(un).toHaveCSS('margin-bottom', '40px');
    expect(await un.evaluate((e) => parseFloat(getComputedStyle(e).marginLeft))).toBeCloseTo((20 * 96) / 25.4, 0);
    await expect(un).toHaveCSS('border-top-style', 'solid');
  });
});

test.describe('outils', () => {
  test('trier des paragraphes, une liste et un tableau', async ({ page }) => {
    const li = (x: string): Noeud => ({ type: 'listItem', content: [p(x)] });
    const cellule = (x: string, type = 'tableCell'): Noeud => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [p(x)] });
    const ligne = (a: string, b: string, type?: string): Noeud => ({ type: 'tableRow', content: [cellule(a, type), cellule(b, type)] });
    await ouvrir(page, [p('Zoé'), p('Élan'), p('abeille'), { type: 'bulletList', content: [li('point 10'), li('point 9')] }, { type: 'table', content: [ligne('Nom', 'Note', 'tableHeader'), ligne('Léa', '12'), ligne('Paul', '9')] }, p('Fin')]);
    const trier = async (sens: 'up' | 'down') => { await page.locator('.ruban .tb-trier:visible, .ruban [title="Trier les lignes d’après cette colonne"]:visible').first().click(); await page.locator(`[data-action="format:sort-${sens}"]`).click(); };
    await page.evaluate(() => {
      const ps = document.querySelectorAll('.document > p');
      (document.querySelector('.document') as HTMLElement).focus();
      getSelection()!.setBaseAndExtent(ps[0].firstChild!, 0, ps[2].firstChild!, 3);
    });
    await page.waitForTimeout(80);
    await trier('up');
    await expect(document_(page).locator('> p')).toHaveText(['abeille', 'Élan', 'Zoé', 'Fin']);
    await document_(page).locator('li').first().click();
    await trier('up');
    await expect(document_(page).locator('li')).toHaveText(['point 9', 'point 10']);
    await document_(page).locator('td', { hasText: '12' }).click();
    await trier('up');
    await expect(document_(page).locator('tr')).toHaveText(['NomNote', 'Paul9', 'Léa12']);
    await page.keyboard.press('Control+z');
    await expect(document_(page).locator('tr')).toHaveText(['NomNote', 'Léa12', 'Paul9']);
  });

  test('du texte au tableau, et retour', async ({ page }) => {
    await ouvrir(page, [p('Nom ; Âge'), p('Léa ; 12'), p('Fin')]);
    await page.evaluate(() => {
      const ps = document.querySelectorAll('.document > p');
      (document.querySelector('.document') as HTMLElement).focus();
      getSelection()!.setBaseAndExtent(ps[0].firstChild!, 0, ps[1].firstChild!, 3);
    });
    await page.waitForTimeout(80);
    await ongletDuRuban(page, 'insertion');
    await page.locator('[data-action="insert:text-to-table"]').click();
    await expect(document_(page).locator('td')).toHaveText(['Nom ', 'Âge', 'Léa ', '12']);
    await ongletDuRuban(page, 'tableau');
    await page.locator('[data-action="table:to-text"]').click();
    await expect(document_(page).locator('table')).toHaveCount(0);
    await expect(document_(page).locator('> p').first()).toHaveText(/^Nom\s+Âge$/);
  });

  test('comparer avec un autre document montre les différences, et « tout refuser » rend l’ancien', async ({ page }) => {
    const ancien = { type: 'doc', content: [p('Le chat noir dort.'), p('Un passage en moins.'), p('Fin')] };
    const doc = { type: 'doc', content: [p('Le chien noir dort.'), p('Fin')] };
    const fichier = (nom: string, d: unknown) => ({ path: `/docs/${nom}`, name: nom, bytes: Array.from(packTto(d as never)) });
    await installerFauxPont(page, { init: { type: 'file', file: fichier('Nouveau.tto', doc) } });
    await page.goto('/');
    await page.evaluate((f) => { (window as any).__faux.scénario.prochaineOuverture = { status: 'opened', file: f }; }, fichier('Ancien.tto', ancien));
    await document_(page).locator('p').first().click();
    await ongletDuRuban(page, 'revision');
    await page.locator('[data-action="review:compare"]').click();
    await expect(document_(page).locator('ins')).toHaveText(['chien']);
    await expect(document_(page).locator('del')).toHaveText(['chat', 'Un passage en moins.']);
    await page.locator('.ruban [title="Refuser la modification"]').locator('xpath=following-sibling::button').or(page.locator('[data-action="review:reject"] + button')).first().click();
    await page.locator('[data-action="review:reject-all"]').click();
    await expect(document_(page).locator('> p')).toHaveText(['Le chat noir dort.', 'Un passage en moins.', 'Fin']);
  });
});

test('publipostage : une liste, un champ, l’aperçu, puis un exemplaire par ligne', async ({ page }) => {
  await ouvrir(page, [p('Bonjour '), p('Fin')]);
  await page.evaluate(() => { (window as any).__faux.scénario.prochaineOuverture = { status: 'opened', file: { path: '/docs/Amis.csv', name: 'Amis.csv', bytes: Array.from(new TextEncoder().encode('Prénom;Ville\nLéa;Paris\nPaul;Lyon\n')) } }; });
  await ongletDuRuban(page, 'publipostage');
  await expect(page.locator('[data-action="merge:finish"]')).toBeDisabled();
  await page.locator('[data-action="merge:source"]').click();
  await expect(page.locator('[data-action="merge:finish"]')).toBeEnabled();
  await document_(page).locator('p').first().click();
  await page.keyboard.press('End');
  await page.locator('.tb-champ').click();
  await page.getByRole('menuitem', { name: 'Prénom' }).click();
  await expect(document_(page).locator('.champ-publi')).toHaveText('«Prénom»');
  await page.locator('[data-action="merge:preview"]').click();
  await expect(document_(page).locator('.champ-publi-valeur')).toHaveText('Léa');
  await page.locator('[data-action="merge:next"]').click();
  await expect(document_(page).locator('.champ-publi-valeur')).toHaveText('Paul');
  await page.evaluate(() => { (window as any).__faux.scénario.prochainChoix = { status: 'picked', path: '/docs/Lettres.tto', name: 'Lettres.tto', kind: 'tto' }; });
  await page.locator('[data-action="merge:finish"]').click();
  await expect.poll(async () => (await journal(page)).enregistrements.length).toBe(1);
  const doc = unpackTto(Uint8Array.from((await journal(page)).enregistrements[0].octets));
  expect((doc.content ?? []).map((n) => (n.content ?? []).map((x) => x.text).join('') || n.type)).toEqual(['Bonjour Léa', 'Fin', 'pageBreak', 'Bonjour Paul', 'Fin']);
});

test.describe('retouche d’images', () => {
  /** Une image de 40 × 20 : moitié gauche rouge, moitié droite noire. */
  const image = (page: Page) => page.evaluate(() => { const c = Object.assign(document.createElement('canvas'), { width: 40, height: 20 }); const p = c.getContext('2d')!; p.fillStyle = '#f00'; p.fillRect(0, 0, 20, 20); p.fillStyle = '#000'; p.fillRect(20, 0, 20, 20); return c.toDataURL(); });
  /** La taille réelle de l'image du document, et la couleur d'un point donné en fractions. */
  const lire = (page: Page, x: number, y: number) => page.evaluate(async ([x, y]) => { const i = document.querySelector<HTMLImageElement>('.document img')!; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight }); const p = c.getContext('2d')!; p.drawImage(i, 0, 0); return [i.naturalWidth, i.naturalHeight, ...p.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data]; }, [x, y] as const);

  test('pivoter, rogner et corriger remplacent l’image, et Annuler la rend', async ({ page }) => {
    await page.goto('about:blank');
    const src = await image(page);
    await ouvrir(page, [p('Avant'), { type: 'paragraph', content: [{ type: 'image', attrs: { src, width: 200, height: 100 } }] }, p('Après')]);
    const img = document_(page).locator('img[src]');
    await img.click();
    await ongletDuRuban(page, 'image');
    await page.locator('.tb-pivoter').click();
    await page.getByRole('menuitem', { name: 'Vers la droite' }).click();
    await expect(img).toHaveAttribute('width', '100');
    expect(await lire(page, 0.5, 0.25)).toEqual([20, 40, 255, 0, 0, 255]);
    expect(await lire(page, 0.5, 0.75)).toEqual([20, 40, 0, 0, 0, 255]);
    await page.keyboard.press('Control+z');
    await expect(img).toHaveAttribute('width', '200');

    await img.click();
    await ongletDuRuban(page, 'image');
    await page.locator('[data-action="image:crop"]').click();
    const droite = page.locator('.rogneur-poignée.est-d');
    const cadre = (await page.locator('.rogneur img').boundingBox())!;
    const prise = (await droite.boundingBox())!;
    await page.mouse.move(prise.x + 7, prise.y + 7);
    await page.mouse.down();
    await page.mouse.move(prise.x + 7 - cadre.width / 2, prise.y + 7, { steps: 3 });
    await page.mouse.up();
    await valider(page);
    await expect(img).toHaveAttribute('width', /^(99|100|101)$/);
    expect((await lire(page, 0.9, 0.5)).slice(0, 3)).toEqual([20, 20, 255]);

    await page.locator('[data-action="image:adjust"]').click();
    await page.locator('dialog[open]').getByLabel('Effet').selectOption('gris');
    await valider(page);
    await expect.poll(async () => { const [, , r, v, b] = await lire(page, 0.5, 0.5); return r === v && v === b && r > 0; }).toBe(true);
  });
});

test.describe('références', () => {
  test('les légendes se numérotent, se listent, et un renvoi y mène', async ({ page }) => {
    await ouvrir(page, [p('Haut'), titre('Le ciel'), p('Fin'), { type: 'pageBreak' }, p('Dessous')]);
    const légender = async (passage: string, texte: string) => {
      await document_(page).locator('p', { hasText: passage }).first().click();
      await ongletDuRuban(page, 'references');
      await page.locator('.ruban [title="Insérer une légende"]').click();
      await page.getByRole('menuitem', { name: 'Légende de figure' }).click();
      await page.keyboard.type(texte);
    };
    await légender('Dessous', 'La lune');
    await légender('Fin', 'Le soleil');
    const légendes = page.locator('.document > [data-style="legende"]');
    await expect(légendes).toHaveText(['Figure 1. Le soleil', 'Figure 2. La lune']);

    await document_(page).locator('p').first().click();
    await page.locator('.tb-figures').click();
    await page.getByRole('menuitem', { name: 'Liste des figures' }).click();
    const lignes = page.locator('nav[data-genre="Figure"] li');
    await expect(lignes).toHaveCount(2);
    await expect(lignes.nth(1)).toHaveText('Figure 2. La lune2');

    await document_(page).locator('p', { hasText: 'Fin' }).click();
    await page.keyboard.press('End');
    await page.locator('[data-action="insert:crossref"]').click();
    await page.locator('dialog select').selectOption({ label: 'Figure 2. La lune' });
    await valider(page);
    const lien = document_(page).locator('a[href^="#repere_"]');
    await expect(lien).toHaveText('Figure 2');
    await expect(page1(page)).toHaveText('Page 1 sur 2');
    await lien.click({ modifiers: ['Control'] });
    await expect(page1(page)).toHaveText('Page 2 sur 2');
    expect((await journal(page)).liens).toEqual([]);
  });

  test('une citation et la bibliographie suivent les sources et la norme', async ({ page }) => {
    await ouvrir(page, [p('Comme on le sait'), p('Fin')]);
    await document_(page).locator('p').first().click();
    await page.keyboard.press('End');
    await ongletDuRuban(page, 'references');
    await page.locator('.tb-citation').click();
    await page.locator('[data-action="cite:new"]').click();
    const champ = (libellé: string) => page.locator('dialog[open]').getByLabel(libellé, { exact: true });
    await champ('Auteur').fill('Hugo, Victor');
    await champ('Titre').fill('Les Misérables');
    await champ('Année').fill('1862');
    await valider(page);
    const citation = document_(page).locator('cite.citation');
    await expect(citation).toHaveText('(HUGO, 1862)');
    await citation.dblclick();
    await champ('Page (facultatif)').fill('42');
    await valider(page);
    await expect(citation).toHaveText('(HUGO, 1862, p. 42)');

    await document_(page).locator('p', { hasText: 'Fin' }).click();
    await page.keyboard.press('End');
    await page.locator('[data-action="insert:bibliography"]').click();
    const liste = document_(page).locator('section[data-bibliographie]');
    await expect(liste.locator('.reference')).toHaveText('HUGO, Victor, 1862. Les Misérables.');
    await page.locator('.tb-norme').click();
    await page.getByRole('menuitem', { name: 'APA' }).or(page.getByRole('menuitemcheckbox', { name: 'APA' })).or(page.getByRole('menuitemradio', { name: 'APA' })).click();
    await expect(liste.locator('.reference')).toHaveText('Hugo, V. (1862). Les Misérables.');
    await expect(citation).toHaveText('(Hugo, 1862, p. 42)');
  });

  test('le sommaire suit les titres et leurs pages, et un clic y mène', async ({ page }) => {
    await ouvrir(page, [p('Haut'), titre('Chapitre un'), { type: 'pageBreak' }, titre('Chapitre deux'), p('Fin')]);
    await document_(page).locator('p').first().click();
    await cliquer(page, '[data-action="insert:toc"]');
    const lignes = page.locator('nav[data-sommaire] li');
    await expect(lignes).toHaveCount(2);
    await expect(lignes.nth(1).locator('.sommaire-page')).toHaveText('2');
    await document_(page).locator('h1').first().click();
    await page.waitForTimeout(100);
    await page.keyboard.press('End');
    await page.keyboard.type(' bis');
    await expect(lignes.first().locator('.sommaire-texte')).toHaveText('Chapitre un bis');
    await lignes.nth(1).click();
    await expect(page1(page)).toHaveText('Page 2 sur 2');
  });

  test('une note se numérote, se lit en bas de page, se modifie et se supprime', async ({ page }) => {
    await ouvrir(page, [p('Un texte'), p('Fin')]);
    await document_(page).locator('p').first().click();
    await cliquer(page, '[data-action="insert:note"]');
    await page.locator('dialog[open] textarea').fill('Première version');
    await valider(page);
    const note = page.locator('.cale .notes-page li');
    await expect(note).toHaveText('Première version');
    await note.click();
    await page.locator('dialog[open] textarea').fill('Texte corrigé');
    await valider(page);
    await expect(note).toHaveText('Texte corrigé');
    await note.click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Supprimer la note' }).click();
    await expect(page.locator('.document sup.note')).toHaveCount(0);
  });

  test('le plan montre les titres et suit le curseur', async ({ page }) => {
    await ouvrir(page, [titre('Alpha'), p('a'), titre('Bêta', 2), p('b')]);
    await cliquer(page, '[data-action="view:outline"]');
    await expect(page.locator('.plan-titre')).toHaveText([/Alpha/, /Bêta/]);
    await page.locator('.plan-titre').nth(1).click();
    await expect(page.locator('.plan-titre').nth(1)).toHaveAttribute('aria-current', 'true');
  });
});

test.describe('relecture', () => {
  test('commenter, répondre, régler, supprimer', async ({ page }) => {
    await ouvrir(page, [p('Un passage à revoir ici'), p('Fin')]);
    await choisir(page, 'passage');
    await cliquer(page, '[data-action="review:comment"]');
    await page.locator('dialog[open] textarea').fill('Trop vague');
    await valider(page);
    await expect(document_(page).locator('.commentaire')).toHaveText('passage');
    const carte = page.locator('.volet-relecture .carte');
    await expect(carte).toContainText('Trop vague');
    await carte.getByLabel('Répondre au commentaire').fill('Je précise');
    await page.keyboard.press('Enter');
    await expect(carte).toContainText('Je précise');
    await carte.getByRole('button', { name: 'Marquer comme réglé' }).click();
    await expect(carte).toHaveClass(/est-résolue/);
    await carte.getByRole('button', { name: 'Supprimer le commentaire' }).click();
    await expect(document_(page).locator('.commentaire')).toHaveCount(0);
    await expect(document_(page).locator('p').first()).toHaveText('Un passage à revoir ici');
  });

  test('le suivi garde ce qui est ajouté et retiré ; tout accepter, tout refuser', async ({ page }) => {
    await ouvrir(page, [p('Le chat dort'), p('Fin')]);
    const un = document_(page).locator('p').first();
    await un.click();
    await cliquer(page, '[data-action="review:track"]');
    await expect(page.locator('.status-suivi')).toBeVisible();
    await choisir(page, 'chat');
    await page.keyboard.type('chien');
    await expect(un.locator('ins')).toHaveText('chien');
    await expect(un.locator('del')).toHaveText('chat');
    await page.keyboard.type(' roux');
    await expect(un.locator('ins')).toHaveText('chien roux');
    await page.keyboard.press('Backspace');
    await expect(un.locator('ins')).toHaveText('chien rou');
    await page.getByRole('button', { name: 'Accepter la modification : plus de choix' }).click();
    await page.locator('.popup [data-action="review:accept-all"]').click();
    await expect(un.locator('ins, del')).toHaveCount(0);
    await expect(un).toHaveText('Le chien rou dort');
    await choisir(page, 'Le');
    await page.keyboard.press('Delete');
    await expect(un.locator('del')).toHaveText('Le');
    await page.getByRole('button', { name: 'Refuser la modification : plus de choix' }).click();
    await page.locator('.popup [data-action="review:reject-all"]').click();
    await expect(un).toHaveText(/^Le chien/);
    await expect(un.locator('del')).toHaveCount(0);
  });

  test('pendant le suivi, un paragraphe coupé puis recollé reste entier', async ({ page }) => {
    await ouvrir(page, [p('Bonjour le monde'), p('Fin')], { suivi: true });
    const un = document_(page).locator('p').first();
    await un.click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(document_(page).locator('p')).toHaveCount(3);
    await page.keyboard.press('Backspace');
    await expect(document_(page).locator('p')).toHaveCount(2);
    await expect(un).toHaveText('Bonjour le monde');
  });
});

test.describe('objets', () => {
  test('la grille insère un tableau à la bonne taille ; fond, bordures et fusion', async ({ page }) => {
    await ouvrir(page, [p('Haut'), p('Fin')]);
    await document_(page).locator('p').first().click();
    await cliquer(page, '.tb-table');
    await page.locator('.grille-case[data-r="3"][data-c="4"]').hover();
    await expect(page.locator('.grille-légende')).toHaveText('4 × 3');
    await page.locator('.grille-case[data-r="3"][data-c="4"]').click();
    const tableau = document_(page).locator('table');
    await expect(tableau.locator('tr')).toHaveCount(3);
    await expect(tableau.locator('th')).toHaveCount(4);
    await tableau.locator('td').first().click();
    await cliquer(page, '[aria-label="Sans bordure"]');
    await expect(tableau).toHaveAttribute('data-bordures', 'aucune');
    await page.locator('#panneau-tableau .tb-cellule-fond .rb-flèche').click();
    await page.locator('.color-popup button[aria-label]').nth(5).click();
    await expect(tableau.locator('td').first()).toHaveAttribute('style', /background-color/);
    await tableau.locator('td').first().click();
    await page.keyboard.down('Shift');
    await tableau.locator('td').nth(1).click();
    await page.keyboard.up('Shift');
    await page.locator('[data-action="table:mergeCells"]').click();
    await expect(tableau.locator('td').first()).toHaveAttribute('colspan', '2');
  });

  test("l'image se redimensionne avec un coin et se place à côté du texte", async ({ page }) => {
    await ouvrir(page, [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: POINT, width: 200, height: 100 } }, t(PHRASE.repeat(5))] }, p('Fin')]);
    const image = document_(page).locator('img').first();
    await image.click();
    const coin = await page.locator('.poignée-bd').boundingBox();
    await page.mouse.move(coin!.x + 5, coin!.y + 5);
    await page.mouse.down();
    await page.mouse.move(coin!.x + 105, coin!.y + 20, { steps: 4 });
    await page.mouse.up();
    await expect(image).toHaveAttribute('width', '300');
    await expect(image).toHaveAttribute('height', '150');
    await cliquer(page, '#panneau-image [aria-label="À gauche du texte"]');
    await expect(image).toHaveCSS('float', 'left');
    await page.locator('[data-action="image:settings"]').click();
    await page.locator('dialog[open]').getByRole('button', { name: "Taille d'origine" }).click();
    await expect(image).not.toHaveAttribute('width', /./);
  });

  test('zone de texte et colonnes', async ({ page }) => {
    await ouvrir(page, [p(PHRASE.repeat(6)), p('Fin')]);
    await document_(page).locator('p').first().click();
    await cliquer(page, '.tb-colonnes');
    await entrée(page, 'Deux');
    await expect(document_(page).locator('.colonnes')).toHaveCSS('column-count', '2');
    await cliquer(page, '.tb-colonnes');
    await entrée(page, 'Une seule');
    await expect(document_(page).locator('.colonnes')).toHaveCount(0);
    await document_(page).locator('p').last().click();
    await cliquer(page, '[data-action="insert:zone"]');
    await expect(document_(page).locator('.zone-texte')).toHaveCount(1);
    await page.keyboard.type('Dans la zone');
    await expect(document_(page).locator('.zone-texte')).toContainText('Dans la zone');
  });

  test('la règle déplace le retrait et la marge', async ({ page }) => {
    await ouvrir(page, [p('Un'), p('Deux')]);
    await document_(page).locator('p').first().click();
    const glisser = async (sélecteur: string, dx: number) => {
      const b = (await page.locator(sélecteur).boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 4 });
      await page.mouse.up();
    };
    await glisser('.regle-retrait', 76);
    await expect.poll(() => document_(page).locator('p').first().evaluate((e) => Math.round(parseFloat(getComputedStyle(e).marginLeft)))).toBe(Math.round((20 * 96) / 25.4));
    await glisser('.regle-marge-droite', -76);
    await expect.poll(() => document_(page).evaluate((e) => Math.round(parseFloat(getComputedStyle(e).paddingRight)))).toBe(Math.round((45 * 96) / 25.4));
  });

  test('le clic droit propose ce qui convient à cet endroit', async ({ page }) => {
    await ouvrir(page, [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('Case')] }] }] }, p('Fin')]);
    await document_(page).locator('td').click();
    await document_(page).locator('td').click({ button: 'right' });
    await choisirContexte(page, 'Colonne à droite');
    await expect(document_(page).locator('td')).toHaveCount(2);
    await document_(page).locator('p').last().click({ button: 'right' });
    const lignes = (await journal(page)).contextes.at(-1)!.map((l) => l.label);
    expect(lignes).toContain('Paragraphe…');
    expect(lignes).not.toContain('Fusionner les cellules');
  });

  test('un caractère spécial et les statistiques', async ({ page }) => {
    await ouvrir(page, [p('Trois petits mots'), p('Fin')]);
    await document_(page).locator('p').last().click();
    await page.keyboard.press('End');
    await cliquer(page, '.tb-signes');
    await page.getByRole('button', { name: 'Ω', exact: true }).click();
    await expect(document_(page).locator('p').last()).toHaveText('FinΩ');
    await page.keyboard.press('Escape');
    await ongletDuRuban(page, 'revision');
    await page.locator('[data-action="review:stats"]').click();
    await expect(page.locator('.statistiques')).toContainText('Mots4');
  });
});

test.describe('graphiques et formes', () => {
  const image = (page: Page) => page.locator('.document img[src]');
  const dessin = async (page: Page): Promise<string> => page.evaluate(() => new TextDecoder().decode(Uint8Array.from(atob((document.querySelector('.document img[src]') as HTMLImageElement).src.split(',')[1]), (c) => c.charCodeAt(0))));

  test('insère un graphique, le modifie par un double-clic', async ({ page }) => {
    await ouvrir(page, [p('Ventes'), p('Fin')]);
    await page.locator('.document p').first().click();
    await ongletDuRuban(page, 'insertion');
    await page.locator('[data-action="insert:chart"]').click();
    const fenêtre = page.locator('dialog[open]');
    await fenêtre.getByLabel('Titre', { exact: true }).fill('Ventes 2026');
    await fenêtre.getByRole('button', { name: 'Insérer' }).click();
    await expect(image(page)).toHaveCount(1);
    expect(await dessin(page)).toContain('Ventes 2026');
    await expect(page.locator('[data-action="chart:edit"]')).toBeVisible();
    await expect(page.locator('[data-action="image:crop"]')).toBeHidden();
    await image(page).dblclick();
    await fenêtre.getByLabel('Type').selectOption('secteurs');
    await fenêtre.getByLabel('Série 1, catégorie 1').fill('90');
    await fenêtre.getByRole('button', { name: 'Appliquer' }).click();
    await expect.poll(() => image(page).evaluate((i) => JSON.parse((i as HTMLElement).dataset.graphique!).type)).toBe('secteurs');
    await page.keyboard.press('Control+z');
    await expect.poll(() => image(page).evaluate((i) => JSON.parse((i as HTMLElement).dataset.graphique!).type)).toBe('colonnes');
    expect(await dessin(page)).toContain('Ventes 2026');
  });

  test('insère une forme, y écrit, change ses couleurs et la remplace', async ({ page }) => {
    await ouvrir(page, [p('Schéma'), p('Fin')]);
    await page.locator('.document p').first().click();
    await ongletDuRuban(page, 'insertion');
    await page.locator('[data-action="insert:shape"]').click();
    await expect(page.locator('[data-forme="libre"]')).toHaveCount(0);
    await page.locator('[data-forme="ellipse"]').click();
    const réglages = () => image(page).evaluate((i) => JSON.parse((i as HTMLElement).dataset.forme!));
    expect((await réglages()).id).toBe('ellipse');
    await page.locator('[data-action="shape:edit"]').click();
    const fenêtre = page.locator('dialog[open]');
    await fenêtre.getByLabel('Texte dans la forme').fill('Départ');
    await expect(fenêtre.locator('.forme-aperçu')).toContainText('Départ');
    await fenêtre.getByRole('button', { name: 'Valider' }).or(fenêtre.getByRole('button', { name: 'OK' })).or(fenêtre.getByRole('button', { name: 'Appliquer' })).first().click();
    await expect.poll(async () => (await réglages()).texte).toBe('Départ');
    expect(await dessin(page)).toContain('Départ');
    await page.locator('[data-action="shape:replace"]').click();
    await page.locator('[data-forme="rightArrow"]').click();
    expect(await réglages()).toMatchObject({ id: 'rightArrow', texte: 'Départ' });
  });
});
