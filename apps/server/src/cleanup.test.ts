import type { Project } from '@code-blocks/engine/project';
import { describe, expect, it } from 'vitest';
import { cleanUp, KEEP_REMOVED_MS } from './cleanup';
import { openDatabase } from './db';
import { SqliteDeployments } from './deployments';
import { SqliteProjects } from './projects';
import { SqlitePublications } from './publications';
import { SqliteRowStore } from './rows';
import { SqliteSecrets } from './secrets';
import { MemoryStore } from './store';

const project = (...tables: string[]): Project => ({
  id: 'p1',
  name: 'Shop',
  version: 1,
  screens: [{ id: 's1', name: 'Home', root: { id: 'root', type: 'container', name: 'Screen', props: {}, children: [] } }],
  variables: [],
  tables: tables.map((id) => ({ id, name: id, columns: [] })),
  graph: { nodes: [], edges: [] },
});

function setUp() {
  const db = openDatabase(':memory:');
  const stores = {
    projects: new SqliteProjects(db),
    publications: new SqlitePublications(db),
    deployments: new SqliteDeployments(db),
    rows: new SqliteRowStore(db),
    secrets: new SqliteSecrets(db),
    store: new MemoryStore(),
  };
  stores.projects.save('u', project('a', 'b'), null, 1000);
  for (const t of ['a', 'b', 'unsaved']) stores.rows.add('p1', t, {});
  stores.secrets.set('p1', 'KEY', 'value');
  stores.store.set('p1', 'count', 1);
  const count = (table: string) => stores.rows.list('p1', table).total;
  return { ...stores, stores, count };
}

const LATER = 2000 + KEEP_REMOVED_MS;

describe('clearing removed data', () => {
  it('clears a removed table’s rows after a while, and nothing else', () => {
    const { projects, rows, stores, count } = setUp();
    projects.save('u', project('b'), 1, 2000);
    cleanUp(stores, LATER - 1);
    expect(count('a')).toBe(1);
    cleanUp(stores, LATER);
    expect([count('a'), count('b'), count('unsaved')]).toEqual([0, 1, 1]);
    // Its numbering starts again.
    expect(rows.add('p1', 'a', {}).id).toBe(1);
    expect(projects.removedBy(Infinity)).toEqual([]);
  });

  it('keeps the rows of a table that came back', () => {
    const { projects, stores, count } = setUp();
    projects.save('u', project('b'), 1, 2000);
    projects.save('u', project('a', 'b'), 2, 3000);
    cleanUp(stores, LATER * 2);
    expect(count('a')).toBe(1);
  });

  it('keeps rows while a published app or a deployed workflow uses the table', () => {
    const { projects, publications, deployments, stores, count } = setUp();
    publications.publish(project('a'), 'f');
    deployments.put({ ...project('b'), projectId: 'p1', deployedAt: '', fingerprint: '' });
    projects.save('u', project(), 1, 2000);
    cleanUp(stores, LATER);
    expect([count('a'), count('b')]).toEqual([1, 1]);
    publications.unpublish('p1');
    cleanUp(stores, LATER);
    expect([count('a'), count('b')]).toEqual([0, 1]);
    deployments.remove('p1');
    cleanUp(stores, LATER);
    expect(count('b')).toBe(0);
  });

  it('clears everything of a deleted project after a while, unless it’s saved again', () => {
    const { projects, secrets, store, stores, count } = setUp();
    projects.remove('p1', 2000);
    projects.save('u', project('a', 'b'), null, 3000);
    cleanUp(stores, LATER);
    expect(count('a')).toBe(1);

    projects.remove('p1', 4000);
    cleanUp(stores, 4000 + KEEP_REMOVED_MS - 1);
    expect(count('a')).toBe(1);
    cleanUp(stores, 4000 + KEEP_REMOVED_MS);
    expect([count('a'), count('b'), count('unsaved')]).toEqual([0, 0, 0]);
    expect(secrets.list('p1')).toEqual([]);
    expect(store.get('p1', 'count')).toBeUndefined();
  });
});
