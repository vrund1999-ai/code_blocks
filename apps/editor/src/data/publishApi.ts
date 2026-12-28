// Publishing a project to a link anyone can open, and what a published app
// asks the server for (apps/server/src/publishRoutes.ts).

import type { CellValue } from '@code-blocks/engine/tables';
import type { HttpRequest, HttpResponse } from '@code-blocks/engine/types';
import type { Project } from '../model/types';
import { call } from './api';
import type { Row, RowPage } from './rowsApi';
import { hashOf, SERVER_OFFLINE } from './serverApi';

export interface PublicationInfo {
  slug: string;
  publishedAt: string;
  fingerprint: string;
}

/** What a published app is made of. Where blocks sit in the Logic tab doesn't change what it does, so it's left out. */
const publishedParts = (p: Project) => ({
  name: p.name,
  screens: p.screens,
  variables: p.variables,
  tables: p.tables,
  nodes: p.graph.nodes.map(({ position: _, ...n }) => n),
  edges: p.graph.edges,
});

/** Changes whenever anything visitors would see does, so the editor can say when the published copy is out of date. */
export const appFingerprint = (p: Project) => hashOf(publishedParts(p));

/** Comments are for whoever builds the app; visitors don't get them. */
export const withoutComments = (p: Project): Project => ({ ...p, graph: { nodes: p.graph.nodes, edges: p.graph.edges } });

/** The link to a published app. */
export const publishedUrl = (slug: string) => `${location.origin}/app/${slug}`;

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/publication`;

export async function getPublication(projectId: string): Promise<PublicationInfo | null> {
  const res = await call<{ published: boolean } & PublicationInfo>(base(projectId), {}, SERVER_OFFLINE);
  return res.published ? res : null;
}

export const publishProject = (p: Project) =>
  call<PublicationInfo>(base(p.id), { method: 'PUT', body: JSON.stringify({ project: withoutComments(p), fingerprint: appFingerprint(p) }) }, SERVER_OFFLINE);

export const unpublishProject = (projectId: string) => call<{ ok: true }>(base(projectId), { method: 'DELETE' }, SERVER_OFFLINE);

export const PUBLISHED_OFFLINE = 'Can’t reach the Code Blocks server, so this app can’t be opened. Try again in a moment.';

/** A published app, for its visitors. */
export const openPublished = (slug: string) =>
  call<{ project: Project; publishedAt: string }>(`/api/published/${encodeURIComponent(slug)}`, {}, PUBLISHED_OFFLINE);

const publishedRowsUrl = (slug: string, tableId: string) =>
  `/api/published/${encodeURIComponent(slug)}/tables/${encodeURIComponent(tableId)}/rows`;

export const listPublishedRows = (slug: string, tableId: string, offset: number, limit: number) =>
  call<RowPage>(`${publishedRowsUrl(slug, tableId)}?limit=${limit}&offset=${offset}`, {}, PUBLISHED_OFFLINE);

/** Adds a visitor's row, for tables whose owner allows it. */
export const addPublishedRow = (slug: string, tableId: string, values: Record<string, CellValue>) =>
  call<Row>(publishedRowsUrl(slug, tableId), { method: 'POST', body: JSON.stringify({ values }) }, PUBLISHED_OFFLINE);

/** Has the server send a request one of the app's blocks makes from the server. */
export const fetchForVisitor = (slug: string, { nodeId, method, url, headers, body }: HttpRequest) =>
  call<HttpResponse>(
    `/api/published/${encodeURIComponent(slug)}/fetch`,
    { method: 'POST', body: JSON.stringify({ nodeId, method, url, headers, body }) },
    PUBLISHED_OFFLINE,
  );
