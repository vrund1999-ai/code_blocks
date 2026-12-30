import { readFile } from 'node:fs/promises';
import { expect, test } from './support/fixtures';

test('an app downloaded as a web page runs by itself', async ({ app, page, context }, testInfo) => {
  // The first download builds the runtime, which takes a while on the dev server.
  test.slow();
  await app.loadTemplate('Counter');
  const menu = await app.openProjects();
  const waiting = page.waitForEvent('download');
  await menu.getByRole('button', { name: /Download as a web page/ }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('Counter.html');
  const file = testInfo.outputPath('counter.html');
  await download.saveAs(file);
  expect((await readFile(file, 'utf8')).startsWith('<!doctype html>')).toBe(true);

  // Opened straight from disk: nothing of the editor or a server is needed.
  const own = await context.newPage();
  const errors: string[] = [];
  own.on('pageerror', (e) => errors.push(e.message));
  await own.goto(`file://${file.replace(/\\/g, '/')}`);
  await expect(own).toHaveTitle('Counter');
  await own.getByRole('button', { name: '+ 1' }).click();
  await own.getByRole('button', { name: '+ 1' }).click();
  await expect(own.locator('.published-app')).toContainText('2');
  expect(errors).toEqual([]);
});
