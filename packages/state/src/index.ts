import { createHasher, type Hasher, nodeAt, segments, setAt, type Storage, type TreeNode } from '@fbp/tree';

export type { TreeNode } from '@fbp/tree';

export interface StoreOptions {
  /** How nodes are hashed; pass the hasher of the tree's format. Defaults to the plain `@fbp/tree` rule. */
  hasher?: Hasher;
  /** Where `save` and `load` keep the tree. */
  storage?: Storage;
  /** Paths left out of undo: a write there adds no undo step, and undo and redo leave those subtrees as they are. */
  untracked?: string[];
  /** How many undo steps are kept. Defaults to 100. */
  limit?: number;
}

export interface Store<T extends TreeNode> {
  /** The node at `path` (the root by default). The same object is returned until that node changes. */
  get<N extends TreeNode = T>(path?: string): N | undefined;
  /** Replaces, adds or removes (`undefined`) the node at `path`. */
  set<N extends TreeNode>(path: string, node: N | undefined): void;
  /** Replaces the node at `path` with what `change` returns for it. */
  update<N extends TreeNode = T>(path: string, change: (node: N) => N): void;
  /** Runs several writes as one undo step and one notification. If `run` throws, none of them apply. */
  transaction(run: () => void): void;
  /** Calls `listener` after a write that changed the node at `path` or anything under it. Returns the unsubscribe. */
  subscribe(path: string, listener: () => void): () => void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** The content hash of the node at `path` (the root by default). */
  hash(path?: string): string | undefined;
  /** Replaces the whole tree and forgets undo history. */
  reset(root: T): void;
  /** Writes the tree to storage under `ref` and returns its hash. */
  save(ref: string): Promise<string>;
  /** Replaces the tree with the one stored under `ref`; false when there is none. */
  load(ref: string): Promise<boolean>;
}

export function createStore<T extends TreeNode>(initial: T, options: StoreOptions = {}): Store<T> {
  const { hasher = createHasher(), storage, limit = 100 } = options;
  const untracked = (options.untracked ?? []).map(path => `/${segments(path).join('/')}`);
  const subscriptions = new Set<{ path: string; listener: () => void }>();
  let root = initial;
  let undone: T[] = [];
  let redone: T[] = [];
  let open: T | undefined;

  const same = (a: TreeNode | undefined, b: TreeNode | undefined) =>
    a === b || (!!a && !!b && hasher.hashOf(a) === hasher.hashOf(b));

  /** `to`, with every untracked subtree as it is in `from`, where both have a place for it. */
  const carry = (from: T, to: T): T =>
    untracked.reduce((next, path) => {
      const parent = path.slice(0, path.lastIndexOf('/')) || '/';
      return nodeAt(next, parent) && nodeAt(from, parent) ? setAt(next, path, nodeAt(from, path)) : next;
    }, to);

  function commit(before: T, history: boolean) {
    if (same(before, root)) {
      root = before;
      return;
    }
    // A write that only touched untracked subtrees is not an undo step.
    if (history && !same(carry(root, before), root)) {
      undone = limit > 0 ? [...undone, before].slice(-limit) : [];
      redone = [];
    }
    for (const { path, listener } of [...subscriptions]) {
      if (!same(nodeAt(before, path), nodeAt(root, path))) listener();
    }
  }

  function write(next: T) {
    if (open !== undefined) {
      root = next;
      return;
    }
    const before = root;
    root = next;
    commit(before, true);
  }

  /** Moves to the newest root of `from`, leaving the current one on the other stack. */
  function travel(from: T[], back: (stacks: { from: T[]; to: T }) => void) {
    if (open !== undefined) throw new Error('Cannot undo or redo inside a transaction');
    const target = from[from.length - 1];
    if (!target) return;
    const before = root;
    root = carry(before, target);
    back({ from: from.slice(0, -1), to: before });
    commit(before, false);
  }

  const store: Store<T> = {
    get: <N extends TreeNode = T>(path = '/') => nodeAt(root, path) as TreeNode as N | undefined,
    set: (path, node) => write(setAt(root, path, node)),
    update<N extends TreeNode = T>(path: string, change: (node: N) => N) {
      const node = nodeAt(root, path) as TreeNode as N | undefined;
      if (!node) throw new Error(`No node at ${path}`);
      store.set(path, change(node));
    },
    transaction(run) {
      if (open !== undefined) return run();
      const before = (open = root);
      try {
        run();
      } catch (error) {
        root = before;
        throw error;
      } finally {
        open = undefined;
      }
      commit(before, true);
    },
    subscribe(path, listener) {
      const subscription = { path, listener };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },
    undo() {
      travel(undone, ({ from, to }) => {
        undone = from;
        redone = [...redone, to];
      });
    },
    redo() {
      travel(redone, ({ from, to }) => {
        redone = from;
        undone = [...undone, to];
      });
    },
    canUndo: () => undone.length > 0,
    canRedo: () => redone.length > 0,
    hash(path = '/') {
      const node = nodeAt(root, path);
      return node && hasher.hashOf(node);
    },
    reset(next) {
      if (open !== undefined) throw new Error('Cannot reset inside a transaction');
      const before = root;
      const forgot = same(before, next) && undone.length + redone.length > 0;
      root = next;
      undone = [];
      redone = [];
      commit(before, false);
      // Equal content with its history gone still changes what the root's listeners can undo.
      if (forgot) for (const { path, listener } of [...subscriptions]) if (path === '/') listener();
    },
    save(ref) {
      if (!storage) throw new Error('The store has no storage');
      return storage.save(ref, root);
    },
    async load(ref) {
      if (!storage) throw new Error('The store has no storage');
      const loaded = await storage.load<T>(ref);
      if (loaded) store.reset(loaded);
      return !!loaded;
    },
  };
  return store;
}
