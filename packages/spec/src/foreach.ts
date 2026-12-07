/**
 * @fbp/spec - core:forEach
 *
 * A `core:forEach` is a subnet that runs once per item of its `items` input,
 * in order, and gives each output as a list with one value per item.
 *
 * Inside it, per item:
 *
 *   graphInput named item | index | total | key | seed   -> the iteration value
 *   any other graphInput                                 -> the wire from outside, the same for every item
 *   graphProp                                            -> the item's field of that name, else
 *                                                           item.attributes[name], else the value set on
 *                                                           the forEach node, else the default
 *
 * So a list of points with attributes drives a subnet's promoted parameters:
 * a copy stamp is a forEach over points.
 */

import { FOR_EACH, GRAPH_INPUT, GRAPH_OUTPUT, GRAPH_PROP } from './definitions';
import type { NodeLike } from './subnet';
import { boundaryName, FOR_EACH_ITEMS, FOR_EACH_PROPS } from './subnet';
import type { Node, PropDef } from './types';

/** Thrown for an item a `core:forEach` cannot run on; the message names the item and what is wrong. */
export class ForEachItemError extends Error {
  constructor(public readonly node: string, public readonly index: number, problem: string) {
    super(`core:forEach "${node}": item ${index}: ${problem}`);
    this.name = 'ForEachItemError';
  }
}

export function isForEach(node: Pick<NodeLike, 'type'>): boolean {
  return node.type === FOR_EACH;
}

/** True for a prop name a `core:forEach` keeps for itself, which its graph may not promote. */
export function isForEachProp(name: string): boolean {
  return FOR_EACH_PROPS.some(prop => prop.name === name);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function at(value: unknown, path: string): unknown {
  let current = value;
  for (const part of path.split('.')) {
    if (!isRecord(current) && !Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function mix32(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

/**
 * The seed of one item: an unsigned 32-bit hash of the authored seed and the
 * item's position. The same seed and position always give the same value, in
 * every host, so seeded variation does not depend on where a graph runs.
 */
export function itemSeed(seed: number, index: number): number {
  if (!Number.isSafeInteger(seed)) throw new Error(`core:forEach: seed must be a safe integer (received ${String(seed)})`);
  const stride = 0x9e3779b1;
  const high = Math.floor(seed / 0x100000000) >>> 0;
  const key = (seed >>> 0) ^ Math.imul(high, stride);
  return mix32(key + Math.imul(index, stride));
}

/** The stable key of one item: the value at `keyPath` when one is set, else its position. */
export function itemKey(item: unknown, index: number, keyPath?: string): string {
  if (!keyPath) return String(index);
  const value = at(item, keyPath);
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`has no string or number at key path "${keyPath}"`);
  }
  return String(value);
}

/**
 * The value an item gives a promoted parameter, or `undefined` when it gives
 * none: the path `bind` names for it, else the item's field of that name, else
 * the field of that name in the item's `attributes`.
 */
export function itemParam(item: unknown, name: string, bind?: Record<string, string>): unknown {
  const path = bind?.[name];
  if (path !== undefined) return at(item, path);
  if (!isRecord(item)) return undefined;
  if (item[name] !== undefined) return item[name];
  return isRecord(item.attributes) ? item.attributes[name] : undefined;
}

const SCALARS: Record<string, string> = { number: 'number', string: 'string', boolean: 'boolean' };

/**
 * The values of a forEach's promoted parameters for one item: what the item
 * gives, over what is set on the node (`set`), over the default (left unset
 * here, so the graphProp supplies it). Throws a message naming the parameter
 * when a required one has no value or a scalar one has the wrong type.
 */
export function itemParams(
  item: unknown, definitions: readonly PropDef[], set: Record<string, unknown> = {}, bind?: Record<string, string>
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const definition of definitions) {
    if (isForEachProp(definition.name)) continue;
    const value = itemParam(item, definition.name, bind) ?? set[definition.name];
    if (value === undefined) {
      if (definition.required && definition.default === undefined) {
        throw new Error(`parameter "${definition.name}" is required and has no value`);
      }
      continue;
    }
    const expected = definition.type === undefined ? undefined : SCALARS[definition.type];
    if (expected && (typeof value !== expected || (expected === 'number' && !Number.isFinite(value as number)))) {
      throw new Error(`parameter "${definition.name}" must be a ${definition.type} (received ${JSON.stringify(value)})`);
    }
    values[definition.name] = value;
  }
  return values;
}

/**
 * What is wrong with the boundary nodes of a forEach, if anything: a parameter
 * named like one of its own props, or an input named `items`, the list it
 * runs over.
 */
export function forEachProblem(node: NodeLike): string | undefined {
  const children = node.nodes ?? [];
  const clash = children.find(child => child.type === GRAPH_PROP && isForEachProp(boundaryName(child)));
  if (clash) return `core:forEach "${node.name}" promotes a parameter named like its own prop (seed, key, bind): "${clash.name}"`;
  const items = children.find(child => child.type === GRAPH_INPUT && boundaryName(child) === FOR_EACH_ITEMS);
  if (items) return `core:forEach "${node.name}" has an input named like its own list (${FOR_EACH_ITEMS}): "${items.name}"`;
  return undefined;
}

/**
 * A new forEach that hands each item straight back, ready to be dived into and
 * filled in. Its two nodes sit where the editor's auto layout puts an input and
 * an output, so both show at 100% zoom on a narrow canvas.
 */
export function emptyForEach(name: string): Node {
  return {
    name,
    type: FOR_EACH,
    nodes: [
      { name: 'item', type: GRAPH_INPUT, meta: { x: 50, y: 50 }, props: [{ name: 'portName', value: 'item' }] },
      { name: 'result', type: GRAPH_OUTPUT, meta: { x: 350, y: 50 }, props: [{ name: 'portName', value: 'result' }] }
    ],
    edges: [{ src: { node: 'item', port: 'value' }, dst: { node: 'result', port: 'value' } }]
  };
}


