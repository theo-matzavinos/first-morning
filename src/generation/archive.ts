import { SKILLS, type Ship, type SkillKind } from "../sim";
import { hasModule } from "./refit";

// The ship AI's decaying memory. Each generation turn its dying cells take half
// of what is left; the player chooses which half survives.

export type ArchiveRecordId = `manual:${SkillKind}` | "earth-culture";

// The records still held, in FULL_ARCHIVE order.
export type Archive = readonly ArchiveRecordId[];

export const FULL_ARCHIVE: Archive = Object.freeze([
  ...SKILLS.map((skill): ArchiveRecordId => `manual:${skill}`),
  "earth-culture",
]);

// Half of what is held, rounded up; a built archive vault keeps one more, never
// more than the archive holds.
export function keepCount(archive: Archive, bays: Ship["bays"]): number {
  const half = Math.ceil(archive.length / 2);

  if (hasModule(bays, "archive-vault")) {
    return Math.min(archive.length, half + 1);
  }

  return half;
}
