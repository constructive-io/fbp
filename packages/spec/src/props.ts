/**
 * Typed props: declare a definition's props once with `defineProps`, and
 * `propsOf` returns a node's values with the type each declaration implies.
 */

import { paramValues } from './params';
import type { Node, PropDef, Ref } from './types';

export type PropSpec = Omit<PropDef, 'options'> & { options?: readonly string[] };

/** A prop list that remembers the literal names, types and options it was declared with. */
export type Props<D extends readonly PropSpec[] = readonly PropSpec[]> = PropDef[] & { readonly __declared?: D };

/** Declares a prop list, usable as `NodeDefinition.props` and read with `propsOf`. */
export const defineProps = <const D extends readonly PropSpec[]>(props: D): Props<D> =>
  props as readonly PropSpec[] as Props<D>;

interface Kinds {
  number: number;
  integer: number;
  string: string;
  boolean: boolean;
}

type ValueOf<P> = P extends { options: readonly (infer O)[] }
  ? O
  : P extends { type: infer T extends keyof Kinds }
    ? Kinds[T]
    : unknown;

type Name<P> = P extends { name: infer N extends string } ? N : never;
type Filled<P> = P extends { default: unknown } ? P : P extends { required: true } ? P : never;

/** The values of a prop list: a prop with a default or `required: true` is always present, the rest are optional. */
export type PropsOf<D extends readonly PropSpec[]> = string extends D[number]['name']
  ? Record<string, unknown>
  : { [P in D[number] as Name<Filled<P>>]: ValueOf<P> } & {
      [P in D[number] as Exclude<Name<P>, Name<Filled<P>>>]?: ValueOf<P>;
    };

/**
 * A node's values for a prop list: the stored prop, else the default. A
 * referenced value is passed through `resolve`; without it the reference
 * itself is returned, which the declared type does not describe.
 */
export function propsOf<D extends readonly PropSpec[]>(
  node: Pick<Node, 'props'>,
  props: Props<D>,
  resolve?: (ref: Ref) => unknown
): PropsOf<D> {
  return paramValues(node, props, resolve) as PropsOf<D>;
}
