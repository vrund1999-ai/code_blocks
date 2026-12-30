import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('a large graph keeps only the blocks on screen in the page, and panning brings in the rest', async ({ appNoBoot: app, seed, page }) => {
  const b = build('Big graph');
  b.variable('count', 'number', 0);
  // One tall column, far longer than the canvas can show even zoomed all the way out.
  const ids = Array.from({ length: 200 }, (_, i) => b.node('data.setVariable', {}, { x: 0, y: i * 200 }));
  await seed(b.project);
  await app.goto();
  await app.tab('Logic');
  await expect(app.blocks.first()).toBeVisible();
  const first = page.locator(`.react-flow__node[data-id="${ids[0]}"]`);
  await expect(first).toHaveCount(0);
  await expect.poll(() => app.blocks.count()).toBeLessThan(150);

  // Drag the canvas downwards, again and again, to reach the top of the column.
  const pane = (await page.locator('.react-flow__pane').boundingBox())!;
  const x = pane.x + 40;
  await expect(async () => {
    await page.mouse.move(x, pane.y + 80);
    await page.mouse.down();
    await page.mouse.move(x, pane.y + pane.height - 40, { steps: 5 });
    await page.mouse.up();
    await expect(first).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 20_000 });
});
