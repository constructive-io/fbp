# @fbp/state-react

React hooks for [`@fbp/state`](../state). They are a thin layer over `useSyncExternalStore`; the store itself has no React in it.

```tsx
import { createStore } from '@fbp/state';
import { useHistory, useNode } from '@fbp/state-react';

const store = createStore({ nodes: [{ name: 'graph', nodes: [{ name: 'price', value: 3 }] }] });

function Price() {
  // re-renders only when /graph/price or something under it changes
  const price = useNode<{ value: number }>(store, '/graph/price');
  return <input value={price.value} onChange={e => store.set('/graph/price', { value: Number(e.target.value) })} />;
}

function Toolbar() {
  const { canUndo, canRedo, undo, redo } = useHistory(store);
  return (
    <>
      <button disabled={!canUndo} onClick={undo}>Undo</button>
      <button disabled={!canRedo} onClick={redo}>Redo</button>
    </>
  );
}
```

The store is passed to the hooks directly, so how it reaches a component (a module, a prop, your own context) is up to the app.
