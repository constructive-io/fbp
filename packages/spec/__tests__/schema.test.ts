import { readFileSync } from 'fs';
import { join } from 'path';

import Ajv from 'ajv';
import { generateTypeScript } from 'schema-typescript';

import type { Graph } from '../src';

const schema = JSON.parse(readFileSync(join(__dirname, '../graph.schema.json'), 'utf8'));
const ajv = new Ajv({ allErrors: true });
ajv.addKeyword('x-spec-rules');
const validate = ajv.compile(schema);

const withDefinition = (definition: Record<string, unknown>) => ({
  nodes: [] as unknown[],
  edges: [] as unknown[],
  definitions: [definition]
});

describe('graph.schema.json', () => {
  it('accepts the minimal graph', () => {
    expect(validate({ nodes: [], edges: [] })).toBe(true);
  });

  it('accepts a NodeDefinition with runtime', () => {
    const graph: Graph = {
      nodes: [],
      edges: [],
      definitions: [{ context: 'acme', name: 'fixture', category: 'acme', runtime: 'inline' }]
    };
    expect(validate(graph)).toBe(true);
  });

  it('rejects a NodeDefinition without category', () => {
    expect(validate(withDefinition({ context: 'acme', name: 'fixture' }))).toBe(false);
    expect(validate.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ params: { missingProperty: 'category' } })])
    );
  });

  it('accepts PropDef required and options', () => {
    const graph: Graph = {
      nodes: [],
      edges: [],
      definitions: [
        {
          context: 'acme',
          name: 'fixture',
          category: 'acme',
          props: [{ name: 'mode', type: 'string', required: true, options: ['fast', 'slow'] }]
        }
      ]
    };
    expect(validate(graph)).toBe(true);
  });

  it('accepts a subnet whose inner prop refers to a promoted parameter', () => {
    const graph: Graph = {
      nodes: [
        {
          name: 'pricing',
          type: 'core:subnet',
          props: [{ name: 'rate', value: 0.5 }],
          nodes: [
            {
              name: 'prop_rate',
              type: 'core:graphProp',
              props: [
                { name: 'propName', value: 'rate' },
                { name: 'dataType', value: 'number' },
                { name: 'default', value: 0.2 }
              ]
            },
            { name: 'rate', type: 'const:number', props: [{ name: 'value', value: { ref: './prop_rate' } }] }
          ],
          edges: []
        }
      ],
      edges: [],
      definitions: [
        {
          context: 'acme',
          name: 'fixture',
          category: 'acme',
          props: [{ name: 'first', type: 'string', label: 'First name', group: 'Name', row: 'name', order: 1 }]
        }
      ]
    };
    expect(validate(graph)).toBe(true);
  });

  it('no longer accepts the boolean ref flag on a prop', () => {
    const graph = { nodes: [{ name: 'a', type: 't', props: [{ name: 'p', value: '/b', ref: true }] }], edges: [] as never[] };
    expect(validate(graph)).toBe(false);
  });
});

describe('src/types.ts', () => {
  it('matches the code generated from graph.schema.json', () => {
    const generated = generateTypeScript(schema, { exclude: ['GraphSpec'] });
    expect(readFileSync(join(__dirname, '../src/types.ts'), 'utf8')).toBe(generated);
  });
});
