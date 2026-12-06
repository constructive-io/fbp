/**
 * Node types and definition identity: the one rule every consumer follows.
 *
 * - A definition's identity is `(context, category, name)`.
 * - A node's `type` is `category:name`, built-ins included. The definition it
 *   names is looked up in the node's effective context.
 * - A stored graph has one `definitions` table, at its root.
 * - A node's `name` is its address in its parent scope and never finds a type.
 */

import type { Graph, Node, NodeDefinition } from './types';

/** The types the format itself gives meaning to. They exist in every context and have no stored definition. */
export const SUBNET = 'core:subnet';
export const GRAPH_INPUT = 'core:graphInput';
export const GRAPH_OUTPUT = 'core:graphOutput';
export const GRAPH_PROP = 'core:graphProp';
/** A subnet that runs once per item of its `items` input. */
export const FOR_EACH = 'core:forEach';

export const STRUCTURAL_TYPES: readonly string[] = [SUBNET, FOR_EACH, GRAPH_INPUT, GRAPH_OUTPUT, GRAPH_PROP];
/** The structural types that hold an inline graph. */
export const SUBNET_TYPES: readonly string[] = [SUBNET, FOR_EACH];
export const BOUNDARY_TYPES: readonly string[] = [GRAPH_INPUT, GRAPH_OUTPUT, GRAPH_PROP];

/** The category the structural types live in. No other definition may use it. */
export const CORE_CATEGORY = 'core';

/** The pattern a node `type` must match; also in `graph.schema.json`. */
export const TYPE_PATTERN = /^[^:/\s]+:[^:/\s]+$/;

export type DefinitionId = Pick<NodeDefinition, 'context' | 'category' | 'name'>;

export function isStructuralType(type: string): boolean {
  return STRUCTURAL_TYPES.includes(type);
}

/** True for `core:subnet` and `core:forEach`: a node type that holds an inline graph. */
export function isSubnetType(type: string): boolean {
  return SUBNET_TYPES.includes(type);
}

export function isBoundaryType(type: string): boolean {
  return BOUNDARY_TYPES.includes(type);
}

/**
 * The structural types written as definitions for one context, for a host that
 * lists them beside its own (a palette, a port lookup). They only describe:
 * evaluators give these types their meaning without looking them up.
 */
export function structuralDefinitions(context: string): NodeDefinition[] {
  const value = [{ name: 'value', type: 'any' }];
  return [
    { context, category: CORE_CATEGORY, name: 'subnet', description: 'A node that contains a graph' },
    {
      context, category: CORE_CATEGORY, name: 'forEach', icon: 'repeat',
      inputs: [{ name: 'items', type: 'json' }],
      description: 'A node that runs the graph it contains once per item'
    },
    { context, category: CORE_CATEGORY, name: 'graphInput', outputs: value, description: 'An input port of the enclosing graph' },
    { context, category: CORE_CATEGORY, name: 'graphOutput', inputs: value, outputs: value, description: 'An output port of the enclosing graph' },
    { context, category: CORE_CATEGORY, name: 'graphProp', outputs: value, description: 'A parameter of the enclosing graph' }
  ];
}

export function isNodeType(type: unknown): type is string {
  return typeof type === 'string' && TYPE_PATTERN.test(type);
}

/** Split a node type into its category and name. Throws unless it is `category:name`. */
export function parseType(type: string): { category: string; name: string } {
  if (!isNodeType(type)) throw new Error(`Node type "${type}" is not "category:name"`);
  const at = type.indexOf(':');
  return { category: type.slice(0, at), name: type.slice(at + 1) };
}

/** The `type` an instance of a definition carries: `category:name`. */
export function definitionType(definition: Pick<NodeDefinition, 'category' | 'name'>): string {
  return `${definition.category}:${definition.name}`;
}

/** A definition's identity as one string, `context:category:name`, for maps and messages. */
export function definitionKey(definition: DefinitionId): string {
  return `${definition.context}:${definition.category}:${definition.name}`;
}

/** The key of the definition a node of `type` names in `context`. */
export function typeKey(context: string, type: string): string {
  return `${context}:${type}`;
}

/** What is wrong with a definition's identity on its own, if anything. */
function identityProblem(definition: DefinitionId & { graph?: unknown }): string | undefined {
  const key = definitionKey(definition);
  if (!definition.context || /[:/\s]/.test(definition.context) || !isNodeType(definitionType(definition))) {
    return `Definition "${key}" needs a context, a category and a name, none containing ":", "/" or spaces`;
  }
  if (definition.category === CORE_CATEGORY && (!isStructuralType(definitionType(definition)) || definition.graph !== undefined)) {
    return `Definition "${key}" uses the "core" category, which is reserved for the structural types`;
  }
  return undefined;
}

/**
 * Index definitions by identity. Two definitions with one identity are an error,
 * as is a definition whose identity cannot be written as a node type or that
 * adds a type to the `core` category.
 */
export function indexDefinitions<D extends DefinitionId>(definitions: readonly D[]): Map<string, D> {
  const index = new Map<string, D>();
  for (const definition of definitions) {
    const key = definitionKey(definition);
    const problem = identityProblem(definition);
    if (problem) throw new Error(problem);
    if (index.has(key)) throw new Error(`Duplicate definition "${key}"`);
    index.set(key, definition);
  }
  return index;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a).filter(k => (a as any)[k] !== undefined);
  if (keys.length !== Object.keys(b).filter(k => (b as any)[k] !== undefined).length) return false;
  return keys.every(k => sameValue((a as any)[k], (b as any)[k]));
}

/**
 * The stored form of a graph's definitions: one table at the root. Definitions
 * found inside a definition's own graph are moved up into it, however deep.
 * The same definition met twice is kept once; two different definitions with
 * one identity are an error.
 */
export function hoistDefinitions<G extends Graph>(graph: G): G {
  const table: NodeDefinition[] = [];
  const index = new Map<string, NodeDefinition>();
  let nested = false;

  const add = (definitions: NodeDefinition[]): void => {
    const seen = new Set<string>();
    const flat = definitions.map(definition => {
      if (!definition.graph?.definitions) return definition;
      nested = true;
      const { definitions: _inner, ...inner } = definition.graph;
      return { ...definition, graph: inner as Graph };
    });
    flat.forEach((definition, i) => {
      const key = definitionKey(definition);
      const known = index.get(key);
      if (seen.has(key) || (known && !sameValue(known, definition))) throw new Error(`Duplicate definition "${key}"`);
      seen.add(key);
      if (!known) {
        index.set(key, definition);
        table.push(definition);
      }
      const inner = definitions[i].graph?.definitions;
      if (inner) add(inner);
    });
  };

  add(graph.definitions ?? []);
  return nested ? { ...graph, definitions: table } : graph;
}

/** The context a child of `node` resolves its type in, given the one `node` itself sits in. */
function contextOf(node: Pick<Node, 'context'>, inherited: string): string {
  return node.context || inherited;
}

/**
 * The definition stored in `graph.definitions` that a node is an instance of.
 * `context` is the node's effective context when it is not the graph's own.
 */
export function findDefinition(
  graph: Graph,
  node: Pick<Node, 'type' | 'context'>,
  context: string = graph.context ?? ''
): NodeDefinition | undefined {
  const effective = contextOf(node, context);
  return (graph.definitions ?? []).find(d => d.context === effective && definitionType(d) === node.type);
}

export type TypeIssueCode = 'INVALID_TYPE' | 'UNKNOWN_TYPE' | 'DUPLICATE_DEFINITION' | 'INVALID_DEFINITION';

export interface TypeIssue {
  code: TypeIssueCode;
  /** Path of the offending node; absent for an issue with the definition table itself. */
  node?: string;
  /** The definition a node was found in, as `context:category:name`, when it is not in the graph proper. */
  definition?: string;
  message: string;
}

export interface CheckTypesOptions {
  /** Definitions the host supplies (its built-ins), in the same shape as stored ones. */
  definitions?: readonly (DefinitionId & { graph?: Graph })[];
}

/**
 * Check every node type in a graph before anything runs: each must be
 * `category:name` and name a structural type or a definition known in the
 * node's effective context, and no two definitions may share an identity.
 *
 * A stored definition with no `graph` only describes a node, so it may repeat
 * the identity of a host-supplied one; a stored definition with a `graph` may not.
 */
export function checkTypes(graph: Graph, options: CheckTypesOptions = {}): TypeIssue[] {
  const issues: TypeIssue[] = [];
  const table = (definitions: NodeDefinition[]): NodeDefinition[] => {
    try {
      return hoistDefinitions({ nodes: [], edges: [], definitions }).definitions ?? [];
    } catch (error) {
      issues.push({ code: 'DUPLICATE_DEFINITION', message: (error as Error).message });
      return [];
    }
  };
  const stored = table(graph.definitions ?? []);
  const host = table((options.definitions ?? []) as NodeDefinition[]);

  const known = new Map<string, DefinitionId>();
  const register = (definitions: readonly DefinitionId[], supplied: boolean): void => {
    const seen = new Set<string>();
    for (const definition of definitions) {
      const key = definitionKey(definition);
      const problem = identityProblem(definition);
      if (problem) {
        issues.push({ code: 'INVALID_DEFINITION', definition: key, message: problem });
        continue;
      }
      const repeatsHost = !supplied && known.has(key);
      if (seen.has(key) || (repeatsHost && (definition as NodeDefinition).graph !== undefined)) {
        issues.push({ code: 'DUPLICATE_DEFINITION', definition: key, message: `Duplicate definition "${key}"` });
        continue;
      }
      seen.add(key);
      // A stored description of a host definition leaves the host's one in force.
      if (!repeatsHost) known.set(key, definition);
    }
  };
  register(host, true);
  register(stored, false);

  const visit = (nodes: Node[], context: string, path: string, definition?: string): void => {
    for (const node of nodes) {
      const at = `${path}/${node.name}`;
      const where = definition ? ` in definition "${definition}"` : '';
      if (!isNodeType(node.type)) {
        issues.push({ code: 'INVALID_TYPE', node: at, definition, message: `Node "${at}"${where} has type "${node.type}", which is not "category:name"` });
      } else if (!isStructuralType(node.type) && !known.has(typeKey(contextOf(node, context), node.type))) {
        const key = typeKey(contextOf(node, context), node.type);
        issues.push({ code: 'UNKNOWN_TYPE', node: at, definition, message: `Node "${at}"${where} has type "${node.type}", but no definition "${key}" exists` });
      }
      if (node.nodes) visit(node.nodes, contextOf(node, context), at, definition);
    }
  };
  visit(graph.nodes ?? [], graph.context ?? '', '');
  for (const definition of [...host, ...stored]) {
    if (definition.graph && known.get(definitionKey(definition)) === definition) {
      visit(definition.graph.nodes ?? [], definition.graph.context || definition.context, '', definitionKey(definition));
    }
  }
  return issues;
}

/** Throw the first problem {@link checkTypes} finds. */
export function assertTypes(graph: Graph, options: CheckTypesOptions = {}): void {
  const issues = checkTypes(graph, options);
  if (issues.length) throw new Error(issues[0].message);
}
