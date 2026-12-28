// The starting value of a list or record variable, where each item or field
// is text, a number or yes/no.

import { toList, toRecord } from '@code-blocks/engine/convert';
import { useState } from 'react';
import { nextName } from '../model/factory';
import { useProjectStore } from '../model/projectStore';
import { asKind, formatLines, formatValue, kindOf, listKind, parseLines, parseValue, valueProblem, type ValueKind } from '../model/typedValues';
import type { Variable } from '../model/types';

const KINDS: [ValueKind, string][] = [
  ['text', 'Text'],
  ['number', 'Number'],
  ['boolean', 'Yes / No'],
];

function KindSelect({ label, value, onChange }: { label: string; value: ValueKind; onChange(kind: ValueKind): void }) {
  return (
    <select className="field-input value-kind" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as ValueKind)}>
      {KINDS.map(([k, l]) => (
        <option key={k} value={k}>
          {l}
        </option>
      ))}
    </select>
  );
}

/**
 * The text of a field, which can differ from what's stored while it's being
 * typed ("1.", an empty last line). It starts over when the stored value is
 * changed some other way, such as by undo.
 */
function useDraft<T>(value: T, format: (v: T) => string) {
  const key = JSON.stringify(value);
  const [draft, setDraft] = useState(() => ({ text: format(value), key }));
  if (draft.key !== key) setDraft({ text: format(value), key });
  return [draft.text, (text: string, stored: T) => setDraft({ text, key: JSON.stringify(stored) })] as const;
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p className="field-problem" role="alert">
      {text}
    </p>
  ) : null;
}

export function ListInitialEditor({ v }: { v: Variable }) {
  const updateVariable = useProjectStore((s) => s.updateVariable);
  const items = toList(v.initial);
  // An empty list has no items to tell its kind, so the choice is remembered here.
  const [chosen, setChosen] = useState<ValueKind>('text');
  const kind = listKind(items) ?? chosen;
  const [text, setText] = useDraft(items, formatLines);
  const problem = text.split('\n').map((l) => valueProblem(kind, l)).find(Boolean);
  return (
    <>
      <KindSelect
        label="Items are"
        value={kind}
        onChange={(next) => {
          setChosen(next);
          updateVariable(v.id, { initial: items.map((x) => asKind(next, x)) });
        }}
      />
      <textarea
        className="field-input"
        aria-label="Items"
        rows={3}
        placeholder="One item per line"
        value={text}
        onChange={(e) => {
          const next = parseLines(kind, e.target.value);
          setText(e.target.value, next);
          updateVariable(v.id, { initial: next });
        }}
      />
      <Problem text={problem ?? null} />
    </>
  );
}

interface FieldProps {
  n: number;
  value: unknown;
  onChange(value: unknown): void;
}

function FieldValue({ n, value, onChange }: FieldProps) {
  const kind = kindOf(value);
  const [text, setText] = useDraft(value, formatValue);
  const label = `Field ${n} value`;
  if (kind === 'boolean') {
    return (
      <select className="field-input" aria-label={label} value={value ? 'true' : 'false'} onChange={(e) => onChange(e.target.value === 'true')}>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    );
  }
  return (
    <>
      <input
        className="field-input"
        aria-label={label}
        placeholder="value"
        inputMode={kind === 'number' ? 'decimal' : undefined}
        value={text}
        onChange={(e) => {
          const next = parseValue(kind, e.target.value);
          setText(e.target.value, next);
          onChange(next);
        }}
      />
      <Problem text={valueProblem(kind, text)} />
    </>
  );
}

/** Starting fields of a record variable: a name, a kind and a value each. */
export function RecordInitialEditor({ v }: { v: Variable }) {
  const updateVariable = useProjectStore((s) => s.updateVariable);
  const entries = Object.entries(toRecord(v.initial));
  const save = (next: [string, unknown][]) => updateVariable(v.id, { initial: Object.fromEntries(next) });
  const setValue = (i: number, value: unknown) => save(entries.map((x, j) => (j === i ? [x[0], value] : x)));
  return (
    <div className="field-list">
      {entries.map(([name, value], i) => (
        <div className="record-field" key={i}>
          <div className="field-list-row">
            <input
              className="field-input"
              aria-label={`Field ${i + 1} name`}
              placeholder="field"
              value={name}
              onChange={(e) => {
                const to = e.target.value;
                // Two fields can't share a name; ignore the edit rather than lose one.
                if (entries.some(([n], j) => j !== i && n === to)) return;
                save(entries.map((x, j) => (j === i ? [to, x[1]] : x)));
              }}
            />
            <KindSelect label={`Field ${i + 1} kind`} value={kindOf(value)} onChange={(kind) => setValue(i, asKind(kind, value))} />
            <button
              type="button"
              className="icon-btn"
              title={`Remove field “${name}”`}
              aria-label={`Remove field “${name}”`}
              onClick={() => save(entries.filter((_, j) => j !== i))}
            >
              ✕
            </button>
          </div>
          <FieldValue n={i + 1} value={value} onChange={(next) => setValue(i, next)} />
        </div>
      ))}
      <button type="button" className="chip" onClick={() => save([...entries, [nextName(entries.map(([n]) => n), 'field'), '']])}>
        + Add field
      </button>
    </div>
  );
}
