import { unwiredInput } from '../src';

const defs = [{ name: 'b', type: 'number', default: 2 }, { name: 'shape', type: 'object', default: { ref: 'body' } }];

describe('unwiredInput', () => {
  it('takes the prop of the same name before the definition default', () => {
    expect(unwiredInput({ name: 'n', type: 'math:multiply', props: [{ name: 'b', value: 1.08 }] }, 'b', defs)).toBe(1.08);
    expect(unwiredInput({ name: 'n', type: 'math:multiply', props: [{ name: 'a', value: 1 }] }, 'b', defs)).toBe(2);
    expect(unwiredInput({ name: 'n', type: 'math:multiply' }, 'a', defs)).toBeUndefined();
  });

  it('gives the stored form, so references and literals resolve like any prop', () => {
    expect(unwiredInput({ name: 'n', type: 'math:multiply', props: [{ name: 'b', value: { ref: './rate' } }] }, 'b')).toEqual({ ref: './rate' });
    expect(unwiredInput({ name: 'n', type: 'math:multiply', props: [{ name: 'b', value: { literal: { ref: 'x' } } }] }, 'b')).toEqual({
      literal: { ref: 'x' }
    });
    expect(unwiredInput({ name: 'n', type: 'math:multiply' }, 'shape', defs)).toEqual({ literal: { ref: 'body' } });
  });

  it('treats null as not there', () => {
    expect(unwiredInput({ name: 'n', type: 'math:multiply', props: [{ name: 'b', value: null }] }, 'b', defs)).toBe(2);
    expect(unwiredInput({ name: 'n', type: 'math:multiply', props: [{ name: 'b', value: { literal: null } }] }, 'b')).toBeUndefined();
    expect(unwiredInput({ name: 'n', type: 'math:multiply' }, 'b', [{ name: 'b', default: null }])).toBeUndefined();
  });
});
