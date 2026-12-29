// A description of an app, as written by "Describe your app" (AI-1): the
// server asks a model for one, and the editor builds a project from it. It's
// flat (elements name their parent, wires name their blocks) and every
// setting is text, which the editor converts.

import type { ElementType } from './graph';
import type { ColumnType, VisitorAccess } from './tables';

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

export interface SpecColumn {
  name: string;
  type: ColumnType;
}

export interface SpecTable {
  name: string;
  visitors: VisitorAccess;
  columns: SpecColumn[];
}

export interface AppSpec {
  name: string;
  screens: { name: string; elements: SpecElement[] }[];
  variables: { name: string; type: 'text' | 'number' | 'boolean' | 'list' | 'record'; initial: string }[];
  tables: SpecTable[];
  blocks: { id: string; type: string; settings: SpecSetting[] }[];
  wires: { from: string; fromPin: string; to: string; toPin: string }[];
}

/** The longest description accepted. */
export const MAX_DESCRIPTION = 2000;

/**
 * What "Change this app" gets back: edits to an AppSpec made from the open
 * project. Anything it doesn't mention stays as it is.
 */
export interface AppChanges {
  /** What was changed, and anything that couldn't be, in plain words. */
  summary: string;
  addScreens: { name: string }[];
  /** `before` is the id of the element to put it above, or "" for the end. */
  addElements: (SpecElement & { screen: string; before: string })[];
  /** A `name` of "" leaves the name alone. */
  changeElements: { id: string; name: string; settings: SpecSetting[] }[];
  removeElements: string[];
  /** To another place, keeping everything about the element. */
  moveElements: { id: string; screen: string; parent: string; before: string }[];
  addVariables: AppSpec['variables'];
  addTables: SpecTable[];
  /** New columns for tables the app already has, each named by its table. */
  addColumns: (SpecColumn & { table: string })[];
  addBlocks: AppSpec['blocks'];
  changeBlocks: { id: string; settings: SpecSetting[] }[];
  removeBlocks: string[];
  addWires: AppSpec['wires'];
  removeWires: AppSpec['wires'];
}

/**
 * Settings of an existing block that are never sent to the model: a web request's
 * address and the data it sends can hold keys.
 */
export const isPrivateSetting = (blockType: string, key: string) => blockType === 'action.fetch' && (key === 'url' || key === 'body');

/** The longest project outline, as JSON, that can be sent to be changed. */
export const MAX_OUTLINE = 60_000;
