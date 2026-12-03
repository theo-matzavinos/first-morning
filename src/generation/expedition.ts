import {
  EXPEDITION_FUEL_COST,
  reachesStar,
  TARGET_KINDS,
  type Ship,
  type TargetKind,
} from "../sim";
import { nextFloat, pick, toSeed, type RngSource } from "../sim/rng";
import { FULL_ARCHIVE, type Archive, type ArchiveRecordId } from "./archive";

// Expeditions in the generation turn: which targets the ship can match course
// with this turn, and the archive record a derelict probe's EVA brought home.
// Each draws from its own stream salted off the turn seed, so passGeneration's
// deaths, births and teaching roll exactly as they would without them.

const OFFER_SALT = 0x24f58dec;
const RECOVERY_SALT = 0x4ab7c385;

function saltedSource(seed: number, salt: number): RngSource {
  return { rng: toSeed(seed ^ salt) };
}

// None a quarter of the time, one half the time, two distinct a quarter.
export function expeditionOffers(seed: number): readonly TargetKind[] {
  const source = saltedSource(seed, OFFER_SALT);
  const roll = nextFloat(source);

  if (roll < 0.25) {
    return [];
  }

  const first = pick(source, TARGET_KINDS);

  if (roll < 0.75) {
    return [first];
  }

  const second = pick(
    source,
    TARGET_KINDS.filter((target) => target !== first),
  );

  return [first, second];
}

// Why this target can't be chosen this turn, or null when it can. Exactly
// EXPEDITION_FUEL_COST is enough, and leaves none.
export function expeditionRefusal(ship: Ship, seed: number, target: TargetKind): string | null {
  // No watch follows the turn that reaches the star, so no target can be met.
  if (reachesStar(ship)) {
    return "the ship is turning to brake";
  }

  if (!expeditionOffers(seed).includes(target)) {
    return "not in range this turn";
  }

  if (ship.resources.fuel < EXPEDITION_FUEL_COST) {
    return `needs ${EXPEDITION_FUEL_COST} fuel`;
  }

  return null;
}

export type Recovery = {
  // The archive held this turn, the recovered record back in FULL_ARCHIVE order.
  archive: Archive;
  recovered: ArchiveRecordId | null;
};

// A probe's record is a copy of one the ship has lost, picked from its own
// stream. Nothing comes back when no record came home or none is lost. Pure:
// the turn screen and passGeneration make the same call and get the same answer.
export function recoverRecord(ship: Ship, archive: Archive, seed: number): Recovery {
  if (!ship.recoveredRecord) {
    return { archive, recovered: null };
  }

  const lost = FULL_ARCHIVE.filter((record) => !archive.includes(record));

  if (lost.length === 0) {
    return { archive, recovered: null };
  }

  const recovered = pick(saltedSource(seed, RECOVERY_SALT), lost);

  return {
    archive: FULL_ARCHIVE.filter((record) => record === recovered || archive.includes(record)),
    recovered,
  };
}
