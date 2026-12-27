import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { AppPage } from './support/AppPage';

async function openHistory(app: AppPage, page: Page) {
  const menu = await app.openProjects();
  await menu.getByRole('button', { name: /Version history/ }).click();
  return page.getByRole('dialog', { name: '🕘 Version history' });
}

test.describe('signed in', () => {
  test.use({ signedIn: true });

  test('a version that was kept can be restored, and the restore undone', async ({ app, page }) => {
    await app.projectName.fill('Version one');
    await app.waitForSave();

    let history = await openHistory(app, page);
    await history.getByLabel('Keep the app as it is now').fill('Before the demo');
    await history.getByRole('button', { name: 'Keep' }).click();
    const versions = history.getByRole('list', { name: 'Versions' });
    await expect(versions.getByRole('listitem').first()).toContainText('Before the demo');
    await expect(versions.getByRole('listitem').first()).toContainText('Version one · 1 screen');
    await history.getByRole('button', { name: 'Close' }).click();

    // Change the app: a new name and one element fewer.
    await app.projectName.fill('Version two');
    await app.select('Name Box');
    await page.keyboard.press('Delete');
    await expect(app.element('Name Box')).toHaveCount(0);
    await app.waitForSave();

    history = await openHistory(app, page);
    await history.getByRole('button', { name: 'Restore “Before the demo”' }).click();
    await expect(history).toBeHidden();
    await expect(app.projectName).toHaveValue('Version one');
    await expect(app.element('Name Box')).toBeVisible();
    await app.waitForSave();

    await app.undoButton.click();
    await expect(app.projectName).toHaveValue('Version two');
    await expect(app.element('Name Box')).toHaveCount(0);
    await app.waitForSave();

    // What was replaced was kept too, and it all survives a reload.
    await app.reload();
    history = await openHistory(app, page);
    await expect(history.getByRole('list', { name: 'Versions' })).toContainText('Before restoring');
    await history.getByRole('button', { name: 'Restore “Before restoring”' }).click();
    await expect(app.projectName).toHaveValue('Version two');
  });
});

test('signed out, version history says to sign in', async ({ app, page }) => {
  const history = await openHistory(app, page);
  await expect(history).toContainText('Sign in first');
  await history.getByRole('button', { name: 'Close' }).click();
  await expect(history).toBeHidden();
});
