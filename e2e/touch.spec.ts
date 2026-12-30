import { expect, test } from './support/fixtures';

test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });

test('on a tablet the blocks have room, and the preview opens over them', async ({ app }) => {
  await app.loadTemplate('Counter');
  await app.tab('Logic');
  await expect(app.blocks.first()).toBeVisible();
  const canvas = app.page.locator('.logic-canvas');
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(300);
  await expect(app.logicPreview).toBeHidden();
  // The canvas's own buttons aren't covered by the one that brings the preview back.
  await app.page.getByRole('button', { name: /Explain/ }).tap({ trial: true });
  await app.page.getByRole('button', { name: '📱 Show preview' }).tap();
  await expect(app.logicPreview).toBeVisible();
});

test('holding a finger on an element or a block opens its menu', async ({ app, page }) => {
  await app.loadTemplate('Counter');
  await page.clock.install();
  /** A finger put down and held, without the menu event a mouse or Android would send. */
  const hold = async (target: ReturnType<typeof app.element>) => {
    const box = (await target.boundingBox())!;
    const at = { pointerType: 'touch', isPrimary: true, bubbles: true, clientX: box.x + 10, clientY: box.y + 10 };
    await target.dispatchEvent('pointerdown', at);
    await page.clock.runFor(600);
    await target.dispatchEvent('pointerup', at);
  };
  const menu = page.getByRole('menu');
  await hold(app.element('Plus'));
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Duplicate');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  await app.tab('Logic');
  await hold(app.blocks.first().locator('.block-header'));
  await expect(menu).toContainText('Delete');
});
