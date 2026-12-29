import Anthropic from '@anthropic-ai/sdk';
import type { AppChanges, AppSpec } from '@code-blocks/engine/appSpec';
import { describe, expect, it } from 'vitest';
import { ELEMENT_DEFS } from '../../editor/src/model/elements';
import { createApp } from './app';
import { openDatabase } from './db';
import { appSpecSchema, claudeChanger, claudeGenerator, GenerateError, readReply, type GenerateApp } from './generate';
import { ELEMENT_GUIDE, SYSTEM_PROMPT } from './generatePrompt';
import { GenerateUsage } from './generateUsage';
import { signedIn } from './testAuth';

const changes: AppChanges = {
  summary: 'Added a title.',
  addScreens: [],
  addElements: [],
  changeElements: [],
  removeElements: [],
  moveElements: [],
  addVariables: [],
  addTables: [],
  addColumns: [],
  addBlocks: [],
  changeBlocks: [],
  removeBlocks: [],
  addWires: [],
  removeWires: [],
};
const spec: AppSpec = { name: 'Tips', screens: [{ name: 'Home', elements: [] }], variables: [], tables: [], blocks: [], wires: [] };
const ask = (description: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description }) });
const message = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;

function server(generate: GenerateApp | undefined, caps = { account: 2, total: 3 }, now = () => new Date('2026-12-23T10:00:00Z')) {
  return createApp({ generate, generateUsage: new GenerateUsage(openDatabase(':memory:'), caps, now) });
}

describe('“Describe your app” on the server', () => {
  it('needs an account, and says when it isn’t set up', async () => {
    expect((await server(async () => spec).request('/api/generate', ask('Tips'))).status).toBe(401);
    const off = await signedIn(server(undefined));
    expect(await (await off('/api/generate')).json()).toEqual({ available: false, remaining: 0 });
    expect((await off('/api/generate', ask('Tips'))).status).toBe(503);
  });

  it('gives back the app, and stops at each account’s daily cap and then everyone’s', async () => {
    const asked: string[] = [];
    const app = server(async (d) => (asked.push(d), spec));
    const ada = await signedIn(app);
    const bo = await signedIn(app);
    expect(await (await ada('/api/generate', ask('  A tip calculator  '))).json()).toEqual({ app: spec, remaining: 1 });
    expect(asked).toEqual(['A tip calculator']);
    await ada('/api/generate', ask('Another'));
    expect((await ada('/api/generate', ask('A third'))).status).toBe(429);
    expect((await bo('/api/generate', ask('Mine'))).status).toBe(200);
    expect((await bo('/api/generate', ask('Over the total'))).status).toBe(429);
    expect(asked).toHaveLength(3);
  });

  it('doesn’t count a request that cost nothing', async () => {
    let billed = false;
    const app = server(async () => {
      throw new GenerateError('No luck.', 502, billed);
    });
    const ada = await signedIn(app);
    const remaining = async () => ((await (await ada('/api/generate')).json()) as { remaining: number }).remaining;
    expect(await message(await ada('/api/generate', ask('Tips')))).toBe('No luck.');
    expect(await remaining()).toBe(2);
    billed = true;
    await ada('/api/generate', ask('Tips'));
    expect(await remaining()).toBe(1);
  });

  it('refuses an empty or very long description without asking Claude', async () => {
    const ada = await signedIn(server(async () => Promise.reject(new Error('should not be asked'))));
    expect((await ada('/api/generate', ask('   '))).status).toBe(400);
    expect((await ada('/api/generate', ask('x'.repeat(2001)))).status).toBe(400);
  });

  it('changes an app under the same caps, for signed-in people only', async () => {
    const app = createApp({
      generate: async () => spec,
      generateChanges: async () => changes,
      generateUsage: new GenerateUsage(openDatabase(':memory:'), { account: 1, total: 5 }),
    });
    const change = (body: object): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const request = change({ description: 'Add a title', app: spec });
    expect((await app.request('/api/generate/change', request)).status).toBe(401);
    const ada = await signedIn(app);
    expect((await ada('/api/generate/change', change({ description: 'Add a title' }))).status).toBe(400);
    const huge = { ...spec, name: 'x'.repeat(70_000) };
    expect((await ada('/api/generate/change', change({ description: 'Add a title', app: huge }))).status).toBe(413);
    expect(await (await ada('/api/generate/change', request)).json()).toEqual({ changes, remaining: 0 });
    expect((await ada('/api/generate', ask('Tips'))).status).toBe(429);
  });

  it('counts afresh the next day', () => {
    let now = new Date('2026-12-23T23:59:00Z');
    const usage = new GenerateUsage(openDatabase(':memory:'), { account: 1, total: 5 }, () => now);
    expect(usage.take('a')).toBe(true);
    expect(usage.take('a')).toBe(false);
    now = new Date('2026-12-24T00:01:00Z');
    expect(usage.take('a')).toBe(true);
  });
});

describe('Claude’s reply', () => {
  const reply = (stop_reason: string, text: string) => ({ stop_reason, content: [{ type: 'thinking' }, { type: 'text', text }] });

  it('is read when it’s a whole app', () => {
    expect(readReply(reply('end_turn', JSON.stringify(spec)), appSpecSchema)).toEqual(spec);
  });

  it.each([
    ['refusal', '', 'won’t do that'],
    ['max_tokens', '{', 'too much'],
    ['schema_enforcement_failed', '{', 'couldn’t be done'],
    ['end_turn', 'not JSON', 'couldn’t be done'],
    ['end_turn', '{"name":"x"}', 'couldn’t be done'],
  ])('says why when there’s no app (%s)', (stop, text, why) => {
    expect(() => readReply(reply(stop, text), appSpecSchema)).toThrow(why);
  });
});

describe('asking Claude', () => {
  /** A client whose request ends with `outcome`, keeping what was sent. */
  function client(outcome: () => Promise<unknown>) {
    const sent: Record<string, unknown>[] = [];
    const stream = (body: Record<string, unknown>) => (sent.push(body), { finalMessage: outcome });
    return { sent, client: { beta: { messages: { stream } } } as unknown as Anthropic };
  }

  it('sends the description with the schema the reply must follow', async () => {
    const fake = client(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(spec) }] }));
    expect(await claudeGenerator(fake.client)('A tip calculator')).toEqual(spec);
    expect(fake.sent[0]).toMatchObject({
      model: 'claude-opus-5-6',
      messages: [{ role: 'user', content: 'A tip calculator' }],
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
  });

  it('sends the app along with what to change', async () => {
    const fake = client(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(changes) }] }));
    expect(await claudeChanger(fake.client)('Add a title', spec)).toEqual(changes);
    expect(fake.sent[0]).toMatchObject({
      messages: [{ role: 'user', content: `The app:\n${JSON.stringify(spec)}\n\nWhat to change:\nAdd a title` }],
    });
  });

  it('counts a cancelled request, and not one that never reached Claude', async () => {
    const billed = (err: Error) =>
      claudeGenerator(client(() => Promise.reject(err)).client)('x').then(
        () => undefined,
        (e: GenerateError) => e.billed,
      );
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(await billed(new Anthropic.APIUserAbortError())).toBe(true);
      expect(await billed(new Anthropic.APIConnectionError({ message: 'offline' }))).toBe(false);
    } finally {
      console.error = quiet;
    }
  });
});

describe('what Claude is told', () => {
  it('only offers settings the editor’s elements have', () => {
    expect(Object.keys(ELEMENT_GUIDE).sort()).toEqual(Object.keys(ELEMENT_DEFS).sort());
    for (const [type, guide] of Object.entries(ELEMENT_GUIDE)) {
      const def = ELEMENT_DEFS[type as keyof typeof ELEMENT_DEFS];
      for (const key of Object.keys(guide.settings)) {
        expect(Object.hasOwn(def.defaults, key) || def.fields.some((f) => f.key === key), `${type}.${key}`).toBe(true);
      }
    }
  });

  it('lists the blocks, table, server, web request and custom ones too', () => {
    for (const type of ['event.click', 'table.add', 'server.schedule', 'action.fetch', 'custom.define', 'custom.call']) {
      expect(SYSTEM_PROMPT).toContain(`- ${type} `);
    }
    expect(SYSTEM_PROMPT).toContain('table: a table name');
  });
});
