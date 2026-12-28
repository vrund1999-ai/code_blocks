import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode } from './graph';
import { hasUnnamedSite, namedSites, visitorFetchProblem, type FetchingApp } from './publishedFetch';

const node = (id: string, config: Record<string, unknown>, type = 'action.fetch'): GraphNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  config,
});
const wire = (target: string, targetPin: string): GraphEdge => ({
  id: `${target}-${targetPin}`,
  source: 'x',
  sourcePin: 'value',
  target,
  targetPin,
  kind: 'data',
});
const app = (nodes: GraphNode[], edges: GraphEdge[] = [], variables: unknown[] = []): FetchingApp => ({
  graph: { nodes, edges },
  variables: variables.map((initial) => ({ initial })),
});
const get = (url: string, headers: Record<string, string> = {}) => ({ method: 'GET', url, headers });

describe('requests a published app’s visitors may send', () => {
  const typed = app([node('f', { via: 'server', url: 'api.example.com/today' }), node('a', { url: 'https://a.test/' })]);

  it('are the typed web address, and only that', () => {
    expect(visitorFetchProblem(typed, 'f', get('https://api.example.com/today'))).toBeNull();
    expect(visitorFetchProblem(typed, 'f', get('https://api.example.com/other'))).toContain('isn’t the web address');
  });

  it('come from a block that sends from the server, with its method', () => {
    expect(visitorFetchProblem(typed, 'a', get('https://a.test/'))).toContain('no such request');
    expect(visitorFetchProblem(typed, 'nope', get('https://a.test/'))).toContain('no such request');
    expect(visitorFetchProblem(typed, 'f', { ...get('https://api.example.com/today'), method: 'DELETE' })).toContain('how this app sends');
  });

  it('carry no headers or data the block doesn’t have', () => {
    expect(visitorFetchProblem(typed, 'f', get('https://api.example.com/today', { Authorization: 'x' }))).toContain('no headers');
    const post = app([node('f', { via: 'server', method: 'POST', url: 'https://a.test/x', body: 'hi' })]);
    const send = (body?: string) => visitorFetchProblem(post, 'f', { method: 'POST', url: 'https://a.test/x', headers: {}, body });
    expect(send('hi')).toBeNull();
    expect(send('other')).toContain('isn’t what this app sends');
    expect(send()).toContain('isn’t what this app sends');
    const open = app(post.graph.nodes, [wire('f', 'body'), wire('f', 'headers')]);
    expect(visitorFetchProblem(open, 'f', { method: 'POST', url: 'https://a.test/x', headers: { a: 'b' }, body: 'any' })).toBeNull();
  });

  it('go to a site the app names, when the address is built from values', () => {
    const built = app(
      [node('f', { via: 'server' }), node('j', { a: 'https://api.example.com/search?q=' }, 'text.join')],
      [wire('f', 'url')],
      ['maps.example.org/', ['http://list.test:8080/a'], 'Hello. Bye', 'e.g. this/that'],
    );
    expect([...namedSites(built)].sort()).toEqual(['http://list.test:8080', 'https://api.example.com', 'https://maps.example.org']);
    expect(visitorFetchProblem(built, 'f', get('https://api.example.com/search?q=cats'))).toBeNull();
    for (const url of ['https://evil.test/', 'https://api.example.com.evil.test/', 'http://api.example.com/', 'https://api.example.com:444/']) {
      expect(visitorFetchProblem(built, 'f', get(url))).toContain('doesn’t name');
    }
    expect(hasUnnamedSite(built)).toBe(false);
    expect(hasUnnamedSite(app([node('f', { via: 'server' })], [wire('f', 'url')]))).toBe(true);
  });
});
