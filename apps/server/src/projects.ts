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
/** Copies from before other people's turns, kept apart so they never push out the owner's. */
export const MAX_TURN_VERSIONS = 10;

const countElements = (el: UIElement): number => el.children.reduce((n, child) => n + 1 + countElements(child), 0);

const VERSION_COLUMNS = 'id, name, label, saved_at AS savedAt, screens, elements, blocks';

/**
 * `base` is the version the editor's copy was based on: null for a project
 * that was never saved, or 'any' to replace whatever is saved.
 */
export type SaveResult = { ok: true; saved: SavedProjectMeta } | { ok: false; current: SavedProjectMeta };

/**
 * A table taken out of a saved project, or (with `tableId` '') a whole project
 * deleted, whose rows and other data are still to be cleared (cleanup.ts).
 */
export interface Removal {
  projectId: string;
  tableId: string;
  /** When it went, in ms since 1970. */
  since: number;
}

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
        blocks INTEGER NOT NULL,
        turn INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE INDEX IF NOT EXISTS project_versions_by_project ON project_versions (project_id, id);
      CREATE TABLE IF NOT EXISTS removals (
        project_id TEXT NOT NULL,
        table_id TEXT NOT NULL,
        since INTEGER NOT NULL,
        PRIMARY KEY (project_id, table_id)
      ) STRICT;
    `);
    // Databases made before turn copies were counted apart.
    const columns = db.prepare('PRAGMA table_info(project_versions)').all() as { name: string }[];
    if (!columns.some((c) => c.name === 'turn')) db.exec('ALTER TABLE project_versions ADD COLUMN turn INTEGER NOT NULL DEFAULT 0');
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
    const before = current && this.savedData(project.id);
    if (before && before.data !== data) this.keepReplaced(project.id, before, base === 'any', now);
    this.noteTables(project, before && (JSON.parse(before.data) as Project), now);
    this.db
      .prepare(
        `INSERT INTO projects (id, user_id, name, data, version, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, data = excluded.data, version = excluded.version, updated_at = excluded.updated_at`,
      )
      .run(project.id, userId, project.name, data, version, now);
    return { ok: true, saved: { id: project.id, name: project.name, version, updatedAt: now } };
  }

  private savedData(id: string) {
    return this.db.prepare('SELECT data, updated_at AS updatedAt FROM projects WHERE id = ?').get(id) as
      | { data: string; updatedAt: number }
      | undefined;
  }

  /** Keeps the saved copy that's about to be replaced, when it's time to or `always`. */
  private keepReplaced(id: string, saved: { data: string; updatedAt: number }, always: boolean, now: number) {
    const last = this.db.prepare('SELECT saved_at AS savedAt FROM project_versions WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(id) as
      | { savedAt: number }
      | undefined;
    if (!always && last && now - last.savedAt < VERSION_EVERY_MS) return;
    this.addVersion(id, saved.data, always ? 'Replaced by another copy' : null, saved.updatedAt);
  }

  private noteRemoval(projectId: string, tableId: string, now: number) {
    this.db.prepare('INSERT OR IGNORE INTO removals (project_id, table_id, since) VALUES (?, ?, ?)').run(projectId, tableId, now);
  }

  /** Notes the tables a save takes out of the project, and forgets about any that are back. */
  private noteTables(project: Project, before: Project | undefined, now: number) {
    const kept = new Set(project.tables.map((t) => t.id));
    for (const t of before?.tables ?? []) if (!kept.has(t.id)) this.noteRemoval(project.id, t.id, now);
    this.forgetRemoval(project.id, '');
    for (const id of kept) this.forgetRemoval(project.id, id);
  }

  /** What was removed at `time` or earlier. */
  removedBy(time: number): Removal[] {
    return this.db
      .prepare('SELECT project_id AS projectId, table_id AS tableId, since FROM removals WHERE since <= ? ORDER BY project_id, table_id')
      .all(time) as unknown as Removal[];
  }

  forgetRemoval(projectId: string, tableId: string) {
    this.db.prepare('DELETE FROM removals WHERE project_id = ? AND table_id = ?').run(projectId, tableId);
  }

  /** For when everything of the project's has been cleared. */
  forgetRemovals(projectId: string) {
    this.db.prepare('DELETE FROM removals WHERE project_id = ?').run(projectId);
  }

  private addVersion(projectId: string, data: string, label: string | null, savedAt: number, turn = false): VersionMeta {
    const latest = this.db
      .prepare(`SELECT ${VERSION_COLUMNS}, data FROM project_versions WHERE project_id = ? ORDER BY id DESC LIMIT 1`)
      .get(projectId) as (VersionMeta & { data: string }) | undefined;
    // The same as the latest copy: it's labelled, unless it already has another label.
    if (latest && latest.data === data && (turn || label === null || latest.label === null)) {
      const { data: _, ...meta } = latest;
      // A turn needs no copy of its own when there's already one with a name.
      if (label === null || (turn && meta.label !== null)) return meta;
      this.db.prepare('UPDATE project_versions SET label = ?, saved_at = ?, turn = ? WHERE id = ?').run(label, savedAt, Number(turn), meta.id);
      this.pruneAll(projectId);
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
          `INSERT INTO project_versions (project_id, name, label, data, saved_at, screens, elements, blocks, turn)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(projectId, project.name, label, data, savedAt, counts.screens, counts.elements, counts.blocks, Number(turn)).lastInsertRowid,
    );
    this.pruneAll(projectId);
    return { id, name: project.name, label, savedAt, ...counts };
  }

  private pruneAll(projectId: string) {
    this.prune(projectId, 'label IS NULL', MAX_AUTO_VERSIONS);
    this.prune(projectId, 'label IS NOT NULL AND turn = 0', MAX_LABELLED_VERSIONS);
    this.prune(projectId, 'turn = 1', MAX_TURN_VERSIONS);
  }

  /** Drops the oldest copies of one kind beyond `keep`. */
  private prune(projectId: string, kind: 'label IS NULL' | 'label IS NOT NULL AND turn = 0' | 'turn = 1', keep: number) {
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

  /** Keeps the copy from before someone else's turn at editing. */
  keepBeforeTurn(project: Project, label: string, now = Date.now()): VersionMeta {
    return this.addVersion(project.id, JSON.stringify(project), label, now, true);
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
  remove(id: string, now = Date.now()): boolean {
    if (this.meta(id)) this.noteRemoval(id, '', now);
    this.db.prepare('DELETE FROM project_versions WHERE project_id = ?').run(id);
    return Number(this.db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes) > 0;
  }
}
