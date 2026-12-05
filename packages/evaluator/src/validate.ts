import { derivePorts, derivePropDefinitions } from '@fbp/spec';
import type { Edge, Graph, Node, NodeDefinition } from '@fbp/types';

import { findCycle, formatCycle } from './cycles';
import { refEdges } from './evaluate';
import type { NodeDefinitionWithImpl } from './types';

/**
 * Boundary node types. These are satisfied by the runtime (graphInput/graphProp
 * receive values from the execution payload; graphOutput is a pass-through), so
 * they are never checked for required inputs/props.
 */
const BOUNDARY_TYPES = new Set(['graphInput', 'graphOutput', 'graphProp']);

/**
 * Codes emitted by {@link validateGraph}. Kept in lock-step with the SQL
 * `validate_function_graph` definition-aware checks so the editor pre-flight and
 * the database gate agree on what "invalid" means.
 */
export type GraphValidationErrorCode =
  | 'MISSING_REQUIRED_INPUT'
  | 'MISSING_REQUIRED_PROP'
  | 'CYCLE_DETECTED';

export interface GraphValidationError {
  code: GraphValidationErrorCode;
  /** The offending node's name (qualified with the subnet/asset path). */
  node: string;
  /** For MISSING_REQUIRED_INPUT: the unconnected required input port. */
  port?: string;
  /** For MISSING_REQUIRED_PROP: the unsupplied required prop. */
  prop?: string;
  /**
   * For CYCLE_DETECTED: the cycle in data-flow order, starting and ending on
   * the same node (qualified like `node`), e.g. `['a', 'b', 'a']`. For a
   * digital asset that contains itself, the asset path down to the repeat.
   */
  path?: string[];
  message: string;
}

export interface ValidateGraphOptions {
  /**
   * Node definitions available for resolution. These are merged with any
   * definitions embedded on the graph (`graph.definitions`) and on nested
   * digital-asset definitions.
   */
  definitions?: NodeDefinitionWithImpl[];
}

function defKey(context: string, category: string, name: string): string {
  return `${context}:${category}:${name}`;
}

/**
 * Parse a node type (e.g., 'math:add' or 'const/string') into [category, name].
 * Mirrors the evaluator's resolution so pre-flight and evaluation stay aligned.
 */
function parseTaskIdentifier(type: string): [string, string] {
  const colonIdx = type.indexOf(':');
  if (colonIdx !== -1) return [type.slice(0, colonIdx), type.slice(colonIdx + 1)];
  const slashIdx = type.indexOf('/');
  if (slashIdx !== -1) return [type.slice(0, slashIdx), type.slice(slashIdx + 1)];
  return ['core', type];
}

/** Build "dst node -> dst port -> has at least one incoming edge". */
function connectedPorts(edges: Edge[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const edge of edges) {
    let ports = map.get(edge.dst.node);
    if (!ports) {
      ports = new Set();
      map.set(edge.dst.node, ports);
    }
    ports.add(edge.dst.port);
  }
  return map;
}

function nodeHasProp(node: Node, propName: string): boolean {
  const p = node.props?.find(pr => pr.name === propName);
  return p !== undefined && p.value !== undefined && p.value !== null;
}

/**
 * Statically validate a flow graph before publish/execution.
 *
 * Heuristic (intentionally not a proof — see the caveats below) that mirrors the
 * SQL `validate_function_graph` definition-aware pass:
 *
 *  - For every non-boundary node whose definition resolves, each **declared**
 *    input port that is required (`optional !== true`) and non-`multi` must have
 *    at least one incoming edge, else `MISSING_REQUIRED_INPUT`.
 *  - Each definition prop that is `required` and has no `default` must be
 *    supplied by a node instance prop value, else `MISSING_REQUIRED_PROP`.
 *  - Inline `subnet` nodes are checked against their declared interface inputs
 *    and recursed into.
 *  - Digital-asset definitions (definitions carrying an internal `graph`) are
 *    recursed into.
 *  - Each graph level (top level, inline subnet, asset graph) must be acyclic,
 *    else `CYCLE_DETECTED` with the ordered cycle path, like the SQL validator.
 *    A digital asset whose graph uses itself, directly or through other assets,
 *    is also a `CYCLE_DETECTED`.
 *
 * Deliberately NOT flagged (kept consistent with the evaluator + SQL):
 *  - `graphInput` / `graphProp` boundaries — supplied at runtime.
 *  - `multi` inputs — zero-or-more, never required.
 *  - Dynamic/undeclared input ports — the evaluator accepts them, so requiredness
 *    is only enforced for declared ports.
 *  - Nodes with no resolvable definition — treated as opaque (may be a runtime
 *    handler), exactly as the SQL validator and evaluator do.
 *
 * @returns the list of validation errors; an empty array means the graph is
 *   statically valid. Never throws.
 */
export function validateGraph(graph: Graph, options: ValidateGraphOptions = {}): GraphValidationError[] {
  const errors: GraphValidationError[] = [];

  const defMap = new Map<string, NodeDefinition>();
  const registerDefs = (defs?: NodeDefinition[]) => {
    if (!defs) return;
    for (const def of defs) {
      const category = def.category ?? 'core';
      defMap.set(defKey(def.context, category, def.name), def);
    }
  };
  registerDefs(options.definitions as NodeDefinition[] | undefined);

  const qualify = (pathPrefix: string, name: string) => (pathPrefix ? `${pathPrefix}/${name}` : name);

  // Digital assets currently being visited, outermost first, so an asset that
  // contains itself is reported instead of recursed into forever.
  const assetStack: { key: string; node: string }[] = [];

  const visit = (g: Graph, pathPrefix: string, scope: string[] = []): void => {
    // Definitions can be embedded per-graph (digital assets carry their own).
    registerDefs(g.definitions);

    const graphContext = g.context || '';
    const connected = connectedPorts(g.edges ?? []);

    const cycle = findCycle((g.nodes ?? []).map(n => n.name), [...(g.edges ?? []), ...refEdges(g.nodes ?? [], scope)]);
    if (cycle) {
      const path = cycle.map(name => qualify(pathPrefix, name));
      errors.push({
        code: 'CYCLE_DETECTED',
        node: path[0],
        path,
        message: `Graph contains a cycle: ${formatCycle(path)}`,
      });
    }

    for (const node of g.nodes ?? []) {
      if (BOUNDARY_TYPES.has(node.type)) continue;

      const qualifiedName = qualify(pathPrefix, node.name);
      const nodeConnected = connected.get(node.name) ?? new Set<string>();

      // Inline subnet: validate against its declared interface, then recurse.
      if (node.type === 'subnet' && node.nodes) {
        const defaulted = new Set(
          node.nodes
            .filter(n => n.type === 'graphInput' && nodeHasProp(n, 'default'))
            .map(n => (n.props.find(p => p.name === 'portName')?.value as string) ?? n.name)
        );
        for (const port of node.inputs ?? derivePorts(node).inputs) {
          if (port.optional === true || port.multi === true || defaulted.has(port.name)) continue;
          if (!nodeConnected.has(port.name)) {
            errors.push({
              code: 'MISSING_REQUIRED_INPUT',
              node: qualifiedName,
              port: port.name,
              message: `Required input "${port.name}" of subnet "${qualifiedName}" is not connected`,
            });
          }
        }
        for (const prop of derivePropDefinitions(node)) {
          if (prop.required !== true || prop.default !== undefined) continue;
          if (!nodeHasProp(node, prop.name)) {
            errors.push({
              code: 'MISSING_REQUIRED_PROP',
              node: qualifiedName,
              prop: prop.name,
              message: `Required prop "${prop.name}" of subnet "${qualifiedName}" is not set`,
            });
          }
        }
        visit(
          { name: `${node.name}_subnet`, context: node.context || graphContext || undefined, nodes: node.nodes, edges: node.edges ?? [] },
          qualifiedName,
          [...scope, node.name]
        );
        continue;
      }

      const nodeContext = node.context || graphContext;
      const [category, name] = parseTaskIdentifier(node.type);
      const key = defKey(nodeContext, category, name);
      const definition = defMap.get(key);

      // Unknown definition: opaque node (possibly a runtime handler). Skip —
      // matches the SQL validator + evaluator, which do not require a definition.
      if (!definition) continue;

      for (const port of definition.inputs ?? []) {
        if (port.optional === true || port.multi === true) continue;
        if (!nodeConnected.has(port.name)) {
          errors.push({
            code: 'MISSING_REQUIRED_INPUT',
            node: qualifiedName,
            port: port.name,
            message: `Required input "${port.name}" of node "${qualifiedName}" (${node.type}) is not connected`,
          });
        }
      }

      for (const prop of definition.props ?? []) {
        if (prop.required !== true) continue;
        if (prop.default !== undefined) continue;
        if (!nodeHasProp(node, prop.name)) {
          errors.push({
            code: 'MISSING_REQUIRED_PROP',
            node: qualifiedName,
            prop: prop.name,
            message: `Required prop "${prop.name}" of node "${qualifiedName}" (${node.type}) is not set`,
          });
        }
      }

      // Digital asset: recurse into the definition's internal graph.
      if (definition.graph) {
        const repeat = assetStack.findIndex(entry => entry.key === key);
        if (repeat !== -1) {
          const path = [...assetStack.slice(repeat).map(entry => entry.node), qualifiedName];
          errors.push({
            code: 'CYCLE_DETECTED',
            node: qualifiedName,
            path,
            message: `Digital asset "${node.type}" contains itself: ${formatCycle(path)}`,
          });
          continue;
        }
        assetStack.push({ key, node: qualifiedName });
        visit(definition.graph, qualifiedName);
        assetStack.pop();
      }
    }
  };

  visit(graph, '');
  return errors;
}
