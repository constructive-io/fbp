import {
  createSubnet,
  derivePropDefinitions,
  getNode,
  promoteParam,
  renameNode,
  setParam,
  subnetToDefinition
} from '@fbp/spec';
import type { Graph } from '@fbp/types';

import { mathDefinitions } from '../__fixtures__/math-definitions';
import { evaluate } from '../src/evaluate';
import type { NodeDefinitionWithImpl } from '../src/types';
import { validateGraph } from '../src/validate';

/** price -> calc (price * rate) -> total (price + tax) -> twice (total * 2) */
const flat: Graph = {
  name: 'shop',
  context: 'js',
  nodes: [
    { name: 'price', type: 'const:number', props: [{ name: 'value', value: 100 }] },
    { name: 'rate', type: 'const:number', props: [{ name: 'value', value: 0.2 }] },
    { name: 'calc', type: 'math:multiply' },
    { name: 'total', type: 'math:add' },
    { name: 'two', type: 'const:number', props: [{ name: 'value', value: 2 }] },
    { name: 'twice', type: 'math:multiply' }
  ],
  edges: [
    { src: { node: 'price', port: 'value' }, dst: { node: 'calc', port: 'a' } },
    { src: { node: 'rate', port: 'value' }, dst: { node: 'calc', port: 'b' } },
    { src: { node: 'calc', port: 'product' }, dst: { node: 'total', port: 'a' } },
    { src: { node: 'price', port: 'value' }, dst: { node: 'total', port: 'b' } },
    { src: { node: 'total', port: 'sum' }, dst: { node: 'twice', port: 'a' } },
    { src: { node: 'two', port: 'value' }, dst: { node: 'twice', port: 'b' } }
  ]
};

const run = (graph: Graph, outputNode = 'twice', outputPort = 'product') =>
  evaluate(graph, { definitions: mathDefinitions, outputNode, outputPort });

const rateDef = mathDefinitions.find(d => d.name === 'number').props[0];

describe('subnets and promoted parameters', () => {
  const subnet = createSubnet(flat, '/', 'pricing', ['rate', 'calc', 'total']);
  const promoted = promoteParam(subnet, '/pricing/rate', 'value', { definition: rateDef, as: 'rate' });
  const rate = derivePropDefinitions(getNode(promoted, '/pricing'))[0];

  it('a collapsed subnet evaluates like the flat graph', async () => {
    expect(await run(flat)).toBe(240);
    expect(await run(subnet)).toBe(240);
    expect(validateGraph(subnet, { definitions: mathDefinitions })).toEqual([]);
  });

  it('a promoted parameter runs on its default until the subnet sets it', async () => {
    expect(await run(promoted)).toBe(240);
    expect(await run(setParam(promoted, '/pricing', rate, 0.5))).toBe(300);
  });

  it('a parameter promoted through two levels is set on the outer subnet', async () => {
    const nested = promoteParam(
      createSubnet(promoted, '/', 'checkout', ['pricing']),
      '/checkout/pricing', 'rate', { definition: rate, as: 'taxRate' }
    );
    const taxRate = derivePropDefinitions(getNode(nested, '/checkout'))[0];
    expect(await run(nested)).toBe(240);

    const set = setParam(nested, '/checkout', taxRate, 1);
    expect(await run(set)).toBe(400);
    expect(await run(renameNode(renameNode(set, '/checkout', 'cart'), '/cart/pricing', 'tax'))).toBe(400);
  });

  it('a subnet becomes a digital asset with the same parameter', async () => {
    const checkout = subnetToDefinition(getNode(promoted, '/pricing'), {
      context: 'js', category: 'shop', name: 'pricing'
    });
    const graph: Graph = {
      name: 'shop',
      context: 'js',
      nodes: [
        { name: 'price', type: 'const:number', props: [{ name: 'value', value: 10 }] },
        { name: 'pricing', type: 'shop:pricing', props: [{ name: 'rate', value: 0.5 }] }
      ],
      edges: [{ src: { node: 'price', port: 'value' }, dst: { node: 'pricing', port: 'a' } }]
    };
    expect(await evaluate(graph, {
      definitions: [...mathDefinitions, checkout as NodeDefinitionWithImpl], outputNode: 'pricing', outputPort: 'sum'
    })).toBe(15);
  });

  it('a prop can refer to a prop of another node, one level up', async () => {
    const graph: Graph = {
      name: 'shop',
      context: 'js',
      nodes: [
        { name: 'settings', type: 'const:number', props: [{ name: 'value', value: 7 }] },
        {
          name: 'inner',
          type: 'subnet',
          nodes: [
            { name: 'seven', type: 'const:number', props: [{ name: 'value', value: { ref: '../settings.value' } }] },
            { name: 'output_value', type: 'graphOutput', props: [{ name: 'portName', value: 'value' }] }
          ],
          edges: [{ src: { node: 'seven', port: 'value' }, dst: { node: 'output_value', port: 'value' } }]
        }
      ],
      edges: []
    };
    expect(await run(graph, 'inner', 'value')).toBe(7);
  });

  it('reports a required parameter that is not set, a broken reference and a reference loop', async () => {
    const required = promoteParam(subnet, '/pricing/rate', 'value', {
      definition: { name: 'value', type: 'number', required: true }, as: 'rate'
    });
    const unset: Graph = {
      ...required,
      nodes: required.nodes.map(n => n.name !== 'pricing' ? n : {
        ...n,
        nodes: n.nodes.map(c => c.name !== 'prop_rate' ? c : {
          ...c, props: c.props.filter(p => p.name !== 'default')
        })
      })
    };
    expect(validateGraph(unset, { definitions: mathDefinitions })).toEqual([
      expect.objectContaining({ code: 'MISSING_REQUIRED_PROP', node: 'pricing', prop: 'rate' })
    ]);

    const broken = renameNode(promoted, '/pricing/prop_rate', 'gone');
    broken.nodes[1].nodes.find(n => n.name === 'rate').props[0].value = { ref: './prop_rate' };
    await expect(run(broken)).rejects.toThrow('Reference "./prop_rate" on node "rate"');

    const loop: Graph = {
      name: 'shop',
      context: 'js',
      nodes: [
        { name: 'a', type: 'const:number', props: [{ name: 'value', value: { ref: './b' } }] },
        { name: 'b', type: 'const:number', props: [{ name: 'value', value: { ref: './a' } }] }
      ],
      edges: []
    };
    await expect(run(loop, 'a', 'value')).rejects.toThrow('contains a cycle');
    expect(validateGraph(loop, { definitions: mathDefinitions })).toEqual([
      expect.objectContaining({ code: 'CYCLE_DETECTED' })
    ]);
  });
});
