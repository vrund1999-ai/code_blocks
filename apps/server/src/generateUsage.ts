// How many apps have been asked for each day. Every one costs money, so the
// counts are kept in the database and survive a restart.

import type { DatabaseSync } from 'node:sqlite';

export interface DailyCaps {
  /** Per account. */
  account: number;
  /** For everyone together, since accounts are free to make. */
  total: number;
}

export const DEFAULT_CAPS: DailyCaps = { account: 10, total: 100 };

/** The day in UTC, such as 2026-12-23. */
const day = (now: Date) => now.toISOString().slice(0, 10);

export class GenerateUsage {
  constructor(
    private db: DatabaseSync,
    readonly caps: DailyCaps = DEFAULT_CAPS,
    private now: () => Date = () => new Date(),
  ) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS generations (
        user_id TEXT NOT NULL,
        day TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (user_id, day)
      ) STRICT;
    `);
  }

  /** How many more this account may ask for today. */
  remaining(userId: string): number {
    const today = day(this.now());
    const sum = (where: string, ...args: string[]) =>
      Number((this.db.prepare(`SELECT COALESCE(SUM(count), 0) AS n FROM generations WHERE ${where}`).get(...args) as { n: number }).n);
    return Math.max(0, Math.min(this.caps.account - sum('user_id = ? AND day = ?', userId, today), this.caps.total - sum('day = ?', today)));
  }

  /** Counts one before it's made, so requests at the same time can't pass the cap. False when there are none left. */
  take(userId: string): boolean {
    if (!this.remaining(userId)) return false;
    this.db
      .prepare('INSERT INTO generations (user_id, day, count) VALUES (?, ?, 1) ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1')
      .run(userId, day(this.now()));
    return true;
  }

  /** Gives back one that cost nothing, such as when Claude couldn't be reached. */
  refund(userId: string) {
    this.db.prepare('UPDATE generations SET count = MAX(count - 1, 0) WHERE user_id = ? AND day = ?').run(userId, day(this.now()));
  }
}
