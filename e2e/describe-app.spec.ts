import type { Page } from '@playwright/test';
import { allowFailedRequestErrors } from './support/api';
import { expect, test } from './support/fixtures';

// Claude is stood in for: these tests check what the editor does with its answer.
const app_ = {
  name: 'Cheer',
  screens: [
    {
      name: 'Home',
      elements: [
        { id: 'go', type: 'button', parent: '', name: 'Cheer button', settings: [{ key: 'label', value: 'Cheer' }] },
        { id: 'out', type: 'text', parent: '', name: 'Cheer text', settings: [{ key: 'text', value: 'Quiet so far' }] },
      ],
    },
  ],
  variables: [],
  blocks: [
    { id: 'click', type: 'event.click', settings: [{ key: 'element', value: 'go' }] },
    { id: 'say', type: 'action.setText', settings: [{ key: 'element', value: 'out' }, { key: 'text', value: 'Hooray!' }] },
  ],
  wires: [{ from: 'click', fromPin: 'next', to: 'say', toPin: 'in' }],
};

async function standIn(page: Page, answer: { status: number; body: unknown }) {
  await page.route('**/api/generate', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { available: true, remaining: 3 } })
      : route.fulfill({ status: answer.status, json: answer.body }),
  );
}

const open = async (page: Page) => {
  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: /Describe your app/ }).click();
  return page.getByRole('dialog', { name: /Describe your app/ });
};

test('signed out, it asks to sign in first', async ({ app, page }) => {
  await expect(app.runButton).toBeVisible();
  const dialog = await open(page);
  await expect(dialog).toContainText('Sign in first');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test.describe('signed in', () => {
test.use({ signedIn: true });

test('a description opens as a new project that runs', async ({ app, page, consoleErrors }) => {
  await standIn(page, { status: 200, body: { app: app_, remaining: 2 } });

  const dialog = await open(page);
  await expect(dialog).toContainText('You can build 3 more today.');
  await dialog.getByRole('textbox', { name: 'What should your app do?' }).fill('A button that cheers');
  await dialog.getByRole('button', { name: 'Build it' }).click();
  await expect(dialog).toBeHidden();
  await expect(app.projectName).toHaveValue('Cheer');
  await app.runButton.click();
  await app.designCanvas.getByRole('button', { name: 'Cheer' }).click();
  await expect(app.designCanvas.getByText('Hooray!')).toBeVisible();

  // A refusal is shown in the dialog, and the open project stays.
  await app.stopButton.click();
  await standIn(page, { status: 422, body: { error: { message: 'Claude won’t build that app. Try describing something else.' } } });
  const again = await open(page);
  await again.getByRole('textbox', { name: 'What should your app do?' }).fill('Something else');
  await again.getByRole('button', { name: 'Build it' }).click();
  await expect(again.getByRole('alert')).toContainText('won’t build that app');
  await expect(app.projectName).toHaveValue('Cheer');
  allowFailedRequestErrors(consoleErrors);
});
});
