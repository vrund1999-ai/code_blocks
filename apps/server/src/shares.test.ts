import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { openDatabase } from './db';
import { DEFAULT_LIMITS } from './limits';
import { MemoryMailer } from './mailer';
import { CONFIRM_TO_SHARE, NOT_SHARED, SAVE_TO_SHARE, SHARE_WITH_YOURSELF, TOO_MANY_INVITES } from './shareRoutes';
import { signedIn } from './testAuth';
import { SqliteUsers } from './users';

const send = (method: string, body?: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json', origin: 'http://localhost' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

const project = (id: string) => ({
  version: 2,
  id,
  name: 'Shop, see http://bad.example',
  screens: [{ id: 's1', name: 'Home', root: { id: 'r1', type: 'container', name: 'Screen', props: {}, children: [] } }],
  variables: [],
  tables: [],
  graph: { nodes: [], edges: [] },
});

async function setup(opts: Parameters<typeof createApp>[0] = {}) {
  const mailer = new MemoryMailer();
  const users = new SqliteUsers(openDatabase(':memory:'));
  const app = createApp({ mailer, users, publicUrl: 'https://blocks.test', ...opts });
  const confirm = (email: string) => users.confirmEmail(users.startConfirmation(users.findByEmail(email)!.id));
  const account = async (email: string, confirmed = true) => {
    const as = await signedIn(app, email);
    if (confirmed) confirm(email);
    return as;
  };
  const ada = await account('ada@example.com');
  await ada('/api/projects/p1', send('PUT', { project: project('p1') }));
  const invite = (email: string) => ada('/api/projects/p1/shares', send('POST', { email }));
  return { mailer, ada, account, confirm, invite };
}

type Shared = { projects: { id: string; owner: string }[]; needsConfirm: boolean };
type As = Awaited<ReturnType<typeof signedIn>>;
const sharedWith = async (as: As) => (await (await as('/api/shared')).json()) as Shared;
const errorOf = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;

describe('sharing a project', () => {
  it('lets an invited, confirmed address read it and nothing else of it', async () => {
    const { mailer, invite, account, confirm } = await setup();
    const res = await invite(' Bo@Example.com ');
    expect(await res.json()).toEqual({ shares: ['bo@example.com'], message: 'We’ve emailed bo@example.com an invitation.' });
    const mail = mailer.sent.at(-1)!;
    expect(mail).toMatchObject({ to: 'bo@example.com', subject: 'A project was shared with you on Code Blocks' });
    expect(mail.text).toContain('ada@example.com shared');
    // Nothing the owner typed, such as the project's name, reaches the stranger.
    expect(mail.text).not.toContain('bad.example');

    const bo = await account('bo@example.com', false);
    // Anyone could have signed up with the address, so nothing shows until it's confirmed.
    expect(await sharedWith(bo)).toEqual({ projects: [], needsConfirm: true });
    expect((await bo('/api/shared/p1')).status).toBe(404);
    confirm('bo@example.com');
    expect((await sharedWith(bo)).projects).toMatchObject([{ id: 'p1', owner: 'ada@example.com' }]);
    expect(await (await bo('/api/shared/p1')).json()).toMatchObject({ project: { id: 'p1' }, version: 1, owner: 'ada@example.com' });

    // None of the owner's routes are open to them.
    for (const [method, path, body] of [
      ['GET', '/api/projects/p1'],
      ['PUT', '/api/projects/p1', {}],
      ['DELETE', '/api/projects/p1'],
      ['GET', '/api/projects/p1/versions'],
      ['GET', '/api/projects/p1/shares'],
      ['POST', '/api/projects/p1/shares', { email: 'cy@example.com' }],
      ['GET', '/api/projects/p1/secrets'],
      ['GET', '/api/projects/p1/deployment'],
    ] as const) {
      expect((await bo(path, send(method, body))).status, `${method} ${path}`).toBe(403);
    }
  });

  it('stops when the owner takes the invitation back, or deletes the project', async () => {
    const { ada, invite, account } = await setup();
    const bo = await account('bo@example.com');
    const cy = await account('cy@example.com');
    await invite('bo@example.com');
    await invite('cy@example.com');

    await ada('/api/projects/p1/shares/BO%40example.com', send('DELETE'));
    const gone = await bo('/api/shared/p1');
    expect(gone.status).toBe(404);
    expect(await errorOf(gone)).toBe(NOT_SHARED);
    expect((await cy('/api/shared/p1')).status).toBe(200);

    await ada('/api/projects/p1', send('DELETE'));
    await ada('/api/projects/p1', send('PUT', { project: project('p1') }));
    expect((await sharedWith(cy)).projects).toEqual([]);
  });

  it('needs a confirmed owner, a saved project and someone else’s address', async () => {
    const { invite, account, ada } = await setup();
    expect(await errorOf(await invite('ada@example.com'))).toBe(SHARE_WITH_YOURSELF);
    expect((await invite('not an address')).status).toBe(400);
    const eve = await account('eve@example.com', false);
    expect(await errorOf(await eve('/api/projects/p2/shares', send('POST', { email: 'x@example.com' })))).toBe(CONFIRM_TO_SHARE);
    expect(await errorOf(await ada('/api/projects/p3/shares', send('POST', { email: 'x@example.com' })))).toBe(SAVE_TO_SHARE);
  });

  it('limits invitations, without counting one already sent', async () => {
    const { invite, mailer } = await setup({ limits: { ...DEFAULT_LIMITS, invite: { count: 2, seconds: 3600 } } });
    const before = mailer.sent.length;
    await invite('a@example.com');
    await invite('a@example.com');
    await invite('b@example.com');
    const blocked = await invite('c@example.com');
    expect(blocked.status).toBe(429);
    expect(await errorOf(blocked)).toContain(TOO_MANY_INVITES);
    expect(mailer.sent).toHaveLength(before + 2);
  });
});
