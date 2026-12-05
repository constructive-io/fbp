/**
 * @fbp/spec - Subnets and promoted parameters
 *
 * A subnet is a node with child nodes. Its ports and parameters are never
 * stored on it: they are derived from the boundary nodes inside it.
 *
 *   graphInput  { portName, dataType, ... }   -> an input port
 *   graphOutput { portName, dataType, ... }   -> an output port
 *   graphProp   { propName, dataType, default, options, schema,
 *                 label, description, group, order, row, required }
 *                                             -> a promoted parameter
 *
 * An inner node takes a promoted parameter by reference to the graphProp
 * ({ ref: './prop_rate' }). The value set from outside is an ordinary prop on
 * the subnet node named by `propName`, stored only when it differs from the
 * default. A subnet nested in another promotes again, one level at a time.
 */

import { getNode, getNodes, insertNode, updateNodeAtPath } from './api';
import { getParentPath, isRootPath, joinPath, parsePath } from './path';
import { findRefs, isRef, movedPath, relativeRef, resolveRef, rewriteRefs } from './refs';
import type { Edge, Graph, Node, NodeDefinition, PortDef, PropDef, PropValue } from './types';

export const SUBNET = 'subnet';
export const GRAPH_INPUT = 'graphInput';
export const GRAPH_OUTPUT = 'graphOutput';
export const GRAPH_PROP = 'graphProp';

/** The least a node needs for its interface to be read; `Node` of both `@fbp/spec` and `@fbp/types` fits. */
export interface NodeLike {
  name: string;
  type: string;
  props?: { name: string; value?: any }[];
  nodes?: NodeLike[];
}

/** A graph, a subnet node, or a digital asset's graph: anything holding boundary nodes. */
export interface ScopeLike {
  nodes?: NodeLike[];
}

/** The interface of a scope, derived from its boundary nodes. */
export interface SubnetInterface {
  inputs: PortDef[];
  outputs: PortDef[];
  props: PropDef[];
}

const PORT_FIELDS = ['schema', 'multi', 'optional', 'description'] as const;
const PROP_FIELDS = [
  'schema', 'default', 'description', 'label', 'group', 'order', 'row', 'required', 'options'
] as const;

function propsOf(node: NodeLike): Record<string, any> {
  const values: Record<string, any> = {};
  for (const prop of node.props ?? []) values[prop.name] = prop.value;
  return values;
}

/** Boundary nodes of one type, ordered by their `order` prop, then by position. */
function boundaries(scope: ScopeLike, type: string): { node: NodeLike; props: Record<string, any> }[] {
  return (scope.nodes ?? [])
    .filter(node => node.type === type)
    .map((node, index) => ({ node, props: propsOf(node), index }))
    .sort((a, b) => (a.props.order ?? Infinity) - (b.props.order ?? Infinity) || a.index - b.index);
}

function portOf({ node, props }: { node: NodeLike; props: Record<string, any> }): PortDef {
  const port: PortDef = { name: props.portName ?? node.name };
  if (props.dataType !== undefined) port.type = props.dataType;
  for (const field of PORT_FIELDS) {
    if (props[field] !== undefined) (port as any)[field] = props[field];
  }
  return port;
}

/** True for a node that holds child nodes. */
export function isSubnet(node: NodeLike): boolean {
  return Array.isArray(node.nodes);
}

/** Ports of a subnet (or graph), read from its `graphInput` and `graphOutput` nodes. */
export function derivePorts(scope: ScopeLike): { inputs: PortDef[]; outputs: PortDef[] } {
  return {
    inputs: boundaries(scope, GRAPH_INPUT).map(portOf),
    outputs: boundaries(scope, GRAPH_OUTPUT).map(portOf)
  };
}

/** Parameters of a subnet (or graph), read from its `graphProp` nodes, in panel order. */
export function derivePropDefinitions(scope: ScopeLike): PropDef[] {
  return boundaries(scope, GRAPH_PROP).map(({ node, props }) => {
    const def: PropDef = { name: props.propName ?? node.name };
    if (props.dataType !== undefined) def.type = props.dataType;
    for (const field of PROP_FIELDS) {
      if (props[field] !== undefined) (def as any)[field] = props[field];
    }
    return def;
  });
}

/** Ports and parameters of a subnet (or graph). */
export function deriveInterface(scope: ScopeLike): SubnetInterface {
  return { ...derivePorts(scope), props: derivePropDefinitions(scope) };
}

/**
 * Turn a subnet into a reusable node definition (a digital asset): its child
 * graph becomes the definition's graph and its interface the definition's
 * ports and props.
 */
export function subnetToDefinition(
  subnet: Node,
  identity: Pick<NodeDefinition, 'context' | 'category' | 'name'> & Partial<NodeDefinition>
): NodeDefinition {
  return {
    ...identity,
    ...deriveInterface(subnet),
    graph: { name: identity.name, context: identity.context, nodes: subnet.nodes ?? [], edges: subnet.edges ?? [] }
  };
}

// =============================================================================
// DEFINITIONS (DIGITAL ASSETS)
// =============================================================================

export type DefinitionIdentity = Pick<NodeDefinition, 'context' | 'category' | 'name'> & Partial<NodeDefinition>;

/** The `type` an instance of a definition carries: `category:name`. */
export function definitionType(definition: Pick<NodeDefinition, 'category' | 'name'>): string {
  return `${definition.category}:${definition.name}`;
}

/**
 * The definition stored in `graph.definitions` that a node is an instance of.
 * Its `graph` is what the instance runs, and what an editor shows when the
 * user enters the instance.
 */
export function findDefinition(graph: Graph, node: Pick<Node, 'type' | 'context'>): NodeDefinition | undefined {
  const context = node.context ?? graph.context ?? '';
  return (graph.definitions ?? []).find(d => d.context === context && definitionType(d) === node.type);
}

// The inner graph of a definition stands alone: references stay inside it and are relative.
function detach(nodes: Node[], scope: string[], root: string): Node[] {
  return nodes.map(node => {
    const next = { ...node };
    if (node.props) {
      next.props = node.props.map(prop => {
        if (!isRef(prop.value)) return prop;
        const target = resolveRef(joinPath(scope), prop.value.ref);
        if (!target.path.startsWith(`${root}/`)) {
          throw new Error(
            `Node "${joinPath([...scope, node.name])}" refers to "${target.path}", outside the subnet; ` +
            'promote it to a parameter before making a definition'
          );
        }
        return prop.value.ref.startsWith('/') ? { ...prop, value: relativeRef(joinPath(scope), target) } : prop;
      });
    }
    if (node.nodes) next.nodes = detach(node.nodes, [...scope, node.name], root);
    return next;
  });
}

/**
 * Convert a subnet into a definition stored once in `graph.definitions`, and
 * replace the subnet with an instance: a plain node whose `type` names the
 * definition and whose props are the parameter values it had. More instances
 * are ordinary nodes of that type; they all run the one stored graph.
 */
export function defineSubnet<G extends Graph>(graph: G, subnetPath: string, identity: DefinitionIdentity): G {
  const subnet = getNode(graph, subnetPath);
  if (!subnet || subnet.type !== SUBNET) throw new Error(`"${subnetPath}" is not a subnet`);
  if ((graph.definitions ?? []).some(d => d.context === identity.context && definitionType(d) === definitionType(identity))) {
    throw new Error(`A definition "${identity.context}:${definitionType(identity)}" already exists`);
  }
  const definition = subnetToDefinition(
    { ...subnet, nodes: detach(subnet.nodes ?? [], parsePath(subnetPath), subnetPath) },
    identity
  );
  const defined = updateNodeAtPath(graph, subnetPath, node => {
    const instance: Node = { name: node.name, type: definitionType(identity) };
    if (identity.context !== (graph.context ?? '')) instance.context = identity.context;
    if (node.props) instance.props = node.props;
    if (node.meta) instance.meta = node.meta;
    return instance;
  });
  return { ...defined, definitions: [...(graph.definitions ?? []), definition] };
}

/**
 * Turn one instance back into a subnet holding its own copy of the
 * definition's graph, so it can be edited without changing the definition.
 * The subnet keeps the definition graph's context, and definitions stored
 * inside that graph move to the graph's own list, so converting the subnet
 * again gives the same definition.
 */
export function instanceToSubnet<G extends Graph>(graph: G, nodePath: string): G {
  const node = getNode(graph, nodePath);
  const definition = node && findDefinition(graph, node);
  if (!definition?.graph) throw new Error(`"${nodePath}" is not an instance of a definition with a graph`);
  const inner = definition.graph;
  const context = inner.context ?? definition.context;
  // The context the subnet would inherit where it sits: the nearest one named above it.
  let enclosing = graph.context ?? '';
  const above = parsePath(nodePath).slice(0, -1);
  above.forEach((_, i) => {
    enclosing = getNode(graph, joinPath(above.slice(0, i + 1)))?.context ?? enclosing;
  });
  const inlined = updateNodeAtPath(graph, nodePath, instance => {
    const subnet: Node = { name: instance.name, type: SUBNET };
    if (context !== enclosing) subnet.context = context;
    if (instance.props) subnet.props = instance.props;
    if (instance.meta) subnet.meta = instance.meta;
    subnet.nodes = inner.nodes;
    subnet.edges = inner.edges;
    return subnet;
  });
  const known = graph.definitions ?? [];
  const nested = (inner.definitions ?? []).filter(
    d => !known.some(k => k.context === d.context && definitionType(k) === definitionType(d))
  );
  return nested.length ? { ...inlined, definitions: [...known, ...nested] } : inlined;
}

// =============================================================================
// BUILDING SUBNETS
// =============================================================================

function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  taken.add(name);
  return name;
}

function updateScope<G extends Graph>(
  graph: G,
  scopePath: string,
  update: (scope: { nodes: Node[]; edges: Edge[] }) => { nodes: Node[]; edges: Edge[] }
): G {
  if (isRootPath(scopePath)) {
    return { ...graph, ...update({ nodes: graph.nodes, edges: graph.edges }) };
  }
  return updateNodeAtPath(graph, scopePath, node => ({
    ...node,
    ...update({ nodes: node.nodes ?? [], edges: node.edges ?? [] })
  }));
}

/**
 * Collapse nodes of one scope into a new subnet there.
 *
 * Edges between the collapsed nodes move inside. Each wire crossing the
 * selection becomes a port: a `graphInput` per outside source and a
 * `graphOutput` per inside source, named after the port they connect to.
 * References between the collapsed nodes and out of them are rewritten.
 *
 * Throws when a node left outside sits between collapsed nodes (the subnet
 * would loop through it) or refers to a collapsed node (a reference reaches
 * its own scope or an enclosing one, never into a subnet).
 */
export function createSubnet<G extends Graph>(graph: G, scopePath: string, name: string, nodeNames: string[]): G {
  const scopeNodes = getNodes(graph, scopePath);
  const selected = new Set(nodeNames);
  if (scopeNodes.some(n => n.name === name && !selected.has(n.name))) {
    throw new Error(`A node named "${name}" already exists in "${scopePath}"`);
  }
  for (const nodeName of nodeNames) {
    const node = scopeNodes.find(n => n.name === nodeName);
    if (!node) throw new Error(`Node "${nodeName}" not found in "${scopePath}"`);
    if (node.type === GRAPH_INPUT || node.type === GRAPH_OUTPUT || node.type === GRAPH_PROP) {
      throw new Error(`Boundary node "${nodeName}" cannot be collapsed into a subnet`);
    }
  }

  const scope = parsePath(scopePath);
  const scopeEdges = isRootPath(scopePath) ? graph.edges : getNode(graph, scopePath).edges ?? [];

  // A node left outside that sits between two collapsed nodes would be wired
  // both into and out of the subnet, which is a loop.
  const reach = (from: Set<string>, forward: boolean) => {
    const seen = new Set<string>();
    const queue = [...from];
    while (queue.length > 0) {
      const current = queue.pop();
      for (const edge of scopeEdges) {
        const [a, b] = forward ? [edge.src.node, edge.dst.node] : [edge.dst.node, edge.src.node];
        if (a === current && !selected.has(b) && !seen.has(b)) {
          seen.add(b);
          queue.push(b);
        }
      }
    }
    return seen;
  };
  const downstream = reach(selected, true);
  const between = [...reach(selected, false)].filter(n => downstream.has(n));
  if (between.length > 0) {
    throw new Error(`Node "${between[0]}" sits between the collapsed nodes; collapse it with them`);
  }

  // A reference only reaches its own scope or an enclosing one.
  const inside = (path: string) => nodeNames.some(n => {
    const collapsed = joinPath([...scope, n]);
    return path === collapsed || path.startsWith(`${collapsed}/`);
  });
  const stranded = findRefs(graph).find(site => inside(site.target.path) && !inside(site.node));
  if (stranded) {
    throw new Error(
      `Node "${stranded.node}" refers to "${stranded.target.path}", which would move out of its reach; ` +
      'collapse it with them or remove the reference'
    );
  }

  const moves = nodeNames.map(n => movedPath(joinPath([...scope, n]), joinPath([...scope, name, n])));
  graph = rewriteRefs(graph, path => {
    for (const move of moves) {
      const next = move(path);
      if (next !== path) return next;
    }
    return path;
  });

  return updateScope(graph, scopePath, ({ nodes, edges }) => {
    const inner = nodes.filter(n => selected.has(n.name));
    const taken = new Set(inner.map(n => n.name));
    const inputs = new Set<string>();
    const outputs = new Set<string>();
    const boundary: Node[] = [];
    const innerEdges: Edge[] = [];
    const outerEdges: Edge[] = [];
    const inputFor = new Map<string, string>();
    const outputFor = new Map<string, string>();

    for (const edge of edges) {
      const srcIn = selected.has(edge.src.node);
      const dstIn = selected.has(edge.dst.node);
      if (srcIn && dstIn) {
        innerEdges.push(edge);
      } else if (dstIn) {
        const key = `${edge.src.node}\u0000${edge.src.port}`;
        let port = inputFor.get(key);
        if (port === undefined) {
          port = uniqueName(edge.dst.port, inputs);
          inputFor.set(key, port);
          boundary.push({
            name: uniqueName(`input_${port}`, taken),
            type: GRAPH_INPUT,
            props: [{ name: 'portName', value: port }]
          });
          outerEdges.push({ ...edge, dst: { node: name, port } });
        }
        const node = boundary.find(b => b.type === GRAPH_INPUT && b.props[0].value === port);
        innerEdges.push({ ...edge, src: { node: node.name, port: 'value' } });
      } else if (srcIn) {
        const key = `${edge.src.node}\u0000${edge.src.port}`;
        let port = outputFor.get(key);
        if (port === undefined) {
          port = uniqueName(edge.src.port, outputs);
          outputFor.set(key, port);
          const node: Node = {
            name: uniqueName(`output_${port}`, taken),
            type: GRAPH_OUTPUT,
            props: [{ name: 'portName', value: port }]
          };
          boundary.push(node);
          innerEdges.push({ src: edge.src, dst: { node: node.name, port: 'value' } });
        }
        outerEdges.push({ ...edge, src: { node: name, port } });
      } else {
        outerEdges.push(edge);
      }
    }

    const placed = inner.filter(n => typeof n.meta?.x === 'number' && typeof n.meta?.y === 'number');
    const subnet: Node = {
      name,
      type: SUBNET,
      ...(placed.length > 0
        ? {
          meta: {
            x: Math.round(placed.reduce((sum, n) => sum + n.meta.x, 0) / placed.length),
            y: Math.round(placed.reduce((sum, n) => sum + n.meta.y, 0) / placed.length)
          }
        }
        : {}),
      nodes: [
        ...boundary.filter(b => b.type === GRAPH_INPUT),
        ...inner,
        ...boundary.filter(b => b.type === GRAPH_OUTPUT)
      ],
      edges: innerEdges
    };

    const rest = nodes.filter(n => !selected.has(n.name));
    const first = nodes.findIndex(n => selected.has(n.name));
    const before = first === -1 ? rest.length : nodes.slice(0, first).length;
    return {
      nodes: [...rest.slice(0, before), subnet, ...rest.slice(before)],
      edges: outerEdges
    };
  });
}

// =============================================================================
// PROMOTED PARAMETERS
// =============================================================================

export interface PromoteOptions {
  /**
   * The inner node's own definition of the parameter (type, default, range,
   * options). Copied onto the promoted parameter.
   */
  definition?: PropDef;
  /** Name of the parameter on the subnet. Defaults to the inner prop's name. */
  as?: string;
  /** Form metadata for the parameter panel; overrides the definition's. */
  label?: string;
  description?: string;
  group?: string;
  order?: number;
  row?: string;
}

function findGraphProp(nodes: NodeLike[], propName: string): NodeLike | undefined {
  return nodes.find(n => n.type === GRAPH_PROP && (propsOf(n).propName ?? n.name) === propName);
}

/**
 * Promote a parameter of a node to the subnet (or graph) that holds it.
 *
 * Adds a `graphProp` beside the node, carrying the parameter's definition and
 * form metadata, and points the node's prop at it. The value the node had
 * becomes the parameter's default. Promoting to a name that is already a
 * parameter of the subnet links the node to that one, so one parameter can
 * drive several nodes. To expose it one more level up, promote the subnet's
 * own prop the same way.
 */
export function promoteParam<G extends Graph>(graph: G, nodePath: string, propName: string, options: PromoteOptions = {}): G {
  const node = getNode(graph, nodePath);
  if (!node) throw new Error(`Node not found: ${nodePath}`);
  const scopePath = getParentPath(nodePath);
  const siblings = getNodes(graph, scopePath);
  const { definition, as = propName, ...form } = options;

  let boundary = findGraphProp(siblings, as) as Node | undefined;
  if (!boundary) {
    const stored = node.props?.find(p => p.name === propName)?.value;
    const fields: Record<string, any> = {
      propName: as,
      dataType: definition?.type,
      ...Object.fromEntries(PROP_FIELDS.map(field => [field, definition?.[field]])),
      ...Object.fromEntries(Object.entries(form).filter(([, value]) => value !== undefined))
    };
    if (stored !== undefined && !isRef(stored)) fields.default = stored;
    boundary = {
      name: uniqueName(`prop_${as}`, new Set(siblings.map(n => n.name))),
      type: GRAPH_PROP,
      props: Object.entries(fields)
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => ({ name, value }))
    };
    graph = insertNode(graph, scopePath, boundary);
  }

  const value = relativeRef(scopePath, joinPath([...parsePath(scopePath), boundary.name]));
  return updateNodeAtPath(graph, nodePath, n => ({
    ...n,
    props: [...(n.props ?? []).filter(p => p.name !== propName), { name: propName, value }]
  }));
}

/**
 * Remove a promoted parameter from a subnet (or graph). Every node that took
 * it keeps the value it had: the one set on the subnet, else the default.
 */
export function unpromoteParam<G extends Graph>(graph: G, scopePath: string, propName: string): G {
  const boundary = findGraphProp(getNodes(graph, scopePath), propName);
  if (!boundary) return graph;
  const boundaryPath = joinPath([...parsePath(scopePath), boundary.name]);

  let value = propsOf(boundary).default;
  if (!isRootPath(scopePath)) {
    const outer = getNode(graph, scopePath).props?.find(p => p.name === propName)?.value;
    if (isRef(outer)) {
      value = relativeRef(scopePath, resolveRef(getParentPath(scopePath), outer.ref));
    } else if (outer !== undefined) {
      value = outer;
    }
    graph = updateNodeAtPath(graph, scopePath, node => withoutProp(node, propName));
  }

  return updateScope(graph, scopePath, ({ nodes, edges }) => ({
    edges,
    nodes: nodes
      .filter(n => n.name !== boundary.name)
      .map(n => {
        const taking = (n.props ?? []).filter(p => {
          if (!isRef(p.value)) return false;
          const target = resolveRef(scopePath, p.value.ref);
          return target.path === boundaryPath && target.prop === undefined;
        });
        if (taking.length === 0) return n;
        const props: PropValue[] = n.props.flatMap(p =>
          !taking.includes(p) ? [p] : value === undefined ? [] : [{ ...p, value }]
        );
        return withProps(n, props);
      })
  }));
}

function withProps(node: Node, props: PropValue[]): Node {
  const next = { ...node, props };
  if (props.length === 0) delete next.props;
  return next;
}

function withoutProp(node: Node, propName: string): Node {
  return node.props ? withProps(node, node.props.filter(p => p.name !== propName)) : node;
}
