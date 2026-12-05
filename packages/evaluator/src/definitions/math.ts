import type { NodeDefinitionWithImpl } from '../types';

/**
 * Math node definitions with implementations for testing.
 */

export const constNumberDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'number',
  category: 'const',
  icon: 'hash',
  outputs: [{ name: 'value', type: 'number' }],
  props: [{ name: 'value', type: 'number', default: 0 }],
  description: 'Outputs a constant number value',
  impl: (_inputs, props) => ({
    value: props.value ?? 0
  })
};

export const addDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'add',
  category: 'math',
  icon: 'plus',
  inputs: [
    { name: 'a', type: 'number' },
    { name: 'b', type: 'number' }
  ],
  outputs: [{ name: 'sum', type: 'number' }],
  description: 'Adds two numbers',
  impl: (inputs) => ({
    sum: (inputs.a ?? 0) + (inputs.b ?? 0)
  })
};

export const multiplyDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'multiply',
  category: 'math',
  icon: 'x',
  inputs: [
    { name: 'a', type: 'number' },
    { name: 'b', type: 'number' }
  ],
  outputs: [{ name: 'product', type: 'number' }],
  description: 'Multiplies two numbers',
  impl: (inputs) => ({
    product: (inputs.a ?? 0) * (inputs.b ?? 0)
  })
};

export const subtractDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'subtract',
  category: 'math',
  icon: 'minus',
  inputs: [
    { name: 'a', type: 'number' },
    { name: 'b', type: 'number' }
  ],
  outputs: [{ name: 'difference', type: 'number' }],
  description: 'Subtracts b from a',
  impl: (inputs) => ({
    difference: (inputs.a ?? 0) - (inputs.b ?? 0)
  })
};

export const divideDef: NodeDefinitionWithImpl = {
  context: 'js',
  name: 'divide',
  category: 'math',
  icon: 'divide',
  inputs: [
    { name: 'a', type: 'number' },
    { name: 'b', type: 'number' }
  ],
  outputs: [{ name: 'quotient', type: 'number' }],
  description: 'Divides a by b',
  impl: (inputs) => {
    const divisor = inputs.b ?? 1;
    if (divisor === 0) throw new Error('math:divide cannot divide by zero');
    return { quotient: (inputs.a ?? 0) / divisor };
  }
};

export const mathDefinitions: NodeDefinitionWithImpl[] = [
  constNumberDef,
  addDef,
  multiplyDef,
  subtractDef,
  divideDef
];
