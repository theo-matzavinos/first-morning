import { SKILLS, type SkillKind } from "../sim";

// The ship AI's decaying memory. Each generation turn its dying cells take half
// of what is left; the player chooses which half survives.

export type ArchiveRecordId = `manual:${SkillKind}` | "earth-culture";

// The records still held, in FULL_ARCHIVE order.
export type Archive = readonly ArchiveRecordId[];

export const FULL_ARCHIVE: Archive = Object.freeze([
  ...SKILLS.map((skill): ArchiveRecordId => `manual:${skill}`),
  "earth-culture",
]);

export function keepCount(archive: Archive): number {
  return Math.ceil(archive.length / 2);
}
