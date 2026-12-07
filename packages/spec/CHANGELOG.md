# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [2.2.1](https://github.com/constructive-io/fbp/compare/@fbp/spec@2.2.0...@fbp/spec@2.2.1) (2026-12-07)

### Bug Fixes

- **spec:** a core:forEach may not have an inner input named items ([#32](https://github.com/constructive-io/fbp/issues/32)) ([8e551b3](https://github.com/constructive-io/fbp/commit/8e551b32b5bef908c01c008afd27aabd51679b16))
- **spec:** a new core:forEach starts with both its nodes in view on a narrow canvas ([#33](https://github.com/constructive-io/fbp/issues/33)) ([1b2b807](https://github.com/constructive-io/fbp/commit/1b2b8079663af64b066720d602464e66c430dc9e))

# [2.2.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@2.1.2...@fbp/spec@2.2.0) (2026-12-06)

### Features

- core:forEach runs a subnet once per item; rename flow:for_each to flow:shards ([#31](https://github.com/constructive-io/fbp/issues/31)) ([d5d2bc1](https://github.com/constructive-io/fbp/commit/d5d2bc16274072c2f25fb8d5e456b1396fd4c9c5))

## [2.1.2](https://github.com/constructive-io/fbp/compare/@fbp/spec@2.1.1...@fbp/spec@2.1.2) (2026-12-06)

### Bug Fixes

- **spec:** keep schema-typescript out of the runtime dependencies ([#30](https://github.com/constructive-io/fbp/issues/30)) ([6b20497](https://github.com/constructive-io/fbp/commit/6b20497dfdc5639a65f99fc950ee7c64a3e84e31))

## [2.1.1](https://github.com/constructive-io/fbp/compare/@fbp/spec@2.0.0...@fbp/spec@2.1.1) (2026-12-05)

### Bug Fixes

- **spec:** literal defaults stay plain in definitions and panel values round-trip through setParam ([f375c72](https://github.com/constructive-io/fbp/commit/f375c7203e75e68111b1c6813529c13332c796c7))
- **spec:** paramValues keeps a stored null ([7623ec9](https://github.com/constructive-io/fbp/commit/7623ec93c435a5ff003478a4827dfccd61f28856))

### Features

- **spec:** an unwired input takes the prop of the same name ([a176e62](https://github.com/constructive-io/fbp/commit/a176e62165ebe702f8b0f20495aa2f6f0089120a))
- **spec:** literal values and one naming rule for boundary nodes ([27182b8](https://github.com/constructive-io/fbp/commit/27182b8f9968d419592e1f08d6dad29515c03e1c))

# [2.1.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@2.0.0...@fbp/spec@2.1.0) (2026-12-05)

### Features

- **spec:** literal values and one naming rule for boundary nodes ([27182b8](https://github.com/constructive-io/fbp/commit/27182b8f9968d419592e1f08d6dad29515c03e1c))

# [2.0.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.7.0...@fbp/spec@2.0.0) (2026-12-05)

### Bug Fixes

- **spec:** check host graphs behind stored descriptions; core types take no graph; no "/" in identities ([16312e0](https://github.com/constructive-io/fbp/commit/16312e0e16afb1e00640824914d21933e6867c59))

- feat(spec)!: one rule for node types and definition identity ([e4e2f96](https://github.com/constructive-io/fbp/commit/e4e2f96a6eebf85d254028c1ebc856cbe5189673))

### BREAKING CHANGES

- bare node types (subnet, graphInput, graphOutput, graphProp,
  add, ...) and slash types are no longer accepted; @fbp/types no longer exports
  Port, Prop, PropDefinition, Metadata or Group, and Graph/Node no longer carry
  stored inputs/outputs/props.

# [1.7.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.6.0...@fbp/spec@1.7.0) (2026-12-05)

**Note:** Version bump only for package @fbp/spec

# [1.6.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.5.0...@fbp/spec@1.6.0) (2026-12-05)

### Bug Fixes

- **spec:** keep edge order within a port; loaded graphs always have nodes and edges ([08939f2](https://github.com/constructive-io/fbp/commit/08939f2fcd9c944423282c09a1fe5f99c0446b79))

### Features

- **state:** framework-free store over the tree with undo and storage; React hooks ([db78efa](https://github.com/constructive-io/fbp/commit/db78efae8882157daf5f2481aa2de4e354aa38a1))
- **tree:** content-addressed tree with mountable storage; typed props and graph hashes in spec ([beb8502](https://github.com/constructive-io/fbp/commit/beb8502ede961e73deb763dcbb8dd08fb8223b5e))

# [1.5.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.4.0...@fbp/spec@1.5.0) (2026-12-05)

### Features

- **spec:** store a converted subnet as a definition and evaluate its instances ([#16](https://github.com/constructive-io/fbp/issues/16)) ([d3ef9ed](https://github.com/constructive-io/fbp/commit/d3ef9ed1bc6a5177e6271933a15f39826ff7417f))

# [1.4.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.3.1...@fbp/spec@1.4.0) (2026-12-05)

### Features

- **spec:** subnets, promoted parameters and parameter panels ([#15](https://github.com/constructive-io/fbp/issues/15)) ([4d2ab76](https://github.com/constructive-io/fbp/commit/4d2ab76144c3f04f2aec7099d3936f15d5efd33c))

## [1.3.1](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.3.0...@fbp/spec@1.3.1) (2026-12-05)

### Bug Fixes

- include FBP schemas in npm packages ([#12](https://github.com/constructive-io/fbp/issues/12)) ([88e2ba3](https://github.com/constructive-io/fbp/commit/88e2ba391c675bebc37215c01c41a0c7e71b5de9))
- **spec:** make graph.schema.json match the NodeDefinition/PropDef types ([#14](https://github.com/constructive-io/fbp/issues/14)) ([f9d793b](https://github.com/constructive-io/fbp/commit/f9d793bc584d803b8926e86138b77d9ec37cf552))

# [1.3.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.2.0...@fbp/spec@1.3.0) (2026-08-22)

**Note:** Version bump only for package @fbp/spec

# [1.2.0](https://github.com/constructive-io/fbp/compare/@fbp/spec@1.1.0...@fbp/spec@1.2.0) (2026-08-22)

### Bug Fixes

- drop /route from node type identifiers — category:name only ([75dacd6](https://github.com/constructive-io/fbp/commit/75dacd653aad9835e0dd20a59462fd3ee1d780b6)), closes [constructive-io/constructive-planning#1110](https://github.com/constructive-io/constructive-planning/issues/1110)

### Features

- add options/runtime to types, use full task_identifier in evaluator ([c265fbd](https://github.com/constructive-io/fbp/commit/c265fbdf8932fdb0831542b884aad20c198ee7c3))
- upstream the platform's fbp packages ([1122dc8](https://github.com/constructive-io/fbp/commit/1122dc855681bbdfe594ee92930ba7a5eb3fc938))

# 1.1.0 (2026-05-23)

### Features

- add @fbp/spec package with storage schema and path-based API ([2bb0070](https://github.com/flow-based-programming/spec/commit/2bb0070d7a158bac6157db2905bf7035a21ef248))
- add digital asset support with parameterization ([1e840b7](https://github.com/flow-based-programming/spec/commit/1e840b7d8c7abf2d42bdda1557e2199051e298ce))
- add optional schema field to PortDef and PropDef ([82c3b7b](https://github.com/flow-based-programming/spec/commit/82c3b7b3e7770a32bb188ae7cbac2697644953e2))
- refactor to (context, name) tuple model ([daac896](https://github.com/flow-based-programming/spec/commit/daac8966f111c0acfca79e0e9177662e4e31f0a9))

# [1.0.0](https://github.com/flow-based-programming/spec/compare/@fbp/spec@0.2.0...@fbp/spec@1.0.0) (2026-04-17)

**Note:** Version bump only for package @fbp/spec

# 0.2.0 (2026-01-24)

### Features

- add @fbp/spec package with storage schema and path-based API ([2bb0070](https://github.com/flow-based-programming/spec/commit/2bb0070d7a158bac6157db2905bf7035a21ef248))
