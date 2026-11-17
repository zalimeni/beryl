import type { Json } from './database.types';

/**
 * The type a value has when it is made only of JSON values. A function,
 * a symbol, a bigint, or `unknown` anywhere in it gives `never`.
 */
export type JsonCompatible<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly unknown[]
    ? { readonly [I in keyof T]: JsonCompatible<T[I]> }
    : T extends (...args: never[]) => unknown
      ? never
      : T extends object
        ? { [K in keyof T]: JsonCompatible<T[K]> }
        : never;

/**
 * Pass plain data to a `json` or `jsonb` column or argument. TypeScript
 * interfaces have no index signature, so they are not assignable to the
 * generated `Json` type even when they hold only JSON values. This checks
 * the shape with `JsonCompatible` and changes the type only.
 */
export function toJson<T>(value: T & JsonCompatible<T>): Json {
  return value as Json;
}

/**
 * Pass SQL null to a function argument. The generated `Args` type each
 * argument without a default as not null, but the function receives null
 * when the request sends null. Use it only for an argument the function
 * reads as null on purpose. It changes the type only.
 */
export function nullableArg<T>(value: T | null): T {
  return value as T;
}
