// Who is working on the open project, when it's shared (PL-4). One person
// edits at a time: whoever holds its lock on the server. Everyone else has it
// read-only (projectStore's `viewing`).

import { create } from 'zustand';

export interface Together {
  /** The project this is about. */
  id: string;
  /** `owner`: yours, and others may edit it. `view` and `edit`: someone shared it with you. */
  role: 'owner' | 'view' | 'edit';
  owner: string;
  /** You were invited to edit, and it's your turn now. */
  editing: boolean;
  /** Who else is editing it. */
  holder: string | null;
  /** Your turn ended with changes not saved: they stay on screen, so newer copies aren't loaded over them. */
  unsent?: boolean;
}

export const useTogether = create<{ together: Together | null }>()(() => ({ together: null }));

/** How often the editor looks at who's editing, and renews its own turn. */
export const CHECK_MS = 15_000;
/** A turn ends by itself after this long without a change. */
export const IDLE_MS = 10 * 60_000;
