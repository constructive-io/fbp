import { createHasher, Hasher, hashText } from './hash';
import { joinPath, TreeError, TreeNode } from './tree';

/**
 * Where a tree is kept: text by key, nothing more. Objects are written under
 * `objects/<hash>` and never change; named roots are written under
 * `refs/<name>`. A JSON file, a directory, a git repository or a database
 * table each implement these two methods.
 */
export interface Backend {
  read(key: string): Promise<string | undefined>;
  write(key: string, text: string): Promise<void>;
}

export function memoryBackend(entries: Record<string, string> = {}): Backend & { entries: Record<string, string> } {
  return {
    entries,
    read: async key => entries[key],
    write: async (key, text) => {
      entries[key] = text;
    },
  };
}

/** The part of `node:fs/promises` (or ZenFS, or any file system with the same shape) a directory backend needs. */
export interface FileSystem {
  readFile(path: string, encoding: 'utf8'): Promise<string>;
  writeFile(path: string, text: string): Promise<unknown>;
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
}

/** Keeps each key as a file under `dir`. */
export function directoryBackend(fs: FileSystem, dir: string): Backend {
  return {
    async read(key) {
      try {
        return await fs.readFile(`${dir}/${key}`, 'utf8');
      } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') return undefined;
        throw error;
      }
    },
    async write(key, text) {
      const file = `${dir}/${key}`;
      await fs.mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
      await fs.writeFile(file, text);
    },
  };
}

/** A backend per subtree, by path. `/` is required; a node is kept in the backend of its longest matching path. */
export type Mounts = { '/': Backend } & Record<string, Backend>;

export interface Storage {
  /** Writes every node not already stored and points `ref` at the root. Returns the root hash. */
  save(ref: string, root: TreeNode): Promise<string>;
  /** The tree `ref` points at, or undefined when the ref does not exist. */
  load<T extends TreeNode = TreeNode>(ref: string): Promise<T | undefined>;
  /** The root hash `ref` points at. */
  head(ref: string): Promise<string | undefined>;
}

export function createStorage(target: Backend | Mounts, hasher: Hasher = createHasher()): Storage {
  const mounts: Mounts = '/' in target ? (target as Mounts) : { '/': target as Backend };
  const points = Object.keys(mounts).sort((a, b) => b.length - a.length);
  const backendAt = (path: string): Backend =>
    mounts[points.find(point => point === '/' || path === point || path.startsWith(`${point}/`))];
  const written = new WeakMap<Backend, Set<string>>();

  async function write(node: TreeNode, path: string): Promise<string> {
    const hash = hasher.hashOf(node);
    const backend = backendAt(path);
    let seen = written.get(backend);
    if (!seen) written.set(backend, (seen = new Set()));
    // A subtree already written here is complete only if nothing under this path is mounted elsewhere.
    if (seen.has(hash) && !points.some(point => point.startsWith(path === '/' ? '/' : `${path}/`) && point !== path))
      return hash;
    await Promise.all((node.nodes ?? []).map(child => write(child, joinPath(path, child.name))));
    const key = `objects/${hash}`;
    if ((await backend.read(key)) === undefined) await backend.write(key, hasher.objectOf(node));
    seen.add(hash);
    return hash;
  }

  async function read(hash: string, path: string): Promise<TreeNode> {
    const text = await backendAt(path).read(`objects/${hash}`);
    if (text === undefined) throw new TreeError(`Missing object ${hash} for ${path}`);
    if (hashText(text) !== hash) throw new TreeError(`Object ${hash} for ${path} does not match its hash`);
    const { nodes, ...content } = JSON.parse(text) as { nodes?: [string, string][] };
    if (!nodes) return content;
    const children = await Promise.all(nodes.map(([name, child]) => read(child, joinPath(path, name))));
    return { ...content, nodes: children };
  }

  const head = (ref: string) => mounts['/'].read(`refs/${ref}`);

  return {
    head,
    async save(ref, root) {
      const hash = await write(root, '/');
      await mounts['/'].write(`refs/${ref}`, hash);
      return hash;
    },
    async load<T extends TreeNode>(ref: string) {
      const hash = await head(ref);
      return hash === undefined ? undefined : ((await read(hash, '/')) as T);
    },
  };
}
