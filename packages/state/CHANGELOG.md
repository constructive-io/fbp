# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [0.3.0](https://github.com/constructive-io/fbp/compare/@fbp/state@0.2.0...@fbp/state@0.3.0) (2026-12-05)

**Note:** Version bump only for package @fbp/state

# 0.2.0 (2026-12-05)

### Bug Fixes

- **state:** a zero history limit keeps no undo steps ([4512d74](https://github.com/constructive-io/fbp/commit/4512d747aa8773ca428c48e6a151a4345bea16c9))
- **state:** notify root listeners when a reset clears history without changing content ([b809035](https://github.com/constructive-io/fbp/commit/b809035b7b7ec1144837d0e5bbe6e2dd37142001))
- **state:** redo restores untracked nodes under a parent that undo removed ([1ae36ce](https://github.com/constructive-io/fbp/commit/1ae36ce119751ce301fae1638d90841624403762))
- **state:** untracked paths ignore a trailing slash ([0a137ff](https://github.com/constructive-io/fbp/commit/0a137ffb7a2147780b60ab295815ace8ed0470e2))

### Features

- **state:** framework-free store over the tree with undo and storage; React hooks ([db78efa](https://github.com/constructive-io/fbp/commit/db78efae8882157daf5f2481aa2de4e354aa38a1))
