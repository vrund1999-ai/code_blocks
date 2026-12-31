import { describe, expect, it } from 'vitest';
import { openDatabase } from './db';
import { MAX_AUTO_VERSIONS, MAX_LABELLED_VERSIONS, MAX_TURN_VERSIONS, SqliteProjects, VERSION_EVERY_MS } from './projects';
import type { Project } from '@code-blocks/engine/project';

const project = (name: string, id = 'p1'): Project => ({
  id,
  name,
  version: 1,
  screens: [
    {
      id: 's1',
      name: 'Home',
      root: {
        id: 'root',
        type: 'container',
        name: 'Screen',
        props: {},
        children: [{ id: 'e1', type: 'text', name: 'Title', props: {}, children: [] }],
      },
    },
  ],
  variables: [],
  tables: [],
  graph: { nodes: [], edges: [] },
});

const store = () => new SqliteProjects(openDatabase(':memory:'));
const names = (s: SqliteProjects, id = 'p1') => s.versions(id).map((v) => v.name);

describe('project version history', () => {
  it('keeps the copy a save replaces, about every ten minutes', () => {
    const s = store();
    s.save('u', project('one'), null, 1000);
    expect(names(s)).toEqual([]);
    s.save('u', project('two'), 1, 2000);
    s.save('u', project('three'), 2, 3000);
    expect(names(s)).toEqual(['one']);
    s.save('u', project('four'), 3, 1000 + VERSION_EVERY_MS);
    expect(s.versions('p1')[0]).toMatchObject({ name: 'three', label: null, savedAt: 3000, screens: 1, elements: 1, blocks: 0 });
    expect(s.version('p1', s.versions('p1')[0].id)?.name).toBe('three');
  });

  it('always keeps a copy changed elsewhere before replacing it', () => {
    const s = store();
    s.save('u', project('one'), null, 1000);
    s.save('u', project('two'), 1, 2000);
    s.save('u', project('other'), 'any', 3000);
    expect(s.versions('p1')[0]).toMatchObject({ name: 'two', label: 'Replaced by another copy' });
  });

  it('keeps a labelled copy on request, without repeating the latest one', () => {
    const s = store();
    s.save('u', project('one'), null, 1000);
    s.save('u', project('two'), 1, 2000);
    const kept = s.keep(project('one'), 'Before the demo', 3000);
    expect(s.versions('p1')).toHaveLength(1);
    expect(kept).toMatchObject({ label: 'Before the demo', savedAt: 3000 });
    s.keep(project('two'), 'After', 4000);
    expect(s.versions('p1').map((v) => v.label)).toEqual(['After', 'Before the demo']);
  });

  it('drops the oldest copies, counting labelled ones apart', () => {
    const s = store();
    s.keep(project('mine'), 'Mine', 0);
    for (let i = 0; i <= MAX_AUTO_VERSIONS + 2; i++) s.save('u', project(`v${i}`), i || null, (i + 1) * VERSION_EVERY_MS);
    expect(s.versions('p1').filter((v) => v.label === null)).toHaveLength(MAX_AUTO_VERSIONS);
    expect(names(s).at(-1)).toBe('mine');
    for (let i = 0; i < MAX_LABELLED_VERSIONS; i++) s.keep(project(`k${i}`), 'Kept');
    expect(s.versions('p1').filter((v) => v.label !== null)).toHaveLength(MAX_LABELLED_VERSIONS);
    expect(names(s)).not.toContain('mine');
  });

  it('keeps copies from before other people’s turns apart, so they never push out the owner’s', () => {
    const s = store();
    s.keep(project('mine'), 'Mine', 0);
    // A turn with nothing changed adds no copy.
    s.keepBeforeTurn(project('mine'), 'Before bo edited', 1);
    expect(s.versions('p1').map((v) => v.label)).toEqual(['Mine']);
    for (let i = 0; i < MAX_LABELLED_VERSIONS + 5; i++) {
      s.keepBeforeTurn(project(`t${i}`), 'Before bo edited', i + 2);
      s.keepBeforeTurn(project(`t${i}`), 'Before cy edited', i + 2);
    }
    expect(s.versions('p1')).toHaveLength(MAX_TURN_VERSIONS + 1);
    expect(names(s).at(-1)).toBe('mine');
  });

  it('belongs to its project and goes with it', () => {
    const s = store();
    s.keep(project('a', 'p1'), 'A');
    const other = s.keep(project('b', 'p2'), 'B');
    expect(s.version('p1', other.id)).toBeUndefined();
    s.save('u', project('a', 'p1'), null);
    expect(s.remove('p1')).toBe(true);
    expect(s.versions('p1')).toEqual([]);
    expect(names(s, 'p2')).toEqual(['b']);
  });
});
