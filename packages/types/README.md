# @fbp/types

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

The Flow-Based Programming graph types, re-exported from [`@fbp/spec`](../spec).

<p align="center" width="100%">
  <a href="https://github.com/flow-based-programming/spec/actions/workflows/ci.yml">
    <img height="20" src="https://github.com/flow-based-programming/spec/actions/workflows/ci.yml/badge.svg" />
  </a>
</p>

## install

```sh
npm install @fbp/types
````

## usage

`@fbp/spec` is the one source of the graph format: its `graph.schema.json`, the types generated from it, and the rules for node types and definitions. This package re-exports those types and ships the same `graph.schema.json`, for code that already imports `@fbp/types`.

```ts
import type { Graph, Node, NodeDefinition, Edge, PortDef, PropDef, PropValue } from '@fbp/types';
```

New code should import from `@fbp/spec`.
