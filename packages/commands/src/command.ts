import type { ArgShape, ArgsOf } from './args';

// A command is a named, typed action. Its arguments are declared once with
// `arg`: the declaration types `run`, is what a caller's input is checked
// against, and is the command line's syntax, help and completion.
//
// `Target` is what the commands act on (a store, usually). `Services` is
// what the host gives them to reach the outside: an SDK client, files.

export type CommandContext<Services = unknown> = {
  // The full name the command was registered under.
  name: string;
  services: Services;
  // Aborted when whoever ran the command no longer wants the result.
  signal: AbortSignal;
  // Adds a line to what the command says. A returned string does the same.
  print(text: string): void;
};

// What a command gives back: nothing, or text to show. A command that does
// work outside the target is async and gives a promise of the same.
export type CommandOutput = string | void;
export type CommandResult = CommandOutput | Promise<CommandOutput>;

export type CommandDefinition<
  Shape extends ArgShape = ArgShape,
  Result extends CommandResult = CommandResult,
  Target = any,
  Services = any,
> = {
  title: string;
  description?: string;
  // In the order bare words are read on a command line.
  args?: Shape;
  // Hidden from help and completion.
  internal?: boolean;
  run(target: Target, args: ArgsOf<Shape>, context: CommandContext<Services>): Result;
};

// `any`: a registry holds commands of every shape.
export type AnyCommand<Target = any, Services = any> = CommandDefinition<any, any, Target, Services>;

export type RunOptions = {
  signal?: AbortSignal;
  // Gets each line a command prints as it is said, instead of at the end.
  print?: (text: string) => void;
};

export function defineCommand<
  const Shape extends ArgShape = {},
  Result extends CommandResult = CommandResult,
  Target = any,
  Services = any,
>(command: CommandDefinition<Shape, Result, Target, Services>): CommandDefinition<Shape, Result, Target, Services> {
  const entries = Object.entries(command.args ?? {});
  const letters = new Set<string>();
  entries.forEach(([name, { spec }], index) => {
    if (spec.alias) {
      if (letters.has(spec.alias)) throw new Error(`Alias -${spec.alias} is used twice (${name}).`);
      letters.add(spec.alias);
    }
    const later = entries.slice(index + 1);
    if (spec.type === 'array' && later.some(([, other]) => other.spec.type !== 'boolean'))
      throw new Error(`${name} is a list, so it is declared after every argument but flags.`);
  });
  return command;
}
