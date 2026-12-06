# @fbp/spec

Storage specification and manipulation API for flow-based programming graphs.

## Table of Contents

1. [Overview](#overview)
2. [Design Philosophy](#design-philosophy)
3. [Storage Schema](#storage-schema)
4. [Normative Rules](#normative-rules)
5. [Evaluation Models](#evaluation-models)
6. [Renderer Types](#renderer-types)
7. [API Reference](#api-reference)
8. [Examples](#examples)
9. [Migration Guide](#migration-guide)

---

## Overview

This package provides a two-layer type system for flow-based programming graphs:

| Layer | Purpose | File |
|-------|---------|------|
| **Storage** | Minimal canonical format for persistence | `types.ts` |
| **Renderer** | Extended types with derived data for UI | `renderer.ts` |
| **API** | Pure functions for graph manipulation | `api.ts` |

The storage layer is designed for content-addressable storage (merkle trees) where each graph state can be uniquely hashed.

---

## Design Philosophy

### Boundary Nodes as Single Source of Truth

Traditional graph formats store interface definitions in two places:
1. `inputs/outputs/props` arrays on the node/graph
2. Boundary nodes inside subnets

This dual representation causes sync bugs when one is updated without the other.

**This spec eliminates the problem by using boundary nodes as the ONLY source of truth.**

The `inputs/outputs/props` arrays are:
- **NOT stored** in the storage format
- **Derived at runtime** from boundary nodes
- **Cached** in the renderer layer for performance

### Boundary Node Design

Boundary nodes use a **property-based approach** that separates the tree key (storage identifier) from the semantic name (port/prop name):

| Node Type | Purpose | Key Example | Properties |
|-----------|---------|-------------|------------|
| `core:graphInput` | Input port | `input_a` | `portName: "a"`, `dataType: "number"` |
| `core:graphOutput` | Output port | `output_result` | `portName: "result"`, `dataType: "number"` |
| `core:graphProp` | Configuration property | `prop_threshold` | `propName: "threshold"`, `dataType: "number"`, `default: 0.5` |

**Key benefits:**
- The node's `type` property identifies it as a boundary node (no prefix parsing needed)
- The port/prop name is stored as a property, allowing flexible renaming without moving the node
- Clean separation between tree structure and semantic meaning

### Subnets and Promoted Parameters

A subnet is a node (type `core:subnet`) with child `nodes` and its own `edges`. Nothing about its interface is stored on it: `derivePorts` and `derivePropDefinitions` read it from the boundary nodes inside.

A **promoted parameter** is a `core:graphProp` inside the subnet. Besides `propName`, `dataType` and `default` it may carry `options`, `schema` (e.g. `minimum` / `maximum`), `required`, and the form metadata `label`, `description`, `group`, `order` and `row`. An inner node takes the parameter by reference, and the value set from outside is an ordinary prop on the subnet node, stored only when it differs from the default:

```json
{
  "name": "pricing",
  "type": "core:subnet",
  "props": [{ "name": "rate", "value": 0.5 }],
  "nodes": [
    { "name": "prop_rate", "type": "core:graphProp", "props": [
      { "name": "propName", "value": "rate" },
      { "name": "dataType", "value": "number" },
      { "name": "default", "value": 0.2 },
      { "name": "schema", "value": { "minimum": 0, "maximum": 1 } },
      { "name": "label", "value": "Tax rate" }
    ] },
    { "name": "rate", "type": "const:number", "props": [
      { "name": "value", "value": { "ref": "./prop_rate" } }
    ] }
  ],
  "edges": []
}
```

A subnet nested in another promotes again one level up: the inner subnet's `rate` prop refers to a `core:graphProp` of the outer one.

```typescript
import {
  createSubnet, promoteParam, unpromoteParam, derivePorts, derivePropDefinitions,
  subnetToDefinition, paramsSchema, paramsLayout, paramValues, setParam, getNode
} from '@fbp/spec';

// Collapse nodes into a subnet; wires crossing the selection become ports
let graph = createSubnet(flat, '/', 'pricing', ['rate', 'calc', 'total']);

// Promote the inner node's prop; its definition and current value come along
graph = promoteParam(graph, '/pricing/rate', 'value', {
  definition: { name: 'value', type: 'number', schema: { minimum: 0, maximum: 1 } },
  as: 'rate', label: 'Tax rate', group: 'Tax'
});

const subnet = getNode(graph, '/pricing');
derivePorts(subnet);                    // { inputs: [{ name: 'a' }], outputs: [{ name: 'sum' }] }
const defs = derivePropDefinitions(subnet); // [{ name: 'rate', type: 'number', default: 0.2, ... }]

graph = setParam(graph, '/pricing', defs[0], 0.5);  // validated, stored only if not the default
graph = unpromoteParam(graph, '/pricing', 'rate');  // inner node keeps 0.5

// A finished subnet becomes a reusable node definition (digital asset)
const definition = subnetToDefinition(subnet, { context: 'js', category: 'shop', name: 'pricing' });
```

### For each: a subnet run once per item

`core:forEach` (`FOR_EACH`) is a subnet with one input of its own, `items` (a list). The evaluator runs the graph inside it once per item, in order, and gives each output as a list with one value per item (`null` where an item's output took no value). An empty list gives empty lists.

Inside it, per item:

| Boundary node | Value |
| --- | --- |
| `core:graphInput` named `item`, `index`, `total`, `key` or `seed` | The item, its zero-based position, the number of items, its key (its position, or the field the `key` prop names, which must be unique) and a seed. These are not ports of the forEach. |
| Any other `core:graphInput` | The wire from outside, the same for every item. |
| `core:graphProp` | The item's field of that name, else `item.attributes[name]`, else the value set on the forEach node, else the default. The `bind` prop (`{ floors: 'attributes.levels' }`) names another path of the item for a parameter. |

`seed` exists only when the forEach has a `seed` prop (a safe integer); each item's seed is `itemSeed(seed, index)`, an unsigned 32-bit hash that is the same in every host. A required parameter with no value, or a `number`, `string` or `boolean` parameter given another type, is an error naming the item and the parameter. `seed`, `key` and `bind` are the forEach's own props, so its graph may not promote a parameter with one of those names.

Nodes are pure, so an inner node that reads no iteration value, no parameter and no `volatile` node gives the same result for every item and is run once. A forEach may hold another, and the cycle and reference rules are those of a subnet.

A copy stamp is this pattern: `items` is a list of points, the inner graph builds one thing, and each point's attributes are the parameters of that build.

```ts
import { derivePorts, emptyForEach, FOR_EACH, itemSeed } from '@fbp/spec';

const each = emptyForEach('each');   // { type: 'core:forEach', nodes: [item -> result] }
derivePorts(each);                   // { inputs: [{ name: 'items' }], outputs: [{ name: 'result' }] }
itemSeed(42, 3);                     // the seed item 3 gets under seed 42
```

### Node types and definition identity

One rule for every consumer (stores, evaluators, editors):

- A definition's identity is `(context, category, name)`. `context` says where it runs (`js`, `web`, `audio`, ...); none of the three may contain `:` or whitespace.
- A node's `type` is always `category:name`, built-ins included. It names the definition with that category and name in the node's effective context (its own `context`, else the nearest enclosing one). A bare name such as `subnet` or `add` is not a type.
- The format itself defines five structural types, in every context: `core:subnet`, `core:forEach`, `core:graphInput`, `core:graphOutput` and `core:graphProp` (`SUBNET`, `FOR_EACH`, `GRAPH_INPUT`, `GRAPH_OUTPUT`, `GRAPH_PROP`). The `core` category is reserved for them.
- A stored graph has one `definitions` table, at its root. Definitions found inside a definition's own graph are hoisted into it (`hoistDefinitions`), on store and when an evaluator loads the graph. Definitions are data in that table, not nodes and not a context of their own.
- A host's built-ins are `NodeDefinition`s of the same shape, one set per context, handed to the evaluator beside the stored table.
- A node's `name` is only its address in its parent scope. It never finds a type.
- Two definitions with one identity are an error, and a type that names no definition fails validation before anything is evaluated (`checkTypes`, `assertTypes`).

```ts
import { checkTypes, definitionType, parseType, SUBNET } from '@fbp/spec';

parseType('math:add');                 // { category: 'math', name: 'add' }
definitionType({ category: 'math', name: 'add' }); // 'math:add'
checkTypes(graph, { definitions: hostDefinitions }); // [] when every type is known
```

### Definitions: a subnet as a node type

`defineSubnet` stores a finished subnet once, in the graph's `definitions`, and replaces it with an instance: a plain node whose `type` is `category:name` and whose props are the parameter values it had. More instances are ordinary nodes of that type. The evaluator finds the definition in the graph and runs its inner graph with the instance's inputs and props, the same way it runs an inline subnet.

```typescript
import { defineSubnet, findDefinition, instanceToSubnet, insertNode } from '@fbp/spec';

graph = defineSubnet(graph, '/pricing', { context: 'js', category: 'shop', name: 'pricing' });
// graph.nodes:       [..., { name: 'pricing', type: 'shop:pricing', props: [{ name: 'rate', value: 0.5 }] }]
// graph.definitions: [{ context: 'js', category: 'shop', name: 'pricing', inputs, outputs, props, graph: { nodes, edges } }]

graph = insertNode(graph, '/', { name: 'sale', type: 'shop:pricing' }); // a second instance

findDefinition(graph, getNode(graph, '/sale')); // the stored definition
graph = instanceToSubnet(graph, '/sale');       // back to an editable inline subnet (the definition stays)
```

A definition stands alone: `defineSubnet` rewrites absolute references inside it as relative ones and throws when an inner node refers to something outside the subnet (promote that to a parameter first).


#### Parameter panels

A parameter panel is a form over a node's `PropDef[]`. `paramsSchema(defs)` is its data schema (a JSON Schema, with the panel hints under `x-ui` for `json-schema-to-blocks`) and `paramsLayout(defs)` its UI schema: each `group` is a section, and parameters of a section sharing a `row` sit side by side.

| Stored on the `core:graphProp` | Data schema (`paramsSchema`) | UI schema (`paramsLayout`) |
|---|---|---|
| `propName`, `dataType` | property name, `type` | field |
| `default`, `options`, `schema`, `required` | `default`, `enum`, `minimum` / `maximum` ..., `required` | |
| `label`, `description` | `title`, `description`, `x-ui.label` | |
| `group` | `x-ui.props.group` | section title |
| `row` | `x-ui.props.row` | fields on one row |
| `order` | `x-ui.order` | position |

```typescript
paramsLayout(defs);
// { sections: [
//   { title: 'Name', rows: [['title'], ['firstName', 'lastName']] },
//   { title: 'Details', rows: [['age']] },
//   { rows: [['notes']] }
// ] }

paramValues(node, defs);            // stored props over defaults
setParam(graph, '/contact', def, value);
```

### Path-Based Identity

Nodes are identified by their path from the root:

```
/                     # Root scope
/add1                 # Root-level node named "add1"
/subnet1/add1         # Node "add1" inside "subnet1"
/subnet1/nested/add1  # Deeply nested node
```

### Per-Scope Edges

Edges are stored within the scope they belong to, not globally. This means:
- Root-level edges are in `graph.edges`
- Subnet edges are in `node.edges` (inside the subnet node)

This matches the filesystem mental model where each "folder" (node with children) contains its own connections.

---

## Storage Schema

Proposed, not yet implemented: canonical form, per-node hashes, addressing, renderer nesting and per-product block contracts are in [docs/storage-and-rendering.md](docs/storage-and-rendering.md).

### Graph

The top-level container for a flow-based program.

```typescript
interface Graph {
  name?: string;              // Optional graph name
  nodes: Node[];              // Root-level nodes
  edges: Edge[];              // Root-level edges
  definitions?: NodeDefinition[];  // Inline node type definitions
  meta?: NodeMeta;            // Optional metadata
}
```

**Required fields:** `nodes`, `edges`

**Note:** No `inputs`, `outputs`, or `props` arrays. The graph's interface is defined by boundary nodes at the root level.

### Node

A node instance in the graph.

```typescript
interface Node {
  name: string;               // Unique within parent scope
  type: string;               // References a NodeDefinition
  meta?: NodeMeta;            // Position and metadata
  props?: PropValue[];        // Property values for this instance
  nodes?: Node[];             // Child nodes (makes this a subnet)
  edges?: Edge[];             // Edges within this scope
}
```

**Required fields:** `name`, `type`

**Subnet detection:** A node with `nodes` array is a subnet. Its interface is defined by its internal boundary nodes (nodes with type `core:graphInput`, `core:graphOutput`, or `core:graphProp`).

### Edge

A connection between two ports within the same scope.

```typescript
interface Edge {
  src: PortRef;               // Source (output port)
  dst: PortRef;               // Destination (input port)
  channel?: string;           // Optional channel (default: "main")
}

interface PortRef {
  node: string;               // Node name within scope
  port: string;               // Port name
}
```

**Required fields:** `src`, `dst`

**Scope rule:** Both `src.node` and `dst.node` must be nodes within the same scope. No cross-scope edges.

### PropValue

A property value on a node instance.

```typescript
interface PropValue {
  name: string;               // Property name
  type?: string;              // Optional data type shorthand
  value?: any;                // Any JSON value, or a Ref
}

interface Ref {
  ref: string;                // Path of the node the value comes from
}
```

**Required fields:** `name`

**References:** A value of `{ ref: '<path>' }` takes the value of another node. The path is absolute (`/pricing/prop_rate`) or relative to the scope of the node holding the prop (`./prop_rate` is a sibling, `../prop_rate` is one scope up). A `.prop` suffix names one prop of the target (`/camera.focus`). Relative references survive their subnet being renamed, moved or reused; `renameNode` and `moveNode` rewrite the references that point at the node they change.

**Literals:** A value of `{ literal: <json> }` is that JSON, verbatim. It is never read as a reference and never unwrapped twice, so `{ literal: { ref: 'body' } }` is the object `{ ref: 'body' }` and `{ literal: { literal: 1 } }` is `{ literal: 1 }`. Only a value whose single key is `ref` (a string) or `literal` needs it; every other value is stored as it is. `storedValue(json)` wraps exactly those, `plainValue(stored)` unwraps, and validation and the evaluator see the content. A definition's `default` is plain JSON, never wrapped. `paramValues(node, defs)` gives values in stored form, so what a panel reads it can pass back to `setParam` unchanged; `paramValues(node, defs, resolve)` gives what the node receives. The content hash covers the stored form.

**Unwired inputs:** An input with no wire takes the node's prop of the same name, resolved like any prop (so `{ ref }` and `{ literal }` apply). The order is: the wire, then the same-named prop, then the definition's `default` for a prop of that name, then absent. A prop or default that is `null` (or `{ literal: null }`) counts as not there. A value typed on an input is therefore stored as a prop named after the input, and a required input is satisfied by a wire or by such a value. `unwiredInput(node, port, defs)` gives the stored value an unwired input takes. On a subnet the same holds for its derived inputs, ahead of the `core:graphInput` default.

### NodeMeta

Position and metadata for visual layout.

```typescript
interface NodeMeta {
  x?: number;                 // X coordinate
  y?: number;                 // Y coordinate
  description?: string;       // Human-readable description
}
```

All fields are optional.

### NodeDefinition

Definition of a reusable node type (like a class).

```typescript
interface NodeDefinition {
  type: string;               // Unique identifier (e.g., "math:add")
  context?: string;           // Namespace (e.g., "math", "ui")
  category?: string;          // Palette category
  inputs?: PortDef[];         // Input port definitions
  outputs?: PortDef[];        // Output port definitions
  props?: PropDef[];          // Property definitions
  icon?: string;              // Icon identifier
  description?: string;       // Human-readable description
}
```

**Required fields:** `type`

### PortDef

A port definition on a node type.

```typescript
interface PortDef {
  name: string;               // Port name
  type?: string;              // Data type (e.g., "string", "number", "any")
  multi?: boolean;            // If true, accepts multiple connections
  description?: string;       // Human-readable description
}
```

**Required fields:** `name`

### PropDef

A property definition on a node type.

```typescript
interface PropDef {
  name: string;               // Property name
  type?: string;              // Data type
  default?: any;              // Default value
  description?: string;       // Human-readable description
}
```

**Required fields:** `name`

---

## Normative Rules

These rules define the semantics of the storage format:

### Rule 1: Boundary Nodes ARE the Interface

Boundary nodes (nodes with type `core:graphInput`, `core:graphOutput`, or `core:graphProp`) define a subnet's ports. There are no separate `inputs/outputs/props` arrays in the storage format.

**Derivation:** At runtime, iterate over a scope's nodes and extract those with boundary types. The port/prop name is the `portName` or `propName` property when set, else the boundary node's own name (`boundaryName`). The evaluator, validation and `derivePorts` all use this one rule.

### Rule 2: Edges are Per-Scope

Each node with children stores its own `edges` array. Edges only connect nodes within the same scope.

**Invalid:** An edge from `/subnet1/nodeA` to `/subnet2/nodeB`
**Valid:** An edge from `nodeA` to `nodeB` within the same scope

### Rule 3: Path-Based Identity

A node's identity is its path from the root. Renaming or moving a node changes its identity. References must be updated by tooling.

**Path format:** `/` for root, `/name` for root-level, `/parent/child` for nested

### Rule 4: Minimal Storage

Only store what's needed to reconstruct the graph. Derived data (like port arrays) is computed at runtime.

**Stored:** Boundary nodes, edges, property values
**Derived:** `inputs/outputs/props` arrays, computed layouts

### Rule 5: Selective Emission

A node may emit packets on any subset of its declared output ports when it fires. A declared port that does not emit means the branch behind it is not taken: downstream nodes wired only to that port never receive input and never fire. This is how conditionals work in FBP — which port fired IS the branch decision.

Two consequences for any conforming evaluator:

- **Undeclared ports are a design-time error.** An edge whose source port is not among the source node's declared ports (from `NodeDefinition.outputs`, or a subnet's `core:graphOutput` boundary nodes per Rule 1) is invalid and must be rejected when the graph is validated, not discovered mid-run.
- **Completion cannot require every output.** A graph's result is whichever `core:graphOutput` boundary nodes materialized; outputs downstream of an unfired port legitimately never materialize.

---

## Evaluation Models

This spec defines the *storage format*, independent of how a graph is evaluated. Two classic evaluation models exist for flow graphs:

| Model | Direction | Firing rule |
|-------|-----------|-------------|
| **Eager** (push, data-driven) | Inputs → outputs | A node fires when all of its connected input ports have received packets |
| **Lazy** (pull, demand-driven) | Outputs → inputs | Evaluation starts from the demanded outputs; a node fires only when a downstream consumer demands its result |

Both models operate on the same stored graph: the format carries no evaluation-model assumptions. Note that lazy evaluation is not what makes conditionals possible — demand is traced through the graph's wiring before any data exists, so a lazy evaluator demands both branches of a conditional just as an eager one reaches them. Data-dependent branching comes from **selective emission** (Rule 5) under either model: a node emits on the port it selects, and only that subtree proceeds.

The Constructive graph execution engine implements the **eager** model with selective emission. Its engine-specific semantics — quiescent completion, the `GRAPH_STALLED` failure for a graph that settles with no materialized output, and watchdog/timeout behavior — live outside this spec; see the `fbp-architecture` skill and constructive-planning#1770.

---

## Renderer Types

The renderer layer extends storage types with derived data and runtime state.

### RuntimeNode

A node with derived port information.

```typescript
interface RuntimeNode extends Node {
  inputs?: PortDef[];         // Derived from graphInput boundary nodes
  outputs?: PortDef[];        // Derived from graphOutput boundary nodes
  props?: PropDef[];          // Derived from graphProp boundary nodes
  nodes?: RuntimeNode[];      // Children with derived data
}
```

### RuntimeGraph

A graph with derived port information.

```typescript
interface RuntimeGraph extends Graph {
  inputs?: PortDef[];         // Derived from graphInput boundary nodes
  outputs?: PortDef[];        // Derived from graphOutput boundary nodes
  props?: PropDef[];          // Derived from graphProp boundary nodes
  nodes: RuntimeNode[];       // Nodes with derived data
}
```

### ViewState

Camera/viewport state for the canvas.

```typescript
interface ViewState {
  pan: { x: number; y: number };  // Pan offset
  zoom: number;                    // Zoom level (1.0 = 100%)
}
```

### SelectionState

Current selection in the editor.

```typescript
interface SelectionState {
  nodeIds: Set<string>;       // Selected node names
  edgeIds: Set<string>;       // Selected edge identifiers
}
```

### EditorState

Complete editor state for a single view/tab.

```typescript
interface EditorState {
  graph: RuntimeGraph;                    // Graph with derived ports
  definitions: Map<string, NodeDefinition>;  // Type definitions
  cwd: string;                            // Current scope path
  view: ViewState;                        // Viewport state
  selection: SelectionState;              // Selection state
  connecting: ConnectingState;            // Edge creation state
  boxSelect: BoxSelectState;              // Marquee selection state
  clipboard: ClipboardState;              // Copy/paste buffer
}
```

### Multi-Tab Support (Future)

```typescript
interface ViewProcess {
  pid: string;                // Process identifier
  cwd: string;                // Current working directory
  view: ViewState;            // Per-tab viewport
  selection: SelectionState;  // Per-tab selection
}

interface MultiTabEditorState {
  data: GraphData;                        // Shared graph data
  processes: Map<string, ViewProcess>;    // Per-tab state
  activeProcessId: string;                // Active tab
  clipboard: ClipboardState;              // Shared clipboard
}
```

---

## API Reference

All API functions are pure and immutable - they return new graphs without modifying the original.

### Path Utilities

#### `parsePath(path: string): string[]`

Parse a path string into segments.

```typescript
parsePath('/')           // []
parsePath('/foo')        // ['foo']
parsePath('/foo/bar')    // ['foo', 'bar']
```

#### `joinPath(segments: string[]): string`

Join path segments into a path string.

```typescript
joinPath([])             // '/'
joinPath(['foo'])        // '/foo'
joinPath(['foo', 'bar']) // '/foo/bar'
```

#### `getParentPath(path: string): string`

Get the parent scope path.

```typescript
getParentPath('/')           // '/'
getParentPath('/foo')        // '/'
getParentPath('/foo/bar')    // '/foo'
```

#### `getNodeName(path: string): string | null`

Get the node name from a path.

```typescript
getNodeName('/')           // null
getNodeName('/foo')        // 'foo'
getNodeName('/foo/bar')    // 'bar'
```

#### `isRootPath(path: string): boolean`

Check if a path is the root.

```typescript
isRootPath('/')    // true
isRootPath('/foo') // false
```

### Node Operations

#### `insertNode(graph: Graph, scopePath: string, node: Node): Graph`

Insert a node at a scope.

```typescript
const newGraph = insertNode(graph, '/', { 
  name: 'add1', 
  type: 'math:add' 
});

// Insert into a subnet
const newGraph = insertNode(graph, '/subnet1', { 
  name: 'multiply1', 
  type: 'math:multiply' 
});
```

#### `removeNode(graph: Graph, nodePath: string): Graph`

Remove a node and any connected edges.

```typescript
const newGraph = removeNode(graph, '/add1');
const newGraph = removeNode(graph, '/subnet1/multiply1');
```

#### `renameNode(graph: Graph, nodePath: string, newName: string): Graph`

Rename a node and update all edge references.

```typescript
const newGraph = renameNode(graph, '/add1', 'adder');
```

#### `moveNode(graph: Graph, fromPath: string, toScopePath: string): Graph`

Move a node to a different scope.

```typescript
// Move from root to inside subnet1
const newGraph = moveNode(graph, '/add1', '/subnet1');
```

### Property Operations

#### `setProps(graph: Graph, nodePath: string, props: PropValue[]): Graph`

Set or merge properties on a node.

```typescript
const newGraph = setProps(graph, '/add1', [
  { name: 'a', value: 5 },
  { name: 'b', value: 10 }
]);
```

#### `getProps(graph: Graph, nodePath: string): PropValue[]`

Get properties from a node.

```typescript
const props = getProps(graph, '/add1');
// [{ name: 'a', value: 5 }, { name: 'b', value: 10 }]
```

#### `removeProp(graph: Graph, nodePath: string, propName: string): Graph`

Remove a property from a node.

```typescript
const newGraph = removeProp(graph, '/add1', 'a');
```

### Edge Operations

#### `addEdge(graph: Graph, scopePath: string, edge: Edge): Graph`

Add an edge at a scope.

```typescript
const newGraph = addEdge(graph, '/', {
  src: { node: 'input1', port: 'value' },
  dst: { node: 'add1', port: 'a' }
});
```

#### `removeEdge(graph: Graph, scopePath: string, src: PortRef, dst: PortRef): Graph`

Remove an edge.

```typescript
const newGraph = removeEdge(graph, '/',
  { node: 'input1', port: 'value' },
  { node: 'add1', port: 'a' }
);
```

### Query Helpers

#### `getNode(graph: Graph, path: string): Node | null`

Get a node by path.

```typescript
const node = getNode(graph, '/subnet1/add1');
```

#### `getNodes(graph: Graph, scopePath: string): Node[]`

Get all nodes at a scope.

```typescript
const rootNodes = getNodes(graph, '/');
const subnetNodes = getNodes(graph, '/subnet1');
```

#### `getEdges(graph: Graph, scopePath: string): Edge[]`

Get all edges at a scope.

```typescript
const rootEdges = getEdges(graph, '/');
const subnetEdges = getEdges(graph, '/subnet1');
```

#### `findNodes(graph: Graph, predicate: (node, path) => boolean): Array<{node, path}>`

Find nodes recursively matching a predicate.

```typescript
const addNodes = findNodes(graph, (node) => node.type === 'math:add');
// [{ node: {...}, path: '/add1' }, { node: {...}, path: '/subnet1/add2' }]
```

#### `findBoundaryNodes(graph: Graph, scopePath: string): { inputs, outputs, props }`

Find boundary nodes at a scope.

```typescript
const boundary = findBoundaryNodes(graph, '/subnet1');
// {
//   inputs: [{ name: 'input_a', type: 'core:graphInput', props: [{ name: 'portName', value: 'a' }] }],
//   outputs: [{ name: 'output_result', type: 'core:graphOutput', props: [{ name: 'portName', value: 'result' }] }],
//   props: [{ name: 'prop_mode', type: 'core:graphProp', props: [{ name: 'propName', value: 'mode' }] }]
// }
```

#### `hasNode(graph: Graph, path: string): boolean`

Check if a node exists.

```typescript
if (hasNode(graph, '/subnet1/add1')) {
  // node exists
}
```

#### `countNodes(graph: Graph): number`

Count all nodes recursively.

```typescript
const total = countNodes(graph); // 42
```

### Metadata Operations

#### `setMeta(graph: Graph, nodePath: string, meta: Partial<NodeMeta>): Graph`

Set metadata on a node.

```typescript
const newGraph = setMeta(graph, '/add1', { description: 'Adds two numbers' });
```

#### `setPosition(graph: Graph, nodePath: string, x: number, y: number): Graph`

Set position of a node.

```typescript
const newGraph = setPosition(graph, '/add1', 100, 200);
```

---

### Content hashes and storage

A graph is a tree in the sense of [`@fbp/tree`](../tree): children under `nodes`, addressed by path. Its hashes and stored form come from that package; the spec adds the order of the lists it treats as sets.

```typescript
import { changedPaths, createStorage, hashOf } from '@fbp/spec';
import { memoryBackend } from '@fbp/tree';

hashOf(graph); // SHA-256 hex, covers the whole graph including `definitions`
changedPaths(before, after); // ['/sum', '/'] - a changed child before its parent

const storage = createStorage(memoryBackend()); // or a directory, or backends mounted by path
await storage.save('main', graph); // returns hashOf(graph)
await storage.load('main');
```

**Canonical form.** Before a node is serialized by the `@fbp/tree` rule (sorted keys, children as `[name, hash]` sorted by name), its `props` are sorted by `name`, its `edges` by destination node then destination port (edges into the same port keep their order, which is the order of a multi-input), and the graph's `definitions` by `(context, category, name)`. Empty `props`, `edges` and `nodes` are the same as absent. Everything else, `meta` included, is hashed as written.

### Typed props

Declare a definition's props once; `propsOf` returns a node's values (stored, else default) with the types the declaration implies.

```typescript
import { defineProps, propsOf } from '@fbp/spec';

const props = defineProps([
  { name: 'speed', type: 'number', default: 1 },
  { name: 'mode', type: 'string', options: ['loop', 'once'], default: 'loop' },
  { name: 'label', type: 'string' },
]);

const definition = { context: 'js', category: 'motion', name: 'spin', props };
const { speed, mode, label } = propsOf(node, props); // number, 'loop' | 'once', string | undefined
```

## Examples

### Simple Math Graph

A graph that adds two numbers:

```json
{
  "nodes": [
    { 
      "name": "input_a", 
      "type": "core:graphInput", 
      "meta": { "x": 0, "y": 0 },
      "props": [{ "name": "portName", "value": "a" }, { "name": "dataType", "value": "number" }]
    },
    { 
      "name": "input_b", 
      "type": "core:graphInput", 
      "meta": { "x": 0, "y": 100 },
      "props": [{ "name": "portName", "value": "b" }, { "name": "dataType", "value": "number" }]
    },
    { "name": "add1", "type": "math:add", "meta": { "x": 200, "y": 50 } },
    { 
      "name": "output_result", 
      "type": "core:graphOutput", 
      "meta": { "x": 400, "y": 50 },
      "props": [{ "name": "portName", "value": "result" }, { "name": "dataType", "value": "number" }]
    }
  ],
  "edges": [
    { "src": { "node": "input_a", "port": "value" }, "dst": { "node": "add1", "port": "a" } },
    { "src": { "node": "input_b", "port": "value" }, "dst": { "node": "add1", "port": "b" } },
    { "src": { "node": "add1", "port": "result" }, "dst": { "node": "output_result", "port": "value" } }
  ]
}
```

**Derived interface:** `inputs: [a, b]`, `outputs: [result]` (derived from `portName` properties)

### Subnet Example

A graph with a reusable "double" subnet:

```json
{
  "nodes": [
    { 
      "name": "input_value", 
      "type": "core:graphInput",
      "props": [{ "name": "portName", "value": "value" }]
    },
    {
      "name": "double",
      "type": "core:subnet",
      "nodes": [
        { 
          "name": "input_x", 
          "type": "core:graphInput",
          "props": [{ "name": "portName", "value": "x" }]
        },
        { "name": "mult", "type": "math:multiply", "props": [{ "name": "b", "value": 2 }] },
        { 
          "name": "output_result", 
          "type": "core:graphOutput",
          "props": [{ "name": "portName", "value": "result" }]
        }
      ],
      "edges": [
        { "src": { "node": "input_x", "port": "value" }, "dst": { "node": "mult", "port": "a" } },
        { "src": { "node": "mult", "port": "result" }, "dst": { "node": "output_result", "port": "value" } }
      ]
    },
    { 
      "name": "output_doubled", 
      "type": "core:graphOutput",
      "props": [{ "name": "portName", "value": "doubled" }]
    }
  ],
  "edges": [
    { "src": { "node": "input_value", "port": "value" }, "dst": { "node": "double", "port": "x" } },
    { "src": { "node": "double", "port": "result" }, "dst": { "node": "output_doubled", "port": "value" } }
  ]
}
```

**Subnet interface:** Derived from `input_x` (portName: "x") and `output_result` (portName: "result") inside the subnet.

### Using the API

```typescript
import { 
  insertNode, 
  addEdge, 
  setProps, 
  findBoundaryNodes 
} from '@fbp/spec';

// Start with empty graph
let graph = { nodes: [], edges: [] };

// Add boundary nodes with portName properties
graph = insertNode(graph, '/', { 
  name: 'input_a', 
  type: 'core:graphInput',
  props: [{ name: 'portName', value: 'a' }, { name: 'dataType', value: 'number' }]
});
graph = insertNode(graph, '/', { 
  name: 'input_b', 
  type: 'core:graphInput',
  props: [{ name: 'portName', value: 'b' }, { name: 'dataType', value: 'number' }]
});
graph = insertNode(graph, '/', { 
  name: 'output_result', 
  type: 'core:graphOutput',
  props: [{ name: 'portName', value: 'result' }, { name: 'dataType', value: 'number' }]
});

// Add processing node
graph = insertNode(graph, '/', { name: 'add1', type: 'math:add' });

// Connect edges (reference nodes by their keys)
graph = addEdge(graph, '/', { 
  src: { node: 'input_a', port: 'value' }, 
  dst: { node: 'add1', port: 'a' } 
});
graph = addEdge(graph, '/', { 
  src: { node: 'input_b', port: 'value' }, 
  dst: { node: 'add1', port: 'b' } 
});
graph = addEdge(graph, '/', { 
  src: { node: 'add1', port: 'result' }, 
  dst: { node: 'output_result', port: 'value' } 
});

// Derive interface from boundary nodes
const boundary = findBoundaryNodes(graph, '/');
console.log(boundary.inputs);  // [{ name: 'input_a', portName: 'a', ... }]
console.log(boundary.outputs); // [{ name: 'output_result', portName: 'result', ... }]
```

---

## Schema Validation

The JSON schema (`graph.schema.json`) can be used to validate graphs:

```typescript
import Ajv from 'ajv';
import schema from '@fbp/spec/graph.schema.json';

const ajv = new Ajv();
ajv.addKeyword('x-spec-rules'); // Ajv 8 strict mode rejects unknown keywords
const validate = ajv.compile(schema);

if (!validate(graph)) {
  console.error(validate.errors);
}
```

---

## License

MIT
