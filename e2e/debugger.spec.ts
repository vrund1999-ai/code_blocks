import { expect, test } from './support/fixtures';
import { build } from './support/projects';

/** A button that adds 1 to `count` twice, one block after the other. */
function counter() {
  const b = build('Debug');
  const go = b.element('button', 'Go', { label: 'Go' });
  const count = b.variable('count', 'number', 0);
  const click = b.node('event.click', { element: go.id }, { x: 0, y: 0 });
  const first = b.node('action.changeVariable', { variable: count.id, amount: 1 }, { x: 320, y: 0 });
  const second = b.node('action.changeVariable', { variable: count.id, amount: 10 }, { x: 640, y: 0 });
  b.exec(click, 'next', first);
  b.exec(first, 'next', second);
  return { b, first, second };
}

test('a pause point holds the app, which can then be stepped through', async ({ appNoBoot: app, seed, page }) => {
  const { b, first, second } = counter();
  await seed(b.project);
  await app.goto();
  await app.tab('Logic');
  const block = (id: string) => page.locator(`.react-flow__node[data-id="${id}"] .block`);

  await block(first).locator('.block-title').click();
  await page.getByRole('checkbox', { name: 'Pause here when running' }).check();
  await expect(block(first).getByRole('img', { name: 'Pause point' })).toBeVisible();

  // Pressed on the Design tab, so pausing brings up the Logic tab.
  await app.tab('Design');
  await app.run();
  await app.designCanvas.getByRole('button', { name: 'Go' }).click();
  const bar = page.getByRole('region', { name: 'Debugger' });
  await expect(bar).toContainText('Paused before Change number by');
  await expect(block(first)).toHaveClass(/paused/);
  // The graph zooms in on it.
  await expect.poll(async () => (await block(first).boundingBox())!.width).toBeGreaterThan(150);
  const value = bar.locator('dd');
  await expect(value).toHaveText('0');

  await bar.getByRole('button', { name: '⤵ Step' }).click();
  await expect(value).toHaveText('1');
  await expect(block(second)).toHaveClass(/paused/);

  await bar.getByRole('button', { name: '▶ Continue' }).click();
  await expect(bar).toBeHidden();

  // It pauses again the next time, and Stop lets go of it.
  await app.logicPreview.getByRole('button', { name: 'Go' }).click();
  await expect(value).toHaveText('11');
  await app.stopButton.click();
  await expect(bar).toBeHidden();
  await expect(block(first).getByRole('img', { name: 'Pause point' })).toBeVisible();
});

test('pausing while already on the Logic tab zooms to the block', async ({ appNoBoot: app, seed, page }) => {
  const { b, first } = counter();
  await seed(b.project);
  // A narrow graph, where the whole app fits only when zoomed far out.
  await page.setViewportSize({ width: 1280, height: 800 });
  await app.goto();
  await app.tab('Logic');
  const block = page.locator(`.react-flow__node[data-id="${first}"]`);
  await block.locator('.block-title').click();
  await page.getByRole('checkbox', { name: 'Pause here when running' }).check();
  await app.run();
  const width = async () => (await block.boundingBox())!.width;
  expect(await width()).toBeLessThan(150);
  await app.logicPreview.getByRole('button', { name: 'Go' }).click();
  await expect.poll(width).toBeGreaterThan(150);
});

test('a pause point can be set and removed from a block’s menu', async ({ appNoBoot: app, seed, page }) => {
  const { b, first } = counter();
  await seed(b.project);
  await app.goto();
  await app.tab('Logic');
  const title = page.locator(`.react-flow__node[data-id="${first}"] .block-title`);
  const mark = page.getByRole('img', { name: 'Pause point' });

  await title.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pause here when running' }).click();
  await expect(mark).toBeVisible();
  await title.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove pause point' }).click();
  await expect(mark).toBeHidden();
});
