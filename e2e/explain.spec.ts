import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('the logic is explained in plain English, and a line goes to its block', async ({ appNoBoot: app, seed }) => {
  const b = build('Score App');
  const go = b.element('button', 'Go', { label: 'Go' });
  const reset = b.element('button', 'Reset', { label: 'Reset' });
  const result = b.element('text', 'Result', { text: '' });
  const score = b.variable('score', 'number', 0);
  const click = b.node('event.click', { element: go.id }, { x: 0, y: 0 });
  const add = b.node('action.changeVariable', { variable: score.id, amount: 5 }, { x: 300, y: 0 });
  const show = b.node('action.setText', { element: result.id }, { x: 600, y: 0 });
  const get = b.node('data.getVariable', { variable: score.id }, { x: 300, y: 200 });
  const again = b.node('event.click', { element: reset.id }, { x: 0, y: 400 });
  const zero = b.node('action.setVariable', { variable: score.id, value: '0' }, { x: 300, y: 400 });
  b.exec(click, 'next', add);
  b.exec(add, 'next', show);
  b.data(get, 'value', show, 'text');
  b.exec(again, 'next', zero);
  await seed(b.project);
  await app.goto();
  await app.tab('Logic');

  const explain = app.page.getByRole('button', { name: '📖 Explain' });
  const dialog = app.page.getByRole('dialog', { name: '📖 What your app does' });
  await explain.click();
  await expect(dialog.getByRole('listitem')).toHaveText([
    'When “Go” is clicked:',
    'Add 5 to “score”',
    'Set the text of “Result” to “score”',
    'When “Reset” is clicked:',
    'Set “score” to “0”',
  ]);

  // A line goes to its block, which is then the one explained.
  await dialog.getByRole('button', { name: 'Set “score” to “0”' }).click();
  await expect(dialog).toBeHidden();
  await expect(app.inspector.locator('.title')).toHaveText('Set variable');

  await explain.click();
  await expect(dialog.getByRole('listitem')).toHaveText(['When “Reset” is clicked:', 'Set “score” to “0”']);
  await dialog.getByRole('button', { name: 'Show everything' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(5);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});
