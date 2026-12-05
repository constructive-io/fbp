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
});

describe('src/types.ts', () => {
  it('matches the code generated from graph.schema.json', () => {
    const generated = generateTypeScript(schema, { exclude: ['GraphSpec'] });
    expect(readFileSync(join(__dirname, '../src/types.ts'), 'utf8')).toBe(generated);
  });
});
