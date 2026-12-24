// "Describe your app":
//   GET  /api/generate  → { available, remaining }
//   POST /api/generate  { description }  → { app, remaining }
// Signed-in accounts only, a few a day each.

import { MAX_DESCRIPTION } from '@code-blocks/engine/appSpec';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthEnv } from './authRoutes';
import { GenerateError, type GenerateApp } from './generate';
import type { GenerateUsage } from './generateUsage';

export const NOT_SET_UP = '“Describe your app” isn’t set up on this server.';
export const NONE_LEFT = 'No more apps can be built from descriptions today. Try again tomorrow.';

const problem = (message: string) => ({ error: { message } });

export function generateRoutes(generate: GenerateApp | undefined, usage: GenerateUsage) {
  const app = new Hono<AuthEnv>();

  app.get('/', (c) => c.json({ available: !!generate, remaining: generate ? usage.remaining(c.get('user')!.id) : 0 }));

  app.post('/', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json(problem('The description is too long.'), 413) }), async (c) => {
    if (!generate) return c.json(problem(NOT_SET_UP), 503);
    const body = (await c.req.json().catch(() => null)) as { description?: unknown } | null;
    const description = typeof body?.description === 'string' ? body.description.trim() : '';
    if (!description) return c.json(problem('Describe the app you’d like.'), 400);
    if (description.length > MAX_DESCRIPTION) return c.json(problem(`Keep the description under ${MAX_DESCRIPTION} characters.`), 400);
    const userId = c.get('user')!.id;
    if (!usage.take(userId)) return c.json(problem(NONE_LEFT), 429);
    try {
      const spec = await generate(description, c.req.raw.signal);
      return c.json({ app: spec, remaining: usage.remaining(userId) });
    } catch (err) {
      if (!(err instanceof GenerateError)) {
        usage.refund(userId);
        throw err;
      }
      if (!err.billed) usage.refund(userId);
      return c.json(problem(err.message), err.status);
    }
  });

  return app;
}
