import { derivePorts, derivePropDefinitions, emptyForEach, itemSeed } from '@fbp/spec';
import type { Graph, Node } from '@fbp/spec';

import { mathDefinitions } from '../__fixtures__/math-definitions';
import { evaluate } from '../src/evaluate';
import type { NodeDefinitionWithImpl } from '../src/types';
import { validateGraph } from '../src/validate';

const input = (name: string): Node => ({ name, type: 'core:graphInput', props: [{ name: 'portName', value: name }] });
const output = (name: string): Node => ({ name: `out_${name}`, type: 'core:graphOutput', props: [{ name: 'portName', value: name }] });
const param = (name: string, extra: Record<string, unknown> = {}): Node => ({
  name: `prop_${name}`,
  type: 'core:graphProp',
  props: [{ name: 'propName', value: name }, ...Object.entries(extra).map(([n, value]) => ({ name: n, value }))]
});
const wire = (src: string, srcPort: string, dst: string, dstPort: string) =>
  ({ src: { node: src, port: srcPort }, dst: { node: dst, port: dstPort } });

/** A copy stamp: each point's `floors` times the shared `height`, plus a base that no item changes. */
const stamp = (items: unknown, props: Node['props'] = []): Graph => ({
  name: 'stamps',
  context: 'js',
  nodes: [
    { name: 'points', type: 'test:value', props: [{ name: 'value', value: { literal: items } }] },
    { name: 'base', type: 'const:number', props: [{ name: 'value', value: 10 }] },
    {
      name: 'each',
      type: 'core:forEach',
      props,
      nodes: [
        input('index'), input('total'), input('key'), input('seed'), input('base'),
        param('floors', { dataType: 'number', default: 1 }),
        param('height', { dataType: 'number', default: 3 }),
        { name: 'storey', type: 'const:number', props: [{ name: 'value', value: 1 }] },
        { name: 'lift', type: 'test:count', props: [] },
        { name: 'rise', type: 'math:multiply', props: [{ name: 'a', value: { ref: './prop_floors' } }, { name: 'b', value: { ref: './prop_height' } }] },
        { name: 'top', type: 'math:add' },
        output('top'), output('index'), output('total'), output('key'), output('seed'), output('shared')
      ],
      edges: [
        wire('storey', 'value', 'lift', 'value'),
        wire('rise', 'product', 'top', 'a'),
        wire('base', 'value', 'top', 'b'),
        wire('top', 'sum', 'out_top', 'value'),
        wire('index', 'value', 'out_index', 'value'),
        wire('total', 'value', 'out_total', 'value'),
        wire('key', 'value', 'out_key', 'value'),
        wire('seed', 'value', 'out_seed', 'value'),
        wire('lift', 'value', 'out_shared', 'value')
      ]
    }
  ],
  edges: [wire('points', 'value', 'each', 'items'), wire('base', 'value', 'each', 'base')]
});

let counted = 0;
const definitions: NodeDefinitionWithImpl[] = [
  ...mathDefinitions,
  { context: 'js', category: 'test', name: 'value', outputs: [{ name: 'value' }], props: [{ name: 'value' }], impl: (_i, p) => ({ value: p.value }) },
  {
    context: 'js', category: 'test', name: 'count', inputs: [{ name: 'value' }], outputs: [{ name: 'value' }],
    impl: (i) => {
      counted += 1;
      return { value: i.value };
    }
  }
];
let ticks = 0;
definitions.push(
  { context: 'js', category: 'test', name: 'fail', outputs: [{ name: 'value' }], impl: () => { throw new Error('pulled'); } },
  { context: 'js', category: 'test', name: 'tick', volatile: true, outputs: [{ name: 'value' }], impl: () => ({ value: ++ticks }) }
);
const run = (graph: Graph, outputPort = 'top') => evaluate(graph, { definitions, outputNode: 'each', outputPort });

describe('core:forEach', () => {
  beforeEach(() => {
    counted = 0;
    ticks = 0;
  });

  it('runs its graph once per item, in order, and gives each output as a list', async () => {
    const graph = stamp([{ floors: 2 }, { floors: 5 }, { floors: 1 }]);
    expect(await run(graph)).toEqual([16, 25, 13]);
    expect(await run(graph, 'index')).toEqual([0, 1, 2]);
    expect(await run(graph, 'total')).toEqual([3, 3, 3]);
    expect(await run(graph, 'key')).toEqual(['0', '1', '2']);
  });

  it('gives a parameter the item field, then its attributes, then the value on the node, then the default', async () => {
    const items = [{ floors: 2, attributes: { floors: 9 } }, { attributes: { floors: 4 } }, {}, 7];
    expect(await run(stamp(items))).toEqual([16, 22, 13, 13]);
    expect(await run(stamp(items, [{ name: 'floors', value: 6 }, { name: 'height', value: 1 }]))).toEqual([12, 14, 16, 16]);
  });

  it('binds a parameter to another path of the item', async () => {
    const items = [{ attributes: { levels: 3 } }, { attributes: { levels: 4 } }];
    expect(await run(stamp(items, [{ name: 'bind', value: { literal: { floors: 'attributes.levels' } } }]))).toEqual([19, 22]);
  });

  it('derives a seed per item from the seed prop, and has none without it', async () => {
    const items = [{}, {}, {}];
    const seeds = await run(stamp(items, [{ name: 'seed', value: 42 }]), 'seed');
    expect(seeds).toEqual([itemSeed(42, 0), itemSeed(42, 1), itemSeed(42, 2)]);
    expect(new Set(seeds).size).toBe(3);
    expect(await run(stamp(items, [{ name: 'seed', value: 42 }]), 'seed')).toEqual(seeds);
    expect(await run(stamp(items), 'seed')).toEqual([null, null, null]);
  });

  it('keys items by a field, and refuses a repeated or missing key', async () => {
    const keyed = [{ name: 'key', value: 'id' }];
    expect(await run(stamp([{ id: 'a' }, { id: 'b' }], keyed), 'key')).toEqual(['a', 'b']);
    await expect(run(stamp([{ id: 'a' }, { id: 'a' }], keyed))).rejects.toThrow(/item 1: key "a" appears more than once/);
    await expect(run(stamp([{ id: 'a' }, {}], keyed))).rejects.toThrow(/item 1: has no string or number at key path "id"/);
  });

  it('runs a node no item changes once for the whole list', async () => {
    expect(await run(stamp([{}, {}, {}, {}]), 'shared')).toEqual([1, 1, 1, 1]);
    expect(counted).toBe(1);
  });

  it('gives empty lists for an empty list and runs nothing', async () => {
    expect(await run(stamp([]))).toEqual([]);
    expect(await run(stamp([]), 'shared')).toEqual([]);
    expect(counted).toBe(0);
  });

  it('pulls no other input when the list is empty', async () => {
    const graph = stamp([]);
    graph.nodes[1] = { name: 'base', type: 'test:fail' };
    expect(await run(graph)).toEqual([]);
  });

  it('runs a subnet that holds a volatile node once per item', async () => {
    const graph = stamp([{}, {}, {}], []);
    const each = graph.nodes[2];
    each.nodes = each.nodes!.filter(n => n.name !== 'lift');
    each.nodes.push({
      name: 'lift',
      type: 'core:subnet',
      nodes: [{ name: 'tick', type: 'test:tick' }, output('value')],
      edges: [wire('tick', 'value', 'out_value', 'value')]
    });
    each.edges = each.edges!.filter(e => e.dst.node !== 'lift');
    expect(await run(graph, 'shared')).toEqual([1, 2, 3]);
  });

  it('names the item and the parameter when a value has the wrong type or is missing', async () => {
    await expect(run(stamp([{ floors: 2 }, { floors: 'tall' }])))
      .rejects.toThrow('core:forEach "each": item 1: parameter "floors" must be a number (received "tall")');
    const graph = stamp([{ floors: 2 }, {}]);
    graph.nodes[2].nodes![5] = param('floors', { dataType: 'number', required: true });
    await expect(run(graph)).rejects.toThrow('core:forEach "each": item 1: parameter "floors" is required and has no value');
    await expect(run(stamp({ not: 'a list' }))).rejects.toThrow(/items must be an array/);
  });

  it('nests: a forEach inside a forEach runs per inner item per outer item', async () => {
    const inner: Node = {
      name: 'cells',
      type: 'core:forEach',
      nodes: [
        input('item'), input('row'),
        { name: 'sum', type: 'math:add' },
        output('cell')
      ],
      edges: [wire('item', 'value', 'sum', 'a'), wire('row', 'value', 'sum', 'b'), wire('sum', 'sum', 'out_cell', 'value')]
    };
    const graph: Graph = {
      name: 'grid',
      context: 'js',
      nodes: [
        { name: 'rows', type: 'test:value', props: [{ name: 'value', value: { literal: [10, 20] } }] },
        { name: 'columns', type: 'test:value', props: [{ name: 'value', value: { literal: [1, 2, 3] } }] },
        {
          name: 'each',
          type: 'core:forEach',
          nodes: [input('item'), input('columns'), inner, output('top')],
          edges: [
            wire('columns', 'value', 'cells', 'items'),
            wire('item', 'value', 'cells', 'row'),
            wire('cells', 'cell', 'out_top', 'value')
          ]
        }
      ],
      edges: [wire('rows', 'value', 'each', 'items'), wire('columns', 'value', 'each', 'columns')]
    };
    expect(await run(graph)).toEqual([[11, 12, 13], [21, 22, 23]]);
  });

  it('derives items as its first input and keeps iteration values off its ports', () => {
    const each = stamp([]).nodes[2];
    expect(derivePorts(each).inputs.map(p => p.name)).toEqual(['items', 'base']);
    expect(derivePorts(each).outputs.every(p => p.type === 'json')).toBe(true);
    expect(derivePropDefinitions(each).map(p => p.name)).toEqual(['floors', 'height', 'seed', 'key', 'bind']);
  });

  it('validates like a subnet: items is required, the inner graph is checked, own prop names and `items` are reserved', async () => {
    expect(validateGraph(stamp([]), { definitions })).toEqual([]);
    const unwired = stamp([]);
    unwired.edges = [unwired.edges[1]];
    expect(validateGraph(unwired, { definitions })).toEqual([
      expect.objectContaining({ code: 'MISSING_REQUIRED_INPUT', node: 'each', port: 'items' })
    ]);
    const looped = stamp([]);
    looped.nodes[2].edges!.push(wire('top', 'sum', 'rise', 'a'), wire('rise', 'product', 'top', 'a'));
    expect(validateGraph(looped, { definitions }).map(e => e.code)).toContain('CYCLE_DETECTED');
    const clash = stamp([]);
    clash.nodes[2].nodes!.push(param('seed'));
    expect(validateGraph(clash, { definitions })).toEqual([expect.objectContaining({ code: 'INVALID_FOR_EACH', node: 'each' })]);
    await expect(run(clash)).rejects.toThrow(/promotes a parameter named like its own prop/);
    const list = stamp([]);
    list.nodes[2].nodes!.push({ name: 'list', type: 'core:graphInput', props: [{ name: 'portName', value: 'items' }] });
    expect(validateGraph(list, { definitions })).toEqual([expect.objectContaining({ code: 'INVALID_FOR_EACH', node: 'each' })]);
    return expect(run(list)).rejects.toThrow(/has an input named like its own list \(items\): "list"/);
  });

  it('starts as a graph that hands each item back', async () => {
    const graph: Graph = {
      name: 'echo',
      context: 'js',
      nodes: [{ name: 'list', type: 'test:value', props: [{ name: 'value', value: { literal: ['a', 'b'] } }] }, emptyForEach('each')],
      edges: [wire('list', 'value', 'each', 'items')]
    };
    expect(await run(graph, 'result')).toEqual(['a', 'b']);
  });
});
