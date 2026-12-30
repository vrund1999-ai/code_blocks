// Engine types. This package must stay free of React, DOM and Node imports so
// the same interpreter can run in the editor and on a server. Its tsconfig
// leaves out the DOM and Node types to make sure of that.

import type { ElementType, GraphNode, ValueType } from './graph';
import type { CellValue, DataTable, StoredRow } from './tables';

export type NodeCategory = 'events' | 'actions' | 'flow' | 'data' | 'text' | 'dates' | 'lists' | 'tables' | 'server' | 'custom';

export interface Pin {
  id: string;
  label: string;
  kind: 'exec' | 'data';
  valueType?: ValueType;
  /** For unconnected data inputs: show an inline editor and use this default. */
  inline?: { type: 'text' | 'number' | 'boolean'; default: unknown; /** Shown while it's empty. */ placeholder?: string };
}

export interface ConfigField {
  key: string;
  label: string;
  /** `fields` edits a list of named fields ({ id, name }[]), e.g. on "Make record"; `params` the inputs of a custom block. */
  type: 'text' | 'number' | 'boolean' | 'select' | 'element' | 'variable' | 'screen' | 'table' | 'fields' | 'params';
  /** What a `params` list holds, for its labels. Inputs unless said. */
  noun?: 'result';
  elementTypes?: ElementType[];
  variableTypes?: ValueType[];
  options?: { value: string; label: string }[];
  default?: unknown;
}

/** A web request made by the *Fetch from API* block. */
export interface HttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  /**
   * Send it from the Code Blocks server instead of the app, for APIs that
   * don't let apps in a browser read their answers (CORS). Hosts that
   * already run on the server ignore it.
   */
  viaServer?: boolean;
  /** The block sending it, given with `viaServer`: published apps say which one asks. */
  nodeId?: string;
}

/** The server's answer. `text` is the raw body; the engine turns JSON into values. */
export interface HttpResponse {
  status: number;
  statusText: string;
  text: string;
}

/**
 * A project's data tables. Rows are kept by column id; the table blocks turn
 * them into records keyed by column name.
 */
export interface TablesApi {
  /** The table's columns, or undefined if the project has no such table. */
  table(tableId: string): DataTable | undefined;
  /** Every row, in id order. */
  rows(tableId: string): Promise<StoredRow[]>;
  add(tableId: string, values: Record<string, CellValue>): Promise<StoredRow>;
  /** Changes the given cells. Null when there is no such row. */
  update(tableId: string, rowId: number, values: Record<string, CellValue>): Promise<StoredRow | null>;
  /** False when there was no such row. */
  remove(tableId: string, rowId: number): Promise<boolean>;
}

/** Everything the engine needs from the outside world. */
export interface HostApi {
  getVar(variableId: string): unknown;
  setVar(variableId: string, value: unknown): void;
  /** Current value typed into an input / checked state of a checkbox. */
  getElementValue(elementId: string): unknown;
  setElementProp(elementId: string, prop: string, value: unknown): void;
  toast(message: string): void;
  navigate(screenId: string): void;
  /** Returns to the screen shown before the current one. Does nothing on the first screen. */
  goBack(): void;
  storageGet(key: string): unknown;
  storageSet(key: string, value: unknown): void;
  sleep(ms: number): Promise<void>;
  /**
   * Sends a web request. Rejects when the server can't be reached at all; a
   * HostError's message is shown as the reason.
   */
  httpRequest(req: HttpRequest): Promise<HttpResponse>;
  /** Data tables. Hosts without them leave this out, and table blocks say so. */
  tables?: TablesApi;
  /**
   * Answers the web address call or form that started a server workflow.
   * Only hosts running such a workflow have it.
   */
  reply?(value: unknown, status: number): void;
  /**
   * The value of one of the project's secrets (such as an API key), or
   * undefined when there is no such secret. Only the server has it, so
   * secrets never reach the app.
   */
  secret?(name: string): string | undefined;
  /** Emails the project's owner, and nobody else. Only the server has it. */
  sendEmail?(subject: string, text: string): Promise<void>;
  /** Sends a form to the project's server workflows and gives their reply. Only the app has it. */
  sendForm?(form: string, values: Record<string, unknown>): Promise<unknown>;
}

export interface NameLookup {
  element(id: unknown): string | undefined;
  variable(id: unknown): string | undefined;
  screen(id: unknown): string | undefined;
  /** A data table's name. Optional so lookups made before tables still work. */
  table?(id: unknown): string | undefined;
  /** Is this element inside a List's cards? */
  inList(id: unknown): boolean;
}

export interface NodeContext {
  host: HostApi;
  node: GraphNode;
  config: Record<string, unknown>;
  /** Pull the value of a data input pin (evaluating connected nodes lazily). */
  input(pinId: string): Promise<unknown>;
  /** Publish values on this node's data outputs (readable by downstream nodes). */
  setOutputs(values: Record<string, unknown>): void;
  /**
   * Runs one round of a loop's steps. False when the loop should end: a
   * *Stop loop* ran, a custom block gave back, or the app was stopped.
   */
  runLoop(pinId: string): Promise<boolean>;
  /** Ends the innermost loop. */
  stopLoop(): void;
  /**
   * Counts a round of a loop that has no set number of them, so one that
   * never ends is caught even with no steps inside, and lets the next
   * `input` work its value out afresh.
   */
  nextRound(): void;
  /** Is anything connected to this exec output? */
  hasBranch(pinId: string): boolean;
  /** Runs the custom block defined by `definitionId`, and gives what it gave back. */
  callBlock(definitionId: string, args: Record<string, unknown>): Promise<BlockGave>;
  /** Ends the custom block that is running, with this result. */
  giveBack(value: unknown, more?: Record<string, unknown>): void;
  /**
   * Local variables, by name (capitals and outer spaces don't count). They
   * belong to one run, and each use of a custom block has its own.
   */
  setLocal(name: string, value: unknown): void;
  /** Undefined when nothing has set it. */
  getLocal(name: string): { value: unknown } | undefined;
  /** Event payload that started this run. */
  payload: Record<string, unknown>;
}

export interface NodeDef {
  type: string;
  category: NodeCategory;
  label: string;
  /** The block's heading, when it depends on its settings. */
  title?(config: Record<string, unknown>): string;
  /** Left out of the palette and of wire suggestions. */
  hidden?: boolean;
  description: string;
  inputs: Pin[];
  /** Extra input pins that depend on the block's settings (one per field, for example). */
  dynamicInputs?(config: Record<string, unknown>): Pin[];
  outputs: Pin[];
  /** Extra output pins that depend on the block's settings and the project. */
  dynamicOutputs?(config: Record<string, unknown>, names: NameLookup): Pin[];
  configFields: ConfigField[];
  /** Event nodes start runs; `event` names the trigger they listen to. */
  event?: string;
  /** Plain-English summary shown on the node. */
  sentence?(config: Record<string, unknown>, names: NameLookup): string;
  /** Return a friendly message if the node is not set up correctly. */
  validate?(config: Record<string, unknown>): string | null;
  /**
   * Action / flow nodes. Return the exec output pin to continue with
   * (default 'next'), or null to stop.
   */
  execute?(ctx: NodeContext): Promise<string | null | void> | string | null | void;
  /** Pure data nodes: compute output values from inputs. */
  evaluate?(ctx: NodeContext): Promise<Record<string, unknown>> | Record<string, unknown>;
}

export class GraphError extends Error {
  constructor(
    public nodeId: string,
    message: string,
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

/**
 * Thrown by a host when a block can't do its job there, such as a block that
 * changes the screen running on the server. The message is shown as it is, on
 * the block that called the host.
 */
export class HostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HostError';
  }
}

// Shared pin helpers
export const execIn: Pin = { id: 'in', label: '', kind: 'exec' };
export const execOut: Pin = { id: 'next', label: '', kind: 'exec' };

/** What a custom block gave back: its first result, and the named ones by pin. */
export interface BlockGave {
  value: unknown;
  more: Record<string, unknown>;
}
