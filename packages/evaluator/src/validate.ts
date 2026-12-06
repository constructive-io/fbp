import {
  boundaryName, checkTypes, FOR_EACH, forEachProblem, definitionKey, derivePorts, derivePropDefinitions, GRAPH_INPUT, hoistDefinitions, isBoundaryType,
  isNodeType, isForEachProp, isSubnetType, plainValue, typeKey, unwiredInput
} from '@fbp/spec';
import type { Edge, Graph, Node, NodeDefinition } from '@fbp/spec';

import { findCycle, formatCycle } from './cycles';
import { cycleScope, refEdges, wiringOf } from './evaluate';
import type { NodeDefinitionWithImpl } from './types';

/**
 * Codes emitted by {@link validateGraph}. Kept in lock-step with the SQL
 * `validate_function_graph` definition-aware checks so the editor pre-flight and
 * the database gate agree on what "invalid" means.
 */
export type GraphValidationErrorCode =
  | 'MISSING_REQUIRED_INPUT'
  | 'MISSING_REQUIRED_PROP'
  | 'CYCLE_DETECTED'
  | 'INVALID_TYPE'
  | 'UNKNOWN_TYPE'
  | 'DUPLICATE_DEFINITION'
  | 'INVALID_DEFINITION'
  | 'INVALID_FOR_EACH';

export interface GraphValidationError {
  code: GraphValidationErrorCode;
  /** The offending node's name (qualified with the subnet/asset path). Absent for a problem with a definition itself. */
  node?: string;
  /** For a type or definition problem: the definition concerned, as `context:category:name`. */
  definition?: string;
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
   * The host's node definitions. They join the graph's own root `definitions`
   * table; a node type found in neither is an error.
   */
  definitions?: NodeDefinitionWithImpl[];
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
  const value = plainValue(node.props?.find(pr => pr.name === propName)?.value);
  return value !== undefined && value !== null;
}

/**
 * Statically validate a flow graph before publish/execution.
 *
 * Heuristic (intentionally not a proof — see the caveats below) that mirrors the
 * SQL `validate_function_graph` definition-aware pass:
 *
 *  - Every node type must be `category:name` (`INVALID_TYPE`) and name a
 *    structural type or a definition known in the node's effective context
 *    (`UNKNOWN_TYPE`); a definition identity may be used once
 *    (`DUPLICATE_DEFINITION`, `INVALID_DEFINITION`). The evaluator refuses to
 *    run a graph that fails these.
 *  - For every non-boundary node, each **declared**
 *    input port that is required (`optional !== true`) and non-`multi` must have
 *    at least one incoming edge, else `MISSING_REQUIRED_INPUT`.
 *  - Each definition prop that is `required` and has no `default` must be
 *    supplied by a node instance prop value, else `MISSING_REQUIRED_PROP`.
 *  - Inline `core:subnet` and `core:forEach` nodes are checked against their declared interface inputs
 *    and recursed into.
 *  - Digital-asset definitions (definitions carrying an internal `graph`) are
 *    recursed into.
 *  - Each graph level (top level, inline subnet, asset graph) must be acyclic,
 *    else `CYCLE_DETECTED` with the ordered cycle path, like the SQL validator.
 *    A digital asset whose graph uses itself, directly or through other assets,
 *    is also a `CYCLE_DETECTED`.
 *
 * Deliberately NOT flagged (kept consistent with the evaluator + SQL):
 *  - `core:graphInput` / `core:graphProp` boundaries — supplied at runtime.
 *  - `multi` inputs — zero-or-more, never required.
 *  - Dynamic/undeclared input ports — the evaluator accepts them, so requiredness
 *    is only enforced for declared ports.
 *
 * @returns the list of validation errors; an empty array means the graph is
 *   statically valid. Never throws.
 */
export function validateGraph(graph: Graph, options: ValidateGraphOptions = {}): GraphValidationError[] {
  const errors: GraphValidationError[] = [];

  // Types first: every node type is `category:name` and names a known definition, with one definition per identity.
  for (const issue of checkTypes(graph, { definitions: options.definitions })) {
    errors.push({ ...issue, node: issue.node?.replace(/^\//, '') });
  }

  const defMap = new Map<string, NodeDefinition>();
  const registerDefs = (defs?: NodeDefinition[]) => {
    for (const def of defs ?? []) {
      // A stored definition with no graph only describes a node; one that can run keeps its place.
      if (def.graph || !defMap.has(definitionKey(def))) defMap.set(definitionKey(def), def);
    }
  };
  const tableOf = (definitions?: NodeDefinition[]): NodeDefinition[] => {
    try {
      return hoistDefinitions({ nodes: [], edges: [], definitions: definitions ?? [] }).definitions ?? [];
    } catch {
      return definitions ?? [];
    }
  };
  registerDefs(tableOf(options.definitions as NodeDefinition[] | undefined));
  registerDefs(tableOf(graph.definitions));

  const qualify = (pathPrefix: string, name: string) => (pathPrefix ? `${pathPrefix}/${name}` : name);

  // Digital assets currently being visited, outermost first, so an asset that
  // contains itself is reported instead of recursed into forever.
  const assetStack: { key: string; node: string }[] = [];

  const visit = (g: Graph, pathPrefix: string, scope: string[] = []): void => {
    const graphContext = g.context || '';
    const connected = connectedPorts(g.edges ?? []);

    const cycle = findCycle(...cycleScope(g.nodes ?? [], [
      ...(g.edges ?? []),
      ...refEdges(g.nodes ?? [], scope, wiringOf(g.edges ?? [], graphContext, defMap))
    ], g !== graph));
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
      if (isBoundaryType(node.type)) continue;

      const qualifiedName = qualify(pathPrefix, node.name);
      const nodeConnected = connected.get(node.name) ?? new Set<string>();

      // Inline subnet: validate against its declared interface, then recurse.
      if (isSubnetType(node.type)) {
        const children = node.nodes ?? [];
        const defaulted = new Set(
          children
            .filter(n => n.type === GRAPH_INPUT && nodeHasProp(n, 'default'))
            .map(boundaryName)
        );
        for (const port of derivePorts(node).inputs) {
          if (port.optional === true || port.multi === true || defaulted.has(port.name)) continue;
          if (!nodeConnected.has(port.name) && plainValue(unwiredInput(node, port.name)) == null) {
            errors.push({
              code: 'MISSING_REQUIRED_INPUT',
              node: qualifiedName,
              port: port.name,
              message: `Required input "${port.name}" of subnet "${qualifiedName}" is not connected or set`,
            });
          }
        }
        for (const prop of derivePropDefinitions(node)) {
          if (prop.required !== true || prop.default !== undefined) continue;
          // A forEach parameter may be supplied by each item instead, which only a run can tell.
          if (node.type === FOR_EACH && !isForEachProp(prop.name)) continue;
          if (!nodeHasProp(node, prop.name)) {
            errors.push({
              code: 'MISSING_REQUIRED_PROP',
              node: qualifiedName,
              prop: prop.name,
              message: `Required prop "${prop.name}" of subnet "${qualifiedName}" is not set`,
            });
          }
        }
        const problem = node.type === FOR_EACH ? forEachProblem(node) : undefined;
        if (problem) errors.push({ code: 'INVALID_FOR_EACH', node: qualifiedName, message: problem });
        visit(
          { name: `${node.name}_subnet`, context: node.context || graphContext || undefined, nodes: children, edges: node.edges ?? [] },
          qualifiedName,
          [...scope, node.name]
        );
        continue;
      }

      const nodeContext = node.context || graphContext;
      if (!isNodeType(node.type)) continue;
      const key = typeKey(nodeContext, node.type);
      const definition = defMap.get(key);

      // Already reported as UNKNOWN_TYPE.
      if (!definition) continue;

      for (const port of definition.inputs ?? []) {
        if (port.optional === true || port.multi === true) continue;
        if (!nodeConnected.has(port.name) && plainValue(unwiredInput(node, port.name, definition.props)) == null) {
          errors.push({
            code: 'MISSING_REQUIRED_INPUT',
            node: qualifiedName,
            port: port.name,
            message: `Required input "${port.name}" of node "${qualifiedName}" (${node.type}) is not connected or set`,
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
        visit({ ...definition.graph, context: definition.graph.context || definition.context }, qualifiedName);
        assetStack.pop();
      }
    }
  };

  visit(graph, '');
  return errors;
}
