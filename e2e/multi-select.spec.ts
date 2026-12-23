import { expect, test } from './support/fixtures';
import type { AppPage } from './support/AppPage';

const corner = { position: { x: 4, y: 4 } };
const names = ['Title', 'Name Box', 'Say Hello', 'Greeting'];
const selected = (app: AppPage) => app.designCanvas.locator('.el-wrap.selected');

/** Selects Title, then adds Say Hello with Ctrl/⌘+click. */
async function pickTwo(app: AppPage) {
  await app.select('Title');
  await app.element('Say Hello').click({ ...corner, modifiers: ['ControlOrMeta'] });
  await expect(selected(app)).toHaveCount(2);
}

test('Ctrl+click and Shift+click add and remove elements, and Delete removes them all', async ({ app, page }) => {
  await pickTwo(app);
  await expect(app.inspector).toContainText('2 elements selected');
  await app.element('Greeting').click({ ...corner, modifiers: ['Shift'] });
  await expect(selected(app)).toHaveCount(3);
  await app.element('Greeting').click({ ...corner, modifiers: ['Shift'] });
  await expect(selected(app)).toHaveCount(2);

  await page.keyboard.press('Delete');
  await expect.poll(() => app.topLevelNames()).toEqual(['Name Box', 'Greeting']);
  await app.undoButton.click();
  await expect.poll(() => app.topLevelNames()).toEqual(names);
});

test('copies, pastes and duplicates the whole selection', async ({ app, page }) => {
  await pickTwo(app);
  await page.keyboard.press('ControlOrMeta+d');
  await expect
    .poll(() => app.topLevelNames())
    .toEqual(['Title', 'Title 2', 'Name Box', 'Say Hello', 'Say Hello 2', 'Greeting']);
  await app.undoButton.click();

  await pickTwo(app);
  await page.keyboard.press('ControlOrMeta+c');
  await expect(app.globalToasts.last()).toContainText('Copied 2 elements');
  await app.select('Greeting');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => app.topLevelNames()).toEqual([...names, 'Title 2', 'Say Hello 2']);
  await expect(selected(app)).toHaveCount(2);
});

test('the right-click menu acts on every selected element', async ({ app, page }) => {
  await pickTwo(app);
  await app.element('Title').click({ ...corner, button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions for 2 elements' });
  await menu.getByRole('menuitem', { name: 'Delete 2 elements' }).click();
  await expect.poll(() => app.topLevelNames()).toEqual(['Name Box', 'Greeting']);
});

test('dragging one of the selection moves them all', async ({ app }) => {
  await pickTwo(app);
  await app.pointerDrag(app.element('Title'), app.element('Greeting'), 'after');
  await expect.poll(() => app.topLevelNames()).toEqual(['Name Box', 'Greeting', 'Title', 'Say Hello']);
});

test('the Layers panel selects a run of rows with Shift, and Ctrl+A selects everything', async ({ app, page }) => {
  const layers = page.getByRole('tree', { name: 'Layers' });
  const row = (name: string) => layers.getByRole('treeitem', { name: new RegExp(name) });
  const picked = layers.locator('[aria-selected="true"]');

  await row('Title').click();
  await row('Say Hello').click({ modifiers: ['Shift'] });
  await expect(picked).toHaveCount(3);
  await page.keyboard.press('Shift+ArrowDown');
  await expect(picked).toHaveCount(4);
  await page.keyboard.press('Shift+ArrowUp');
  await expect(picked).toHaveCount(3);
  await row('Name Box').click({ modifiers: ['ControlOrMeta'] });
  await expect(picked).toHaveCount(2);

  await page.keyboard.press('Escape');
  await expect(picked).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
  await expect(picked).toHaveCount(4);
  await app.inspector.getByRole('button', { name: /Say Hello/ }).click();
  await expect(picked).toHaveCount(1);
});
