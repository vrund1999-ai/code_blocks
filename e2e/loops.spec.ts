import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('Repeat while runs until its condition is false, and Stop loop ends a loop early', async ({ appNoBoot: app, seed }) => {
  const b = build('Loops');
  const n = b.variable('n', 'number', 0);
  const go = b.element('button', 'Go', { label: 'Go' });
  const out = b.element('text', 'Out', { text: '' });
  out.props.text = { kind: 'variable', variableId: n.id };

  // While n < 5: add 1. Then: repeat 100 times: add 10, stop.
  const click = b.node('event.click', { element: go.id });
  const loop = b.node('flow.while');
  const get = b.node('data.getVariable', { variable: n.id });
  const less = b.node('data.compare', { op: '<', b: 5 });
  const add = b.node('action.changeVariable', { variable: n.id });
  const repeat = b.node('flow.repeat', { times: 100 });
  const ten = b.node('action.changeVariable', { variable: n.id, amount: 10 });
  const stop = b.node('flow.stop');
  b.exec(click, 'next', loop);
  b.data(get, 'value', less, 'a');
  b.data(less, 'value', loop, 'condition');
  b.exec(loop, 'body', add);
  b.exec(loop, 'done', repeat);
  b.exec(repeat, 'body', ten);
  b.exec(ten, 'next', stop);
  await seed(b.project);
  await app.goto();

  await app.run();
  await app.designCanvas.getByRole('button', { name: 'Go' }).click();
  await expect(app.designCanvas.locator('.el-text')).toHaveText('15');
});
