// A seeded PRNG (mulberry32) whose whole state is one uint32, so it can live in
// plain, cloneable state. Every random choice in the sim goes through it.

export type RngSource = { rng: number };

// Seeds come from game code, not players: any number maps onto a uint32
// (NaN and ±Infinity become 0, fractions truncate, larger values wrap).
export function toSeed(seed: number): number {
  return seed >>> 0;
}

export function nextFloat(source: RngSource): number {
  source.rng = (source.rng + 0x6d2b79f5) >>> 0;

  let mixed = source.rng;

  mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
}

// A whole number from min to max, both included.
export function nextInt(source: RngSource, min: number, max: number): number {
  return min + Math.floor(nextFloat(source) * (max - min + 1));
}

export function pick<T>(source: RngSource, items: readonly T[]): T {
  const item = items[Math.floor(nextFloat(source) * items.length)];

  if (item === undefined) {
    throw new Error("pick needs at least one item");
  }

  return item;
}
