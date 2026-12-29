// "Describe your app": asks Claude for an AppSpec (engine/appSpec.ts). The
// editor turns it into a project.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { AppChanges, AppSpec } from '@code-blocks/engine/appSpec';
import { z } from 'zod';
import { BLOCKS, CHANGE_PROMPT, ELEMENT_GUIDE, SYSTEM_PROMPT } from './generatePrompt';

export const GENERATE_MODEL = 'claude-opus-5-6';

/** Why no app came back, with a message for the person. `billed`: the model did the work. */
export class GenerateError extends Error {
  constructor(
    message: string,
    readonly status: 422 | 502 | 503,
    readonly billed: boolean,
  ) {
    super(message);
    this.name = 'GenerateError';
  }
}

export type GenerateApp = (description: string, signal?: AbortSignal) => Promise<AppSpec>;
export type GenerateChanges = (request: string, app: AppSpec, signal?: AbortSignal) => Promise<AppChanges>;

const setting = z.strictObject({ key: z.string(), value: z.string() });
const types = <T extends string>(list: T[]) => z.enum(list as [T, ...T[]]);

const elementType = types(Object.keys(ELEMENT_GUIDE) as AppSpec['screens'][number]['elements'][number]['type'][]);
const element = { id: z.string(), type: elementType, parent: z.string(), name: z.string(), settings: z.array(setting) };
const variable = z.strictObject({ name: z.string(), type: z.enum(['text', 'number', 'boolean', 'list', 'record']), initial: z.string() });
const column = { name: z.string(), type: z.enum(['text', 'number', 'boolean']) };
const table = z.strictObject({ name: z.string(), visitors: z.enum(['read', 'read-add', 'add']), columns: z.array(z.strictObject(column)) });
const block = z.strictObject({ id: z.string(), type: types(BLOCKS.map((b) => b.type)), settings: z.array(setting) });
const wire = z.strictObject({ from: z.string(), fromPin: z.string(), to: z.string(), toPin: z.string() });

export const appSpecSchema = z.strictObject({
  name: z.string(),
  screens: z.array(z.strictObject({ name: z.string(), elements: z.array(z.strictObject(element)) })),
  variables: z.array(variable),
  tables: z.array(table),
  blocks: z.array(block),
  wires: z.array(wire),
}) satisfies z.ZodType<AppSpec>;

export const appChangesSchema = z.strictObject({
  summary: z.string(),
  addScreens: z.array(z.strictObject({ name: z.string() })),
  addElements: z.array(z.strictObject({ ...element, screen: z.string(), before: z.string() })),
  changeElements: z.array(z.strictObject({ id: z.string(), name: z.string(), settings: z.array(setting) })),
  removeElements: z.array(z.string()),
  moveElements: z.array(z.strictObject({ id: z.string(), screen: z.string(), parent: z.string(), before: z.string() })),
  addVariables: z.array(variable),
  addTables: z.array(table),
  addColumns: z.array(z.strictObject({ ...column, table: z.string() })),
  addBlocks: z.array(block),
  changeBlocks: z.array(z.strictObject({ id: z.string(), settings: z.array(setting) })),
  removeBlocks: z.array(z.string()),
  addWires: z.array(wire),
  removeWires: z.array(wire),
}) satisfies z.ZodType<AppChanges>;

const UNUSABLE = 'That couldn’t be done. Try wording it another way, or more simply.';

/** What's in the model's reply, or a GenerateError saying why there's nothing. */
export function readReply<T>(message: { stop_reason: string | null; content: { type: string; text?: string }[] }, schema: z.ZodType<T>): T {
  const stop = message.stop_reason;
  if (stop === 'refusal') throw new GenerateError('Claude won’t do that. Try asking for something else.', 422, true);
  if (stop === 'max_tokens') throw new GenerateError('That’s too much to do in one go. Ask for less at a time.', 422, true);
  if (stop !== 'end_turn') throw new GenerateError(UNUSABLE, 502, true);
  const text = message.content.filter((b) => b.type === 'text').pop()?.text ?? '';
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new GenerateError(UNUSABLE, 502, true);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new GenerateError(UNUSABLE, 502, true);
  return parsed.data;
}

async function ask<T>(client: Anthropic, system: string, content: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  let message;
  try {
    const stream = client.beta.messages.stream(
      {
        model: GENERATE_MODEL,
        max_tokens: 32000,
        output_config: { effort: 'medium', format: zodOutputFormat(schema) },
        // If a safety check declines, the API retries on another model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content }],
      },
      { signal },
    );
    message = await stream.finalMessage();
  } catch (err) {
    // Given up on while Claude was working, so it still counts: otherwise
    // starting and cancelling would get round the daily cap.
    if (err instanceof Anthropic.APIUserAbortError) throw new GenerateError('Cancelled.', 502, true);
    console.error('Describe your app:', err);
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new GenerateError('The server’s Claude API key was refused. Ask whoever runs it to check the key.', 503, false);
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new GenerateError('Claude is busy right now. Try again in a minute.', 503, false);
    }
    if (err instanceof Anthropic.APIError) throw new GenerateError('Claude couldn’t be reached. Try again in a moment.', 502, false);
    throw new GenerateError(UNUSABLE, 502, false);
  }
  return readReply(message, schema);
}

export const claudeGenerator =
  (client = new Anthropic()): GenerateApp =>
  (description, signal) =>
    ask(client, SYSTEM_PROMPT, description, appSpecSchema, signal);

export const claudeChanger =
  (client = new Anthropic()): GenerateChanges =>
  (request, app, signal) =>
    ask(client, CHANGE_PROMPT, `The app:\n${JSON.stringify(app)}\n\nWhat to change:\n${request}`, appChangesSchema, signal);
