---
name: fbp-spec
description: Storage specification and manipulation API for flow-based programming graphs. Use when working with FBP graph storage, manipulating graph data structures, or using the @fbp/spec package.
---

Storage specification and manipulation API for flow-based programming graphs.

## Installation

```bash
pnpm add @fbp/spec
```

## Overview

`@fbp/spec` provides a two-layer type system for flow-based programming graphs:

| Layer | Purpose |
|-------|---------|
| **Storage** | Minimal canonical format for persistence |
| **Renderer** | Extended types with derived data for UI |
| **API** | Pure functions for graph manipulation |

The storage layer is designed for content-addressable storage (merkle trees) where each graph state can be uniquely hashed.

## Design Philosophy

### Boundary Nodes as Single Source of Truth

Traditional graph formats store interface definitions in two places (arrays and boundary nodes), causing sync bugs. This spec eliminates the problem by using boundary nodes as the ONLY source of truth.

The `inputs/outputs/props` arrays are NOT stored in the storage format — they are derived at runtime from boundary nodes and cached in the renderer layer.

### Path-Based Identity

Nodes are identified by their path from the root:

```
/                     # Root scope
/add1                 # Root-level node
/subnet1/add1         # Node inside subnet1
/subnet1/nested/add1  # Deeply nested node
```

### Per-Scope Edges

Edges are stored within the scope they belong to. Root-level edges are in `graph.edges`, subnet edges are in `node.edges`.

## API Reference

All API functions are pure and immutable — they return new graphs without modifying the original.

### Path Utilities

```typescript
import { parsePath, joinPath, getParentPath, getNodeName, isRootPath } from '@fbp/spec';

parsePath('/foo/bar')     // ['foo', 'bar']
joinPath(['foo', 'bar'])  // '/foo/bar'
getParentPath('/foo/bar') // '/foo'
getNodeName('/foo/bar')   // 'bar'
isRootPath('/')           // true
```

### Node Operations

```typescript
import { insertNode, removeNode, renameNode, moveNode } from '@fbp/spec';

// Insert a node at root scope
const newGraph = insertNode(graph, '/', { 
  name: 'add1', 
  type: 'math:add' 
});

// Insert into a subnet
const newGraph = insertNode(graph, '/subnet1', { 
  name: 'multiply1', 
  type: 'math:multiply' 
});

// Remove a node and connected edges
const newGraph = removeNode(graph, '/add1');

// Rename a node (updates edges and prop references)
const newGraph = renameNode(graph, '/add1', 'adder');

// Move a node to a different scope
const newGraph = moveNode(graph, '/add1', '/subnet1');
```

### Property Operations

```typescript
import { setProps, getProps, removeProp } from '@fbp/spec';

const newGraph = setProps(graph, '/add1', [
  { name: 'a', value: 5 },
  { name: 'b', value: 10 }
]);

const props = getProps(graph, '/add1');
// [{ name: 'a', value: 5 }, { name: 'b', value: 10 }]

const newGraph = removeProp(graph, '/add1', 'a');
```

### Edge Operations

```typescript
import { addEdge, removeEdge } from '@fbp/spec';

const newGraph = addEdge(graph, '/', {
  src: { node: 'input1', port: 'value' },
  dst: { node: 'add1', port: 'a' }
});

const newGraph = removeEdge(graph, '/',
  { node: 'input1', port: 'value' },
  { node: 'add1', port: 'a' }
);
```

### Query Helpers

```typescript
import { getNode, getNodes, getEdges, findNodes, findBoundaryNodes, hasNode, countNodes } from '@fbp/spec';

const node = getNode(graph, '/subnet1/add1');
const rootNodes = getNodes(graph, '/');
const rootEdges = getEdges(graph, '/');

const addNodes = findNodes(graph, (node) => node.type === 'math:add');
// [{ node: {...}, path: '/add1' }, { node: {...}, path: '/subnet1/add2' }]

const boundary = findBoundaryNodes(graph, '/subnet1');
// { inputs: [...], outputs: [...], props: [...] }

if (hasNode(graph, '/subnet1/add1')) { /* exists */ }

const total = countNodes(graph);
```

### Metadata Operations

```typescript
import { setMeta, setPosition } from '@fbp/spec';

const newGraph = setMeta(graph, '/add1', { description: 'Adds two numbers' });
const newGraph = setPosition(graph, '/add1', 100, 200);
```

### Subnets and Promoted Parameters

A subnet is a node with child `nodes`; its ports and parameters are derived from the boundary nodes inside it, never stored on it. A promoted parameter is a `core:graphProp` (`propName`, `dataType`, `default`, `options`, `schema`, `required`, and the form metadata `label`, `description`, `group`, `order`, `row`). An inner node takes it with `{ ref: './prop_rate' }`; the value set from outside is a prop on the subnet node, stored only when it differs from the default.

```typescript
import {
  createSubnet, promoteParam, unpromoteParam, derivePorts, derivePropDefinitions,
  deriveInterface, subnetToDefinition, paramsSchema, paramsLayout, paramValues, setParam
} from '@fbp/spec';

// Collapse nodes into a subnet; wires crossing the selection become ports
graph = createSubnet(graph, '/', 'pricing', ['rate', 'calc', 'total']);

// Promote an inner prop to the subnet (again on the subnet's prop to go one level up)
graph = promoteParam(graph, '/pricing/rate', 'value', { definition, as: 'rate', label: 'Tax rate' });

const subnet = getNode(graph, '/pricing');
derivePorts(subnet);                       // { inputs, outputs }
const defs = derivePropDefinitions(subnet); // PropDef[] in panel order

// Parameter panel: data schema (JSON Schema + x-ui hints) and UI schema (sections of rows)
paramsSchema(defs);
paramsLayout(defs);                        // { sections: [{ title?, rows: string[][] }] }
paramValues(subnet, defs);                 // stored props over defaults
graph = setParam(graph, '/pricing', defs[0], 0.5); // validated; defaults are not stored

graph = unpromoteParam(graph, '/pricing', 'rate');
subnetToDefinition(subnet, { context: 'js', category: 'shop', name: 'pricing' }); // digital asset
```

**For each.** `core:forEach` (`FOR_EACH`) is a subnet with one input of its own, `items` (a list). The evaluator runs the graph inside it once per item, in order, and gives each output as a list with one value per item (`null` where an item's output took no value). An empty list gives empty lists.

Inside it, per item:

| Boundary node | Value |
| --- | --- |
| `core:graphInput` named `item`, `index`, `total`, `key` or `seed` | The item, its zero-based position, the number of items, its key (its position, or the field the `key` prop names, which must be unique) and a seed. These are not ports of the forEach. |
| Any other `core:graphInput` | The wire from outside, the same for every item. |
| `core:graphProp` | The item's field of that name, else `item.attributes[name]`, else the value set on the forEach node, else the default. The `bind` prop (`{ floors: 'attributes.levels' }`) names another path of the item for a parameter. |

`seed` exists only when the forEach has a `seed` prop (a safe integer); each item's seed is `itemSeed(seed, index)`, an unsigned 32-bit hash that is the same in every host. A required parameter with no value, or a `number`, `string` or `boolean` parameter given another type, is an error naming the item and the parameter. `seed`, `key` and `bind` are the forEach's own props, so its graph may not promote a parameter with one of those names.

Nodes are pure, so an inner node that reads no iteration value, no parameter and no `volatile` node gives the same result for every item and is run once. A forEach may hold another, and the cycle and reference rules are those of a subnet.

A copy stamp is this pattern: `items` is a list of points, the inner graph builds one thing, and each point's attributes are the parameters of that build.

**Types and identity.** A definition's identity is `(context, category, name)`; every node `type` is `category:name` (never a bare name), looked up in the node's effective context. The structural types are `core:subnet`, `core:forEach`, `core:graphInput`, `core:graphOutput`, `core:graphProp` (`SUBNET`, `FOR_EACH`, `GRAPH_INPUT`, `GRAPH_OUTPUT`, `GRAPH_PROP`), and `core` is reserved for them. A stored graph has one root `definitions` table (`hoistDefinitions` moves nested ones up). A node's `name` never finds a type. Duplicate identities and unknown types are errors before evaluation (`checkTypes`, `assertTypes`; helpers `parseType`, `definitionType`, `definitionKey`, `isNodeType`, `isStructuralType`, `isBoundaryType`).

**Definitions.** `defineSubnet(graph, subnetPath, { context, category, name })` stores the subnet once in `graph.definitions` and replaces it with an instance `{ name, type: 'category:name', props }`; further instances are plain nodes of that type. The evaluator reads `graph.definitions` and runs the definition's inner graph for each instance. `findDefinition(graph, node)` looks an instance's definition up; `instanceToSubnet(graph, nodePath)` turns one instance back into an inline subnet. References inside a definition must stay inside it.


References (`isRef`, `parseRef`, `resolveRef`, `relativeRef`, `findRefs`) are absolute or relative to the holder's scope (`./sibling`, `../outer`), with an optional `.prop` suffix. `renameNode` and `moveNode` rewrite the references pointing at the node they change. The evaluator resolves references and passes a subnet's props to its `core:graphProp` nodes.

A value of `{ literal: <json> }` is that JSON verbatim, never read as a reference or unwrapped twice (`isLiteral`, `plainValue`, `storedValue`); use it for a value shaped like `{ ref }` or `{ literal }`. A boundary node declares the port or parameter named by its `portName` / `propName`, else by its own node name (`boundaryName`).

An unwired input takes the node's prop of the same name, resolved like any prop. Precedence: wire, same-named prop, the definition's default for that name, absent (`unwiredInput(node, port, defs)`).

## Example: Simple Math Graph

```json
{
  "nodes": [
    { 
      "name": "input_a", 
      "type": "core:graphInput", 
      "meta": { "x": 0, "y": 0 },
      "props": [
        { "name": "portName", "value": "a" }, 
        { "name": "dataType", "value": "number" }
      ]
    },
    { 
      "name": "input_b", 
      "type": "core:graphInput", 
      "meta": { "x": 0, "y": 100 },
      "props": [
        { "name": "portName", "value": "b" }, 
        { "name": "dataType", "value": "number" }
      ]
    },
    { 
      "name": "add1", 
      "type": "math:add", 
      "meta": { "x": 200, "y": 50 }
    },
    { 
      "name": "output_sum", 
      "type": "core:graphOutput", 
      "meta": { "x": 400, "y": 50 },
      "props": [
        { "name": "portName", "value": "sum" }, 
        { "name": "dataType", "value": "number" }
      ]
    }
  ],
  "edges": [
    { "src": { "node": "input_a", "port": "value" }, "dst": { "node": "add1", "port": "a" } },
    { "src": { "node": "input_b", "port": "value" }, "dst": { "node": "add1", "port": "b" } },
    { "src": { "node": "add1", "port": "sum" }, "dst": { "node": "output_sum", "port": "value" } }
  ]
}
```

## Normative Rules

1. **Boundary Nodes ARE the Interface** — No separate `inputs/outputs/props` arrays in storage
2. **Edges are Per-Scope** — Each subnet stores its own edges
3. **Path-Based Identity** — Renaming/moving changes identity
4. **Minimal Storage** — Only store what's needed to reconstruct the graph
