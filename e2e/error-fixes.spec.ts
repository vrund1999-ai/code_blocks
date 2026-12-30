import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('a suggested fix fills in a block’s missing setting, and undo takes it back', async ({ appNoBoot: app, seed }) => {
  const b = build('Broken App');
  const button = b.element('button', 'Go', { label: 'Go' });
  const label = b.element('text', 'Greeting', { text: '' });
  const click = b.node('event.click', { element: button.id });
  const set = b.node('action.setText', { text: 'hi' });
  b.exec(click, 'next', set);
  await seed(b.project);
  await app.goto();

  await app.run();
  await app.designCanvas.locator('button.el-button').click();
  await app.errorPill.click();
  const block = app.block('action.setText');
  await block.getByRole('button', { name: `Use “${label.name}”` }).click();

  await expect(block.locator('.block-problem')).toHaveCount(0);
  await expect(app.errorPill).toBeHidden();
  await app.undoButton.click();
  await expect(block.locator('.block-problem')).toContainText('no element picked');
});

test('a block with nothing to pick offers to make it', async ({ app }) => {
  await app.tab('Logic');
  await app.addBlock('Add to list');
  const block = app.block('action.addToList');
  await block.getByRole('button', { name: 'Make a variable “my list” and use it' }).click();
  await expect(block.locator('.block-problem')).toHaveCount(0);
  await expect(block.getByLabel('List', { exact: true }).locator('option:checked')).toHaveText('my list');
});

test.describe('signed in', () => {
test.use({ signedIn: true });

test('a problem with no simple fix can be put to Claude', async ({ appNoBoot: app, seed, browserName }) => {
  test.fixme(browserName === 'firefox', 'QE-11: the click on a long-running handler never returns in Firefox automation');
  const b = build('Loop App');
  const count = b.variable('count', 'number', 0);
  const button = b.element('button', 'Go', { label: 'Go' });
  const click = b.node('event.click', { element: button.id });
  const repeat = b.node('flow.repeat', { times: 100000 });
  const inc = b.node('action.changeVariable', { variable: count.id, amount: 1 });
  b.exec(click, 'next', repeat);
  b.exec(repeat, 'body', inc);
  await seed(b.project);
  // Claude is stood in for; only the dialog is under test.
  await app.page.route('**/api/generate', (route) => route.fulfill({ json: { available: true, remaining: 3 } }));
  await app.goto();

  await app.run();
  await app.designCanvas.locator('button.el-button').click();
  await app.errorPill.click();
  await app.page.locator('.block.has-error').getByRole('button', { name: '✨ Ask Claude to fix it' }).click();

  const dialog = app.page.getByRole('dialog', { name: '🪄 Change this app' });
  // The request is written out, and only sent when the person says so.
  await expect(dialog.getByRole('textbox', { name: 'What should change?' })).toHaveValue(/Fix the .*too many steps/);
  await expect(dialog.getByRole('button', { name: 'Suggest changes' })).toBeEnabled();
});
});
