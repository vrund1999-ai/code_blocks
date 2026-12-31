import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { openDatabase } from './db';
import { DEFAULT_LIMITS } from './limits';
import { MemoryMailer } from './mailer';
import { beingEdited, CONFIRM_TO_SHARE, NOT_EDITING, NOT_SHARED, ONLY_TO_LOOK, OWNER_DELETES_TABLES, OWNER_SETS_VISITORS, SAVE_TO_SHARE, SHARE_WITH_YOURSELF, TOO_MANY_INVITES } from './shareRoutes';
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
  const invite = (email: string, role = 'view') => ada('/api/projects/p1/shares', send('POST', { email, role }));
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
    expect(await res.json()).toEqual({ shares: [{ email: 'bo@example.com', role: 'view' }], message: 'We’ve emailed bo@example.com an invitation.' });
    const mail = mailer.sent.at(-1)!;
    expect(mail).toMatchObject({ to: 'bo@example.com', subject: 'A project was shared with you on Code Blocks' });
    expect(mail.text).toContain('ada@example.com shared');
    expect(mail.text).toContain('https://blocks.test/#shared=p1\n');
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

describe('editing a shared project', () => {
  const table = { id: 't1', name: 'Guests', columns: [] };

  async function shared() {
    const t = await setup();
    await t.ada('/api/projects/p1', send('PUT', { project: { ...project('p1'), tables: [table] }, baseVersion: 'any' }));
    const bo = await t.account('bo@example.com');
    const cy = await t.account('cy@example.com');
    await t.invite('bo@example.com', 'edit');
    await t.invite('cy@example.com', 'edit');
    const save = (as: As, baseVersion: unknown, changes: object = {}, path = '/api/shared/p1') =>
      as(path, send('PUT', { project: { ...project('p1'), tables: [table], ...changes }, baseVersion }));
    return { ...t, bo, cy, save };
  }
  const versionOf = async (res: Response) => ((await res.json()) as { version: number }).version;

  it('is for one person at a time, the owner included', async () => {
    const { ada, bo, cy, save } = await shared();
    // Without taking the lock, nothing is saved.
    expect(await errorOf(await save(bo, 2))).toBe(NOT_EDITING);
    const started = await bo('/api/shared/p1/lock', send('POST'));
    expect(started.status).toBe(200);
    const version = await versionOf(started);

    for (const refused of [await cy('/api/shared/p1/lock', send('POST')), await save(cy, version), await save(ada, version, {}, '/api/projects/p1')]) {
      expect(refused.status).toBe(423);
      expect(await errorOf(refused)).toBe(beingEdited('bo@example.com'));
    }
    expect(await (await ada('/api/projects/p1/lock')).json()).toEqual({ holder: 'bo@example.com', editors: true, version: 2 });
    expect(await (await ada('/api/projects/p1')).json()).toMatchObject({ editors: true });

    const saved = await save(bo, version, { name: 'Bo was here' });
    expect(await saved.json()).toEqual({ version: version + 1 });
    expect(await (await cy('/api/shared/p1/status')).json()).toEqual({ version: version + 1, role: 'edit', holder: 'bo@example.com' });
    expect(await (await ada('/api/projects/p1')).json()).toMatchObject({ project: { name: 'Bo was here' } });
    // The copy from before their turn is kept.
    const { versions } = (await (await ada('/api/projects/p1/versions')).json()) as { versions: { label: string }[] };
    expect(versions.map((v) => v.label)).toContain('Before bo@example.com edited');

    await bo('/api/shared/p1/lock', send('DELETE'));
    expect((await cy('/api/shared/p1/lock', send('POST'))).status).toBe(200);
  });

  it('can be taken over by the owner, whose save keeps others out for a while', async () => {
    const { ada, bo, cy, save } = await shared();
    const version = await versionOf(await bo('/api/shared/p1/lock', send('POST')));
    await ada('/api/projects/p1/lock', send('DELETE'));
    expect((await save(ada, version, {}, '/api/projects/p1')).status).toBe(200);
    expect((await save(bo, version)).status).toBe(423);
    expect(await errorOf(await cy('/api/shared/p1/lock', send('POST')))).toBe(beingEdited('ada@example.com'));
  });

  it('keeps the owner’s tables, and never replaces a copy it hasn’t seen', async () => {
    const { bo, save } = await shared();
    const version = await versionOf(await bo('/api/shared/p1/lock', send('POST')));
    expect(await errorOf(await save(bo, version, { tables: [] }))).toBe(OWNER_DELETES_TABLES);
    expect((await save(bo, 'any')).status).toBe(400);
    expect((await save(bo, version - 1)).status).toBe(409);
  });

  it('leaves what visitors may do with a table to the owner', async () => {
    const { bo, save } = await shared();
    const version = await versionOf(await bo('/api/shared/p1/lock', send('POST')));
    const changed = await save(bo, version, { tables: [{ ...table, visitors: 'read-add' }] });
    expect(await errorOf(changed)).toBe(OWNER_SETS_VISITORS);
    const added = await save(bo, version, { tables: [table, { id: 't2', name: 'Open', columns: [], visitors: 'add' }] });
    expect(await errorOf(added)).toBe(OWNER_SETS_VISITORS);
    // A new table as they usually are is fine.
    expect((await save(bo, version, { tables: [table, { id: 't2', name: 'More', columns: [] }] })).status).toBe(200);
  });

  it('stops when they may only look, or are removed', async () => {
    const { ada, bo, invite, save } = await shared();
    const version = await versionOf(await bo('/api/shared/p1/lock', send('POST')));
    await invite('bo@example.com', 'view');
    expect(await errorOf(await save(bo, version))).toBe(ONLY_TO_LOOK);
    expect(await (await ada('/api/projects/p1/lock')).json()).toMatchObject({ holder: null });
    await ada('/api/projects/p1/shares/bo%40example.com', send('DELETE'));
    expect((await bo('/api/shared/p1/lock', send('POST'))).status).toBe(404);
  });
});
