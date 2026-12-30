// What the editor and the templates look like (QE-8). The pictures to compare
// with were taken on Linux, where CI runs: fonts differ elsewhere, so these
// are skipped there. After a change to the looks on purpose, update them as the
// README describes.

import { expect, test } from './support/fixtures';
import { template } from './support/projects';

test.skip(({ browserName }) => process.platform !== 'linux' || browserName !== 'chromium', 'Baselines are for Chromium on Linux');

/** Small differences in how text is smoothed don't count. */
const CLOSE = { maxDiffPixelRatio: 0.01 };

for (const id of ['hello', 'counter', 'todo'] as const) {
  test(`the ${id} template, designed and as blocks`, async ({ appNoBoot: app, seed, page }) => {
    await seed(template(id));
    await app.goto();
    await expect(app.designCanvas.locator('.device')).toBeVisible();
    await expect(page).toHaveScreenshot(`${id}-design.png`, CLOSE);
    await app.tab('Logic');
    await expect(app.blocks.first()).toBeVisible();
    await expect(page).toHaveScreenshot(`${id}-logic.png`, CLOSE);
  });
}

test('the Data tab before there are tables', async ({ appNoBoot: app, seed, page }) => {
  await seed(template('blank'));
  await app.goto();
  await app.tab('Data');
  await expect(page).toHaveScreenshot('data-empty.png', CLOSE);
});
