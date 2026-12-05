import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

import { joinPath, Json, TreeNode } from './tree';

/** Rewrites a node's own content (never its children) before it is serialized. */
export type Normalize = (content: Record<string, unknown>) => Record<string, unknown>;

/**
 * The canonical form of a JSON value: object keys sorted, `undefined` entries
 * dropped, arrays kept in order, no whitespace.
 */
export function canonical(value: unknown): string {
  return JSON.stringify(ordered(value));
}

function ordered(value: unknown): Json {
  if (Array.isArray(value)) return value.map(ordered);
  if (value === null || typeof value !== 'object') return (value ?? null) as Json;
  const record = value as Record<string, unknown>;
  const out: Record<string, Json> = {};
  for (const key of Object.keys(record).sort()) {
    if (record[key] !== undefined) out[key] = ordered(record[key]);
  }
  return out;
}

export const hashText = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

const byName = (nodes: TreeNode[]) =>
  [...nodes].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

export interface Hasher {
  /** The stored form of one node: its content, with each child replaced by `[name, hash]`. */
  objectOf(node: TreeNode): string;
  /** The content hash of a node: SHA-256 of its stored form, as hex. */
  hashOf(node: TreeNode): string;
  /** Paths of the nodes that differ between two roots, a changed child before its parent. */
  changedPaths(before: TreeNode, after: TreeNode): string[];
}

/**
 * A hasher for one kind of tree. `normalize` puts a node's content into the
 * order its format defines (for example, a list that is really a set). Hashes
 * are remembered per node object, so nodes must never be mutated.
 */
export function createHasher(normalize: Normalize = content => content): Hasher {
  const objects = new WeakMap<TreeNode, string>();
  const hashes = new WeakMap<TreeNode, string>();

  function objectOf(node: TreeNode): string {
    let object = objects.get(node);
    if (object === undefined) {
      const { nodes, ...content } = node as TreeNode & Record<string, unknown>;
      object = canonical({
        ...normalize(content),
        ...(nodes?.length ? { nodes: byName(nodes).map(child => [child.name, hashOf(child)]) } : {}),
      });
      objects.set(node, object);
    }
    return object;
  }

  function hashOf(node: TreeNode): string {
    let hash = hashes.get(node);
    if (hash === undefined) {
      hash = hashText(objectOf(node));
      hashes.set(node, hash);
    }
    return hash;
  }

  function changedPaths(before: TreeNode, after: TreeNode): string[] {
    const paths: string[] = [];
    const walk = (a: TreeNode | undefined, b: TreeNode | undefined, path: string) => {
      if (a && b && hashOf(a) === hashOf(b)) return;
      const names = new Set([...(a?.nodes ?? []), ...(b?.nodes ?? [])].map(child => child.name));
      for (const name of [...names].sort()) {
        walk(
          a?.nodes?.find(child => child.name === name),
          b?.nodes?.find(child => child.name === name),
          joinPath(path, name)
        );
      }
      paths.push(path);
    };
    walk(before, after, '/');
    return paths;
  }

  return { objectOf, hashOf, changedPaths };
}

export const { objectOf, hashOf, changedPaths } = createHasher();
