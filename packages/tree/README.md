# @fbp/tree

A content-addressed tree of plain JSON nodes: one canonical form, a hash per node, reads and writes by path, and storage backends you mount by path.

It knows nothing about flow-based programming. `@fbp/spec` says what the nodes of a graph mean; this package only says how a tree of JSON is addressed, hashed and stored.

```ts
import { changedPaths, createStorage, hashOf, memoryBackend, nodeAt, setAt } from '@fbp/tree';

const before = { nodes: [{ name: 'graph', nodes: [{ name: 'price', value: 3 }] }] };
const after = setAt(before, '/graph/price', { value: 4 });

nodeAt(after, '/graph/price'); // { name: 'price', value: 4 }
changedPaths(before, after); // ['/graph/price', '/graph', '/']

const storage = createStorage(memoryBackend());
await storage.save('main', after); // returns hashOf(after)
await storage.load('main');
```

## The tree

A node is a JSON object. Its children are the array under `nodes`, each with a `name` that is unique among its siblings. Every other key is the node's own content. A path is the names from the root: `/graph/price`; `/` is the root.

Nodes are never mutated. `setAt` returns a new root that shares every node off the written path with the old one, so keeping an old root is a complete earlier version.

## Canonical form and hashes

The stored form of a node is its content plus `nodes` as a list of `[name, hash]` pairs sorted by name, serialized as JSON with object keys sorted, `undefined` entries dropped, arrays in their given order and no whitespace. The hash of a node is the SHA-256 of that text in UTF-8, as lowercase hex.

So a hash covers a node and everything under it, sibling order and key order do not affect it, and a change moves only the hashes of the changed node and its ancestors.

A format built on the tree can pass `createHasher(normalize)` a rule that orders a node's content, for lists that are really sets. `@fbp/spec` does this for props, edges and definitions.

## Storage

A backend reads and writes text by key:

```ts
interface Backend {
  read(key: string): Promise<string | undefined>;
  write(key: string, text: string): Promise<void>;
}
```

`createStorage` writes each node once under `objects/<hash>` and each named root under `refs/<name>`, the layout git uses. Saving a changed tree writes only the changed nodes. Loading checks every object against its hash.

Included backends: `memoryBackend()` and `directoryBackend(fs, dir)`, which takes `node:fs/promises` or any file system with the same `readFile`/`writeFile`/`mkdir` (ZenFS, an Isomorphic Git working tree). Any other store (one JSON file, a git object database, a database table) is the same two methods.

Backends are mounted by path, so different subtrees can live in different places:

```ts
createStorage({ '/': directoryBackend(fs, './project'), '/workspace': memoryBackend() });
```

A node is kept in the backend of its longest matching mount path; refs are kept in `/`.
