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

Everything stored is hashed, `meta` (coordinates and description) included: a saved change such as moving a node is a change of content and becomes its own version. Anything that should not be versioned (selection, viewport, open tabs) is editor state and stays out of the stored graph.

### 1.3 Per-node hashes

The digest is SHA-256 over the UTF-8 bytes of the canonical form, written as lowercase hex.

- **Leaf node:** hash of `{ name, type, context?, props?, meta? }`.
- **Subnet node:** hash of `{ name, type, context?, props?, meta?, children, edges }`, where `children` is the list of child node hashes in name order and `edges` are the scope's edges as stored. A subnet's hash therefore changes when anything inside it changes, and an unchanged subtree keeps its hash.
- **Definition:** hash of `{ context, category, name, inputs?, outputs?, props?, graph }`, where `graph` is the hash of its inner graph computed as a root.
- **Graph (root):** hash of `{ name?, context?, meta?, children, edges, definitions }`, with `definitions` the definition hashes in canonical order.

An instance of a definition is a leaf: its record holds only its `type` and its own `props`. The definition body is hashed once, in the graph's `definitions`, not once per instance. So:

- two instances with the same props have records that differ only by `name`;
- a graph has one definition table. Turning an instance back into an inline subnet (`instanceToSubnet`) moves any definitions nested in its definition graph into that outer table, skipping identities already there; an inline subnet has no table of its own. Converting that subnet again therefore gives a definition without the nested table, so its hash differs from the original's. This is intended: a hash-preserving round trip is not a goal;
- the content hash alone is not an evaluation or render cache key, for two reasons. What an unchanged instance computes or draws also depends on its definition's hash and on the contexts above it. And because `meta` is hashed, moving a node changes its hash and the hash of every ancestor up to the root without changing what is computed or drawn.

This is a tree of hashes: comparing two versions walks only the subtrees whose hashes differ.

### 1.4 Addressing

Every stored value has one address, and addresses are the only way anything refers to anything else.

- **Node:** an absolute path of node names from the root, `/paper/figures/orbit` (`parsePath`, `joinPath`, `getNode`).
- **Prop of a node:** the path plus `.prop`, `/paper/metadata.title`.
- **Reference:** a prop value of the form `{ ref: string }`. A relative reference (`./prop_rate`, `../metadata.title`) resolves from the scope that contains the node holding it; a leading `/` starts at the root (`resolveRef`). Relative references are preferred because a subtree that only refers inside itself can be moved, renamed or stored as a definition unchanged.
- **Literal:** a prop value of the form `{ literal: <json> }` is that JSON verbatim, never read as a reference (`isLiteral`, `plainValue`, `storedValue`). The hash covers the stored form.
- **Definition:** `(context, category, name)`; an instance's `type` is `category:name` (`definitionType`, `findDefinition`).
- **Inside a definition:** a definition's graph is its own root. Paths inside it start at that root and never name the instance. A reference cannot leave it: `defineSubnet` rewrites inner absolute references to relative ones and refuses a reference to something outside.

A host that keeps live values (a state service, a React hook) addresses them by these same resolved paths. This document specifies the addresses, not that library.

### 1.5 Block types are definitions

A block type is a `NodeDefinition`. There is no second registry format for "what blocks exist":

- its identity is `(context, category, name)` and instances carry `type: "category:name"`;
- its editable parameters are its `props` (`PropDef[]`): for a composite block they are the promoted parameters read from its `core:graphProp` nodes, for a leaf they are declared directly;
- the edit form comes from `paramsSchema(props)` and `paramsLayout(props)`; these are computed, never stored;
- instance values live in `Node.props`, omitted when equal to the default.

### 1.6 Where the context rule lives

`@fbp/spec` owns one rule, **effective context**: the context of a node is its own `context` if set, otherwise the nearest `context` named on an enclosing inline subnet or the current graph root. A definition's inner graph is a context root of its own: descendants inherit its `Graph.context` if set, never the instance's context or a context above the mount. If the inner graph omits `context`, a node inside it with no explicit or inherited context has no effective context. This matches how evaluation and validation enter inline subnets and definition graphs. The standalone `findDefinition` helper does not walk ancestors (see Notes on fbp#16).

Two lookups use the effective context and stay separate:

| Lookup | Question | Where the answer comes from |
| --- | --- | --- |
| Definition lookup (evaluator, validator) | which definition is this node an instance of? | `(effective context, type)` against stored and supplied definitions visible to that lookup, including definitions embedded in an asset graph. It does not consult renderer registries. |
| Renderer lookup (Part 2) | which host implementation presents this node or its results? | the selected renderer and nearest-ancestor registry layers for the effective context. |

Proposed addition to `@fbp/spec`: `effectiveContext(graph, path)`, the one function both lookups call. The renderer lookup itself is a host contract described in Part 2.

### 1.7 Scene definitions under one authoring tool (answer to the open point)

Distinct stored scenes are distinct definitions that share a category. A scene named `orbit` is the definition `(web, scene, orbit)` with instances of type `scene:orbit`; its inner graph is the stored scene.

- **Registry:** the host may register one Scene adapter at `scene:*`. In the composed registry for the effective context, try the exact `category:name` key before `category:*`. An ancestor's exact match therefore beats a descendant's wildcard; the nearest layer wins for the same key. The wildcard is a proposed host lookup rule, not behavior provided by today's `composeRegistry` or `resolveBlock`. The adapter receives the resolved definition, so it can decode that definition's graph.
- **Palette:** the Vim3D Scene tool lists definitions with context `web` and category `scene`. "New scene" adds a definition; "duplicate" copies one under a new name. The palette label is not a persisted block type.
- **Hashing:** under the FBP hash rules in 1.3, the embedded scene body is hashed as a root, just as the same graph would be on its own. This does not imply equality with Vim3D's `hashStorageGraph` digest.

## Part 2: Renderer nesting (lookup contract; effective context lives in `@fbp/spec`)

- Resolve context by the rule in 1.6. The renderer for the instance itself resolves in the enclosing graph; inside its mounted `NodeDefinition.graph`, context lookup stops at that graph's root, even when it omits `context`. Mounting the same definition in different places does not give its inner graph different inherited contexts. There is no fixed nesting depth.
- **Proposed** `resolveRenderer(context, path)`: `context` is the host's resolution environment (document graph, available renderers, registry layers, and optional root default); `path` is the absolute FBP instance path by node names, e.g. `/paper/figures/orbit`. Resolve the path in the mounted tree, select a renderer registered for the effective context according to host policy, and look up the node's type in the active registry for that context and renderer. A root default applies only when no scope names a context. A missing path, no context or default, no available renderer for the effective context, or a missing component type is an unresolved result with a diagnostic; do not silently switch to an outer context. A Blocks host may render its existing `UnknownBlock` for a missing type. This is a lookup contract, not a runtime implementation. Current `getNode` only walks inline `nodes`; instance traversal is part of the proposal.
- Themes and layouts are ordinary blocks that may contribute a registry layer to their descendants. Resolve the theme/layout block itself against the enclosing registry so it does not bootstrap its own renderer. For each context, compose base and document layers, then applicable ancestor layers outermost to innermost. The nearest layer wins for a given registry key; apply the exact-before-wildcard lookup in 1.7 to the composed registry. Layers do not leak to siblings or affect the definition lookup used by the evaluator. A layer can contribute entries for a nested context only if explicitly supplied for that context.
- A theme/layout's stored identity and props are graph content; its installed registry is not (see 1.1–1.3).

### Open contexts and heterogeneous renderers — Proposed

- Contexts are an open namespace: authors may name their own contexts and define component types for them. Storage validation MUST NOT reject a graph solely because a context name is unfamiliar. Names such as `js`, `web`, and `vim3d` are examples, not reserved names or a list of required runtimes. A valid context name does not imply that a host can run it.
- Only evaluation produces FBP port values, using the definitions and their implementations for the effective context. Numeric computation and EA or affine transforms can run this way without a renderer. A renderer presents the graph or its results in a host-chosen medium, such as DOM/React, audible playback, or a visualization of a mathematical result. It MUST NOT supply FBP port values. A context MAY have zero or more renderers; the host chooses among them without changing the stored context or definition identity. Component registrations MUST be scoped to their context, even when contexts share an implementation. The spec does not prescribe a registration API or a host selection policy.
- Subnets with different contexts MAY nest at any depth. Each uses the same effective-context lookup, and data crossing contexts MUST use the boundary-port rules in Part 3.

For example, a `web` page can contain sibling subnets `/score` (`audio`) and `/proof` (`math`). The evaluator runs the `math` definitions in `/proof` and exposes their result through its `core:graphOutput`. A page-graph edge connects that output to `/score`'s `core:graphInput`, where the evaluator makes it available to the `audio` definitions. No renderer is needed to pass the value. A React renderer may present the page and the proof result, and an audio renderer may play the evaluated score.

## Part 3: Block definitions and bindings (proposed for `blocks-schema`)

- Use the definition and promoted-parameter contract in 1.5. For example, web-hosted `latex2js:Tex` has definition context `web`, category `latex2js`, and name `Tex`; the category is not the renderer context.
- **Proposed package convention:** export `blockDefinitions` for the editor and graph tooling and `blockRegistry` for the host. Compose the component maps with the existing `composeRegistry` in Part 2's layer order; the helper does not merge definition arrays. The current React renderer consumes a `UIDocument`/`UINode` tree; `flow-to-blocks` evaluates FBP to that tree. Neither currently resolves renderers in the FBP tree.
- A bound prop stores a reference as described in 1.4, e.g. `{ name: "title", value: { ref: "../metadata.title" } }`. **Proposed runtime bridge:** the planned `@fbp/state` `get`/`set`/`subscribe` operations address the resolved graph paths. A React host's **proposed** `useGraphValue(path)` consumes a snapshot and subscribes to that address; writes use `set` only for editable parameters, not computed outputs. Keep graph references distinct from today's string template `UINode.bindings`.
- A reference must not read across context boundaries into another scope's internals. Export the value through `core:graphOutput`, wire the owning subnet's output to the receiving subnet's input in their enclosing graph, and consume it through `core:graphInput` in the receiving scope. At multiple boundaries, repeat the export/import at each hop. A renderer binding reads the local value or its local input projection, not the remote node. Boundary declarations use `portName` and, where typed, `dataType`; enclosing graph edges use `src`/`dst` with `{ node, port }`. A context-changing leaf cannot contain boundary nodes: wire through a declared input or put the leaf in a subnet when it needs its own boundary. A shared state service is not a bypass for the boundary.

## Product contracts — Proposed

| Type (web context) | Stored contract and adapter |
| --- | --- |
| `scene:<name>` (Vim3D Scene) | Each `(web, scene, <name>)` definition's inner graph (`NodeDefinition.graph`) is **exactly** the `toStorageGraph(compiledScene)` object: `context: "vim3d"`, `nodes`, `edges`, and `definitions`, including the `@scene` metadata node. Compile source on import with `compileScene`; do not store a second authoritative copy of the source or rebuild only `nodes` and `edges`. Decode the inner graph with `fromStorageGraph` and surface its diagnostics. The proposed React adapter renders the resulting `CompiledScene`; today's `Vim3DViewer` takes `source: string \| SceneSource`, not a compiled scene or storage graph. Optional host-side promoted presentation parameters: `width`, `height` (number or string), `playing` and `loop` (booleans), `frame` (number). They belong to the wrapper, not the stored scene graph. Repeated instances of one definition share its scene body; the shared `scene:*` adapter draws them as described in 1.7. |
| `latex2js:Tex` | Required promoted `content: string` is the TeX source, literal or bound. Adapt to `latex2react`'s `LaTeX` component via its real `content` prop. An authoring wrapper may accept TeX children as sugar for that string; React children are not the persisted representation or the `LaTeX` API. Inline equations and full `pspicture` environments use the same contract: `LaTeX` parses `content` and dispatches `pspicture` to its SVG renderer. No separate Figure block is needed for that default. |
| `wavegrid:PluginCard` | Required promoted `title: string` and ordered `controls: PluginControl[]` match Wave Grid's `PluginCard` shape. Preserve the existing discriminated controls: `slider` (numeric `min`, `max`, `default`, optional `step`); `toggle` (boolean `default`); `select` (`options: { label, value }[]`, scalar `value`/`default`: string, number, or boolean); `color` (string `default`); `button` (string `label`, `action: "start" \| "stop"`). Non-button controls carry `param` and optional `label`. Resolve `param` against the host's exposed parameter addresses; editable controls write those values and buttons dispatch host actions rather than writing state. If the parameters live in another context, use the boundary interface above. Wave Grid's separate `SceneViewport` registry block resolves a `sceneId` through the host; it does not store a `scene:<name>` definition body. |

## Worked example: a research paper document

A versioned graph for `acme/site` contains sibling subnets `/analysis` (context `js`) and `/paper` (context `web`). The paper's layout supplies typography and its web registry below `/paper/layout`. A 2D diagram defaults to `latex2js:Tex` with a `pspicture` environment in `content`; a 3D figure uses the Vim3D Scene tool. For example, `scene:orbit` mounts a `vim3d` definition graph while the Scene adapter draws its frame in `web`.

The analysis graph stores the paper's related data and transformations alongside the page. Its `core:graphOutput` exposes `chartProps`. A root edge joins `{ node: "analysis", port: "chartProps" }` to `{ node: "paper", port: "chartProps" }`. Inside `/paper`, the matching `core:graphInput` supplies the local chart's props (or passes through another input if the layout is another subnet). For example, an adapter can wire the boundary's `value` output to the `props` input that `flow-to-blocks` already defines for `ui:Chart`. The chart can update from that local value; it cannot subscribe directly to an internal analysis path. Editing the TeX or replacing the 3D scene and revising the chart computation can all be recorded in the same graph revision without persisting React elements.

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

- `findDefinition(graph, node)` checks the supplied graph's `definitions` with `node.context ?? graph.context ?? ''`; it does not walk ancestors. `defineSubnet` also compares the identity context to the supplied graph's context when deciding whether to write `Node.context`. Do not substitute either for the proposed effective-context rule in 1.6.
- The final PR 16 implementation preserves effective inner context on inlining (writing it on the subnet only if it differs from the enclosing context) and hoists nested definitions whose identities are not already in the outer graph. It does not preserve the original nested definition table on the inline node. The test compares re-extraction with the original plain definition, not with the augmented definition carrying nested definitions; it does not assert hash equality.
- Store the exact Vim3D payload directly in `NodeDefinition.graph`. The inline `Node` schema has no `definitions` field, and `subnetToDefinition` reconstructs the graph from the identity, child nodes and edges. Neither conversion is a lossless scene import/export path.
- A definition stands alone: dependencies arrive through its ports and promoted parameters, never through a reference to an outside path.
