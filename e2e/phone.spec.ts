import { expect, test } from './support/fixtures';
import { template } from './support/projects';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

test('on a phone the whole toolbar is reachable and the panels are drawers', async ({ appNoBoot: app, seed, page }) => {
  await seed(template('counter'));
  await app.goto();
  // Nothing is off the side of the screen.
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await wide()).toBeLessThanOrEqual(390);
  await expect(app.runButton).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /Sign in/ })).toBeInViewport({ ratio: 1 });
  const panels = page.getByRole('navigation', { name: 'Panels' });
  await expect(app.inspector).toBeHidden();

  // Add an element from the drawer, which closes on it, then open its settings.
  await panels.getByRole('button', { name: '＋ Add' }).tap();
  await page.getByRole('complementary', { name: 'Elements, screens and variables' }).getByRole('button', { name: 'Divider' }).tap();
  await expect(page.getByRole('complementary', { name: 'Elements, screens and variables' })).toBeHidden();
  await panels.getByRole('button', { name: '⚙ Settings' }).tap();
  await expect(app.inspector).toContainText('Divider');
  await page.getByRole('button', { name: 'Close panel' }).tap({ position: { x: 20, y: 200 } });
  await expect(app.inspector).toBeHidden();

  // The blocks get the whole width, with their own drawer.
  await page.locator('button.tab', { hasText: 'Logic' }).tap();
  await expect(app.blocks.first()).toBeVisible();
  await expect.poll(async () => (await page.locator('.logic-canvas').boundingBox())!.width).toBeGreaterThan(380);
  await panels.getByRole('button', { name: '＋ Blocks' }).tap();
  await expect(page.getByRole('complementary', { name: 'Blocks and variables' })).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(390);
});

test.describe('on a first visit', () => {
  test.use({ tutorial: true });

  test('the tutorial’s offer covers neither the panel buttons nor an open menu', async ({ appNoBoot: app, page }) => {
    await app.goto();
    const offer = page.getByRole('dialog', { name: /Build your first app/ });
    await expect(offer).toBeVisible();
    // A tap fails if something else is on top of what's tapped.
    const panels = page.getByRole('navigation', { name: 'Panels' });
    await panels.getByRole('button', { name: '＋ Add' }).tap({ timeout: 5000 });
    await panels.getByRole('button', { name: '＋ Add' }).tap();
    await app.openProjects();
    await page.getByRole('button', { name: /^Blank app/ }).tap({ timeout: 5000 });
    await expect(app.projectName).toHaveValue('My App');
  });
});
