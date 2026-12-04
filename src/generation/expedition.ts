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
// stream; a corrupted record isn't lost, so a probe never finds one. Nothing
// comes back when no record came home or none is lost. Pure: the turn screen
// and passGeneration make the same call and get the same answer.
export function recoverRecord(ship: Ship, archive: Archive, seed: number): Recovery {
  if (!ship.recoveredRecord) {
    return { archive, recovered: null };
  }

  const lost: ArchiveRecordId[] = [];

  for (const record of FULL_ARCHIVE) {
    const isLost = !archive.includes(record) && !ship.corrupted.includes(record);

    if (isLost) {
      lost.push(record);
    }
  }

  if (lost.length === 0) {
    return { archive, recovered: null };
  }

  const recovered = pick(saltedSource(seed, RECOVERY_SALT), lost);

  return {
    archive: FULL_ARCHIVE.filter((record) => record === recovered || archive.includes(record)),
    recovered,
  };
}

export type TurnStart = Recovery & {
  // The record spliced in the last watch, joining the archive as the turn
  // starts, or null.
  restored: ArchiveRecordId | null;
  // The ship with it admitted: out of `corrupted`, its restore done.
  ship: Ship;
};

// The archive and ship a turn starts from: a probe's record (recoverRecord,
// from the incoming ship, so a record still being restored is never found),
// then the record a historian spliced last watch, both in archive order, so
// both count toward the turn's keep and can teach if kept. A restore still
// awaiting its splice stays as it is. The turn screen and passGeneration make
// the same call and read the restore list, its refusal and every check after
// it from the returned ship (docs/adr/0014).
export function turnStart(ship: Ship, archive: Archive, seed: number): TurnStart {
  const { archive: probed, recovered } = recoverRecord(ship, archive, seed);
  const restoring = ship.restoring;

  // A spliced nav record already brought navigation back in the watch and
  // ended its restore, so only a record is ever spliced here.
  if (restoring === null || !restoring.spliced || restoring.record === "navigation") {
    return { archive: probed, recovered, restored: null, ship };
  }

  const restored = restoring.record;

  return {
    archive: FULL_ARCHIVE.filter((record) => record === restored || probed.includes(record)),
    recovered,
    restored,
    ship: {
      ...ship,
      corrupted: ship.corrupted.filter((record) => record !== restored),
      restoring: null,
    },
  };
}
