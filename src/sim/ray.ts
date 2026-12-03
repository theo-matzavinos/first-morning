import { ARCHIVE_RECORDS, type ArchiveRecordId } from "./archive-records";
import { clone } from "./clone";
import type { Sleeper, SleeperId } from "./cryo";
import { eachRoom, type RoomId } from "./deck";
import { nextInt, toSeed, type RngSource } from "./rng";
import type { Ship } from "./ship";

// The ray: the cosmic-ray strike every run opens after. It takes an undamaged
// ship (createShip) and leaves it with a few crew awake, three rooms offline,
// part of the archive corrupted, the drive and navigation damaged, and some
// cryo pods damaged (their sleepers and the embryos are untouched). Numbers
// are the P3 balance's (prototype-1 to 4) and, for the pods, P5's
// (prototype-1 to 3), to tune by play.

export const RAY = Object.freeze({
  // The first rolled crew stay awake; the rest aren't aboard.
  awake: 5,
  offline: Object.freeze(["hydroponics", "medbay", "archive"] as const) satisfies readonly RoomId[],
  // Feedstock salvaged from the strike: two room repairs' worth.
  salvage: 40,
  corrupted: 3,
  // Damaged pods, each of which can fail in a generation turn
  // (src/generation/pods.ts).
  damagedPods: 3,
});

// The corrupted records come from their own stream, salted off the run seed,
// so they never move a crew, bank, watch or turn roll.
const CORRUPTION_SALT = 0x638d_37b1;
// The damaged pods' own stream, the P5 prototypes' salt, so the figures they
// measured carry over.
const POD_DAMAGE_SALT = 0x92e4_b7f3;

export function afterTheRay(ship: Ship, seed: number): Ship {
  const damaged = clone(ship);
  const offline = new Set<RoomId>(RAY.offline);

  damaged.crew = damaged.crew.slice(0, RAY.awake);
  damaged.resources.feedstock = RAY.salvage;
  damaged.roomCondition = eachRoom((roomId) => {
    if (offline.has(roomId)) {
      return { status: "offline" };
    }

    return { status: "online" };
  });
  damaged.systems = { drive: { status: "damaged" }, navigation: { status: "damaged" } };
  damaged.corrupted = corruptRecords(seed);

  const damagedPods = pickDamagedPods(damaged.cryo.sleepers, seed);

  for (const sleeper of damaged.cryo.sleepers) {
    if (damagedPods.has(sleeper.id)) {
      sleeper.pod = "damaged";
    }
  }

  return damaged;
}

// RAY.damagedPods distinct sleepers' pods, drawn from the bank in pod order.
function pickDamagedPods(sleepers: readonly Sleeper[], seed: number): Set<SleeperId> {
  const source: RngSource = { rng: toSeed(seed ^ POD_DAMAGE_SALT) };
  const pool = sleepers.map((sleeper) => sleeper.id);
  const chosen = new Set<SleeperId>();

  for (let count = 0; count < RAY.damagedPods; count += 1) {
    const [id] = pool.splice(nextInt(source, 0, pool.length - 1), 1);

    if (id !== undefined) {
      chosen.add(id);
    }
  }

  return chosen;
}

// RAY.corrupted distinct records, in archive order.
function corruptRecords(seed: number): ArchiveRecordId[] {
  const source: RngSource = { rng: toSeed(seed ^ CORRUPTION_SALT) };
  const pool = [...ARCHIVE_RECORDS];
  const chosen = new Set<ArchiveRecordId>();

  for (let count = 0; count < RAY.corrupted; count += 1) {
    const [record] = pool.splice(nextInt(source, 0, pool.length - 1), 1);

    if (record !== undefined) {
      chosen.add(record);
    }
  }

  return ARCHIVE_RECORDS.filter((record) => chosen.has(record));
}
