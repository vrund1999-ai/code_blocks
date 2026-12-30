import type { GraphEdge, GraphNode, LogicGraph } from './graph';
import { inputPins, NODE_DEFS } from './registry';
import { GraphError, HostError, type BlockGave, type HostApi, type NodeContext, type NodeDef } from './types';

export interface InterpreterOptions {
  /** Max exec steps for a single run before we assume an endless loop. */
  maxSteps?: number;
  /**
   * Called before an action/flow/event node runs. Returning a promise holds the
   * run there until it resolves (the step-through debugger). `run` is the same
   * object for every node of one run, custom blocks included.
   */
  beforeNode?(nodeId: string, run: object, locals: Locals): Promise<void> | void;
  /**
   * Called every time an action/flow/event node runs (for highlighting and
   * the run log). Event nodes also pass what the event carries, such as a
   * typed value.
   */
  onNodeRun?(nodeId: string, payload?: Record<string, unknown>): void;
  /** Called when a running action/flow node reads one of its inputs (for the run log). */
  onInput?(nodeId: string, pinId: string, value: unknown): void;
  /** Called with each value read through a data wire (for showing live values). */
  onValue?(edgeId: string, value: unknown): void;
  /** Called for errors in event runs. If omitted, errors are re-thrown. */
  onError?(err: GraphError): void;
  /**
   * Whether the app was stopped. Once it is, runs end before their next
   * block, and their errors (such as a cancelled *Wait*) aren't reported.
   */
  stopped?(): boolean;
  defs?: Record<string, NodeDef>;
}

/** A run's local variables, by their name in lower case. */
export type Locals = ReadonlyMap<string, { name: string; value: unknown }>;

const localKey = (name: string) => name.trim().toLowerCase();

/** How deep custom blocks may use each other, to stop one that never ends. */
const MAX_DEPTH = 100;

interface RunState {
  /** Shared by the run and every custom block in it. */
  steps: { count: number };
  /** Set while inside a loop. */
  loop?: { stopped: boolean };
  /** Set while inside a custom block. */
  frame?: { depth: number; returned: boolean; value?: unknown; more?: Record<string, unknown> };
  payload: Record<string, unknown>;
  locals: Map<string, { name: string; value: unknown }>;
  /** Data outputs published by exec nodes (events, loops, Load…). */
  execOutputs: Map<string, Record<string, unknown>>;
}

const key = (nodeId: string, pin: string) => `${nodeId}\u0000${pin}`;

/**
 * Pins an error on the block that hit it. Errors from blocks further along
 * (already GraphErrors) keep their own block.
 */
function blockError(nodeId: string, err: unknown): GraphError {
  if (err instanceof GraphError) return err;
  if (err instanceof HostError) return new GraphError(nodeId, err.message);
  return new GraphError(nodeId, `Something went wrong: ${(err as Error)?.message ?? String(err)}`);
}

export class Interpreter {
  private nodes = new Map<string, GraphNode>();
  private execOut = new Map<string, GraphEdge[]>();
  private dataIn = new Map<string, GraphEdge>();
  private defs: Record<string, NodeDef>;
  private maxSteps: number;

  constructor(
    graph: LogicGraph,
    private host: HostApi,
    private opts: InterpreterOptions = {},
  ) {
    this.defs = opts.defs ?? NODE_DEFS;
    this.maxSteps = opts.maxSteps ?? 5000;
    for (const n of graph.nodes) this.nodes.set(n.id, n);
    for (const e of graph.edges) {
      if (!this.nodes.has(e.source) || !this.nodes.has(e.target)) continue;
      if (e.kind === 'exec') {
        const k = key(e.source, e.sourcePin);
        const list = this.execOut.get(k) ?? [];
        list.push(e);
        this.execOut.set(k, list);
      } else {
        this.dataIn.set(key(e.target, e.targetPin), e);
      }
    }
    // Run connected chains top-to-bottom when one output fans out to several nodes.
    for (const list of this.execOut.values()) {
      list.sort((a, b) => (this.nodes.get(a.target)!.position.y - this.nodes.get(b.target)!.position.y));
    }
  }

  /** All event nodes listening to `event` whose config passes `match`. */
  eventNodes(event: string, match: (config: Record<string, unknown>) => boolean = () => true) {
    return [...this.nodes.values()].filter((n) => {
      const def = this.defs[n.type];
      return def?.event === event && match(this.configOf(n, def));
    });
  }

  /** Fire an event: runs every matching event node. */
  async trigger(
    event: string,
    match: (config: Record<string, unknown>) => boolean,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    await Promise.all(this.eventNodes(event, match).map((n) => this.runEvent(n.id, payload)));
  }

  async runEvent(eventNodeId: string, payload: Record<string, unknown> = {}): Promise<void> {
    const node = this.nodes.get(eventNodeId);
    if (!node) return;
    const run: RunState = { steps: { count: 0 }, payload, locals: new Map(), execOutputs: new Map() };
    try {
      await this.execNode(node, run);
    } catch (err) {
      if (this.opts.stopped?.()) return;
      const gErr = blockError(node.id, err);
      if (this.opts.onError) this.opts.onError(gErr);
      else throw gErr;
    }
  }

  // ---- internals -----------------------------------------------------------

  private configOf(node: GraphNode, def: NodeDef): Record<string, unknown> {
    const cfg: Record<string, unknown> = {};
    for (const f of def.configFields) if (f.default !== undefined) cfg[f.key] = f.default;
    return { ...cfg, ...node.config };
  }

  private defOf(node: GraphNode): NodeDef {
    const def = this.defs[node.type];
    if (!def) throw new GraphError(node.id, `Unknown block type “${node.type}”.`);
    return def;
  }

  private async runChain(from: GraphNode, pin: string, run: RunState): Promise<void> {
    for (const edge of this.execOut.get(key(from.id, pin)) ?? []) {
      await this.execNode(this.nodes.get(edge.target)!, run);
    }
  }

  private async execNode(node: GraphNode, run: RunState): Promise<void> {
    // Nothing more happens in a custom block once it has given back, or in a
    // loop once it has been stopped.
    if (this.opts.stopped?.() || run.frame?.returned || run.loop?.stopped) return;
    this.countStep(node, run);
    const def = this.defOf(node);
    const config = this.configOf(node, def);
    const problem = def.validate?.(config);
    if (problem) throw new GraphError(node.id, problem);

    const hold = (def.event || def.execute) && this.opts.beforeNode?.(node.id, run.steps, run.locals);
    if (hold) {
      await hold;
      if (this.opts.stopped?.()) return;
    }
    this.opts.onNodeRun?.(node.id, def.event ? run.payload : undefined);

    let next: string | null | void = 'next';
    if (def.event) {
      run.execOutputs.set(node.id, { ...run.payload });
    } else if (def.execute) {
      const ctx = this.makeContext(node, def, config, run, new Map(), new Set(), true);
      try {
        next = await def.execute(ctx);
      } catch (err) {
        throw blockError(node.id, err);
      }
      if (next === undefined) next = 'next';
    } else {
      // A pure data node wired into an exec chain: nothing to do.
      return;
    }
    if (next) await this.runChain(node, next, run);
  }

  private countStep(node: GraphNode, run: RunState) {
    if (++run.steps.count > this.maxSteps) {
      throw new GraphError(node.id, 'Your logic ran too many steps. Is there a loop that never ends?');
    }
  }

  private async runLoop(node: GraphNode, pin: string, run: RunState): Promise<boolean> {
    const outer = run.loop;
    const loop = { stopped: false };
    run.loop = loop;
    try {
      await this.runChain(node, pin, run);
    } finally {
      run.loop = outer;
    }
    return !loop.stopped && !run.frame?.returned && !this.opts.stopped?.();
  }

  private makeContext(
    node: GraphNode,
    def: NodeDef,
    config: Record<string, unknown>,
    run: RunState,
    cache: Map<string, Record<string, unknown>>,
    evaluating: Set<string>,
    /** Report the inputs it reads (for the blocks that run, not value blocks). */
    report = false,
  ): NodeContext {
    return {
      host: this.host,
      node,
      config,
      payload: run.payload,
      input: async (pinId) => {
        const value = await this.readInput(node, def, config, pinId, run, cache, evaluating);
        if (report) this.opts.onInput?.(node.id, pinId, value);
        return value;
      },
      setOutputs: (values) => {
        run.execOutputs.set(node.id, { ...(run.execOutputs.get(node.id) ?? {}), ...values });
      },
      runLoop: (pinId) => this.runLoop(node, pinId, run),
      stopLoop: () => {
        if (!run.loop) throw new GraphError(node.id, '“Stop loop” only works in the steps inside a loop.');
        run.loop.stopped = true;
      },
      nextRound: () => {
        this.countStep(node, run);
        cache.clear();
      },
      hasBranch: (pinId) => (this.execOut.get(key(node.id, pinId))?.length ?? 0) > 0,
      callBlock: (definitionId, args) => this.callBlock(node, definitionId, args, run),
      giveBack: (value, more) => {
        if (!run.frame) throw new GraphError(node.id, '“Give back” only works in the steps below a “Define block”.');
        run.frame.returned = true;
        run.frame.value = value;
        run.frame.more = more;
      },
      setLocal: (name, value) => void run.locals.set(localKey(name), { name: name.trim(), value }),
      getLocal: (name) => run.locals.get(localKey(name)),
    };
  }

  /** Runs the steps below a definition, with their own inputs and result. */
  private async callBlock(caller: GraphNode, definitionId: string, args: Record<string, unknown>, run: RunState): Promise<BlockGave> {
    const define = this.nodes.get(definitionId);
    if (define?.type !== 'custom.define') throw new GraphError(caller.id, 'This block isn’t defined any more.');
    const depth = (run.frame?.depth ?? 0) + 1;
    if (depth > MAX_DEPTH) throw new GraphError(caller.id, 'This block keeps using itself. Give it a way to stop.');
    const problem = this.defOf(define).validate?.(this.configOf(define, this.defOf(define)));
    if (problem) throw new GraphError(define.id, problem);
    const frame: NonNullable<RunState['frame']> = { depth, returned: false };
    const hold = this.opts.beforeNode?.(define.id, run.steps, new Map());
    if (hold) {
      await hold;
      if (this.opts.stopped?.()) return { value: undefined, more: {} };
    }
    this.opts.onNodeRun?.(define.id);
    await this.runChain(define, 'next', { steps: run.steps, payload: run.payload, frame, locals: new Map(), execOutputs: new Map([[define.id, args]]) });
    return { value: frame.value, more: frame.more ?? {} };
  }

  private async readInput(
    node: GraphNode,
    def: NodeDef,
    config: Record<string, unknown>,
    pinId: string,
    run: RunState,
    cache: Map<string, Record<string, unknown>>,
    evaluating: Set<string>,
  ): Promise<unknown> {
    const edge = this.dataIn.get(key(node.id, pinId));
    if (!edge) {
      const pin = inputPins(def, config).find((p) => p.id === pinId);
      return config[pinId] ?? pin?.inline?.default;
    }
    const value = await this.readEdge(edge, run, cache, evaluating);
    this.opts.onValue?.(edge.id, value);
    return value;
  }

  /** The value a data wire carries: its source block's output. */
  private async readEdge(
    edge: GraphEdge,
    run: RunState,
    cache: Map<string, Record<string, unknown>>,
    evaluating: Set<string>,
  ): Promise<unknown> {
    const src = this.nodes.get(edge.source)!;
    const srcDef = this.defOf(src);

    if (!srcDef.evaluate) {
      // Output of an exec node (event payload, loop item, loaded value…)
      return run.execOutputs.get(src.id)?.[edge.sourcePin];
    }

    let outputs = cache.get(src.id);
    if (!outputs) {
      if (evaluating.has(src.id)) {
        throw new GraphError(src.id, 'These value blocks are connected in a circle.');
      }
      const srcConfig = this.configOf(src, srcDef);
      const problem = srcDef.validate?.(srcConfig);
      if (problem) throw new GraphError(src.id, problem);
      evaluating.add(src.id);
      try {
        outputs = await srcDef.evaluate(
          this.makeContext(src, srcDef, srcConfig, run, cache, evaluating),
        );
      } catch (err) {
        throw blockError(src.id, err);
      } finally {
        evaluating.delete(src.id);
      }
      cache.set(src.id, outputs);
    }
    return outputs[edge.sourcePin];
  }
}
