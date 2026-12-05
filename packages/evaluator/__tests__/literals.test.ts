import { defineSubnet } from '@fbp/spec';
import type { Graph } from '@fbp/spec';

import { mathDefinitions } from '../__fixtures__/math-definitions';
import { evaluate } from '../src/evaluate';
import type { NodeDefinitionWithImpl } from '../src/types';
import { validateGraph } from '../src/validate';

/** Hands its `props` prop out unchanged, like a node that carries data for a component. */
const fragment: NodeDefinitionWithImpl = {
  context: 'js',
  category: 'ui',
  name: 'Fragment',
  inputs: [],
  outputs: [{ name: 'element', type: 'any' }],
  props: [{ name: 'props', type: 'object', required: true }],
  impl: (_inputs, props) => ({ element: props.props })
};
const definitions = [...mathDefinitions, fragment];
const run = (graph: Graph, outputNode: string, outputPort: string, inputs?: Record<string, any>) =>
  evaluate(graph, { definitions, outputNode, outputPort, inputs });

const page = (value: unknown): Graph => ({
  name: 'page',
  context: 'js',
  nodes: [
    { name: 'body', type: 'const:number', props: [{ name: 'value', value: 7 }] },
    { name: 'fragment', type: 'ui:Fragment', props: [{ name: 'props', value }] }
  ],
  edges: []
});

describe('literal values', () => {
  it('a { ref } value is resolved, a { literal } holding the same object is passed as data', async () => {
    expect(await run(page({ ref: './body' }), 'fragment', 'element')).toBe(7);
    expect(await run(page({ literal: { ref: './body' } }), 'fragment', 'element')).toEqual({ ref: './body' });
  });

  it('is unwrapped once and never resolved further', async () => {
    expect(await run(page({ literal: { literal: { ref: './body' } } }), 'fragment', 'element'))
      .toEqual({ literal: { ref: './body' } });
    expect(await run(page({ literal: { ref: './nowhere' } }), 'fragment', 'element')).toEqual({ ref: './nowhere' });
  });

  it('validates as a plain value: present when it holds something, missing when it holds null', () => {
    expect(validateGraph(page({ literal: { ref: './nowhere' } }), { definitions })).toEqual([]);
    expect(validateGraph(page({ literal: null }), { definitions }).map(e => e.code)).toEqual(['MISSING_REQUIRED_PROP']);
  });

  it('a prop read through a reference gives the literal content', async () => {
    const graph = page({ literal: { ref: 'body' } });
    graph.nodes.push({ name: 'copy', type: 'ui:Fragment', props: [{ name: 'props', value: { ref: './fragment.props' } }] });
    expect(await run(graph, 'copy', 'element')).toEqual({ ref: 'body' });
  });

  it('a literal default on a boundary node and a literal set on a subnet both reach the inner node as data', async () => {
    const graph: Graph = {
      name: 'page',
      context: 'js',
      nodes: [
        {
          name: 'card',
          type: 'core:subnet',
          props: [{ name: 'given', value: { literal: { ref: 'outer' } } }],
          nodes: [
            { name: 'prop_given', type: 'core:graphProp', props: [{ name: 'propName', value: 'given' }] },
            {
              name: 'prop_kept',
              type: 'core:graphProp',
              props: [{ name: 'propName', value: 'kept' }, { name: 'default', value: { literal: { ref: 'inner' } } }]
            },
            { name: 'a', type: 'ui:Fragment', props: [{ name: 'props', value: { ref: './prop_given' } }] },
            { name: 'b', type: 'ui:Fragment', props: [{ name: 'props', value: { ref: './prop_kept' } }] },
            { name: 'out_a', type: 'core:graphOutput', props: [{ name: 'portName', value: 'a' }] },
            { name: 'out_b', type: 'core:graphOutput', props: [{ name: 'portName', value: 'b' }] }
          ],
          edges: [
            { src: { node: 'a', port: 'element' }, dst: { node: 'out_a', port: 'value' } },
            { src: { node: 'b', port: 'element' }, dst: { node: 'out_b', port: 'value' } }
          ]
        }
      ],
      edges: []
    };
    expect(await run(graph, 'card', 'a')).toEqual({ ref: 'outer' });
    expect(await run(graph, 'card', 'b')).toEqual({ ref: 'inner' });

    const stored = defineSubnet(graph, '/card', { context: 'js', category: 'ui', name: 'card' });
    expect(stored.definitions![0].props).toEqual([{ name: 'given' }, { name: 'kept', default: { ref: 'inner' } }]);
    expect(await run(stored, 'card', 'a')).toEqual({ ref: 'outer' });
    expect(await run(stored, 'card', 'b')).toEqual({ ref: 'inner' });
  });
});

describe('boundary nodes without portName', () => {
  /** double(x) with boundary nodes named for their ports and no portName prop. */
  const graph: Graph = {
    name: 'calc',
    context: 'js',
    nodes: [
      { name: 'five', type: 'const:number', props: [{ name: 'value', value: 5 }] },
      {
        name: 'double',
        type: 'core:subnet',
        nodes: [
          { name: 'x', type: 'core:graphInput' },
          { name: 'two', type: 'const:number', props: [{ name: 'value', value: 2 }] },
          { name: 'times', type: 'math:multiply' },
          { name: 'result', type: 'core:graphOutput' }
        ],
        edges: [
          { src: { node: 'x', port: 'value' }, dst: { node: 'times', port: 'a' } },
          { src: { node: 'two', port: 'value' }, dst: { node: 'times', port: 'b' } },
          { src: { node: 'times', port: 'product' }, dst: { node: 'result', port: 'value' } }
        ]
      }
    ],
    edges: [{ src: { node: 'five', port: 'value' }, dst: { node: 'double', port: 'x' } }]
  };

  it('an inline subnet output is named after its graphOutput node', async () => {
    expect(validateGraph(graph, { definitions })).toEqual([]);
    expect(await run(graph, 'double', 'result')).toBe(10);
  });

  it('the stored definition of that subnet evaluates the same', async () => {
    const stored = defineSubnet(graph, '/double', { context: 'js', category: 'calc', name: 'double' });
    expect(validateGraph(stored, { definitions })).toEqual([]);
    expect(await run(stored, 'double', 'result')).toBe(10);
  });

  it('an external input is keyed by the graphInput node name', async () => {
    const inner: Graph = { name: 'double', context: 'js', nodes: graph.nodes[1].nodes!, edges: graph.nodes[1].edges! };
    expect(await run(inner, 'result', 'value', { x: 4 })).toBe(8);
  });
});
