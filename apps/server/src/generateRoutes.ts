// "Describe your app":
//   GET  /api/generate  → { available, remaining }
//   POST /api/generate  { description }  → { app, remaining }
//   POST /api/generate/change  { description, app }  → { changes, remaining }
// Signed-in accounts only, a few a day each.

import { MAX_DESCRIPTION, MAX_OUTLINE, type AppSpec } from '@code-blocks/engine/appSpec';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthEnv } from './authRoutes';
import { GenerateError, type GenerateApp, type GenerateChanges } from './generate';
import type { GenerateUsage } from './generateUsage';

export const NOT_SET_UP = '“Describe your app” isn’t set up on this server.';
export const NONE_LEFT = 'You’ve used up today’s requests to Claude. Try again tomorrow.';

const problem = (message: string) => ({ error: { message } });

export const TOO_BIG = 'This app is too big to be changed this way.';

const limit = bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json(problem(TOO_BIG), 413) });

type Body = { description?: unknown; app?: unknown } | null;

export function generateRoutes(generate: GenerateApp | undefined, change: GenerateChanges | undefined, usage: GenerateUsage) {
  const app = new Hono<AuthEnv>();

  app.get('/', (c) => c.json({ available: !!generate, remaining: generate ? usage.remaining(c.get('user')!.id) : 0 }));

  /** The description, or why it can't be used. */
  const described = (body: Body) => {
    const description = typeof body?.description === 'string' ? body.description.trim() : '';
    if (!description) return { error: 'Say what you’d like.' };
    if (description.length > MAX_DESCRIPTION) return { error: `Keep it under ${MAX_DESCRIPTION} characters.` };
    return { description };
  };

  /** Counts one against the day's cap, asks, and gives it back if nothing was billed. */
  const counted = async <T>(c: Context<AuthEnv>, key: string, run: () => Promise<T>) => {
    const userId = c.get('user')!.id;
    if (!usage.take(userId)) return c.json(problem(NONE_LEFT), 429);
    try {
      const result = await run();
      return c.json({ [key]: result, remaining: usage.remaining(userId) });
    } catch (err) {
      if (!(err instanceof GenerateError)) {
        usage.refund(userId);
        throw err;
      }
      if (!err.billed) usage.refund(userId);
      return c.json(problem(err.message), err.status);
    }
  };

  app.post('/', limit, async (c) => {
    if (!generate) return c.json(problem(NOT_SET_UP), 503);
    const { description, error } = described((await c.req.json().catch(() => null)) as Body);
    if (error !== undefined) return c.json(problem(error), 400);
    return counted(c, 'app', () => generate(description, c.req.raw.signal));
  });

  app.post('/change', limit, async (c) => {
    if (!change) return c.json(problem(NOT_SET_UP), 503);
    const body = (await c.req.json().catch(() => null)) as Body;
    const { description, error } = described(body);
    if (error !== undefined) return c.json(problem(error), 400);
    const outline = body!.app as AppSpec | undefined;
    if (!Array.isArray(outline?.screens) || !Array.isArray(outline.blocks)) return c.json(problem('No app was sent.'), 400);
    if (JSON.stringify(outline).length > MAX_OUTLINE) return c.json(problem(TOO_BIG), 413);
    return counted(c, 'changes', () => change(description, outline, c.req.raw.signal));
  });

  return app;
}
