import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { blockName, syncCalls, syncReturns } from '@code-blocks/engine/nodes/custom';
import { defaultConfig, getNodeDef, inputPins } from '@code-blocks/engine/registry';
import type { VisitorAccess } from '@code-blocks/engine/tables';
import { cloneElements, cloneNodes, cloneNotes, pasteOffset, withContents, type Clip } from './clipboard';
import { measuredSizes } from '../logic/sizes';
import { DEFAULT_SIZE } from '../logic/tidy';
import { ELEMENT_DEFS } from './elements';
import { defaultInitial, makeElement, makeProject, makeScreen, newId, nextElementName, nextName } from './factory';
import { canPlaceInside, collectIds, findElement, findInProject, findParent, topElements } from './tree';
import type { ColumnType, ElementType, GraphEdge, GraphNote, Project, PropValue, TableColumn, Theme, UIElement, Variable } from './types';

export type Tab = 'design' | 'logic' | 'data';
/** `ids` lists every selected element or block when there are several; `id` is the main one. */
export type Selection = { kind: 'element' | 'node'; id: string; ids?: string[] } | null;

/** The ids of the selected elements, or none when blocks or nothing are selected. */
export const selectedElementIds = (sel: Selection): string[] => (sel?.kind === 'element' ? (sel.ids ?? [sel.id]) : []);

/** A selection of elements, with `main` (or else the last of them) as the main one. */
function elementSelection(ids: string[], main?: string): Selection {
  if (!ids.length) return null;
  const id = main && ids.includes(main) ? main : ids[ids.length - 1];
  return { kind: 'element', id, ids: ids.length > 1 ? ids : undefined };
}

const HISTORY_LIMIT = 100;
const COALESCE_MS = 1000;

interface State {
  project: Project;
  tab: Tab;
  activeScreenId: string;
  selection: Selection;
  past: Project[];
  future: Project[];
  /** Used to merge rapid edits (typing) into one undo step. */
  lastEdit: { key: string; at: number } | null;
  /** What was last copied. Kept when another project is opened. */
  clipboard: Clip | null;
  /** The comments and groups selected on the graph; `selection` has the blocks. */
  selectedNotes: string[];
  /** Set for a project someone else shared: it can be looked at, but not changed. */
  viewing: Viewing | null;
}

export interface Viewing {
  /** The owner's email. */
  owner: string;
}

/** Told when a change is tried on a project that's only being looked at. */
let viewOnlyListener = () => {};
export const onViewOnlyChange = (fn: () => void) => void (viewOnlyListener = fn);

interface Actions {
  loadProject(project: Project, viewing?: Viewing): void;
  /** Stops, or starts again, changes to the open project. */
  setViewing(viewing: Viewing | null): void;
  setTab(tab: Tab): void;
  select(sel: Selection): void;
  selectNotes(ids: string[]): void;
  setActiveScreen(id: string): void;
  /** Adds an element of the open screen to the selection, or takes it out. */
  toggleElement(id: string): void;
  /** Selects these elements of the open screen. The screen itself can't be one of several. */
  selectElements(ids: string[], main?: string): void;
  renameProject(name: string): void;
  /** Takes a changed copy of the open project, as one undo step. */
  applyProject(project: Project): void;
  /** Changes the app's theme; `undefined` settings go back to the usual look. */
  setTheme(patch: Partial<Theme> | null): void;

  addElement(type: ElementType, parentId: string, index?: number): string;
  moveElement(id: string, parentId: string, index: number): void;
  setElementProp(id: string, key: string, value: PropValue): void;
  /** The same setting on several elements, as one undo step. */
  setElementsProp(ids: string[], key: string, value: PropValue): void;
  renameElement(id: string, name: string): void;
  deleteElement(id: string): void;
  /** Deletes several elements as one undo step. */
  deleteElements(ids: string[]): void;
  /** Moves several elements together, keeping their order, as one undo step. */
  moveElements(ids: string[], parentId: string, index: number): void;

  addScreen(): string;
  renameScreen(id: string, name: string): void;
  deleteScreen(id: string): void;

  addVariable(type: Variable['type']): string;
  updateVariable(id: string, patch: Partial<Omit<Variable, 'id'>>): void;
  deleteVariable(id: string): void;

  /** Adds a table with one text column, "Name". */
  addTable(): string;
  renameTable(id: string, name: string): void;
  deleteTable(id: string): void;
  /** What visitors of the published app may do with the table's rows. */
  setTableVisitors(id: string, visitors: VisitorAccess): void;
  addColumn(tableId: string, type: ColumnType): string;
  updateColumn(tableId: string, columnId: string, patch: Partial<Omit<TableColumn, 'id'>>): void;
  /** Moves a column one place left (-1) or right (1). */
  moveColumn(tableId: string, columnId: string, by: -1 | 1): void;
  deleteColumn(tableId: string, columnId: string): void;

  addNode(type: string, position: { x: number; y: number }, config?: Record<string, unknown>): string;
  updateNodeConfig(id: string, patch: Record<string, unknown>): void;
  /** Moves blocks and comments. Moves with the same `coalesce` key in a row (arrow key presses) are one undo step. */
  moveNodes(
    positions: Record<string, { x: number; y: number }>,
    coalesce?: string,
    /** New sizes of comments changed by the same step. */
    sizes?: Record<string, { width: number; height: number }>,
  ): void;
  /** Deletes blocks, with their wires, and comments, as one undo step. */
  deleteNodes(ids: string[]): void;
  /** Adds a comment or group frame. Returns its id. */
  addNote(note: Omit<GraphNote, 'id'>): string;
  updateNote(id: string, patch: Partial<Omit<GraphNote, 'id' | 'kind'>>): void;
  addEdge(edge: Omit<GraphEdge, 'id'>): void;
  /**
   * Adds a block wired to a pin of another block, as one undo step. `from`
   * is the pin the wire was dragged out of; `pin` is the new block's pin.
   */
  addWiredNode(
    type: string,
    position: { x: number; y: number },
    from: { nodeId: string; pinId: string; side: 'in' | 'out' },
    pin: string,
    kind: GraphEdge['kind'],
    /** Settings beyond the usual ones, such as which of the user's blocks to run. */
    config?: Record<string, unknown>,
  ): string;
  deleteEdges(ids: string[]): void;

  /** Copies the selected element or blocks. Returns how many things were copied. */
  copySelection(): number;
  /** Copies the selection, then deletes it. */
  cutSelection(): number;
  /**
   * Pastes what was copied: elements in the Design tab, blocks in the Logic
   * tab. Blocks go to `at` (their top-left corner) when given. Returns the new ids.
   */
  paste(at?: { x: number; y: number }): string[];
  /** Copies and pastes the selection in one go, leaving the clipboard alone. */
  duplicateSelection(): string[];

  undo(): void;
  redo(): void;
}

export type ProjectStore = State & Actions;

function initialState(project: Project): State {
  return {
    project,
    tab: 'design',
    activeScreenId: project.screens[0].id,
    selection: null,
    past: [],
    future: [],
    lastEdit: null,
    clipboard: null,
    selectedNotes: [],
    viewing: null,
  };
}

/**
 * Adds a wire. A data input takes one value and an exec output leads to one
 * next step, so a wire already there is replaced.
 */
function pushEdge(p: Project, edge: Omit<GraphEdge, 'id'>) {
  if (edge.source === edge.target) return;
  p.graph.edges = p.graph.edges.filter((e) =>
    edge.kind === 'data'
      ? !(e.kind === 'data' && e.target === edge.target && e.targetPin === edge.targetPin)
      : !(e.kind === 'exec' && e.source === edge.source && e.sourcePin === edge.sourcePin),
  );
  p.graph.edges.push({ ...edge, id: newId() });
  // A new arrow may put a “Give back” inside a block, which gives it its inputs.
  if (edge.kind === 'exec') syncReturns(p.graph);
}

export const useProjectStore = create<ProjectStore>()(
  immer((set, get) => {
    /**
     * Apply a change to the project and record it for undo. Edits sharing a
     * `coalesce` key within a second (e.g. typing in a field) become one step.
     */
    const mutate = (fn: (p: Project) => void, coalesce?: string) => {
      const before = get().project;
      if (get().viewing) {
        // A fresh copy, so anything showing the change (a dragged block) goes back.
        set((s) => void (s.project = structuredClone(before)));
        viewOnlyListener();
        return;
      }
      set((s) => {
        fn(s.project as Project);
        const now = Date.now();
        const merge = coalesce && s.lastEdit?.key === coalesce && now - s.lastEdit.at < COALESCE_MS;
        if (!merge) {
          s.past.push(before);
          if (s.past.length > HISTORY_LIMIT) s.past.shift();
        }
        s.future = [];
        s.lastEdit = coalesce ? { key: coalesce, at: now } : null;
      });
    };

    /** Puts a copy of `clip` (the clipboard by default) into the project and selects it. */
    const pasteClip = (times: number, clip = get().clipboard, at?: { x: number; y: number }): string[] => {
      if (!clip) return [];
      const { project } = get();
      if (clip.kind === 'nodes') {
        const all = [...clip.nodes, ...clip.notes];
        const offset = at
          ? {
              x: at.x - Math.min(...all.map((n) => n.position.x)),
              y: at.y - Math.min(...all.map((n) => n.position.y)),
            }
          : pasteOffset(clip.notes, times);
        const copy = cloneNodes(clip.nodes, clip.edges, project, offset);
        const notes = cloneNotes(clip.notes, offset);
        mutate((p) => {
          if (notes.length) (p.graph.notes ??= []).push(...notes);
          p.graph.nodes.push(...copy.nodes);
          p.graph.edges.push(...copy.edges);
          syncCalls(p.graph);
        });
        const ids = copy.nodes.map((n) => n.id);
        const noteIds = notes.map((n) => n.id);
        set((s) => {
          s.selection = ids.length ? { kind: 'node', id: ids[ids.length - 1], ids } : null;
          s.selectedNotes = noteIds;
        });
        return [...ids, ...noteIds];
      }
      const elements = cloneElements(clip.elements, project);
      const { parentId, index } = pasteSpot(get(), elements);
      mutate((p) => {
        const parent = findInProject(p, parentId)!.el;
        parent.children.splice(index ?? parent.children.length, 0, ...elements);
      });
      const ids = elements.map((e) => e.id);
      set((s) => void (s.selection = elementSelection(ids, ids[0])));
      return ids;
    };

    const activeRoot = () => {
      const { project, activeScreenId } = get();
      return (project.screens.find((x) => x.id === activeScreenId) ?? project.screens[0]).root;
    };

    /** Puts a copy of each selected element right after it, and selects the copies. */
    const duplicateElements = (): string[] => {
      const originals = topElements(activeRoot(), selectedElementIds(get().selection));
      if (!originals.length) return [];
      const copies = cloneElements(originals, get().project);
      mutate((p) => {
        originals.forEach((original, i) => {
          const found = findInProject(p, original.id)!;
          const parent = findParent(found.screen.root, original.id)!;
          parent.children.splice(parent.children.findIndex((c) => c.id === original.id) + 1, 0, copies[i]);
        });
      });
      const ids = copies.map((e) => e.id);
      set((s) => void (s.selection = elementSelection(ids, ids[0])));
      return ids;
    };

    return {
      ...initialState(makeProject()),

      loadProject: (project, viewing) => set((s) => ({ ...initialState(project), viewing: viewing ?? null, clipboard: s.clipboard })),
      setViewing: (viewing) =>
        set((s) => {
          s.viewing = viewing;
          // Nothing from before can be undone into someone else's turn.
          s.past = [];
          s.future = [];
          s.lastEdit = null;
        }),
      setTab: (tab) => set((s) => void (s.tab = tab)),
      select: (sel) =>
        set((s) => {
          s.selection = sel;
          s.selectedNotes = [];
        }),
      selectNotes: (ids) => set((s) => void (s.selectedNotes = ids)),
      setActiveScreen: (id) =>
        set((s) => {
          s.activeScreenId = id;
          if (s.selection?.kind === 'element') s.selection = null;
        }),
      toggleElement: (id) => {
        const current = selectedElementIds(get().selection);
        if (current.includes(id)) get().selectElements(current.filter((x) => x !== id), get().selection!.id);
        else get().selectElements([...current, id], id);
      },
      selectElements: (ids, main) => {
        const root = activeRoot();
        const onScreen = new Set(collectIds(root));
        const chosen = ids.filter((id) => id !== root.id && onScreen.has(id));
        set((s) => void (s.selection = elementSelection(chosen, main)));
      },
      renameProject: (name) => mutate((p) => void (p.name = name), 'project-name'),
      applyProject: (next) => {
        mutate((p) => {
          Object.assign(p, next);
          // The theme is left out for the usual look, so it has to be taken away.
          if (!next.theme) delete p.theme;
        });
        set((s) => void (s.selection = null));
      },
      setTheme: (patch) =>
        mutate((p) => {
          // null, or nothing left set, is the usual look: no theme in the file.
          const next: Theme = patch === null ? {} : { ...p.theme, ...patch };
          for (const k of Object.keys(next) as (keyof Theme)[]) if (next[k] === undefined || next[k] === '') delete next[k];
          if (Object.keys(next).length > 0) p.theme = next;
          else delete p.theme;
        }, 'theme'),

      // ---- UI elements ------------------------------------------------------
      addElement: (type, parentId, index) => {
        const el = makeElement(type, nextElementName(get().project, type));
        const where = findInProject(get().project, parentId);
        if (!where || !canPlaceInside(where.screen.root, parentId, type)) return '';
        mutate((p) => {
          const parent = findInProject(p, parentId)!.el;
          const i = index ?? parent.children.length;
          parent.children.splice(i, 0, el);
        });
        set((s) => void (s.selection = { kind: 'element', id: el.id }));
        return el.id;
      },

      moveElement: (id, parentId, index) =>
        mutate((p) => {
          const found = findInProject(p, id);
          if (!found) return;
          // Can't drop an element inside itself.
          if (findElement(found.el, parentId)) return;
          const target = findInProject(p, parentId);
          if (!target || !canPlaceInside(target.screen.root, parentId, found.el)) return;
          const oldParent = findParent(found.screen.root, id);
          if (!oldParent) return;
          const oldIndex = oldParent.children.findIndex((c) => c.id === id);
          const [el] = oldParent.children.splice(oldIndex, 1);
          let i = index;
          if (oldParent.id === target.el.id && oldIndex < index) i -= 1;
          target.el.children.splice(Math.max(0, Math.min(i, target.el.children.length)), 0, el);
        }),

      setElementProp: (id, key, value) =>
        mutate((p) => {
          const el = findInProject(p, id)?.el;
          if (el) el.props[key] = value;
        }, `prop:${id}:${key}`),

      setElementsProp: (ids, key, value) =>
        mutate((p) => {
          for (const id of ids) {
            const el = findInProject(p, id)?.el;
            if (el) el.props[key] = value;
          }
        }, `props:${ids.join(',')}:${key}`),

      renameElement: (id, name) =>
        mutate((p) => {
          const el = findInProject(p, id)?.el;
          if (el) el.name = name;
        }, `name:${id}`),

      deleteElement: (id) => get().deleteElements([id]),
      deleteElements: (ids) => {
        // Screen roots are never deleted.
        const targets = ids.filter((id) => {
          const found = findInProject(get().project, id);
          return found && found.screen.root.id !== id;
        });
        if (!targets.length) return;
        mutate((p) => {
          const removed = new Set<string>();
          for (const id of targets) {
            // Gone already when it was inside another one deleted before it.
            const found = findInProject(p, id);
            if (!found) continue;
            const parent = findParent(found.screen.root, id)!;
            for (const x of collectIds(found.el)) removed.add(x);
            parent.children = parent.children.filter((c) => c.id !== id);
          }
          // Blocks that pointed at a deleted element now point at nothing.
          for (const n of p.graph.nodes) {
            if (typeof n.config.element === 'string' && removed.has(n.config.element)) {
              delete n.config.element;
            }
          }
        });
        set((s) => fixSelection(s));
      },
      moveElements: (ids, parentId, index) => {
        const root = activeRoot();
        const moving = topElements(root, ids);
        const target = findElement(root, parentId);
        if (!moving.length || !target) return;
        // None can go inside itself, or somewhere it isn't allowed: then none move.
        if (moving.some((el) => findElement(el, parentId) || !canPlaceInside(root, parentId, el))) return;
        const gone = new Set(moving.map((el) => el.id));
        const at = index - target.children.slice(0, index).filter((c) => gone.has(c.id)).length;
        mutate((p) => {
          const taken = moving.map((el) => {
            const found = findInProject(p, el.id)!;
            const parent = findParent(found.screen.root, el.id)!;
            return parent.children.splice(parent.children.findIndex((c) => c.id === el.id), 1)[0];
          });
          findInProject(p, parentId)!.el.children.splice(at, 0, ...taken);
        });
      },

      // ---- Screens ------------------------------------------------------------
      addScreen: () => {
        const screen = makeScreen(nextName(get().project.screens.map((s) => s.name), 'Screen'));
        mutate((p) => void p.screens.push(screen));
        set((s) => void (s.activeScreenId = screen.id));
        return screen.id;
      },
      renameScreen: (id, name) =>
        mutate((p) => {
          const s = p.screens.find((x) => x.id === id);
          if (s) s.name = name;
        }, `screen:${id}`),
      deleteScreen: (id) => {
        if (get().project.screens.length <= 1) return;
        const screen = get().project.screens.find((s) => s.id === id);
        if (!screen) return;
        const removed = new Set(collectIds(screen.root));
        mutate((p) => {
          p.screens = p.screens.filter((s) => s.id !== id);
          for (const n of p.graph.nodes) {
            if (n.config.screen === id) delete n.config.screen;
            if (typeof n.config.element === 'string' && removed.has(n.config.element)) delete n.config.element;
          }
        });
        set((s) => {
          if (s.activeScreenId === id) s.activeScreenId = s.project.screens[0].id;
          s.selection = null;
        });
      },

      // ---- Variables ----------------------------------------------------------
      addVariable: (type) => {
        const names = get().project.variables.map((v) => v.name);
        const base = { list: 'my list', number: 'my number', boolean: 'my switch', record: 'my record', text: 'my text' }[type];
        const v: Variable = { id: newId(), name: nextName(names, base), type, initial: defaultInitial(type) };
        mutate((p) => void p.variables.push(v));
        return v.id;
      },
      updateVariable: (id, patch) =>
        mutate((p) => {
          const v = p.variables.find((x) => x.id === id);
          if (!v) return;
          if (patch.type && patch.type !== v.type) v.initial = defaultInitial(patch.type);
          Object.assign(v, patch);
        }, `var:${id}:${Object.keys(patch).join(',')}`),
      deleteVariable: (id) =>
        mutate((p) => {
          p.variables = p.variables.filter((v) => v.id !== id);
          for (const n of p.graph.nodes) if (n.config.variable === id) delete n.config.variable;
          for (const s of p.screens) {
            const visit = (el: Project['screens'][number]['root']) => {
              for (const [k, pv] of Object.entries(el.props)) {
                if (pv.kind === 'variable' && pv.variableId === id) {
                  el.props[k] = { kind: 'static', value: ELEMENT_DEFS[el.type].defaults[k] };
                }
              }
              el.children.forEach(visit);
            };
            visit(s.root);
          }
        }),

      // ---- Data tables ----------------------------------------------------------
      addTable: () => {
        const id = newId();
        const name = nextName(get().project.tables.map((t) => t.name), 'My table');
        mutate((p) => void p.tables.push({ id, name, columns: [{ id: newId(), name: 'Name', type: 'text' }] }));
        return id;
      },
      renameTable: (id, name) =>
        mutate((p) => {
          const t = p.tables.find((x) => x.id === id);
          if (t) t.name = name;
        }, `table:${id}:name`),
      setTableVisitors: (id, visitors) =>
        mutate((p) => {
          const t = p.tables.find((x) => x.id === id);
          if (!t) return;
          // Seeing the rows is the default, left out of the file.
          if (visitors === 'read') delete t.visitors;
          else t.visitors = visitors;
        }),
      deleteTable: (id) =>
        mutate((p) => {
          p.tables = p.tables.filter((t) => t.id !== id);
          // Table blocks that used it ask for a table again (undo brings both back).
          for (const n of p.graph.nodes) if (n.config.table === id) delete n.config.table;
        }),
      addColumn: (tableId, type) => {
        const table = get().project.tables.find((t) => t.id === tableId);
        if (!table) return '';
        const id = newId();
        const base = { text: 'Text', number: 'Number', boolean: 'Yes or no' }[type];
        const name = nextName(table.columns.map((c) => c.name), base);
        mutate((p) => void p.tables.find((t) => t.id === tableId)!.columns.push({ id, name, type }));
        return id;
      },
      updateColumn: (tableId, columnId, patch) =>
        mutate((p) => {
          const col = p.tables.find((t) => t.id === tableId)?.columns.find((c) => c.id === columnId);
          if (col) Object.assign(col, patch);
        }, `column:${columnId}:${Object.keys(patch).join(',')}`),
      moveColumn: (tableId, columnId, by) => {
        const cols = get().project.tables.find((t) => t.id === tableId)?.columns ?? [];
        const i = cols.findIndex((c) => c.id === columnId);
        // Nothing to do at either end, so no empty undo step.
        if (i < 0 || i + by < 0 || i + by >= cols.length) return;
        mutate((p) => {
          const list = p.tables.find((t) => t.id === tableId)!.columns;
          const [col] = list.splice(i, 1);
          list.splice(i + by, 0, col);
        });
      },
      deleteColumn: (tableId, columnId) =>
        mutate((p) => {
          const t = p.tables.find((x) => x.id === tableId);
          if (t) t.columns = t.columns.filter((c) => c.id !== columnId);
        }),

      // ---- Logic graph ----------------------------------------------------------
      addNode: (type, position, config = {}) => {
        const def = getNodeDef(type);
        const id = newId();
        const full: Record<string, unknown> = { ...(def ? defaultConfig(def) : {}), ...config };
        // Each new custom block gets a name of its own.
        if (type === 'custom.define') {
          const taken = get().project.graph.nodes.filter((n) => n.type === type).map((n) => blockName(n.config));
          full.name = nextName(taken, blockName(full));
        }
        mutate((p) => void p.graph.nodes.push({ id, type, position, config: full }));
        set((s) => {
          s.selection = { kind: 'node', id };
          s.selectedNotes = [];
        });
        return id;
      },
      updateNodeConfig: (id, patch) =>
        mutate((p) => {
          const n = p.graph.nodes.find((x) => x.id === id);
          if (!n) return;
          const def = getNodeDef(n.type);
          const pinsNow = () =>
            def?.dynamicInputs ? inputPins(def, { ...defaultConfig(def), ...n.config }).map((x) => x.id) : [];
          const before = pinsNow();
          Object.assign(n.config, patch);
          if (n.type === 'custom.define') syncCalls(p.graph);
          // Blocks whose pins follow their settings (e.g. one pin per record
          // field) drop the wires and typed-in values of pins that are gone.
          const after = new Set(pinsNow());
          const gone = new Set(before.filter((pin) => !after.has(pin)));
          if (gone.size === 0) return;
          p.graph.edges = p.graph.edges.filter((e) => e.target !== id || !gone.has(e.targetPin));
          for (const pin of gone) delete n.config[pin];
        }, `node:${id}:${Object.keys(patch).join(',')}`),
      moveNodes: (positions, coalesce, sizes) =>
        mutate((p) => {
          for (const n of p.graph.nodes) if (positions[n.id]) n.position = positions[n.id];
          for (const n of p.graph.notes ?? []) {
            if (positions[n.id]) n.position = positions[n.id];
            if (sizes?.[n.id]) Object.assign(n, sizes[n.id]);
          }
        }, coalesce),
      deleteNodes: (ids) => {
        const gone = new Set(ids);
        mutate((p) => {
          p.graph.nodes = p.graph.nodes.filter((n) => !gone.has(n.id));
          p.graph.edges = p.graph.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target));
          dropNotes(p, gone);
          syncCalls(p.graph);
        });
        set((s) => fixSelection(s));
      },
      addNote: (note) => {
        const id = newId();
        mutate((p) => void (p.graph.notes ??= []).push({ ...note, id }));
        return id;
      },
      updateNote: (id, patch) =>
        mutate((p) => {
          const n = p.graph.notes?.find((x) => x.id === id);
          if (n) Object.assign(n, patch);
        }, `note:${id}:${Object.keys(patch).join(',')}`),
      addEdge: (edge) => mutate((p) => pushEdge(p, edge)),
      addWiredNode: (type, position, from, pin, kind, config) => {
        const def = getNodeDef(type);
        const id = newId();
        mutate((p) => {
          p.graph.nodes.push({ id, type, position, config: { ...(def ? defaultConfig(def) : {}), ...config } });
          pushEdge(
            p,
            from.side === 'out'
              ? { source: from.nodeId, sourcePin: from.pinId, target: id, targetPin: pin, kind }
              : { source: id, sourcePin: pin, target: from.nodeId, targetPin: from.pinId, kind },
          );
        });
        set((s) => {
          s.selection = { kind: 'node', id };
          s.selectedNotes = [];
        });
        return id;
      },
      deleteEdges: (ids) => {
        const gone = new Set(ids);
        mutate((p) => void (p.graph.edges = p.graph.edges.filter((e) => !gone.has(e.id))));
      },

      // ---- Copy and paste ---------------------------------------------------------
      copySelection: () => {
        const clip = copyOf(get());
        if (!clip) return 0;
        set((s) => void (s.clipboard = clip));
        return clip.kind === 'elements' ? clip.elements.length : clip.nodes.length + clip.notes.length;
      },
      cutSelection: () => {
        const clip = copyOf(get());
        if (!clip) return 0;
        set((s) => void (s.clipboard = clip));
        if (clip.kind === 'elements') {
          get().deleteElements(clip.elements.map((e) => e.id));
          return clip.elements.length;
        }
        get().deleteNodes([...clip.nodes, ...clip.notes].map((n) => n.id));
        return clip.nodes.length + clip.notes.length;
      },
      paste: (at) => {
        const clip = get().clipboard;
        if (!clip || get().tab !== (clip.kind === 'elements' ? 'design' : 'logic')) return [];
        // Pasting at a chosen spot doesn't move where the next Ctrl+V goes.
        if (clip.kind === 'nodes' && !at) set((s) => void (s.clipboard = { ...clip, pastes: clip.pastes + 1 }));
        return pasteClip(clip.kind === 'nodes' ? clip.pastes + 1 : 1, clip, at);
      },
      duplicateSelection: () => {
        if (get().tab === 'design') return duplicateElements();
        const clip = copyOf(get());
        return clip ? pasteClip(1, clip) : [];
      },

      // ---- History --------------------------------------------------------------
      undo: () =>
        set((s) => {
          const prev = s.past.pop();
          if (!prev) return;
          s.future.push(s.project);
          s.project = prev;
          s.lastEdit = null;
          fixSelection(s);
        }),
      redo: () =>
        set((s) => {
          const next = s.future.pop();
          if (!next) return;
          s.past.push(s.project);
          s.project = next;
          s.lastEdit = null;
          fixSelection(s);
        }),
    };
  }),
);

/** Takes comments out of the graph; the last one takes the list with it. */
function dropNotes(p: Project, ids: Set<string>) {
  if (!p.graph.notes) return;
  p.graph.notes = p.graph.notes.filter((n) => !ids.has(n.id));
  if (!p.graph.notes.length) delete p.graph.notes;
}

/** A copy of what is selected in the open tab: an element, or blocks with the wires between them. */
function copyOf(s: State): Clip | null {
  const sel = s.selection;
  if (s.tab === 'design' && sel?.kind === 'element') {
    const screen = findInProject(s.project, sel.id)?.screen;
    // A screen's background is left out: it isn't inside anything.
    const elements = screen ? topElements(screen.root, selectedElementIds(sel)) : [];
    return elements.length ? { kind: 'elements', elements: structuredClone(elements) } : null;
  }
  if (s.tab === 'logic') {
    const blocks = sel?.kind === 'node' ? (sel.ids ?? [sel.id]) : [];
    const { nodes, notes } = withContents(s.project, [...blocks, ...s.selectedNotes], (id) => measuredSizes.get(id) ?? DEFAULT_SIZE);
    if (!nodes.length && !notes.length) return null;
    const ids = new Set(nodes.map((n) => n.id));
    const edges = s.project.graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    return { kind: 'nodes', nodes: structuredClone(nodes), edges: structuredClone(edges), notes: structuredClone(notes), pastes: 0 };
  }
  return null;
}

/**
 * Where pasted elements go: right after the selected element on the open
 * screen, or at the end of the screen when nothing is selected or they can't
 * go there (such as a text box into a List's cards).
 */
function pasteSpot(s: State, elements: UIElement[]): { parentId: string; index?: number } {
  const screen = s.project.screens.find((x) => x.id === s.activeScreenId) ?? s.project.screens[0];
  const sel = s.selection;
  // With several selected, after the last of them.
  const after = sel?.kind === 'element' ? (topElements(screen.root, selectedElementIds(sel)).at(-1)?.id ?? sel.id) : null;
  if (after) {
    const parent = findParent(screen.root, after);
    if (parent && elements.every((el) => canPlaceInside(screen.root, parent.id, el))) {
      return { parentId: parent.id, index: parent.children.findIndex((c) => c.id === after) + 1 };
    }
  }
  return { parentId: screen.root.id };
}

/** After undo/redo, drop references to things that no longer exist. */
function fixSelection(s: State) {
  s.selectedNotes = s.selectedNotes.filter((id) => s.project.graph.notes?.some((n) => n.id === id));
  if (!s.project.screens.some((x) => x.id === s.activeScreenId)) s.activeScreenId = s.project.screens[0].id;
  const sel = s.selection;
  if (sel?.kind === 'element') {
    const ids = selectedElementIds(sel).filter((id) => findInProject(s.project, id));
    s.selection = elementSelection(ids, sel.id);
  }
  if (sel?.kind === 'node') {
    const ids = (sel.ids ?? [sel.id]).filter((id) => s.project.graph.nodes.some((n) => n.id === id));
    s.selection = ids.length ? { kind: 'node', id: ids.includes(sel.id) ? sel.id : ids[ids.length - 1], ids } : null;
  }
}
