import { derivePorts, derivePropDefinitions, isRef, joinPath, parsePath, resolveRef } from '@fbp/spec';
import type { Edge, Graph, Node } from '@fbp/types';

import { findCycle, formatCycle } from './cycles';
import type { EvaluateOptions,NodeDefinitionWithImpl } from './types';

/**
 * Build a definition map key from context, category, and name.
 */
function defKey(context: string, category: string, name: string): string {
  return `${context}:${category}:${name}`;
}

/**
 * Parse a node type (e.g., 'math:add' or 'const/string') into [category, name].
 * Colon is the canonical separator (category:name); slash is checked as fallback
 * for legacy graph files. Boundary nodes (no separator) default to ['core', type].
 */
function parseTaskIdentifier(type: string): [string, string] {
  const colonIdx = type.indexOf(':');
  if (colonIdx !== -1) return [type.slice(0, colonIdx), type.slice(colonIdx + 1)];
  const slashIdx = type.indexOf('/');
  if (slashIdx !== -1) return [type.slice(0, slashIdx), type.slice(slashIdx + 1)];
  return ['core', type];
}

/**
 * Evaluate a graph starting from the specified output node/port.
 * Uses lazy evaluation - only evaluates nodes that are needed for the output.
 * Fully async to support async node implementations.
 * 
 * @param graph - The graph to evaluate
 * @param options - Evaluation options including definitions, output node/port, and external inputs
 * @returns Promise resolving to the value at the specified output port
 */
export async function evaluate(graph: Graph, options: EvaluateOptions): Promise<any> {
  const outputs = await openGraph(graph, options, [])(options.outputNode);
  return outputs[options.outputPort];
}

/** What a graph is given from outside. `absent` names inputs wired to a branch arm that was not taken. */
type GraphValues = Pick<EvaluateOptions, 'definitions' | 'inputs' | 'props'> & { absent?: Set<string> };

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
 */
export function refEdges(nodes: Node[], scopePath: string[] = []): Edge[] {
  const names = new Set(nodes.map(n => n.name));
  const scope = joinPath(scopePath);
  const edges: Edge[] = [];
  for (const node of nodes) {
    for (const prop of node.props ?? []) {
      if (!isRef(prop.value)) continue;
      let target;
      try {
        target = resolveRef(scope, prop.value.ref);
      } catch {
        continue;
      }
      const segments = parsePath(target.path);
      const sibling = segments[segments.length - 1];
      if (
        target.prop === undefined && sibling !== undefined && names.has(sibling) &&
        joinPath(segments.slice(0, -1)) === scope
      ) {
        edges.push({ src: { node: sibling, port: 'value' }, dst: { node: node.name, port: prop.name } });
      }
    }
  }
  return edges;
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
  const { inputs = {}, props = {}, absent } = options;
  // Definitions stored in the graph (converted subnets) join the ones passed in, for this graph and everything inside it.
  // A stored definition with no graph only describes a node, so it never replaces one that can run.
  const supplied = new Set(options.definitions.map(d => defKey(d.context, d.category ?? 'core', d.name)));
  const stored = ((graph.definitions ?? []) as NodeDefinitionWithImpl[]).filter(
    d => d.graph || !supplied.has(defKey(d.context, d.category ?? 'core', d.name))
  );
  const definitions = stored.length ? [...options.definitions, ...stored] : options.definitions;

  // Reject cycles up front, as the validator and the SQL gate do: pulling
  // through a loop would otherwise recurse until the stack overflows.
  const cycle = findCycle(graph.nodes.map(n => n.name), [...graph.edges, ...refEdges(graph.nodes, scopePath)]);
  if (cycle) {
    throw new Error(`Graph "${graph.name}" contains a cycle: ${formatCycle(cycle)}`);
  }

  // Build lookup maps
  const nodeMap = new Map<string, Node>();
  for (const node of graph.nodes) {
    nodeMap.set(node.name, node);
  }

  const defMap = new Map<string, NodeDefinitionWithImpl>();
  for (const def of definitions) {
    defMap.set(defKey(def.context, def.category ?? 'core', def.name), def);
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
   * is in this scope or one that encloses it.
   */
  async function resolve(value: any, holder: string, chain: string[] = []): Promise<any> {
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

    const node = nodeMap.get(nodeName);
    if (!node) {
      throw new Error(`Node not found: ${nodeName}`);
    }

    // Handle system nodes (graphInput, graphOutput, graphProp)
    // System nodes are identified by their type name — reserved, no definition lookup needed
    if (node.type === 'graphInput') {
      // Get the port name from the portName property
      const portNameProp = node.props?.find(p => p.name === 'portName');
      const inputName = (portNameProp?.value as string) || nodeName;
      // A wired input whose arm was not taken stays dark, default or not, as it would in the flat graph.
      if (absent?.has(inputName)) {
        cache.set(nodeName, {});
        return {};
      }
      // Check external inputs first, then fall back to node's default prop
      let value = inputs[inputName];
      if (value === undefined) {
        const defaultProp = node.props?.find(p => p.name === 'default');
        value = defaultProp?.value;
      }
      const result = { value };
      cache.set(nodeName, result);
      return result;
    }

    if (node.type === 'graphProp') {
      // Get the prop name from the propName property
      const propNameProp = node.props?.find(p => p.name === 'propName');
      const propName = (propNameProp?.value as string) || nodeName;
      let value = props[propName];
      if (value === undefined) {
        value = node.props?.find(p => p.name === 'default')?.value;
      }
      const result = { value };
      cache.set(nodeName, result);
      return result;
    }

    if (node.type === 'graphOutput') {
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

    // Handle subnet nodes (type: 'subnet' with inline nodes/edges)
    if (node.type === 'subnet' && node.nodes) {
      // The interface is derived from the boundary nodes inside the subnet.
      const derived = derivePorts(node);
      const inputPorts = node.inputs ?? derived.inputs;
      const outputPorts = node.outputs ?? derived.outputs;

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
        }
      }
      
      // Promoted parameters: the value set on the subnet node, else the graphProp's default.
      const subnetProps: Record<string, any> = {};
      for (const propDef of derivePropDefinitions(node)) {
        const instanceProp = node.props?.find(p => p.name === propDef.name);
        if (instanceProp !== undefined && instanceProp.value !== undefined) {
          subnetProps[propDef.name] = await resolve(instanceProp.value, nodeName);
        }
      }

      // One evaluation of the inner graph serves every output port.
      const pull = openGraph(
        { name: `${nodeName}_subnet`, context: node.context || graphContext || undefined, nodes: node.nodes, edges: node.edges ?? [] },
        { definitions, inputs: subnetInputs, props: subnetProps, absent: absentInputs },
        assetPath,
        [...scopePath, nodeName],
        scope
      );
      const subnetOutputs: Record<string, any> = {};
      for (const outputPort of outputPorts) {
        const outputBoundaryNode = node.nodes.find(n =>
          n.type === 'graphOutput' && n.props?.find(p => p.name === 'portName')?.value === outputPort.name
        );
        if (!outputBoundaryNode) {
          throw new Error(`Output boundary node not found for port: ${outputPort.name}`);
        }
        const result = await pull(outputBoundaryNode.name);
        if ('value' in result) subnetOutputs[outputPort.name] = result.value;
      }

      cache.set(nodeName, subnetOutputs);
      return subnetOutputs;
    }

    // Get the definition for this node — resolve context from node override or graph default
    const nodeContext = node.context || graphContext;
    const [nodeCategory, nodeDefName] = parseTaskIdentifier(node.type);
    const key = defKey(nodeContext, nodeCategory, nodeDefName);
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
        { name: `${nodeName}_asset`, context: assetGraph.context, nodes: assetGraph.nodes, edges: assetGraph.edges, definitions: assetGraph.definitions },
        { definitions, inputs: nodeInputs, props: nodeProps, absent: absentInputs },
        [...assetPath, key]
      );
      const assetOutputs: Record<string, any> = {};
      for (const outputBoundaryNode of assetGraph.nodes.filter(n => n.type === 'graphOutput')) {
        const portNameProp = outputBoundaryNode.props?.find(p => p.name === 'portName');
        const result = await pull(outputBoundaryNode.name);
        if ('value' in result) assetOutputs[(portNameProp?.value as string) || outputBoundaryNode.name] = result.value;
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
