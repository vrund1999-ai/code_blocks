import { expect, test } from './support/fixtures';

test.use({ viewport: { width: 1500, height: 900 } });

test('the preview’s edge can be dragged to any width, and the presets still work', async ({ app, page }) => {
  await expect(app.runButton).toBeVisible();
  const frame = app.designCanvas.locator('.device');
  const handle = page.getByRole('separator', { name: 'Preview width' });
  const width = async () => Math.round((await frame.boundingBox())!.width);
  const note = app.designCanvas.locator('.width-note');
  await expect(note).toBeHidden();

  // The frame is centred, so the edge follows the pointer as it widens from both sides.
  const from = (await handle.boundingBox())!;
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 100, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(width).toBe(590);
  await expect(note).toHaveText('590 px');
  await expect(app.designCanvas.locator('.canvas-toolbar .chip.active')).toHaveCount(0);

  // Never narrower than a small phone.
  await page.mouse.move(x + 100, y);
  await page.mouse.down();
  await page.mouse.move(0, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(width).toBe(280);

  await app.setDevice('Tablet');
  await expect(note).toBeHidden();
  await expect(app.designCanvas.locator('.canvas-toolbar .chip.active')).toHaveText('Tablet');
});

test('the arrow keys resize the preview, also while the app runs', async ({ app, page }) => {
  await app.run();
  const handle = page.getByRole('separator', { name: 'Preview width' });
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '400');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '450');
  await page.keyboard.press('ArrowLeft');
  await expect(app.designCanvas.locator('.width-note')).toHaveText('440 px');
});
