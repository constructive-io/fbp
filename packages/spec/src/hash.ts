/**
 * Content hashes of a graph.
 *
 * A graph is a tree in the sense of `@fbp/tree` (children under `nodes`,
 * addressed by path), so its hashes and stored form come from there. What
 * this file adds is the canonical order of the lists the spec treats as sets:
 * props by name, edges by the port they arrive at (edges into one port keep
 * their order, which is the order of a multi-input), definitions by identity.
 */

import { type Backend, createHasher, createStorage as createTreeStorage, type Mounts, type Storage, type TreeNode } from '@fbp/tree';

import type { Edge, Graph, Node, NodeDefinition, PropValue } from './types';

const sorted = <T>(items: T[], key: (item: T) => string): T[] => {
  const keyed = items.map(item => [key(item), item] as const);
  return keyed.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, item]) => item);
};

const arrival = (edge: Edge) => JSON.stringify([edge.dst.node, edge.dst.port]);
const identity = (def: NodeDefinition) => JSON.stringify([def.context, def.category, def.name]);

/** The `@fbp/tree` hasher for graphs, for a store or storage that holds one. */
export const graphHasher = createHasher(content => {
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
 * unchanged by the order of nodes, props, definitions or object keys, and by
 * the order of edges that arrive at different ports.
 * Empty `props`, `edges` and `nodes` hash the same as absent ones.
 */
export const hashOf = (tree: Graph | Node): string => graphHasher.hashOf(tree);

/** Paths of the nodes that differ between two graphs, a changed child before its parent; `/` is the graph itself. */
export const changedPaths = (before: Graph, after: Graph): string[] => graphHasher.changedPaths(before, after);

/**
 * Storage for graphs: `@fbp/tree` storage that hashes with the graph rules
 * above. A loaded root always has its `nodes` and `edges` arrays.
 */
export function createStorage(target: Backend | Mounts): Storage {
  const storage = createTreeStorage(target, graphHasher);
  return {
    ...storage,
    async load<T extends TreeNode>(ref: string) {
      const graph = (await storage.load(ref)) as Partial<Graph> | undefined;
      return graph && ({ ...graph, nodes: graph.nodes ?? [], edges: graph.edges ?? [] } as TreeNode as T);
    },
  };
}
