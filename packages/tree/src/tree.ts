export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/**
 * A node of the tree: plain JSON, with its children under `nodes`, each named
 * uniquely among its siblings. Every other key is the node's own content. The
 * root may be unnamed.
 */
export type TreeNode = TreeShape | (TreeShape & { [key: string]: unknown });

interface TreeShape {
  name?: string;
  nodes?: TreeNode[];
}

export class TreeError extends Error {}

/** `/a/b` -> ['a', 'b']; `/` -> []. */
export function segments(path: string): string[] {
  if (!path.startsWith('/')) throw new TreeError(`Path must start with "/": ${path}`);
  return path.split('/').filter(Boolean);
}

export const joinPath = (parent: string, name: string): string =>
  parent === '/' ? `/${name}` : `${parent}/${name}`;

export function nodeAt<T extends TreeNode>(root: T, path: string): T | undefined {
  let node: TreeNode | undefined = root;
  for (const name of segments(path)) {
    node = node.nodes?.find(child => child.name === name);
    if (!node) return undefined;
  }
  return node as T;
}

/**
 * A new root with the node at `path` replaced, added, or removed (`undefined`).
 * Nodes off the path are shared with the old root, and a write that changes
 * nothing returns the old root itself.
 */
export function setAt<T extends TreeNode, N extends TreeNode>(root: T, path: string, node: N | undefined): T {
  const names = segments(path);
  if (!names.length) {
    if (!node) throw new TreeError('The root cannot be removed');
    return node as TreeNode as T;
  }
  const write = (parent: TreeNode, depth: number): TreeNode => {
    const name = names[depth];
    const children = parent.nodes ?? [];
    const index = children.findIndex(child => child.name === name);
    const before = children[index];
    let after: TreeNode | undefined;
    if (depth < names.length - 1) {
      if (!before) throw new TreeError(`No node at ${'/' + names.slice(0, depth + 1).join('/')}`);
      after = write(before, depth + 1);
    } else {
      after = node && node.name !== name ? { ...(node as TreeNode), name } : node;
    }
    if (after === before) return parent;
    const nodes = !after
      ? children.filter((_, i) => i !== index)
      : before
        ? children.map((child, i) => (i === index ? after : child))
        : [...children, after];
    return { ...parent, nodes };
  };
  return write(root, 0) as T;
}
