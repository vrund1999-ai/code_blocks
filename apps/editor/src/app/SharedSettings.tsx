import { ELEMENT_DEFS, type PropField } from '../model/elements';
import { useProjectStore } from '../model/projectStore';
import type { PropValue, UIElement } from '../model/types';
import { ColorField } from './ThemeSection';

/** A setting of an element, falling back to the usual value of its type. */
const settingOf = (el: UIElement, key: string): PropValue =>
  el.props[key] ?? { kind: 'static', value: ELEMENT_DEFS[el.type].defaults[key] };

/** The settings every one of the elements has, offering the same things. */
function sharedFields(els: UIElement[]): PropField[] {
  const applies = (el: UIElement, f: PropField) => {
    if (!f.when) return true;
    const pv = settingOf(el, f.when.key);
    return pv.kind === 'static' && pv.value === f.when.value;
  };
  return ELEMENT_DEFS[els[0].type].fields.filter(
    (f) =>
      !f.bindOnly &&
      els.every((el) => {
        const same = ELEMENT_DEFS[el.type].fields.find((x) => x.key === f.key);
        return (
          same &&
          same.type === f.type &&
          same.emptyColor === f.emptyColor &&
          JSON.stringify(same.options) === JSON.stringify(f.options) &&
          applies(el, same)
        );
      }),
  );
}

function SharedField({ els, field }: { els: UIElement[]; field: PropField }) {
  const setElementsProp = useProjectStore((s) => s.setElementsProp);
  const values = els.map((el) => settingOf(el, field.key));
  const linked = values.some((v) => v.kind !== 'static');
  const mixed = linked || values.some((v) => JSON.stringify(v) !== JSON.stringify(values[0]));
  const value = !mixed && values[0].kind === 'static' ? values[0].value : undefined;
  const set = (v: unknown) =>
    setElementsProp(
      els.map((el) => el.id),
      field.key,
      { kind: 'static', value: v },
    );
  const text = String(value ?? '');
  const placeholder = mixed ? 'Mixed' : field.placeholder;

  let editor: React.ReactNode;
  switch (field.type) {
    case 'boolean':
      editor = (
        <input
          type="checkbox"
          aria-label={field.label}
          checked={Boolean(value)}
          ref={(node) => {
            if (node) node.indeterminate = mixed;
          }}
          onChange={(e) => set(e.target.checked)}
        />
      );
      break;
    case 'number':
      editor = (
        <input
          type="number"
          className="field-input"
          aria-label={field.label}
          min={field.optional && !field.negative ? 0 : undefined}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') return set(field.optional ? '' : 0);
            const n = Number(raw) || 0;
            set(field.optional && !field.negative ? Math.max(0, n) : n);
          }}
        />
      );
      break;
    case 'select':
      editor = (
        <select className="field-input" aria-label={field.label} value={mixed ? '__mixed' : text} onChange={(e) => set(e.target.value)}>
          {mixed && (
            <option value="__mixed" disabled>
              Mixed
            </option>
          )}
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    case 'color':
      editor = (
        <>
          <ColorField field={field} value={text} onChange={set} />
          {mixed && <div className="hint">Mixed</div>}
        </>
      );
      break;
    case 'textarea':
      editor = <textarea className="field-input" aria-label={field.label} rows={2} placeholder={placeholder} value={text} onChange={(e) => set(e.target.value)} />;
      break;
    default:
      editor = <input className="field-input" aria-label={field.label} placeholder={placeholder} value={text} onChange={(e) => set(e.target.value)} />;
  }

  return (
    <div className="prop-row">
      <div className="prop-label">
        <span>{field.label}</span>
      </div>
      {editor}
      {linked && <div className="hint">Linked to a variable in some. A new value here replaces the link.</div>}
    </div>
  );
}

/** The Settings panel's fields for several elements at once. */
export function SharedSettings({ els }: { els: UIElement[] }) {
  const fields = sharedFields(els);
  const style = fields.filter((f) => f.group === 'style');
  const row = (f: PropField) => <SharedField key={f.key} els={els} field={f} />;
  return (
    <>
      {fields.filter((f) => !f.group).map(row)}
      {style.length > 0 && (
        <section className="style-section" aria-label="Style">
          <h3>Style</h3>
          <div className="style-grid">{style.filter((f) => f.type === 'number').map(row)}</div>
          {style.filter((f) => f.type !== 'number').map(row)}
          <div className="hint">Sizes are in pixels. Leave a box empty for the usual size.</div>
        </section>
      )}
    </>
  );
}
