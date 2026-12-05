import { defineSubnet } from '@fbp/spec';
import type { Graph, Node } from '@fbp/spec';

import { mathDefinitions } from '../__fixtures__/math-definitions';
import { evaluate } from '../src/evaluate';
import type { NodeDefinitionWithImpl } from '../src/types';
import { validateGraph } from '../src/validate';

/** Hands its required input out unchanged, and declares a default for it the way a parameter is declared. */
const pass: NodeDefinitionWithImpl = {
  context: 'js',
  category: 't',
  name: 'pass',
  inputs: [{ name: 'in', type: 'any' }],
  outputs: [{ name: 'out', type: 'any' }],
  props: [{ name: 'in', type: 'any', default: 'fallback' }],
  impl: inputs => ({ out: inputs.in })
};
const definitions = [...mathDefinitions, pass];
const run = (graph: Graph, outputNode: string, outputPort: string) =>
  evaluate(graph, { definitions, outputNode, outputPort });

const price = (times: Partial<Node>, wired = false): Graph => ({
  name: 'price',
  context: 'js',
  nodes: [
    { name: 'net', type: 'const:number', props: [{ name: 'value', value: 100 }] },
    { name: 'rate', type: 'const:number', props: [{ name: 'value', value: 2 }] },
    { name: 'times', type: 'math:multiply', ...times }
  ],
  edges: [
    { src: { node: 'net', port: 'value' }, dst: { node: 'times', port: 'a' } },
    ...(wired ? [{ src: { node: 'rate', port: 'value' }, dst: { node: 'times', port: 'b' } }] : [])
  ]
});

describe('an unwired input takes the prop of the same name', () => {
  it('a value typed on an input is used', async () => {
    const graph = price({ props: [{ name: 'b', value: 1.08 }] });
    expect(validateGraph(graph, { definitions })).toEqual([]);
    expect(await run(graph, 'times', 'product')).toBeCloseTo(108);
  });

  it('a wire wins over the prop', async () => {
    expect(await run(price({ props: [{ name: 'b', value: 1.08 }] }, true), 'times', 'product')).toBe(200);
  });

  it('the prop is resolved like any prop: a reference is followed and a literal is taken verbatim', async () => {
    expect(await run(price({ props: [{ name: 'b', value: { ref: './rate' } }] }), 'times', 'product')).toBe(200);
    const graph: Graph = {
      name: 'g',
      context: 'js',
      nodes: [{ name: 'p', type: 't:pass', props: [{ name: 'in', value: { literal: { ref: './rate' } } }] }],
      edges: []
    };
    expect(await run(graph, 'p', 'out')).toEqual({ ref: './rate' });
  });

  it('with no wire and no prop, the definition default for that name is used, else the input is absent', async () => {
    const graph: Graph = { name: 'g', context: 'js', nodes: [{ name: 'p', type: 't:pass' }], edges: [] };
    expect(validateGraph(graph, { definitions })).toEqual([]);
    expect(await run(graph, 'p', 'out')).toBe('fallback');

    expect(validateGraph(price({}), { definitions }).map(e => [e.code, e.port])).toEqual([['MISSING_REQUIRED_INPUT', 'b']]);
  });

  it('holds for a subnet and for its stored definition', async () => {
    const graph: Graph = {
      name: 'page',
      context: 'js',
      nodes: [
        {
          name: 'taxed',
          type: 'core:subnet',
          props: [{ name: 'net', value: 100 }],
          nodes: [
            { name: 'net', type: 'core:graphInput', props: [{ name: 'default', value: 1 }] },
            { name: 'times', type: 'math:multiply', props: [{ name: 'b', value: 1.08 }] },
            { name: 'gross', type: 'core:graphOutput' }
          ],
          edges: [
            { src: { node: 'net', port: 'value' }, dst: { node: 'times', port: 'a' } },
            { src: { node: 'times', port: 'product' }, dst: { node: 'gross', port: 'value' } }
          ]
        }
      ],
      edges: []
    };
    expect(validateGraph(graph, { definitions })).toEqual([]);
    expect(await run(graph, 'taxed', 'gross')).toBeCloseTo(108);

    const stored = defineSubnet(graph, '/taxed', { context: 'js', category: 't', name: 'taxed' });
    expect(validateGraph(stored, { definitions })).toEqual([]);
    expect(await run(stored, 'taxed', 'gross')).toBeCloseTo(108);
  });

  it('a null prop counts as not there', async () => {
    const graph: Graph = {
      name: 'g',
      context: 'js',
      nodes: [{ name: 'p', type: 't:pass', props: [{ name: 'in', value: null }] }],
      edges: []
    };
    expect(await run(graph, 'p', 'out')).toBe('fallback');
    expect(validateGraph(price({ props: [{ name: 'b', value: { literal: null } }] }), { definitions }).map(e => e.code)).toEqual([
      'MISSING_REQUIRED_INPUT'
    ]);
  });

  it('typed values carry through nested subnets', async () => {
    const wire = (from: string, port: string, to: string, toPort: string) => ({
      src: { node: from, port },
      dst: { node: to, port: toPort }
    });
    const graph: Graph = {
      name: 'order',
      context: 'js',
      nodes: [
        { name: 'count', type: 'const:number', props: [{ name: 'value', value: 4 }] },
        {
          name: 'price',
          type: 'core:subnet',
          nodes: [
            { name: 'count', type: 'core:graphInput' },
            { name: 'each', type: 'math:multiply', props: [{ name: 'b', value: 120 }] },
            { name: 'discount', type: 'math:subtract', props: [{ name: 'b', value: 15 }] },
            {
              name: 'tax',
              type: 'core:subnet',
              nodes: [
                { name: 'net', type: 'core:graphInput' },
                { name: 'times', type: 'math:multiply', props: [{ name: 'b', value: 1.08 }] },
                { name: 'gross', type: 'core:graphOutput' }
              ],
              edges: [wire('net', 'value', 'times', 'a'), wire('times', 'product', 'gross', 'value')]
            },
            { name: 'total', type: 'core:graphOutput' }
          ],
          edges: [
            wire('count', 'value', 'each', 'a'),
            wire('each', 'product', 'discount', 'a'),
            wire('discount', 'difference', 'tax', 'net'),
            wire('tax', 'gross', 'total', 'value')
          ]
        }
      ],
      edges: [wire('count', 'value', 'price', 'count')]
    };
    expect(validateGraph(graph, { definitions })).toEqual([]);
    expect(await run(graph, 'price', 'total')).toBeCloseTo(502.2);
  });
});
