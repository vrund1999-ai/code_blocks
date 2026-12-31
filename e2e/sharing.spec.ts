import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { AppPage } from './support/AppPage';
import { allowFailedRequestErrors } from './support/api';
import { expect, test, TEST_PASSWORD } from './support/fixtures';
import { lastEmail, linkIn } from './support/mail';
import { build } from './support/projects';

test.use({ signedIn: true });

test('a shared project can be looked at and copied, but not changed', async ({ appNoBoot: app, seed, account, browser, baseURL, consoleErrors }) => {
  test.slow(); // Two people, each in a browser.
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
  await page.getByRole('button', { name: /All projects/ }).click();
  const card = page.getByRole('list', { name: 'Projects' }).getByRole('button', { name: /Shop window/ });
  await expect(card).toContainText(`From ${account!.email}`);
  await card.click();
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

test('someone invited to edit takes turns with the owner', async ({ appNoBoot: app, seed, account, browser, baseURL, consoleErrors }) => {
  test.slow(); // Two people, each in a browser.
  const b = build('Team app');
  b.element('button', 'Hello', { label: 'Say hello' });
  b.table('Guests', { Name: 'text' });
  await seed(b.project);
  await app.page.clock.install();
  await app.goto();
  await expect(app.page.getByRole('status').filter({ hasText: 'Saved to your account' })).toBeVisible();

  const tokenFor = async (email: string) => new URL(linkIn(await lastEmail(email))).hash.replace('#confirm=', '');
  await app.page.request.post('/api/auth/confirm', { data: { token: await tokenFor(account!.email) } });
  const friend = `editor-${randomUUID()}@example.test`;
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.request.post('/api/auth/signup', { data: { email: friend, password: TEST_PASSWORD } });
  await page.request.post('/api/auth/confirm', { data: { token: await tokenFor(friend) } });

  await app.page.reload();
  await app.page.getByRole('button', { name: /Projects/ }).click();
  await app.page.getByRole('button', { name: /👥 Share/ }).click();
  const dialog = app.page.getByRole('dialog', { name: '👥 Share this project' });
  await dialog.getByLabel('Their email').fill(friend);
  await dialog.getByLabel('They').selectOption('can edit');
  await expect(dialog).toContainText('Invite only people you trust to edit');
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByRole('list', { name: 'Invited' })).toContainText(`${friend} can edit`);
  await dialog.getByRole('button', { name: 'Close' }).click();

  /** Renames the project, and waits for the server to have it. */
  const rename = async (on: Page, input: Locator, to: string) => {
    const saved = on.waitForResponse((r) => r.request().method() === 'PUT' && r.ok() && !!r.request().postData()?.includes(to));
    await input.fill(to);
    await saved;
  };

  /** Takes the project back for the owner, or gives up the owner's turn, as the editor would. */
  const endTurn = async () => {
    const res = await app.page.request.delete(`/api/projects/${b.project.id}/lock`, { headers: { 'Content-Type': 'application/json' } });
    expect(res.ok(), await res.text()).toBe(true);
  };

  // The friend sees it read-only until they take a turn.
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).click();
  await page.getByRole('button', { name: `Team app From ${account!.email}, to edit` }).click();
  const theirName = page.getByLabel('Project name');
  await expect(page.getByRole('button', { name: 'Start editing' })).toBeVisible();
  await theirName.fill('Too soon');
  await expect(theirName).toHaveValue('Team app');
  await expect(page.getByText('Press “Start editing” to change this project.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Start editing' }).click();
  await expect(page.getByRole('button', { name: 'Done editing' })).toBeVisible();
  await rename(page, theirName, 'Edited by a friend');
  await page.getByRole('button', { name: /Data/ }).click();
  await expect(page.locator('.visitor-access select')).toBeDisabled();

  // Meanwhile the owner can only look.
  await app.page.reload();
  const name = app.page.getByLabel('Project name');
  await expect(name).toHaveValue('Edited by a friend');
  await expect(app.page.getByRole('status').filter({ hasText: `${friend} is editing` })).toBeVisible();
  await name.fill('Mine');
  await expect(name).toHaveValue('Edited by a friend');

  // Their changes show as they're saved, and what's selected here stays selected.
  await app.page.locator('.design-canvas .el-wrap-button').click();
  const selected = app.page.locator('.design-canvas .selected');
  await expect(selected).toHaveCount(1);
  await rename(page, theirName, 'Still going');
  await app.page.clock.runFor(15_000);
  await expect(name).toHaveValue('Still going');
  await expect(selected).toHaveCount(1);

  // Handed back, the owner gets the newest copy and can change it again.
  await theirName.fill('Finished by a friend');
  const handedBack = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith('/lock'));
  await page.getByRole('button', { name: 'Done editing' }).click();
  await handedBack;
  await expect(page.getByRole('button', { name: 'Start editing' })).toBeVisible();
  await app.page.clock.runFor(15_000);
  await expect(name).toHaveValue('Finished by a friend');
  await rename(app.page, name, 'Back with me');

  // The friend, only looking now, sees the owner's change too.
  await page.clock.runFor(15_000);
  await expect(theirName).toHaveValue('Back with me');

  // Having just saved, the owner has it for a couple of minutes.
  await expect(page.getByRole('status').filter({ hasText: `${account!.email} is editing` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start editing' })).toHaveCount(0);
  await endTurn();
  await page.clock.runFor(15_000);

  // The owner can take a turn back.
  await page.getByRole('button', { name: 'Start editing' }).click();
  await expect(theirName).toHaveValue('Back with me');
  await app.page.clock.runFor(15_000);
  await app.page.getByRole('button', { name: 'Take over' }).click();
  await expect(name).toBeEditable();
  await theirName.fill('Too late');
  await expect(page.getByText('Changes not saved yet can be kept with “Make a copy”.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make a copy' })).toBeVisible();
  // The change that couldn't be sent stays on screen, however the project changes, until it's copied.
  await rename(app.page, name, 'The owner’s again');
  await page.clock.runFor(15_000);
  await expect(page.getByRole('status').filter({ hasText: `${account!.email} is editing` })).toBeVisible();
  await page.clock.runFor(15_000);
  await expect(theirName).toHaveValue('Too late');

  // Handing back with a change that couldn't be sent keeps it on screen too.
  await endTurn();
  await page.reload();
  await page.getByRole('button', { name: 'Start editing' }).click();
  await expect(page.getByRole('button', { name: 'Done editing' })).toBeVisible();
  await page.route('**/api/shared/*', (route) => (route.request().method() === 'PUT' ? route.abort() : route.fallback()));
  await theirName.fill('Never sent');
  await page.getByRole('button', { name: 'Done editing' }).click();
  await expect(page.getByText('Your last changes couldn’t be saved.').first()).toBeVisible();
  await app.page.clock.runFor(15_000);
  await rename(app.page, name, 'Moved on');
  await page.clock.runFor(15_000);
  await expect(page.getByRole('status').filter({ hasText: `${account!.email} is editing` })).toBeVisible();
  await page.clock.runFor(15_000);
  await expect(theirName).toHaveValue('Never sent');
  await page.unroute('**/api/shared/*');

  // A turn left alone ends by itself.
  await endTurn();
  await page.reload();
  await page.getByRole('button', { name: 'Start editing' }).click();
  await expect(page.getByRole('button', { name: 'Done editing' })).toBeVisible();
  await page.clock.fastForward('11:00');
  await expect(page.getByText('your turn to edit ended.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start editing' })).toBeVisible();
  await context.close();
  allowFailedRequestErrors(consoleErrors);
});

test('an invitation’s link opens the project, after signing in and confirming', async ({ appNoBoot: app, seed, account, browser, baseURL, consoleErrors }) => {
  test.slow();
  const b = build('By link');
  await seed(b.project);
  await app.goto();
  await expect(app.page.getByRole('status').filter({ hasText: 'Saved to your account' })).toBeVisible();
  const tokenFrom = async (email: string, count = 1) => new URL(linkIn(await lastEmail(email, count))).hash.replace('#confirm=', '');
  await app.page.request.post('/api/auth/confirm', { data: { token: await tokenFrom(account!.email) } });
  const friend = `linked-${randomUUID()}@example.test`;
  const invited = await app.page.request.post(`/api/projects/${b.project.id}/shares`, {
    data: { email: friend, role: 'view' },
    headers: { origin: baseURL! },
  });
  expect(invited.ok(), await invited.text()).toBe(true);
  const link = linkIn(await lastEmail(friend));
  expect(link).toBe(`${baseURL}/#shared=${b.project.id}`);

  // Someone without an account follows it.
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto(link);
  const menu = page.getByRole('dialog', { name: 'Account' });
  await expect(page.getByText('and the project will open.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'No thanks' })).toHaveCount(0);
  await menu.getByRole('button', { name: 'New here? Create an account' }).click();
  await menu.getByLabel('Email').fill(friend);
  await menu.getByLabel('Password').fill(TEST_PASSWORD);
  await menu.getByRole('button', { name: 'Create account' }).click();

  // Confirmed from the email, in the same tab.
  await expect(page.getByRole('button', { name: 'Send the link again' })).toBeVisible();
  const token = await tokenFrom(friend, 2);
  await page.evaluate((t) => (location.hash = `confirm=${t}`), token);
  await menu.getByRole('button', { name: 'Yes, this is my address' }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('By link');
  await expect(page.getByRole('status').filter({ hasText: 'View only' })).toBeVisible();
  await context.close();
  allowFailedRequestErrors(consoleErrors);
});

test('an invited editor’s unsaved change is kept as their own copy, not dropped', async ({ appNoBoot: app, seed, account, browser, baseURL, consoleErrors }) => {
  test.slow();
  const b = build('Kept safe');
  await seed(b.project);
  await app.goto();
  await expect(app.page.getByRole('status').filter({ hasText: 'Saved to your account' })).toBeVisible();
  const tokenFor = async (email: string) => new URL(linkIn(await lastEmail(email))).hash.replace('#confirm=', '');
  await app.page.request.post('/api/auth/confirm', { data: { token: await tokenFor(account!.email) } });
  const friend = `unsaved-${randomUUID()}@example.test`;
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.request.post('/api/auth/signup', { data: { email: friend, password: TEST_PASSWORD } });
  await page.request.post('/api/auth/confirm', { data: { token: await tokenFor(friend) } });
  const invited = await app.page.request.post(`/api/projects/${b.project.id}/shares`, {
    data: { email: friend, role: 'edit' },
    headers: { origin: baseURL! },
  });
  expect(invited.ok(), await invited.text()).toBe(true);

  const theirs = new AppPage(page);
  const name = page.getByLabel('Project name');
  const start = page.getByRole('button', { name: 'Start editing' });
  const startTurn = async () => {
    await start.click();
    await expect(page.getByRole('button', { name: 'Done editing' })).toBeVisible();
  };
  /** Makes a change that can't be sent. */
  const changeOffline = async (to: string) => {
    await page.route('**/api/shared/*', (route) => (route.request().method() === 'PUT' ? route.abort() : route.fallback()));
    const failed = page.waitForEvent('requestfailed', (r) => r.method() === 'PUT');
    await name.fill(to);
    await failed;
  };
  /** The names of their own projects. */
  const own = async () => {
    const res = await page.request.get('/api/projects');
    return ((await res.json()) as { projects: { name: string }[] }).projects.map((p) => p.name).sort();
  };

  // Opening another project leaves a copy of what didn't get there.
  await page.goto(`/#shared=${b.project.id}`);
  await startTurn();
  await changeOffline('Left behind');
  await theirs.loadTemplate('Counter');
  await expect(page.getByText('kept in “Copy of Left behind”').first()).toBeVisible();
  await expect.poll(own).toContain('Copy of Left behind');
  await page.unroute('**/api/shared/*');

  // Starting another turn loads the newest copy, so what's on screen is kept first.
  await page.goto(`/#shared=${b.project.id}`);
  await startTurn();
  await changeOffline('Handed back');
  await page.getByRole('button', { name: 'Done editing' }).click();
  await expect(page.getByText('Your last changes couldn’t be saved.').first()).toBeVisible();
  await page.unroute('**/api/shared/*');
  // Closing the page would lose it too, so the browser is asked to check.
  expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false);
  await startTurn();
  await expect(name).toHaveValue('Kept safe');
  await expect.poll(own).toContain('Copy of Handed back');

  // “Make a copy” keeps it once, not twice.
  await changeOffline('Copied by hand');
  await page.getByRole('button', { name: 'Done editing' }).click();
  await page.getByRole('button', { name: 'Make a copy' }).click();
  await expect(name).toHaveValue('Copy of Copied by hand');
  await expect(page.getByRole('status').filter({ hasText: 'Saved to your account' })).toBeVisible();
  expect((await own()).filter((n) => n.includes('Copied by hand'))).toEqual(['Copy of Copied by hand']);
  await context.close();
  allowFailedRequestErrors(consoleErrors);
});
