// Deployed projects: the copy of a project the server runs its workflows
// from. The editor sends it with *Deploy*; edits made afterwards don't reach
// the server until the project is deployed again.

import type { DatabaseSync } from 'node:sqlite';
import type { DeployRequest } from './validate';

export interface Deployment extends DeployRequest {
  projectId: string;
  /** When it was deployed, as an ISO date. */
  deployedAt: string;
}

export interface DeploymentStore {
  get(projectId: string): Deployment | undefined;
  /** Adds the deployment, or replaces the project's earlier one. */
  put(deployment: Deployment): void;
  /** False when the project wasn't deployed. */
  remove(projectId: string): boolean;
  all(): Deployment[];
  /**
   * Takes a scheduled run, so only one of the servers sharing the database does
   * it. True for the first to ask.
   */
  claim(projectId: string, nodeId: string, due: number): boolean;
}

export class SqliteDeployments implements DeploymentStore {
  constructor(private db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS deployments (
        project_id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        deployed_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS schedule_claims (
        project_id TEXT NOT NULL,
        node_id TEXT NOT NULL,
        due INTEGER NOT NULL,
        PRIMARY KEY (project_id, node_id, due)
      ) STRICT;
    `);
  }

  get(projectId: string): Deployment | undefined {
    const row = this.db.prepare('SELECT data FROM deployments WHERE project_id = ?').get(projectId) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : undefined;
  }

  put(d: Deployment): void {
    this.db
      .prepare(
        `INSERT INTO deployments (project_id, data, deployed_at) VALUES (?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET data = excluded.data, deployed_at = excluded.deployed_at`,
      )
      .run(d.projectId, JSON.stringify(d), d.deployedAt);
  }

  remove(projectId: string): boolean {
    return Number(this.db.prepare('DELETE FROM deployments WHERE project_id = ?').run(projectId).changes) > 0;
  }

  claim(projectId: string, nodeId: string, due: number): boolean {
    // Claims from before yesterday can't be asked about again.
    this.db.prepare('DELETE FROM schedule_claims WHERE project_id = ? AND node_id = ? AND due < ?').run(projectId, nodeId, due - 86_400_000);
    return (
      Number(this.db.prepare('INSERT OR IGNORE INTO schedule_claims (project_id, node_id, due) VALUES (?, ?, ?)').run(projectId, nodeId, due).changes) > 0
    );
  }

  all(): Deployment[] {
    const rows = this.db.prepare('SELECT data FROM deployments ORDER BY project_id').all() as unknown as { data: string }[];
    return rows.map((r) => JSON.parse(r.data));
  }
}
