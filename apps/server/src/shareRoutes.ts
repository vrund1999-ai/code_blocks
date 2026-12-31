// Sharing a project to look at.
// For its owner (app.ts checks that before these run):
//   GET    /api/projects/:projectId/shares          { shares: [email] }
//   POST   /api/projects/:projectId/shares          { email }  → { shares, message }, and emails an invitation
//   DELETE /api/projects/:projectId/shares/:email   → { shares }
// For the people it's shared with, once their address is confirmed:
//   GET    /api/shared              { projects: [{ id, name, updatedAt, owner }], needsConfirm }
//   GET    /api/shared/:projectId   { project, version, updatedAt, owner }
// Only the project itself is shared: not its table rows, secrets, deployed
// workflows, earlier versions or published app.

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthEnv } from './authRoutes';
import { tooMany, type RateLimiter } from './limits';
import type { Mailer } from './mailer';
import type { SqliteProjects } from './projects';
import { MAX_SHARES, type SqliteShares } from './shares';
import { emailProblem, normalizeEmail, type SqliteUsers } from './users';

export const CONFIRM_TO_SHARE = 'Confirm your email address before inviting people: open the 👤 menu and use the link we send you.';
export const SAVE_TO_SHARE = 'Save the project to your account before sharing it.';
export const SHARE_WITH_YOURSELF = 'That’s your own address.';
export const TOO_MANY_SHARES = `A project can be shared with ${MAX_SHARES} people.`;
export const TOO_MANY_INVITES = 'You’ve sent too many invitations today.';
export const NOT_SHARED = 'This project isn’t shared with you.';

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
    const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null;
    const email = typeof body?.email === 'string' ? normalizeEmail(body.email) : '';
    const bad = emailProblem(email);
    if (bad) return c.json(problem(bad), 400);
    if (!user.confirmed) return c.json(problem(CONFIRM_TO_SHARE), 403);
    if (email === user.email) return c.json(problem(SHARE_WITH_YOURSELF), 400);
    if (!projects.get(id)) return c.json(problem(SAVE_TO_SHARE), 409);
    if (shares.has(id, email)) return list(c, id, `${email} is already invited.`);
    if (shares.list(id).length >= MAX_SHARES) return c.json(problem(TOO_MANY_SHARES), 409);
    const wait = invites.take(user.id);
    if (wait) return tooMany(c, wait, TOO_MANY_INVITES);
    shares.add(id, email);
    const editor = (publicUrl ?? c.req.header('origin') ?? new URL(c.req.url).origin).replace(/\/+$/, '');
    // Nothing the owner typed goes in, so an invitation can't carry a message to a stranger.
    mailer
      ?.send({
        to: email,
        subject: 'A project was shared with you on Code Blocks',
        text:
          `${user.email} shared a Code Blocks project with you, to look at.\n\n` +
          `To open it, sign in at ${editor} with this email address (or make an account with it), confirm the address, ` +
          'and pick it under 📁 Projects → Shared with you.\n\n' +
          'If you don’t know who sent this, you can ignore it.',
      })
      .catch((err: unknown) => console.error(`Couldn’t send an invitation to ${email}:`, err));
    const sent = mailer?.delivers ? `We’ve emailed ${email} an invitation.` : `${email} is invited. This server doesn’t send email, so tell them yourself.`;
    return list(c, id, sent);
  });

  app.delete('/:projectId/shares/:email', (c) => {
    shares.remove(c.req.param('projectId'), c.req.param('email'));
    return list(c, c.req.param('projectId'));
  });

  return app;
}

/** What has been shared with the signed-in account, under /api/shared. */
export function sharedRoutes({ shares, projects, users }: Pick<ShareOptions, 'shares' | 'projects' | 'users'>) {
  const app = new Hono<AuthEnv>();

  const read = (projectId: string) => {
    const saved = projects.get(projectId);
    const owner = users.ownerOf(projectId);
    return saved && owner ? { saved, owner: owner.email } : null;
  };

  app.get('/', (c) => {
    const user = c.get('user')!;
    const ids = shares.sharedWith(user.email);
    // Whoever signed up with the address hasn't shown it's theirs yet.
    if (!user.confirmed) return c.json({ projects: [], needsConfirm: ids.length > 0 });
    const found = ids.flatMap((id) => {
      const p = read(id);
      return p ? [{ id, name: p.saved.name, updatedAt: p.saved.updatedAt, owner: p.owner }] : [];
    });
    found.sort((a, b) => b.updatedAt - a.updatedAt);
    return c.json({ projects: found, needsConfirm: false });
  });

  app.get('/:projectId', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('projectId');
    const p = user.confirmed && shares.has(id, user.email) ? read(id) : null;
    // The same answer whether it isn't shared or doesn't exist.
    if (!p) return c.json(problem(NOT_SHARED), 404);
    const { project, version, updatedAt } = p.saved;
    return c.json({ project, version, updatedAt, owner: p.owner });
  });

  return app;
}
