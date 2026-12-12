// The documents' types, derived from the one table in src/js/contract.js (SHAPES), so the
// run-time check and the types the screens are checked against cannot drift apart. Read by
// tsc only (jsconfig.json); nothing here ships.
import type { SHAPES, CODES } from '../src/js/contract.js';

type Scalars = { str: string; num: number; bool: boolean; any: unknown };

/** A shape that allows null or a missing key. */
type Optional<S> = S extends `${string}?` ? true : S extends readonly ['?', unknown] ? true : S extends { readonly '?': true } ? true : false;

type Obj<S> = {
  -readonly [K in keyof S as K extends '?' ? never : Optional<S[K]> extends true ? K : never]?: FromShape<S[K]>;
} & {
  -readonly [K in keyof S as K extends '?' ? never : Optional<S[K]> extends true ? never : K]: FromShape<S[K]>;
};

/** The value a shape accepts (see `Shape` in contract.js). */
export type FromShape<S> = S extends `${infer B extends keyof Scalars}?`
  ? Scalars[B] | null
  : S extends keyof Scalars
    ? Scalars[S]
    : S extends readonly ['?', infer I]
      ? FromShape<I>[] | null
      : S extends readonly [infer I]
        ? FromShape<I>[]
        : S extends object
          ? Obj<S> | (S extends { readonly '?': true } ? null : never)
          : never;

/** One of orq's three documents, as the screens may read it. */
export type Doc<K extends keyof typeof SHAPES> = FromShape<(typeof SHAPES)[K]>;

/** A code of one of orq's code groups (CODES in contract.js). */
export type Code<G extends keyof typeof CODES> = (typeof CODES)[G][number];
