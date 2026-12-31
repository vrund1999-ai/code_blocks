// Who a project has been shared with, and who is editing it now.
//
// A share is for an email address, so someone can be invited before they have
// an account; it counts only once an account has confirmed that address
// (BE-16). Which account a project belongs to is kept by SqliteUsers, and the
// saved copy by SqliteProjects.
//
// A shared project is edited by one person at a time: whoever holds its lock.
// A lock lapses unless it's renewed, so a closed page can't keep it.

import type { DatabaseSync } from 'node:sqlite';
import { normalizeEmail } from './users';

/** The most people one project can be shared with. */
export const MAX_SHARES = 20;
/** How long an editor's lock lasts without being renewed. */
export const EDITOR_LOCK_MS = 90_000;
/** How long the owner keeps a project that can be edited by others, after saving it. */
export const OWNER_LOCK_MS = 2 * 60_000;

export type ShareRole = 'view' | 'edit';

export interface Share {
  email: string;
  role: ShareRole;
}

export interface Lock {
  userId: string;
  email: string;
}

export class SqliteShares {
  constructor(private db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS project_shares (
        project_id TEXT NOT NULL,
        email TEXT NOT NULL COLLATE NOCASE,
        created_at INTEGER NOT NULL,
        role TEXT NOT NULL DEFAULT 'view',
        PRIMARY KEY (project_id, email)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS project_shares_by_email ON project_shares (email);
      CREATE TABLE IF NOT EXISTS project_locks (
        project_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
    `);
    // Databases made when projects could only be looked at.
    const columns = db.prepare('PRAGMA table_info(project_shares)').all() as { name: string }[];
    if (!columns.some((c) => c.name === 'role')) db.exec("ALTER TABLE project_shares ADD COLUMN role TEXT NOT NULL DEFAULT 'view'");
  }

  /** Who the project is shared with, the first invited first. */
  list(projectId: string): Share[] {
    const rows = this.db.prepare('SELECT email, role FROM project_shares WHERE project_id = ? ORDER BY created_at, email').all(projectId);
    return (rows as unknown as Share[]).map(({ email, role }) => ({ email, role }));
  }

  /** What the address may do with the project, or null when it isn't shared with it. */
  role(projectId: string, email: string): ShareRole | null {
    const row = this.db
      .prepare('SELECT role FROM project_shares WHERE project_id = ? AND email = ?')
      .get(projectId, normalizeEmail(email)) as { role: ShareRole } | undefined;
    return row?.role ?? null;
  }

  /** Shares the project with the address, or changes what it may do. */
  add(projectId: string, email: string, role: ShareRole, now = Date.now()) {
    this.db
      .prepare(
        `INSERT INTO project_shares (project_id, email, created_at, role) VALUES (?, ?, ?, ?)
         ON CONFLICT (project_id, email) DO UPDATE SET role = excluded.role`,
      )
      .run(projectId, normalizeEmail(email), now, role);
  }

  remove(projectId: string, email: string) {
    this.db.prepare('DELETE FROM project_shares WHERE project_id = ? AND email = ?').run(projectId, normalizeEmail(email));
  }

  /** Whether anyone but the owner may change the project. */
  hasEditors(projectId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM project_shares WHERE project_id = ? AND role = 'edit'").get(projectId);
  }

  /** The projects shared with the address. */
  sharedWith(email: string): string[] {
    const rows = this.db.prepare('SELECT project_id AS id FROM project_shares WHERE email = ?').all(normalizeEmail(email));
    return (rows as { id: string }[]).map((r) => r.id);
  }

  /** Who is editing the project, if anyone is. */
  holder(projectId: string, now = Date.now()): Lock | null {
    const row = this.db
      .prepare('SELECT user_id AS userId, email FROM project_locks WHERE project_id = ? AND expires_at > ?')
      .get(projectId, now) as Lock | undefined;
    return row ? { userId: row.userId, email: row.email } : null;
  }

  /** Takes or renews the lock. False when someone else holds it. */
  lock(projectId: string, user: { id: string; email: string }, ms: number, now = Date.now()): boolean {
    const held = this.holder(projectId, now);
    if (held && held.userId !== user.id) return false;
    this.db
      .prepare(
        `INSERT INTO project_locks (project_id, user_id, email, expires_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET user_id = excluded.user_id, email = excluded.email, expires_at = excluded.expires_at`,
      )
      .run(projectId, user.id, user.email, now + ms);
    return true;
  }

  /** Lets the lock go: whoever holds it, or only if `userId` does. */
  unlock(projectId: string, userId?: string) {
    this.db.prepare('DELETE FROM project_locks WHERE project_id = ? AND user_id = coalesce(?, user_id)').run(projectId, userId ?? null);
  }

  removeProject(projectId: string) {
    this.db.prepare('DELETE FROM project_shares WHERE project_id = ?').run(projectId);
    this.unlock(projectId);
  }
}
