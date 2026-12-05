# @fbp/state

A framework-free store over a content-addressed tree ([`@fbp/tree`](../tree)): read, write and subscribe by path, transactions, undo and storage. It has no dependency on React or any UI library, and none on the fbp spec; any tree of plain JSON nodes works, an fbp graph included.

```ts
import { createStore } from '@fbp/state';
import { createStorage, memoryBackend } from '@fbp/tree';

const store = createStore(
  { nodes: [{ name: 'graph', nodes: [{ name: 'price', value: 3 }] }, { name: 'workspace' }] },
  { storage: createStorage(memoryBackend()), untracked: ['/workspace'] }
);

const stop = store.subscribe('/graph/price', () => console.log(store.get('/graph/price')));

store.set('/graph/price', { value: 4 }); // logs { name: 'price', value: 4 }
store.update('/graph/price', price => ({ ...price, value: 5 }));
store.transaction(() => {
  // several writes, one undo step, one notification
});

store.undo();
store.redo();
await store.save('main'); // returns the root hash
await store.load('main');
```

## How it works

The state is one immutable root. A write builds a new root that shares every untouched node with the old one, so:

- **Subscriptions are by path.** A listener runs only when the hash of its node changed, which covers everything under it. Writing equal content notifies nobody.
- **Undo is keeping earlier roots.** `undo` and `redo` move between them; `limit` caps how many are kept (100 by default).
- **Untracked paths** (view state such as the active pane) add no undo step and are left as they are by undo and redo.
- **Storage is an option.** `save` and `load` go through an `@fbp/tree` storage, so where the tree is kept (memory, a directory, backends mounted by path, a private database) is decided by the caller.

For an fbp graph, pass the graph hasher and storage from `@fbp/spec` and write with its helpers:

```ts
import { createStorage, graphHasher, insertNode } from '@fbp/spec';

const store = createStore(graph, { hasher: graphHasher, storage: createStorage(backend) });
store.update('/', graph => insertNode(graph, '/', { name: 'sum', type: 'math:add' }));
```

React bindings are in [`@fbp/state-react`](../state-react).
