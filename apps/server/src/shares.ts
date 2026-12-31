// Who a project has been shared with. A share is for an email address, so
// someone can be invited before they have an account; it counts only once an
// account has confirmed that address (BE-16). Which account a project belongs
// to is kept by SqliteUsers, and the saved copy by SqliteProjects.

import type { DatabaseSync } from 'node:sqlite';
import { normalizeEmail } from './users';

/** The most people one project can be shared with. */
export const MAX_SHARES = 20;

export class SqliteShares {
  constructor(private db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS project_shares (
        project_id TEXT NOT NULL,
        email TEXT NOT NULL COLLATE NOCASE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, email)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS project_shares_by_email ON project_shares (email);
    `);
  }

  /** The addresses the project is shared with, the first invited first. */
  list(projectId: string): string[] {
    const rows = this.db.prepare('SELECT email FROM project_shares WHERE project_id = ? ORDER BY created_at, email').all(projectId);
    return (rows as { email: string }[]).map((r) => r.email);
  }

  has(projectId: string, email: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM project_shares WHERE project_id = ? AND email = ?').get(projectId, normalizeEmail(email));
  }

  add(projectId: string, email: string, now = Date.now()) {
    this.db
      .prepare('INSERT OR IGNORE INTO project_shares (project_id, email, created_at) VALUES (?, ?, ?)')
      .run(projectId, normalizeEmail(email), now);
  }

  remove(projectId: string, email: string) {
    this.db.prepare('DELETE FROM project_shares WHERE project_id = ? AND email = ?').run(projectId, normalizeEmail(email));
  }

  /** The projects shared with the address. */
  sharedWith(email: string): string[] {
    const rows = this.db.prepare('SELECT project_id AS id FROM project_shares WHERE email = ?').all(normalizeEmail(email));
    return (rows as { id: string }[]).map((r) => r.id);
  }

  removeProject(projectId: string) {
    this.db.prepare('DELETE FROM project_shares WHERE project_id = ?').run(projectId);
  }
}
