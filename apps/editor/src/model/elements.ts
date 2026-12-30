import { isRecord, toList, toNumber, toText } from '@code-blocks/engine/convert';
import { now, parseDate, writeDate } from '@code-blocks/engine/nodes/dates';
import { ICONS } from './icons';
import type { ElementType, PropValue, ValueType } from './types';

/** The most columns a grid, or cards per row in a List, can have. */
export const MAX_COLUMNS = 6;

/** A grid's number of columns, kept from 1 to MAX_COLUMNS; `fallback` when it isn't set. */
export function gridColumns(value: unknown, fallback: number): number {
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Math.round(toNumber(value));
  return Math.min(MAX_COLUMNS, Math.max(1, n || fallback));
}

/** Describes one editable property of a UI element, used by the Inspector. */
export interface PropField {
  key: string;
  label: string;
  /** A `size` is pixels, a share of the room (“50%”) or “fill”. */
  type: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'color' | 'size';
  options?: { value: string; label: string }[];
  /** If set, the user may bind this prop to a variable of a compatible type. */
  bindable?: ValueType;
  /** Only makes sense linked to a variable (such as a List's items). */
  bindOnly?: boolean;
  help?: string;
  /** A number that may be left empty (for "automatic"). */
  optional?: boolean;
  /** An optional number that may be below zero (sizes can't be). */
  negative?: boolean;
  placeholder?: string;
  /** Shown in the Style section of the Settings panel. */
  group?: 'style';
  /** Not offered for the screen itself. */
  notOnRoot?: boolean;
  /** Only offered while another setting has this value, such as Columns for a grid. */
  when?: { key: string; value: unknown };
  /**
   * A colour that can be left empty: the theme's text colour, or no colour at
   * all (`none`), with a button to go back to it.
   */
  emptyColor?: 'theme-text' | 'none';
}

export interface ElementDef {
  type: ElementType;
  label: string;
  icon: string;
  description: string;
  canHaveChildren: boolean;
  defaults: Record<string, unknown>;
  fields: PropField[];
}

const visibleField: PropField = {
  key: 'visible',
  label: 'Visible',
  type: 'boolean',
  bindable: 'boolean',
  notOnRoot: true,
};

/** Size, spacing and look settings that every element has. Empty means automatic. */
export const STYLE_FIELDS: PropField[] = [
  { key: 'width', label: 'Width', type: 'size', placeholder: 'Auto', help: 'Pixels, a share like 50%, or fill for the room that’s left.', group: 'style', notOnRoot: true },
  { key: 'height', label: 'Height', type: 'size', placeholder: 'Auto', help: 'Pixels, fill, or a share of a box that has a height.', group: 'style', notOnRoot: true },
  { key: 'margin', label: 'Space around', type: 'number', optional: true, placeholder: '0', group: 'style', notOnRoot: true },
  { key: 'radius', label: 'Rounded corners', type: 'number', optional: true, placeholder: 'Usual', group: 'style', notOnRoot: true },
  {
    key: 'shadow',
    label: 'Shadow',
    type: 'select',
    group: 'style',
    notOnRoot: true,
    options: [
      { value: 'none', label: 'None' },
      { value: 'soft', label: 'Soft' },
      { value: 'medium', label: 'Medium' },
      { value: 'strong', label: 'Strong' },
    ],
  },
  {
    key: 'font',
    label: 'Font',
    type: 'select',
    group: 'style',
    options: [
      { value: '', label: 'Same as around it' },
      { value: 'sans', label: 'Clean (sans-serif)' },
      { value: 'serif', label: 'Classic (serif)' },
      { value: 'mono', label: 'Typewriter (monospace)' },
      { value: 'rounded', label: 'Rounded' },
      { value: 'handwriting', label: 'Handwriting' },
    ],
  },
];

const STYLE_DEFAULTS = { width: '', height: '', margin: '', radius: '', shadow: 'none', font: '' };

export const ELEMENT_DEFS: Record<ElementType, ElementDef> = {
  container: {
    type: 'container',
    label: 'Box',
    icon: '▭',
    description: 'Groups other elements together in a row, a column or a grid.',
    canHaveChildren: true,
    defaults: {
      direction: 'column',
      columns: 2,
      gap: 8,
      padding: 12,
      align: 'stretch',
      // No colour: the screen's (the theme's background) shows through.
      background: '',
      border: true,
      visible: true,
    },
    fields: [
      {
        key: 'direction',
        label: 'Arrange items',
        type: 'select',
        options: [
          { value: 'column', label: 'Top to bottom' },
          { value: 'row', label: 'Side by side' },
          { value: 'grid', label: 'In a grid' },
        ],
      },
      {
        key: 'columns',
        label: 'Columns',
        type: 'number',
        optional: true,
        placeholder: '2',
        help: `How many items go side by side before the next row starts: 1 to ${MAX_COLUMNS}.`,
        when: { key: 'direction', value: 'grid' },
      },
      {
        key: 'phoneColumns',
        label: 'Phone columns',
        type: 'number',
        optional: true,
        placeholder: 'Same',
        help: 'Use fewer columns when the screen is narrow, such as on a phone.',
        when: { key: 'direction', value: 'grid' },
      },
      {
        key: 'align',
        label: 'Align items',
        type: 'select',
        options: [
          { value: 'stretch', label: 'Fill' },
          { value: 'flex-start', label: 'Start' },
          { value: 'center', label: 'Center' },
          { value: 'flex-end', label: 'End' },
        ],
      },
      { key: 'gap', label: 'Space between', type: 'number' },
      { key: 'padding', label: 'Inner padding', type: 'number' },
      { key: 'background', label: 'Background', type: 'color', emptyColor: 'none' },
      { key: 'border', label: 'Show border', type: 'boolean' },
      visibleField,
    ],
  },
  text: {
    type: 'text',
    label: 'Text',
    icon: 'T',
    description: 'Shows a piece of text.',
    canHaveChildren: false,
    // No colour: the theme's text colour.
    defaults: { text: 'Some text', size: 'medium', bold: false, color: '', visible: true },
    fields: [
      { key: 'text', label: 'Text', type: 'textarea', bindable: 'text' },
      {
        key: 'size',
        label: 'Size',
        type: 'select',
        options: [
          { value: 'small', label: 'Small' },
          { value: 'medium', label: 'Medium' },
          { value: 'large', label: 'Large' },
          { value: 'title', label: 'Title' },
        ],
      },
      { key: 'bold', label: 'Bold', type: 'boolean' },
      { key: 'color', label: 'Color', type: 'color', emptyColor: 'theme-text' },
      visibleField,
    ],
  },
  button: {
    type: 'button',
    label: 'Button',
    icon: '⏺',
    description: 'Something people can click.',
    canHaveChildren: false,
    defaults: { label: 'Click me', variant: 'primary', visible: true },
    fields: [
      { key: 'label', label: 'Label', type: 'text', bindable: 'text' },
      {
        key: 'variant',
        label: 'Style',
        type: 'select',
        options: [
          { value: 'primary', label: 'Filled' },
          { value: 'secondary', label: 'Outline' },
        ],
      },
      visibleField,
    ],
  },
  input: {
    type: 'input',
    label: 'Text Box',
    icon: '⌨',
    description: 'Lets people type text.',
    canHaveChildren: false,
    defaults: { placeholder: 'Type here…', value: '', visible: true },
    fields: [
      { key: 'placeholder', label: 'Hint text', type: 'text' },
      { key: 'value', label: 'Starting value', type: 'text' },
      visibleField,
    ],
  },
  image: {
    type: 'image',
    label: 'Image',
    icon: '🖼',
    description: 'Shows a picture from a web address.',
    canHaveChildren: false,
    defaults: { src: '', alt: 'Image', width: 200, visible: true },
    fields: [
      { key: 'src', label: 'Image address (URL)', type: 'text', bindable: 'text' },
      { key: 'alt', label: 'Description', type: 'text', help: 'Say what the picture shows, for people who can’t see it.' },
      visibleField,
    ],
  },
  checkbox: {
    type: 'checkbox',
    label: 'Checkbox',
    icon: '☑',
    description: 'A tick box that is on or off.',
    canHaveChildren: false,
    defaults: { label: 'Check me', checked: false, visible: true },
    fields: [
      { key: 'label', label: 'Label', type: 'text', bindable: 'text' },
      { key: 'checked', label: 'Starts checked', type: 'boolean', bindable: 'boolean' },
      visibleField,
    ],
  },
  dropdown: {
    type: 'dropdown',
    label: 'Dropdown',
    icon: '▾',
    description: 'Lets people pick one choice from a list.',
    canHaveChildren: false,
    defaults: { options: 'Small\nMedium\nLarge', value: '', placeholder: 'Choose…', optionField: '', visible: true },
    fields: [
      {
        key: 'options',
        label: 'Choices',
        type: 'textarea',
        bindable: 'list',
        help: 'One choice per line, or 🔗 link a list variable.',
      },
      { key: 'optionField', label: 'Field to show (for records)', type: 'text', help: 'For a list of records, such as “name”.' },
      { key: 'placeholder', label: 'Hint text', type: 'text', help: 'Shown until a choice is picked.' },
      { key: 'value', label: 'Starting choice', type: 'text', help: 'Leave empty to start with nothing picked.' },
      visibleField,
    ],
  },
  number: {
    type: 'number',
    label: 'Number Box',
    icon: '#',
    description: 'Lets people type a number.',
    canHaveChildren: false,
    defaults: { placeholder: '0', value: '', min: '', max: '', step: 1, visible: true },
    fields: [
      { key: 'placeholder', label: 'Hint text', type: 'text' },
      { key: 'value', label: 'Starting value', type: 'number', optional: true, negative: true, placeholder: 'Empty' },
      { key: 'min', label: 'Smallest', type: 'number', optional: true, negative: true, placeholder: 'No limit' },
      { key: 'max', label: 'Biggest', type: 'number', optional: true, negative: true, placeholder: 'No limit' },
      { key: 'step', label: 'Step', type: 'number', optional: true, placeholder: '1', help: 'How much the arrows change it.' },
      visibleField,
    ],
  },
  slider: {
    type: 'slider',
    label: 'Slider',
    icon: '⇆',
    description: 'Lets people pick a number by sliding.',
    canHaveChildren: false,
    defaults: { value: 50, min: 0, max: 100, step: 1, showValue: true, visible: true },
    fields: [
      { key: 'value', label: 'Starting value', type: 'number', optional: true, negative: true, placeholder: 'Smallest' },
      { key: 'min', label: 'Smallest', type: 'number', optional: true, negative: true, placeholder: '0' },
      { key: 'max', label: 'Biggest', type: 'number', optional: true, negative: true, placeholder: '100' },
      { key: 'step', label: 'Step', type: 'number', optional: true, placeholder: '1', help: 'The slider moves by this much.' },
      { key: 'showValue', label: 'Show the number', type: 'boolean' },
      visibleField,
    ],
  },
  link: {
    type: 'link',
    label: 'Link',
    icon: '↗',
    description: 'Text that opens a web page, an email or a phone number.',
    canHaveChildren: false,
    defaults: { text: 'Visit our website', url: '', newTab: true, visible: true },
    fields: [
      { key: 'text', label: 'Text', type: 'text', bindable: 'text' },
      {
        key: 'url',
        label: 'Web address',
        type: 'text',
        bindable: 'text',
        placeholder: 'example.com',
        help: 'A web page, or mailto: / tel: for an email or a phone number.',
      },
      { key: 'newTab', label: 'Open in a new tab', type: 'boolean', help: 'While editing, links always open in a new tab.' },
      visibleField,
    ],
  },
  divider: {
    type: 'divider',
    label: 'Divider',
    icon: '―',
    description: 'A line between elements.',
    canHaveChildren: false,
    defaults: { color: '#dee2e6', thickness: 1, visible: true },
    fields: [
      { key: 'color', label: 'Color', type: 'color' },
      { key: 'thickness', label: 'Thickness', type: 'number' },
      visibleField,
    ],
  },
  spacer: {
    type: 'spacer',
    label: 'Spacer',
    icon: '↕',
    description: 'Empty space between elements. It’s striped only while designing.',
    canHaveChildren: false,
    defaults: { size: 24, visible: true },
    fields: [{ key: 'size', label: 'Size', type: 'number', help: 'How much space, across and down.' }, visibleField],
  },
  icon: {
    type: 'icon',
    label: 'Icon',
    icon: '✦',
    description: 'A small picture, such as a star, a tick or a bell.',
    canHaveChildren: false,
    // No colour: the theme's text colour.
    defaults: { icon: 'star', size: 32, color: '', alt: '', visible: true },
    fields: [
      {
        key: 'icon',
        label: 'Picture',
        type: 'select',
        bindable: 'text',
        options: Object.entries(ICONS).map(([value, i]) => ({ value, label: i.label })),
        help: 'A linked variable can name one, such as “check”, or hold an emoji.',
      },
      { key: 'size', label: 'Size', type: 'number' },
      { key: 'color', label: 'Color', type: 'color', emptyColor: 'theme-text' },
      { key: 'alt', label: 'Description', type: 'text', help: 'Read out by screen readers. Leave empty for decoration.' },
      visibleField,
    ],
  },
  date: {
    type: 'date',
    label: 'Date Picker',
    icon: '📅',
    description: 'Lets people pick a date, and a time if you like.',
    canHaveChildren: false,
    defaults: { withTime: false, value: '', min: '', max: '', visible: true },
    fields: [
      { key: 'withTime', label: 'Pick a time too', type: 'boolean' },
      {
        key: 'value',
        label: 'Starting date',
        type: 'text',
        placeholder: 'Nothing picked',
        help: 'Like 2026-11-15, or 2026-11-15 14:30 with a time. Type “today” for the day the app runs.',
      },
      { key: 'min', label: 'Earliest', type: 'text', placeholder: 'No limit', help: 'Type “today” so days before it can’t be picked.' },
      { key: 'max', label: 'Latest', type: 'text', placeholder: 'No limit' },
      visibleField,
    ],
  },
  list: {
    type: 'list',
    label: 'List',
    icon: '☰',
    description: 'Shows every item of a list variable. Drop elements inside it to design a card for each item.',
    canHaveChildren: true,
    defaults: { items: [], emptyText: 'Nothing here yet', showDelete: true, cardDirection: 'column', visible: true },
    fields: [
      {
        key: 'items',
        label: 'Items',
        type: 'text',
        bindable: 'list',
        bindOnly: true,
        help: 'Bind this to a list variable to show its items.',
      },
      { key: 'emptyText', label: 'Text when empty', type: 'text' },
      { key: 'showDelete', label: 'Show delete buttons', type: 'boolean' },
      {
        key: 'columns',
        label: 'Cards per row',
        type: 'number',
        optional: true,
        placeholder: '1',
        help: `Put cards side by side, like a gallery: 1 to ${MAX_COLUMNS}.`,
      },
      {
        key: 'phoneColumns',
        label: 'Phone cards per row',
        type: 'number',
        optional: true,
        placeholder: 'Same',
        help: 'Show fewer cards side by side when the screen is narrow, such as on a phone.',
      },
      {
        key: 'cardDirection',
        label: 'Arrange each card',
        type: 'select',
        options: [
          { value: 'column', label: 'Top to bottom' },
          { value: 'row', label: 'Side by side' },
        ],
        help: 'How the elements inside each card are laid out.',
      },
      visibleField,
    ],
  },
};

/** For fields with no words of their own: what a screen reader calls them. */
const spokenLabel: PropField = { key: 'ariaLabel', label: 'Spoken label', type: 'text', help: 'What screen readers call it, such as “Your email”.' };
for (const type of ['input', 'number', 'dropdown', 'slider', 'date'] as const) {
  const def = ELEMENT_DEFS[type];
  def.defaults = { ...def.defaults, ariaLabel: '' };
  def.fields.splice(def.fields.indexOf(visibleField), 0, spokenLabel);
}

// Every element gets the style settings, before "Visible".
for (const def of Object.values(ELEMENT_DEFS)) {
  def.defaults = { ...STYLE_DEFAULTS, ...def.defaults };
  const at = def.fields.indexOf(visibleField);
  def.fields.splice(at < 0 ? def.fields.length : at, 0, ...STYLE_FIELDS);
}

export const ELEMENT_ORDER: ElementType[] = [
  'container',
  'text',
  'button',
  'input',
  'checkbox',
  'dropdown',
  'number',
  'slider',
  'date',
  'image',
  'icon',
  'link',
  'divider',
  'spacer',
  'list',
];

export function defaultProps(type: ElementType): Record<string, PropValue> {
  const out: Record<string, PropValue> = {};
  for (const [k, v] of Object.entries(ELEMENT_DEFS[type].defaults)) {
    out[k] = { kind: 'static', value: structuredClone(v) };
  }
  return out;
}

/**
 * A dropdown's choices: one per line of typed text, or the items of a linked
 * list. For records, `field` picks which field is shown. Empty lines and
 * repeats are left out.
 */
export function dropdownChoices(options: unknown, field = ''): string[] {
  const raw = Array.isArray(options) ? toList(options) : toText(options).split('\n');
  const key = field.trim().toLowerCase();
  const out: string[] = [];
  for (const item of raw) {
    let text = item;
    if (isRecord(item)) {
      const hit = key ? Object.keys(item).find((k) => k.toLowerCase() === key) : undefined;
      text = hit ? item[hit] : (Object.values(item)[0] ?? '');
    }
    const choice = toText(text).trim();
    if (choice && !out.includes(choice)) out.push(choice);
  }
  return out;
}

/** A number setting that may be left empty: undefined when it is. */
function optionalNumber(v: unknown): number | undefined {
  if (v === '' || v === null || v === undefined) return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export interface NumberLimits {
  min?: number;
  max?: number;
  step: number;
}

/**
 * The smallest and biggest numbers and the step set on a Number Box or a
 * Slider. A slider always has both ends (0 and 100 unless set). Ends set the
 * wrong way round are swapped, and a step of 0 or less counts as 1.
 */
export function numberLimits(props: Record<string, unknown>, slider: boolean): NumberLimits {
  let min = optionalNumber(props.min);
  let max = optionalNumber(props.max);
  if (slider) {
    min ??= 0;
    max ??= 100;
  }
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
  const step = optionalNumber(props.step);
  return { min, max, step: step && step > 0 ? step : 1 };
}

/**
 * The number blocks read from a Number Box or Slider: kept between its
 * smallest and biggest numbers. A slider's also lands on a step, and starts at
 * its smallest number when no value is set. An empty Number Box stays empty.
 */
export function fitNumber(value: unknown, limits: NumberLimits, slider: boolean): number | '' {
  const empty = value === '' || value === null || value === undefined;
  if (empty && !slider) return '';
  let n = empty ? (limits.min ?? 0) : toNumber(value);
  if (slider) {
    const base = limits.min ?? 0;
    // toPrecision drops float noise such as 0.30000000000000004.
    n = Number((base + Math.round((n - base) / limits.step) * limits.step).toPrecision(12));
  }
  if (limits.max !== undefined) n = Math.min(limits.max, n);
  if (limits.min !== undefined) n = Math.max(limits.min, n);
  return n;
}

/**
 * The address a Link opens, or undefined when it can't open one. Web pages,
 * email (mailto:) and phone numbers (tel:) are allowed; an address without one,
 * such as `example.com`, gets `https://`. Anything else, such as `javascript:`,
 * is refused, so a link can't run code.
 */
export function linkHref(url: unknown): string | undefined {
  const text = toText(url).trim();
  if (!text) return undefined;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase();
  if (!scheme) return /\s/.test(text) ? undefined : `https://${text.replace(/^\/\//, '')}`;
  return ['http', 'https', 'mailto', 'tel'].includes(scheme) ? text : undefined;
}

/**
 * A date as a Date Picker keeps it: 2026-11-15, or 2026-11-15 14:30 when it
 * picks a time too (a date alone is then at 00:00, and a time is dropped
 * otherwise). “today” is the day the app runs. Empty when it isn't a date.
 */
export function pickerDate(value: unknown, withTime: boolean): string {
  const text = toText(value).trim();
  if (text.toLowerCase() === 'today') return writeDate({ ...now(false), hasTime: withTime });
  const d = parseDate(text);
  if (!d) return '';
  return writeDate(withTime ? { ...d, hasTime: true } : { ...d, hour: 0, minute: 0, second: 0, hasTime: false });
}

/** A Date Picker's settings: whether it picks a time, and its earliest and latest dates. */
export function dateLimits(props: Record<string, unknown>): { withTime: boolean; min: string; max: string } {
  const withTime = Boolean(props.withTime);
  let min = pickerDate(props.min, withTime);
  let max = pickerDate(props.max, withTime);
  if (min && max && min > max) [min, max] = [max, min];
  return { withTime, min, max };
}

/**
 * The date blocks read from a Date Picker, kept between its earliest and
 * latest dates. Dates written this way sort as text, so they compare as text.
 */
export function fitDate(value: unknown, limits: ReturnType<typeof dateLimits>): string {
  const date = pickerDate(value, limits.withTime);
  if (!date) return '';
  if (limits.min && date < limits.min) return limits.min;
  if (limits.max && date > limits.max) return limits.max;
  return date;
}

/** The browser's date input writes 2026-11-15T14:30 where blocks write 2026-11-15 14:30. */
export const dateInputValue = (date: string) => date.replace(' ', 'T');
