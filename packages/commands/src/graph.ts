import {
  addEdge,
  definitionType,
  derivePorts,
  findDefinition,
  getEdges,
  getNode,
  getNodeName,
  getNodes,
  getParentPath,
  type Graph,
  insertNode,
  isNodeType,
  isRef,
  isSubnetType,
  joinPath,
  type Node,
  parsePath,
  type PortDef,
  type PortRef,
  removeEdge,
  removeNode,
  removeProp,
  renameNode,
  resolveRef,
  setPosition,
  setProps,
} from '@fbp/spec';
import type { Store } from '@fbp/state';

import { arg, type Json } from './args';
import { defineCommand } from './command';

// The commands that edit an fbp graph kept in an `@fbp/state` store. Each
// one is a single `store.update`, so one undo step undoes it, and each
// refuses, in the user's terms, what would leave the graph broken.
//
//   add const:number price --props '{"value": 3}'
//   add math:add sum; connect price.value sum.a
//   set price value 4; ls
//
// A node is written as its path, with or without the leading "/":
// `sum`, `pricing/sum`. A port is `node.port`.

export type GraphStore = Store<Graph>;

const graphOf = (store: GraphStore): Graph => store.get()!;
const pathOf = (text: string) => joinPath(parsePath(text));
const shown = (path: string) => path.slice(1);

function nodePaths(store: GraphStore): string[] {
  const walk = (nodes: Node[] | undefined, parent: string): string[] =>
    (nodes ?? []).flatMap(node => [`${parent}${node.name}`, ...walk(node.nodes, `${parent}${node.name}/`)]);
  return walk(graphOf(store).nodes, '');
}

function need(graph: Graph, text: string): string {
  const path = pathOf(text);
  if (path === '/' || !getNode(graph, path)) throw new Error(`There is no node "${text}".`);
  return path;
}

function scopeOf(graph: Graph, text: string): string {
  const path = pathOf(text);
  if (path !== '/' && !getNode(graph, path)) throw new Error(`There is no node "${text}".`);
  return path;
}

type End = { scope: string; ref: PortRef };

function end(graph: Graph, text: string): End {
  const dot = text.lastIndexOf('.');
  if (dot < 1 || dot === text.length - 1) throw new Error(`A port is written node.port, not "${text}".`);
  const path = need(graph, text.slice(0, dot));
  return { scope: getParentPath(path), ref: { node: getNodeName(path)!, port: text.slice(dot + 1) } };
}

function ends(graph: Graph, from: string, to: string): { scope: string; src: PortRef; dst: PortRef } {
  const src = end(graph, from);
  const dst = end(graph, to);
  if (src.scope !== dst.scope) throw new Error(`${from} and ${to} are not in the same graph.`);
  return { scope: src.scope, src: src.ref, dst: dst.ref };
}

// The properties outside `path` that take their value from it or a node in it.
function users(graph: Graph, path: string): string[] {
  const inside = (other: string) => other === path || other.startsWith(`${path}/`);
  const walk = (nodes: Node[] | undefined, scope: string): string[] =>
    (nodes ?? []).flatMap(node => {
      const at = joinPath([...parsePath(scope), node.name]);
      if (inside(at)) return [];
      const held = (node.props ?? []).filter(prop => {
        if (!isRef(prop.value)) return false;
        try {
          return inside(resolveRef(scope, prop.value.ref).path);
        } catch {
          return false;
        }
      });
      return [...held.map(prop => `${shown(at)}.${prop.name}`), ...walk(node.nodes, at)];
    });
  return walk(graph.nodes, '/');
}

// The ports of a node in `scope`, when the graph says what they are: a subnet's
// are derived, another node's are its definition's, found in the context the
// node inherits from the subnets around it.
function portsOf(graph: Graph, scope: string, name: string): { inputs?: PortDef[]; outputs?: PortDef[] } {
  const target = getNodes(graph, scope).find(sibling => sibling.name === name)!;
  if (isSubnetType(target.type)) return derivePorts(target);
  let context = graph.context ?? '';
  let nodes = graph.nodes;
  for (const segment of parsePath(scope)) {
    const parent = nodes.find(node => node.name === segment)!;
    context = parent.context || context;
    nodes = parent.nodes ?? [];
  }
  // A definition that lists no ports takes any name (json:object's inputs are
  // whatever is wired to it); a subnet's ports are exactly its boundary nodes.
  const definition = findDefinition(graph, target, context);
  return {
    inputs: definition?.inputs?.length ? definition.inputs : undefined,
    outputs: definition?.outputs?.length ? definition.outputs : undefined,
  };
}

function known(ports: PortDef[] | undefined, { node: name, port: wanted }: PortRef, kind: string): PortDef | undefined {
  const found = ports?.find(candidate => candidate.name === wanted);
  if (ports && !found) throw new Error(`${name} has no ${kind} "${wanted}".`);
  return found;
}

const sameEnd = (a: PortRef, b: PortRef) => a.node === b.node && a.port === b.port;

const node = arg.string().options(nodePaths);
const port = arg.string().describe('node.port');

const add = defineCommand({
  title: 'Add a node',
  args: {
    type: arg
      .string()
      .describe('The node type, such as math:add')
      .options((store: GraphStore) => (graphOf(store).definitions ?? []).map(definitionType)),
    name: arg.string().optional().describe('Its name; made from the type when left out'),
    in: arg.string().default('/').describe('The subnet to add it to').options(nodePaths),
    x: arg.number().optional(),
    y: arg.number().optional(),
    props: arg.json<{ [name: string]: Json }>().optional().describe('Its properties, as JSON: {"value": 3}'),
  },
  run(store: GraphStore, { type, name, in: parent, x, y, props }) {
    const graph = graphOf(store);
    if (!isNodeType(type)) throw new Error(`A node type is written category:name, not "${type}".`);
    const scope = scopeOf(graph, parent);
    if (scope !== '/' && !isSubnetType(getNode(graph, scope)!.type)) throw new Error(`"${parent}" is not a subnet.`);
    const taken = new Set(getNodes(graph, scope).map(sibling => sibling.name));
    if (name !== undefined && !/^[^/.\s]+$/.test(name)) throw new Error(`A node name has no "/", "." or spaces: "${name}".`);
    if (name !== undefined && taken.has(name)) throw new Error(`There is already a node "${name}".`);
    if (props !== undefined && (props === null || typeof props !== 'object' || Array.isArray(props)))
      throw new Error('props is a JSON object: {"value": 3}.');
    const base = type.slice(type.indexOf(':') + 1);
    let made = name ?? base;
    for (let count = 2; taken.has(made); count += 1) made = `${base}${count}`;
    const created: Node = {
      name: made,
      type,
      ...(x !== undefined || y !== undefined ? { meta: { x: x ?? 0, y: y ?? 0 } } : {}),
      ...(props ? { props: Object.entries(props).map(([prop, value]) => ({ name: prop, value: structuredClone(value) })) } : {}),
    };
    store.update('/', current => insertNode(current, scope, created));
    return shown(joinPath([...parsePath(scope), made]));
  },
});

const remove = defineCommand({
  title: 'Remove a node and its connections',
  args: { node },
  run(store: GraphStore, args) {
    const graph = graphOf(store);
    const path = need(graph, args.node);
    const used = users(graph, path);
    if (used.length) throw new Error(`${args.node} is used by ${used.join(', ')}. Unset ${used.length > 1 ? 'them' : 'it'} first.`);
    store.update('/', current => removeNode(current, path));
  },
});

const rename = defineCommand({
  title: 'Rename a node',
  args: { node, to: arg.string() },
  run(store: GraphStore, args) {
    const graph = graphOf(store);
    const path = need(graph, args.node);
    if (!/^[^/.\s]+$/.test(args.to)) throw new Error(`A node name has no "/", "." or spaces: "${args.to}".`);
    if (getNodes(graph, getParentPath(path)).some(sibling => sibling.name === args.to))
      throw new Error(`There is already a node "${args.to}".`);
    store.update('/', current => renameNode(current, path, args.to));
  },
});

const move = defineCommand({
  title: 'Move a node on the canvas',
  args: { node, x: arg.number(), y: arg.number() },
  run(store: GraphStore, args) {
    const path = need(graphOf(store), args.node);
    store.update('/', graph => setPosition(graph, path, args.x, args.y) as Graph);
  },
});

const connect = defineCommand({
  title: 'Connect an output to an input',
  description: 'An input takes one wire, so the one it had is replaced, unless its type says it takes many.',
  args: {
    from: port,
    to: port,
    add: arg.boolean().optional().describe('Keep the wires the input has, for an input that takes many'),
  },
  run(store: GraphStore, { from, to, add }) {
    const graph = graphOf(store);
    const { scope, src, dst } = ends(graph, from, to);
    if (getEdges(graph, scope).some(edge => sameEnd(edge.src, src) && sameEnd(edge.dst, dst)))
      throw new Error(`${from} is already connected to ${to}.`);
    known(portsOf(graph, scope, src.node).outputs, src, 'output');
    // An input the graph has no definition of is taken to be single.
    const multi = known(portsOf(graph, scope, dst.node).inputs, dst, 'input')?.multi === true;
    const replaced = add || multi ? [] : getEdges(graph, scope).filter(edge => sameEnd(edge.dst, dst));
    store.update('/', current =>
      addEdge(replaced.reduce((next, edge) => removeEdge(next, scope, edge.src, edge.dst), current), scope, { src, dst }) as Graph
    );
  },
});

const disconnect = defineCommand({
  title: 'Remove a connection',
  args: { from: port, to: port },
  run(store: GraphStore, { from, to }) {
    const graph = graphOf(store);
    const { scope, src, dst } = ends(graph, from, to);
    if (!getEdges(graph, scope).some(edge => sameEnd(edge.src, src) && sameEnd(edge.dst, dst)))
      throw new Error(`${from} is not connected to ${to}.`);
    store.update('/', current => removeEdge(current, scope, src, dst) as Graph);
  },
});

const set = defineCommand({
  title: 'Set a property of a node',
  args: { node, prop: arg.string(), value: arg.json().describe('JSON, or text when it is not JSON') },
  run(store: GraphStore, args) {
    const graph = graphOf(store);
    const path = need(graph, args.node);
    const existing = getNode(graph, path)!.props?.find(prop => prop.name === args.prop);
    store.update('/', current => setProps(current, path, [{ ...existing, name: args.prop, value: structuredClone(args.value) }]) as Graph);
  },
});

const unset = defineCommand({
  title: 'Remove a property of a node',
  args: { node, prop: arg.string() },
  run(store: GraphStore, args) {
    const graph = graphOf(store);
    const path = need(graph, args.node);
    if (!getNode(graph, path)!.props?.some(prop => prop.name === args.prop))
      throw new Error(`${args.node} has no ${args.prop}.`);
    store.update('/', current => removeProp(current, path, args.prop) as Graph);
  },
});

const ls = defineCommand({
  title: 'List the nodes and connections of a graph',
  args: { in: arg.string().default('/').describe('The subnet to list').options(nodePaths) },
  run(store: GraphStore, args) {
    const graph = graphOf(store);
    const scope = scopeOf(graph, args.in);
    return [
      ...getNodes(graph, scope).map(({ name, type, props }) =>
        [name, type, ...(props ?? []).map(prop => `${prop.name}=${JSON.stringify(prop.value)}`)].join('  ')
      ),
      ...getEdges(graph, scope).map(({ src, dst }) => `${src.node}.${src.port} -> ${dst.node}.${dst.port}`),
    ].join('\n');
  },
});

const undo = defineCommand({
  title: 'Undo the last change',
  run(store: GraphStore) {
    if (!store.canUndo()) throw new Error('There is nothing to undo.');
    store.undo();
  },
});

const redo = defineCommand({
  title: 'Redo the change that was undone',
  run(store: GraphStore) {
    if (!store.canRedo()) throw new Error('There is nothing to redo.');
    store.redo();
  },
});

const save = defineCommand({
  title: 'Save the graph to storage',
  args: { ref: arg.string().default('main') },
  run: (store: GraphStore, { ref }) => store.save(ref),
});

const load = defineCommand({
  title: 'Load the graph from storage',
  args: { ref: arg.string().default('main') },
  async run(store: GraphStore, { ref }) {
    if (!(await store.load(ref))) throw new Error(`Nothing is saved as "${ref}".`);
  },
});

// Pass to `createCommands({ target: store, commands: graphCommands })`,
// alone or spread beside an app's own commands.
export const graphCommands = {
  'graph.add': add,
  'graph.remove': remove,
  'graph.rename': rename,
  'graph.move': move,
  'graph.connect': connect,
  'graph.disconnect': disconnect,
  'graph.set': set,
  'graph.unset': unset,
  'graph.ls': ls,
  'graph.undo': undo,
  'graph.redo': redo,
  'graph.save': save,
  'graph.load': load,
};
