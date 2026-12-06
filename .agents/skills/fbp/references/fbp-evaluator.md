---
name: fbp-evaluator
description: Lazy graph evaluator for Flow-Based Programming. Use when evaluating FBP graphs, running dataflow computations, or working with the @fbp/evaluator package.
---

Lazy graph evaluator for Flow-Based Programming.

## Installation

```bash
pnpm add @fbp/evaluator
```

## Overview

`@fbp/evaluator` provides a lazy evaluation engine for FBP graphs. It only evaluates nodes that are needed for the requested output, making it efficient for large graphs where only a subset of nodes contribute to the result.

## Basic Usage

```typescript
import { evaluate } from '@fbp/evaluator';
import type { Graph } from '@fbp/spec';
import type { NodeDefinitionWithImpl } from '@fbp/evaluator';

// Define node implementations
const addDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'add',
  category: 'math',
  inputs: [
    { name: 'a', type: 'number' },
    { name: 'b', type: 'number' }
  ],
  outputs: [{ name: 'sum', type: 'number' }],
  impl: (inputs) => ({
    sum: (inputs.a ?? 0) + (inputs.b ?? 0)
  })
};

const constNumberDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'number',
  category: 'const',
  props: [{ name: 'value', type: 'number' }],
  outputs: [{ name: 'value', type: 'number' }],
  impl: (inputs, props) => ({
    value: props.value ?? 0
  })
};

// Create a graph
const graph: Graph = {
  name: 'simple-add',
  nodes: [
    { name: 'num1', type: 'const:number', props: [{ name: 'value', value: 5 }] },
    { name: 'num2', type: 'const:number', props: [{ name: 'value', value: 3 }] },
    { name: 'add', type: 'math:add' }
  ],
  edges: [
    { src: { node: 'num1', port: 'value' }, dst: { node: 'add', port: 'a' } },
    { src: { node: 'num2', port: 'value' }, dst: { node: 'add', port: 'b' } }
  ]
};

// Evaluate the graph
const result = evaluate(graph, {
  definitions: [constNumberDef, addDef],
  outputNode: 'add',
  outputPort: 'sum'
});

console.log(result); // 8
```

## Node Definition with Implementation

```typescript
interface NodeDefinitionWithImpl extends NodeDefinition {
  impl: (
    inputs: Record<string, any>,
    props: Record<string, any>
  ) => Record<string, any>;
}
```

The `impl` function receives:
- `inputs`: Values from connected input ports
- `props`: Property values set on the node instance

It returns an object with output port names as keys.

## API

### `evaluate(graph, options)`

Evaluates a graph starting from the specified output node/port.

```typescript
const result = evaluate(graph, {
  definitions: NodeDefinitionWithImpl[],  // Node definitions with implementations
  outputNode: string,                      // Node to get output from
  outputPort: string,                      // Port to get output from
  inputs?: Record<string, any>,            // External inputs for graphInput nodes
  props?: Record<string, any>              // Props for graphProp nodes
});
```

## Features

### Lazy Evaluation

Only evaluates nodes that are needed for the output. If a node's output isn't connected to the requested output path, it won't be evaluated.

### Multi-Input Ports

Supports ports that accept multiple incoming edges. Values are collected in edge array order:

```typescript
const mergeDef: NodeDefinitionWithImpl = {
  name: 'merge',
  category: 'array',
  inputs: [{ name: 'items', type: 'any', multi: true }],
  outputs: [{ name: 'array', type: 'any[]' }],
  impl: (inputs) => ({
    array: inputs.items  // Array of all connected values
  })
};
```

### Boundary Nodes

Supports `core:graphInput`, `core:graphOutput`, and `core:graphProp` boundary nodes for graph inputs/outputs/props:

```typescript
// Provide external inputs
const result = evaluate(graph, {
  definitions,
  outputNode: 'output_result',
  outputPort: 'value',
  inputs: { a: 10, b: 20 },  // Keyed by portName
  props: { scale: 2.0 }       // Keyed by propName
});
```

### Cycle Detection

Every graph level must be acyclic. `evaluate` checks each graph (and each subnet or digital asset it enters) before running it and throws with the ordered path, e.g. `Graph "g" contains a cycle: add -> multiply -> add`. A digital asset that contains itself, directly or through other assets, throws too. A `{ ref }` to a node's value is a dependency like an edge, and one held anywhere inside an inline subnet is a dependency of that subnet, so a node that refers to the subnet enclosing it (or to a sibling that subnet feeds) is a cycle: `Graph "g" contains a cycle: sub -> sub`. Only inner nodes that the subnet's outputs pull count: a reference on an inner node nothing reads is never resolved, so it is not a dependency. The same holds for loops among them: inside a subnet or digital asset, nodes that no `core:graphOutput` reads (by edge or reference) are never evaluated, so they never form a cycle, even when they refer or wire to each other. In the root graph every node can be asked for, so every node is checked. A `default` on a `core:graphInput` or `core:graphProp` is plain JSON however it is read: the boundary node hands it on unresolved, and another prop that reads it with a `.default` reference gets the stored JSON too, so a `{ ref }`-shaped value there is never followed and is not a dependency.

`validateGraph` reports the same problems as `CYCLE_DETECTED` errors with the cycle in `path`. `findCycle(nodeNames, edges)` is exported for other tools: it walks upstream depth-first and keeps the nodes still being resolved on a stack (the way pgpm resolves dependencies), so reaching one of them again is a cycle.

## Example: Building a Node Library

```typescript
const mathNodes: NodeDefinitionWithImpl[] = [
  {
    context: 'js',
    name: 'add',
    category: 'math',
    inputs: [
      { name: 'a', type: 'number' },
      { name: 'b', type: 'number' }
    ],
    outputs: [{ name: 'sum', type: 'number' }],
    impl: (inputs) => ({ sum: (inputs.a ?? 0) + (inputs.b ?? 0) })
  },
  {
    context: 'js',
    name: 'multiply',
    category: 'math',
    inputs: [
      { name: 'a', type: 'number' },
      { name: 'b', type: 'number' }
    ],
    outputs: [{ name: 'product', type: 'number' }],
    impl: (inputs) => ({ product: (inputs.a ?? 1) * (inputs.b ?? 1) })
  },
  {
    context: 'js',
    name: 'negate',
    category: 'math',
    inputs: [{ name: 'value', type: 'number' }],
    outputs: [{ name: 'negated', type: 'number' }],
    impl: (inputs) => ({ negated: -(inputs.value ?? 0) })
  }
];
```

## Best Practices

1. Use short names on definitions (e.g., `name: 'add'`); the task_identifier `category:name` is used in `Node.type` (e.g., `type: 'math:add'`)
2. Always provide default values in `impl` functions for missing inputs
3. Keep node implementations pure — no side effects
4. Use `multi: true` for ports that should accept multiple connections

## For each

A `core:forEach` node runs the graph inside it once per item of its `items` input, in order, and each output is a list with one value per item. Promoted parameters take each item's field or attribute of the same name; `item`, `index`, `total`, `key` and `seed` are `core:graphInput` names set per item. Inner nodes that read none of these run once and are shared. See the spec reference for the full rules. `flow:shards` (formerly `flow:for_each`) is different: it only turns a list into a keyed fan-out plan for a host to schedule.
