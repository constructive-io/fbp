import { createStore } from '@fbp/state';
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { useHistory, useNode } from '../src';

const tree = () => ({
  nodes: [
    { name: 'graph', nodes: [{ name: 'price', value: 3 }, { name: 'tax', value: 0.2 }] },
    { name: 'workspace', active: 'price' },
  ],
});

describe('useNode', () => {
  it('re-renders only when its node changes', () => {
    const store = createStore(tree());
    const renders = { price: 0, tax: 0 };
    const Value = ({ name }: { name: 'price' | 'tax' }) => {
      renders[name]++;
      return createElement('i', null, String(useNode<{ value: number }>(store, `/graph/${name}`)?.value));
    };
    let view: ReactTestRenderer;
    act(() => {
      view = create(createElement('p', null, createElement(Value, { name: 'price' }), createElement(Value, { name: 'tax' })));
    });
    const shown = () => view.root.findAllByType('i').map(node => node.children[0]);
    expect(shown()).toEqual(['3', '0.2']);

    act(() => store.set('/graph/price', { value: 4 }));
    expect(shown()).toEqual(['4', '0.2']);
    expect(renders).toEqual({ price: 2, tax: 1 });

    act(() => store.set('/graph/price', undefined));
    expect(shown()).toEqual(['undefined', '0.2']);
  });
});

describe('useHistory', () => {
  it('follows undo and redo', () => {
    const store = createStore(tree());
    let history: ReturnType<typeof useHistory>;
    const Probe = (): null => {
      history = useHistory(store);
      return null;
    };
    act(() => {
      create(createElement(Probe));
    });
    expect(history).toMatchObject({ canUndo: false, canRedo: false });

    act(() => store.set('/graph/price', { value: 4 }));
    expect(history).toMatchObject({ canUndo: true, canRedo: false });

    act(() => history.undo());
    expect(history).toMatchObject({ canUndo: false, canRedo: true });
    expect(store.get('/graph/price')).toEqual({ name: 'price', value: 3 });
  });
});
