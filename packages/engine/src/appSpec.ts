// A description of an app, as written by "Describe your app" (AI-1): the
// server asks a model for one, and the editor builds a project from it. It's
// flat (elements name their parent, wires name their blocks) and every
// setting is text, which the editor converts.

import type { ElementType } from './graph';

export interface SpecSetting {
  key: string;
  /** "@name" links the setting to a variable, and "item:field" to a field of a List card's item. */
  value: string;
}

export interface SpecElement {
  id: string;
  type: ElementType;
  /** The id of the Box or List it is inside, or "" for the screen itself. */
  parent: string;
  name: string;
  settings: SpecSetting[];
}

export interface AppSpec {
  name: string;
  screens: { name: string; elements: SpecElement[] }[];
  variables: { name: string; type: 'text' | 'number' | 'boolean' | 'list' | 'record'; initial: string }[];
  blocks: { id: string; type: string; settings: SpecSetting[] }[];
  wires: { from: string; fromPin: string; to: string; toPin: string }[];
}

/** The longest description accepted. */
export const MAX_DESCRIPTION = 2000;
