import Ajv from 'ajv';

import schema from '../graph.schema.json';
import {
  boundaryName,
  checkParam,
  derivePorts,
  derivePropDefinitions,
  findRefs,
  type Graph,
  hashOf,
  isLiteral,
  isRef,
  type Node,
  paramValues,
  plainValue,
  renameNode,
  setParam,
  storedValue
} from '../src';

describe('literal values', () => {
  it('a one-key { literal } is a literal, whatever it holds', () => {
    expect(isLiteral({ literal: { ref: 'body' } })).toBe(true);
    expect(isLiteral({ literal: null })).toBe(true);
    expect(isLiteral({ literal: 1, other: 2 })).toBe(false);
    expect(isLiteral([{ literal: 1 }])).toBe(false);
    expect(isRef({ literal: { ref: 'body' } })).toBe(false);
  });

  it('unwraps once, so a nested literal escapes itself', () => {
    expect(plainValue({ literal: { ref: 'body' } })).toEqual({ ref: 'body' });
    expect(plainValue({ literal: { literal: 1 } })).toEqual({ literal: 1 });
    expect(plainValue({ ref: 'body', as: 'div' })).toEqual({ ref: 'body', as: 'div' });
    expect(plainValue(3)).toBe(3);
  });

  it('storedValue wraps only what would be misread, and round-trips', () => {
    expect(storedValue({ ref: 'body' })).toEqual({ literal: { ref: 'body' } });
    expect(storedValue({ literal: 1 })).toEqual({ literal: { literal: 1 } });
    expect(storedValue({ ref: 1 })).toEqual({ ref: 1 });
    expect(storedValue({ ref: 'body', as: 'div' })).toEqual({ ref: 'body', as: 'div' });
    for (const value of [{ ref: 'body' }, { literal: { ref: 'x' } }, 'text', null, [1]]) {
      expect(plainValue(storedValue(value))).toEqual(value);
    }
  });

  const graph: Graph = {
    name: 'page',
    context: 'js',
    nodes: [
      { name: 'body', type: 'const:string', props: [{ name: 'value', value: 'hi' }] },
      { name: 'fragment', type: 'ui:Fragment', props: [{ name: 'props', value: { literal: { ref: './body' } } }] }
    ],
    edges: []
  };

  it('is not a reference: it is not listed and a rename leaves it alone', () => {
    expect(findRefs(graph)).toEqual([]);
    const renamed = renameNode(graph, '/body', 'main');
    expect(renamed.nodes[1].props).toEqual(graph.nodes[1].props);
  });

  it('parameter panels and checks see the content', () => {
    const defs = [{ name: 'props', type: 'object' }, { name: 'count', type: 'number' }];
    expect(paramValues(graph.nodes[1], defs, () => 'resolved')).toEqual({ props: { ref: './body' } });
    expect(checkParam(defs[0], { literal: { ref: './body' } })).toBeNull();
    expect(checkParam(defs[1], { literal: 'three' })).toMatch(/must be a number/);
  });

  it('a panel that reads a value and saves it back stores it unchanged', () => {
    const def = { name: 'props', type: 'object' };
    const shown = paramValues(graph.nodes[1], [def]).props;
    expect(shown).toEqual({ literal: { ref: './body' } });
    const cleared = setParam(graph, '/fragment', def, undefined);
    expect(setParam(cleared, '/fragment', def, shown)).toEqual(graph);
    expect(paramValues({ props: [{ name: 'props', value: null }] }, [{ ...def, default: {} }])).toEqual({ props: null });
    // A default that is shaped like a reference is shown escaped, and saving it stores nothing.
    const defaulted = { ...def, default: { ref: 'body' } };
    expect(paramValues(cleared.nodes[1], [defaulted])).toEqual({ props: { literal: { ref: 'body' } } });
    expect(setParam(cleared, '/fragment', defaulted, { literal: { ref: 'body' } })).toEqual(cleared);
  });

  it('is valid stored data and is hashed as stored', () => {
    const ajv = new Ajv({ allErrors: true });
    ajv.addKeyword('x-spec-rules');
    expect(ajv.compile(schema)(graph)).toBe(true);
    const plain: Graph = {
      ...graph,
      nodes: [graph.nodes[0], { ...graph.nodes[1], props: [{ name: 'props', value: { ref: './body' } }] }]
    };
    expect(hashOf(graph)).toBe(hashOf(JSON.parse(JSON.stringify(graph))));
    expect(hashOf(graph)).not.toBe(hashOf(plain));
  });
});

describe('boundary names', () => {
  it('a boundary node declares its portName or propName, else its own name', () => {
    expect(boundaryName({ name: 'out', type: 'core:graphOutput', props: [{ name: 'portName', value: 'result' }] })).toBe('result');
    expect(boundaryName({ name: 'out', type: 'core:graphOutput' })).toBe('out');
    expect(boundaryName({ name: 'in', type: 'core:graphInput', props: [{ name: 'portName', value: '' }] })).toBe('in');
    expect(boundaryName({ name: 'rate', type: 'core:graphProp', props: [{ name: 'propName', value: 'taxRate' }] })).toBe('taxRate');
    expect(boundaryName({ name: 'rate', type: 'core:graphProp', props: [{ name: 'portName', value: 'x' }] })).toBe('rate');
  });

  it('derived ports and parameters use it', () => {
    const subnet: Node = {
      name: 'calc',
      type: 'core:subnet',
      nodes: [
        { name: 'price', type: 'core:graphInput' },
        { name: 'rate', type: 'core:graphProp' },
        { name: 'total', type: 'core:graphOutput' }
      ],
      edges: []
    };
    const ports = derivePorts(subnet);
    expect(ports.inputs.map(p => p.name)).toEqual(['price']);
    expect(ports.outputs.map(p => p.name)).toEqual(['total']);
    expect(derivePropDefinitions(subnet).map(p => p.name)).toEqual(['rate']);
  });
});
