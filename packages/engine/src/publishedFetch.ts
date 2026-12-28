// Which requests the server sends for visitors of a published app. Visitors
// have no account and can ask for anything, so the server only sends what the
// published app's own blocks would: the method of the block asking, its web
// address when that's typed in, and otherwise an address on a site the app
// names somewhere in its blocks or variables.

import { toText } from './convert';
import type { GraphNode, LogicGraph } from './graph';
import { methodOf, normalizeUrl, viaServer } from './nodes/web';
import type { HttpRequest } from './types';

export interface FetchingApp {
  graph: LogicGraph;
  variables: { initial: unknown }[];
}

/** Text that starts like a web address: `https://…`, or `site.com/…`. */
const ADDRESS = /^(https?:\/\/[^\s/]|[\w-]+(\.[\w-]+)+(:\d+)?\/)/i;

function originOf(text: string): string | null {
  try {
    return new URL(normalizeUrl(text)).origin;
  } catch {
    return null;
  }
}

/** The sites named by text in the app's blocks and variables. */
export function namedSites({ graph, variables }: FetchingApp): Set<string> {
  const sites = new Set<string>();
  const look = (v: unknown) => {
    if (typeof v === 'string') {
      const origin = ADDRESS.test(v.trim()) && originOf(v.trim());
      if (origin) sites.add(origin);
    } else if (typeof v === 'object' && v !== null) {
      Object.values(v).forEach(look);
    }
  };
  for (const node of graph.nodes) look(node.config);
  for (const v of variables) look(v.initial);
  return sites;
}

const wired = (graph: LogicGraph, node: GraphNode, pin: string) =>
  graph.edges.some((e) => e.kind === 'data' && e.target === node.id && e.targetPin === pin);

const fromServer = (node: GraphNode) => node.type === 'action.fetch' && viaServer(node.config);

/**
 * Why the server won't send `request` for a visitor, or null when it will.
 * `request.url` is a parsed address (`new URL(…).href`).
 */
export function visitorFetchProblem(app: FetchingApp, nodeId: string, request: HttpRequest): string | null {
  const node = app.graph.nodes.find((n) => n.id === nodeId);
  if (!node || !fromServer(node)) return 'This app has no such request.';
  if (request.method !== methodOf(node.config)) return 'That isn’t how this app sends the request.';

  const headers = Object.entries(request.headers);
  const onlyJson = headers.every(([k, v]) => k.toLowerCase() === 'content-type' && v === 'application/json');
  if (!wired(app.graph, node, 'headers') && !onlyJson) return 'This app sends no headers with that request.';
  if (request.method !== 'GET' && !wired(app.graph, node, 'body') && (request.body ?? '') !== toText(node.config.body)) {
    return 'That isn’t what this app sends.';
  }

  if (!wired(app.graph, node, 'url')) {
    const typed = normalizeUrl(toText(node.config.url));
    return originOf(typed) && new URL(typed).href === request.url ? null : 'That isn’t the web address this app fetches.';
  }
  const origin = originOf(request.url);
  return origin && namedSites(app).has(origin)
    ? null
    : `This app doesn’t name ${new URL(request.url).host}, so visitors can’t send requests there.`;
}

/** Whether some request from the server has a built-up address and the app names no site it could be on. */
export function hasUnnamedSite(app: FetchingApp): boolean {
  return app.graph.nodes.some((n) => fromServer(n) && wired(app.graph, n, 'url')) && namedSites(app).size === 0;
}
