import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { build } from './support/projects';

const notes = (page: Page) => page.locator('.react-flow__node-note');
const frames = (page: Page) => page.locator('.react-flow__node-frame');
const box = async (l: Locator) => (await l.boundingBox())!;

/** Drags a frame by the empty end of its title strip. */
async function dragFrame(page: Page, frame: Locator, dx: number, dy: number) {
  const b = await box(frame.locator('.note-header'));
  await page.mouse.move(b.x + b.width - 25, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 25 + dx, b.y + b.height / 2 + dy, { steps: 10 });
  await page.mouse.up();
}

/** Two blocks, far enough apart that a frame around one doesn't hold the other. */
function twoBlocks() {
  const b = build('Commented');
  b.node('event.timer', { seconds: 5 }, { x: 0, y: 0 });
  b.node('action.toast', {}, { x: 500, y: 0 });
  return b.project;
}

test.beforeEach(async ({ appNoBoot: app, seed }) => {
  await seed(twoBlocks());
  await app.goto();
  await app.tab('Logic');
  await expect(app.blocks).toHaveCount(2);
});

test('a comment can be added, written in and deleted, and Undo brings it back', async ({ appNoBoot: app, page }) => {
  await page.getByRole('button', { name: '💬 Comment' }).click();
  const text = page.getByRole('textbox', { name: 'Comment text' });
  await expect(text).toBeFocused();
  await page.keyboard.type('Says hello every 5 seconds');
  await app.tab('Design');
  await app.tab('Logic');
  await expect(text).toHaveValue('Says hello every 5 seconds');

  await notes(page).locator('.note-header').click();
  await page.keyboard.press('Delete');
  await expect(notes(page)).toHaveCount(0);
  await expect(app.blocks).toHaveCount(2);
  await app.undoButton.click();
  await expect(text).toHaveValue('Says hello every 5 seconds');
});

test('a group frame moves what is inside it, and removing it keeps the blocks', async ({ appNoBoot: app, page }) => {
  const timer = app.block('event.timer');
  const toast = app.block('action.toast');
  await timer.locator('.block-title').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Group this block' }).click();
  const title = page.getByRole('textbox', { name: 'Group title' });
  await expect(title).toBeFocused();
  await page.keyboard.type('Greeting');
  const frame = frames(page);

  const [t0, o0, f0] = [await box(timer), await box(toast), await box(frame)];
  await dragFrame(page, frame, 40, 90);
  await expect.poll(async () => Math.round((await box(timer)).y - t0.y)).toBeGreaterThan(60);
  const [t1, o1, f1] = [await box(timer), await box(toast), await box(frame)];
  expect(Math.round(t1.x - t0.x)).toBe(Math.round(f1.x - f0.x));
  expect(Math.round(t1.y - t0.y)).toBe(Math.round(f1.y - f0.y));
  expect(o1).toEqual(o0);

  // The frame and its block go back together.
  await app.undoButton.click();
  await expect.poll(() => box(timer)).toEqual(t0);
  await expect.poll(() => box(frame)).toEqual(f0);

  await frame.locator('.note-header').click({ button: 'right', position: { x: f0.width - 25, y: 10 } });
  await page.getByRole('menuitem', { name: 'Remove group, keep blocks' }).click();
  await expect(frame).toHaveCount(0);
  await expect(app.blocks).toHaveCount(2);
});

test('empty space inside a frame works like the canvas, and Tidy up keeps blocks in their frame', async ({ appNoBoot: app, page }) => {
  const timer = app.block('event.timer');
  await timer.locator('.block-title').click();
  await page.getByRole('button', { name: '▢ Group' }).click();
  const frame = frames(page);
  await expect(frame).toHaveCount(1);

  const f = await box(frame);
  await page.mouse.click(f.x + 8, f.y + f.height - 8, { button: 'right' });
  await expect(page.getByRole('menu', { name: 'Actions for the canvas' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Add comment here' }).click();
  await expect(notes(page)).toHaveCount(1);

  await page.getByRole('button', { name: '✨ Tidy up' }).click();
  await expect(async () => {
    const [outer, inner] = [await box(frame), await box(timer)];
    const other = await box(app.block('action.toast'));
    expect(inner.x).toBeGreaterThan(outer.x);
    expect(inner.y).toBeGreaterThan(outer.y);
    expect(inner.x + inner.width).toBeLessThan(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height);
    expect(other.y).toBeGreaterThan(inner.y + inner.height);
  }).toPass();
});
