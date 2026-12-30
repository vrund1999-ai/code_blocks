import { expect, test } from './support/fixtures';
import { build } from './support/projects';

/** A button that restyles a text when clicked. */
function sized() {
  const b = build('Sizes');
  const label = b.element('text', 'Label', { text: 'Half', width: '50%' });
  const go = b.element('button', 'Go', { label: 'Go' });
  const click = b.node('event.click', { element: go.id });
  const wide = b.node('action.setStyle', { element: label.id, style: 'width', value: 'fill' });
  const paint = b.node('action.setStyle', { element: label.id, style: 'background', value: '#ffe066' });
  b.exec(click, 'next', wide);
  b.exec(wide, 'next', paint);
  return b;
}

test('a share of the width looks the same designed and running, and blocks can restyle it', async ({ appNoBoot: app, seed }) => {
  await seed(sized().project);
  await app.goto();
  const root = app.designCanvas.locator('.el-container.root');
  const text = app.designCanvas.locator('.el-text').first();
  /** The text's width as a share of the room inside the screen. */
  const share = () =>
    root.evaluate((r) => {
      const s = getComputedStyle(r);
      const room = r.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      return Math.round((100 * r.querySelector<HTMLElement>('.el-text')!.offsetWidth) / room);
    });
  await expect.poll(share).toBe(50);

  await app.run();
  await expect.poll(share).toBe(50);
  await app.designCanvas.getByRole('button', { name: 'Go' }).click();
  await expect.poll(share).toBe(100);
  await expect(text).toHaveCSS('background-color', 'rgb(255, 224, 102)');
  await app.stop();
  await expect.poll(share).toBe(50);
});

test('a size that means nothing is pointed out', async ({ appNoBoot: app, seed }) => {
  await seed(sized().project);
  await app.goto();
  await app.element('Label').click();
  const width = app.inspector.getByLabel('Width', { exact: true });
  await width.fill('half');
  await expect(app.inspector).toContainText('Type a number, a share like 50%, or fill.');
  await width.fill('25%');
  await expect(app.inspector).not.toContainText('Type a number, a share like 50%');
});
