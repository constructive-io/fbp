# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [2.1.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@2.0.0...@fbp/evaluator@2.1.0) (2026-12-05)


### Features

* **spec:** literal values and one naming rule for boundary nodes ([27182b8](https://github.com/constructive-io/fbp/commit/27182b8f9968d419592e1f08d6dad29515c03e1c))





# [2.0.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.9.0...@fbp/evaluator@2.0.0) (2026-12-05)


* feat(spec)!: one rule for node types and definition identity ([e4e2f96](https://github.com/constructive-io/fbp/commit/e4e2f96a6eebf85d254028c1ebc856cbe5189673))


### BREAKING CHANGES

* bare node types (subnet, graphInput, graphOutput, graphProp,
add, ...) and slash types are no longer accepted; @fbp/types no longer exports
Port, Prop, PropDefinition, Metadata or Group, and Graph/Node no longer carry
stored inputs/outputs/props.





# [1.9.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.8.1...@fbp/evaluator@1.9.0) (2026-12-05)

**Note:** Version bump only for package @fbp/evaluator

## [1.8.1](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.8.0...@fbp/evaluator@1.8.1) (2026-12-05)

**Note:** Version bump only for package @fbp/evaluator

# [1.8.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.7.0...@fbp/evaluator@1.8.0) (2026-12-05)

### Features

- **spec:** store a converted subnet as a definition and evaluate its instances ([#16](https://github.com/constructive-io/fbp/issues/16)) ([d3ef9ed](https://github.com/constructive-io/fbp/commit/d3ef9ed1bc6a5177e6271933a15f39826ff7417f))

# [1.7.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.6.0...@fbp/evaluator@1.7.0) (2026-12-05)

### Features

- **spec:** subnets, promoted parameters and parameter panels ([#15](https://github.com/constructive-io/fbp/issues/15)) ([4d2ab76](https://github.com/constructive-io/fbp/commit/4d2ab76144c3f04f2aec7099d3936f15d5efd33c))

# [1.6.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.5.0...@fbp/evaluator@1.6.0) (2026-12-05)

### Features

- **evaluator:** reject dependency cycles with an ordered path ([dd19a19](https://github.com/constructive-io/fbp/commit/dd19a19cbd3c321ae196336b8b5878f3b3deba7a))

# [1.5.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.4.0...@fbp/evaluator@1.5.0) (2026-08-22)

### Bug Fixes

- rebuild dist before packing so published manifests resolve workspace deps ([818cb40](https://github.com/constructive-io/fbp/commit/818cb409995fb2cea77025294f07011650ba5dbd))

# [1.4.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.3.0...@fbp/evaluator@1.4.0) (2026-08-22)

**Note:** Version bump only for package @fbp/evaluator

# [1.3.0](https://github.com/constructive-io/fbp/compare/@fbp/evaluator@1.1.0...@fbp/evaluator@1.3.0) (2026-08-22)

### Bug Fixes

- drop /route from node type identifiers — category:name only ([75dacd6](https://github.com/constructive-io/fbp/commit/75dacd653aad9835e0dd20a59462fd3ee1d780b6)), closes [constructive-io/constructive-planning#1110](https://github.com/constructive-io/constructive-planning/issues/1110)

### Features

- add options/runtime to types, use full task_identifier in evaluator ([c265fbd](https://github.com/constructive-io/fbp/commit/c265fbdf8932fdb0831542b884aad20c198ee7c3))
- upstream the platform's fbp packages ([1122dc8](https://github.com/constructive-io/fbp/commit/1122dc855681bbdfe594ee92930ba7a5eb3fc938))

# 1.1.0 (2026-05-23)

### Bug Fixes

- graphInput nodes now use default prop when no external input provided ([1d567ba](https://github.com/flow-based-programming/spec/commit/1d567ba0935e099f7c99e60ccbb301e1e92b9ea3))
- remove output port from graphOutput node definition ([1281944](https://github.com/flow-based-programming/spec/commit/128194443195e99dda27a98a9abfc3f6ee11a081))

### Features

- add @fbp/evaluator with lazy graph evaluation ([9e8dd3a](https://github.com/flow-based-programming/spec/commit/9e8dd3aed2f5cfe316cbef0f04e80642dfaeb9bb))
- add boundary nodes with auto-naming and async evaluation ([075795d](https://github.com/flow-based-programming/spec/commit/075795db4c866d2ae21003f6e6bc0deda6c8a3b9))
- add digital asset support with parameterization ([1e840b7](https://github.com/flow-based-programming/spec/commit/1e840b7d8c7abf2d42bdda1557e2199051e298ce))
- add icons to all node definitions and display in UI ([bfb0c46](https://github.com/flow-based-programming/spec/commit/bfb0c4645ce5ae9415d57fcf79c8cf51e8abf77d))
- add new node definitions (graphql/request, json/select, json/object, flow/guard, string/template, string/concat) ([75bda87](https://github.com/flow-based-programming/spec/commit/75bda87ad078793997693a253ad83a7c1d52ba03))
- add react-icons SVG icons and GraphQL login example ([02a493d](https://github.com/flow-based-programming/spec/commit/02a493da93f0d2b4f7e661538f261591c0c7de09))
- add subnet evaluation support with tests ([0c4a187](https://github.com/flow-based-programming/spec/commit/0c4a18789da49f51298a4765aa59c759bf1935fa))
- add type dropdown and coercion to all boundary nodes (input, output, prop) ([78a6052](https://github.com/flow-based-programming/spec/commit/78a6052166b2d9aef3d47b9401cc1c13d7d9bd9b))
- add type selector dropdown for graphInput nodes ([452043d](https://github.com/flow-based-programming/spec/commit/452043debf7a18b992d1cbbe5452e18e3983abb1))
- refactor to (context, name) tuple model ([daac896](https://github.com/flow-based-programming/spec/commit/daac8966f111c0acfca79e0e9177662e4e31f0a9))

# [1.0.0](https://github.com/flow-based-programming/spec/compare/@fbp/evaluator@0.2.0...@fbp/evaluator@1.0.0) (2026-04-17)

**Note:** Version bump only for package @fbp/evaluator

# 0.2.0 (2026-01-24)

### Bug Fixes

- graphInput nodes now use default prop when no external input provided ([1d567ba](https://github.com/flow-based-programming/spec/commit/1d567ba0935e099f7c99e60ccbb301e1e92b9ea3))
- remove output port from graphOutput node definition ([1281944](https://github.com/flow-based-programming/spec/commit/128194443195e99dda27a98a9abfc3f6ee11a081))

### Features

- add @fbp/evaluator with lazy graph evaluation ([9e8dd3a](https://github.com/flow-based-programming/spec/commit/9e8dd3aed2f5cfe316cbef0f04e80642dfaeb9bb))
- add boundary nodes with auto-naming and async evaluation ([075795d](https://github.com/flow-based-programming/spec/commit/075795db4c866d2ae21003f6e6bc0deda6c8a3b9))
- add icons to all node definitions and display in UI ([bfb0c46](https://github.com/flow-based-programming/spec/commit/bfb0c4645ce5ae9415d57fcf79c8cf51e8abf77d))
- add new node definitions (graphql/request, json/select, json/object, flow/guard, string/template, string/concat) ([75bda87](https://github.com/flow-based-programming/spec/commit/75bda87ad078793997693a253ad83a7c1d52ba03))
- add react-icons SVG icons and GraphQL login example ([02a493d](https://github.com/flow-based-programming/spec/commit/02a493da93f0d2b4f7e661538f261591c0c7de09))
- add subnet evaluation support with tests ([0c4a187](https://github.com/flow-based-programming/spec/commit/0c4a18789da49f51298a4765aa59c759bf1935fa))
- add type dropdown and coercion to all boundary nodes (input, output, prop) ([78a6052](https://github.com/flow-based-programming/spec/commit/78a6052166b2d9aef3d47b9401cc1c13d7d9bd9b))
- add type selector dropdown for graphInput nodes ([452043d](https://github.com/flow-based-programming/spec/commit/452043debf7a18b992d1cbbe5452e18e3983abb1))
