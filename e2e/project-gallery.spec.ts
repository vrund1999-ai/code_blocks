import { expect, test } from './support/fixtures';

test('the gallery shows each project with a picture, and searches and opens them', async ({ app, page }) => {
  await app.loadTemplate('Counter');
  await app.waitForSave();
  await app.loadTemplate('To-do List');
  await app.waitForSave();

  const menu = await app.openProjects();
  await menu.getByRole('button', { name: /All projects/ }).click();
  const gallery = page.getByRole('dialog', { name: /All projects/ });
  const cards = gallery.getByRole('list', { name: 'Projects' }).getByRole('button');
  await expect(cards.filter({ hasText: 'To-do List' })).toContainText('Open now');
  await expect(cards.filter({ hasText: 'Counter' }).locator('.thumb-button').first()).toBeVisible();

  await gallery.getByLabel('Search projects').fill('count');
  await expect(cards).toHaveCount(1);
  await gallery.getByLabel('Search projects').fill('zzz');
  await expect(gallery).toContainText('No project has that in its name.');
  await gallery.getByLabel('Search projects').fill('count');
  await cards.first().click();
  await expect(gallery).toBeHidden();
  await expect(app.projectName).toHaveValue('Counter');
});

test.describe('signed in', () => {
  test.use({ signedIn: true });

  test('account projects get their pictures too', async ({ app, page }) => {
    await app.loadTemplate('Counter');
    await app.waitForSave();
    await app.loadTemplate('To-do List');
    await app.waitForSave();
    const menu = await app.openProjects();
    await menu.getByRole('button', { name: /All projects/ }).click();
    const counter = page.getByRole('dialog', { name: /All projects/ }).getByRole('button').filter({ hasText: 'Counter' });
    await expect(counter.locator('.thumb-button').first()).toBeVisible();
    await counter.click();
    await expect(app.projectName).toHaveValue('Counter');
  });
});
