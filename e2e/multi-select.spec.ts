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

test('dragging one of the selection moves them all', async ({ app, browserName }) => {
  test.fixme(browserName === 'webkit', 'QE-11: these drops often don’t register in WebKit');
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

/** Drags a box from a point of the canvas to another. */
async function dragBox(app: AppPage, from: { x: number; y: number }, to: { x: number; y: number }) {
  await app.page.mouse.move(from.x, from.y);
  await app.page.mouse.down();
  await app.page.mouse.move(to.x, to.y, { steps: 8 });
  await app.page.mouse.up();
}

test('dragging a box over empty canvas selects what it touches', async ({ app, page }) => {
  const canvas = (await app.designCanvas.locator('.canvas-scroll').boundingBox())!;
  const title = (await app.element('Title').boundingBox())!;
  const nameBox = (await app.element('Name Box').boundingBox())!;
  const hello = (await app.element('Say Hello').boundingBox())!;

  // From beside the screen, across the first two elements.
  const beside = { x: canvas.x + 8, y: title.y + 2 };
  await dragBox(app, beside, { x: title.x + 30, y: nameBox.y + nameBox.height / 2 });
  await expect(selected(app)).toHaveCount(2);
  await expect(app.inspector).toContainText('2 elements selected');

  // With Shift they are added to what is selected.
  await page.keyboard.down('Shift');
  await dragBox(app, { x: canvas.x + 8, y: hello.y + 2 }, { x: hello.x + 30, y: hello.y + 6 });
  await page.keyboard.up('Shift');
  await expect(selected(app)).toHaveCount(3);

  // A plain click beside the screen still clears it.
  await page.mouse.click(canvas.x + 8, hello.y);
  await expect(selected(app)).toHaveCount(0);

  // The screen's own background is empty space too.
  const screen = (await app.rootElement.boundingBox())!;
  const greeting = (await app.element('Greeting').boundingBox())!;
  await dragBox(app, { x: screen.x + screen.width / 2, y: greeting.y + greeting.height + 40 }, { x: title.x + 20, y: title.y + 5 });
  await expect(selected(app)).toHaveCount(4);
});

test('a click straight after a drag is not mistaken for part of it', async ({ app, page }) => {
  const canvas = (await app.designCanvas.locator('.canvas-scroll').boundingBox())!;
  const title = (await app.element('Title').boundingBox())!;
  // Timers are held back, as in a busy browser that gets to the next click first.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);

  await dragBox(app, { x: canvas.x + 8, y: title.y + 2 }, { x: title.x + 30, y: title.y + 6 });
  await expect(selected(app)).toHaveCount(1);
  await page.mouse.click(canvas.x + 8, title.y + 2);
  await expect(selected(app)).toHaveCount(0);
});

test('a setting changed with several elements selected changes on all of them', async ({ app }) => {
  await pickTwo(app);
  const font = app.inspectorField('Font').locator('select');
  await font.selectOption('mono');
  for (const name of ['Title', 'Say Hello']) await expect(app.element(name).locator('> :not(.el-tag)')).toHaveCSS('font-family', /monospace/);

  const width = app.inspectorField('Width').locator('input');
  await width.fill('150');
  await expect(app.element('Say Hello').locator('> :not(.el-tag)')).toHaveCSS('width', '150px');
  await expect(app.element('Title').locator('> :not(.el-tag)')).toHaveCSS('width', '150px');

  // Only what both have is offered, and a setting that differs says so.
  await expect(app.inspectorField('Label')).toHaveCount(0);
  await app.select('Title');
  await width.fill('200');
  await pickTwo(app);
  await expect(width).toHaveValue('');
  await expect(width).toHaveAttribute('placeholder', 'Mixed');
});
