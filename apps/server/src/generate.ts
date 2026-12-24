// "Describe your app": asks Claude for an AppSpec (engine/appSpec.ts). The
// editor turns it into a project.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { AppSpec } from '@code-blocks/engine/appSpec';
import { z } from 'zod';
import { BLOCKS, ELEMENT_GUIDE, SYSTEM_PROMPT } from './generatePrompt';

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

const setting = z.strictObject({ key: z.string(), value: z.string() });
const types = <T extends string>(list: T[]) => z.enum(list as [T, ...T[]]);

export const appSpecSchema = z.strictObject({
  name: z.string(),
  screens: z.array(
    z.strictObject({
      name: z.string(),
      elements: z.array(
        z.strictObject({
          id: z.string(),
          type: types(Object.keys(ELEMENT_GUIDE) as AppSpec['screens'][number]['elements'][number]['type'][]),
          parent: z.string(),
          name: z.string(),
          settings: z.array(setting),
        }),
      ),
    }),
  ),
  variables: z.array(z.strictObject({ name: z.string(), type: z.enum(['text', 'number', 'boolean', 'list', 'record']), initial: z.string() })),
  blocks: z.array(z.strictObject({ id: z.string(), type: types(BLOCKS.map((b) => b.type)), settings: z.array(setting) })),
  wires: z.array(z.strictObject({ from: z.string(), fromPin: z.string(), to: z.string(), toPin: z.string() })),
}) satisfies z.ZodType<AppSpec>;

const UNUSABLE = 'The app couldn’t be built from that. Try describing it another way, or more simply.';

/** The spec in the model's reply, or a GenerateError saying why there isn't one. */
export function readReply(message: { stop_reason: string | null; content: { type: string; text?: string }[] }): AppSpec {
  const stop = message.stop_reason;
  if (stop === 'refusal') throw new GenerateError('Claude won’t build that app. Try describing something else.', 422, true);
  if (stop === 'max_tokens') throw new GenerateError('That app is too big to build in one go. Ask for a smaller one.', 422, true);
  if (stop !== 'end_turn') throw new GenerateError(UNUSABLE, 502, true);
  const text = message.content.filter((b) => b.type === 'text').pop()?.text ?? '';
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new GenerateError(UNUSABLE, 502, true);
  }
  const parsed = appSpecSchema.safeParse(data);
  if (!parsed.success) throw new GenerateError(UNUSABLE, 502, true);
  return parsed.data;
}

export function claudeGenerator(client = new Anthropic()): GenerateApp {
  return async (description, signal) => {
    let message;
    try {
      const stream = client.beta.messages.stream(
        {
          model: GENERATE_MODEL,
          max_tokens: 32000,
          output_config: { effort: 'medium', format: zodOutputFormat(appSpecSchema) },
          // If a safety check declines, the API retries on another model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: description }],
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
    return readReply(message);
  };
}
