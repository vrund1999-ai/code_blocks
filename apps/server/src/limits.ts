// Limits on how often something may happen, so a hosted server can't be used
// to guess passwords, make piles of accounts, or flood other sites with
// requests. Counts are kept in the database, so copies of the server that share
// it count together and a restart doesn't start them over.

import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Context, MiddlewareHandler } from 'hono';
import type { AuthEnv } from './authRoutes';

export interface Limit {
  /** How many times it may happen in each window. */
  count: number;
  /** The window, in seconds. */
  seconds: number;
}

export interface Limits {
  /** Failed sign-ins, per address and email. */
  signIn: Limit;
  /** New accounts, per address. */
  signUp: Limit;
  /** Password reset emails, per email. */
  reset: Limit;
  /** Links confirming an address, per email. */
  confirm: Limit;
  /** Invitations to look at a project, per account. */
  invite: Limit;
  /** Requests sent through the server (POST /api/fetch), per account. */
  fetch: Limit;
  /** Test runs from the editor (POST /api/run), per account. */
  run: Limit;
  /** Calls to a project's web addresses and forms, per project. */
  workflow: Limit;
  /** Rows added by visitors of a published app, per project. */
  visitorRows: Limit;
  /** Requests sent through the server for visitors of a published app, per project. */
  visitorFetch: Limit;
  /** Each visitor's share of those, per project and address. */
  visitorFetchEach: Limit;
}

export const DEFAULT_LIMITS: Limits = {
  signIn: { count: 10, seconds: 15 * 60 },
  signUp: { count: 5, seconds: 60 * 60 },
  reset: { count: 3, seconds: 60 * 60 },
  confirm: { count: 3, seconds: 60 * 60 },
  invite: { count: 20, seconds: 24 * 60 * 60 },
  fetch: { count: 60, seconds: 60 },
  run: { count: 60, seconds: 60 },
  workflow: { count: 120, seconds: 60 },
  visitorRows: { count: 30, seconds: 60 },
  visitorFetch: { count: 60, seconds: 60 },
  visitorFetchEach: { count: 20, seconds: 60 },
};

interface Window {
  start: number;
  count: number;
}

/** Where one limiter keeps its counts. */
export interface Counts {
  get(key: string): Window | undefined;
  /** Counts one, starting a new window when the last is `ms` old, and returns it. */
  add(key: string, now: number, ms: number): Window;
}

/** Counts in this server's memory. */
export class MemoryCounts implements Counts {
  private windows = new Map<string, Window>();

  get(key: string) {
    return this.windows.get(key);
  }

  add(key: string, now: number, ms: number) {
    const w = this.windows.get(key);
    if (w && now - w.start < ms) {
      w.count++;
      return w;
    }
    const fresh = { start: now, count: 1 };
    this.windows.set(key, fresh);
    if (this.windows.size > 10_000) {
      for (const [k, old] of this.windows) if (now - old.start >= ms) this.windows.delete(k);
    }
    return fresh;
  }
}

/** How many counts go by before windows that have ended are cleared out. */
const TIDY_EVERY = 1000;

/**
 * Counts in the database, shared by every server that opens it. Keys can hold
 * addresses and emails, so only their hashes are kept.
 */
export class SqliteCounts implements Counts {
  private added = 0;

  /** `name` keeps one limit's counts apart from another's. */
  constructor(
    private db: DatabaseSync,
    private name: string,
  ) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS rate_limits (name TEXT NOT NULL, key TEXT NOT NULL, start INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (name, key))',
    );
  }

  private hash(key: string) {
    return createHash('sha256').update(key).digest('base64');
  }

  get(key: string) {
    return this.db.prepare('SELECT start, count FROM rate_limits WHERE name = ? AND key = ?').get(this.name, this.hash(key)) as Window | undefined;
  }

  add(key: string, now: number, ms: number) {
    if (++this.added % TIDY_EVERY === 0) this.db.prepare('DELETE FROM rate_limits WHERE name = ? AND start <= ?').run(this.name, now - ms);
    // One statement, so two servers counting at once can't lose one.
    return this.db
      .prepare(
        `INSERT INTO rate_limits (name, key, start, count) VALUES (?1, ?2, ?3, 1)
         ON CONFLICT (name, key) DO UPDATE SET
           count = CASE WHEN ?3 - start >= ?4 THEN 1 ELSE count + 1 END,
           start = CASE WHEN ?3 - start >= ?4 THEN ?3 ELSE start END
         RETURNING start, count`,
      )
      .get(this.name, this.hash(key), now, ms) as unknown as Window;
  }
}

/** Counts up to `limit.count` per key in each window of `limit.seconds`. */
export class RateLimiter {
  constructor(
    readonly limit: Limit,
    private now: () => number = Date.now,
    private counts: Counts = new MemoryCounts(),
  ) {}

  /** Seconds until `key` may try again, or 0 when it may now. */
  wait(key: string): number {
    const w = this.counts.get(key);
    if (!w || this.now() - w.start >= this.limit.seconds * 1000) return 0;
    return w.count >= this.limit.count ? this.left(w) : 0;
  }

  /** Counts one for `key`. */
  count(key: string) {
    this.counts.add(key, this.now(), this.limit.seconds * 1000);
  }

  /** Counts one for `key`, unless it's over the limit. Returns the seconds to wait, or 0. */
  take(key: string): number {
    // Counted first and judged after, so servers sharing the counts can't both take the last one.
    const w = this.counts.add(key, this.now(), this.limit.seconds * 1000);
    return w.count > this.limit.count ? this.left(w) : 0;
  }

  /** Seconds until a window ends. */
  private left(w: Window) {
    return Math.ceil((w.start + this.limit.seconds * 1000 - this.now()) / 1000);
  }
}

/** "a minute", "3 minutes", "an hour"… for the messages. */
export function waitText(seconds: number): string {
  if (seconds < 60) return seconds <= 1 ? 'a second' : `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return minutes === 1 ? 'a minute' : `${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? 'an hour' : `${hours} hours`;
}

/** The 429 answer, with Retry-After. */
export function tooMany(c: Context, wait: number, message: string) {
  c.header('Retry-After', String(wait));
  return c.json({ error: { message: `${message} Try again in ${waitText(wait)}.` } }, 429);
}

/**
 * Where the request came from. Behind a proxy (TRUST_PROXY), that's the first
 * address in X-Forwarded-For; otherwise the connection's own address.
 */
export function clientAddress(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? 'unknown';
}

/** Refuses a request with 429 when its key is over the limit. */
export function rateLimit(
  limiter: RateLimiter,
  keyOf: (c: Context<AuthEnv>) => string,
  message: string,
): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const wait = limiter.take(keyOf(c));
    if (wait) return tooMany(c, wait, message);
    await next();
  };
}
