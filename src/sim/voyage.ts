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

// The drive settings a generation turn chooses from once the drive works
// (docs/adr/0010): the distance a turn's twenty years cover at each, and the
// fuel the drive burns for it on top of the years' burn. Coasting is free and
// is all a turn can do until the repaired drive is commissioned. Distances
// are the P4 balance's (prototype-1): there, pushing from turn 3 reached the
// star on turn 6, cruising on turn 8, coasting on turn 10. Since live steps
// (docs/adr/0014) the earliest push is turn 4, arriving on turn 7. The push
// costs 900 since the P8 balance pass (docs/adr/0012); to tune by play.
export const BURNS = Object.freeze({
  coast: Object.freeze({ distance: COAST_DISTANCE, fuel: 0 }),
  cruise: Object.freeze({ distance: 6, fuel: 300 }),
  push: Object.freeze({ distance: 10, fuel: 900 }),
} as const);

export type Burn = keyof typeof BURNS;

export const BURN_KINDS: readonly Burn[] = Object.freeze(["coast", "cruise", "push"] as const);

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

// The generation turns still to pass before the star at this burn, the coming
// one and the coasting approach included: a short last leg is still one turn,
// and none are left at the star. For coast this is distance / 0.4, rounded up.
export function turnsToStar(distance: number, burn: Burn = "coast"): number {
  if (distance === 0) {
    return 0;
  }

  if (distance <= COAST_DISTANCE) {
    return 1;
  }

  return Math.ceil((distance - COAST_DISTANCE) / BURNS[burn].distance) + 1;
}

// This turn covers what is left: no watch follows it. The one arrival rule;
// a burn never changes it, since the approach always coasts.
export function reachesStar(ship: Ship): boolean {
  return ship.distance <= COAST_DISTANCE;
}

// The tenths this turn's years cover at this burn. The approach covers what is
// left, whatever the burn; any other turn stops at least 0.1 ly short of the
// star, so the turn that reaches it is always one reachesStar names as it
// starts (docs/adr/0010).
export function travel(ship: Ship, burn: Burn): number {
  if (reachesStar(ship)) {
    return ship.distance;
  }

  return Math.min(BURNS[burn].distance, ship.distance - 1);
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
