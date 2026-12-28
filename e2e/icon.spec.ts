import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('add an icon and change its picture, size, colour and description', async ({ appNoBoot: app, seed }) => {
  await seed(build('Empty').project);
  await app.goto();

  await app.paletteItem('Icon').click();
  await expect(app.inspectorField('Name').locator('input')).toHaveValue('Icon 1');
  const icon = app.designCanvas.locator('.el-icon');
  const path = icon.locator('svg path');
  const star = await path.getAttribute('d');
  await expect.poll(async () => (await icon.locator('svg').boundingBox())?.height).toBe(32);
  // Without a description it is decoration, so screen readers skip it.
  await expect(icon).toHaveAttribute('aria-hidden', 'true');

  await app.inspectorField('Picture').locator('select').selectOption('bell');
  await expect(path).not.toHaveAttribute('d', star!);
  await app.inspectorField('Size').locator('input').fill('64');
  await expect.poll(async () => (await icon.locator('svg').boundingBox())?.width).toBe(64);
  await app.inspectorField('Color').locator('input').fill('#ff0000');
  await expect(icon).toHaveCSS('color', 'rgb(255, 0, 0)');
  await app.inspectorField('Description').locator('input').fill('Alerts');
  await expect(app.designCanvas.getByRole('img', { name: 'Alerts' })).toBeVisible();
});

test('an icon linked to a variable follows it while the app runs, and can show an emoji', async ({ appNoBoot: app, seed }) => {
  const b = build('Icons');
  const picture = b.variable('picture', 'text', 'check');
  const icon = b.element('icon', 'Status', { alt: 'Status' });
  icon.props.icon = { kind: 'variable', variableId: picture.id };
  const change = b.element('button', 'Change', { label: 'Change' });
  const click = b.node('event.click', { element: change.id });
  b.exec(click, 'next', b.node('action.setVariable', { variable: picture.id, value: '🚀' }));
  await seed(b.project);
  await app.goto();
  await app.run();

  const status = app.designCanvas.getByRole('img', { name: 'Status' });
  await expect(status.locator('svg')).toBeVisible();
  await app.designCanvas.getByRole('button', { name: 'Change' }).click();
  await expect(status).toHaveText('🚀');
  await expect(status.locator('svg')).toHaveCount(0);
});
