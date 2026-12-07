# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.7.1](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.7.0...@fbp/examples@0.7.1) (2026-12-07)

**Note:** Version bump only for package @fbp/examples

# [0.7.0](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.6.4...@fbp/examples@0.7.0) (2026-12-06)

### Features

- core:forEach runs a subnet once per item; rename flow:for_each to flow:shards ([#31](https://github.com/constructive-io/fbp/issues/31)) ([d5d2bc1](https://github.com/constructive-io/fbp/commit/d5d2bc16274072c2f25fb8d5e456b1396fd4c9c5))

## [0.6.4](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.6.3...@fbp/examples@0.6.4) (2026-12-06)

**Note:** Version bump only for package @fbp/examples

## [0.6.3](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.6.2...@fbp/examples@0.6.3) (2026-12-06)

**Note:** Version bump only for package @fbp/examples

## [0.6.2](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.6.0...@fbp/examples@0.6.2) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

## [0.6.1](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.6.0...@fbp/examples@0.6.1) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

# [0.6.0](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.5.0...@fbp/examples@0.6.0) (2026-12-05)

### Bug Fixes

- **examples:** boundary nodes carry their port type ([c2e727d](https://github.com/constructive-io/fbp/commit/c2e727d134b6a71a1eb78ebf69c4dc206f7a51e4))

- feat(spec)!: one rule for node types and definition identity ([e4e2f96](https://github.com/constructive-io/fbp/commit/e4e2f96a6eebf85d254028c1ebc856cbe5189673))

### BREAKING CHANGES

- bare node types (subnet, graphInput, graphOutput, graphProp,
  add, ...) and slash types are no longer accepted; @fbp/types no longer exports
  Port, Prop, PropDefinition, Metadata or Group, and Graph/Node no longer carry
  stored inputs/outputs/props.

# [0.5.0](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.4.4...@fbp/examples@0.5.0) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

## [0.4.4](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.4.3...@fbp/examples@0.4.4) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

## [0.4.3](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.4.2...@fbp/examples@0.4.3) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

## [0.4.2](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.4.1...@fbp/examples@0.4.2) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

## [0.4.1](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.4.0...@fbp/examples@0.4.1) (2026-12-05)

**Note:** Version bump only for package @fbp/examples

# [0.4.0](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.3.0...@fbp/examples@0.4.0) (2026-08-22)

### Bug Fixes

- rebuild dist before packing so published manifests resolve workspace deps ([818cb40](https://github.com/constructive-io/fbp/commit/818cb409995fb2cea77025294f07011650ba5dbd))

# [0.3.0](https://github.com/constructive-io/fbp/compare/@fbp/examples@0.2.0...@fbp/examples@0.3.0) (2026-08-22)

**Note:** Version bump only for package @fbp/examples

# 0.2.0 (2026-08-22)

### Features

- upstream the platform's fbp packages ([1122dc8](https://github.com/constructive-io/fbp/commit/1122dc855681bbdfe594ee92930ba7a5eb3fc938))
