// Projects saved to accounts. Each save carries the version it was based
// on, so a copy edited in another tab or browser isn't overwritten by
// mistake. Which account a project belongs to is kept by SqliteUsers
// (project_owners); the routes check it before reaching this store.
//
// Earlier copies of each project are kept too, so one can be brought back:
// as it was before a save, about every ten minutes of editing, before a save
// that replaces a copy changed elsewhere, and whenever the editor asks.

import type { Project, UIElement } from '@code-blocks/engine/project';
import type { DatabaseSync } from 'node:sqlite';

export interface SavedProjectMeta {
  id: string;
  name: string;
  /** Goes up by one with every save. */
  version: number;
  /** When it was last saved, in ms since 1970. */
  updatedAt: number;
}

export interface SavedProject extends SavedProjectMeta {
  project: Project;
}

/** An earlier copy of a project. */
export interface VersionMeta {
  id: number;
  name: string;
  /** Why it was kept, or the name the person gave it; null for one kept automatically. */
  label: string | null;
  /** When the project was like this, in ms since 1970. */
  savedAt: number;
  screens: number;
  elements: number;
  blocks: number;
}

/** While a project is being edited, a copy is kept about this often. */
export const VERSION_EVERY_MS = 10 * 60 * 1000;
/** How many automatic copies are kept per project, and how many labelled ones. */
export const MAX_AUTO_VERSIONS = 30;
export const MAX_LABELLED_VERSIONS = 20;

const countElements = (el: UIElement): number => el.children.reduce((n, child) => n + 1 + countElements(child), 0);

const VERSION_COLUMNS = 'id, name, label, saved_at AS savedAt, screens, elements, blocks';

/**
 * `base` is the version the editor's copy was based on: null for a project
 * that was never saved, or 'any' to replace whatever is saved.
 */
export type SaveResult = { ok: true; saved: SavedProjectMeta } | { ok: false; current: SavedProjectMeta };

export class SqliteProjects {
  constructor(private db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        version INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS projects_by_user ON projects (user_id, updated_at);
      CREATE TABLE IF NOT EXISTS project_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        label TEXT,
        data TEXT NOT NULL,
        saved_at INTEGER NOT NULL,
        screens INTEGER NOT NULL,
        elements INTEGER NOT NULL,
        blocks INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS project_versions_by_project ON project_versions (project_id, id);
    `);
  }

  /** The account's projects, the latest saved first. */
  list(userId: string): SavedProjectMeta[] {
    return this.db
      .prepare('SELECT id, name, version, updated_at AS updatedAt FROM projects WHERE user_id = ? ORDER BY updated_at DESC, id')
      .all(userId) as unknown as SavedProjectMeta[];
  }

  get(id: string): SavedProject | undefined {
    const row = this.db.prepare('SELECT id, name, version, updated_at AS updatedAt, data FROM projects WHERE id = ?').get(id) as
      | (SavedProjectMeta & { data: string })
      | undefined;
    if (!row) return undefined;
    const { data, ...meta } = row;
    return { ...meta, project: JSON.parse(data) as Project };
  }

  private meta(id: string): SavedProjectMeta | undefined {
    return this.db.prepare('SELECT id, name, version, updated_at AS updatedAt FROM projects WHERE id = ?').get(id) as
      | SavedProjectMeta
      | undefined;
  }

  save(userId: string, project: Project, base: number | null | 'any', now = Date.now()): SaveResult {
    const current = this.meta(project.id);
    if (current && base !== 'any' && base !== current.version) return { ok: false, current };
    const version = (current?.version ?? 0) + 1;
    const data = JSON.stringify(project);
    if (current) this.keepReplaced(project.id, data, base === 'any', now);
    this.db
      .prepare(
        `INSERT INTO projects (id, user_id, name, data, version, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, data = excluded.data, version = excluded.version, updated_at = excluded.updated_at`,
      )
      .run(project.id, userId, project.name, data, version, now);
    return { ok: true, saved: { id: project.id, name: project.name, version, updatedAt: now } };
  }

  /** Keeps the saved copy that `next` is about to replace, when it's time to or `always`. */
  private keepReplaced(id: string, next: string, always: boolean, now: number) {
    const saved = this.db.prepare('SELECT data, updated_at AS updatedAt FROM projects WHERE id = ?').get(id) as {
      data: string;
      updatedAt: number;
    };
    if (saved.data === next) return;
    const last = this.db.prepare('SELECT saved_at AS savedAt FROM project_versions WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(id) as
      | { savedAt: number }
      | undefined;
    if (!always && last && now - last.savedAt < VERSION_EVERY_MS) return;
    this.addVersion(id, saved.data, always ? 'Replaced by another copy' : null, saved.updatedAt);
  }

  private addVersion(projectId: string, data: string, label: string | null, savedAt: number): VersionMeta {
    const latest = this.db
      .prepare(`SELECT ${VERSION_COLUMNS}, data FROM project_versions WHERE project_id = ? ORDER BY id DESC LIMIT 1`)
      .get(projectId) as (VersionMeta & { data: string }) | undefined;
    // The same as the latest copy: it's labelled, unless it already has another label.
    if (latest && latest.data === data && (label === null || latest.label === null)) {
      const { data: _, ...meta } = latest;
      if (label === null) return meta;
      this.db.prepare('UPDATE project_versions SET label = ?, saved_at = ? WHERE id = ?').run(label, savedAt, meta.id);
      return { ...meta, label, savedAt };
    }
    const project = JSON.parse(data) as Project;
    const counts = {
      screens: project.screens.length,
      elements: project.screens.reduce((n, s) => n + countElements(s.root), 0),
      blocks: project.graph.nodes.length,
    };
    const id = Number(
      this.db
        .prepare(
          `INSERT INTO project_versions (project_id, name, label, data, saved_at, screens, elements, blocks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(projectId, project.name, label, data, savedAt, counts.screens, counts.elements, counts.blocks).lastInsertRowid,
    );
    this.prune(projectId, 'label IS NULL', MAX_AUTO_VERSIONS);
    this.prune(projectId, 'label IS NOT NULL', MAX_LABELLED_VERSIONS);
    return { id, name: project.name, label, savedAt, ...counts };
  }

  /** Drops the oldest copies of one kind beyond `keep`. */
  private prune(projectId: string, kind: 'label IS NULL' | 'label IS NOT NULL', keep: number) {
    this.db
      .prepare(
        `DELETE FROM project_versions WHERE id IN
           (SELECT id FROM project_versions WHERE project_id = ? AND ${kind} ORDER BY id DESC LIMIT -1 OFFSET ?)`,
      )
      .run(projectId, keep);
  }

  /** Keeps a copy of the project as it is in the editor now. */
  keep(project: Project, label: string, now = Date.now()): VersionMeta {
    return this.addVersion(project.id, JSON.stringify(project), label, now);
  }

  /** The project's earlier copies, the latest kept first. */
  versions(projectId: string): VersionMeta[] {
    return this.db
      .prepare(`SELECT ${VERSION_COLUMNS} FROM project_versions WHERE project_id = ? ORDER BY id DESC`)
      .all(projectId) as unknown as VersionMeta[];
  }

  version(projectId: string, id: number): Project | undefined {
    const row = this.db.prepare('SELECT data FROM project_versions WHERE project_id = ? AND id = ?').get(projectId, id) as
      | { data: string }
      | undefined;
    return row && (JSON.parse(row.data) as Project);
  }

  /** Removes the saved copy and its history. False when it wasn't saved. */
  remove(id: string): boolean {
    this.db.prepare('DELETE FROM project_versions WHERE project_id = ?').run(id);
    return Number(this.db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes) > 0;
  }
}
