# Storage, versioning, renderer nesting and block contracts

**Status: proposed, for approval.** Nothing here is implemented unless a section says so. It builds on what `@fbp/spec` already ships: the graph schema, paths, `{ ref }` values, subnets, promoted parameters and stored definitions.

One graph format describes a flow, a page, a document or a workspace. This document fixes how that graph is stored and addressed (Part 1), how a node finds its renderer (Part 2), and what each product's blocks store (Part 3). Rendering, live state and the store itself are host responsibilities and are not specified here.

## Part 1: Storage and versioning

### 1.1 What is stored

The stored document is a `Graph` as defined in `graph.schema.json`. Only explicit declarations are stored:

- `Graph.context`, `Node.context`, node `type`, `props`, `edges`, child `nodes`, `meta`, and `definitions`.
- Never stored: derived ports and prop definitions (read from boundary nodes), inherited contexts, resolved reference values, evaluation results, component functions, registries.

Rule 4 (minimal storage) already says a prop equal to its default is omitted. Canonical form depends on it: two graphs that mean the same thing store the same bytes.

### 1.2 Canonical form

The canonical form of a record is its JSON encoded with the JSON Canonicalization Scheme (RFC 8785): object keys sorted, no insignificant whitespace, numbers in their shortest form. On top of that:

| Member | Canonical order | Why |
| --- | --- | --- |
| `nodes` of a scope | by `name` | names are unique in a scope; array position has no meaning |
| `edges` of a scope | as stored | order is meaningful: it is the order values arrive on a `multi` input |
| `props` of a node | by `name` | a prop appears once |
| `definitions` | by `context`, `category`, `name` | one definition per identity |
| absent vs empty | empty arrays and `undefined` members are omitted | one spelling per meaning |

Everything stored is hashed, `meta` (position, colour, notes) included: a saved change such as moving a node is a change of content and becomes its own version. Anything that should not be versioned (selection, viewport, open tabs) is editor state and stays out of the stored graph.

### 1.3 Per-node hashes

The digest is SHA-256 over the UTF-8 bytes of the canonical form, written as lowercase hex.

- **Leaf node:** hash of `{ name, type, context?, props?, meta? }`.
- **Subnet node:** hash of `{ name, type, context?, props?, meta?, children, edges }`, where `children` is the list of child node hashes in name order and `edges` are the scope's edges as stored. A subnet's hash therefore changes when anything inside it changes, and an unchanged subtree keeps its hash.
- **Definition:** hash of `{ context, category, name, inputs?, outputs?, props?, graph }`, where `graph` is the hash of its inner graph computed as a root.
- **Graph (root):** hash of `{ name?, context?, meta?, children, edges, definitions }`, with `definitions` the definition hashes in canonical order.

An instance of a definition is a leaf: its record holds only its `type` and its own `props`. The definition body is hashed once, in the graph's `definitions`, not once per instance. So:

- two instances with the same props have records that differ only by `name`;
- a subnet converted with `defineSubnet` and turned back with `instanceToSubnet` gives the same definition hash when converted again (covered by a test in `@fbp/spec`);
- a node's hash is not a render-cache key by itself: what an unchanged instance renders also depends on its definition's hash and on the contexts above it, and a `meta`-only change alters the hash without altering what is computed or drawn.

This is a tree of hashes: comparing two versions walks only the subtrees whose hashes differ.

### 1.4 Addressing

Every stored value has one address, and addresses are the only way anything refers to anything else.

- **Node:** an absolute path of node names from the root, `/paper/figures/orbit` (`parsePath`, `joinPath`, `getNode`).
- **Prop of a node:** the path plus `.prop`, `/paper/metadata.title`.
- **Reference:** a prop value of the form `{ ref: string }`. A relative reference (`./prop_rate`, `../metadata.title`) resolves from the scope that contains the node holding it; a leading `/` starts at the root (`resolveRef`). Relative references are preferred because a subtree that only refers inside itself can be moved, renamed or stored as a definition unchanged.
- **Definition:** `(context, category, name)`; an instance's `type` is `category:name` (`definitionType`, `findDefinition`).
- **Inside a definition:** a definition's graph is its own root. Paths inside it start at that root and never name the instance. A reference cannot leave it: `defineSubnet` rewrites inner absolute references to relative ones and refuses a reference to something outside.

A host that keeps live values (a state service, a React hook) addresses them by these same resolved paths. This document specifies the addresses, not that library.

### 1.5 Block types are definitions

A block type is a `NodeDefinition`. There is no second registry format for "what blocks exist":

- its identity is `(context, category, name)` and instances carry `type: "category:name"`;
- its editable parameters are its `props` (`PropDef[]`): for a composite block they are the promoted parameters read from its `graphProp` nodes, for a leaf they are declared directly;
- the edit form comes from `paramsSchema(props)` and `paramsLayout(props)`; these are computed, never stored;
- instance values live in `Node.props`, omitted when equal to the default.

### 1.6 Where the context rule lives

`@fbp/spec` owns one rule, **effective context**: the context of a node is its own `context` if set, otherwise the nearest `context` named on a scope above it, up to the root graph. Evaluation and validation already follow it for inline subnets, and a definition's inner graph starts from the definition graph's own `context`.

Two lookups use the effective context and stay separate:

| Lookup | Question | Where the answer comes from |
| --- | --- | --- |
| Definition lookup (evaluator, validator) | which definition is this node an instance of? | `(effective context, type)` against the root graph's `definitions` plus those supplied to the evaluator. One table per graph; it does not walk ancestors. |
| Renderer lookup (Part 2) | which component draws this node? | nearest-ancestor registry layers for the effective context. |

Proposed addition to `@fbp/spec`: `effectiveContext(graph, path)`, the one function both lookups call. The renderer lookup itself is a host contract described in Part 2.

### 1.7 Scene definitions under one authoring tool (answer to the open point)

Distinct stored scenes are distinct definitions that share a category. A scene named `orbit` is the definition `(web, scene, orbit)` with instances of type `scene:orbit`; its inner graph is the stored scene.

- **Registry:** a registry entry may be keyed by category alone, `scene:*`. Lookup tries the exact `category:name` first, then `category:*`. One Scene adapter registered at `scene:*` draws every scene definition and receives the resolved definition, so it can decode that definition's graph.
- **Palette:** the authoring tool lists the graph's definitions whose category is `scene`. "New scene" adds a definition; "duplicate" copies one under a new name.
- **Hashing:** the scene body is the definition's graph, so an embedded scene hashes the same as the standalone one.

The product table below writes `vim3d:Scene` for the adapter; under this proposal that is the adapter registered at `scene:*`, not a single definition.

## Part 2: Renderer nesting (lookup contract; effective context lives in `@fbp/spec`)

- A root graph, any inline subnet, or a definition's inner graph may name a context using its existing `context` field. A node's explicit `Node.context` applies to that node and, if it owns an inline subnet, its descendants. To resolve a node's renderer, start at the node and walk outward through the containing scopes to the root. The first declared context wins; omitted contexts inherit. A mounted `NodeDefinition.graph` is a scope at that instance: its `Graph.context` applies inside the mount, not to the instance itself. A stored definition is not another root or an ancestor of its other instances. There is no fixed nesting depth.
- **Proposed** `resolveRenderer(context, path)`: `context` is the host's resolution environment (document graph, available renderers, registry layers, and optional root default); `path` is the absolute FBP instance path by node names, e.g. `/paper/figures/orbit`. Resolve the path in the mounted tree, then select the renderer for the effective context and look up the node's type in that renderer's active registry. A root default applies only when no scope names a context. A missing path, no context or default, an unregistered context, or a missing block type is an unresolved result with a diagnostic; do not silently switch to an outer context. A Blocks host may render its existing `UnknownBlock` for a missing type. This is a lookup contract, not a runtime implementation. Current `getNode` only walks inline `nodes`; instance traversal is part of the proposal.
- Themes and layouts are ordinary blocks that may contribute a registry layer to their descendants. Resolve the theme/layout block itself against the enclosing registry so it does not bootstrap its own renderer. For each context, compose base and document layers, then applicable ancestor layers outermost to innermost. For any given type, the nearest layer with an entry wins; absent entries fall through within that context only. Layers do not leak to siblings or affect the definition lookup used by the evaluator. A layer can contribute entries for a nested context only if explicitly supplied for that context.
- The canonical graph stores explicit declarations, not the results of lookup: keep `Graph.context`, `Node.context`, node types, stored props, edges, and definition graphs in their existing locations. Do not materialize inherited defaults, component functions, effective registries, or live values. A theme/layout's stored identity and props are graph content; its installed registry is not. **Proposed per-node hash inputs:** hash the canonical local node record, including any explicitly stored context; an inline subnet's record includes its ordered child hashes and local edges. Definition bodies are canonical graph data in the enclosing graph's definition table, not duplicated in each instance record. Changing a definition or an enclosing context can change what an unchanged instance renders, so its node hash alone is not a render-cache key. Reuse the combined spec's canonical encoding/digest convention; this rule does not define a store, revision protocol, or render cache.

## Part 3: Block definitions and bindings (proposed for `blocks-schema`)

- A block type is an FBP `NodeDefinition`: identity is `(context, category, name)`; an instance's `Node.type` is `category:name`. For example, web-hosted `latex2js:Tex` has definition context `web`, category `latex2js`, and name `Tex`. The renderer context is not the type's category. Instance parameter values live in `Node.props` as `{ name, value }` entries. For composite blocks, expose editable inner params with `graphProp` (see `promoteParam` and `derivePropDefinitions`); a leaf declares the same public parameter interface in `NodeDefinition.props`. Pass that `PropDef[]` to `paramsSchema` and `paramsLayout` for the edit form; they are functions, not stored fields.
- **Proposed package convention:** export `blockDefinitions` for the editor and graph tooling and `blockRegistry` for the host. Compose registry maps with the existing `composeRegistry`, later layers winning. That helper composes component maps, not definition arrays. The current React renderer consumes a `UIDocument`/`UINode` tree; the current `flow-to-blocks` adapter evaluates FBP to that tree. Neither currently resolves renderers in the FBP tree.
- Store a reference as a prop value of the existing form `{ ref: string }`, e.g. `{ name: "title", value: { ref: "../metadata.title" } }`. FBP resolves relative refs from the owning node's containing scope; a leading slash addresses the graph root and an optional `.prop` suffix names a property. **Proposed runtime bridge:** the planned `@fbp/state` `get`/`set`/`subscribe` operations address these resolved graph paths. A React host's **proposed** `useGraphValue(path)` consumes a snapshot and subscribes to that address; writes use `set` only for editable parameters, not computed outputs. Keep reference syntax distinct from today's string template `UINode.bindings`.
- A reference must not read across context boundaries into another scope's internals. Export the value through `graphOutput`, wire the owning subnet's output to the receiving subnet's input in their enclosing graph, and consume it through `graphInput` in the receiving scope. At multiple boundaries, repeat the export/import at each hop. A renderer binding reads the local value or its local input projection, not the remote node. Boundary declarations use `portName` and, where typed, `dataType`; enclosing graph edges use `src`/`dst` with `{ node, port }`. A context-changing leaf cannot contain boundary nodes: wire through a declared input or put the leaf in a subnet when it needs its own boundary. A shared state service is not a bypass for the boundary.

## Product contracts — Proposed

| Type (web context) | Stored contract and adapter |
| --- | --- |
| `vim3d:Scene` | The Scene definition's inner graph (`NodeDefinition.graph`) is **exactly** the `toStorageGraph(compiledScene)` object: `context: "vim3d"`, `nodes`, `edges`, and `definitions`, including the `@scene` metadata node. Compile source on import with `compileScene`; do not store a second authoritative copy of the source or rebuild only `nodes` and `edges`. Decode the inner graph with `fromStorageGraph` and surface its diagnostics. The proposed React adapter renders the resulting `CompiledScene`; today's `Vim3DViewer` takes `source: string \| SceneSource`, not a compiled scene or storage graph. Optional host-side promoted presentation parameters: `width`, `height` (number or string), `playing` and `loop` (booleans), `frame` (number). They belong to the wrapper, not the stored scene graph. Repeated instances of one definition share its scene body. Distinct stored scenes require distinct definition identities; the convention for registering those identities with the Scene adapter is open. |
| `latex2js:Tex` | Required promoted `content: string` is the TeX source, literal or bound. Adapt to `latex2react`'s `LaTeX` component via its real `content` prop. An authoring wrapper may accept TeX children as sugar for that string; React children are not the persisted representation or the `LaTeX` API. Inline equations and full `pspicture` environments use the same contract: `LaTeX` parses `content` and dispatches `pspicture` to its SVG renderer. No separate Figure block is needed for that default. |
| `wavegrid:PluginCard` | Required promoted `title: string` and ordered `controls: PluginControl[]` match Wave Grid's `PluginCard` shape. Preserve the existing discriminated controls: `slider` (numeric `min`, `max`, `default`, optional `step`); `toggle` (boolean `default`); `select` (`options: { label, value }[]`, scalar `value`/`default`: string, number, or boolean); `color` (string `default`); `button` (string `label`, `action: "start" \| "stop"`). Non-button controls carry `param` and optional `label`. Resolve `param` against the host's exposed parameter addresses; editable controls write those values and buttons dispatch host actions rather than writing state. If the parameters live in another context, use the boundary interface above. Wave Grid's separate `SceneViewport` registry block resolves a `sceneId` through the host; it is not the `vim3d:Scene` storage contract. |

## Worked example: a research paper document

A versioned graph for `acme/site` contains sibling subnets `/analysis` (context `js`) and `/paper` (context `web`). The paper's layout supplies typography and its web registry below `/paper/layout`. A 2D diagram defaults to `latex2js:Tex` with a `pspicture` environment in `content`; a 3D figure defaults to `vim3d:Scene`, whose body enters `vim3d` while its frame is rendered in `web`.

The analysis graph stores the paper's related data and transformations alongside the page. Its `graphOutput` exposes `chartProps`. A root edge joins `{ node: "analysis", port: "chartProps" }` to `{ node: "paper", port: "chartProps" }`. Inside `/paper`, the matching `graphInput` supplies the local chart's props (or passes through another input if the layout is another subnet). For example, an adapter can wire the boundary's `value` output to the `props` input that `flow-to-blocks` already defines for `ui:Chart`. The chart can update from that local value; it cannot subscribe directly to an internal analysis path. Editing the TeX or replacing the 3D scene and revising the chart computation can all be recorded in the same graph revision without persisting React elements.

## Consistency check

| API or surface | Source / status |
| --- | --- |
| Graph/Node/NodeDefinition, `context`, canonical storage shape | FBP `packages/spec/src/types.ts`, `packages/spec/graph.schema.json`, `packages/spec/README.md`. Renderer inheritance and per-node hash behavior above are **Proposed**; this does not claim an existing FBP hash API. |
| Paths, refs, boundary params and forms | FBP `packages/spec/src/path.ts`, `api.ts` (`getNode`), `refs.ts` (`Ref` in `types.ts`, `resolveRef` et al.), `subnet.ts` (`derivePorts`, `derivePropDefinitions`, `promoteParam`, `subnetToDefinition`), and `params.ts` (`paramsSchema`, `paramsLayout`). |
| PR 16 | FBP `packages/spec/src/subnet.ts` adds `defineSubnet`, `findDefinition`, `definitionType`, and `instanceToSubnet`; `packages/evaluator/src/evaluate.ts` merges stored definitions for evaluation. The renderer rule is additional, not a statement about evaluator dispatch. |
| Blocks and adapter | Blocks `packages/blocks-schema/src/node.ts` and `envelope.ts` (`UINode`, `UIDocument`); `packages/blocks-renderer/src/registry.ts` (`composeRegistry`, `resolveBlock`), `types.ts`, and `unknown-block.tsx`; `packages/flow-to-blocks/src/definitions.ts` (already exports its own `blockDefinitions`) and `convert.ts` (`flowToDocument`). The product IDs/exports, scoped dispatcher, graph-store bridge, and hook are **Proposed**. |
| Vim3D | `js/packages/core/src/index.ts` and `storage.ts` (`toStorageGraph`, `fromStorageGraph`, `StorageGraph`); `js/packages/react/src/viewer.ts` (`Vim3DViewer`); `js/packages/threejs/src/player.ts` (`Vim3DPlayer` accepts a `CompiledScene`). The storage-backed React block is **Proposed**. Vim3D's `hashStorageGraph` is a whole-scene hash, not the proposed FBP per-node hash. |
| LaTeX2JS | `packages/react/package.json` (`latex2react`), `packages/react/src/index.tsx` (`LaTeX`, `content`, `pspicture` dispatch), `packages/react/src/components/pspicture.tsx`. |
| Wave Grid | `packages/ui/src/lib/plugin-data.ts` (`PluginCard`, `coerceCards`), `packages/settings/src/plugin-controls.ts` (`PluginControl`), `packages/ui/src/components/plugin-tab.tsx`; `packages/blocks-scene/src/registry.tsx` and `scene-viewport.tsx` (`composeSceneRegistry`, `SceneViewport`). |

### Notes on fbp#16

- `findDefinition` and the evaluator look a definition up by the node's context against one table for the whole graph; that is definition lookup, not renderer lookup (see 1.6).
- `instanceToSubnet` keeps the definition graph's `context` on the subnet and moves the definition graph's own `definitions` to the enclosing graph, so a converted subnet round-trips to the same definition.
- An exact Vim3D payload is stored directly as a definition's `graph`; it does not go through `defineSubnet`.
- A definition stands alone: dependencies arrive through its ports and promoted parameters, never through a reference to an outside path.

