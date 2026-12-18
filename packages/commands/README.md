# @fbp/commands

A typed command pattern for fbp, with a command line. A command is declared once; that declaration types its `run`, checks what a caller passes, and is the syntax, help and Tab completion when the command is typed as text. Buttons, keys, an agent and the command line all go through the same `run`.

It ships the commands that edit an fbp graph in an [`@fbp/state`](../state) store, and an app adds its own beside them.

```ts
import { createCommands, graphCommands } from '@fbp/commands';
import { createStorage, graphHasher } from '@fbp/spec';
import { createStore } from '@fbp/state';
import { memoryBackend } from '@fbp/tree';

const store = createStore(
  { nodes: [], edges: [] },
  { hasher: graphHasher, storage: createStorage(memoryBackend()) }
);
const commands = createCommands({ target: store, commands: graphCommands });

await commands.runLine(`
  add const:number price --props '{"value": 3}'
  add const:number tax --props '{"value": 0.2}'
  add math:add sum
  connect price.value sum.a; connect tax.value sum.b
  set price value 4
`);

commands.run('graph.move', { node: 'sum', x: 240, y: 80 }); // the same command, as data
commands.run('graph.undo');
await commands.runLine('ls'); // what the commands said, as text
```

## The graph commands

| Command | Arguments | Does |
| --- | --- | --- |
| `graph.add` | `type`, `name?`, `--in`, `--x`, `--y`, `--props` | Adds a node; the name is made from the type when left out. Says the node's path |
| `graph.remove` | `node` | Removes a node and its connections. Refused while another node's property refers to it |
| `graph.rename` | `node`, `to` | Renames a node and keeps its connections |
| `graph.move` | `node`, `x`, `y` | Sets its position on the canvas |
| `graph.connect` | `from`, `to`, `--add` | Connects `node.port` to `node.port` in the same graph. The wire an input had is replaced, unless its definition says it takes many or `--add` is given |
| `graph.disconnect` | `from`, `to` | Removes that connection |
| `graph.set` | `node`, `prop`, `value` | Sets a property; the value is JSON, or text when it is not JSON |
| `graph.unset` | `node`, `prop` | Removes a property |
| `graph.ls` | `--in` | Lists the nodes and connections |
| `graph.undo`, `graph.redo` | | |
| `graph.save`, `graph.load` | `ref?` | Writes to or reads from the store's storage; `save` says the hash |
| `help` | `command?` | Lists the commands, or explains one |

A node is its path, with or without the leading `/`: `sum`, `pricing/sum` for a node inside a subnet. Each command is one `store.update`, so one undo step undoes it. A command that cannot run throws an `Error` that says why in the user's terms: `There is no node "total".`

## Your own commands

```ts
import { arg, type CommandContext, createCommands, defineCommand, graphCommands, type GraphStore } from '@fbp/commands';

type Services = { sdk: { publish(graph: object, signal: AbortSignal): Promise<{ id: string }> } };

const publish = defineCommand({
  title: 'Publish the flow',
  args: { draft: arg.boolean().optional().alias('d') },
  async run(store: GraphStore, { draft }, { services, signal, print }: CommandContext<Services>) {
    print(draft ? 'saving a draft' : 'publishing');
    const { id } = await services.sdk.publish(store.get()!, signal);
    return id;
  },
});

const commands = createCommands({
  target: store,
  commands: { ...graphCommands, 'pricing.publish': publish },
  services: { sdk },
});

await commands.run(publish, { draft: true }); // typed: Promise<string | void>
await commands.runLine('add math:add total; publish -d');
```

- The **target** is what every command gets first. It is a graph store here; it can be anything, so the same pattern drives a workspace layout or an app's own state.
- **Services** are how a command reaches the outside (the Constructive SDK, files). The host passes them in, so a command is tested with a fake.
- An async command checks `signal.aborted` after each `await`.

### Arguments

| Builder | `run` gets | On a command line |
| --- | --- | --- |
| `arg.string()` | `string` | a word, or `"two words"` |
| `arg.number()` | `number` | `2`, `-0.5`; anything else is refused |
| `arg.boolean()` | `boolean` | `--pin`, `--no-pin`, `--pin=false`; never bare |
| `arg.enum(['a', 'b'])` | `'a' \| 'b'` | one of the words |
| `arg.array(arg.string())` | `readonly string[]` | every bare word that is left; declare it last |
| `arg.json<T>()` | `T` (any JSON) | JSON, or text when it is not JSON |

Each can be followed by `.optional()`, `.default(value)`, `.describe('...')`, `.alias('d')` and `.options(target => [...])` (what Tab offers).

## The command line

```
script    := statement ((";" | NEWLINE) statement)*
statement := json-command | word*
word      := bare | 'single' | "double"
comment   := "#" at the start of a word, to the end of the line
```

- A command is its full name, or its last part when only one command ends that way: `add` for `graph.add`.
- Bare words are the arguments in the order declared. Every argument also has a flag: `--x 120`, `--x=120`, `-d` with an alias. Camel-case names are also read as `--kebab-case`. `--` ends the flags.
- Commands run in order; each waits for the one before it, and the line stops at the first that fails with a `CommandLineError` (`message`, `span` into the text, `output` of the commands before it).
- `{"name": "graph.set", "args": {"node": "price", "prop": "value", "value": 4}}` runs a command written as JSON. This is the form to store or send.
- `|`, `||`, `&&` and `&` are refused, not ignored.

`commands.complete(text)` gives what could be typed at the end of the text. `parseScript(text)` gives the statements and words with their positions, for highlighting. `usage` and `describeCommand` give the help text.

The grammar is one small hand-written parser shared by every command, on purpose: an app adds commands, not a language of its own, so every app's commands read the same way and get help and completion for free.
