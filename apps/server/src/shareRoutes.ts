// Sharing a project, to look at or to edit one at a time.
// For its owner (app.ts checks that before these run):
//   GET    /api/projects/:projectId/shares          { shares: [{ email, role }] }
//   POST   /api/projects/:projectId/shares          { email, role }  → { shares, message }, emailing an invitation
//   DELETE /api/projects/:projectId/shares/:email   → { shares }
//   GET    /api/projects/:projectId/lock            { holder, editors, version }: who else is editing it
//   DELETE /api/projects/:projectId/lock            takes over from them
// For the people it's shared with, once their address is confirmed:
//   GET    /api/shared              { projects: [{ id, name, updatedAt, owner, role }], needsConfirm }
//   GET    /api/shared/:projectId   { project, version, owner, role, holder }
//   GET    /api/shared/:projectId/status   { version, role, holder }: to keep an open one up to date
// and for those who may edit it:
//   POST   /api/shared/:projectId/lock   takes or renews the lock → { project, version }
//   DELETE /api/shared/:projectId/lock   hands it back
//   PUT    /api/shared/:projectId        { project, baseVersion }  → { version }, while holding the lock
// Only the project itself is shared: not its table rows, secrets, deployed
// workflows, earlier versions or published app.

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthEnv } from './authRoutes';
import { tooMany, type RateLimiter } from './limits';
import type { Mailer } from './mailer';
import { CHANGED_ELSEWHERE, MAX_LABEL, MAX_PROJECT_BYTES, parseSave } from './projectRoutes';
import type { SqliteProjects } from './projects';
import { EDITOR_LOCK_MS, MAX_SHARES, type ShareRole, type SqliteShares } from './shares';
import { emailProblem, normalizeEmail, type SqliteUsers, type User } from './users';

export const CONFIRM_TO_SHARE = 'Confirm your email address before inviting people: open the 👤 menu and use the link we send you.';
export const SAVE_TO_SHARE = 'Save the project to your account before sharing it.';
export const SHARE_WITH_YOURSELF = 'That’s your own address.';
export const TOO_MANY_SHARES = `A project can be shared with ${MAX_SHARES} people.`;
export const TOO_MANY_INVITES = 'You’ve sent too many invitations today.';
export const NOT_SHARED = 'This project isn’t shared with you.';
export const ONLY_TO_LOOK = 'This project was shared with you to look at, not to edit.';
export const NOT_EDITING = 'Your turn to edit this project has ended.';
export const OWNER_DELETES_TABLES = 'Only the project’s owner can delete a table, as its rows would be lost. Undo that to carry on saving.';
export const OWNER_SETS_VISITORS = 'Only the project’s owner can change what visitors may do with a table’s rows. Undo that to carry on saving.';
export const beingEdited = (email: string) => `${email} is editing this project.`;

const problem = (message: string) => ({ error: { message } });

export interface ShareOptions {
  shares: SqliteShares;
  projects: SqliteProjects;
  users: SqliteUsers;
  /** Invitations per account, so this can't be used to fill inboxes. */
  invites: RateLimiter;
  mailer?: Mailer;
  publicUrl?: string;
}

/** The owner's routes, under /api/projects. */
export function shareRoutes({ shares, projects, invites, mailer, publicUrl }: ShareOptions) {
  const app = new Hono<AuthEnv>();
  const list = (c: Context<AuthEnv>, projectId: string, message?: string) => c.json({ shares: shares.list(projectId), message });

  app.get('/:projectId/shares', (c) => list(c, c.req.param('projectId')));

  app.post('/:projectId/shares', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('projectId');
    const body = (await c.req.json().catch(() => null)) as { email?: unknown; role?: unknown } | null;
    const email = typeof body?.email === 'string' ? normalizeEmail(body.email) : '';
    const role: ShareRole = body?.role === 'edit' ? 'edit' : 'view';
    const bad = emailProblem(email);
    if (bad) return c.json(problem(bad), 400);
    if (!user.confirmed) return c.json(problem(CONFIRM_TO_SHARE), 403);
    if (email === user.email) return c.json(problem(SHARE_WITH_YOURSELF), 400);
    if (!projects.get(id)) return c.json(problem(SAVE_TO_SHARE), 409);
    const what = role === 'edit' ? 'edit' : 'look at';
    if (shares.role(id, email)) {
      // Already invited: only what they may do changes, without another email.
      shares.add(id, email, role);
      if (role === 'view' && shares.holder(id)?.email === email) shares.unlock(id);
      return list(c, id, `${email} can now ${what} it.`);
    }
    if (shares.list(id).length >= MAX_SHARES) return c.json(problem(TOO_MANY_SHARES), 409);
    const wait = invites.take(user.id);
    if (wait) return tooMany(c, wait, TOO_MANY_INVITES);
    shares.add(id, email, role);
    const editor = (publicUrl ?? c.req.header('origin') ?? new URL(c.req.url).origin).replace(/\/+$/, '');
    // Nothing the owner typed goes in, so an invitation can't carry a message to a stranger.
    mailer
      ?.send({
        to: email,
        subject: 'A project was shared with you on Code Blocks',
        text:
          `${user.email} shared a Code Blocks project with you, to ${what}.\n\n` +
          `Open it here:\n${editor}/#shared=${encodeURIComponent(id)}\n\n` +
          'Sign in with this email address (or make an account with it) and confirm the address. ' +
          'It’s also under 📁 Projects → Shared with you.\n\n' +
          'If you don’t know who sent this, you can ignore it.',
      })
      .catch((err: unknown) => console.error(`Couldn’t send an invitation to ${email}:`, err));
    const sent = mailer?.delivers ? `We’ve emailed ${email} an invitation.` : `${email} is invited. This server doesn’t send email, so tell them yourself.`;
    return list(c, id, sent);
  });

  app.delete('/:projectId/shares/:email', (c) => {
    const id = c.req.param('projectId');
    const email = normalizeEmail(c.req.param('email'));
    shares.remove(id, email);
    if (shares.holder(id)?.email === email) shares.unlock(id);
    return list(c, id);
  });

  app.get('/:projectId/lock', (c) => {
    const id = c.req.param('projectId');
    const held = shares.holder(id);
    const holder = held && held.userId !== c.get('user')!.id ? held.email : null;
    return c.json({ holder, editors: shares.hasEditors(id), version: projects.get(id)?.version ?? null });
  });

  app.delete('/:projectId/lock', (c) => {
    shares.unlock(c.req.param('projectId'));
    return c.json({ ok: true });
  });

  return app;
}

/** What has been shared with the signed-in account, under /api/shared. */
export function sharedRoutes({ shares, projects, users }: Pick<ShareOptions, 'shares' | 'projects' | 'users'>) {
  const app = new Hono<AuthEnv>();

  const read = (projectId: string) => {
    const saved = projects.get(projectId);
    const owner = users.ownerOf(projectId);
    return saved && owner ? { saved, owner } : null;
  };

  /** The project, if it's shared with the account; with `editing`, only if it may change it. */
  const open = (c: Context<AuthEnv>, projectId: string, editing = false) => {
    const user = c.get('user')!;
    const role = user.confirmed ? shares.role(projectId, user.email) : null;
    const found = role ? read(projectId) : null;
    // The same answer whether it isn't shared or doesn't exist.
    if (!found || !role) return c.json(problem(NOT_SHARED), 404);
    if (editing && role !== 'edit') return c.json(problem(ONLY_TO_LOOK), 403);
    return { user, role, ...found };
  };

  const heldByOther = (projectId: string, user: User) => {
    const held = shares.holder(projectId);
    return held && held.userId !== user.id ? held.email : null;
  };
  const locked = (c: Context<AuthEnv>, holder: string) => c.json({ ...problem(beingEdited(holder)), holder }, 423);

  app.get('/', (c) => {
    const user = c.get('user')!;
    const ids = shares.sharedWith(user.email);
    // Whoever signed up with the address hasn't shown it's theirs yet.
    if (!user.confirmed) return c.json({ projects: [], needsConfirm: ids.length > 0 });
    const found = ids.flatMap((id) => {
      const p = read(id);
      return p ? [{ id, name: p.saved.name, updatedAt: p.saved.updatedAt, owner: p.owner.email, role: shares.role(id, user.email)! }] : [];
    });
    found.sort((a, b) => b.updatedAt - a.updatedAt);
    return c.json({ projects: found, needsConfirm: false });
  });

  app.get('/:projectId', (c) => {
    const id = c.req.param('projectId');
    const p = open(c, id);
    if (p instanceof Response) return p;
    const { project, version } = p.saved;
    return c.json({ project, version, owner: p.owner.email, role: p.role, holder: heldByOther(id, p.user) });
  });

  app.get('/:projectId/status', (c) => {
    const id = c.req.param('projectId');
    const p = open(c, id);
    if (p instanceof Response) return p;
    return c.json({ version: p.saved.version, role: p.role, holder: heldByOther(id, p.user) });
  });

  app.post('/:projectId/lock', (c) => {
    const id = c.req.param('projectId');
    const p = open(c, id, true);
    if (p instanceof Response) return p;
    const other = heldByOther(id, p.user);
    if (other) return locked(c, other);
    // The start of a turn: the copy from before it can be brought back.
    if (shares.holder(id)?.userId !== p.user.id) projects.keepBeforeTurn(p.saved.project, `Before ${p.user.email} edited`.slice(0, MAX_LABEL));
    shares.lock(id, p.user, EDITOR_LOCK_MS);
    return c.json({ project: p.saved.project, version: p.saved.version });
  });

  app.delete('/:projectId/lock', (c) => {
    shares.unlock(c.req.param('projectId'), c.get('user')!.id);
    return c.json({ ok: true });
  });

  const sizeLimit = bodyLimit({ maxSize: MAX_PROJECT_BYTES, onError: (c) => c.json(problem('The project is too big to save (over 2 MB).'), 413) });

  app.put('/:projectId', sizeLimit, async (c) => {
    const id = c.req.param('projectId')!;
    const body: unknown = await c.req.json().catch(() => null);
    const p = open(c, id, true);
    if (p instanceof Response) return p;
    const other = heldByOther(id, p.user);
    if (other) return locked(c, other);
    if (!shares.holder(id)) return c.json(problem(NOT_EDITING), 423);
    const req = parseSave(body, id);
    if (typeof req === 'string') return c.json(problem(req), 400);
    // Only the owner may replace a copy they haven't seen.
    if (typeof req.base !== 'number') return c.json(problem('"baseVersion" must be the version the project was opened at.'), 400);
    const tables = new Set(req.project.tables.map((t) => t.id));
    if (p.saved.project.tables.some((t) => !tables.has(t.id))) return c.json(problem(OWNER_DELETES_TABLES), 403);
    // What visitors may do takes effect when the owner next publishes, so it's the owner's to set.
    const before = new Map(p.saved.project.tables.map((t) => [t.id, t.visitors ?? 'read']));
    if (req.project.tables.some((t) => (t.visitors ?? 'read') !== (before.get(t.id) ?? 'read'))) {
      return c.json(problem(OWNER_SETS_VISITORS), 403);
    }
    const result = projects.save(p.owner.id, req.project, req.base);
    if (!result.ok) return c.json({ ...problem(CHANGED_ELSEWHERE), current: result.current }, 409);
    shares.lock(id, p.user, EDITOR_LOCK_MS);
    return c.json({ version: result.saved.version });
  });

  return app;
}
