import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('the canvas lists accessibility problems, and fixing them clears the list', async ({ appNoBoot: app, seed, page }) => {
  const b = build('Checks');
  b.element('image', 'Image 1');
  b.element('text', 'Note', { text: 'Barely there', color: '#dddddd' });
  const size = b.element('dropdown', 'Dropdown 1');
  await seed(b.project);
  await app.goto();

  const button = app.designCanvas.getByRole('button', { name: /to check/ });
  const list = page.getByRole('list', { name: 'Accessibility problems' });
  await expect(button).toHaveText('♿ 3 to check');
  await button.click();
  await expect(list.getByRole('button')).toHaveCount(3);

  // Picking a problem selects the element, so it can be fixed in Settings.
  await list.getByRole('button', { name: /Dropdown 1/ }).click();
  await expect(app.inspectorField('Name').locator('input')).toHaveValue(size.name);
  await app.inspectorField('Spoken label').locator('input').fill('T-shirt size');
  await expect(app.designCanvas.getByRole('combobox', { name: 'T-shirt size' })).toBeVisible();
  await expect(button).toHaveText('♿ 2 to check');

  await app.select('Image 1');
  await app.inspectorField('Description').locator('input').fill('A red bicycle');
  await app.select('Note');
  await app.inspectorField('Color').getByRole('button', { name: /theme colour/ }).click();
  await expect(button).toHaveCount(0);
});

test('a problem on another screen opens that screen', async ({ appNoBoot: app, seed, page }) => {
  await seed(build('Checks').project);
  await app.goto();
  await expect(app.designCanvas.getByRole('button', { name: /to check/ })).toHaveCount(0);
  await app.screensPanel.getByRole('button', { name: /Add screen/ }).click();
  await app.paletteItem('Image').click();
  await app.screensPanel.getByText('Home').click();

  await app.designCanvas.getByRole('button', { name: /to check/ }).click();
  await page.getByRole('list', { name: 'Accessibility problems' }).getByRole('button', { name: /Image 1/ }).click();
  await expect(app.inspectorField('Name').locator('input')).toHaveValue('Image 1');
});
