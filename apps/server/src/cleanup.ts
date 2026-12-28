// Clears the data of deleted tables and projects. It stays for a while first,
// so undo, or restoring a version, brings a table back with its rows.
//
// Only what was seen being removed is cleared: a table taken out of a saved
// project, or a deleted project. A table stays while a published app or a
// deployed workflow still uses it.

import type { DeploymentStore } from './deployments';
import type { SqliteProjects } from './projects';
import type { SqlitePublications } from './publications';
import type { RowStore } from './rows';
import type { SecretStore } from './secrets';
import type { KeyValueStore } from './store';

/** How long removed data is kept. */
export const KEEP_REMOVED_MS = 30 * 24 * 60 * 60 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;

export interface Stores {
  projects: SqliteProjects;
  publications: SqlitePublications;
  deployments: DeploymentStore;
  rows: RowStore;
  secrets: SecretStore;
  store: KeyValueStore;
}

export function cleanUp({ projects, publications, deployments, rows, secrets, store }: Stores, now = Date.now()) {
  for (const { projectId, tableId } of projects.removedBy(now - KEEP_REMOVED_MS)) {
    const inUse = [publications.copyOf(projectId), deployments.get(projectId)];
    if (tableId === '') {
      if (inUse.some(Boolean)) continue;
      // Its table rows, secrets (such as API keys) and saved values.
      rows.removeProject(projectId);
      secrets.removeProject(projectId);
      store.removeProject(projectId);
      projects.forgetRemovals(projectId);
    } else {
      if (inUse.some((copy) => copy?.tables.some((t) => t.id === tableId))) continue;
      rows.removeTable(projectId, tableId);
      projects.forgetRemoval(projectId, tableId);
    }
  }
}

/** Cleans up now and every few hours while the server runs. */
export function startCleanup(stores: Stores) {
  const run = () => {
    try {
      cleanUp(stores);
    } catch (err) {
      console.error('Clearing removed data failed:', err);
    }
  };
  run();
  setInterval(run, EVERY_MS).unref();
}
