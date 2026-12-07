# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [2.2.1](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@2.2.0...@fbp/graph-editor@2.2.1) (2026-12-07)

### Bug Fixes

- **graph-editor:** the properties panel shows a forEach's seed, key and bind ([#34](https://github.com/constructive-io/fbp/issues/34)) ([c4f5419](https://github.com/constructive-io/fbp/commit/c4f54197c0007e0cf6bf911fee0e96589237ad03))

# [2.2.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@2.1.2...@fbp/graph-editor@2.2.0) (2026-12-06)

### Features

- core:forEach runs a subnet once per item; rename flow:for_each to flow:shards ([#31](https://github.com/constructive-io/fbp/issues/31)) ([d5d2bc1](https://github.com/constructive-io/fbp/commit/d5d2bc16274072c2f25fb8d5e456b1396fd4c9c5))

## [2.1.2](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@2.1.1...@fbp/graph-editor@2.1.2) (2026-12-06)

**Note:** Version bump only for package @fbp/graph-editor

## [2.1.1](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@2.0.0...@fbp/graph-editor@2.1.1) (2026-12-05)

### Features

- **spec:** literal values and one naming rule for boundary nodes ([27182b8](https://github.com/constructive-io/fbp/commit/27182b8f9968d419592e1f08d6dad29515c03e1c))

# [2.1.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@2.0.0...@fbp/graph-editor@2.1.0) (2026-12-05)

### Features

- **spec:** literal values and one naming rule for boundary nodes ([27182b8](https://github.com/constructive-io/fbp/commit/27182b8f9968d419592e1f08d6dad29515c03e1c))

# [2.0.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.6.0...@fbp/graph-editor@2.0.0) (2026-12-05)

- feat(spec)!: one rule for node types and definition identity ([e4e2f96](https://github.com/constructive-io/fbp/commit/e4e2f96a6eebf85d254028c1ebc856cbe5189673))

### BREAKING CHANGES

- bare node types (subnet, graphInput, graphOutput, graphProp,
  add, ...) and slash types are no longer accepted; @fbp/types no longer exports
  Port, Prop, PropDefinition, Metadata or Group, and Graph/Node no longer carry
  stored inputs/outputs/props.

# [1.6.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.5.2...@fbp/graph-editor@1.6.0) (2026-12-05)

**Note:** Version bump only for package @fbp/graph-editor

## [1.5.2](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.5.1...@fbp/graph-editor@1.5.2) (2026-12-05)

**Note:** Version bump only for package @fbp/graph-editor

## [1.5.1](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.5.0...@fbp/graph-editor@1.5.1) (2026-12-05)

**Note:** Version bump only for package @fbp/graph-editor

# [1.5.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.4.0...@fbp/graph-editor@1.5.0) (2026-08-22)

### Bug Fixes

- rebuild dist before packing so published manifests resolve workspace deps ([818cb40](https://github.com/constructive-io/fbp/commit/818cb409995fb2cea77025294f07011650ba5dbd))

# [1.4.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.3.0...@fbp/graph-editor@1.4.0) (2026-08-22)

**Note:** Version bump only for package @fbp/graph-editor

# [1.3.0](https://github.com/constructive-io/fbp/compare/@fbp/graph-editor@1.1.0...@fbp/graph-editor@1.3.0) (2026-08-22)

### Bug Fixes

- add 'toggle-left' alias to icon map ([18ca59c](https://github.com/constructive-io/fbp/commit/18ca59c92fa0d59c7fb570a1e9371df5063637e4))
- drop /route from node type identifiers — category:name only ([75dacd6](https://github.com/constructive-io/fbp/commit/75dacd653aad9835e0dd20a59462fd3ee1d780b6)), closes [constructive-io/constructive-planning#1110](https://github.com/constructive-io/constructive-planning/issues/1110)

### Features

- **graph-editor:** add 16 new icons to NodeIcon map ([fdee57e](https://github.com/constructive-io/fbp/commit/fdee57e36e8c606758ad4d0f1fbc03dba3e79fd7))
- upstream the platform's fbp packages ([1122dc8](https://github.com/constructive-io/fbp/commit/1122dc855681bbdfe594ee92930ba7a5eb3fc938))

# 1.1.0 (2026-05-23)

### Bug Fixes

- add graph context for evaluator resolution + digital asset example ([981ffdc](https://github.com/flow-based-programming/spec/commit/981ffdc138f02aa70df38cdca4dc3cbe215a3e54))
- derive subnet ports from boundary nodes for automatic sync at any level ([4d7c15f](https://github.com/flow-based-programming/spec/commit/4d7c15fe9f4cd32c85e4312358aa4b0b3c0f2bdf))
- edge preview in subgraphs and boundary node sync with parent subnet ([891cc45](https://github.com/flow-based-programming/spec/commit/891cc45aafb9da90f7d47744c1ad4ae08d369697))
- evaluation now works inside subgraphs using scoped graph ([16aa4e6](https://github.com/flow-based-programming/spec/commit/16aa4e6a4d5470a6d4be9522e3a5300a4314e56b))
- **graph-editor:** add global keyboard handler for consistent Enter/U navigation ([cd3a373](https://github.com/flow-based-programming/spec/commit/cd3a373000e85c03649acc9b4cf98738aa75f4b8))
- **graph-editor:** consistent Enter/U navigation + always-on workspace ([ad5b32c](https://github.com/flow-based-programming/spec/commit/ad5b32c7b672717785885b22e470da29e71ab671))
- make all reducer actions scope-aware for subnet navigation ([051e7a8](https://github.com/flow-based-programming/spec/commit/051e7a85be0b657dba9a4e24b68811fc07640dc6))
- move React hooks to top of PropertiesPanel to fix hooks order error ([24da1d3](https://github.com/flow-based-programming/spec/commit/24da1d36df85049766a9de6ba7f72c10d3d83274))
- PropertiesPanel now uses scoped nodes for subnet context ([0331374](https://github.com/flow-based-programming/spec/commit/03313746b2eda43988aaa188d224551e61e8bb0b))
- refresh button now uses live graph state, add default value for graphInput ([1dd7228](https://github.com/flow-based-programming/spec/commit/1dd7228fa4376d4a3571ea287ba6b2d19f8bc975))
- remove stale compiled .js/.d.ts from graph-editor src and www/editor pages ([f2728c1](https://github.com/flow-based-programming/spec/commit/f2728c12cc5fd98a50a02541746d7f232676c47c))
- subnet navigation now renders internal nodes when diving in ([83b99dc](https://github.com/flow-based-programming/spec/commit/83b99dc1f7acaa104ed94148c70e1d29c6213981))
- **www/editor:** workspace browser improvements ([5e5a680](https://github.com/flow-based-programming/spec/commit/5e5a680a72f9dd87912b8aa7b52bee1b5c2abd96))

### Features

- add @fbp/graph-editor package, remove litegraph ([7062610](https://github.com/flow-based-programming/spec/commit/70626102c71a1db963cebe68b1abacfe1c6222a8))
- add autolayout for subnet nodes - arranges nodes in layers by dependency ([46d7c31](https://github.com/flow-based-programming/spec/commit/46d7c31124b3ec78e39dbeff6849a6b511572049))
- add boundary nodes with auto-naming and async evaluation ([075795d](https://github.com/flow-based-programming/spec/commit/075795db4c866d2ae21003f6e6bc0deda6c8a3b9))
- add copy/paste for groups (Cmd+C/V) and allow 1+ node collapse ([6182ac2](https://github.com/flow-based-programming/spec/commit/6182ac2d946aafe8793764bc52a5988f4aa22e6d))
- add editable boundary node names and drag-and-drop from palette ([1030db2](https://github.com/flow-based-programming/spec/commit/1030db2b80789502aaa185b5ec535d10d78cb622))
- add GraphOutput nodes with evaluation result display ([351e82b](https://github.com/flow-based-programming/spec/commit/351e82b25b590e9e3990ccbf7edcabe548aa968e))
- add icons to all node definitions and display in UI ([bfb0c46](https://github.com/flow-based-programming/spec/commit/bfb0c4645ce5ae9415d57fcf79c8cf51e8abf77d))
- add L hotkey to autolayout selected nodes ([4295ed6](https://github.com/flow-based-programming/spec/commit/4295ed60477b5846becf9927c4c9c4f1a3f03f7c))
- add proper UI frame with header, node palette sidebar, and status bar ([9713b2a](https://github.com/flow-based-programming/spec/commit/9713b2a31a3df9db75ee6cbbd5d39e56adf5f9d7))
- add react-icons SVG icons and GraphQL login example ([02a493d](https://github.com/flow-based-programming/spec/commit/02a493da93f0d2b4f7e661538f261591c0c7de09))
- add refresh button to re-evaluate GraphOutput results ([9c37391](https://github.com/flow-based-programming/spec/commit/9c37391e771828e8a860af3a3edb68ccc678c9cd))
- add subnet collapse feature (Shift+C to collapse selected nodes) ([d91f609](https://github.com/flow-based-programming/spec/commit/d91f6092349f9cfa8507eb4dfab734311de1a4e7))
- add toolbar with hotkeys, node palette, drag-to-connect, and make home page show flow graph ([6548a2d](https://github.com/flow-based-programming/spec/commit/6548a2dd92be5ec45eafdf5a42a7cbbb4e5165e4))
- improve evaluate button spinner animation ([f080856](https://github.com/flow-based-programming/spec/commit/f08085685e82a2f5c1bef3263b9bfa78353ab1d0))
- improve marquee selection and add GraphQL syntax highlighting ([0d5757b](https://github.com/flow-based-programming/spec/commit/0d5757baa347e490d2bad8cf592983e857e3da47))
- refactor to (context, name) tuple model ([daac896](https://github.com/flow-based-programming/spec/commit/daac8966f111c0acfca79e0e9177662e4e31f0a9))

# [1.0.0](https://github.com/flow-based-programming/spec/compare/@fbp/graph-editor@0.2.0...@fbp/graph-editor@1.0.0) (2026-04-17)

**Note:** Version bump only for package @fbp/graph-editor

# 0.2.0 (2026-01-24)

### Bug Fixes

- derive subnet ports from boundary nodes for automatic sync at any level ([4d7c15f](https://github.com/flow-based-programming/spec/commit/4d7c15fe9f4cd32c85e4312358aa4b0b3c0f2bdf))
- edge preview in subgraphs and boundary node sync with parent subnet ([891cc45](https://github.com/flow-based-programming/spec/commit/891cc45aafb9da90f7d47744c1ad4ae08d369697))
- evaluation now works inside subgraphs using scoped graph ([16aa4e6](https://github.com/flow-based-programming/spec/commit/16aa4e6a4d5470a6d4be9522e3a5300a4314e56b))
- make all reducer actions scope-aware for subnet navigation ([051e7a8](https://github.com/flow-based-programming/spec/commit/051e7a85be0b657dba9a4e24b68811fc07640dc6))
- move React hooks to top of PropertiesPanel to fix hooks order error ([24da1d3](https://github.com/flow-based-programming/spec/commit/24da1d36df85049766a9de6ba7f72c10d3d83274))
- PropertiesPanel now uses scoped nodes for subnet context ([0331374](https://github.com/flow-based-programming/spec/commit/03313746b2eda43988aaa188d224551e61e8bb0b))
- refresh button now uses live graph state, add default value for graphInput ([1dd7228](https://github.com/flow-based-programming/spec/commit/1dd7228fa4376d4a3571ea287ba6b2d19f8bc975))
- subnet navigation now renders internal nodes when diving in ([83b99dc](https://github.com/flow-based-programming/spec/commit/83b99dc1f7acaa104ed94148c70e1d29c6213981))

### Features

- add @fbp/graph-editor package, remove litegraph ([7062610](https://github.com/flow-based-programming/spec/commit/70626102c71a1db963cebe68b1abacfe1c6222a8))
- add autolayout for subnet nodes - arranges nodes in layers by dependency ([46d7c31](https://github.com/flow-based-programming/spec/commit/46d7c31124b3ec78e39dbeff6849a6b511572049))
- add boundary nodes with auto-naming and async evaluation ([075795d](https://github.com/flow-based-programming/spec/commit/075795db4c866d2ae21003f6e6bc0deda6c8a3b9))
- add copy/paste for groups (Cmd+C/V) and allow 1+ node collapse ([6182ac2](https://github.com/flow-based-programming/spec/commit/6182ac2d946aafe8793764bc52a5988f4aa22e6d))
- add editable boundary node names and drag-and-drop from palette ([1030db2](https://github.com/flow-based-programming/spec/commit/1030db2b80789502aaa185b5ec535d10d78cb622))
- add GraphOutput nodes with evaluation result display ([351e82b](https://github.com/flow-based-programming/spec/commit/351e82b25b590e9e3990ccbf7edcabe548aa968e))
- add icons to all node definitions and display in UI ([bfb0c46](https://github.com/flow-based-programming/spec/commit/bfb0c4645ce5ae9415d57fcf79c8cf51e8abf77d))
- add L hotkey to autolayout selected nodes ([4295ed6](https://github.com/flow-based-programming/spec/commit/4295ed60477b5846becf9927c4c9c4f1a3f03f7c))
- add proper UI frame with header, node palette sidebar, and status bar ([9713b2a](https://github.com/flow-based-programming/spec/commit/9713b2a31a3df9db75ee6cbbd5d39e56adf5f9d7))
- add react-icons SVG icons and GraphQL login example ([02a493d](https://github.com/flow-based-programming/spec/commit/02a493da93f0d2b4f7e661538f261591c0c7de09))
- add refresh button to re-evaluate GraphOutput results ([9c37391](https://github.com/flow-based-programming/spec/commit/9c37391e771828e8a860af3a3edb68ccc678c9cd))
- add subnet collapse feature (Shift+C to collapse selected nodes) ([d91f609](https://github.com/flow-based-programming/spec/commit/d91f6092349f9cfa8507eb4dfab734311de1a4e7))
- add toolbar with hotkeys, node palette, drag-to-connect, and make home page show flow graph ([6548a2d](https://github.com/flow-based-programming/spec/commit/6548a2dd92be5ec45eafdf5a42a7cbbb4e5165e4))
- improve evaluate button spinner animation ([f080856](https://github.com/flow-based-programming/spec/commit/f08085685e82a2f5c1bef3263b9bfa78353ab1d0))
- improve marquee selection and add GraphQL syntax highlighting ([0d5757b](https://github.com/flow-based-programming/spec/commit/0d5757baa347e490d2bad8cf592983e857e3da47))
