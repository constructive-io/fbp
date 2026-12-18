import { arg, type ArgShape, checkArgs, type CommandInput, type InputOf } from './args';
import {
  type AnyCommand,
  type CommandDefinition,
  type CommandResult,
  defineCommand,
  type RunOptions,
} from './command';
import { complete, type Completions, describeCommand, findCommand, runLine, usage } from './line';

const NAME = /^[a-z][a-zA-Z0-9-]*(\.[a-z][a-zA-Z0-9-]*)*$/;

export type CommandsOptions<Target, Services> = {
  // What every command gets as its first argument.
  target: Target;
  // The commands by full name: { 'graph.add': add }.
  commands: { readonly [name: string]: AnyCommand<Target, Services> };
  // What `context.services` is.
  services?: Services;
};

// One set of commands over one target. Buttons, keys, an agent and the
// command line all go through `run`, so there is one path to test.
export interface Commands<Target = unknown, Services = unknown> {
  readonly target: Target;
  readonly services: Services;
  // Every command by its full name, `help` included.
  readonly commands: ReadonlyMap<string, AnyCommand>;
  // By definition: the arguments and the result are typed.
  run<Shape extends ArgShape, Result extends CommandResult>(
    command: CommandDefinition<Shape, Result, Target, Services>,
    args?: InputOf<Shape>,
    options?: RunOptions
  ): Result;
  // By name: checked when it runs.
  run(command: string, args?: CommandInput, options?: RunOptions): CommandResult;
  // Runs text: `add math:add sum; connect price.value sum.a`.
  runLine(text: string, options?: RunOptions): Promise<string>;
  // What could be typed at the end of `text`.
  complete(text: string): Completions;
}

const never = new AbortController().signal;

export function createCommands<Target, Services = {}>(
  options: CommandsOptions<Target, Services>
): Commands<Target, Services> {
  const { target } = options;
  const services = (options.services ?? {}) as Services;
  const commands = new Map<string, AnyCommand>();
  const names = new Map<AnyCommand, string>();

  const visible = () => [...commands].filter(([, command]) => !command.internal);
  const help = defineCommand({
    title: 'List the commands, or explain one',
    args: {
      command: arg
        .string()
        .optional()
        .options(() => visible().map(([name]) => name)),
    },
    run(_target, { command }) {
      if (!command) return visible().map(([name, definition]) => `${usage(name, definition)}  ${definition.title}`).join('\n');
      const name = findCommand(commands, command);
      const definition = commands.get(name)!;
      if (definition.internal) throw new Error(`There is no command "${command}".`);
      return describeCommand(name, definition);
    },
  });

  for (const [name, command] of Object.entries({ ...options.commands, help: options.commands.help ?? help })) {
    if (!NAME.test(name))
      throw new Error(`"${name}" is not a command name: use letters, digits and dashes, with dots between parts.`);
    commands.set(name, command);
    if (!names.has(command)) names.set(command, name);
  }

  const self: Commands<Target, Services> = {
    target,
    services,
    commands,
    run(command: string | AnyCommand, input: CommandInput = {}, runOptions: RunOptions = {}): never {
      const name = typeof command === 'string' ? command : names.get(command);
      const definition = name ? commands.get(name) : undefined;
      if (!name || !definition)
        throw new Error(
          typeof command === 'string'
            ? `There is no command "${command}".`
            : `"${command.title}" is not registered: pass it to createCommands.`
        );
      const args = checkArgs(name, definition.args ?? {}, input);
      const printed: string[] = [];
      const said = (output: string | void) => [...printed, ...(output ? [output] : [])].join('\n') || undefined;
      const result = definition.run(target, args, {
        name,
        services,
        signal: runOptions.signal ?? never,
        print(text) {
          if (runOptions.print) runOptions.print(text);
          else printed.push(text);
        },
      });
      // The overloads give callers the type; here it is one of the two.
      return (result instanceof Promise ? result.then(said) : said(result)) as never;
    },
    runLine: (text, runOptions) => runLine(self, text, runOptions),
    complete: text => complete(self, text),
  };
  return self;
}
