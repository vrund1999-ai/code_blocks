import { expect, test } from './support/fixtures';
import { build } from './support/projects';

/** “Excite” as a value block, shown on screen when a button is clicked. */
function excite() {
  const b = build('Value blocks');
  const go = b.element('button', 'Go', { label: 'Go' });
  const label = b.element('text', 'Greeting', { text: 'nothing yet' });
  const click = b.node('event.click', { element: go.id }, { x: 0, y: 0 });
  const set = b.node('action.setText', { element: label.id }, { x: 420, y: 0 });
  const inputs = [{ id: 'w', name: 'word', type: 'text' }];
  const define = b.node('custom.define', { name: 'Excite', inputs, result: 'text', use: 'step' }, { x: 0, y: 260 });
  const back = b.node('custom.return', { value: 'Hooray' }, { x: 420, y: 260 });
  b.exec(click, 'next', set);
  b.exec(define, 'next', back);
  return b;
}

test('a block used as a value is offered for a dropped wire and works without arrows', async ({ appNoBoot: app, seed, page }) => {
  await seed(excite().project);
  await page.setViewportSize({ width: 1900, height: 1000 });
  await app.goto();
  await app.tab('Logic');
  const define = app.block('custom.define');
  await define.getByRole('combobox', { name: 'Used as' }).selectOption('value');

  // Drop a wire from the “Set text” value pin onto empty space.
  const pin = app.block('action.setText').locator('.react-flow__handle[data-handleid="text"]');
  const from = (await pin.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 120, from.y + 130, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('dialog', { name: 'Blocks that fit this wire' }).getByRole('button', { name: 'Excite' }).click();

  const value = app.block('custom.value');
  await expect(value.locator('.block-title')).toHaveText('Excite');
  await expect(value.locator('.react-flow__handle[data-handleid="in"]')).toHaveCount(0);
  await app.run();
  await app.logicPreview.getByRole('button', { name: 'Go' }).click();
  await expect(app.logicPreview).toContainText('Hooray');
});

test('a step inside a block that reads from outside it is pointed out', async ({ appNoBoot: app, seed }) => {
  const b = excite();
  const loop = b.node('flow.forEach', {}, { x: 0, y: 520 });
  const back = b.project.graph.nodes.find((n) => n.type === 'custom.return')!.id;
  b.project.graph.edges.push({ id: 'out', source: loop, sourcePin: 'item', target: back, targetPin: 'value', kind: 'data' });
  await seed(b.project);
  await app.goto();
  await app.tab('Logic');
  await expect(app.block('custom.return')).toContainText('from outside your block');
});
