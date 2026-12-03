import {
  ARCHIVE_RECORDS,
  type ArchiveRecordId,
  type Person,
  type Ship,
  type SkillKind,
} from "../sim";
import { hasModule } from "./refit";
import { JOURNEYMAN } from "./teaching";

// The ship AI's decaying memory. Each generation turn its dying cells take half
// of what is left; the player chooses which half survives. Records the ray
// corrupted (Ship.corrupted) aren't held: they wait outside the decay until a
// turn restores one (docs/adr/0008-corrupted-records-wait-outside-the-archive.md).

export type { ArchiveRecordId };

// The records still held, in FULL_ARCHIVE order.
export type Archive = readonly ArchiveRecordId[];

// What a turn can restore through the archive: a corrupted record, or the
// navigation record, which brings navigation back and never joins the held
// archive (docs/adr/0010).
export type Restore = ArchiveRecordId | "navigation";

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
// the navigation record while navigation is damaged, and only while the
// archive room works as the turn starts.
export function restoreRefusal(ship: Ship, record: Restore): string | null {
  const room = ship.roomCondition.archive;

  if (room.status === "offline") {
    return "the archive room is offline";
  }

  if (room.status === "repairing") {
    return "the archive room is still being repaired";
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

// The systems as the turn starts, with this turn's restore applied: restoring
// the navigation record brings navigation back at once, so the distance shows
// and the drive can be repaired in the same turn. Call it with a restore
// restoreRefusal accepts.
export function systemsForTurn(ship: Ship, restore: Restore | null): Ship["systems"] {
  if (restore !== "navigation") {
    return ship.systems;
  }

  return { ...ship.systems, navigation: { status: "working" } };
}

// The record a restore brings into the held archive: none for navigation.
export function restoredRecord(restore: Restore | null): ArchiveRecordId | null {
  if (restore === "navigation") {
    return null;
  }

  return restore;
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
