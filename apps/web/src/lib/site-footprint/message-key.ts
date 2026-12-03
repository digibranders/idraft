/** The catalog names keys in camelCase; the API names platforms and states in snake_case. */
export type CamelCase<S extends string> = S extends `${infer Head}_${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : S;

export function messageKey<S extends string>(value: S): CamelCase<S> {
  return value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()) as CamelCase<S>;
}
