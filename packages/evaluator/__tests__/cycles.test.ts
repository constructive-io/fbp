import type { Graph } from '@fbp/spec';

import { mathDefinitions } from '../__fixtures__/math-definitions';
import { findCycle } from '../src/cycles';
import { evaluate } from '../src/evaluate';
import type { NodeDefinitionWithImpl } from '../src/types';
import { validateGraph } from '../src/validate';

const edge = (src: string, dst: string, srcPort = 'value', dstPort = 'value') => ({
  src: { node: src, port: srcPort },
  dst: { node: dst, port: dstPort }
});

describe('findCycle', () => {
  it('returns null for an acyclic diamond', () => {
    expect(findCycle(['a', 'b', 'c', 'd'], [edge('a', 'b'), edge('a', 'c'), edge('b', 'd'), edge('c', 'd')])).toBeNull();
  });

  it('reports a two-node cycle in data-flow order', () => {
    expect(findCycle(['a', 'b'], [edge('a', 'b'), edge('b', 'a')])).toEqual(['a', 'b', 'a']);
  });

  it('reports a three-node cycle in data-flow order', () => {
    expect(findCycle(['x', 'y', 'z'], [edge('x', 'y'), edge('y', 'z'), edge('z', 'x')])).toEqual(['x', 'y', 'z', 'x']);
  });

  it('reports a self-loop', () => {
    expect(findCycle(['a'], [edge('a', 'a')])).toEqual(['a', 'a']);
  });

  it('reports only the loop, not the acyclic path leading into it', () => {
    expect(findCycle(['out', 'a', 'b', 'src'], [edge('src', 'a'), edge('a', 'b'), edge('b', 'a'), edge('b', 'out')]))
      .toEqual(['b', 'a', 'b']);
  });

  it('ignores dangling edges', () => {
    expect(findCycle(['a'], [edge('a', 'missing'), edge('missing', 'a')])).toBeNull();
  });
});

// add(a, b) -> mul -> back into add: a feedback loop with no delay.
const loopGraph: Graph = {
  name: 'loop',
  context: 'js',
  nodes: [
    { name: 'one', type: 'const:number', props: [{ name: 'value', type: 'number', value: 1 }] },
    { name: 'add', type: 'math:add' },
    { name: 'mul', type: 'math:multiply' }
  ],
  edges: [
    edge('one', 'add', 'value', 'a'),
    edge('mul', 'add', 'product', 'b'),
    edge('add', 'mul', 'sum', 'a'),
    edge('one', 'mul', 'value', 'b')
  ]
};

describe('evaluate with cycles', () => {
  it('throws with the cycle path instead of overflowing the stack', async () => {
    await expect(evaluate(loopGraph, { definitions: mathDefinitions, outputNode: 'add', outputPort: 'sum' }))
      .rejects.toThrow('Graph "loop" contains a cycle: add -> mul -> add');
  });

  it('throws for a digital asset that contains itself', async () => {
    const selfDef: NodeDefinitionWithImpl = {
      context: 'js',
      category: 'math',
      name: 'self',
      inputs: [{ name: 'x', type: 'number' }],
      outputs: [{ name: 'result', type: 'number' }],
      graph: {
        name: 'self-internal',
        context: 'js',
        nodes: [
          { name: 'in_x', type: 'core:graphInput', props: [{ name: 'portName', type: 'string', value: 'x' }] },
          { name: 'inner', type: 'math:self' },
          { name: 'out', type: 'core:graphOutput', props: [{ name: 'portName', type: 'string', value: 'result' }] }
        ],
        edges: [edge('in_x', 'inner', 'value', 'x'), edge('inner', 'out', 'result', 'value')]
      }
    };
    const graph: Graph = {
      name: 'outer',
      context: 'js',
      nodes: [
        { name: 'num', type: 'const:number', props: [{ name: 'value', type: 'number', value: 2 }] },
        { name: 'use', type: 'math:self' }
      ],
      edges: [edge('num', 'use', 'value', 'x')]
    };
    await expect(evaluate(graph, { definitions: [...mathDefinitions, selfDef], outputNode: 'use', outputPort: 'result' }))
      .rejects.toThrow('Digital asset "js:math:self" contains itself: js:math:self -> js:math:self');
  });
});

describe('validateGraph with cycles', () => {
  it('reports CYCLE_DETECTED with the ordered path', () => {
    expect(validateGraph(loopGraph, { definitions: mathDefinitions })).toEqual([
      {
        code: 'CYCLE_DETECTED',
        node: 'add',
        path: ['add', 'mul', 'add'],
        message: 'Graph contains a cycle: add -> mul -> add'
      }
    ]);
  });

  it('qualifies a cycle inside an inline subnet', () => {
    const graph: Graph = {
      name: 'g',
      context: 'js',
      nodes: [
        {
          name: 'sub',
          type: 'core:subnet',
          nodes: [
            { name: 'p', type: 'math:add' },
            { name: 'q', type: 'math:add' },
            { name: 'out', type: 'core:graphOutput' }
          ],
          edges: [edge('p', 'q', 'sum', 'a'), edge('q', 'p', 'sum', 'a'), edge('q', 'out', 'sum', 'value')]
        }
      ],
      edges: []
    };
    const cycles = validateGraph(graph, { definitions: mathDefinitions }).filter(e => e.code === 'CYCLE_DETECTED');
    expect(cycles).toHaveLength(1);
    expect(cycles[0].path).toEqual(['sub/p', 'sub/q', 'sub/p']);
  });

  it('reports a digital asset that contains itself without recursing forever', () => {
    const selfDef: NodeDefinitionWithImpl = {
      context: 'js',
      category: 'math',
      name: 'self',
      outputs: [{ name: 'result', type: 'number' }],
      graph: { name: 'self-internal', context: 'js', nodes: [{ name: 'inner', type: 'math:self' }], edges: [] }
    };
    const graph: Graph = { name: 'g', context: 'js', nodes: [{ name: 'use', type: 'math:self' }], edges: [] };
    expect(validateGraph(graph, { definitions: [selfDef] })).toEqual([
      {
        code: 'CYCLE_DETECTED',
        node: 'use/inner',
        path: ['use', 'use/inner'],
        message: 'Digital asset "math:self" contains itself: use -> use/inner'
      }
    ]);
  });

  it('leaves acyclic graphs valid', () => {
    const graph: Graph = {
      name: 'g',
      context: 'js',
      nodes: [
        { name: 'one', type: 'const:number', props: [{ name: 'value', type: 'number', value: 1 }] },
        { name: 'add', type: 'math:add' }
      ],
      edges: [edge('one', 'add', 'value', 'a'), edge('one', 'add', 'value', 'b')]
    };
    expect(validateGraph(graph, { definitions: mathDefinitions })).toEqual([]);
  });
});
