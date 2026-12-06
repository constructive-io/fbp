import {
  assertTypes, boundaryName, definitionKey, derivePorts, derivePropDefinitions, FOR_EACH, FOR_EACH_ITEMS, ForEachItemError,
  forEachProblem, GRAPH_INPUT, GRAPH_OUTPUT, GRAPH_PROP, hoistDefinitions, isForEachProp, isIterationName, isLiteral, isRef,
  isSubnetType, itemKey, itemParams, itemSeed, joinPath, parsePath, plainValue, resolveRef, typeKey, unwiredInput
} from '@fbp/spec';
import type { Edge, Graph, Node } from '@fbp/spec';

import { findCycle, formatCycle } from './cycles';
import type { EvaluateOptions,NodeDefinitionWithImpl } from './types';

/**
 * Evaluate a graph starting from the specified output node/port.
 * Uses lazy evaluation - only evaluates nodes that are needed for the output.
 * Fully async to support async node implementations.
 * 
 * @param graph - The graph to evaluate
 * @param options - Evaluation options including definitions, output node/port, and external inputs
 * @returns Promise resolving to the value at the specified output port
 * @throws before anything runs if a node type is not `category:name`, names no
 *   known definition, or two definitions share an identity
 */
export async function evaluate(graph: Graph, options: EvaluateOptions): Promise<any> {
  // One definition table: the graph's own (nested ones hoisted into it) beside the host's.
  const root = hoistDefinitions(graph);
  const host = hoistDefinitions({ nodes: [], edges: [], definitions: options.definitions }).definitions as NodeDefinitionWithImpl[];
  assertTypes(root, { definitions: host });
  // A stored definition with no graph only describes a node, so it never replaces one that can run.
  const supplied = new Set(host.map(definitionKey));
  const stored = ((root.definitions ?? []) as NodeDefinitionWithImpl[]).filter(d => !supplied.has(definitionKey(d)));
  const definitions = stored.length ? [...host, ...stored] : host;
  const outputs = await openGraph(root, { ...options, definitions }, [])(options.outputNode);
  return outputs[options.outputPort];
}

/** What a graph is given from outside. `absent` names inputs wired to a branch arm that was not taken. */
type GraphValues = Pick<EvaluateOptions, 'definitions' | 'inputs' | 'props'> & {
  absent?: Set<string>;
  /** Inside a `core:forEach`: the nodes whose result is the same for every item, and the one result they share. */
  shared?: { names: Set<string>; cache: Map<string, Record<string, any>> };
};

/** True for a volatile node, and for a subnet or a definition graph that holds one at any depth. */
function isVolatile(
  node: Node, graphContext: string, defMap: Map<string, NodeDefinitionWithImpl>, seen = new Set<string>()
): boolean {
  const context = node.context || graphContext;
  if (node.nodes) return node.nodes.some(child => isVolatile(child, context, defMap, seen));
  const key = typeKey(context, node.type);
  const definition = defMap.get(key);
  if (!definition) return false;
  if (definition.volatile === true) return true;
  if (!definition.graph || seen.has(key)) return false;
  seen.add(key);
  const inner = definition.graph.context || definition.context || context;
  return (definition.graph.nodes ?? []).some(child => isVolatile(child, inner, defMap, seen));
}

/**
 * The inner nodes of a `core:forEach` that give the same result for every item, so run once:
 * every node that reads no iteration value, no promoted parameter and no volatile node, by edge or reference.
 */
function itemIndependent(nodes: Node[], edges: Edge[], volatile: (node: Node) => boolean): Set<string> {
  const downstream = new Map<string, string[]>();
  for (const edge of edges) {
    const targets = downstream.get(edge.src.node);
    if (targets) targets.push(edge.dst.node);
    else downstream.set(edge.src.node, [edge.dst.node]);
  }
  const varies = new Set<string>();
  const pending = nodes
    .filter(n => n.type === GRAPH_PROP || (n.type === GRAPH_INPUT && isIterationName(boundaryName(n))) || volatile(n))
    .map(n => n.name);
  while (pending.length) {
    const name = pending.pop()!;
    if (varies.has(name)) continue;
    varies.add(name);
    pending.push(...(downstream.get(name) ?? []));
  }
  return new Set(nodes.filter(n => !varies.has(n.name)).map(n => n.name));
}

/** One level of nesting being evaluated: the root graph, a subnet, or a digital asset's graph. */
interface Scope {
  /** Path segments from the root graph (a digital asset's graph is its own root). */
  path: string[];
  parent?: Scope;
  getNode(name: string): Node | undefined;
  evaluateNode(name: string): Promise<Record<string, any>>;
  /** `chain` lists the props being read, so a prop that refers back to itself is reported. */
  resolve(value: any, holder: string, chain?: string[]): Promise<any>;
}

/**
 * A `{ ref }` to a sibling node's value is a dependency, like an edge.
 * `scopePath` is where `nodes` live, so absolute references are recognised too.
 *
 * A reference held anywhere inside an inline subnet is a dependency of that subnet: to produce
 * its outputs the subnet reads what its inner nodes refer to. So an inner node that refers to
 * the subnet enclosing it, or to a sibling fed by that subnet, is a cycle like any other.
 * Inner nodes that no output of the subnet pulls are never evaluated, so theirs do not count.
 */
export function refEdges(
  nodes: Node[], scopePath: string[] = [], wiring?: Wiring, reads = new Map<string, Set<string>>()
): Edge[] {
  const names = new Set(nodes.map(n => n.name));
  const scope = joinPath(scopePath);
  const edges: Edge[] = [];
  // The node a reference names, as evaluation finds it: in a scope enclosing the holder, matched by joined
  // path so a name that contains a slash is one name. Scopes above `nodes` are out of reach.
  const find = (from: string[], owner: string[], name: string): { node: Node; scope: string[] } | undefined => {
    const path = joinPath(owner);
    for (let depth = from.length; depth >= scopePath.length; depth--) {
      const enclosing = from.slice(0, depth);
      if (joinPath(enclosing) !== path) continue;
      let level: Node[] | undefined = nodes;
      for (const part of enclosing.slice(scopePath.length)) level = level?.find(n => n.name === part)?.nodes;
      const node = level?.find(n => n.name === name);
      return node && { node, scope: enclosing };
    }
    return undefined;
  };
  // The siblings a reference reads. A `.prop` reference reads whatever that prop refers to, wired or not.
  const follow = (value: any, from: string[], seen: string[]): string[] => {
    if (!isRef(value)) return [];
    let target;
    try {
      target = resolveRef(joinPath(from), value.ref);
    } catch {
      return [];
    }
    const segments = parsePath(target.path);
    const owner = segments.slice(0, -1);
    if (target.prop === undefined) {
      const sibling = segments[segments.length - 1];
      return sibling !== undefined && names.has(sibling) && joinPath(owner) === scope ? [sibling] : [];
    }
    const key = `${target.path}.${target.prop}`;
    if (seen.includes(key)) return [];
    const held = find(from, owner, segments[segments.length - 1]);
    if (!held || isBoundaryDefault(held.node, target.prop)) return [];
    return follow(held.node.props?.find(p => p.name === target.prop)?.value, held.scope, [...seen, key]);
  };
  const collect = (holder: Node, holderScope: string[], dependent: string, wires: Edge[], context: string) => {
    for (const prop of holder.props ?? []) {
      if (!isRef(prop.value) || isBoundaryDefault(holder, prop.name)) continue;
      // A typed value on an input that is wired is never read, unless the type also declares a prop of that name.
      // A subnet declares the props its graphProps name.
      if (
        wiring &&
        wires.some(wire => wire.dst.node === holder.name && wire.dst.port === prop.name) &&
        !(isSubnetType(holder.type)
          ? holder.nodes?.some(n => n.type === GRAPH_PROP && boundaryName(n) === prop.name)
          : wiring.declaresProp(holder.context || context, holder.type, prop.name))
      ) continue;
      for (const sibling of follow(prop.value, holderScope, [])) {
        edges.push({ src: { node: sibling, port: 'value' }, dst: { node: dependent, port: prop.name } });
      }
    }
    if (!isSubnetType(holder.type)) return;
    const inner = [...holderScope, holder.name];
    const innerContext = holder.context || context;
    const innerWiring = wiring && { ...wiring, edges: holder.edges ?? [], context: innerContext };
    // Only the nodes its outputs pull are read: a reference on any other inner node is never resolved.
    // Keyed by where the subnet sits: the same node object placed twice reads by its own scope and context.
    const at = JSON.stringify(inner);
    let read = reads.get(at);
    if (!read) {
      read = pulled(holder.nodes ?? [], [...(holder.edges ?? []), ...refEdges(holder.nodes ?? [], inner, innerWiring, reads)]);
      reads.set(at, read);
    }
    for (const child of holder.nodes ?? []) {
      if (read.has(child.name)) collect(child, inner, dependent, holder.edges ?? [], innerContext);
    }
  };
  for (const node of nodes) collect(node, scopePath, node.name, wiring?.edges ?? [], wiring?.context ?? '');
  return edges;
}

/** A subnet input's or parameter's `default` is plain JSON however it is read: a `{ ref }` inside it is never followed, so it is no dependency. */
const isBoundaryDefault = (node: Node, prop: string): boolean =>
  prop === 'default' && (node.type === GRAPH_INPUT || node.type === GRAPH_PROP);

/** The nodes a subnet evaluates to produce its outputs: its graphOutputs and everything upstream of them. */
function pulled(nodes: Node[], edges: Edge[]): Set<string> {
  const upstream = new Map<string, string[]>();
  for (const edge of edges) {
    const sources = upstream.get(edge.dst.node);
    if (sources) sources.push(edge.src.node);
    else upstream.set(edge.dst.node, [edge.src.node]);
  }
  const read = new Set<string>();
  const pending = nodes.filter(n => n.type === GRAPH_OUTPUT).map(n => n.name);
  while (pending.length) {
    const name = pending.pop()!;
    if (read.has(name)) continue;
    read.add(name);
    pending.push(...(upstream.get(name) ?? []));
  }
  return read;
}

/**
 * The nodes and edges a graph's cycle check covers. Inside a subnet or digital asset only the nodes
 * its outputs pull are ever evaluated, so the rest cannot loop; in the root graph any node can be asked for.
 */
export function cycleScope(nodes: Node[], edges: Edge[], nested: boolean): [string[], Edge[]] {
  if (!nested) return [nodes.map(n => n.name), edges];
  const read = pulled(nodes, edges);
  return [nodes.filter(n => read.has(n.name)).map(n => n.name), edges];
}

/** What `refEdges` needs to tell a typed value that a wire overrides from one that is read. */
export interface Wiring {
  /** The edges and context of the scope the nodes live in. */
  edges: Edge[];
  context: string;
  /** Whether the type declares a prop of this name; unknown types should answer `true`. */
  declaresProp(context: string, type: string, prop: string): boolean;
}

/** `Wiring` for a scope, answered from its definitions. */
export function wiringOf(
  edges: Edge[], context: string, definitions: Map<string, { props?: { name: string }[] }>
): Wiring {
  return {
    edges,
    context,
    declaresProp: (ctx, type, prop) => {
      const definition = definitions.get(typeKey(ctx, type));
      return !definition || (definition.props ?? []).some(def => def.name === prop);
    }
  };
}

/**
 * @param assetPath - definition keys of the digital assets being evaluated,
 *   outermost first, so an asset that contains itself throws instead of
 *   recursing forever.
 */
function openGraph(
  graph: Graph,
  options: GraphValues,
  assetPath: string[],
  scopePath: string[] = [],
  parentScope?: Scope
): (nodeName: string) => Promise<Record<string, any>> {
  const { inputs = {}, props = {}, absent, shared } = options;
  const { definitions } = options;

  // Reject cycles up front, as the validator and the SQL gate do: pulling
  // through a loop would otherwise recurse until the stack overflows.
  const defMap = new Map<string, NodeDefinitionWithImpl>();
  for (const def of definitions) {
    defMap.set(definitionKey(def), def);
  }

  const cycle = findCycle(...cycleScope(
    graph.nodes,
    [...graph.edges, ...refEdges(graph.nodes, scopePath, wiringOf(graph.edges, graph.context || '', defMap))],
    scopePath.length > 0 || assetPath.length > 0
  ));
  if (cycle) {
    throw new Error(`Graph "${graph.name}" contains a cycle: ${formatCycle(cycle)}`);
  }

  // Build lookup maps
  const nodeMap = new Map<string, Node>();
  for (const node of graph.nodes) {
    nodeMap.set(node.name, node);
  }

  // Graph-level context used as default for node lookups
  const graphContext = graph.context || '';

  // Build edge lookup: destination node -> destination port -> edges (in array order)
  const edgesByDst = new Map<string, Map<string, Edge[]>>();
  for (const edge of graph.edges) {
    const dstNode = edge.dst.node;
    const dstPort = edge.dst.port;
    
    if (!edgesByDst.has(dstNode)) {
      edgesByDst.set(dstNode, new Map());
    }
    const portMap = edgesByDst.get(dstNode)!;
    if (!portMap.has(dstPort)) {
      portMap.set(dstPort, []);
    }
    portMap.get(dstPort)!.push(edge);
  }

  // Cache for evaluated node outputs to avoid re-evaluation
  const cache = new Map<string, Record<string, any>>();

  /**
   * Resolve a prop value: a `{ ref }` takes the value of the node it points at
   * (its `value` output, or the named prop for a '.prop' reference). The target
   * is in this scope or one that encloses it. A `{ literal }` is its content,
   * verbatim.
   */
  async function resolve(value: any, holder: string, chain: string[] = []): Promise<any> {
    if (isLiteral(value)) return value.literal;
    if (!isRef(value)) return value;
    const target = resolveRef(joinPath(scopePath), value.ref);
    const segments = parsePath(target.path);
    const name = segments[segments.length - 1];
    const owner = segments.slice(0, -1).join('/');
    let found: Scope | undefined = scope;
    while (found && found.path.join('/') !== owner) found = found.parent;
    if (!found || name === undefined || !found.getNode(name)) {
      throw new Error(`Reference "${value.ref}" on node "${holder}" does not point at a node in its scope or an enclosing one`);
    }
    if (target.prop !== undefined) {
      const key = `${target.path}.${target.prop}`;
      if (chain.includes(key)) {
        throw new Error(`Reference "${value.ref}" on node "${holder}" refers back to itself`);
      }
      const prop = found.getNode(name).props?.find(p => p.name === target.prop);
      if (isBoundaryDefault(found.getNode(name), target.prop)) return plainValue(prop?.value);
      return found.resolve(prop?.value, name, [...chain, key]);
    }
    const outputs = await found.evaluateNode(name);
    return 'value' in outputs ? outputs.value : Object.values(outputs)[0];
  }

  const scope: Scope = {
    path: scopePath,
    parent: parentScope,
    getNode: name => nodeMap.get(name),
    evaluateNode: name => evaluateNode(name),
    resolve
  };

  /**
   * Recursively evaluate a node and return all its outputs.
   * Fully async to support async node implementations.
   */
  async function evaluateNode(nodeName: string): Promise<Record<string, any>> {
    // Check cache first
    if (cache.has(nodeName)) {
      return cache.get(nodeName)!;
    }
    // A node every item of a forEach shares runs for the first item that asks and is reused by the rest.
    if (shared?.names.has(nodeName)) {
      if (!shared.cache.has(nodeName)) shared.cache.set(nodeName, await evaluateOnce(nodeName));
      const result = shared.cache.get(nodeName)!;
      cache.set(nodeName, result);
      return result;
    }
    return evaluateOnce(nodeName);
  }

  async function evaluateOnce(nodeName: string): Promise<Record<string, any>> {

    const node = nodeMap.get(nodeName);
    if (!node) {
      throw new Error(`Node not found: ${nodeName}`);
    }

    // Handle system nodes (graphInput, graphOutput, graphProp)
    // System nodes are identified by their type name — reserved, no definition lookup needed
    if (node.type === GRAPH_INPUT) {
      const inputName = boundaryName(node);
      // A wired input whose arm was not taken stays dark, default or not, as it would in the flat graph.
      if (absent?.has(inputName)) {
        cache.set(nodeName, {});
        return {};
      }
      // Check external inputs first, then fall back to node's default prop
      let value = inputs[inputName];
      if (value === undefined) {
        const defaultProp = node.props?.find(p => p.name === 'default');
        value = plainValue(defaultProp?.value);
      }
      const result = { value };
      cache.set(nodeName, result);
      return result;
    }

    if (node.type === GRAPH_PROP) {
      const propName = boundaryName(node);
      let value = props[propName];
      if (value === undefined) {
        value = plainValue(node.props?.find(p => p.name === 'default')?.value);
      }
      const result = { value };
      cache.set(nodeName, result);
      return result;
    }

    if (node.type === GRAPH_OUTPUT) {
      // graphOutput is a pass-through: evaluate its upstream 'value' input
      const portEdges = edgesByDst.get(nodeName);
      const edges = portEdges?.get('value') ?? [];
      let value: any = undefined;
      if (edges.length > 0) {
        const edge = edges[0];
        const upstreamOutputs = await evaluateNode(edge.src.node);
        if (!(edge.src.port in upstreamOutputs)) {
          cache.set(nodeName, {});
          return {};
        }
        value = upstreamOutputs[edge.src.port];
      }
      const result = { value };
      cache.set(nodeName, result);
      return result;
    }

    // Handle subnet nodes (inline nodes/edges)
    if (isSubnetType(node.type)) {
      // The interface is derived from the boundary nodes inside the subnet.
      const children = node.nodes ?? [];
      const problem = node.type === FOR_EACH ? forEachProblem(node) : undefined;
      if (problem) throw new Error(problem);
      const { inputs: inputPorts, outputs: outputPorts } = derivePorts(node);

      // Collect inputs for the subnet by evaluating upstream nodes
      const subnetInputs: Record<string, any> = {};
      const absentInputs = new Set<string>();
      const subnetPortEdges = edgesByDst.get(nodeName);
      
      if (subnetPortEdges) {
        for (const inputPort of inputPorts) {
          const edges = subnetPortEdges.get(inputPort.name) ?? [];
          if (edges.length > 0) {
            const edge = edges[0];
            const upstreamOutputs = await evaluateNode(edge.src.node);
            if (edge.src.port in upstreamOutputs) {
              subnetInputs[inputPort.name] = upstreamOutputs[edge.src.port];
            } else {
              absentInputs.add(inputPort.name);
            }
          }
          // A forEach with no list to run over pulls nothing else: `items` is its first port.
          if (node.type === FOR_EACH && inputPort.name === FOR_EACH_ITEMS) {
            if (absentInputs.has(FOR_EACH_ITEMS)) {
              cache.set(nodeName, {});
              return {};
            }
            if (Array.isArray(subnetInputs[FOR_EACH_ITEMS]) && subnetInputs[FOR_EACH_ITEMS].length === 0) {
              const empty: Record<string, any> = {};
              for (const port of outputPorts) empty[port.name] = [];
              cache.set(nodeName, empty);
              return empty;
            }
          }
        }
      }
      // An unwired input takes the subnet's prop of the same name; the graphInput's default comes after.
      for (const inputPort of inputPorts) {
        if (inputPort.multi || (subnetPortEdges?.get(inputPort.name) ?? []).length > 0) continue;
        const stored = unwiredInput(node, inputPort.name);
        if (stored !== undefined) subnetInputs[inputPort.name] = await resolve(stored, nodeName);
      }
      
      // Promoted parameters: the value set on the subnet node, else the graphProp's default.
      const propDefs = derivePropDefinitions(node);
      const subnetProps: Record<string, any> = {};
      for (const propDef of propDefs) {
        const instanceProp = node.props?.find(p => p.name === propDef.name);
        if (instanceProp !== undefined && instanceProp.value !== undefined) {
          subnetProps[propDef.name] = await resolve(instanceProp.value, nodeName);
        }
      }

      const inner: Graph = {
        name: `${nodeName}_subnet`, context: node.context || graphContext || undefined, nodes: children, edges: node.edges ?? []
      };
      const outputBoundaries = outputPorts.map(outputPort => {
        const boundary = children.find(n => n.type === GRAPH_OUTPUT && boundaryName(n) === outputPort.name);
        if (!boundary) throw new Error(`Output boundary node not found for port: ${outputPort.name}`);
        return { port: outputPort.name, node: boundary.name };
      });
      const subnetOutputs: Record<string, any> = {};

      if (node.type === FOR_EACH) {
        const { [FOR_EACH_ITEMS]: items, ...wired } = subnetInputs;
        if (!Array.isArray(items)) {
          throw new Error(`core:forEach "${nodeName}": items must be an array (received ${items === null ? 'null' : typeof items})`);
        }
        const { seed, key, bind } = subnetProps;
        const set = Object.fromEntries(Object.entries(subnetProps).filter(([name]) => !isForEachProp(name)));
        const innerContext = inner.context || '';
        const names = itemIndependent(
          children,
          [...inner.edges, ...refEdges(children, [...scopePath, nodeName], wiringOf(inner.edges, innerContext, defMap))],
          child => isVolatile(child, innerContext, defMap)
        );
        const sharedByItems = { names, cache: new Map<string, Record<string, any>>() };
        const keys = new Set<string>();
        for (const output of outputBoundaries) subnetOutputs[output.port] = [];

        // One evaluation of the inner graph per item, in order.
        for (let index = 0; index < items.length; index++) {
          const item = items[index];
          let itemProps: Record<string, unknown>;
          let itemInputs: Record<string, any>;
          try {
            const itemsKey = itemKey(item, index, key);
            if (keys.has(itemsKey)) throw new Error(`key "${itemsKey}" appears more than once at key path "${key}"`);
            keys.add(itemsKey);
            itemProps = itemParams(item, propDefs, set, bind);
            itemInputs = { ...wired, item, index, total: items.length, key: itemsKey };
            if (seed !== undefined) itemInputs.seed = itemSeed(seed, index);
          } catch (error) {
            throw new ForEachItemError(nodeName, index, (error as Error).message);
          }
          const pull = openGraph(
            inner,
            { definitions, inputs: itemInputs, props: itemProps, absent: absentInputs, shared: sharedByItems },
            assetPath,
            [...scopePath, nodeName],
            scope
          );
          for (const output of outputBoundaries) {
            const result = await pull(output.node);
            // An item whose output took no value keeps its place in the list.
            subnetOutputs[output.port].push(result.value ?? null);
          }
        }

        cache.set(nodeName, subnetOutputs);
        return subnetOutputs;
      }

      // One evaluation of the inner graph serves every output port.
      const pull = openGraph(
        inner,
        { definitions, inputs: subnetInputs, props: subnetProps, absent: absentInputs },
        assetPath,
        [...scopePath, nodeName],
        scope
      );
      for (const output of outputBoundaries) {
        const result = await pull(output.node);
        if ('value' in result) subnetOutputs[output.port] = result.value;
      }

      cache.set(nodeName, subnetOutputs);
      return subnetOutputs;
    }

    // Get the definition for this node — resolve context from node override or graph default
    const nodeContext = node.context || graphContext;
    const key = typeKey(nodeContext, node.type);
    const definition = defMap.get(key);
    if (!definition) {
      throw new Error(`No definition found for node: ${nodeContext}:${node.type}`);
    }

    // Collect inputs by evaluating upstream nodes
    const nodeInputs: Record<string, any> = {};
    const portEdges = edgesByDst.get(nodeName);

    /**
     * A branch emits only the port it took, so an edge out of the arm it did not
     * take is an edge whose source port is *absent* — not one carrying
     * `undefined`, which a node may legitimately produce. A node fed by such an
     * edge on a required input is not runnable, and the preview says so the way
     * the runtime does: the node produces no outputs at all, which leaves the
     * arm dark for everything downstream of it and lets a `flow:merge` further
     * on run on whichever arm did arrive. Optional inputs absorb the absence
     * instead, which is what makes reconvergence expressible.
     */
    const notTaken = (outputs: Record<string, any>, port: string) => !(port in outputs);
    const skipped: Record<string, any> = {};
    // A digital asset is a subnet stored once: its unwired arms stay dark inside it, as in an inline subnet.
    const absentInputs = new Set<string>();

    const declaredPortNames = new Set<string>();
    if (definition.inputs) {
      for (const inputPort of definition.inputs) {
        declaredPortNames.add(inputPort.name);
        const edges = portEdges?.get(inputPort.name) ?? [];
        
        if (inputPort.multi) {
          const arrived = await Promise.all(edges.map(async edge => {
            const upstreamOutputs = await evaluateNode(edge.src.node);
            return notTaken(upstreamOutputs, edge.src.port)
              ? undefined
              : { value: upstreamOutputs[edge.src.port] };
          }));
          const values = arrived.filter((slot): slot is { value: any } => slot !== undefined);
          if (edges.length > 0 && values.length === 0 && definition.graph && !inputPort.optional) {
            absentInputs.add(inputPort.name);
            continue;
          }
          if (edges.length > 0 && values.length === 0 && !inputPort.optional) {
            cache.set(nodeName, skipped);
            return skipped;
          }
          nodeInputs[inputPort.name] = values.map((slot) => slot.value);
        } else {
          if (edges.length > 0) {
            const edge = edges[0];
            const upstreamOutputs = await evaluateNode(edge.src.node);
            if (notTaken(upstreamOutputs, edge.src.port)) {
              if (definition.graph) {
                absentInputs.add(inputPort.name);
              } else if (!inputPort.optional) {
                cache.set(nodeName, skipped);
                return skipped;
              }
            } else {
              nodeInputs[inputPort.name] = upstreamOutputs[edge.src.port];
            }
          }
        }
      }
    }

    // Dynamic inputs: collect any edges targeting ports not declared in definition.inputs
    if (portEdges) {
      for (const [portName, edges] of portEdges) {
        if (!declaredPortNames.has(portName) && edges.length > 0) {
          const edge = edges[0];
          const upstreamOutputs = await evaluateNode(edge.src.node);
          if (notTaken(upstreamOutputs, edge.src.port)) {
            if (definition.graph) {
              absentInputs.add(portName);
              continue;
            }
            cache.set(nodeName, skipped);
            return skipped;
          }
          nodeInputs[portName] = upstreamOutputs[edge.src.port];
        }
      }
    }

    // Unwired: the node's prop of the same name, else the definition's default for it. Read once
    // the wires are known to have arrived, so a node on an arm not taken resolves nothing.
    const ports = [...(definition.inputs ?? []), ...(definition.graph ? derivePorts(definition.graph).inputs : [])];
    const multi = new Set(ports.filter(port => port.multi).map(port => port.name));
    for (const port of new Set(ports.map(port => port.name))) {
      if (multi.has(port)) continue;
      if ((portEdges?.get(port) ?? []).length > 0) continue;
      const stored = unwiredInput(node, port, definition.props);
      if (stored !== undefined) nodeInputs[port] = await resolve(stored, nodeName);
    }

    // Get props from node instance (override definition defaults)
    const nodeProps: Record<string, any> = {};
    if (definition.props) {
      for (const propDef of definition.props) {
        const instanceProp = node.props?.find(p => p.name === propDef.name);
        if (instanceProp !== undefined && instanceProp.value !== undefined) {
          nodeProps[propDef.name] = await resolve(instanceProp.value, nodeName);
        } else if (propDef.default !== undefined) {
          nodeProps[propDef.name] = propDef.default;
        }
      }
    }

    // Digital asset: definition has an internal graph — evaluate it recursively
    if (definition.graph) {
      if (assetPath.includes(key)) {
        throw new Error(`Digital asset "${nodeContext}:${node.type}" contains itself: ${formatCycle([...assetPath, key])}`);
      }
      const assetGraph = definition.graph;

      // One evaluation of the asset's graph serves every output port.
      const pull = openGraph(
        { name: `${nodeName}_asset`, context: assetGraph.context || definition.context, nodes: assetGraph.nodes, edges: assetGraph.edges },
        { definitions, inputs: nodeInputs, props: nodeProps, absent: absentInputs },
        [...assetPath, key]
      );
      const assetOutputs: Record<string, any> = {};
      for (const outputBoundaryNode of assetGraph.nodes.filter(n => n.type === GRAPH_OUTPUT)) {
        const result = await pull(outputBoundaryNode.name);
        if ('value' in result) assetOutputs[boundaryName(outputBoundaryNode)] = result.value;
      }

      cache.set(nodeName, assetOutputs);
      return assetOutputs;
    }

    // Leaf node: call the implementation function
    if (!definition.impl) {
      throw new Error(`No implementation found for node: ${nodeContext}:${node.type}`);
    }

    const outputs = await definition.impl(nodeInputs, nodeProps);
    
    cache.set(nodeName, outputs);
    return outputs;
  }

  return evaluateNode;
}
