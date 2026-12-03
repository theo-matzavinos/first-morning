import { lifeSupportCapacity, reachesStar, type Person, type Ship, type SleeperId } from "../sim";
import type { BirthSource } from "./gene-pool";

// The generation turn's side of the cryo bank: which sleepers wake as the turn
// starts and how far births refill the crew. passGeneration and the turn
// screen's preview share these, so the preview shows the crew the years will
// see (docs/adr/0006).

// The refill target a turn starts with, every turn: the crew size the P2
// balance measured as steady play.
export const DEFAULT_CREW_TARGET = 10;

export function defaultCrewTarget(ship: Ship): number {
  return Math.min(DEFAULT_CREW_TARGET, lifeSupportCapacity(ship));
}

// Where a turn's births come from unless the player picks: embryos while the
// bank has any, natural births once it is empty (docs/adr/0007).
export function defaultBirthSource(ship: Ship): BirthSource {
  if (ship.cryo.embryos === 0) {
    return "natural";
  }

  return "embryos";
}

// Null when births can come from this source: embryo births need an embryo in
// the bank. On the approach no one is born, so any source is accepted there
// and does nothing.
export function birthSourceRefusal(ship: Ship, source: BirthSource): string | null {
  const isKnown = source === "embryos" || source === "natural";

  if (!isKnown) {
    return `${String(source)} is not a birth source`;
  }

  const isEmbryoless = source === "embryos" && ship.cryo.embryos === 0;

  if (isEmbryoless && !reachesStar(ship)) {
    return "the embryo bank is empty";
  }

  return null;
}

// Null when the sleepers can wake this turn: each names a sleeper still in the
// bank, none twice, and life support has a place for every one of them.
export function wakeRefusal(ship: Ship, wake: readonly SleeperId[]): string | null {
  const banked = new Set(ship.cryo.sleepers.map((sleeper) => sleeper.id));
  const seen = new Set<SleeperId>();

  // An indexed loop, so a hole in a sparse array is checked rather than skipped.
  for (let index = 0; index < wake.length; index += 1) {
    const id = wake[index];
    const isBanked = id !== undefined && banked.has(id);

    if (!isBanked) {
      return `${String(id)} is not in the cryo bank`;
    }

    if (seen.has(id)) {
      return `${id} is named twice`;
    }

    seen.add(id);
  }

  const places = lifeSupportCapacity(ship) - ship.crew.length;

  // Waking nobody is always allowed, even for a crew already past the limit.
  if (wake.length > 0 && wake.length > places) {
    return `life support has ${placesText(places)} free`;
  }

  return null;
}

// The ship as the turn starts: the chosen sleepers have left the bank and
// joined the crew with fresh crew ids, in bank order whatever order they were
// chosen in, so the choice alone decides ids and who faces which death roll.
export function wakeSleepers(ship: Ship, wake: readonly SleeperId[]): Ship {
  const reason = wakeRefusal(ship, wake);

  if (reason !== null) {
    throw new Error(`can't wake ${wake.join(", ")}: ${reason}`);
  }

  const chosen = new Set(wake);
  const crew: Person[] = [...ship.crew];
  const sleepers = [];
  let nextCrewNumber = ship.nextCrewNumber;

  for (const sleeper of ship.cryo.sleepers) {
    if (!chosen.has(sleeper.id)) {
      sleepers.push(sleeper);

      continue;
    }

    crew.push({
      id: `crew-${nextCrewNumber}`,
      name: sleeper.name,
      age: sleeper.age,
      skill: { ...sleeper.skill },
      // Woken from the bank: earthborn, and not yet taken into the ship's
      // doctrine (integration.ts).
      origin: "earthborn",
      integrated: false,
    });
    nextCrewNumber += 1;
  }

  return { ...ship, crew, nextCrewNumber, cryo: { ...ship.cryo, sleepers } };
}

// Null when births can refill toward the target: a whole number from 0 (no
// births) to life support capacity.
export function crewTargetRefusal(ship: Ship, target: number): string | null {
  const capacity = lifeSupportCapacity(ship);
  const isInRange = Number.isInteger(target) && target >= 0 && target <= capacity;

  if (!isInRange) {
    return `the crew target must be a whole number from 0 to ${capacity}`;
  }

  return null;
}

function placesText(places: number): string {
  if (places <= 0) {
    return "no place";
  }

  if (places === 1) {
    return "1 place";
  }

  return `${places} places`;
}
