/**
 * @fbp/spec - Parameter panels
 *
 * A parameter panel is a form over a node's prop definitions: those of its
 * node definition, or for a subnet the ones derived from its `core:graphProp`
 * nodes (`derivePropDefinitions`). Two documents describe the form:
 *
 *   paramsSchema(defs)  the data: a JSON Schema with one property per
 *                       parameter (type, default, range, options)
 *   paramsLayout(defs)  the UI: sections (`group`) of rows (`row`) of fields
 *
 * `paramValues` reads the form's values from a node and `setParam` writes one
 * back, storing it only when it differs from the default.
 */

import { updateNodeAtPath } from './api';
import { isRef, plainValue, storedValue } from './refs';
import type { NodeLike } from './subnet';
import type { Graph, PropDef, Ref } from './types';

/** JSON Schema for the values of a parameter panel. */
export interface ParamsSchema {
  type: 'object';
  properties: Record<string, Record<string, any>>;
  required?: string[];
}

/** One section of a parameter panel. */
export interface ParamsSection {
  /** The parameters' `group`. Absent for parameters that have none. */
  title?: string;
  /** Rows top to bottom; each row lists the parameters laid out side by side. */
  rows: string[][];
}

/** UI schema of a parameter panel. */
export interface ParamsLayout {
  sections: ParamsSection[];
}

const JSON_TYPES: Record<string, string> = {
  number: 'number',
  float: 'number',
  integer: 'integer',
  int: 'integer',
  string: 'string',
  text: 'string',
  enum: 'string',
  boolean: 'boolean',
  bool: 'boolean',
  object: 'object',
  json: 'object',
  array: 'array'
};

/**
 * JSON Schema for a parameter panel's values. Each property carries its panel
 * hints under `x-ui` (`label`, `order`, `props.group`, `props.row`), the
 * annotation `json-schema-to-blocks` reads.
 */
export function paramsSchema(defs: readonly PropDef[]): ParamsSchema {
  const schema: ParamsSchema = { type: 'object', properties: {} };
  const required: string[] = [];
  for (const def of defs) {
    const property: Record<string, any> = {};
    const type = def.type === undefined ? undefined : JSON_TYPES[def.type];
    if (type !== undefined) property.type = type;
    if (def.label !== undefined) property.title = def.label;
    if (def.description !== undefined) property.description = def.description;
    if (def.default !== undefined) property.default = def.default;
    if (def.options !== undefined) property.enum = [...def.options];
    Object.assign(property, def.schema);

    const ui: Record<string, any> = {};
    if (def.label !== undefined) ui.label = def.label;
    if (def.order !== undefined) ui.order = def.order;
    const props: Record<string, any> = {};
    if (def.group !== undefined) props.group = def.group;
    if (def.row !== undefined) props.row = def.row;
    if (Object.keys(props).length > 0) ui.props = props;
    if (Object.keys(ui).length > 0) property['x-ui'] = { ...ui, ...(def.schema?.['x-ui'] as object) };

    schema.properties[def.name] = property;
    if (def.required) required.push(def.name);
  }
  if (required.length > 0) schema.required = required;
  return schema;
}

/**
 * UI schema for a parameter panel. Parameters are taken in `order` (then as
 * given); each `group` is a section, placed where its first parameter falls,
 * and parameters of one section sharing a `row` sit side by side.
 */
export function paramsLayout(defs: readonly PropDef[]): ParamsLayout {
  const ordered = defs
    .map((def, index) => ({ def, index }))
    .sort((a, b) => (a.def.order ?? Infinity) - (b.def.order ?? Infinity) || a.index - b.index)
    .map(({ def }) => def);

  const sections: ParamsSection[] = [];
  const rowAt = new Map<string, string[]>();
  for (const def of ordered) {
    let section = sections.find(s => s.title === def.group);
    if (!section) {
      section = def.group === undefined ? { rows: [] } : { title: def.group, rows: [] };
      sections.push(section);
    }
    const key = def.row === undefined ? undefined : JSON.stringify([def.group ?? null, def.row]);
    const row = key === undefined ? undefined : rowAt.get(key);
    if (row) {
      row.push(def.name);
    } else {
      const created = [def.name];
      section.rows.push(created);
      if (key !== undefined) rowAt.set(key, created);
    }
  }
  return { sections };
}

/**
 * The values a parameter panel shows for a node: the stored prop, else the
 * definition's default. With `resolve`, the values are what the node receives:
 * a reference is resolved and a `{ literal }` gives its content. Without it,
 * they are in stored form (a reference or `{ literal }` as stored), so a
 * value read here and passed back to `setParam` is stored unchanged.
 */
export function paramValues(
  node: Pick<NodeLike, 'props'>,
  defs: readonly PropDef[],
  resolve?: (ref: Ref) => any
): Record<string, any> {
  const values: Record<string, any> = {};
  for (const def of defs) {
    const stored = node.props?.find(p => p.name === def.name)?.value;
    const value = !resolve
      ? stored === undefined ? storedValue(def.default) : stored
      : stored === undefined ? def.default : isRef(stored) ? resolve(stored) : plainValue(stored);
    if (value !== undefined) values[def.name] = value;
  }
  return values;
}

/** Why a value does not fit a parameter, or null when it fits. References always fit. */
export function checkParam(def: PropDef, value: unknown): string | null {
  if (value === undefined || isRef(value)) return null;
  value = plainValue(value);
  const type = def.type === undefined ? undefined : JSON_TYPES[def.type];
  const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (type === 'integer' ? !Number.isInteger(value) : type !== undefined && actual !== type) {
    return `"${def.name}" must be ${type === 'integer' || type === 'object' || type === 'array' ? 'an' : 'a'} ${type}`;
  }
  if (def.options && !def.options.includes(value as string)) {
    return `"${def.name}" must be one of: ${def.options.join(', ')}`;
  }
  const { minimum, maximum, minLength, maxLength, pattern } = (def.schema ?? {}) as Record<string, any>;
  if (typeof value === 'number') {
    if (typeof minimum === 'number' && value < minimum) return `"${def.name}" must be at least ${minimum}`;
    if (typeof maximum === 'number' && value > maximum) return `"${def.name}" must be at most ${maximum}`;
  }
  if (typeof value === 'string') {
    if (typeof minLength === 'number' && value.length < minLength) {
      return `"${def.name}" must be at least ${minLength} characters`;
    }
    if (typeof maxLength === 'number' && value.length > maxLength) {
      return `"${def.name}" must be at most ${maxLength} characters`;
    }
    if (typeof pattern === 'string' && !new RegExp(pattern).test(value)) {
      return `"${def.name}" must match ${pattern}`;
    }
  }
  return null;
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))
      : v
  );
}

/**
 * Set one parameter of a node from its panel. The value is in stored form (a
 * reference, a `{ literal }`, or any other JSON). It is checked against the
 * definition, and stored only when it differs from the default, so a node
 * left at its defaults stores no props. `undefined` resets the parameter.
 */
export function setParam<G extends Graph>(graph: G, nodePath: string, def: PropDef, value: unknown): G {
  const problem = checkParam(def, value);
  if (problem) throw new Error(problem);
  const isDefault = value === undefined || canonical(value) === canonical(storedValue(def.default));
  return updateNodeAtPath(graph, nodePath, node => {
    const others = (node.props ?? []).filter(p => p.name !== def.name);
    const props = isDefault ? others : [...others, { name: def.name, value }];
    const next = { ...node, props };
    if (props.length === 0) delete next.props;
    return next;
  });
}

/**
 * What an input with no wire takes, in stored form: the node's prop of the same name, else the
 * definition's default for that name, else `undefined` (the input is absent). A wire always wins,
 * and a prop or default that is `null` or missing counts as not there.
 * The result resolves like any prop, so `{ ref }` and `{ literal }` apply.
 */
export function unwiredInput(node: NodeLike, port: string, defs: readonly PropDef[] = []): unknown {
  const stored = node.props?.find(prop => prop.name === port)?.value;
  if (plainValue(stored) != null) return stored;
  const fallback = defs.find(def => def.name === port)?.default;
  return fallback == null ? undefined : storedValue(fallback);
}
