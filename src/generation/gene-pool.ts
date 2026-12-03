import { GENE_POOL_MAX } from "../sim";

// The gene pool's rules: each birth moves it, and below a threshold natural
// births can die in childhood (docs/adr/0007). The risk is judged once, from
// the pool as the turn starts, so a turn's births change the next turn's odds,
// never their own. passGeneration and the turn screen share these. Numbers
// are the P6 balance's (prototype-1 to 3), to tune by play.

// Where a turn's births come from: every one thaws an embryo, or none does.
export type BirthSource = "embryos" | "natural";

export type GenePoolTier = "healthy" | "narrow" | "failing";

// What each birth moves the pool by: up for an embryo, down for a natural one.
export const GENE_POOL_STEP = 4;
// Below this the pool is narrow, and below the next failing.
export const GENE_POOL_NARROW = 40;
export const GENE_POOL_FAILING = 20;

// Natural births need this many survivors of the years: two parents.
export const NATURAL_PARENTS = 2;

// The chance a natural birth dies in childhood, by tier. Embryo births are
// always healthy.
const NARROW_CHILDHOOD_DEATH = 0.5;
const FAILING_CHILDHOOD_DEATH = 0.75;

export function genePoolTier(pool: number): GenePoolTier {
  if (pool < GENE_POOL_FAILING) {
    return "failing";
  }

  if (pool < GENE_POOL_NARROW) {
    return "narrow";
  }

  return "healthy";
}

// For each natural birth this turn, from the pool as the turn starts.
export function childhoodDeathOdds(pool: number): number {
  const tier = genePoolTier(pool);

  if (tier === "failing") {
    return FAILING_CHILDHOOD_DEATH;
  }

  if (tier === "narrow") {
    return NARROW_CHILDHOOD_DEATH;
  }

  return 0;
}

// The pool after `births` from one source, every birth counted whether the
// child lived or not, clamped to 0..GENE_POOL_MAX.
export function genePoolAfter(pool: number, source: BirthSource, births: number): number {
  let change = births * GENE_POOL_STEP;

  if (source === "natural") {
    change = -change;
  }

  return Math.max(0, Math.min(GENE_POOL_MAX, pool + change));
}

// How many natural births leave the pool at the narrow line or above for the
// next turn: 0 at or below it.
export function naturalBirthsKeepingHealthy(pool: number): number {
  return Math.max(0, Math.floor((pool - GENE_POOL_NARROW) / GENE_POOL_STEP));
}
