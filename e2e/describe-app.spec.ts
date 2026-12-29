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
  tables: [],
  blocks: [
    { id: 'click', type: 'event.click', settings: [{ key: 'element', value: 'go' }] },
    { id: 'say', type: 'action.setText', settings: [{ key: 'element', value: 'out' }, { key: 'text', value: 'Hooray!' }] },
  ],
  wires: [{ from: 'click', fromPin: 'next', to: 'say', toPin: 'in' }],
};

const noChanges = {
  summary: '',
  addScreens: [],
  addElements: [],
  changeElements: [],
  removeElements: [],
  moveElements: [],
  addVariables: [],
  addTables: [],
  addColumns: [],
  addBlocks: [],
  changeBlocks: [],
  removeBlocks: [],
  addWires: [],
  removeWires: [],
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

test('a change can bring a table and the blocks that use it', async ({ app, page }) => {
  await page.route('**/api/generate', (route) => route.fulfill({ json: { available: true, remaining: 3 } }));
  await page.route('**/api/generate/change', (route) =>
    route.fulfill({
      json: {
        remaining: 2,
        changes: {
          ...noChanges,
          summary: 'Visits are now saved.',
          addTables: [{ name: 'Visits', visitors: 'add', columns: [{ name: 'who', type: 'text' }] }],
          addBlocks: [{ id: 'save', type: 'table.add', settings: [{ key: 'table', value: 'Visits' }] }],
        },
      },
    }),
  );

  await expect(app.runButton).toBeVisible();
  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: /Change this app/ }).click();
  const dialog = page.getByRole('dialog', { name: /Change this app/ });
  await dialog.getByRole('textbox', { name: 'What should change?' }).fill('Save each visit');
  await dialog.getByRole('button', { name: 'Suggest changes' }).click();
  await expect(dialog.getByRole('list', { name: 'Changes' })).toContainText('Adds the table “Visits” (visitors can only add rows)');
  await dialog.getByRole('button', { name: 'Apply changes' }).click();

  await app.tab('Logic');
  await expect(page.locator('.block').filter({ hasText: 'Add row' })).toContainText('Visits');
});

test('a described app with a table saves rows and shows them', async ({ app, page }) => {
  const set = (settings: Record<string, string>) => Object.entries(settings).map(([key, value]) => ({ key, value }));
  await standIn(page, {
    status: 200,
    body: {
      remaining: 2,
      app: {
        name: 'Guest book',
        screens: [
          {
            name: 'Home',
            elements: [
              { id: 'sign', type: 'button', parent: '', name: 'Sign button', settings: set({ label: 'Sign' }) },
              { id: 'list', type: 'list', parent: '', name: 'Entries', settings: set({ items: '@entries' }) },
              { id: 'who', type: 'text', parent: 'list', name: 'Who', settings: set({ text: 'item:name' }) },
            ],
          },
        ],
        variables: [{ name: 'entries', type: 'list', initial: '[]' }],
        tables: [{ name: 'Guests', visitors: 'read-add', columns: [{ name: 'name', type: 'text' }] }],
        blocks: [
          { id: 'click', type: 'event.click', settings: set({ element: 'sign' }) },
          { id: 'rec', type: 'data.makeRecord', settings: set({ fields: 'name', f_name: 'Ada' }) },
          { id: 'save', type: 'table.add', settings: set({ table: 'Guests' }) },
          { id: 'load', type: 'table.query', settings: set({ table: 'Guests' }) },
          { id: 'show', type: 'action.setVariable', settings: set({ variable: 'entries' }) },
        ],
        wires: [
          { from: 'click', fromPin: 'next', to: 'save', toPin: 'in' },
          { from: 'rec', fromPin: 'value', to: 'save', toPin: 'values' },
          { from: 'save', fromPin: 'next', to: 'load', toPin: 'in' },
          { from: 'load', fromPin: 'next', to: 'show', toPin: 'in' },
          { from: 'load', fromPin: 'rows', to: 'show', toPin: 'value' },
        ],
      },
    },
  });

  const dialog = await open(page);
  await dialog.getByRole('textbox', { name: 'What should your app do?' }).fill('A guest book');
  await dialog.getByRole('button', { name: 'Build it' }).click();
  await expect(app.projectName).toHaveValue('Guest book');
  await app.waitForSave();
  await app.run();
  await app.designCanvas.getByRole('button', { name: 'Sign' }).click();
  await expect(app.designCanvas.getByText('Ada')).toBeVisible();
});

test('changes to the open app are shown first, then made as one undo step', async ({ app, page }) => {
  await page.route('**/api/generate', (route) => route.fulfill({ json: { available: true, remaining: 3 } }));
  let sent: { app: { screens: { elements: { id: string; type: string }[] }[] } } | undefined;
  await page.route('**/api/generate/change', (route) => {
    sent = route.request().postDataJSON();
    const button = sent!.app.screens[0].elements.find((e) => e.type === 'button')!;
    return route.fulfill({
      json: {
        remaining: 2,
        changes: {
          ...noChanges,
          summary: 'Renamed the button and added a note.',
          changeElements: [{ id: button.id, name: '', settings: [{ key: 'label', value: 'Wave' }] }],
          addElements: [{ id: 'n', type: 'text', parent: '', screen: 'Home', before: '', name: 'Note', settings: [{ key: 'text', value: 'Made with help' }] }],
        },
      },
    });
  });

  await expect(app.runButton).toBeVisible();
  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: /Change this app/ }).click();
  const dialog = page.getByRole('dialog', { name: /Change this app/ });
  await dialog.getByRole('textbox', { name: 'What should change?' }).fill('Call the button Wave and add a note');
  await dialog.getByRole('button', { name: 'Suggest changes' }).click();
  await expect(dialog).toContainText('Renamed the button and added a note.');
  await expect(dialog.getByRole('list', { name: 'Changes' }).getByRole('listitem')).toHaveCount(2);
  // Nothing has changed yet.
  await expect(app.designCanvas.getByText('Made with help')).toBeHidden();

  await dialog.getByRole('button', { name: 'Apply changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(app.designCanvas.getByText('Made with help')).toBeVisible();
  await expect(app.designCanvas.getByRole('button', { name: 'Wave' })).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(app.designCanvas.getByText('Made with help')).toBeHidden();
  await expect(app.designCanvas.getByRole('button', { name: 'Wave' })).toBeHidden();

  // The app as it was before the change is also kept in its version history.
  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: /Version history/ }).click();
  await expect(page.getByRole('list', { name: 'Versions' })).toContainText('Before “Change this app”');
});
});
