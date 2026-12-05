import { memoryBackend } from '@fbp/tree';

import { changedPaths, createStorage, defineProps, type Graph, hashOf, insertNode, propsOf, setParam } from '../src';

const graph = (): Graph => ({
  context: 'js',
  nodes: [
    { name: 'a', type: 'const:number', props: [{ name: 'value', value: 2 }, { name: 'label', value: 'A' }] },
    { name: 'b', type: 'const:number', props: [{ name: 'value', value: 3 }] },
    { name: 'sum', type: 'math:add' },
  ],
  edges: [
    { src: { node: 'a', port: 'value' }, dst: { node: 'sum', port: 'a' } },
    { src: { node: 'b', port: 'value' }, dst: { node: 'sum', port: 'b' } },
  ],
  definitions: [
    { context: 'js', category: 'math', name: 'add' },
    { context: 'js', category: 'const', name: 'number' },
  ],
});

describe('graph hashes', () => {
  it('do not depend on the order of nodes, props, edges or definitions', () => {
    const a = graph();
    const b: Graph = {
      ...a,
      nodes: [a.nodes[2], a.nodes[1], { ...a.nodes[0], props: [...a.nodes[0].props].reverse() }],
      edges: [...a.edges].reverse(),
      definitions: [...a.definitions].reverse(),
    };
    expect(hashOf(b)).toBe(hashOf(a));
    expect(hashOf({ ...a.nodes[2], props: [], edges: [], nodes: [] })).toBe(hashOf(a.nodes[2]));
  });

  it('keep the order of edges into one port', () => {
    const edge = (node: string) => ({ src: { node, port: 'value' }, dst: { node: 'sum', port: 'values' } });
    const a: Graph = { nodes: [], edges: [edge('a'), edge('b')] };
    expect(hashOf({ ...a, edges: [edge('b'), edge('a')] })).not.toBe(hashOf(a));
  });

  it('cover the definitions table', () => {
    const a = graph();
    const b: Graph = { ...a, definitions: [a.definitions[0], { ...a.definitions[1], category: 'flow' }] };
    expect(hashOf(b)).not.toBe(hashOf(a));
    expect(changedPaths(a, b)).toEqual(['/']);
  });

  it('report the nodes an edit touched', () => {
    const a = graph();
    const b = setParam(a, '/b', { name: 'value', type: 'number' }, 5);
    expect(changedPaths(a, b)).toEqual(['/b', '/']);
  });

  it('are the keys a graph is stored under', async () => {
    const backend = memoryBackend();
    const storage = createStorage(backend);
    const a = graph();
    expect(await storage.save('main', a)).toBe(hashOf(a));
    const loaded = await storage.load<Graph>('main');
    expect(hashOf(loaded)).toBe(hashOf(a));
    expect(loaded.nodes.map(node => node.type)).toEqual(['const:number', 'const:number', 'math:add']);
  });
  it('load an empty graph that can be edited', async () => {
    const storage = createStorage(memoryBackend());
    await storage.save('main', { nodes: [], edges: [] });
    const loaded = await storage.load<Graph>('main');
    expect(insertNode(loaded, '/', { name: 'a', type: 'const:number' }).nodes).toHaveLength(1);
    expect(loaded.edges).toEqual([]);
  });
});

describe('typed props', () => {
  const props = defineProps([
    { name: 'speed', type: 'number', default: 1 },
    { name: 'mode', type: 'string', options: ['loop', 'once'], default: 'loop' },
    { name: 'label', type: 'string' },
    { name: 'data' },
  ]);

  it('reads stored values over defaults with the declared types', () => {
    const values = propsOf({ props: [{ name: 'speed', value: 4 }] }, props);
    const speed: number = values.speed;
    const mode: 'loop' | 'once' = values.mode;
    const label: string | undefined = values.label;
    expect({ speed, mode, label }).toEqual({ speed: 4, mode: 'loop', label: undefined });
    // @ts-expect-error not a declared prop
    expect(values.missing).toBeUndefined();
  });

  it('resolves references', () => {
    const node = { props: [{ name: 'speed', value: { ref: '../rate' } }] };
    expect(propsOf(node, props, () => 9).speed).toBe(9);
  });
});
