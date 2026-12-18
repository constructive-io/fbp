import { createStorage, type Graph, graphHasher } from '@fbp/spec';
import { createStore } from '@fbp/state';
import { memoryBackend } from '@fbp/tree';

import { arg, type CommandContext, CommandLineError, createCommands, defineCommand, graphCommands, type GraphStore, parseScript } from '../src';

const setup = () => {
  const store = createStore<Graph>(
    { nodes: [], edges: [], definitions: [{ context: 'js', name: 'add', category: 'math' }] },
    { hasher: graphHasher, storage: createStorage(memoryBackend()) }
  );
  return { store, commands: createCommands({ target: store, commands: graphCommands }) };
};

const PRICING = `
  add const:number price --props '{"value": 3}'   # a comment
  add const:number tax --x 10 --y 20
  add math:add sum
  connect price.value sum.a; connect tax.value sum.b
`;

describe('graph commands', () => {
  it('builds a graph from a line of text', async () => {
    const { store, commands } = setup();
    expect(await commands.runLine(PRICING)).toBe('price\ntax\nsum');
    expect(store.get()).toMatchObject({
      nodes: [
        { name: 'price', type: 'const:number', props: [{ name: 'value', value: 3 }] },
        { name: 'tax', type: 'const:number', meta: { x: 10, y: 20 } },
        { name: 'sum', type: 'math:add' },
      ],
      edges: [
        { src: { node: 'price', port: 'value' }, dst: { node: 'sum', port: 'a' } },
        { src: { node: 'tax', port: 'value' }, dst: { node: 'sum', port: 'b' } },
      ],
    });
    expect(await commands.runLine('ls')).toBe(
      ['price  const:number  value=3', 'tax  const:number', 'sum  math:add', 'price.value -> sum.a', 'tax.value -> sum.b'].join('\n')
    );
  });

  it('runs the same commands as data, by name, by definition and as JSON', async () => {
    const { store, commands } = setup();
    expect(commands.run(graphCommands['graph.add'], { type: 'math:add' })).toBe('add');
    expect(commands.run('graph.add', { type: 'math:add' })).toBe('add2');
    await commands.runLine('{"name": "graph.set", "args": {"node": "add", "prop": "a", "value": {"n": 1}}}; set add2 a hello');
    const value = { n: 1 };
    commands.run('graph.set', { node: 'add', prop: 'a', value });
    value.n = 2;
    commands.run('graph.move', { node: 'add', x: 1, y: 2 });
    expect(store.get()!.nodes).toEqual([
      { name: 'add', type: 'math:add', props: [{ name: 'a', value: { n: 1 } }], meta: { x: 1, y: 2 } },
      { name: 'add2', type: 'math:add', props: [{ name: 'a', value: 'hello' }] },
    ]);
  });

  it('edits inside a subnet and keeps connections through a rename and a remove', async () => {
    const { store, commands } = setup();
    await commands.runLine('add core:subnet pricing; add math:add a --in pricing; add math:add b --in pricing');
    await commands.runLine('connect pricing/a.sum pricing/b.a; rename pricing/a first');
    const pricing = () => store.get()!.nodes[0];
    expect(pricing().edges).toEqual([{ src: { node: 'first', port: 'sum' }, dst: { node: 'b', port: 'a' } }]);
    await commands.runLine('disconnect pricing/first.sum pricing/b.a; connect pricing/first.sum pricing/b.b; remove pricing/first');
    expect(pricing().nodes!.map(node => node.name)).toEqual(['b']);
    expect(pricing().edges).toEqual([]);
  });

  it('replaces the wire on a single input and adds to one that takes many', async () => {
    const store = createStore<Graph>(
      {
        nodes: [],
        edges: [],
        definitions: [
          { context: '', name: 'join', category: 'text', inputs: [{ name: 'parts', type: 'string', multi: true }, { name: 'by', type: 'string' }] },
          { context: '', name: 'object', category: 'json', inputs: [], outputs: [{ name: 'value', type: 'json' }] },
          { context: 'sql', name: 'join', category: 'text', inputs: [{ name: 'by', type: 'string', multi: true }], outputs: [{ name: 'text', type: 'string' }] },
        ],
      },
      { hasher: graphHasher, storage: createStorage(memoryBackend()) }
    );
    const commands = createCommands({ target: store, commands: graphCommands });
    await commands.runLine('add const:string a; add const:string b; add text:join join; add other:thing other');
    const wires = () => store.get()!.edges.map(({ src, dst }) => `${src.node}>${dst.node}.${dst.port}`);
    await commands.runLine('connect a.value join.by; connect b.value join.by');
    expect(wires()).toEqual(['b>join.by']);
    commands.run('graph.undo');
    expect(wires()).toEqual(['a>join.by']);
    await commands.runLine('connect a.value join.parts; connect b.value join.parts');
    await commands.runLine('connect a.value other.in; connect b.value other.in --add');
    expect(wires()).toEqual(['a>join.by', 'a>join.parts', 'b>join.parts', 'a>other.in', 'b>other.in']);
    await expect(commands.runLine('connect b.value join.sep')).rejects.toThrow('join has no input "sep".');

    // A definition with no listed inputs takes any name.
    await commands.runLine('add json:object obj; connect a.value obj.first; connect b.value obj.second');
    expect(wires()).toEqual(expect.arrayContaining(['a>obj.first', 'b>obj.second']));

    // A subnet has only the ports its boundary nodes give it.
    await commands.runLine('add core:subnet empty');
    await expect(commands.runLine('connect empty.out obj.third')).rejects.toThrow('empty has no output "out".');

    // A node inside a subnet is looked up in the context the subnet gives it.
    store.update('/', graph => ({ ...graph, nodes: [...graph.nodes, { name: 'db', type: 'core:subnet', context: 'sql', nodes: [], edges: [] }] }));
    await commands.runLine('add const:string a --in db; add const:string b --in db; add text:join join --in db; add text:join next --in db');
    await commands.runLine('connect db/a.value db/join.by; connect db/b.value db/join.by');
    expect(store.get()!.nodes.find(node => node.name === 'db')!.edges).toHaveLength(2);
    await expect(commands.runLine('connect db/join.txt db/next.by')).rejects.toThrow('join has no output "txt".');
  });

  it('refuses to remove a node a property still takes its value from', async () => {
    const { store, commands } = setup();
    await commands.runLine('add const:number price; add core:subnet pricing; add math:add sum --in pricing');
    await commands.runLine(`set pricing/sum a '{"ref": "../price"}'; add math:add total --props '{"a": {"ref": "pricing/sum"}}'`);
    const before = store.get();
    await expect(commands.runLine('remove price')).rejects.toThrow('price is used by pricing/sum.a. Unset it first.');
    await expect(commands.runLine('remove pricing')).rejects.toThrow('pricing is used by total.a. Unset it first.');
    expect(store.get()).toBe(before);
    await commands.runLine('unset total a; remove pricing; remove price');
    expect(store.get()!.nodes.map(node => node.name)).toEqual(['total']);
  });

  it('is one undo step per command, and saves and loads', async () => {
    const { store, commands } = setup();
    await commands.runLine(PRICING);
    const hash = await commands.run(graphCommands['graph.save'], {});
    expect(hash).toBe(store.hash());
    await commands.runLine('set price value 4; unset price value; undo');
    expect(store.get()!.nodes[0].props).toEqual([{ name: 'value', value: 4 }]);
    await commands.runLine('redo; load');
    expect(store.get()!.nodes[0].props).toEqual([{ name: 'value', value: 3 }]);
    await expect(commands.runLine('load other')).rejects.toThrow('Nothing is saved as "other".');
  });

  it('refuses in the user\'s terms and says where', async () => {
    const { store, commands } = setup();
    await commands.runLine(PRICING);
    const before = store.get();
    const refused = async (line: string) => commands.runLine(line).then(() => 'ran', (error: Error) => error.message);
    expect(await refused('remove total')).toBe('There is no node "total".');
    expect(await refused('add math:add sum')).toBe('There is already a node "sum".');
    expect(await refused('add math:add a.b')).toBe('A node name has no "/", "." or spaces: "a.b".');
    expect(await refused('add number')).toBe('A node type is written category:name, not "number".');
    expect(await refused('add math:add inner --in price')).toBe('"price" is not a subnet.');
    expect(await refused('rename price tax')).toBe('There is already a node "tax".');
    expect(await refused('connect price sum.a')).toBe('A port is written node.port, not "price".');
    expect(await refused('connect price.value sum.a')).toBe('price.value is already connected to sum.a.');
    expect(await refused('disconnect tax.value sum.a')).toBe('tax.value is not connected to sum.a.');
    expect(await refused('unset tax value')).toBe('tax has no value.');
    expect(await refused('move sum left 2')).toBe('x is a number, not "left".');
    expect(await refused('move sum 1')).toBe('"graph.move" needs y.');
    expect(await refused('fly sum')).toBe('There is no command "fly".');
    expect(await refused('ls | sort')).toBe('Pipes are not supported. Quote it to pass it as text.');
    expect(store.get()).toBe(before);

    const error = await commands.runLine('ls --in /; remove total').catch(caught => caught);
    expect(error).toBeInstanceOf(CommandLineError);
    expect(error.span).toEqual({ from: 11, to: 23 });
    expect(error.output).toContain('price.value -> sum.a');
    expect(() => commands.run('graph.undo')).not.toThrow();
  });

  it('completes commands, nodes and node types, and explains itself', async () => {
    const { commands } = setup();
    await commands.runLine(PRICING);
    expect(commands.complete('re').items.map(item => item.value)).toEqual(['remove', 'rename', 'redo']);
    expect(commands.complete('remove ')).toEqual({ from: 7, items: [{ value: 'price' }, { value: 'tax' }, { value: 'sum' }] });
    expect(commands.complete('add ma').items.map(item => item.value)).toEqual(['math:add']);
    expect(commands.complete('add math:add --').items.map(item => item.value)).toEqual(['--name', '--in', '--x', '--y', '--props']);
    expect(await commands.runLine('help move')).toBe(
      ['graph.move <node> <x> <y>', '  Move a node on the canvas', '  --node', '  --x', '  --y'].join('\n')
    );
    expect(await commands.runLine('help')).toContain('graph.connect <from> <to> [--add]  Connect an output to an input');
  });
});

describe('an app\'s own commands', () => {
  type Services = { sdk: { publish(graph: Graph, draft: boolean): Promise<string> } };
  const publish = defineCommand({
    title: 'Publish the flow',
    args: { draft: arg.boolean().optional().alias('d'), tags: arg.array(arg.string()).optional() },
    async run(store: GraphStore, { draft, tags }, { services, signal, print, name }: CommandContext<Services>) {
      print(`${name}: ${(tags ?? []).join(',')}`);
      const id = await services.sdk.publish(store.get()!, draft ?? false);
      if (signal.aborted) return;
      return id;
    },
  });

  it('sit beside the graph commands and reach the outside through services', async () => {
    const { store } = setup();
    const published: [number, boolean][] = [];
    const sdk: Services['sdk'] = {
      publish: async (graph, draft) => {
        published.push([graph.nodes.length, draft]);
        return 'flow-1';
      },
    };
    const commands = createCommands({
      target: store,
      commands: { ...graphCommands, 'pricing.publish': publish },
      services: { sdk },
    });
    expect(await commands.runLine('add math:add; publish -d live "two words"; add math:add')).toBe(
      'add\npricing.publish: live,two words\nflow-1\nadd2'
    );
    expect(published).toEqual([[1, true]]);
    const result: Promise<string | void> = commands.run(publish, {});
    expect(await result).toBe('pricing.publish: \nflow-1');

    const printed: string[] = [];
    const stop = new AbortController();
    stop.abort();
    await expect(commands.runLine('publish', { signal: stop.signal, print: line => printed.push(line) })).rejects.toThrow('Stopped.');
    expect(commands.complete('pub').items).toEqual([{ value: 'publish', description: 'Publish the flow' }]);
  });

  it('are checked when they are declared and registered', () => {
    expect(() => defineCommand({ title: 'x', args: { a: arg.string().alias('a'), b: arg.string().alias('a') }, run() {} })).toThrow(
      'Alias -a is used twice (b).'
    );
    expect(() => defineCommand({ title: 'x', args: { a: arg.array(arg.string()), b: arg.string() }, run() {} })).toThrow(
      'a is a list, so it is declared after every argument but flags.'
    );
    expect(() => createCommands({ target: null, commands: { 'Bad name': publish } })).toThrow('"Bad name" is not a command name');
    const other = createCommands({ target: null, commands: {} });
    expect(() => other.run(publish, {})).toThrow('"Publish the flow" is not registered');
  });

  it('reads a script into statements and words with their positions', () => {
    const { statements, errors } = parseScript('set a "b c" # note\n{"name": "x"}');
    expect(errors).toEqual([]);
    expect(statements).toMatchObject([
      { kind: 'command', from: 0, to: 11, words: [{ text: 'set' }, { text: 'a' }, { text: 'b c', quoted: true, from: 6, to: 11 }] },
      { kind: 'json', text: '{"name": "x"}' },
    ]);
  });
});
