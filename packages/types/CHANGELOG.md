# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [2.0.5](https://github.com/constructive-io/fbp/compare/@fbp/types@2.0.4...@fbp/types@2.0.5) (2026-12-07)

**Note:** Version bump only for package @fbp/types

## [2.0.4](https://github.com/constructive-io/fbp/compare/@fbp/types@2.0.3...@fbp/types@2.0.4) (2026-12-06)

**Note:** Version bump only for package @fbp/types

## [2.0.3](https://github.com/constructive-io/fbp/compare/@fbp/types@2.0.2...@fbp/types@2.0.3) (2026-12-06)

**Note:** Version bump only for package @fbp/types

## [2.0.2](https://github.com/constructive-io/fbp/compare/@fbp/types@2.0.0...@fbp/types@2.0.2) (2026-12-05)

**Note:** Version bump only for package @fbp/types

## [2.0.1](https://github.com/constructive-io/fbp/compare/@fbp/types@2.0.0...@fbp/types@2.0.1) (2026-12-05)

**Note:** Version bump only for package @fbp/types

# [2.0.0](https://github.com/constructive-io/fbp/compare/@fbp/types@1.6.0...@fbp/types@2.0.0) (2026-12-05)

- feat(spec)!: one rule for node types and definition identity ([e4e2f96](https://github.com/constructive-io/fbp/commit/e4e2f96a6eebf85d254028c1ebc856cbe5189673))

### BREAKING CHANGES

- bare node types (subnet, graphInput, graphOutput, graphProp,
  add, ...) and slash types are no longer accepted; @fbp/types no longer exports
  Port, Prop, PropDefinition, Metadata or Group, and Graph/Node no longer carry
  stored inputs/outputs/props.

# [1.6.0](https://github.com/constructive-io/fbp/compare/@fbp/types@1.5.0...@fbp/types@1.6.0) (2026-12-05)

**Note:** Version bump only for package @fbp/types

# [1.5.0](https://github.com/constructive-io/fbp/compare/@fbp/types@1.4.1...@fbp/types@1.5.0) (2026-12-05)

### Features

- **spec:** subnets, promoted parameters and parameter panels ([#15](https://github.com/constructive-io/fbp/issues/15)) ([4d2ab76](https://github.com/constructive-io/fbp/commit/4d2ab76144c3f04f2aec7099d3936f15d5efd33c))

## [1.4.1](https://github.com/constructive-io/fbp/compare/@fbp/types@1.4.0...@fbp/types@1.4.1) (2026-12-05)

### Bug Fixes

- include FBP schemas in npm packages ([#12](https://github.com/constructive-io/fbp/issues/12)) ([88e2ba3](https://github.com/constructive-io/fbp/commit/88e2ba391c675bebc37215c01c41a0c7e71b5de9))

# [1.4.0](https://github.com/constructive-io/fbp/compare/@fbp/types@1.3.0...@fbp/types@1.4.0) (2026-08-22)

**Note:** Version bump only for package @fbp/types

# [1.3.0](https://github.com/constructive-io/fbp/compare/@fbp/types@1.1.0...@fbp/types@1.3.0) (2026-08-22)

### Bug Fixes

- drop /route from node type identifiers — category:name only ([75dacd6](https://github.com/constructive-io/fbp/commit/75dacd653aad9835e0dd20a59462fd3ee1d780b6)), closes [constructive-io/constructive-planning#1110](https://github.com/constructive-io/constructive-planning/issues/1110)

### Features

- add options/runtime to types, use full task_identifier in evaluator ([c265fbd](https://github.com/constructive-io/fbp/commit/c265fbdf8932fdb0831542b884aad20c198ee7c3))
- upstream the platform's fbp packages ([1122dc8](https://github.com/constructive-io/fbp/commit/1122dc855681bbdfe594ee92930ba7a5eb3fc938))

# 1.1.0 (2026-05-23)

### Features

- add @fbp/evaluator with lazy graph evaluation ([9e8dd3a](https://github.com/flow-based-programming/spec/commit/9e8dd3aed2f5cfe316cbef0f04e80642dfaeb9bb))
- add @fbp/graph-editor package, remove litegraph ([7062610](https://github.com/flow-based-programming/spec/commit/70626102c71a1db963cebe68b1abacfe1c6222a8))
- add digital asset support with parameterization ([1e840b7](https://github.com/flow-based-programming/spec/commit/1e840b7d8c7abf2d42bdda1557e2199051e298ce))
- add icons to all node definitions and display in UI ([bfb0c46](https://github.com/flow-based-programming/spec/commit/bfb0c4645ce5ae9415d57fcf79c8cf51e8abf77d))
- add optional schema field to PortDef and PropDef ([82c3b7b](https://github.com/flow-based-programming/spec/commit/82c3b7b3e7770a32bb188ae7cbac2697644953e2))
- refactor to (context, name) tuple model ([daac896](https://github.com/flow-based-programming/spec/commit/daac8966f111c0acfca79e0e9177662e4e31f0a9))

# [1.0.0](https://github.com/flow-based-programming/spec/compare/@fbp/types@0.3.0...@fbp/types@1.0.0) (2026-04-17)

**Note:** Version bump only for package @fbp/types

# 0.3.0 (2026-01-24)

### Features

- add @fbp/evaluator with lazy graph evaluation ([9e8dd3a](https://github.com/flow-based-programming/spec/commit/9e8dd3aed2f5cfe316cbef0f04e80642dfaeb9bb))
- add @fbp/graph-editor package, remove litegraph ([7062610](https://github.com/flow-based-programming/spec/commit/70626102c71a1db963cebe68b1abacfe1c6222a8))
- add icons to all node definitions and display in UI ([bfb0c46](https://github.com/flow-based-programming/spec/commit/bfb0c4645ce5ae9415d57fcf79c8cf51e8abf77d))

# [0.2.0](https://github.com/flow-based-programming/spec/compare/@fbp/types@0.1.0...@fbp/types@0.2.0) (2024-05-28)

**Note:** Version bump only for package @fbp/types

# 0.1.0 (2024-05-28)

**Note:** Version bump only for package @fbp/types
