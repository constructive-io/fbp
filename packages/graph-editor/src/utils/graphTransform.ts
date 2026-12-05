/**
 * Graph Transformation Utilities
 * 
 * Handles conversion between storage format and runtime format.
 * 
 * Storage format: Boundary nodes ARE the interface definition.
 *                 - Boundary nodes have normal keys (e.g., 'input_a', 'output_result')
 *                 - The node's `type` property identifies it: 'graphInput', 'graphOutput', 'graphProp'
 *                 - Port/prop names stored as properties: { name: 'portName', value: 'a' }
 *                 No redundant inputs/outputs/props arrays.
 * 
 * Runtime format: inputs/outputs/props are DERIVED from boundary nodes.
 *                 This is what the editor works with.
 * 
 * The transformation ensures:
 * - Single source of truth (boundary nodes)
 * - No sync issues between boundary nodes and port arrays
 */

import type { Edge, Graph, Node, PortDef, PropDef } from '@fbp/spec';

import { BOUNDARY_NODE_KINDS, getDataTypeFromBoundary, getDefaultFromBoundary,getPortNameFromBoundary } from '../types';

// =============================================================================
// DERIVE PORTS FROM BOUNDARY NODES
// =============================================================================

/**
 * Derive input/output ports from boundary nodes in a node list.
 * This is the single source of truth for port definitions.
 * 
 * Boundary nodes are identified by their `type` property:
 * - 'graphInput' for input ports
 * - 'graphOutput' for output ports
 * 
 * The port name is read from the 'portName' property.
 * 
 * @param nodes - List of nodes (may include graphInput/graphOutput boundary nodes)
 * @param type - Which type of ports to derive ('input' or 'output')
 * @returns Array of Port definitions derived from boundary nodes
 */
export function deriveBoundaryPorts(nodes: Node[], type: 'input' | 'output'): PortDef[] {
  const nodeKind = type === 'input' ? BOUNDARY_NODE_KINDS.input : BOUNDARY_NODE_KINDS.output;
  
  return nodes
    .filter(n => n.type === nodeKind)
    .map(n => {
      const portName = getPortNameFromBoundary(n) || n.name;
      const portType = getDataTypeFromBoundary(n);
      return { name: portName, type: portType };
    })
    .sort((a, b) => a.name.localeCompare(b.name)); // Stable ordering
}

/**
 * Derive prop definitions from graphProp boundary nodes.
 * 
 * Boundary nodes are identified by their `type` property being 'graphProp'.
 * The prop name is read from the 'propName' property.
 * 
 * @param nodes - List of nodes (may include graphProp boundary nodes)
 * @returns Array of PropDefinition derived from boundary nodes
 */
export function deriveBoundaryProps(nodes: Node[]): PropDef[] {
  return nodes
    .filter(n => n.type === BOUNDARY_NODE_KINDS.prop)
    .map(n => {
      const propName = getPortNameFromBoundary(n) || n.name;
      const propType = getDataTypeFromBoundary(n);
      const defaultValue = getDefaultFromBoundary(n);
      return {
        name: propName,
        type: propType,
        default: defaultValue,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name)); // Stable ordering
}

// =============================================================================
// SCOPE NAVIGATION HELPERS
// =============================================================================

/**
 * Convert cwd string to path segments.
 * "/" -> []
 * "/subnet1" -> ["subnet1"]
 * "/subnet1/subnet2" -> ["subnet1", "subnet2"]
 */
export function cwdToPath(cwd: string): string[] {
  return cwd.split('/').filter(Boolean);
}

/**
 * Check if cwd is at root level
 */
export function isRootCwd(cwd: string): boolean {
  return cwd === '/';
}

/**
 * Get the parent cwd from a cwd path.
 * "/subnet1/subnet2" -> "/subnet1"
 * "/subnet1" -> "/"
 * "/" -> "/" (can't go above root)
 */
export function getParentCwd(cwd: string): string {
  if (isRootCwd(cwd)) return '/';
  const segments = cwdToPath(cwd);
  segments.pop();
  return segments.length === 0 ? '/' : '/' + segments.join('/');
}

/**
 * Get child cwd by appending a node name.
 * "/", "subnet1" -> "/subnet1"
 * "/subnet1", "subnet2" -> "/subnet1/subnet2"
 */
export function getChildCwd(cwd: string, nodeName: string): string {
  return isRootCwd(cwd) ? `/${nodeName}` : `${cwd}/${nodeName}`;
}

// =============================================================================
// SCOPE-AWARE GRAPH ACCESS
// =============================================================================

/**
 * Get nodes at a specific scope (cwd) in the graph.
 */
export function getNodesAtScope(graph: Graph, cwd: string): Node[] {
  if (isRootCwd(cwd)) return graph.nodes;
  
  const path = cwdToPath(cwd);
  let nodes = graph.nodes;
  
  for (const segment of path) {
    const node = nodes.find(n => n.name === segment);
    if (!node || !node.nodes) return [];
    nodes = node.nodes;
  }
  
  return nodes;
}

/**
 * Get edges at a specific scope (cwd) in the graph.
 */
export function getEdgesAtScope(graph: Graph, cwd: string): Edge[] {
  if (isRootCwd(cwd)) return graph.edges;
  
  const path = cwdToPath(cwd);
  let currentNode: Node | undefined;
  let nodes = graph.nodes;
  
  for (const segment of path) {
    currentNode = nodes.find(n => n.name === segment);
    if (!currentNode) return [];
    nodes = currentNode.nodes || [];
  }
  
  return currentNode?.edges || [];
}

/**
 * Find a node at a specific path in the graph.
 */
export function findNodeAtPath(graph: Graph, path: string[]): Node | null {
  if (path.length === 0) return null;
  
  let nodes = graph.nodes;
  let node: Node | undefined;
  
  for (const segment of path) {
    node = nodes.find(n => n.name === segment);
    if (!node) return null;
    nodes = node.nodes || [];
  }
  
  return node || null;
}

// =============================================================================
// SCOPE-AWARE GRAPH UPDATES
// =============================================================================

/**
 * Update nodes at a specific scope in the graph.
 * Returns a new graph with the updated nodes.
 */
export function updateNodesAtScope(
  graph: Graph,
  cwd: string,
  updater: (nodes: Node[]) => Node[]
): Graph {
  if (isRootCwd(cwd)) {
    return { ...graph, nodes: updater(graph.nodes) };
  }
  
  const path = cwdToPath(cwd);
  
  const updateRecursive = (nodes: Node[], remainingPath: string[]): Node[] => {
    if (remainingPath.length === 0) return updater(nodes);
    
    const [current, ...rest] = remainingPath;
    return nodes.map(n => {
      if (n.name !== current) return n;
      return {
        ...n,
        nodes: updateRecursive(n.nodes || [], rest)
      };
    });
  };
  
  return { ...graph, nodes: updateRecursive(graph.nodes, path) };
}

/**
 * Update edges at a specific scope in the graph.
 * Returns a new graph with the updated edges.
 */
export function updateEdgesAtScope(
  graph: Graph,
  cwd: string,
  updater: (edges: Edge[]) => Edge[]
): Graph {
  if (isRootCwd(cwd)) {
    return { ...graph, edges: updater(graph.edges) };
  }
  
  const path = cwdToPath(cwd);
  
  const updateRecursive = (nodes: Node[], remainingPath: string[]): Node[] => {
    if (remainingPath.length === 0) return nodes;
    
    const [current, ...rest] = remainingPath;
    return nodes.map(n => {
      if (n.name !== current) return n;
      if (rest.length === 0) {
        return { ...n, edges: updater(n.edges || []) };
      }
      return {
        ...n,
        nodes: updateRecursive(n.nodes || [], rest)
      };
    });
  };
  
  return { ...graph, nodes: updateRecursive(graph.nodes, path) };
}

// =============================================================================
// RUNTIME TRANSFORMATION
// =============================================================================

// =============================================================================
// EDGE ID HELPERS
// =============================================================================

/**
 * Generate a unique ID for an edge based on its endpoints.
 */
export function getEdgeId(edge: Edge): string {
  return `${edge.src.node}:${edge.src.port}->${edge.dst.node}:${edge.dst.port}`;
}

/**
 * Generate a unique node ID.
 */
export function generateNodeId(): string {
  return `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}
