import { createStorage, hashOf, memoryBackend } from '@fbp/tree';

import { createStore } from '../src';

const tree = () => ({
  nodes: [
    { name: 'graph', nodes: [{ name: 'price', value: 3 }, { name: 'tax', value: 0.2 }] },
    { name: 'workspace', active: 'price' },
  ],
});

type Value = { name?: string; value: number };

describe('store', () => {
  it('reads and writes by path', () => {
    const store = createStore(tree());
    store.set('/graph/price', { value: 4 });
    expect(store.get('/graph/price')).toEqual({ name: 'price', value: 4 });
    store.update<Value>('/graph/tax', tax => ({ ...tax, value: tax.value * 2 }));
    expect(store.get<Value>('/graph/tax').value).toBe(0.4);
    store.set('/graph/tax', undefined);
    expect(store.get('/graph/tax')).toBeUndefined();
    expect(store.hash()).toBe(hashOf(store.get()));
    expect(() => store.update('/none', node => node)).toThrow('No node at /none');
  });

  it('notifies only the paths a write changed', () => {
    const store = createStore(tree());
    const calls: string[] = [];
    for (const path of ['/', '/graph', '/graph/price', '/graph/tax', '/workspace']) {
      store.subscribe(path, () => calls.push(path));
    }
    store.set('/graph/price', { value: 4 });
    expect(calls).toEqual(['/', '/graph', '/graph/price']);

    calls.length = 0;
    const tax = store.get('/graph/tax');
    store.set('/graph/price', { value: 4 });
    expect(calls).toEqual([]);
    expect(store.get('/graph/tax')).toBe(tax);
    expect(store.canUndo()).toBe(true);
  });

  it('stops notifying after unsubscribe', () => {
    const store = createStore(tree());
    const listener = jest.fn();
    store.subscribe('/graph', listener)();
    store.set('/graph/price', { value: 4 });
    expect(listener).not.toHaveBeenCalled();
  });

  it('undoes and redoes', () => {
    const store = createStore(tree());
    const first = store.hash();
    store.set('/graph/price', { value: 4 });
    const second = store.hash();
    store.set('/graph/price', { value: 5 });
    store.undo();
    expect(store.hash()).toBe(second);
    store.undo();
    expect(store.hash()).toBe(first);
    expect(store.canUndo()).toBe(false);
    store.undo();
    store.redo();
    expect(store.hash()).toBe(second);
    store.set('/graph/tax', { value: 1 });
    expect(store.canRedo()).toBe(false);
  });

  it('has moved its history before it notifies', () => {
    const store = createStore(tree());
    const seen: boolean[][] = [];
    store.subscribe('/', () => seen.push([store.canUndo(), store.canRedo()]));
    store.set('/graph/price', { value: 4 });
    store.undo();
    store.redo();
    expect(seen).toEqual([[true, false], [false, true], [true, false]]);
  });

  it('keeps no history when the limit is zero', () => {
    const store = createStore(tree(), { limit: 0 });
    store.set('/graph/price', { value: 4 });
    expect(store.canUndo()).toBe(false);
  });

  it('tells root listeners when a reset to equal content clears the history', () => {
    const store = createStore(tree());
    store.set('/graph/price', { value: 4 });
    store.undo();
    const listener = jest.fn();
    store.subscribe('/', listener);
    store.reset(tree());
    expect(store.canRedo()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reads an untracked path the same with a trailing slash', () => {
    const store = createStore(tree(), { untracked: ['/graph/tax/'] });
    store.set('/graph/price', { value: 4 });
    store.set('/graph/tax', undefined);
    store.undo();
    expect(store.get('/graph/price')).toMatchObject({ value: 3 });
    expect(store.get('/graph/tax')).toBeUndefined();
  });

  it('brings back untracked nodes under a parent that undo removed', () => {
    const store = createStore(tree(), { untracked: ['/panel/view'] });
    store.set('/panel', { nodes: [] });
    store.set('/panel/view', { zoom: 2 });
    store.undo();
    expect(store.get('/panel')).toBeUndefined();
    store.redo();
    expect(store.get('/panel/view')).toMatchObject({ zoom: 2 });
  });

  it('keeps a limited number of undo steps', () => {
    const store = createStore(tree(), { limit: 2 });
    for (const value of [4, 5, 6]) store.set('/graph/price', { value });
    store.undo();
    store.undo();
    expect(store.get<Value>('/graph/price').value).toBe(4);
    expect(store.canUndo()).toBe(false);
  });

  it('runs a transaction as one step and one notification', () => {
    const store = createStore(tree());
    const listener = jest.fn();
    store.subscribe('/graph', listener);
    const before = store.hash();
    store.transaction(() => {
      store.set('/graph/price', { value: 4 });
      store.set('/graph/tax', { value: 1 });
      expect(store.get<Value>('/graph/price').value).toBe(4);
    });
    expect(listener).toHaveBeenCalledTimes(1);
    store.undo();
    expect(store.hash()).toBe(before);
  });

  it('applies nothing when a transaction throws', () => {
    const store = createStore(tree());
    const listener = jest.fn();
    store.subscribe('/', listener);
    const before = store.get();
    expect(() =>
      store.transaction(() => {
        store.set('/graph/price', { value: 4 });
        throw new Error('stop');
      })
    ).toThrow('stop');
    expect(store.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(store.canUndo()).toBe(false);
  });

  it('leaves untracked paths out of undo', () => {
    const store = createStore(tree(), { untracked: ['/workspace'] });
    store.set('/workspace', { active: 'tax' });
    expect(store.canUndo()).toBe(false);
    store.set('/graph/price', { value: 4 });
    store.set('/workspace', { active: 'graph' });
    store.undo();
    expect(store.get<Value>('/graph/price').value).toBe(3);
    expect(store.get('/workspace')).toEqual({ name: 'workspace', active: 'graph' });
    store.redo();
    expect(store.get<Value>('/graph/price').value).toBe(4);
    expect(store.get('/workspace')).toEqual({ name: 'workspace', active: 'graph' });
  });

  it('saves to and loads from storage', async () => {
    const storage = createStorage(memoryBackend());
    const store = createStore(tree(), { storage });
    store.set('/graph/price', { value: 4 });
    const hash = await store.save('main');
    expect(hash).toBe(store.hash());

    const other = createStore({}, { storage });
    const listener = jest.fn();
    other.subscribe('/graph/price', listener);
    expect(await other.load('none')).toBe(false);
    expect(await other.load('main')).toBe(true);
    expect(other.hash()).toBe(hash);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(other.canUndo()).toBe(false);
    await expect(async () => createStore({}).save('main')).rejects.toThrow('no storage');
  });
});
