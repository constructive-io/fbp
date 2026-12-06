import {
  FOR_EACH,
  checkTypes, definitionKey, definitionType, GRAPH_INPUT, GRAPH_OUTPUT, GRAPH_PROP, hoistDefinitions,
  indexDefinitions, isNodeType, parseType, structuralDefinitions, SUBNET
} from '../src';
import type { Graph, NodeDefinition } from '../src';

const def = (context: string, category: string, name: string, graph?: Graph): NodeDefinition => ({
  context, category, name, inputs: [], outputs: [], props: [], ...(graph ? { graph } : {})
});

describe('node types and definition identity', () => {
  it('every type is category:name, the structural ones included', () => {
    expect([SUBNET, FOR_EACH, GRAPH_INPUT, GRAPH_OUTPUT, GRAPH_PROP]).toEqual([
      'core:subnet', 'core:forEach', 'core:graphInput', 'core:graphOutput', 'core:graphProp'
    ]);
    expect(parseType('math:add')).toEqual({ category: 'math', name: 'add' });
    expect(definitionType(def('js', 'math', 'add'))).toBe('math:add');
    expect(definitionKey(def('js', 'math', 'add'))).toBe('js:math:add');
    for (const bad of ['subnet', 'graphInput', 'math/add', 'a:b:c', '', ':add', 'math:']) {
      expect(isNodeType(bad)).toBe(false);
      expect(() => parseType(bad)).toThrow('category:name');
    }
  });

  it('one identity names one definition; the same name in another context is a different one', () => {
    expect(indexDefinitions([def('js', 'math', 'add'), def('web', 'math', 'add')]).size).toBe(2);
    expect(() => indexDefinitions([def('js', 'math', 'add'), def('js', 'math', 'add')])).toThrow('Duplicate definition "js:math:add"');
    expect(() => indexDefinitions([def('', 'math', 'add')])).toThrow('needs a context');
    // core is the format's own category
    expect(() => indexDefinitions([def('js', 'core', 'mine')])).toThrow('reserved');
    expect(indexDefinitions(structuralDefinitions('js')).size).toBe(5);
  });

  it('definitions nested in a definition graph are hoisted into the one root table', () => {
    const leaf = def('js', 'shop', 'leaf');
    const mid = def('js', 'shop', 'mid', { nodes: [{ name: 'l', type: 'shop:leaf' }], edges: [], definitions: [leaf] });
    const top = def('js', 'shop', 'top', { nodes: [{ name: 'm', type: 'shop:mid' }], edges: [], definitions: [mid, leaf] });
    const hoisted = hoistDefinitions({ context: 'js', nodes: [{ name: 't', type: 'shop:top' }], edges: [], definitions: [top] });

    expect(hoisted.definitions.map(definitionKey)).toEqual(['js:shop:top', 'js:shop:mid', 'js:shop:leaf']);
    expect(hoisted.definitions.every(d => d.graph?.definitions === undefined)).toBe(true);
    expect(checkTypes(hoisted)).toEqual([]);

    // two different definitions under one identity, at any depth, are an error
    const other = { ...leaf, description: 'not the same' };
    const clash = def('js', 'shop', 'top', { nodes: [], edges: [], definitions: [other] });
    expect(() => hoistDefinitions({ nodes: [], edges: [], definitions: [clash, leaf] })).toThrow('Duplicate definition "js:shop:leaf"');
  });

  it('checkTypes reports bare, unknown and duplicate types before anything runs', () => {
    const inner: Graph = { nodes: [{ name: 'x', type: 'shop:missing' }], edges: [] };
    const graph: Graph = {
      context: 'js',
      definitions: [def('js', 'shop', 'card', inner)],
      nodes: [
        { name: 'a', type: 'shop:card' },
        { name: 'b', type: 'subnet' },
        { name: 'c', type: 'math:add' },
        { name: 'd', type: 'core:subnet', context: 'web', edges: [], nodes: [{ name: 'e', type: 'shop:card' }] },
        // the node's name never finds a type
        { name: 'card', type: 'shop:nope' }
      ],
      edges: []
    };
    expect(checkTypes(graph, { definitions: [def('js', 'math', 'add')] }).map(i => [i.code, i.node, i.definition])).toEqual([
      ['INVALID_TYPE', '/b', undefined],
      ['UNKNOWN_TYPE', '/d/e', undefined],
      ['UNKNOWN_TYPE', '/card', undefined],
      ['UNKNOWN_TYPE', '/x', 'js:shop:card']
    ]);

    // a stored definition with a graph may not take a host identity; one that only describes may
    const host = [def('js', 'shop', 'card')];
    expect(checkTypes({ ...graph, nodes: [] }, { definitions: host }).map(i => i.code)).toContain('DUPLICATE_DEFINITION');
    expect(checkTypes({ nodes: [], edges: [], definitions: [def('js', 'shop', 'card')] }, { definitions: host })).toEqual([]);
    expect(checkTypes({ nodes: [], edges: [], definitions: [def('js', 'shop', 'card'), def('js', 'shop', 'card')] }).map(i => i.code)).toEqual(['DUPLICATE_DEFINITION']);
  });

  it('a stored description of a host definition does not hide the host graph from the check', () => {
    const inner: Graph = { nodes: [{ name: 'x', type: 'shop:missing' }], edges: [] };
    const issues = checkTypes(
      { nodes: [], edges: [], definitions: [def('js', 'shop', 'card')] },
      { definitions: [def('js', 'shop', 'card', inner)] }
    );
    expect(issues.map(i => [i.code, i.node, i.definition])).toEqual([['UNKNOWN_TYPE', '/x', 'js:shop:card']]);
  });

  it('a structural type cannot be given a graph, and "/" is kept for node paths', () => {
    const body: Graph = { nodes: [], edges: [] };
    const issues = checkTypes({ nodes: [], edges: [], definitions: [def('js', 'core', 'graphInput', body)] });
    expect(issues.map(i => i.code)).toEqual(['INVALID_DEFINITION']);
    expect(() => indexDefinitions([def('js', 'core', 'graphInput', body)])).toThrow('reserved');
    expect(() => indexDefinitions([def('js', 'math', 'add/extra')])).toThrow('"/"');
    expect(() => indexDefinitions([def('a/b', 'math', 'add')])).toThrow('"/"');
  });
});
