import { expect, test } from './support/fixtures';
import { build } from './support/projects';

test('a block can be made, used from My blocks, and run with its own input and result', async ({ appNoBoot: app, seed, page }) => {
  const b = build('Own blocks');
  const button = b.element('button', 'Go', { label: 'Go' });
  const label = b.element('text', 'Greeting', { text: 'nothing yet' });
  b.node('event.click', { element: button.id }, { x: 0, y: 0 });
  b.node('action.setText', { element: label.id }, { x: 700, y: 0 });
  await seed(b.project);
  // Wide enough that no dot ends up under the minimap.
  await page.setViewportSize({ width: 1900, height: 1000 });
  await app.goto();
  await app.tab('Logic');
  await expect(app.blocks).toHaveCount(2);

  // Make “Shout”, which takes a word and gives it back.
  await app.addBlock('Define block');
  const define = app.block('custom.define');
  await define.getByRole('textbox', { name: 'Name', exact: true }).fill('Shout');
  await define.getByRole('button', { name: '+ Add input' }).click();
  await define.getByRole('textbox', { name: 'Input 1 name' }).fill('word');
  await define.getByRole('combobox', { name: 'Gives back' }).selectOption('text');
  await app.addBlock('Give back');
  await app.addBlock('Shout');
  const use = app.block('custom.call');
  await expect(use.locator('.block-title')).toHaveText('Shout');
  await use.getByRole('textbox', { name: 'word' }).fill('HELLO');

  await page.getByRole('button', { name: '✨ Tidy up' }).click();
  // Wait for the view to stop moving before dragging wires across it.
  const view = page.locator('.react-flow__viewport');
  let last: string | null = null;
  await expect
    .poll(
      async () => {
        const before = last;
        last = await view.getAttribute('style');
        return last === before;
      },
      { intervals: [200] },
    )
    .toBe(true);
  await app.fitView();
  const give = app.block('custom.return');
  await app.connect(define, 'next', give, 'in');
  await app.connect(define, (await define.locator('[data-handleid^="p_"]').getAttribute('data-handleid'))!, give, 'value');
  await app.connect(app.block('event.click'), 'next', use, 'in');
  await app.connect(use, 'next', app.block('action.setText'), 'in');
  await app.connect(use, 'result', app.block('action.setText'), 'text');
  await expect(app.edges).toHaveCount(5);

  await app.runButton.click();
  const preview = app.logicPreview;
  await preview.getByRole('button', { name: 'Go' }).click();
  await expect(preview.locator('.el-text')).toHaveText('HELLO');
  await app.stopButton.click();

  // Renaming the block renames its uses; deleting the definition says so on them.
  await define.getByRole('textbox', { name: 'Name', exact: true }).fill('Say it');
  await expect(use.locator('.block-title')).toHaveText('Say it');
  await define.locator('.block-title').click();
  await page.keyboard.press('Delete');
  await expect(use.getByText('“Say it” isn’t defined any more.')).toBeVisible();
});
