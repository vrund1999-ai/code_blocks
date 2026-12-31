import { randomUUID } from 'node:crypto';
import { expect, test, TEST_PASSWORD } from './support/fixtures';
import { allowFailedRequestErrors } from './support/api';
import { build } from './support/projects';

const newEmail = () => `e2e-${randomUUID()}@example.test`;

test('guests build without an account, and sign up, out and in from the toolbar', async ({ app, page, consoleErrors }) => {
  const account = page.getByRole('dialog', { name: 'Account' });
  const accountButton = page.getByRole('button', { name: /👤/ }).first();
  const email = newEmail();

  // The Server menu asks guests to sign in, and leads to the account menu.
  await app.openServer();
  await expect(app.serverMenu.getByRole('status')).toHaveText(/^Sign in to use the server/);
  await app.serverMenu.getByRole('button', { name: '👤 Sign in' }).click();
  await expect(account).toBeVisible();
  await expect(app.serverMenu).toBeHidden();

  await account.getByRole('button', { name: 'New here? Create an account' }).click();
  await account.getByLabel('Email').fill(email);
  await account.getByLabel('Password').fill('short');
  await account.getByRole('button', { name: 'Create account' }).click();
  await expect(account.getByRole('alert')).toHaveText('⚠ Use a password of at least 8 characters.');
  await account.getByLabel('Password').fill(TEST_PASSWORD);
  await account.getByLabel('Password').press('Enter');
  await expect(app.globalToasts.last()).toHaveText(`Welcome! You’re signed in as ${email}. We’ve sent you a link to confirm that address.`);
  await expect(account).toBeHidden();
  await expect(accountButton).toContainText(email);

  // Signed in, the Server menu works, and it still does after a reload.
  await app.openServer();
  await expect(app.serverMenu.getByRole('status')).toHaveText(/^Not deployed/);
  await page.keyboard.press('Escape');
  await app.reload();
  await expect(accountButton).toContainText(email);

  await accountButton.click();
  await account.getByRole('button', { name: 'Sign out' }).click();
  await expect(app.globalToasts.last()).toHaveText('Signed out.');
  await expect(accountButton).toHaveText('👤 Sign in');

  await accountButton.click();
  await account.getByLabel('Email').fill(email);
  await account.getByLabel('Password').fill('wrong password');
  await account.getByRole('button', { name: 'Sign in' }).click();
  await expect(account.getByRole('alert')).toHaveText('⚠ That email and password don’t match an account.');
  await account.getByLabel('Password').fill(TEST_PASSWORD);
  await account.getByRole('button', { name: 'Sign in' }).click();
  await expect(app.globalToasts.last()).toHaveText(`Signed in as ${email}.`);
  // The browser logs the refused tries (the short password and the wrong one).
  consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((e) => !/status of 40[01]/.test(e)));
});

test('guests are asked to sign in for table rows and requests sent from the server', async ({
  appNoBoot: app,
  seed,
  consoleErrors,
}) => {
  const b = build('Contacts');
  b.table('Contacts', { Name: 'text' });
  const button = b.element('button', 'Load', { label: 'Load' });
  const click = b.node('event.click', { element: button.id });
  const fetch = b.node('action.fetch', { url: 'http://127.0.0.1:8787/api/health', via: 'server' });
  b.exec(click, 'next', fetch);
  await seed(b.project);
  await app.goto();

  await app.tab('Data');
  await expect(app.page.getByRole('status').filter({ hasText: 'Rows are kept on the Code Blocks server' })).toContainText(
    'Sign in to add and see them.',
  );

  await app.tab('Design');
  await app.run();
  await app.designCanvas.getByRole('button', { name: 'Load' }).click();
  await expect(app.toasts().first()).toHaveText(/^Sign in to use the Code Blocks server/);
  // The browser logs the refused request.
  consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((e) => !/status of 401/.test(e)));
});

test('a project used by one account is kept from others', async ({ app, page, consoleErrors }) => {
  const account = page.getByRole('dialog', { name: 'Account' });
  const accountButton = page.getByRole('button', { name: /👤/ }).first();
  await app.projectName.fill('Whose app');
  await app.waitForSave();

  for (const [i, email] of [newEmail(), newEmail()].entries()) {
    await accountButton.click();
    if (i > 0) {
      await account.getByRole('button', { name: 'Sign out' }).click();
      await expect(accountButton).toHaveText('👤 Sign in');
      await accountButton.click();
    }
    await account.getByRole('button', { name: 'New here? Create an account' }).click();
    await account.getByLabel('Email').fill(email);
    await account.getByLabel('Password').fill(TEST_PASSWORD);
    await account.getByRole('button', { name: 'Create account' }).click();
    await expect(accountButton).toContainText(email);
    await app.openServer();
    if (i === 0) {
      // Using the server makes the project this account's.
      await expect(app.serverMenu.getByRole('status')).toHaveText(/^Not deployed/);
    } else {
      await expect(app.serverMenu.getByRole('status')).toHaveText('⚠ This project belongs to another account.');
      await expect(app.serverMenu.getByRole('button', { name: /Deploy/ })).toHaveCount(0);
      // It isn't saved to this account either; it stays in this browser.
      await expect(app.saveStatus).toHaveText('⚠ Kept in this browser');
      await expect(app.saveStatus).toHaveAttribute('title', 'This project belongs to another account.');
    }
    await page.keyboard.press('Escape');
  }
  // The browser logs the refused request.
  consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((e) => !/status of 403/.test(e)));
});

test.describe('signed in', () => {
  test.use({ signedIn: true });

  test('signing out first saves the last change to the account', async ({ app, page, account }) => {
    const accountButton = page.getByRole('button', { name: /👤/ }).first();
    // Saves are held until the sign-out button has been clicked.
    const order: string[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const isSave = (r: { method(): string; url(): string }) => r.method() === 'PUT' && r.url().includes('/api/projects/');
    await page.route('**/api/projects/*', async (route) => {
      if (!isSave(route.request())) return route.continue();
      order.push('save sent');
      await held;
      await route.continue();
    });
    page.on('requestfinished', (r) => void (isSave(r) && order.push('save answered')));
    page.on('request', (r) => void (r.url().endsWith('/api/auth/signout') && order.push('sign out sent')));

    await app.projectName.fill('Changed just before signing out');
    await accountButton.click();
    await page.getByRole('dialog', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click();
    await expect.poll(() => order).toContain('save sent');
    release();
    await expect(accountButton).toHaveText('👤 Sign in');
    expect(order).toEqual(['save sent', 'save answered', 'sign out sent']);

    // The account has the change.
    const id = await page.evaluate(() => localStorage.getItem('cb.lastProject'));
    expect((await page.request.post('/api/auth/signin', { data: { email: account!.email, password: TEST_PASSWORD } })).ok()).toBe(true);
    const saved = (await (await page.request.get(`/api/projects/${id}`)).json()) as { project: { name: string } };
    expect(saved.project.name).toBe('Changed just before signing out');
  });

  test('the toolbar stays on one line with a long email and a run problem', async ({ appNoBoot: app, seed, page, account, consoleErrors }) => {
    const b = build('Toolbar');
    const button = b.element('button', 'Load', { label: 'Load' });
    const click = b.node('event.click', { element: button.id });
    const fetch = b.node('action.fetch', { url: 'http://127.0.0.1:1/nothing', via: 'server' });
    b.exec(click, 'next', fetch);
    await seed(b.project);
    await app.goto();
    const toolbar = page.locator('header.toolbar');
    const accountButton = page.getByRole('button', { name: /👤/ }).first();
    await expect(accountButton).toContainText(account!.email);
    const height = await toolbar.evaluate((t) => t.clientHeight);

    await app.run();
    await app.designCanvas.getByRole('button', { name: 'Load' }).click();
    await expect(app.errorPill).toBeVisible();
    // Nothing wraps or is pushed past the edge: the email gives up room instead.
    expect(await toolbar.evaluate((t) => t.clientHeight)).toBe(height);
    expect(await toolbar.evaluate((t) => t.scrollWidth <= t.clientWidth)).toBe(true);
    await expect(accountButton).toBeInViewport({ ratio: 1 });
    allowFailedRequestErrors(consoleErrors);
  });
});
