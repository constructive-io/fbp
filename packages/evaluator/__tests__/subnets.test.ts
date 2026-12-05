import {
  createSubnet,
  defineSubnet,
  derivePropDefinitions,
  getNode,
  insertNode,
  promoteParam,
  renameNode,
  setParam,
  subnetToDefinition
} from '@fbp/spec';
import type { Graph } from '@fbp/spec';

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

  it('a subnet converted to a stored definition runs from the definitions, for every instance', async () => {
    const defined = defineSubnet(promoted, '/pricing', { context: 'js', category: 'shop', name: 'pricing' });
    expect(getNode(defined, '/pricing')).toEqual({ name: 'pricing', type: 'shop:pricing' });
    // only the math definitions are passed in: shop:pricing is found in the graph itself
    expect(validateGraph(defined, { definitions: mathDefinitions })).toEqual([]);
    expect(await run(defined)).toBe(240);

    // a second instance of the type, with its own input and parameter value
    const second: Graph = {
      ...insertNode(defined, '/', { name: 'sale', type: 'shop:pricing', props: [{ name: 'rate', value: 0.5 }] }),
      edges: [...defined.edges, { src: { node: 'two', port: 'value' }, dst: { node: 'sale', port: 'a' } }]
    };
    expect(await run(second, 'sale', 'sum')).toBe(3);
    expect(await run(second)).toBe(240);

    // a stored definition with no graph describes a node; the implementation passed in still runs
    const described: Graph = {
      ...defined,
      definitions: [...defined.definitions, { context: 'js', category: 'math', name: 'add', inputs: [], outputs: [], props: [] }]
    };
    expect(await run(described)).toBe(240);

    // a definition stored inside another definition's graph is found from there
    const [pricing] = defined.definitions;
    const nested: Graph = {
      ...defined,
      nodes: defined.nodes.map(n => (n.name === 'pricing' ? { ...n, type: 'shop:wrapper' } : n)),
      definitions: [{
        ...pricing,
        name: 'wrapper',
        graph: {
          name: 'wrapper',
          context: 'js',
          definitions: [pricing],
          nodes: [
            ...pricing.graph.nodes.filter(n => n.type.startsWith('core:graph')),
            { name: 'inner', type: 'shop:pricing', props: [{ name: 'rate', value: { ref: './' + pricing.graph.nodes.find(n => n.type === 'core:graphProp').name } }] }
          ],
          edges: pricing.graph.edges
            .filter(e => pricing.graph.nodes.some(n => n.type.startsWith('core:graph') && (n.name === e.src.node || n.name === e.dst.node)))
            .map(e => {
              const boundary = (name: string) => pricing.graph.nodes.find(n => n.name === name);
              const port = (name: string) => boundary(name).props.find(p => p.name === 'portName').value as string;
              return boundary(e.src.node).type.startsWith('core:graph')
                ? { src: e.src, dst: { node: 'inner', port: port(e.src.node) } }
                : { src: { node: 'inner', port: port(e.dst.node) }, dst: e.dst };
            })
        }
      }]
    };
    expect(await run(nested)).toBe(240);

    // a definition used inside another subnet is found there too
    const wrapped = createSubnet<Graph>(second, '/', 'outer', ['pricing']);
    expect(getNode(wrapped, '/outer/pricing').type).toBe('shop:pricing');
    expect(await run(wrapped)).toBe(240);
  });

  it('a subnet that names its own context runs and validates its nodes in that context', async () => {
    const page: Graph = {
      name: 'page',
      context: 'web',
      nodes: [{ name: 'data', type: 'core:subnet', context: 'js', nodes: [
        { name: 'sum', type: 'math:add' },
        { name: 'out', type: 'core:graphOutput', props: [{ name: 'portName', value: 'sum' }] }
      ], edges: [{ src: { node: 'sum', port: 'sum' }, dst: { node: 'out', port: 'value' } }] }],
      edges: []
    };
    // js:math:add needs its inputs; web has no such node, so only the subnet's context reports them
    expect(validateGraph(page, { definitions: mathDefinitions }).map(e => e.code)).toEqual([
      'MISSING_REQUIRED_INPUT', 'MISSING_REQUIRED_INPUT'
    ]);
    await expect(run(page, 'data', 'sum')).resolves.not.toThrow();
  });

  it('a prop can refer to a prop of another node, one level up', async () => {
    const graph: Graph = {
      name: 'shop',
      context: 'js',
      nodes: [
        { name: 'settings', type: 'const:number', props: [{ name: 'value', value: 7 }] },
        {
          name: 'inner',
          type: 'core:subnet',
          nodes: [
            { name: 'seven', type: 'const:number', props: [{ name: 'value', value: { ref: '../settings.value' } }] },
            { name: 'output_value', type: 'core:graphOutput', props: [{ name: 'portName', value: 'value' }] }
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

  it('a collapsed branch arm stays dark when the branch goes the other way, and inner nodes run once', async () => {
    let runs = 0;
    const defs: NodeDefinitionWithImpl[] = [
      ...mathDefinitions,
      {
        context: 'js', category: 't', name: 'pick',
        inputs: [], outputs: [{ name: 'yes', type: 'number' }, { name: 'no', type: 'number' }],
        props: [{ name: 'take', type: 'string' }],
        impl: (_inputs, props) => ({ [props.take]: 1 })
      },
      {
        context: 'js', category: 't', name: 'tap',
        inputs: [{ name: 'in', type: 'number' }],
        outputs: [{ name: 'out', type: 'number' }, { name: 'runs', type: 'number' }],
        props: [],
        impl: inputs => ({ out: inputs.in, runs: ++runs })
      },
      {
        context: 'js', category: 't', name: 'either',
        inputs: [{ name: 'a', type: 'number', optional: true }, { name: 'b', type: 'number', optional: true }],
        outputs: [{ name: 'value', type: 'string' }],
        props: [],
        impl: inputs => ({ value: 'a' in inputs ? 'yes arm' : 'b' in inputs ? 'no arm' : 'neither' })
      }
    ];
    const branch = (take: string): Graph => createSubnet<Graph>({
      name: 'branch',
      context: 'js',
      nodes: [
        { name: 'pick', type: 't:pick', props: [{ name: 'take', value: take }] },
        { name: 'onYes', type: 't:tap' },
        { name: 'onNo', type: 't:tap' },
        { name: 'join', type: 't:either' },
        { name: 'show', type: 't:tap' },
        { name: 'count', type: 'math:add' }
      ],
      edges: [
        { src: { node: 'pick', port: 'yes' }, dst: { node: 'onYes', port: 'in' } },
        { src: { node: 'pick', port: 'no' }, dst: { node: 'onNo', port: 'in' } },
        { src: { node: 'onYes', port: 'out' }, dst: { node: 'join', port: 'a' } },
        { src: { node: 'onNo', port: 'out' }, dst: { node: 'join', port: 'b' } },
        { src: { node: 'join', port: 'value' }, dst: { node: 'show', port: 'in' } },
        { src: { node: 'onNo', port: 'out' }, dst: { node: 'count', port: 'a' } },
        { src: { node: 'onNo', port: 'runs' }, dst: { node: 'count', port: 'b' } }
      ]
    }, '/', 'arm', ['onNo']);

    const result = (take: string, outputNode: string, outputPort: string) =>
      evaluate(branch(take), { definitions: defs, outputNode, outputPort });

    expect(await result('yes', 'join', 'value')).toBe('yes arm');
    expect(runs).toBe(1); // onYes only: the collapsed onNo stayed dark
    expect(await result('no', 'join', 'value')).toBe('no arm');
    expect(runs).toBe(2);
    // the subnet has two outputs (out = 1, runs = 3); the node inside ran once for both
    expect(await result('no', 'count', 'sum')).toBe(4);
    expect(runs).toBe(3);

    // stored as a definition, the arm behaves the same as it did inline
    const stored = (take: string, outputNode: string, outputPort: string) =>
      evaluate(defineSubnet(branch(take), '/arm', { context: 'js', category: 't', name: 'arm' }), {
        definitions: defs, outputNode, outputPort
      });
    expect(await stored('yes', 'join', 'value')).toBe('yes arm');
    expect(runs).toBe(4);
    expect(await stored('no', 'join', 'value')).toBe('no arm');
    expect(runs).toBe(5);

    // a stored node fed by both arms still runs on the arm that arrived
    const joined = (take: string, declared = true) => {
      const graph = defineSubnet(createSubnet<Graph>(branch(take), '/', 'merge', ['join']), '/merge', { context: 'js', category: 't', name: 'merge' });
      // a definition may leave its inputs to the boundary nodes in its graph
      const definitions = declared ? graph.definitions : graph.definitions.map(d => ({ ...d, inputs: [] as typeof d.inputs }));
      return evaluate({ ...graph, definitions }, { definitions: defs, outputNode: 'show', outputPort: 'out' });
    };
    expect(await joined('yes')).toBe('yes arm');
    expect(await joined('no')).toBe('no arm');
    expect(await joined('yes', false)).toBe('yes arm');
    expect(await joined('no', false)).toBe('no arm');
  });

  it('two props can read the same prop by reference, and an absolute reference loop is reported', async () => {
    const shared: Graph = {
      name: 'shared',
      context: 'js',
      nodes: [
        { name: 'settings', type: 'const:number', props: [{ name: 'value', value: 4 }] },
        { name: 'x', type: 'const:number', props: [{ name: 'value', value: { ref: '/settings.value' } }] },
        { name: 'y', type: 'const:number', props: [{ name: 'value', value: { ref: './settings.value' } }] },
        { name: 'sum', type: 'math:add' }
      ],
      edges: [
        { src: { node: 'x', port: 'value' }, dst: { node: 'sum', port: 'a' } },
        { src: { node: 'y', port: 'value' }, dst: { node: 'sum', port: 'b' } }
      ]
    };
    expect(await run(shared, 'sum', 'sum')).toBe(8);

    const loop: Graph = {
      name: 'loop',
      context: 'js',
      nodes: [
        { name: 'a', type: 'const:number', props: [{ name: 'value', value: { ref: '/b' } }] },
        { name: 'b', type: 'const:number', props: [{ name: 'value', value: { ref: '/a' } }] }
      ],
      edges: []
    };
    await expect(run(loop, 'a', 'value')).rejects.toThrow('contains a cycle');
    expect(validateGraph(loop, { definitions: mathDefinitions })).toEqual([
      expect.objectContaining({ code: 'CYCLE_DETECTED' })
    ]);

    // inside a subnet, '/a' is the root node, not the sibling of the same name
    const sameName: Graph = {
      name: 'same-name',
      context: 'js',
      nodes: [
        { name: 'a', type: 'const:number', props: [{ name: 'value', value: 3 }] },
        {
          name: 'inner',
          type: 'core:subnet',
          nodes: [
            { name: 'a', type: 'const:number', props: [{ name: 'value', value: { ref: '/a' } }] },
            { name: 'output_value', type: 'core:graphOutput', props: [{ name: 'portName', value: 'value' }] }
          ],
          edges: [{ src: { node: 'a', port: 'value' }, dst: { node: 'output_value', port: 'value' } }]
        }
      ],
      edges: []
    };
    expect(validateGraph(sameName, { definitions: mathDefinitions })).toEqual([]);
    expect(await run(sameName, 'inner', 'value')).toBe(3);
  });
});
