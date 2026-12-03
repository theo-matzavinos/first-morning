import { ARCHIVE_RECORDS, type ArchiveRecordId } from "./archive-records";
import { clone } from "./clone";
import { eachRoom, type RoomId } from "./deck";
import { nextInt, toSeed, type RngSource } from "./rng";
import type { Ship } from "./ship";

// The ray: the cosmic-ray strike every run opens after. It takes an undamaged
// ship (createShip) and leaves it with a few crew awake, three rooms offline,
// part of the archive corrupted and the drive and navigation damaged. The cryo
// bank is untouched. Numbers are the P3 balance's (prototype-1 to 4), to tune
// by play.

export const RAY = Object.freeze({
  // The first rolled crew stay awake; the rest aren't aboard.
  awake: 5,
  offline: Object.freeze(["hydroponics", "medbay", "archive"] as const) satisfies readonly RoomId[],
  // Feedstock salvaged from the strike: two room repairs' worth.
  salvage: 40,
  corrupted: 3,
});

// The corrupted records come from their own stream, salted off the run seed,
// so they never move a crew, bank, watch or turn roll.
const CORRUPTION_SALT = 0x638d_37b1;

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

  return damaged;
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
