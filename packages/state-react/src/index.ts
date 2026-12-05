import type { Store, TreeNode } from '@fbp/state';
import { useCallback, useSyncExternalStore } from 'react';

/** The node at `path`. The component re-renders only when that node or something under it changes. */
export function useNode<N extends TreeNode = TreeNode>(store: Store<TreeNode>, path = '/'): N | undefined {
  const subscribe = useCallback((listener: () => void) => store.subscribe(path, listener), [store, path]);
  const get = useCallback(() => store.get<N>(path), [store, path]);
  return useSyncExternalStore(subscribe, get, get);
}

export interface History {
  canUndo: boolean;
  canRedo: boolean;
  undo(): void;
  redo(): void;
}

/** Undo and redo for a store, re-rendering when either becomes available or unavailable. */
export function useHistory(store: Store<TreeNode>): History {
  const subscribe = useCallback((listener: () => void) => store.subscribe('/', listener), [store]);
  const canUndo = useSyncExternalStore(subscribe, store.canUndo, store.canUndo);
  const canRedo = useSyncExternalStore(subscribe, store.canRedo, store.canRedo);
  return { canUndo, canRedo, undo: store.undo, redo: store.redo };
}
