// Projects saved to the signed-in account (apps/server/src/projectRoutes.ts).

import type { Project } from '../model/types';
import { call } from './api';

export interface SavedProjectMeta {
  id: string;
  name: string;
  version: number;
  updatedAt: number;
}

export const PROJECTS_OFFLINE = 'Can’t reach the Code Blocks server, so your account’s projects can’t be loaded or saved.';

const url = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

export async function listSaved(): Promise<SavedProjectMeta[]> {
  return (await call<{ projects: SavedProjectMeta[] }>('/api/projects', {}, PROJECTS_OFFLINE)).projects;
}

export function openSaved(id: string) {
  return call<{ project: Project; version: number; updatedAt: number; editors?: boolean }>(url(id), {}, PROJECTS_OFFLINE);
}

/**
 * Saves the project. `baseVersion` is the version it was opened at, null for
 * a new one, or 'any' to replace what's saved. Rejects with a 409 ApiError
 * when it was changed elsewhere since.
 */
export function saveToAccount(project: Project, baseVersion: number | null | 'any') {
  return call<{ version: number; updatedAt: number }>(
    url(project.id),
    { method: 'PUT', body: JSON.stringify({ project, baseVersion }) },
    PROJECTS_OFFLINE,
  );
}

/** An earlier copy of a project, kept on the account. */
export interface VersionMeta {
  id: number;
  name: string;
  /** Why it was kept, or the name it was given; null for one kept automatically. */
  label: string | null;
  savedAt: number;
  screens: number;
  elements: number;
  blocks: number;
}

export async function listVersions(id: string): Promise<VersionMeta[]> {
  return (await call<{ versions: VersionMeta[] }>(`${url(id)}/versions`, {}, PROJECTS_OFFLINE)).versions;
}

export async function openVersion(id: string, version: number): Promise<Project> {
  return (await call<{ project: Project }>(`${url(id)}/versions/${version}`, {}, PROJECTS_OFFLINE)).project;
}

/** Keeps a copy of the project as it is now, under `label`. */
export function keepVersion(project: Project, label: string) {
  return call<VersionMeta>(`${url(project.id)}/versions`, { method: 'POST', body: JSON.stringify({ project, label }) }, PROJECTS_OFFLINE);
}

export interface SharedProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  /** The owner's email. */
  owner: string;
  role: ShareRole;
}

export type ShareRole = 'view' | 'edit';

export interface Share {
  email: string;
  role: ShareRole;
}

/** Projects others have shared with you. `needsConfirm` says some wait for your address to be confirmed. */
export function listShared() {
  return call<{ projects: SharedProjectMeta[]; needsConfirm: boolean }>('/api/shared', {}, PROJECTS_OFFLINE);
}

export function openSharedProject(id: string) {
  return call<{ project: Project; version: number; owner: string; role: ShareRole; holder: string | null }>(shared(id), {}, PROJECTS_OFFLINE);
}

const shared = (id: string) => `/api/shared/${encodeURIComponent(id)}`;

/** Enough to tell whether a shared project that's open has changed. */
export function sharedStatus(id: string) {
  return call<{ version: number; role: ShareRole; holder: string | null }>(`${shared(id)}/status`, {}, PROJECTS_OFFLINE);
}

/** Takes, or renews, your turn to edit a shared project. Rejects with a 423 ApiError while someone else has it. */
export function lockShared(id: string) {
  return call<{ project: Project; version: number }>(`${shared(id)}/lock`, { method: 'POST' }, PROJECTS_OFFLINE);
}

/** Ends your turn. `keepalive` lets it be sent as the page closes. */
export function unlockShared(id: string, keepalive = false) {
  return call<{ ok: true }>(`${shared(id)}/lock`, { method: 'DELETE', keepalive }, PROJECTS_OFFLINE);
}

export function saveShared(project: Project, baseVersion: number) {
  return call<{ version: number }>(shared(project.id), { method: 'PUT', body: JSON.stringify({ project, baseVersion }) }, PROJECTS_OFFLINE);
}

/** Who else is editing your project, and whether anyone else may. */
export function ownLock(id: string) {
  return call<{ holder: string | null; editors: boolean; version: number | null }>(`${url(id)}/lock`, {}, PROJECTS_OFFLINE);
}

export function takeOverLock(id: string) {
  return call<{ ok: true }>(`${url(id)}/lock`, { method: 'DELETE' }, PROJECTS_OFFLINE);
}

export function listShares(id: string) {
  return call<{ shares: Share[] }>(`${url(id)}/shares`, {}, PROJECTS_OFFLINE);
}

export function share(id: string, email: string, role: ShareRole) {
  return call<{ shares: Share[]; message?: string }>(`${url(id)}/shares`, { method: 'POST', body: JSON.stringify({ email, role }) }, PROJECTS_OFFLINE);
}

export function removeShare(id: string, email: string) {
  return call<{ shares: Share[] }>(`${url(id)}/shares/${encodeURIComponent(email)}`, { method: 'DELETE' }, PROJECTS_OFFLINE);
}

export function deleteSaved(id: string) {
  return call<{ ok: true }>(url(id), { method: 'DELETE' }, PROJECTS_OFFLINE);
}
