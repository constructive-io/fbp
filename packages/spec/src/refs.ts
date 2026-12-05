/**
 * @fbp/spec - References
 *
 * A prop takes its value from another node when the value is `{ ref: '<path>' }`.
 * The path is absolute ('/pricing/prop_rate') or relative to the scope of the
 * node that holds the prop ('./prop_rate' is a sibling, '../prop_rate' is one
 * scope up). A '.prop' suffix names one prop of the target ('/camera.focus').
 *
 * A value of `{ literal: <json> }` is that JSON, verbatim: it is never read as
 * a reference or unwrapped a second time. It is how a value that is itself
 * shaped like `{ ref }` or `{ literal }` is stored.
 */

import { joinPath, parsePath } from './path';
import type { Graph, Literal, Node, Ref } from './types';

/** A reference split into the node it points at and, optionally, one of its props. */
export interface RefTarget {
  /** Path of the target node. */
  path: string;
  /** Prop of the target node, when the reference names one. */
  prop?: string;
}

/** A reference found in a graph. */
export interface RefSite {
  /** Path of the node holding the reference. */
  node: string;
  /** Name of the prop holding the reference. */
  prop: string;
  /** The reference as stored. */
  ref: string;
  /** Absolute path of the node it points at, with the prop it names, if any. */
  target: RefTarget;
}

export function isRef(value: unknown): value is Ref {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Ref).ref === 'string' &&
    Object.keys(value).length === 1
  );
}

export function isLiteral(value: unknown): value is Literal {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'literal' in value &&
    Object.keys(value).length === 1
  );
}

/** The JSON a stored value stands for, when it is not a reference: a `{ literal }` gives its content. */
export function plainValue(value: unknown): any {
  return isLiteral(value) ? value.literal : value;
}

/** The stored form of a JSON value: wrapped in `{ literal }` when it would otherwise read as a reference or a literal. */
export function storedValue(value: unknown): any {
  return isRef(value) || isLiteral(value) ? { literal: value } : value;
}

/** Split a reference into its node path and optional '.prop' suffix. */
export function parseRef(ref: string): RefTarget {
  const slash = ref.lastIndexOf('/');
  const last = ref.slice(slash + 1);
  const dot = last === '.' || last === '..' ? -1 : last.lastIndexOf('.');
  if (dot <= 0) return { path: ref };
  return { path: ref.slice(0, slash + 1) + last.slice(0, dot), prop: last.slice(dot + 1) };
}

/**
 * Resolve a reference held by a node in `scopePath` to the absolute path of
 * the node it points at.
 */
export function resolveRef(scopePath: string, ref: string): RefTarget {
  const { path, prop } = parseRef(ref);
  const segments = path.startsWith('/') ? [] : parsePath(scopePath);
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (segments.length === 0) {
        throw new Error(`Reference "${ref}" in scope "${scopePath}" points above the root`);
      }
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  const target: RefTarget = { path: joinPath(segments) };
  if (prop !== undefined) target.prop = prop;
  return target;
}

/**
 * Write the reference a node in `scopePath` uses to point at `target`,
 * relative to that scope, so it survives the scope being moved or renamed.
 */
export function relativeRef(scopePath: string, target: string | RefTarget): Ref {
  const { path, prop } = typeof target === 'string' ? { path: target, prop: undefined } : target;
  const from = parsePath(scopePath);
  const to = parsePath(path);
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  const up = from.length - common;
  const head = up === 0 ? './' : '../'.repeat(up);
  return { ref: head + to.slice(common).join('/') + (prop === undefined ? '' : `.${prop}`) };
}

/** List every reference in a graph, in document order. */
export function findRefs(graph: Graph): RefSite[] {
  const sites: RefSite[] = [];
  const visit = (nodes: Node[], scope: string[]) => {
    for (const node of nodes) {
      for (const prop of node.props ?? []) {
        if (!isRef(prop.value)) continue;
        sites.push({
          node: joinPath([...scope, node.name]),
          prop: prop.name,
          ref: prop.value.ref,
          target: resolveRef(joinPath(scope), prop.value.ref)
        });
      }
      if (node.nodes) visit(node.nodes, [...scope, node.name]);
    }
  };
  visit(graph.nodes, []);
  return sites;
}

/**
 * Rewrite references for nodes about to change path. `mapPath` gives the new
 * absolute path of a node; references keep their absolute or relative form.
 * Call it before the structural change, on the graph the paths still describe.
 */
export function rewriteRefs<G extends Graph>(graph: G, mapPath: (path: string) => string): G {
  const visit = (nodes: Node[], scope: string[]): Node[] => {
    const scopePath = joinPath(scope);
    return nodes.map(node => {
      const holder = [...scope, node.name];
      const newScopePath = joinPath(parsePath(mapPath(joinPath(holder))).slice(0, -1));
      let changed = false;
      const props = node.props?.map(prop => {
        if (!isRef(prop.value)) return prop;
        const target = resolveRef(scopePath, prop.value.ref);
        const moved: RefTarget = { ...target, path: mapPath(target.path) };
        const next = prop.value.ref.startsWith('/')
          ? { ref: moved.path + (moved.prop === undefined ? '' : `.${moved.prop}`) }
          : relativeRef(newScopePath, moved);
        if (next.ref === prop.value.ref) return prop;
        changed = true;
        return { ...prop, value: next };
      });
      const children = node.nodes ? visit(node.nodes, holder) : undefined;
      const childrenChanged = children !== undefined && children.some((c, i) => c !== node.nodes[i]);
      if (!changed && !childrenChanged) return node;
      return {
        ...node,
        ...(changed ? { props } : {}),
        ...(childrenChanged ? { nodes: children } : {})
      };
    });
  };
  const nodes = visit(graph.nodes, []);
  return nodes.some((n, i) => n !== graph.nodes[i]) ? { ...graph, nodes } : graph;
}

/** A `mapPath` for `rewriteRefs` that moves `from` (and everything under it) to `to`. */
export function movedPath(from: string, to: string): (path: string) => string {
  return path => (path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);
}
