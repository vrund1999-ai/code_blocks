import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  NodeChangeset,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type FinalConnectionState,
  type Node,
  type OnNodeDrag,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { blockName, callConfig, callType } from '@code-blocks/engine/nodes/custom';
import { CATEGORIES, canConnect, defaultConfig, findPin, getNodeDef, type BlockSuggestion } from '@code-blocks/engine/registry';
import { isMenuKey, wantsBrowserMenu } from '../app/contextMenuStore';
import { useProjectStore } from '../model/projectStore';
import type { GraphNote } from '../model/types';
import { makeNameLookup } from '../model/tree';
import { BlockNode, TYPE_COLORS } from './BlockNode';
import { BlockSuggestMenu, type SuggestRequest } from './BlockSuggestMenu';
import { ExplainDialog } from './ExplainDialog';
import { useFocusStore } from './focus';
import { openBlockMenu, openCanvasMenu, openNoteMenu, openWireMenu } from './logicMenu';
import { newComment, NoteNode } from './NoteNode';
import { measuredSizes } from './sizes';
import { FRAME_SIZE, frameAround, isInside, NOTE_SIZE, noteRect, tidyWithNotes, type Rect } from './notes';
import { DEFAULT_SIZE } from './tidy';
import { ValueEdge } from './ValueEdge';

export const NODE_DRAG_MIME = 'application/x-codeblocks-node';
const nodeTypes = { block: BlockNode, note: NoteNode, frame: NoteNode };
const NO_NOTES: GraphNote[] = [];
/** The room left around the blocks when the view is fitted to them. */
const FIT_PADDING = '8.3%';
// Data wires show their live value while the app runs.
const edgeTypes = { value: ValueEdge };

/** How many blocks a graph has before the ones off screen are left out. */
const LARGE_GRAPH = 150;
export function LogicCanvas() {
  const graph = useProjectStore((s) => s.project.graph);
  const selection = useProjectStore((s) => s.selection);
  const { select, moveNodes, deleteNodes, deleteEdges, addEdge, addNode, addWiredNode, addNote } = useProjectStore.getState();
  const rf = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  /** The blocks selected when “Explain” was pressed; null while it is closed. */
  const [explaining, setExplaining] = useState<string[] | null>(null);
  const [suggest, setSuggest] = useState<
    (SuggestRequest & { nodeId: string; client: { x: number; y: number } }) | null
  >(null);

  // Local React Flow node state (keeps measurements / drag positions); synced from the store.
  const [nodes, setNodes] = useState<Node[]>([]);
  const [selectedEdges, setSelectedEdges] = useState<Set<string>>(new Set());

  const notes = graph.notes ?? NO_NOTES;
  // Looked up by id: the minimap asks for every block each time it draws.
  const blockColors = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, CATEGORIES.find((c) => c.id === getNodeDef(n.type)?.category)?.color])),
    [graph.nodes],
  );
  const ownBlocks = useMemo(
    () =>
      graph.nodes
        .filter((n) => n.type === 'custom.define')
        .map((n) => ({ def: { ...getNodeDef(callType(n.config))!, label: blockName(n.config) }, config: callConfig(n.id, n.config) })),
    [graph.nodes],
  );
  // A comment just added here, to be selected once it is on the graph.
  const pickNext = useRef('');

  useEffect(() => {
    const picked = pickNext.current;
    pickNext.current = '';
    setNodes((prev) => {
      const prevById = new Map(prev.map((n) => [n.id, n]));
      const all: Node[] = [
        // Frames first, so they sit behind everything, even once selected.
        ...notes.map((note) => ({
          ...(prevById.get(note.id) ?? {}),
          id: note.id,
          type: note.kind,
          position: note.position,
          width: note.width,
          height: note.height,
          data: {},
          ...(note.kind === 'frame'
            ? { zIndex: -1001, style: { pointerEvents: 'none' as const }, dragHandle: '.note-header' }
            : {}),
        })),
        // A block that hasn't moved keeps its object, so React Flow leaves it alone.
        ...graph.nodes.map((gn) => {
          const was = prevById.get(gn.id);
          if (was?.type === 'block' && was.position.x === gn.position.x && was.position.y === gn.position.y) return was;
          return { ...was, id: gn.id, type: 'block', position: gn.position, data: was?.data ?? {} };
        }),
      ];
      return picked ? all.map((n) => ({ ...n, selected: n.id === picked })) : all;
    });
  }, [graph.nodes, notes]);

  // Copying a group asks how big each block is.
  useEffect(() => {
    for (const n of nodes) if (n.measured?.width && n.measured.height) measuredSizes.set(n.id, { width: n.measured.width, height: n.measured.height });
  }, [nodes]);

  // Reflect selection made elsewhere (Inspector, error "show me" links, paste).
  const selectedNotes = useProjectStore((s) => s.selectedNotes);
  const selectNotes = useProjectStore((s) => s.selectNotes);
  // Comments are only selected on the graph, so leaving it drops them.
  useEffect(() => () => selectNotes([]), [selectNotes]);
  useEffect(() => {
    const ids = new Set(selection?.kind === 'node' ? (selection.ids ?? [selection.id]) : []);
    const notesPicked = new Set(selectedNotes);
    setNodes((ns) =>
      ns.map((n) => {
        const selected = n.type === 'block' ? ids.has(n.id) : notesPicked.has(n.id);
        return Boolean(n.selected) === selected ? n : { ...n, selected };
      }),
    );
  }, [selection, selectedNotes]);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const dragging = useRef(false);

  // Zooms to a block asked for elsewhere (focus.ts). Asked before the graph
  // was shown, the first fitView goes to it; asked later, it zooms there.
  const [firstFocus] = useState(() => useFocusStore.getState().blockId);
  const [started, setStarted] = useState(false);
  const focusId = useFocusStore((s) => s.blockId);
  useEffect(() => {
    if (!focusId || !started) return;
    useFocusStore.setState({ blockId: null });
    // Not fitView: it waits for the blocks to change, so asked while nothing
    // else is changing (as when the app pauses) it never happens.
    const at = rf.getInternalNode(focusId);
    if (!at) return;
    const { width = DEFAULT_SIZE.width, height = DEFAULT_SIZE.height } = at.measured;
    void rf.setCenter(at.internals.positionAbsolute.x + width / 2, at.internals.positionAbsolute.y + height / 2, {
      zoom: 1,
      duration: 300,
    });
  }, [focusId, started, rf]);

  /** Where every block and comment is now, with its size. */
  const rects = () => {
    const { nodes: gn, notes: gc = NO_NOTES } = useProjectStore.getState().project.graph;
    const measured = new Map(nodesRef.current.map((n) => [n.id, n.measured]));
    return new Map<string, Rect>([
      ...gn.map((n): [string, Rect] => {
        const m = measured.get(n.id);
        return [n.id, { ...n.position, width: m?.width ?? DEFAULT_SIZE.width, height: m?.height ?? DEFAULT_SIZE.height }];
      }),
      ...gc.map((n): [string, Rect] => [n.id, noteRect(n)]),
    ]);
  };

  /** What moves along with the frames among `moving`: all that is inside them. */
  const carried = (moving: string[]) => {
    const all = rects();
    const frames = useProjectStore.getState().project.graph.notes?.filter((n) => n.kind === 'frame' && moving.includes(n.id));
    const out = new Map<string, { frame: string; at: Rect }>();
    for (const f of frames ?? []) {
      for (const [id, at] of all) if (!moving.includes(id) && isInside(at, noteRect(f))) out.set(id, { frame: f.id, at });
    }
    return out;
  };

  /** New places for what is carried, given where the frames are now. */
  const follow = (load: ReturnType<typeof carried>, frameAt: Map<string, { x: number; y: number }>) => {
    const starts = rects();
    return Object.fromEntries(
      [...load].flatMap(([id, { frame, at }]) => {
        const to = frameAt.get(frame);
        const from = starts.get(frame);
        return to && from ? [[id, { x: at.x + to.x - from.x, y: at.y + to.y - from.y }] as const] : [];
      }),
    );
  };

  const load = useRef<ReturnType<typeof carried>>(new Map());
  const onNodeDragStart: OnNodeDrag = (_, __, dragged) => {
    dragging.current = true;
    load.current = carried(dragged.map((n) => n.id));
  };
  const onNodeDrag: OnNodeDrag = (_, __, dragged) => {
    if (!load.current.size) return;
    const to = follow(load.current, new Map(dragged.map((n) => [n.id, n.position])));
    setNodes((ns) => ns.map((n) => (to[n.id] ? { ...n, position: to[n.id] } : n)));
  };
  const onNodeDragStop: OnNodeDrag = (_, __, dragged) => {
    dragging.current = false;
    const along = follow(load.current, new Map(dragged.map((n) => [n.id, n.position])));
    load.current = new Map();
    moveNodes({ ...along, ...Object.fromEntries(dragged.map((n) => [n.id, { x: n.position.x, y: n.position.y }])) });
  };

  // ✨ Tidy up: every block to a neat place, as one step that Undo takes back,
  // then the whole graph in view once the blocks have moved.
  const fitAfterTidy = useRef(false);
  const tidy = () => {
    const { nodes: gn, edges: ge, notes: gc = NO_NOTES } = useProjectStore.getState().project.graph;
    const measured = new Map(nodesRef.current.map((n) => [n.id, n.measured]));
    const { positions, sizes } = tidyWithNotes(gn, ge, gc, (id) => {
      const m = measured.get(id);
      return m?.width && m.height ? { width: m.width, height: m.height } : undefined;
    });
    fitAfterTidy.current = true;
    moveNodes(positions, undefined, sizes);
  };
  useEffect(() => {
    if (!fitAfterTidy.current) return;
    fitAfterTidy.current = false;
    requestAnimationFrame(() => void rf.fitView({ padding: FIT_PADDING, maxZoom: 1, duration: 300 }));
  }, [nodes, rf]);

  const edges: Edge[] = useMemo(
    () =>
      graph.edges.map((e) => {
        const src = graph.nodes.find((n) => n.id === e.source);
        const def = src && getNodeDef(src.type);
        // With its settings, for pins that depend on them (a custom block's inputs).
        const pin = def ? findPin(def, 'out', e.sourcePin, { ...defaultConfig(def), ...src.config }, makeNameLookup(useProjectStore.getState().project)) : undefined;
        const color = e.kind === 'exec' ? '#495057' : TYPE_COLORS[pin?.valueType ?? 'any'];
        return {
          id: e.id,
          type: e.kind === 'data' ? 'value' : undefined,
          source: e.source,
          sourceHandle: e.sourcePin,
          target: e.target,
          targetHandle: e.targetPin,
          selected: selectedEdges.has(e.id),
          className: `edge-${e.kind}`,
          style: { stroke: color, strokeWidth: e.kind === 'exec' ? 3 : 2 },
          markerEnd: e.kind === 'exec' ? { type: MarkerType.ArrowClosed, color, width: 16, height: 16 } : undefined,
          animated: e.kind === 'data',
        };
      }),
    [graph.edges, graph.nodes, selectedEdges],
  );

  const add = (note: Omit<GraphNote, 'id' | 'text'>) => {
    select(null);
    const id = addNote({ ...note, text: '' });
    selectNotes([id]);
    pickNext.current = id;
    newComment.id = id;
  };
  /** A frame around these blocks, or else an empty one at `at` (the middle of the view). */
  const addFrame = (ids: string[], at?: { x: number; y: number }) => {
    const all = rects();
    const around = ids.flatMap((id) => all.get(id) ?? []);
    if (around.length) add({ kind: 'frame', ...frameAround(around) });
    else add({ kind: 'frame', position: at ?? inView(FRAME_SIZE), ...FRAME_SIZE });
  };
  const addComment = (at?: { x: number; y: number }) => add({ kind: 'note', position: at ?? inView(NOTE_SIZE), ...NOTE_SIZE });
  const inView = (size: { width: number; height: number }) => {
    const box = canvasRef.current!.getBoundingClientRect();
    const middle = rf.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
    return { x: Math.round(middle.x - size.width / 2), y: Math.round(middle.y - size.height / 2) };
  };
  const selectedBlocks = () => nodesRef.current.filter((n) => n.type === 'block' && n.selected).map((n) => n.id);

  const onNodesChange = useCallback(
    (changeset: NodeChangeset) => {
      const changes = [...changeset];
      // Removing goes through the project (onDelete), not the canvas's own copy.
      const kept = new NodeChangeset(changes.filter((c) => c.type !== 'remove'));
      const next = kept.applyTo(nodesRef.current);
      nodesRef.current = next;
      // Applied to the newest nodes: `next` can be a render behind, and would
      // undo a change from the project that is still waiting to be drawn.
      setNodes((ns) => kept.applyTo(ns));
      // A selected block moves with the arrow keys (Shift for bigger steps).
      // A drag with the pointer is saved when it ends, in onNodeDragStop.
      if (!dragging.current) {
        // (Resizing a comment also moves it, without saying whether it's dragged.)
        const moved = changes.flatMap((c) => (c.type === 'position' && c.dragging === false && c.position ? [[c.id, c.position] as const] : []));
        if (moved.length) {
          const along = follow(carried(moved.map(([id]) => id)), new Map(moved));
          moveNodes({ ...along, ...Object.fromEntries(moved) }, `keys:${moved.map(([id]) => id).join(',')}`);
        }
      }
      if (!changes.some((c) => c.type === 'select')) return;
      // Several blocks can be selected (Ctrl+click, or Shift+drag a box) to copy or move them together.
      const ids = next.filter((n) => n.type === 'block' && n.selected).map((n) => n.id);
      const current = useProjectStore.getState().selection;
      // After `select`, which drops the comments.
      const comments = next.filter((n) => n.type !== 'block' && n.selected).map((n) => n.id);
      if (!ids.length) {
        if (current?.kind === 'node') select(null);
        selectNotes(comments);
        return;
      }
      const picked = changes.find((c) => c.type === 'select' && c.selected && ids.includes(c.id));
      const id =
        picked && 'id' in picked
          ? picked.id
          : current?.kind === 'node' && ids.includes(current.id)
            ? current.id
            : ids[ids.length - 1];
      select({ kind: 'node', id, ids: ids.length > 1 ? ids : undefined });
      selectNotes(comments);
    },
    [select, selectNotes, moveNodes],
  );

  const onEdgesChange = useCallback((changes: EdgeChangeset) => {
    setSelectedEdges((prev) => {
      const next = new Set(prev);
      for (const c of changes) {
        if (c.type === 'select') {
          if (c.selected) next.add(c.id);
          else next.delete(c.id);
        }
      }
      return next;
    });
  }, []);

  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      if (c.source === c.target) return false;
      const { nodes: gn } = useProjectStore.getState().project.graph;
      const s = gn.find((n) => n.id === c.source);
      const t = gn.find((n) => n.id === c.target);
      const sd = s && getNodeDef(s.type);
      const td = t && getNodeDef(t.type);
      const { project } = useProjectStore.getState();
      const sp =
        sd && c.sourceHandle
          ? findPin(sd, 'out', c.sourceHandle, { ...defaultConfig(sd), ...s.config }, makeNameLookup(project))
          : undefined;
      const tp = td && c.targetHandle ? findPin(td, 'in', c.targetHandle, { ...defaultConfig(td), ...t.config }) : undefined;
      return Boolean(sp && tp && canConnect(sp, tp));
    },
    [],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!isValidConnection(c)) return;
      const { project } = useProjectStore.getState();
      const s = project.graph.nodes.find((n) => n.id === c.source)!;
      const def = getNodeDef(s.type)!;
      const pin = findPin(def, 'out', c.sourceHandle!, { ...defaultConfig(def), ...s.config }, makeNameLookup(project))!;
      addEdge({
        source: c.source,
        sourcePin: c.sourceHandle!,
        target: c.target,
        targetPin: c.targetHandle!,
        kind: pin.kind,
      });
    },
    [addEdge, isValidConnection],
  );

  // A wire dropped on empty space opens a menu of blocks that fit it.
  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    if (state.isValid || !state.fromNode || !state.fromHandle?.id) return;
    const target = event.target as Element | null;
    if (!target?.classList.contains('react-flow__pane')) return;
    const point = 'changedTouches' in event ? event.changedTouches[0] : event;
    const box = canvasRef.current?.getBoundingClientRect();
    if (!point || !box) return;
    const { project } = useProjectStore.getState();
    const gn = project.graph.nodes.find((n) => n.id === state.fromNode!.id);
    const def = gn && getNodeDef(gn.type);
    if (!def) return;
    const side = state.fromHandle.type === 'source' ? 'out' : 'in';
    const pin = findPin(def, side, state.fromHandle.id, { ...defaultConfig(def), ...gn.config }, makeNameLookup(project));
    if (!pin) return;
    setSuggest({
      at: { x: point.clientX - box.left, y: point.clientY - box.top },
      client: { x: point.clientX, y: point.clientY },
      pin,
      side,
      nodeId: gn.id,
    });
  }, []);

  const closeSuggest = useCallback(() => setSuggest(null), []);

  const pickSuggestion = (s: BlockSuggestion) => {
    if (!suggest) return;
    const pos = rf.screenToFlowPosition(suggest.client);
    // Put the new block on the far side of the drop point, so the wire stays short.
    const position = suggest.side === 'out' ? { x: pos.x + 10, y: pos.y - 30 } : { x: pos.x - 250, y: pos.y - 30 };
    addWiredNode(s.def.type, position, { nodeId: suggest.nodeId, pinId: suggest.pin.id, side: suggest.side }, s.pin.id, s.pin.kind, s.config);
    setSuggest(null);
  };

  const onDrop = (e: DragEvent) => {
    const type = e.dataTransfer.getData(NODE_DRAG_MIME);
    if (!type) return;
    e.preventDefault();
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    // "custom.call:<id>" is one of the user's own blocks.
    const [kind, defineId] = type.split(':');
    const define = defineId ? useProjectStore.getState().project.graph.nodes.find((n) => n.id === defineId) : undefined;
    addNode(define ? callType(define.config) : kind, { x: pos.x - 20, y: pos.y - 20 }, define && callConfig(define.id, define.config));
  };

  // Right-click menus. Text fields on blocks keep the browser's own.
  const blockMenu = (id: string, at: { x: number; y: number }) => openBlockMenu(id, at, addFrame);
  const nodeMenu = (n: Node, at: { x: number; y: number }) => (n.type === 'block' ? blockMenu(n.id, at) : openNoteMenu(n.id, at));
  const menuAt = (e: ReactMouseEvent | MouseEvent, open: (at: { x: number; y: number }) => void) => {
    if (wantsBrowserMenu(e.target)) return;
    e.preventDefault();
    closeSuggest();
    open({ x: e.clientX, y: e.clientY });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isMenuKey(e) || wantsBrowserMenu(e.target)) return;
    const block = (e.target as Element).closest('.react-flow__node');
    const node = nodesRef.current.find((n) => n.id === block?.getAttribute('data-id'));
    if (!block || !node) return;
    e.preventDefault();
    const box = block.getBoundingClientRect();
    nodeMenu(node, { x: box.left + 24, y: box.top + 24 });
  };

  return (
    <div
      ref={canvasRef}
      onKeyDown={onKeyDown}
      className="logic-canvas"
      // Busy until the blocks are shown, just after the graph opens.
      aria-busy={nodes.length !== graph.nodes.length + notes.length}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(NODE_DRAG_MIME)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={onDrop}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        edgeTypes={edgeTypes}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        isValidConnection={isValidConnection}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onDelete={({ nodes: dn, edges: de }) => {
          const nodeIds = dn.map((n) => n.id);
          const gone = new Set(nodeIds);
          const edgeIds = de.filter((e) => !gone.has(e.source) && !gone.has(e.target)).map((e) => e.id);
          if (nodeIds.length) deleteNodes(nodeIds);
          if (edgeIds.length) deleteEdges(edgeIds);
        }}
        onPaneClick={() => select(null)}
        onNodeContextMenu={(e, n) => menuAt(e, (at) => nodeMenu(n, at))}
        // The box drawn around several selected blocks covers them.
        onSelectionContextMenu={(e, picked) => {
          const first = picked.find((n) => n.type === 'block') ?? picked[0];
          if (first) menuAt(e, (at) => nodeMenu(first, at));
        }}
        onEdgeContextMenu={(e, edge) => menuAt(e, (at) => openWireMenu(edge.id, at))}
        onPaneContextMenu={(e) =>
          menuAt(e, (at) => {
            const spot = rf.screenToFlowPosition(at);
            openCanvasMenu(at, spot, { tidy, comment: () => addComment(spot), group: () => addFrame([], spot) });
          })
        }
        onMoveStart={closeSuggest}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        fitViewOptions={{ padding: FIT_PADDING, maxZoom: 1, nodes: firstFocus ? [{ id: firstFocus }] : undefined }}
        // The editor is light only, and selected wires stay under the blocks.
        forceColorMode="light"
        elevateEdgesOnSelect={false}
        onInit={() => {
          if (useFocusStore.getState().blockId === firstFocus) useFocusStore.setState({ blockId: null });
          setStarted(true);
        }}
        minZoom={0.2}
        maxZoom={1.5}
        // A big graph keeps only what's on screen in the page, so editing stays quick.
        onlyRenderVisibleElements={graph.nodes.length > LARGE_GRAPH}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => {
            const note = notes.find((x) => x.id === n.id);
            if (note?.color) return `var(--note-${note.color})`;
            if (n.type === 'note') return '#ffe066';
            if (n.type === 'frame') return 'rgba(134, 142, 150, 0.2)';
            return blockColors.get(n.id) ?? '#adb5bd';
          }}
        />
      </ReactFlow>
      <div className="logic-tools">
        {graph.nodes.length > 1 && (
          <button type="button" className="chip" onClick={tidy} title="Line up every block neatly, left to right. Undo puts them back.">
            ✨ Tidy up
          </button>
        )}
        <button type="button" className="chip" onClick={() => addComment()} title="Add a sticky note to explain something">
          💬 Comment
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => addFrame(selectedBlocks())}
          title="Add a named frame, around the selected blocks if any. Moving it moves what's inside."
        >
          ▢ Group
        </button>
        {graph.nodes.length > 0 && (
          <button type="button" className="chip" onClick={() => setExplaining(selectedBlocks())} title="What your blocks do, in plain English">
            📖 Explain
          </button>
        )}
      </div>
      {explaining && <ExplainDialog selected={explaining} onClose={() => setExplaining(null)} />}
      {suggest && <BlockSuggestMenu request={suggest} own={ownBlocks} onPick={pickSuggestion} onClose={closeSuggest} />}
      {graph.nodes.length === 0 && notes.length === 0 && (
        <div className="logic-empty">
          <h2>Make your app do things</h2>
          <p>
            1. Drag a{' '}
            <b className="cat-word" style={{ ['--cat' as string]: CATEGORIES[0].color }}>
              When…
            </b>{' '}
            block from the left (for example “When button clicked”).
            <br />
            2. Add a{' '}
            <b className="cat-word" style={{ ['--cat' as string]: CATEGORIES[1].color }}>
              Do…
            </b>{' '}
            block and connect the arrow from the first block into it.
            <br />
            3. Press <b>▶ Run</b> and try it out in the preview.
          </p>
        </div>
      )}
    </div>
  );
}
