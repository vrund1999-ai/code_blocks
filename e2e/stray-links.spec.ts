import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('an element moved out of its List says why it shows nothing, and can be unlinked', async ({ appNoBoot: app, page, seed }) => {
  const b = build('Fruit');
  const fruit = b.variable('fruit', 'list', ['Apple']);
  const list = b.element('list', 'Fruit list');
  list.props.items = { kind: 'variable', variableId: fruit.id };
  const name = b.element('text', 'Fruit name', {}, list);
  name.props.text = { kind: 'item', field: '' };
  await seed(b.project);
  await app.goto();

  const layer = page.getByRole('treeitem', { name: /Fruit name/ });
  await app.select('Fruit name');
  await expect(layer).not.toContainText('not in a List');

  // Alt+Left in the layers panel moves it out of the List.
  await layer.focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(layer).toContainText('not in a List');
  await expect(app.inspectorField('Text').getByRole('alert')).toContainText('isn’t inside a List');

  await app.inspectorField('Text').getByRole('button', { name: 'Unlink' }).click();
  await expect(app.inspectorField('Text').getByRole('alert')).toHaveCount(0);
  await expect(layer).not.toContainText('not in a List');
});
