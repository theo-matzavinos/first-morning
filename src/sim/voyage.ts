import type { Ship } from "./ship";

// The voyage: the ship coasts toward the star, a generation turn at a time,
// each after a watch, until the turn that covers what is left; then the
// deceleration check at the star. Fuel is the master clock: what the ship
// still holds after the last turn decides whether it can brake.

// Distances are whole tenths of a light-year, so the turns' subtractions land
// exactly on 0. The star is 4.0 ly from a fresh ship.
export const VOYAGE_DISTANCE = 40;

// What one generation turn's twenty years cover coasting: 0.4 ly, 2% of light
// speed. Ten turns from a fresh ship.
export const COAST_DISTANCE = 4;

// The least fuel the ship must still hold after the last generation turn to
// land at the star: below it the ship slows, but not enough, and overshoots.
// Tuned for a ten-turn coast (P1 balance: prototype-1), to tune by play.
export const BRAKING_RESERVE = 800;

// How well the ship lands, by the fuel it holds at the star, best first. The
// multiplier scales the colony score.
export const LANDING_GRADES = Object.freeze([
  Object.freeze({ grade: "clean", fuel: 4_100, multiplier: 1 }),
  Object.freeze({ grade: "rough", fuel: 2_600, multiplier: 0.75 }),
  Object.freeze({ grade: "hard", fuel: BRAKING_RESERVE, multiplier: 0.5 }),
] as const);

type LandingTier = (typeof LANDING_GRADES)[number];

export type LandingGrade = LandingTier["grade"];

// Each grade with its own tier's multiplier, never another's.
type Landed<Tier> = Tier extends LandingTier
  ? { ending: "arrived"; grade: Tier["grade"]; multiplier: Tier["multiplier"] }
  : never;

export type Arrival = { ending: "overshot" } | Landed<LandingTier>;

// The generation turns still to pass before the star, the coming one included:
// a short last leg is still one turn.
export function turnsToStar(distance: number): number {
  return Math.ceil(distance / COAST_DISTANCE);
}

// This turn covers what is left: no watch follows it.
export function reachesStar(ship: Ship): boolean {
  return ship.distance <= COAST_DISTANCE;
}

// 32 is "3.2 ly".
export function formatDistance(distance: number): string {
  return `${(distance / 10).toFixed(1)} ly`;
}

// The best grade whose fuel the ship holds, at full precision: exactly a
// threshold reaches it, and below the reserve the ship overshoots.
export function decelerationCheck(ship: Ship): Arrival {
  for (const tier of LANDING_GRADES) {
    if (ship.resources.fuel >= tier.fuel) {
      const { fuel: _threshold, ...landing } = tier;

      return { ending: "arrived", ...landing };
    }
  }

  return { ending: "overshot" };
}
