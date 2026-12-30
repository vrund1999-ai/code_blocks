import { expect, test } from './support/fixtures';
import { build } from './support/projects';

/** A button that keeps a value in a local variable and shows it. */
function greeter() {
  const b = build('Locals');
  const go = b.element('button', 'Go', { label: 'Go' });
  const click = b.node('event.click', { element: go.id });
  const set = b.node('action.setLocal', { name: 'greeting', value: 'Hello there' });
  const show = b.node('action.toast');
  const read = b.node('data.getLocal', { name: 'greeting' });
  b.exec(click, 'next', set);
  b.exec(set, 'next', show);
  b.data(read, 'value', show, 'message');
  return { b, show };
}

test('a local variable is set, read, and watched while paused', async ({ appNoBoot: app, seed, page }) => {
  const { b, show } = greeter();
  await seed(b.project);
  await app.goto();
  await app.tab('Logic');
  await page.locator(`.react-flow__node[data-id="${show}"] .block-title`).click();
  await page.getByRole('checkbox', { name: 'Pause here when running' }).check();

  await app.run();
  await app.logicPreview.getByRole('button', { name: 'Go' }).click();
  const bar = page.getByRole('region', { name: 'Debugger' });
  await expect(bar.getByLabel('Variables now')).toContainText('greeting (this run)');
  await expect(bar.getByLabel('Variables now')).toContainText('Hello there');

  await bar.getByRole('button', { name: '▶ Continue' }).click();
  await expect(app.toasts(app.logicPreview)).toHaveText('Hello there');
});
