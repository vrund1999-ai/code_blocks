// Projects saved to the signed-in account:
//   GET    /api/projects              { projects: [{ id, name, version, updatedAt }] }
//   GET    /api/projects/:projectId   { project, version, updatedAt, editors }: `editors` when others may edit it
//   PUT    /api/projects/:projectId   { project, baseVersion }  → { version, updatedAt }
//   DELETE /api/projects/:projectId   deletes the saved copy and its history, stops its server workflows and unpublishes it
//   GET    /api/projects/:projectId/versions      { versions: [{ id, name, label, savedAt, screens, elements, blocks }] }
//   GET    /api/projects/:projectId/versions/:id  { project }
//   POST   /api/projects/:projectId/versions      { project, label }  → the version kept
// app.ts checks that the project is the account's before these run.

import { parseProject, ProjectFormatError } from '@code-blocks/engine/project';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthEnv } from './authRoutes';
import type { SqliteProjects } from './projects';
import type { SqlitePublications } from './publications';
import { OWNER_LOCK_MS, type SqliteShares } from './shares';
import type { Workflows } from './workflows';

/** The biggest project accepted. */
export const MAX_PROJECT_BYTES = 2 * 1024 * 1024;

export const NOT_SAVED = 'This project isn’t saved to your account.';
export const CHANGED_ELSEWHERE = 'This project was changed in another tab or browser after you opened it here.';
export const NO_SUCH_VERSION = 'That version isn’t kept any more.';
/** The longest name a kept version can be given. */
export const MAX_LABEL = 60;

const problem = (message: string) => ({ error: { message } });

/** The project sent to be kept, or a message saying what's wrong. */
function parseSent(project: unknown, projectId: string): ReturnType<typeof parseProject> | string {
  let parsed;
  try {
    parsed = parseProject(project);
  } catch (err) {
    if (err instanceof ProjectFormatError) return `The project can’t be saved. ${err.message}`;
    throw err;
  }
  if (parsed.id !== projectId) return 'The project’s id doesn’t match the address it was sent to.';
  return parsed;
}

/** The body of a save, or a message saying what's wrong. */
export function parseSave(body: unknown, projectId: string): { project: ReturnType<typeof parseProject>; base: number | null | 'any' } | string {
  if (typeof body !== 'object' || body === null) return 'Send { project, baseVersion } as JSON.';
  const { project, baseVersion } = body as Record<string, unknown>;
  const base = baseVersion === undefined ? null : baseVersion;
  if (!(base === null || base === 'any' || (typeof base === 'number' && Number.isSafeInteger(base) && base > 0))) {
    return '"baseVersion" must be the version the project was opened at, null for a new project, or "any".';
  }
  const parsed = parseSent(project, projectId);
  return typeof parsed === 'string' ? parsed : { project: parsed, base };
}

export function projectRoutes(projects: SqliteProjects, workflows: Workflows, publications?: SqlitePublications, shares?: SqliteShares) {
  const app = new Hono<AuthEnv>();

  app.get('/', (c) => c.json({ projects: projects.list(c.get('user')!.id) }));

  app.get('/:projectId', (c) => {
    const saved = projects.get(c.req.param('projectId'));
    if (!saved) return c.json(problem(NOT_SAVED), 404);
    const editors = !!shares?.hasEditors(saved.id);
    return c.json({ project: saved.project, version: saved.version, updatedAt: saved.updatedAt, editors });
  });

  const sizeLimit = bodyLimit({ maxSize: MAX_PROJECT_BYTES, onError: (c) => c.json(problem('The project is too big to save (over 2 MB).'), 413) });

  app.get('/:projectId/versions', (c) => c.json({ versions: projects.versions(c.req.param('projectId')) }));

  app.get('/:projectId/versions/:versionId', (c) => {
    const project = projects.version(c.req.param('projectId'), Number(c.req.param('versionId')) || 0);
    return project ? c.json({ project }) : c.json(problem(NO_SUCH_VERSION), 404);
  });

  app.post('/:projectId/versions', sizeLimit, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(problem('The request body must be JSON.'), 400);
    }
    const { project, label } = (body ?? {}) as Record<string, unknown>;
    const name = typeof label === 'string' ? label.trim() : '';
    if (!name || name.length > MAX_LABEL) return c.json(problem(`"label" must be 1 to ${MAX_LABEL} characters.`), 400);
    const parsed = parseSent(project, c.req.param('projectId'));
    if (typeof parsed === 'string') return c.json(problem(parsed), 400);
    return c.json(projects.keep(parsed, name));
  });

  app.put(
    '/:projectId',
    sizeLimit,
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json(problem('The request body must be JSON.'), 400);
      }
      const req = parseSave(body, c.req.param('projectId'));
      if (typeof req === 'string') return c.json(problem(req), 400);
      // While someone it's shared with is editing, the owner waits (or takes over).
      const user = c.get('user')!;
      const held = shares?.holder(req.project.id);
      if (held && held.userId !== user.id) {
        return c.json({ ...problem(`${held.email} is editing this project.`), holder: held.email }, 423);
      }
      const result = projects.save(user.id, req.project, req.base);
      if (result.ok && shares?.hasEditors(req.project.id)) shares.lock(req.project.id, user, OWNER_LOCK_MS);
      if (!result.ok) return c.json({ ...problem(CHANGED_ELSEWHERE), current: result.current }, 409);
      return c.json({ version: result.saved.version, updatedAt: result.saved.updatedAt });
    },
  );

  // Its table rows and secrets are kept for a while, in case it's opened from a file again (cleanup.ts).
  app.delete('/:projectId', (c) => {
    const id = c.req.param('projectId');
    workflows.undeploy(id);
    publications?.unpublish(id);
    shares?.removeProject(id);
    return projects.remove(id) ? c.json({ ok: true }) : c.json(problem(NOT_SAVED), 404);
  });

  return app;
}
