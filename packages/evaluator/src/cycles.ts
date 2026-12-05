import type { Edge } from '@fbp/types';

/**
 * Find a dependency cycle among the named nodes, the way pgpm's dependency
 * resolver does: walk upstream depth-first, keeping the nodes still being
 * resolved on a stack. Reaching a node that is already on the stack means the
 * graph loops back on itself.
 *
 * Nodes are visited in the order given and their upstream sources in edge
 * order, so the reported cycle is stable for a given graph. Edges to or from
 * nodes not in `nodeNames` are ignored (they are dangling, not cyclic).
 *
 * @returns the cycle as an ordered path that starts and ends on the same node
 *   (`['a', 'b', 'a']` for a -> b -> a, `['a', 'a']` for a self-loop), or
 *   `null` when the graph is acyclic.
 */
export function findCycle(nodeNames: string[], edges: Edge[]): string[] | null {
  const known = new Set(nodeNames);
  const upstream = new Map<string, string[]>();
  for (const edge of edges) {
    const src = edge.src?.node;
    const dst = edge.dst?.node;
    if (!known.has(src) || !known.has(dst)) continue;
    let sources = upstream.get(dst);
    if (!sources) {
      sources = [];
      upstream.set(dst, sources);
    }
    sources.push(src);
  }

  const resolved = new Set<string>();
  const stack: string[] = [];
  const onStack = new Set<string>();

  const visit = (name: string): string[] | null => {
    if (resolved.has(name)) return null;
    if (onStack.has(name)) {
      return [...stack.slice(stack.indexOf(name)), name].reverse();
    }
    stack.push(name);
    onStack.add(name);
    for (const src of upstream.get(name) ?? []) {
      const cycle = visit(src);
      if (cycle) return cycle;
    }
    stack.pop();
    onStack.delete(name);
    resolved.add(name);
    return null;
  };

  for (const name of nodeNames) {
    const cycle = visit(name);
    if (cycle) return cycle;
  }
  return null;
}

/** Format a cycle path for error messages: `a -> b -> a`. */
export function formatCycle(path: string[]): string {
  return path.join(' -> ');
}
