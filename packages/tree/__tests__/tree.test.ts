import { mkdtemp, readdir } from 'node:fs/promises';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  canonical,
  changedPaths,
  createHasher,
  createStorage,
  directoryBackend,
  hashOf,
  memoryBackend,
  nodeAt,
  setAt,
} from '../src';

const tree = () => ({
  title: 'demo',
  nodes: [
    { name: 'graph', nodes: [{ name: 'price', value: 3 }, { name: 'tax', value: 0.2 }] },
    { name: 'workspace', active: 'price' },
  ],
});

describe('canonical form', () => {
  it('sorts keys, drops undefined and keeps array order', () => {
    expect(canonical({ b: [2, 1], a: undefined, c: { z: null, y: 'x' } })).toBe('{"b":[2,1],"c":{"y":"x","z":null}}');
  });

  it('keeps a key named __proto__', () => {
    const value = JSON.parse('{"__proto__":1,"a":2}');
    expect(canonical(value)).toBe('{"__proto__":1,"a":2}');
    expect(hashOf(value)).not.toBe(hashOf({ a: 2 }));
  });
});

describe('hashes', () => {
  it('ignores key order and sibling order', () => {
    const a = tree();
    const b = { nodes: [a.nodes[1], { nodes: [...a.nodes[0].nodes].reverse(), name: 'graph' }], title: 'demo' };
    expect(hashOf(a)).toBe(hashOf(b));
    expect(hashOf(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes a node and its ancestors only', () => {
    const before = tree();
    const after = setAt(before, '/graph/price', { name: 'price', value: 4 });
    expect(changedPaths(before, after)).toEqual(['/graph/price', '/graph', '/']);
    expect(nodeAt(after, '/workspace')).toBe(nodeAt(before, '/workspace'));
    expect(changedPaths(before, tree())).toEqual([]);
  });

  it('reports added and removed nodes', () => {
    const before = tree();
    const after = setAt(setAt(before, '/graph/tax', undefined), '/graph/total', { value: 1 });
    expect(changedPaths(before, after)).toEqual(['/graph/tax', '/graph/total', '/graph', '/']);
  });

  it('applies a format rule to content', () => {
    const { hashOf: setHash } = createHasher(({ tags, ...rest }) => ({ ...rest, tags: [...(tags as string[])].sort() }));
    expect(setHash({ tags: ['b', 'a'] })).toBe(setHash({ tags: ['a', 'b'] }));
    expect(hashOf({ tags: ['b', 'a'] })).not.toBe(hashOf({ tags: ['a', 'b'] }));
  });
});

describe('paths', () => {
  it('reads and writes by path', () => {
    const root = tree();
    expect(nodeAt(root, '/graph/tax')).toEqual({ name: 'tax', value: 0.2 });
    expect(nodeAt(root, '/')).toBe(root);
    expect(nodeAt(root, '/graph/none')).toBeUndefined();
    expect(setAt(root, '/graph/tax', nodeAt(root, '/graph/tax'))).toBe(root);
    expect(nodeAt(setAt(root, '/graph/tax', { value: 1 }), '/graph/tax')).toEqual({ name: 'tax', value: 1 });
    expect(() => setAt(root, '/none/tax', { value: 1 })).toThrow('No node at /none');
    expect(() => nodeAt(root, 'graph')).toThrow('must start with "/"');
  });
});

describe('storage', () => {
  it('round-trips a tree and writes only what changed', async () => {
    const backend = memoryBackend();
    const storage = createStorage(backend);
    const root = tree();
    const hash = await storage.save('main', root);
    expect(hash).toBe(hashOf(root));
    expect(await storage.head('main')).toBe(hash);
    expect(hashOf(await storage.load('main'))).toBe(hash);
    expect(await storage.load('other')).toBeUndefined();

    const count = Object.keys(backend.entries).length;
    await storage.save('main', setAt(root, '/graph/price', { value: 4 }));
    expect(Object.keys(backend.entries).length).toBe(count + 3);
  });

  it('keeps each subtree in the backend mounted at its path', async () => {
    const [disk, session] = [memoryBackend(), memoryBackend()];
    const storage = createStorage({ '/': disk, '/workspace': session });
    const root = tree();
    await storage.save('main', root);
    expect(Object.keys(session.entries)).toEqual([`objects/${hashOf(nodeAt(root, '/workspace'))}`]);
    expect(Object.keys(disk.entries)).toHaveLength(5);
    expect(hashOf(await storage.load('main'))).toBe(hashOf(root));
  });

  it('writes a moved subtree into the backends of its new paths', async () => {
    const [disk, session] = [memoryBackend(), memoryBackend()];
    const storage = createStorage({ '/': disk, '/b/x': session });
    const moved = { name: 'a', nodes: [{ name: 'x', value: 1 }] };
    await storage.save('main', { nodes: [moved] });
    const root = { nodes: [{ ...moved, name: 'b' }] };
    await storage.save('main', root);
    expect(hashOf(await storage.load('main'))).toBe(hashOf(root));
  });

  it('rejects an object that does not match its hash', async () => {
    const backend = memoryBackend();
    const storage = createStorage(backend);
    const root = tree();
    await storage.save('main', root);
    backend.entries[`objects/${hashOf(nodeAt(root, '/workspace'))}`] = '{"name":"workspace"}';
    await expect(storage.load('main')).rejects.toThrow('does not match its hash');
  });

  it('stores in a directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fbp-tree-'));
    const root = tree();
    await createStorage(directoryBackend(fs, dir)).save('main', root);
    expect(await readdir(join(dir, 'objects'))).toHaveLength(5);
    expect(hashOf(await createStorage(directoryBackend(fs, dir)).load('main'))).toBe(hashOf(root));
  });
});
