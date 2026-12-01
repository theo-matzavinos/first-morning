// structuredClone exists in every supported browser and in Node 17+, but the
// ES2022 lib that tsconfig.sim.json typechecks against doesn't declare it.
declare function structuredClone<T>(value: T): T;

export function clone<T>(value: T): T {
  return structuredClone(value);
}
