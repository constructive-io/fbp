/**
 * Content hashes of a graph.
 *
 * A graph is a tree in the sense of `@fbp/tree` (children under `nodes`,
 * addressed by path), so its hashes and stored form come from there. What
 * this file adds is the canonical order of the lists the spec treats as sets:
 * props by name, edges by where they arrive, definitions by identity.
 */

import { type Backend, createHasher, createStorage as createTreeStorage, type Mounts, type Storage } from '@fbp/tree';

import type { Edge, Graph, Node, NodeDefinition, PropValue } from './types';

const sorted = <T>(items: T[], key: (item: T) => string): T[] => {
  const keyed = items.map(item => [key(item), item] as const);
  return keyed.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, item]) => item);
};

const arrival = (edge: Edge) => JSON.stringify([edge.dst.node, edge.dst.port, edge.src.node, edge.src.port]);
const identity = (def: NodeDefinition) => JSON.stringify([def.context, def.category, def.name]);

const hasher = createHasher(content => {
  const { props, edges, definitions, ...rest } = content as Partial<Graph & Node>;
  return {
    ...rest,
    ...(props?.length ? { props: sorted<PropValue>(props, prop => prop.name) } : {}),
    ...(edges?.length ? { edges: sorted(edges, arrival) } : {}),
    ...(definitions?.length ? { definitions: sorted(definitions, identity) } : {}),
  };
});

/**
 * The content hash of a graph or node: it covers everything under it, and is
 * unchanged by the order of nodes, props, edges, definitions or object keys.
 * Empty `props`, `edges` and `nodes` hash the same as absent ones.
 */
export const hashOf = (tree: Graph | Node): string => hasher.hashOf(tree);

/** Paths of the nodes that differ between two graphs, a changed child before its parent; `/` is the graph itself. */
export const changedPaths = (before: Graph, after: Graph): string[] => hasher.changedPaths(before, after);

/** Storage for graphs: `@fbp/tree` storage that hashes with the graph rules above. */
export const createStorage = (target: Backend | Mounts): Storage => createTreeStorage(target, hasher);
