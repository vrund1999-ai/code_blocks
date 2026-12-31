import { randomUUID } from 'node:crypto';
import { allowFailedRequestErrors } from './support/api';
import { expect, test, TEST_PASSWORD } from './support/fixtures';
import { lastEmail, linkIn } from './support/mail';
import { build } from './support/projects';

test.use({ signedIn: true });

test('a shared project can be looked at and copied, but not changed', async ({ appNoBoot: app, seed, account, browser, baseURL, consoleErrors }) => {
  const b = build('Shop window');
  const hello = b.element('button', 'Hello', { label: 'Say hello' });
  const click = b.node('event.click', { element: hello.id });
  b.exec(click, 'next', b.node('action.toast', { message: 'Hi there' }));
  await seed(b.project);
  await app.goto();
  await expect(app.page.getByRole('status').filter({ hasText: 'Saved to your account' })).toBeVisible();

  // Only a confirmed owner can invite, so nobody can be invited in a stranger's name.
  const confirm = async (email: string) => {
    const token = new URL(linkIn(await lastEmail(email))).hash.replace('#confirm=', '');
    expect((await app.page.request.post('/api/auth/confirm', { data: { token } })).ok()).toBe(true);
  };
  await confirm(account!.email);
  const friend = `friend-${randomUUID()}@example.test`;
  await app.page.reload();
  await app.page.getByRole('button', { name: /Projects/ }).click();
  await app.page.getByRole('button', { name: /👥 Share/ }).click();
  const dialog = app.page.getByRole('dialog', { name: '👥 Share this project' });
  await dialog.getByLabel('Their email').fill(friend);
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByRole('list', { name: 'Invited' })).toContainText(friend);
  expect((await lastEmail(friend)).text).toContain(`${account!.email} shared a Code Blocks project with you`);

  // The friend, in a browser of their own.
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.request.post('/api/auth/signup', { data: { email: friend, password: TEST_PASSWORD } });
  const token = new URL(linkIn(await lastEmail(friend, 2))).hash.replace('#confirm=', '');
  await page.request.post('/api/auth/confirm', { data: { token } });
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: `Shop window From ${account!.email}` }).click();
  const name = page.getByLabel('Project name');
  await expect(name).toHaveValue('Shop window');
  await expect(page.getByRole('status').filter({ hasText: 'View only' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Publish/ })).toHaveCount(0);

  // Changes are refused, with a reason.
  await name.fill('Mine now');
  await expect(name).toHaveValue('Shop window');
  await expect(page.getByText('You can only look at this project.').first()).toBeVisible();
  await page.getByRole('button', { name: '+ Add screen' }).or(page.getByRole('button', { name: 'Add screen' })).first().click();
  await expect(name).toHaveValue('Shop window');
  // The app still runs.
  await page.getByRole('button', { name: '▶ Run' }).click();
  await page.getByRole('button', { name: 'Say hello' }).click();
  await expect(page.getByText('Hi there')).toBeVisible();
  await page.getByRole('button', { name: '■ Stop' }).click();

  // It's still the shared one after a reload; a copy of it is their own.
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'View only' })).toBeVisible();
  await page.getByRole('button', { name: 'Make a copy' }).click();
  await expect(name).toHaveValue('Copy of Shop window');
  await expect(page.getByRole('status').filter({ hasText: 'Saved to your account' })).toBeVisible();
  await name.fill('Mine now');
  await expect(name).toHaveValue('Mine now');

  // Taking the invitation back removes it from their list.
  await dialog.getByRole('button', { name: `Remove ${friend}` }).click();
  await expect(dialog).toContainText('Not shared with anyone yet.');
  await page.getByRole('button', { name: /Projects/ }).click();
  await expect(page.getByText('On your account')).toBeVisible();
  await expect(page.getByText('Shared with you')).toHaveCount(0);
  await context.close();
  allowFailedRequestErrors(consoleErrors);
});
