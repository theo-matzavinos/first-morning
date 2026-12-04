import {
  ARCHIVE_RECORDS,
  reachesStar,
  type ArchiveRecordId,
  type Restore,
  type Person,
  type Ship,
  type SkillKind,
} from "../sim";
import { hasModule } from "./refit";
import { JOURNEYMAN } from "./teaching";

// The ship AI's decaying memory. Each generation turn its dying cells take half
// of what is left; the player chooses which half survives. Records the ray
// corrupted (Ship.corrupted) aren't held: they wait outside the decay until a
// turn restores one and a historian splices it in the next watch
// (docs/adr/0008-corrupted-records-wait-outside-the-archive.md, docs/adr/0014).

export type { ArchiveRecordId, Restore };

// The records still held, in FULL_ARCHIVE order.
export type Archive = readonly ArchiveRecordId[];

export const FULL_ARCHIVE: Archive = ARCHIVE_RECORDS;

// What the ship holds as a run opens: every record the ray didn't corrupt.
// Built with the ship, so the two never overlap and together are all six.
export function openingArchive(ship: Ship): Archive {
  return FULL_ARCHIVE.filter((record) => !ship.corrupted.includes(record));
}

// Half of what is held, rounded up; a built archive vault keeps one more, never
// more than the archive holds.
export function keepCount(archive: Archive, bays: Ship["bays"]): number {
  const half = Math.ceil(archive.length / 2);

  if (hasModule(bays, "archive-vault")) {
    return Math.min(archive.length, half + 1);
  }

  return half;
}

// Why this can't be restored this turn, or null: only a corrupted record, or
// the navigation record while navigation is damaged, only while the archive
// room is online as the turn starts, one at a time, and never on the approach,
// which no watch follows to splice it. Pass the ship after turnStart, so a
// record spliced last watch has joined and frees the restore.
export function restoreRefusal(ship: Ship, record: Restore): string | null {
  const room = ship.roomCondition.archive;

  if (room.status === "offline") {
    return "the archive room is offline";
  }

  if (room.status === "repairing") {
    return "the archive room is still being repaired";
  }

  if (room.status === "awaiting-commission") {
    return "the archive room awaits commissioning";
  }

  const restoring = ship.restoring;

  if (restoring !== null && !restoring.spliced) {
    return `the ${restoreName(restoring.record)} awaits its splice`;
  }

  if (reachesStar(ship)) {
    return "no watch follows to splice it";
  }

  if (record === "navigation") {
    if (ship.systems.navigation.status !== "damaged") {
      return "navigation isn't damaged";
    }

    return null;
  }

  if (!ship.corrupted.includes(record)) {
    return `${record} isn't corrupted`;
  }

  return null;
}

// "navigation record", "Earth culture record", "history manual": a restore as
// a sentence names it.
export function restoreName(record: Restore): string {
  if (record === "navigation") {
    return "navigation record";
  }

  if (record === "earth-culture") {
    return "Earth culture record";
  }

  return `${record.slice("manual:".length)} manual`;
}

// Who brought a lost skill back by the turn's end: a woken sleeper still alive
// and a journeyman in it, a kept manual of it, both, or neither, when the only
// journeyman left was trained this turn by a sleeper who has since died.
export type SkillReturn = "sleeper" | "manual" | "both" | "trained";

export function skillReturn(
  skill: SkillKind,
  after: { crew: readonly Person[]; archive: Archive },
  woken: readonly Person[],
): SkillReturn {
  const wokenIds = new Set<string>();

  for (const person of woken) {
    wokenIds.add(person.id);
  }

  let hasWokenJourneyman = false;

  for (const person of after.crew) {
    const isWoken = wokenIds.has(person.id);
    const isJourneymanInSkill =
      person.skill !== null && person.skill.kind === skill && person.skill.level >= JOURNEYMAN;

    if (isWoken && isJourneymanInSkill) {
      hasWokenJourneyman = true;
    }
  }

  const hasManual = after.archive.includes(`manual:${skill}`);

  if (hasWokenJourneyman && hasManual) {
    return "both";
  }

  if (hasWokenJourneyman) {
    return "sleeper";
  }

  if (hasManual) {
    return "manual";
  }

  return "trained";
}
