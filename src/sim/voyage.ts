import type { Ship } from "./ship";

// The voyage: six generation turns of about twenty years, each after a watch,
// then the deceleration check at the star. Fuel is the master clock: what the
// ship still holds after the last turn decides whether it can brake.

export const VOYAGE_TURNS = 6;

// The fuel the ship must still hold after the last generation turn to brake at
// the star. A first guess, to tune by play (D5 balance: prototype-1).
export const BRAKING_RESERVE = 5_000;

export type Ending = "arrived" | "overshot";

// Exactly the reserve is enough.
export function decelerationCheck(ship: Ship): Ending {
  const canBrake = ship.resources.fuel >= BRAKING_RESERVE;

  if (canBrake) {
    return "arrived";
  }

  return "overshot";
}
