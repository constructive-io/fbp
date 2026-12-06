import type { Graph, Node } from '@fbp/spec';

import { mathDefinitions } from '../__fixtures__/math-definitions';
import { evaluate } from '../src/evaluate';
import { validateGraph } from '../src/validate';

const edge = (src: string, srcPort: string, dst: string, dstPort: string) => ({
  src: { node: src, port: srcPort },
  dst: { node: dst, port: dstPort }
});

/** A subnet whose inner multiply reads `b` from `ref`. */
const subnet = (name: string, ref: string, inner?: Node): Node => ({
  name,
  type: 'core:subnet',
  nodes: [
    { name: 'in', type: 'core:graphInput', props: [{ name: 'default', value: 2 }] },
    inner ?? { name: 'times', type: 'math:multiply', props: [{ name: 'b', value: { ref } }] },
    { name: 'out', type: 'core:graphOutput' }
  ],
  edges: [edge('in', 'value', inner?.name ?? 'times', inner ? 'in' : 'a'), edge(inner?.name ?? 'times', inner ? 'out' : 'product', 'out', 'value')]
});

const page = (nodes: Node[], edges = [] as Graph['edges']): Graph => ({ name: 'page', context: 'js', nodes, edges });
const cyclesOf = (graph: Graph) =>
  validateGraph(graph, { definitions: mathDefinitions }).filter(e => e.code === 'CYCLE_DETECTED').map(e => e.path);
const run = (graph: Graph, outputNode: string) =>
  evaluate(graph, { definitions: mathDefinitions, outputNode, outputPort: 'out' });

describe('references that loop through a subnet', () => {
  it('a node that refers to the subnet enclosing it is a cycle, absolute or relative', async () => {
    for (const ref of ['/sub', '../sub']) {
      const graph = page([subnet('sub', ref)]);
      expect(cyclesOf(graph)).toEqual([['sub', 'sub']]);
      await expect(run(graph, 'sub')).rejects.toThrow('Graph "page" contains a cycle: sub -> sub');
    }
  });

  it('holds from a subnet nested deeper', async () => {
    const graph = page([subnet('sub', '', subnet('deep', '/sub'))]);
    expect(cyclesOf(graph)).toEqual([['sub', 'sub']]);
    await expect(run(graph, 'sub')).rejects.toThrow('Graph "page" contains a cycle: sub -> sub');
  });

  it('a node that refers to a sibling fed by its own subnet is a cycle', async () => {
    const graph = page(
      [subnet('sub', '/double'), { name: 'double', type: 'math:add', props: [{ name: 'b', value: 1 }] }],
      [edge('sub', 'out', 'double', 'a')]
    );
    expect(cyclesOf(graph)).toEqual([['sub', 'double', 'sub']]);
    await expect(run(graph, 'sub')).rejects.toThrow('Graph "page" contains a cycle: sub -> double -> sub');
  });

  it('a reference out to an independent node is not a cycle', async () => {
    const graph = page([
      { name: 'rate', type: 'const:number', props: [{ name: 'value', value: 5 }] },
      subnet('sub', '/rate')
    ]);
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(await run(graph, 'sub')).toBe(10);
  });

  it('a typed reference that a wire overrides is not read, so it is not a cycle', async () => {
    const graph = page(
      [
        { name: 'rate', type: 'const:number', props: [{ name: 'value', value: 5 }] },
        {
          ...subnet('sub', '/double'),
          nodes: [
            { name: 'in', type: 'core:graphInput', props: [{ name: 'default', value: 2 }] },
            { name: 'rate', type: 'core:graphInput' },
            { name: 'times', type: 'math:multiply', props: [{ name: 'b', value: { ref: '/double' } }] },
            { name: 'out', type: 'core:graphOutput' }
          ],
          edges: [edge('in', 'value', 'times', 'a'), edge('rate', 'value', 'times', 'b'), edge('times', 'product', 'out', 'value')]
        },
        { name: 'double', type: 'math:add', props: [{ name: 'b', value: 1 }] }
      ],
      [edge('rate', 'value', 'sub', 'rate'), edge('sub', 'out', 'double', 'a')]
    );
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(await evaluate(graph, { definitions: mathDefinitions, outputNode: 'double', outputPort: 'sum' })).toBe(11);
  });

  it('a `.prop` reference reads what that prop refers to, even on a wired input', async () => {
    const graph = page(
      [
        { name: 'one', type: 'const:number', props: [{ name: 'value', value: 1 }] },
        { name: 'held', type: 'math:add', props: [{ name: 'b', value: { ref: './reader' } }] },
        { name: 'reader', type: 'math:add', props: [{ name: 'a', value: 1 }, { name: 'b', value: { ref: './held.b' } }] }
      ],
      [edge('one', 'value', 'held', 'a'), edge('one', 'value', 'held', 'b')]
    );
    expect(cyclesOf(graph)).toEqual([['reader', 'reader']]);
    await expect(evaluate(graph, { definitions: mathDefinitions, outputNode: 'reader', outputPort: 'sum' }))
      .rejects.toThrow('Graph "page" contains a cycle: reader -> reader');
  });

  it('a reference on a node the subnet never reads is not a dependency of the subnet', async () => {
    const unused: Node = { name: 'unused', type: 'math:add', props: [{ name: 'a', value: 1 }, { name: 'b', value: { ref: '/page' } }] };
    const sub = subnet('sub', '');
    const graph = page(
      [
        { ...sub, nodes: [...sub.nodes!.map(n => (n.name === 'times' ? { ...n, props: [{ name: 'b', value: 3 }] } : n)), unused] },
        { name: 'page', type: 'math:add', props: [{ name: 'b', value: 1 }] }
      ],
      [edge('sub', 'out', 'page', 'a')]
    );
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(await evaluate(graph, { definitions: mathDefinitions, outputNode: 'page', outputPort: 'sum' })).toBe(7);
  });

  it('a node the subnet reads only through a reference still counts', async () => {
    const sub = subnet('sub', './held');
    const graph = page(
      [
        { ...sub, nodes: [...sub.nodes!, { name: 'held', type: 'math:add', props: [{ name: 'a', value: 1 }, { name: 'b', value: { ref: '/page' } }] }] },
        { name: 'page', type: 'math:add', props: [{ name: 'b', value: 1 }] }
      ],
      [edge('sub', 'out', 'page', 'a')]
    );
    expect(cyclesOf(graph)).toEqual([['sub', 'page', 'sub']]);
    await expect(evaluate(graph, { definitions: mathDefinitions, outputNode: 'page', outputPort: 'sum' }))
      .rejects.toThrow('Graph "page" contains a cycle: sub -> page -> sub');
  });

  it('a default on a subnet input or parameter is plain JSON, never a dependency', async () => {
    const sub: Node = {
      name: 'sub',
      type: 'core:subnet',
      nodes: [
        { name: 'in', type: 'core:graphInput', props: [{ name: 'default', value: { ref: '/sub' } }] },
        { name: 'rate', type: 'core:graphProp', props: [{ name: 'default', value: { ref: '/sub' } }] },
        { name: 'times', type: 'math:multiply', props: [{ name: 'b', value: 3 }] },
        { name: 'out', type: 'core:graphOutput' }
      ],
      edges: [edge('in', 'value', 'times', 'a'), edge('times', 'product', 'out', 'value')]
    };
    const graph = page(
      [{ name: 'two', type: 'const:number', props: [{ name: 'value', value: 2 }] }, sub],
      [edge('two', 'value', 'sub', 'in')]
    );
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(await run(graph, 'sub')).toBe(6);

    // Another node reading that default gets the stored JSON; the `{ ref }` inside it is not followed.
    sub.nodes = [
      { name: 'rate', type: 'core:graphProp', props: [{ name: 'default', value: { ref: '/sub' } }] },
      { name: 'peek', type: 'const:number', props: [{ name: 'value', value: { ref: 'rate.default' } }] },
      { name: 'out', type: 'core:graphOutput' }
    ];
    sub.edges = [edge('peek', 'value', 'out', 'value')];
    graph.edges = [];
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(cyclesOf(graph)).toEqual([]);
    expect(await run(graph, 'sub')).toEqual({ ref: '/sub' });
  });

  it('inner nodes no subnet output reads never create a cycle, even referring to each other', async () => {
    const sub = subnet('sub', '');
    sub.nodes![1].props = [{ name: 'b', value: 3 }];
    sub.nodes!.push(
      { name: 'x', type: 'const:number', props: [{ name: 'value', value: { ref: './y' } }] },
      { name: 'y', type: 'const:number', props: [{ name: 'value', value: { ref: './x' } }] },
      { name: 'p', type: 'math:add', props: [{ name: 'b', value: 1 }] },
      { name: 'q', type: 'math:add', props: [{ name: 'b', value: 1 }] }
    );
    sub.edges!.push(edge('p', 'sum', 'q', 'a'), edge('q', 'sum', 'p', 'a'));
    const graph = page([sub]);
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(await run(graph, 'sub')).toBe(6);

    // The same loop is a cycle once an output reads it.
    sub.nodes![1].props = [{ name: 'b', value: { ref: './x' } }];
    expect(cyclesOf(graph)).toEqual([['sub/x', 'sub/y', 'sub/x']]);
    await expect(run(graph, 'sub')).rejects.toThrow('contains a cycle: x -> y -> x');
  });

  it('a loop an output reaches through a `.prop` reference is a cycle, in a subnet with a slash in its name too', async () => {
    for (const name of ['sub', 'a/b']) {
      const sub = subnet(name, './x.value');
      sub.nodes!.push(
        { name: 'x', type: 'const:number', props: [{ name: 'value', value: { ref: './y' } }] },
        { name: 'y', type: 'const:number', props: [{ name: 'value', value: { ref: './x' } }] }
      );
      const graph = page([sub]);
      expect(cyclesOf(graph)).toEqual([[`${name}/y`, `${name}/x`, `${name}/y`]]);
      await expect(run(graph, name)).rejects.toThrow('contains a cycle: y -> x -> y');
    }
  });

  it('a typed value on a subnet input that is wired is never read, so it is no dependency', async () => {
    for (const name of ['sub', 'a/b']) {
      const child: Node = { ...subnet('c', ''), props: [{ name: 'in', value: { ref: './c' } }] };
      child.nodes = child.nodes!.map(n => (n.name === 'times' ? { ...n, props: [{ name: 'b', value: 2 }] } : n));
      const outer: Node = {
        name,
        type: 'core:subnet',
        nodes: [{ name: 'n', type: 'const:number', props: [{ name: 'value', value: 3 }] }, child, { name: 'out', type: 'core:graphOutput' }],
        edges: [edge('n', 'value', 'c', 'in'), edge('c', 'out', 'out', 'value')]
      };
      expect(validateGraph(page([outer]), { definitions: mathDefinitions })).toEqual([]);
      expect(await run(page([outer]), name)).toBe(6);
      // The same value is read once the subnet declares a parameter of that name.
      const declared = { ...outer, nodes: outer.nodes!.map(n => (n === child ? { ...child, nodes: [...child.nodes!, { name: 'in_prop', type: 'core:graphProp', props: [{ name: 'propName', value: 'in' }] }] } : n)) };
      expect(cyclesOf(page([declared]))).toEqual([[`${name}/c`, `${name}/c`]]);
    }
  });

  it('checks deeply nested subnets once each', async () => {
    let nested = subnet('level0', '');
    nested = { ...nested, nodes: nested.nodes!.map(n => (n.name === 'times' ? { ...n, props: [{ name: 'b', value: 1 }] } : n)) };
    for (let depth = 1; depth < 40; depth++) nested = subnet(`level${depth}`, '', nested);
    const graph = page([nested]);
    const started = Date.now();
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
    expect(await run(graph, 'level39')).toBe(2);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('one subnet object placed twice is read by where each copy sits', async () => {
    // `/outer/shared/held` is a sibling only for the copy inside `outer`, so only that copy reads `held`.
    const base = subnet('shared', '/outer/shared/held');
    const shared: Node = {
      ...base,
      nodes: [...base.nodes!, { name: 'held', type: 'math:add', props: [{ name: 'a', value: 1 }, { name: 'b', value: { ref: '/page' } }] }]
    };
    const holder = (name: string): Node => ({
      name,
      type: 'core:subnet',
      nodes: [shared, { name: 'out', type: 'core:graphOutput' }],
      edges: [edge('shared', 'out', 'out', 'value')]
    });
    const graph = page(
      [holder('other'), holder('outer'), { name: 'page', type: 'math:add', props: [{ name: 'b', value: 1 }] }],
      [edge('outer', 'out', 'page', 'a')]
    );
    expect(cyclesOf(graph)).toEqual([['outer', 'page', 'outer']]);
    await expect(evaluate(graph, { definitions: mathDefinitions, outputNode: 'page', outputPort: 'sum' }))
      .rejects.toThrow('Graph "page" contains a cycle: outer -> page -> outer');
  });

  it('a subnet whose name looks like another subnet\'s path is not mistaken for it', () => {
    const held: Node = { name: 'held', type: 'math:add', props: [{ name: 'a', value: 1 }, { name: 'b', value: { ref: '/page' } }] };
    const lookalike = subnet('a/b', './in');
    const inner = subnet('b', './held');
    const graph = page(
      [
        { ...lookalike, nodes: [...lookalike.nodes!, held] },
        {
          name: 'a',
          type: 'core:subnet',
          nodes: [{ ...inner, nodes: [...inner.nodes!, held] }, { name: 'out', type: 'core:graphOutput' }],
          edges: [edge('b', 'out', 'out', 'value')]
        },
        { name: 'page', type: 'math:add', props: [{ name: 'b', value: 1 }] }
      ],
      [edge('a', 'out', 'page', 'a')]
    );
    expect(cyclesOf(graph)).toEqual([['a', 'page', 'a']]);
  });
});
