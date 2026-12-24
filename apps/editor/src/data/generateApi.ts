// "Describe your app": asks the server (apps/server/src/generateRoutes.ts).

import type { AppChanges, AppSpec } from '@code-blocks/engine/appSpec';
import { call } from './api';

export const GENERATE_OFFLINE = 'Can’t reach the Code Blocks server, so apps can’t be built from a description.';

export const generateStatus = () => call<{ available: boolean; remaining: number }>('/api/generate', {}, GENERATE_OFFLINE);

export const generateApp = (description: string, signal?: AbortSignal) =>
  call<{ app: AppSpec; remaining: number }>('/api/generate', { method: 'POST', body: JSON.stringify({ description }), signal }, GENERATE_OFFLINE);

export const changeApp = (description: string, app: AppSpec, signal?: AbortSignal) =>
  call<{ changes: AppChanges; remaining: number }>('/api/generate/change', { method: 'POST', body: JSON.stringify({ description, app }), signal }, GENERATE_OFFLINE);
