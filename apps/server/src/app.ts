// The server's HTTP routes. Kept apart from main.ts so tests can call them
// with app.request() without opening a port.

import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { authRoutes, canUseProject, loadUser, requireUser, type AuthEnv } from './authRoutes';
import { fetchRoutes } from './fetchRoutes';
import type { GenerateApp, GenerateChanges } from './generate';
import { generateRoutes } from './generateRoutes';
import { GenerateUsage } from './generateUsage';
import { DEFAULT_LIMITS, clientAddress, MemoryCounts, rateLimit, RateLimiter, SqliteCounts, type Limit, type Limits } from './limits';
import type { Mailer } from './mailer';
import { ProjectMail } from './projectMail';
import { sharedRoutes, shareRoutes } from './shareRoutes';
import { SqliteShares } from './shares';
import { projectRoutes } from './projectRoutes';
import { SqliteProjects } from './projects';
import { SqlitePublications } from './publications';
import { publishedRoutes, publishRoutes } from './publishRoutes';
import { rowRoutes } from './rowRoutes';
import { SqliteRowStore, type RowStore } from './rows';
import { runGraph } from './run';
import { MemoryStore, type KeyValueStore } from './store';
import { parseRunRequest } from './validate';
import { openDatabase } from './db';
import { SqliteDeployments } from './deployments';
import { secretRoutes } from './secretRoutes';
import { SqliteSecrets, type SecretStore } from './secrets';
import { SqliteUsers } from './users';
import { hookRoutes, workflowRoutes } from './workflowRoutes';
import { Workflows } from './workflows';

/** The biggest run request accepted. */
export const MAX_BODY_BYTES = 1024 * 1024;

export interface AppOptions {
  store?: KeyValueStore;
  /** Data table rows. Defaults to a database in memory. */
  rows?: RowStore;
  /** Secrets such as API keys. Defaults to a database in memory. */
  secrets?: SecretStore;
  /** Deployed projects and their triggers. Defaults to one with nothing deployed, without schedules. */
  workflows?: Workflows;
  /** Accounts and sign-in. Defaults to a database in memory. */
  users?: SqliteUsers;
  /** Projects saved to accounts. Defaults to a database in memory. */
  projects?: SqliteProjects;
  /** Published apps. Defaults to a database in memory. */
  publications?: SqlitePublications;
  timeLimitMs?: number;
  /** Builds apps from descriptions. Left out, "Describe your app" is off. */
  generate?: GenerateApp;
  /** Changes an app from a description. */
  generateChanges?: GenerateChanges;
  /** The daily caps on it. Defaults to a database in memory. */
  generateUsage?: GenerateUsage;
  /** How often things may happen (limits.ts). Left out, nothing is limited. */
  limits?: Limits;
  /** Where the limits are counted, to share them between servers; in memory without it. */
  limitsDb?: DatabaseSync;
  /** Read where requests come from from X-Forwarded-For, for a server behind a proxy. */
  trustProxy?: boolean;
  /** Sends password reset links. Left out, nothing is sent. */
  mailer?: Mailer;
  /** Where the editor is, for links in emails (PUBLIC_URL). */
  publicUrl?: string;
  /** Who projects are shared with. In memory without it. */
  shares?: SqliteShares;
  /** Sends *Email me* blocks' email. Left out, it's made from `mailer`, and without that they can't send. */
  projectMail?: ProjectMail;
}

export const TOO_MANY_REQUESTS = 'Your account sent too many requests through the server.';
export const TOO_MANY_RUNS = 'Your account started too many test runs.';
export const TOO_MANY_CALLS = 'This project’s web addresses and forms were called too often.';

const problem = (message: string) => ({ error: { message } });
const PROJECT_ID = /^[\w-]{1,64}$/;

export function createApp(opts: AppOptions = {}) {
  const store = opts.store ?? new MemoryStore();
  const rows = opts.rows ?? new SqliteRowStore(':memory:');
  const secrets = opts.secrets ?? new SqliteSecrets(openDatabase(':memory:'));
  const users = opts.users ?? new SqliteUsers(openDatabase(':memory:'));
  const mail = opts.projectMail ?? (opts.mailer && new ProjectMail({ mailer: opts.mailer, users, db: opts.limitsDb, publicUrl: opts.publicUrl }));
  const workflows =
    opts.workflows ??
    new Workflows({ deployments: new SqliteDeployments(openDatabase(':memory:')), store, rows, secrets, mail, timeLimitMs: opts.timeLimitMs });
  const projects = opts.projects ?? new SqliteProjects(openDatabase(':memory:'));
  const publications = opts.publications ?? new SqlitePublications(openDatabase(':memory:'));
  const generateUsage = opts.generateUsage ?? new GenerateUsage(openDatabase(':memory:'));
  const app = new Hono<AuthEnv>().basePath('/api');

  app.use('*', loadUser(users));
  // Pages on other sites can't send forms here with the person's cookie.
  app.use('/auth/*', csrf());
  app.use('/projects/*', csrf());
  app.use('/run', csrf(), requireUser);
  app.use('/fetch', csrf(), requireUser);
  app.use('/projects', requireUser);
  app.use('/published/*', csrf());
  app.use('/generate/*', csrf(), requireUser);
  app.use('/shared/*', csrf(), requireUser);
  const shares = opts.shares ?? new SqliteShares(openDatabase(':memory:'));
  const limits = opts.limits;
  const addressOf = (c: Parameters<typeof clientAddress>[0]) => clientAddress(c, !!opts.trustProxy);
  const limiter = (name: keyof Limits, limit: Limit) =>
    new RateLimiter(limit, Date.now, opts.limitsDb ? new SqliteCounts(opts.limitsDb, name) : new MemoryCounts());
  if (limits) {
    const fetches = limiter('fetch', limits.fetch);
    const runs = limiter('run', limits.run);
    const calls = limiter('workflow', limits.workflow);
    const userId = (c: { get(key: 'user'): { id: string } | null }) => c.get('user')?.id ?? '';
    // After the sign-in checks above, so only signed-in requests count.
    app.post('/fetch', rateLimit(fetches, userId, TOO_MANY_REQUESTS));
    app.post('/run', rateLimit(runs, userId, TOO_MANY_RUNS));
    app.use('/hooks/:projectId/*', rateLimit(calls, (c) => c.req.param('projectId') ?? '', TOO_MANY_CALLS));
    app.post('/projects/:projectId/forms/*', rateLimit(calls, (c) => c.req.param('projectId') ?? '', TOO_MANY_CALLS));
  }

  // A project's routes are for the account it belongs to. Its forms stay
  // open, like its web addresses (/api/hooks), since they're how apps reach
  // its server workflows.
  app.use('/projects/:projectId/*', async (c, next) => {
    if (c.req.method === 'POST' && /^\/api\/projects\/[^/]+\/forms\//.test(c.req.path)) return next();
    if (!PROJECT_ID.test(c.req.param('projectId'))) return c.json(problem('That project id is not valid.'), 400);
    const refused = canUseProject(c, users, c.req.param('projectId'));
    if (refused) return refused;
    await next();
  });

  /** Everything kept for an account's projects, for when the account is deleted. */
  const deleteProjects = (userId: string) => {
    const ids = new Set([...users.projectsOf(userId), ...projects.list(userId).map((p) => p.id)]);
    for (const id of ids) {
      workflows.undeploy(id);
      publications.unpublish(id);
      projects.remove(id);
      rows.removeProject(id);
      secrets.removeProject(id);
      store.removeProject(id);
      shares.removeProject(id);
      // Cleared right away, so there's nothing left to do later.
      projects.forgetRemovals(id);
    }
  };

  app.route(
    '/auth',
    authRoutes(users, {
      limits: limits && {
        signIn: limiter('signIn', limits.signIn),
        signUp: limiter('signUp', limits.signUp),
        reset: limiter('reset', limits.reset),
        confirm: limiter('confirm', limits.confirm),
        addressOf,
      },
      trustProxy: opts.trustProxy,
      mailer: opts.mailer,
      publicUrl: opts.publicUrl,
      deleteProjects,
    }),
  );
  app.route('/projects', projectRoutes(projects, workflows, publications, shares));
  // Invitations are limited even with other limits off, as they email strangers.
  const sharing = { shares, projects, users, mailer: opts.mailer, publicUrl: opts.publicUrl };
  app.route('/projects', shareRoutes({ ...sharing, invites: limiter('invite', (limits ?? DEFAULT_LIMITS).invite) }));
  app.route('/shared', sharedRoutes(sharing));
  app.route('/projects', publishRoutes(publications));
  app.route('/projects', rowRoutes(rows));
  app.route('/projects', workflowRoutes(workflows));
  app.route('/projects', secretRoutes(secrets));
  app.route('/hooks', hookRoutes(workflows));
  app.route(
    '/published',
    publishedRoutes(
      publications,
      rows,
      limits && limiter('visitorRows', limits.visitorRows),
      limits && { project: limiter('visitorFetch', limits.visitorFetch), visitor: limiter('visitorFetchEach', limits.visitorFetchEach), addressOf },
    ),
  );
  app.route('/fetch', fetchRoutes());
  app.route('/generate', generateRoutes(opts.generate, opts.generateChanges, generateUsage));

  app.get('/health', (c) => c.json({ ok: true }));

  // Runs one event block of a graph and returns what happened. The graph,
  // its variables and what the event carries come with the request. The
  // editor uses it to try server workflows without deploying them.
  app.post(
    '/run',
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(problem('The request is too big (over 1 MB).'), 413) }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json(problem('The request body must be JSON.'), 400);
      }
      const req = parseRunRequest(body);
      if (typeof req === 'string') return c.json(problem(req), 400);
      // Runs can read the project's secrets and rows, so it has to be theirs.
      const refused = canUseProject(c, users, req.projectId);
      if (refused) return refused;
      return c.json(await runGraph(req, { store, rows, secrets, mail, timeLimitMs: opts.timeLimitMs, replies: req.replies }));
    },
  );

  app.notFound((c) => c.json(problem('Not found.'), 404));
  app.onError((err, c) => {
    if (err instanceof HTTPException && err.status === 403) {
      return c.json(problem('This request came from another site, so it was refused.'), 403);
    }
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json(problem('Something went wrong on the server.'), 500);
  });
  return app;
}
