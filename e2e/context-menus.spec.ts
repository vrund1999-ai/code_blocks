import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

const menu = (page: Page) => page.getByRole('menu');
const item = (page: Page, name: string) => menu(page).getByRole('menuitem', { name, exact: true });
const names = ['Title', 'Name Box', 'Say Hello', 'Greeting'];

test.describe('Design tab', () => {
  test('right-clicking an element selects it and acts on it', async ({ app, page }) => {
    await app.element('Say Hello').click({ button: 'right', position: { x: 4, y: 4 } });
    await expect(page.getByRole('menu', { name: 'Actions for Say Hello' })).toBeVisible();
    await expect(app.inspectorField('Name').locator('input')).toHaveValue('Say Hello');
    await expect(item(page, 'Paste')).toBeDisabled();
    await item(page, 'Duplicate').click();
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => app.topLevelNames()).toEqual(['Title', 'Name Box', 'Say Hello', 'Say Hello 2', 'Greeting']);

    await app.element('Greeting').click({ button: 'right', position: { x: 4, y: 4 } });
    await item(page, 'Cut').click();
    await app.element('Title').click({ button: 'right', position: { x: 4, y: 4 } });
    await item(page, 'Paste').click();
    await expect
      .poll(() => app.topLevelNames())
      .toEqual(['Title', 'Greeting', 'Name Box', 'Say Hello', 'Say Hello 2']);

    await app.element('Greeting').click({ button: 'right', position: { x: 4, y: 4 } });
    await item(page, 'Move down').click();
    await expect
      .poll(() => app.topLevelNames())
      .toEqual(['Title', 'Name Box', 'Greeting', 'Say Hello', 'Say Hello 2']);

    await app.element('Greeting').click({ button: 'right', position: { x: 4, y: 4 } });
    await item(page, 'Delete').click();
    await expect.poll(() => app.topLevelNames()).toEqual(['Title', 'Name Box', 'Say Hello', 'Say Hello 2']);
  });

  test('the Layers panel has the same menu, with Rename, and works from the keyboard', async ({ app: _, page }) => {
    const layers = page.getByRole('tree', { name: 'Layers' });
    await layers.getByRole('treeitem', { name: /Title/ }).click({ button: 'right' });
    await item(page, 'Rename').click();
    const input = layers.getByRole('textbox', { name: 'Element name' });
    await expect(input).toBeFocused();
    await input.fill('Heading');
    await input.press('Enter');
    const row = layers.getByRole('treeitem', { name: /Heading/ });
    await expect(row).toBeVisible();

    await row.click();
    await page.keyboard.press('Shift+F10');
    await expect(item(page, 'Cut')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item(page, 'Copy')).toBeFocused();
    await page.keyboard.press('End');
    await expect(item(page, 'Delete')).toBeFocused();
    // The editor's own shortcuts wait while the menu is open.
    await page.keyboard.press('Delete');
    await expect(row).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
    await expect(row).toBeFocused();
    await expect(row).toHaveAttribute('aria-selected', 'true');
  });

  test('clicking elsewhere closes the menu, and the screen can only be pasted into', async ({ app, page }) => {
    await app.select('Title');
    await page.keyboard.press('ControlOrMeta+c');
    await page.getByRole('tree', { name: 'Layers' }).getByRole('treeitem', { name: /\(screen\)/ }).click({ button: 'right' });
    await expect(menu(page).getByRole('menuitem')).toHaveCount(1);
    await item(page, 'Paste').click();
    await expect.poll(() => app.topLevelNames()).toEqual([...names, 'Title 2']);

    await app.element('Title').click({ button: 'right', position: { x: 4, y: 4 } });
    await app.projectName.click();
    await expect(menu(page)).toBeHidden();
  });
});

test.describe('Logic tab', () => {
  test('a block’s menu duplicates, disconnects and deletes it', async ({ app, page }) => {
    await app.tab('Logic');
    await expect(app.edges).toHaveCount(3);
    const setText = app.block('action.setText');
    await setText.locator('.block-title').click({ button: 'right' });
    await expect(page.getByRole('menu', { name: 'Actions for this block' })).toBeVisible();
    await item(page, 'Disconnect').click();
    await expect(app.edges).toHaveCount(1);
    await app.undoButton.click();
    await expect(app.edges).toHaveCount(3);

    await setText.locator('.block-title').click({ button: 'right' });
    await item(page, 'Duplicate').click();
    await expect(app.blocks).toHaveCount(5);

    await app.blocksOfType('action.setText').nth(1).locator('.block-title').click({ button: 'right' });
    await item(page, 'Delete').click();
    await expect(app.blocks).toHaveCount(4);
  });

  test('acts on all the selected blocks, and pastes them where the empty space is clicked', async ({ app, page }) => {
    await app.tab('Logic');
    const a = (await app.block('event.click').boundingBox())!;
    const b = (await app.block('action.setText').boundingBox())!;
    await page.keyboard.down('Shift');
    await page.mouse.move(a.x - 15, a.y - 15);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width + 15, Math.max(a.y + a.height, b.y + b.height) + 10, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(2);
    await page.mouse.click(a.x + 20, a.y + 10, { button: 'right' });
    await expect(page.getByRole('menu', { name: 'Actions for 2 blocks' })).toBeVisible();
    await item(page, 'Copy').click();

    const canvas = (await page.locator('.logic-canvas').boundingBox())!;
    const spot = { x: canvas.x + canvas.width / 2, y: canvas.y + 40 };
    await page.mouse.click(spot.x, spot.y, { button: 'right' });
    await item(page, 'Paste here').click();
    await expect(app.blocks).toHaveCount(6);
    // The copies' top-left corner is where the menu was opened.
    await expect
      .poll(async () => {
        const boxes = await page.locator('.react-flow__node.selected').evaluateAll((els) =>
          els.map((e) => e.getBoundingClientRect()),
        );
        return [Math.min(...boxes.map((r) => r.x)), Math.min(...boxes.map((r) => r.y))].map(Math.round);
      })
      .toEqual([Math.round(spot.x), Math.round(spot.y)]);
  });

  test('a wire can be deleted, and Shift+F10 opens a block’s menu', async ({ app, page }) => {
    await app.tab('Logic');
    await app.edges.first().click({ button: 'right', force: true });
    await item(page, 'Delete wire').click();
    await expect(app.edges).toHaveCount(2);

    await app.block('data.join').locator('.block-title').click();
    await page.keyboard.press('Shift+F10');
    await item(page, 'Delete').click();
    await expect(app.blocksOfType('data.join')).toHaveCount(0);
  });

  test('a block’s text fields keep the browser’s own menu', async ({ app, page }) => {
    await app.tab('Logic');
    await app.block('data.join').locator('.pin-row.in input').first().click({ button: 'right' });
    await expect(menu(page)).toBeHidden();
  });
});
