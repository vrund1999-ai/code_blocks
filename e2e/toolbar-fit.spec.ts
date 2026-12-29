import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { build } from './support/projects';

/** Common laptop and tablet widths, down to the narrowest the toolbar is made for. */
const WIDTHS = [1600, 1440, 1366, 1280, 1180, 1100, 1024, 960, 900, 820, 768];

/** Toolbar controls that are cut off or off the screen. */
const cutOff = (page: Page) =>
  page.locator('.toolbar').evaluate((bar) =>
    [...bar.querySelectorAll<HTMLElement>('button, .save-status')]
      .filter((b) => !b.closest('.menu') && b.offsetParent !== null)
      .filter((b) => {
        const box = b.getBoundingClientRect();
        // The problem message is long, and ends in "…" rather than pushing the rest away.
        const clipped = !b.classList.contains('error-pill') && b.scrollWidth > b.clientWidth + 1;
        return clipped || box.right > window.innerWidth + 0.5 || box.left < 0;
      })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent!.trim()),
  );

async function expectAllToFit(page: Page) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => cutOff(page), `at ${width} px`).toEqual([]);
  }
}

test('every toolbar button is whole and on screen, down to tablet width', async ({ app, page }) => {
  await expect(app.runButton).toBeVisible();
  await expectAllToFit(page);
  // Buttons that shrink to their icon keep their names.
  for (const name of [/Projects/, /Design/, /Logic/, /Data/, /Export/, /Import/, /Server/, /Publish/, /Run/, /Sign in/]) {
    await expect(page.locator('.toolbar').getByRole('button', { name })).toBeVisible();
  }
});

test('it fits with wider lettering too, as some systems’ fonts are', async ({ app, page }) => {
  await expect(app.runButton).toBeVisible();
  await page.addStyleTag({ content: '.toolbar, .toolbar button { letter-spacing: 1.5px; }' });
  await expectAllToFit(page);
});

test('words come back when there is room again', async ({ app, page }) => {
  await expect(app.runButton).toBeVisible();
  const label = page.locator('.toolbar .tab .tool-label').first();
  const width = async () => (await label.boundingBox())!.width;
  await page.setViewportSize({ width: 800, height: 800 });
  await expect.poll(width).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1600, height: 800 });
  await expect.poll(width).toBeGreaterThan(20);
});

test('the save status is whole or just its icon, never a few letters', async ({ app, page }) => {
  await expect(app.runButton).toBeVisible();
  await app.projectName.fill('Something to save');
  await expect(app.saveStatus).toHaveText('Saved in this browser');
  await expectAllToFit(page);

  const words = app.saveStatus.locator('.status-words');
  const width = async () => (await words.boundingBox())!.width;
  await page.setViewportSize({ width: 1600, height: 800 });
  await expect.poll(width).toBeGreaterThan(100);
  await page.setViewportSize({ width: 900, height: 800 });
  await expect.poll(width).toBeLessThanOrEqual(1);
  // The words are still there to read on hover.
  await expect(app.saveStatus).toHaveAttribute('title', /Sign in to keep projects/);
});

test.describe('signed in', () => {
  test.use({ signedIn: true });

  test('it still fits with an account and a problem to show', async ({ appNoBoot: app, seed, page }) => {
    const b = build('A project with a rather long name');
    const go = b.element('button', 'Go', { label: 'Go' });
    // A block with no element picked, which shows a problem once it runs.
    b.exec(b.node('event.click', { element: go.id }), 'next', b.node('action.setText', { text: 'Hi' }));
    await seed(b.project);
    await app.goto();
    await app.run();
    await app.designCanvas.getByRole('button', { name: 'Go' }).click();
    await expect(page.locator('.error-pill')).toBeVisible();
    await expectAllToFit(page);
  });
});
