import { readFileSync } from 'node:fs';
import { expect, test } from './support/fixtures';
import { build, template } from './support/projects';

test.describe('variables', () => {
  test('adds, renames and retypes a variable', async ({ app }) => {
    const panel = app.variablesPanel;
    await panel.getByRole('button', { name: '+ Number' }).click();
    const item = panel.locator('.var-item').last();
    await expect(item.locator('.var-name')).toHaveText('my number');
    await expect(item.locator('.var-type')).toHaveText('Number');

    await item.getByLabel('Name').fill('score');
    await expect(item.locator('.var-name')).toHaveText('score');
    await item.getByLabel('Kind').selectOption('text');
    await expect(item.locator('.var-type')).toHaveText('Text');
  });

  test('new variables get unique names', async ({ app }) => {
    const panel = app.variablesPanel;
    await panel.getByRole('button', { name: '+ List' }).click();
    await panel.getByRole('button', { name: '+ List' }).click();
    await expect(panel.locator('.var-name')).toHaveText(['my list', 'my list 2']);
  });

  test('shows live values while the app runs', async ({ appNoBoot: app, seed }) => {
    await seed(template('counter'));
    await app.goto();
    await app.run();
    await app.designCanvas.getByRole('button', { name: '+ 1' }).click();
    await expect(app.variablesPanel.locator('.var-live')).toHaveText('= 1');
  });

  test('deleting a variable clears blocks that used it', async ({ app }) => {
    await app.loadTemplate('Counter');
    await app.tab('Logic');
    const picker = app.block('action.changeVariable').locator('select').first();
    await expect(picker.locator('option:checked')).toHaveText('count');

    const item = app.variablesPanel.locator('.var-item', { hasText: 'count' });
    await item.locator('.var-row').click();
    await item.getByRole('button', { name: 'Delete variable' }).click();
    await expect(app.variablesPanel.locator('.var-item')).toHaveCount(0);
    await expect(picker).toHaveValue('');
    await expect(app.block('action.changeVariable').locator('.block-problem')).toBeVisible();
  });
});

test.describe('screens', () => {
  test('adds, renames, switches and deletes screens', async ({ app, page }) => {
    const panel = app.screensPanel;
    await panel.getByRole('button', { name: '+ Add screen' }).click();
    await expect(panel.locator('.screen-item')).toHaveCount(2);
    await panel.locator('.screen-item').nth(1).click();
    await expect(panel.locator('.screen-item').nth(1)).toHaveClass(/active/);
    await expect(app.designCanvas.locator('.device-title')).toHaveText('Screen');

    await panel.locator('.screen-item').nth(1).locator('.screen-name').dblclick();
    const input = panel.locator('.screen-item').nth(1).locator('input');
    await input.fill('Settings');
    await input.press('Enter');
    await expect(panel.locator('.screen-name').nth(1)).toHaveText(/Settings/);
    await expect(app.designCanvas.locator('.device-title')).toHaveText('Settings');
    await expect(app.rootElement.locator('.empty-hint')).toBeVisible();

    await panel.locator('.screen-item').nth(1).getByTitle('Delete screen').click();
    await expect(panel.locator('.screen-item')).toHaveCount(1);
    await expect(page.locator('.screen-item button[title="Delete screen"]')).toHaveCount(0);
  });

  test('Go to screen navigates and fires that screen’s open event', async ({ appNoBoot: app, seed }) => {
    const b = build('Two Screens');
    const next = b.element('button', 'Next', { label: 'Next' });
    const details = b.addScreen('Details');
    const status = b.element('text', 'Status', { text: 'waiting' }, details.root);
    const click = b.node('event.click', { element: next.id });
    const go = b.node('action.goToScreen', { screen: details.id });
    const opened = b.node('event.screenLoad', { screen: details.id });
    const set = b.node('action.setText', { element: status.id, text: 'Loaded!' });
    b.exec(click, 'next', go);
    b.exec(opened, 'next', set);
    await seed(b.project);
    await app.goto();

    await app.run();
    await app.designCanvas.getByRole('button', { name: 'Next' }).click();
    await expect(app.designCanvas.locator('.el-text')).toHaveText('Loaded!');
    await app.stop();
    // The editor stays on the screen being designed.
    await expect(app.designCanvas.locator('.el-button')).toHaveText('Next');
  });

  test('Go back returns through the screens shown before, and does nothing on the first one', async ({
    appNoBoot: app,
    seed,
  }) => {
    const b = build('Three Screens');
    const opens = b.variable('opens', 'number', 0);
    const opened = b.element('text', 'Opened');
    opened.props.text = { kind: 'variable', variableId: opens.id };
    const next = b.element('button', 'Next', { label: 'Next' });
    const homeBack = b.element('button', 'Home Back', { label: 'Back' });
    const details = b.addScreen('Details');
    const more = b.element('button', 'More', { label: 'More' }, details.root);
    const detailsBack = b.element('button', 'Details Back', { label: 'Back' }, details.root);
    const settings = b.addScreen('Settings');
    b.element('text', 'Settings Title', { text: 'Settings here' }, settings.root);
    const settingsBack = b.element('button', 'Settings Back', { label: 'Back' }, settings.root);

    const homeOpened = b.node('event.screenLoad', { screen: b.screen.id });
    b.exec(homeOpened, 'next', b.node('action.changeVariable', { variable: opens.id, amount: 1 }));
    b.exec(b.node('event.click', { element: next.id }), 'next', b.node('action.goToScreen', { screen: details.id }));
    b.exec(b.node('event.click', { element: more.id }), 'next', b.node('action.goToScreen', { screen: settings.id }));
    for (const back of [homeBack, detailsBack, settingsBack]) {
      b.exec(b.node('event.click', { element: back.id }), 'next', b.node('action.goBack'));
    }
    await seed(b.project);
    await app.goto();

    await app.run();
    const canvas = app.designCanvas;
    await expect(canvas.locator('.el-text')).toHaveText('1');
    // Nowhere to go back to yet.
    await canvas.getByRole('button', { name: 'Back' }).click();
    await expect(canvas.getByRole('button', { name: 'Next' })).toBeVisible();
    await expect(canvas.locator('.el-text')).toHaveText('1');

    await canvas.getByRole('button', { name: 'Next' }).click();
    await canvas.getByRole('button', { name: 'More' }).click();
    await expect(canvas.locator('.el-text')).toHaveText('Settings here');
    await canvas.getByRole('button', { name: 'Back' }).click();
    await expect(canvas.getByRole('button', { name: 'More' })).toBeVisible();
    await canvas.getByRole('button', { name: 'Back' }).click();
    // Back on the first screen, whose open event runs again.
    await expect(canvas.getByRole('button', { name: 'Next' })).toBeVisible();
    await expect(canvas.locator('.el-text')).toHaveText('2');
    await canvas.getByRole('button', { name: 'Back' }).click();
    await expect(canvas.getByRole('button', { name: 'Next' })).toBeVisible();
    await expect(canvas.locator('.el-text')).toHaveText('2');
  });

  test('deleting an element clears blocks that pointed at it', async ({ app }) => {
    await app.select('Greeting');
    await app.page.keyboard.press('Delete');
    await app.tab('Logic');
    await expect(app.block('action.setText').locator('select').first()).toHaveValue('');
    await expect(app.block('action.setText').locator('.block-problem')).toContainText('no element picked');
  });
});

test('list items and record fields can be numbers or yes/no', async ({ app, page }) => {
  const panel = app.variablesPanel;
  await panel.getByRole('button', { name: '+ List' }).click();
  await panel.getByLabel('Items are').selectOption('number');
  const items = panel.getByRole('textbox', { name: 'Items' });
  await items.click();
  // Enter starts a new line, and a half-typed number is left alone.
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  await page.keyboard.type('-1.5');
  await expect(items).toHaveValue('3\n-1.5');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await expect(panel.getByRole('alert')).toHaveText('“two” isn’t a number, so it counts as 0.');

  await panel.getByRole('button', { name: '+ Record' }).click();
  await panel.getByRole('button', { name: '+ Add field' }).click();
  await panel.getByLabel('Field 1 value').fill('yes');
  await panel.getByLabel('Field 1 kind').selectOption('boolean');
  await expect(panel.getByLabel('Field 1 value')).toHaveValue('true');
  await app.waitForSave();

  // Saved as numbers and yes/no, and shown the same after a reload.
  await app.reload();
  await panel.locator('.var-row', { hasText: 'List' }).click();
  await expect(panel.getByLabel('Items are')).toHaveValue('number');
  await expect(items).toHaveValue('3\n-1.5\n0');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export/ }).click();
  const file = await (await download).path();
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { variables: { type: string; initial: unknown }[] };
  expect(saved.variables.find((v) => v.type === 'list')!.initial).toEqual([3, -1.5, 0]);
  expect(saved.variables.find((v) => v.type === 'record')!.initial).toEqual({ field: true });
});
