import { SKILLS, type SkillKind } from "./ship";

// The ship AI's archive records: a manual for each skill and one cultural
// record. They live here, beside Ship, because the ship carries the ones the
// ray corrupted (Ship.corrupted); the generation turn owns which of the rest
// are still held (src/generation/archive.ts).

export type ArchiveRecordId = `manual:${SkillKind}` | "earth-culture";

// Archive order: the manuals in SKILLS order, then Earth culture. ship.ts
// imports only the type from here, so SKILLS is ready when this loads.
export const ARCHIVE_RECORDS: readonly ArchiveRecordId[] = Object.freeze([
  ...SKILLS.map((skill): ArchiveRecordId => `manual:${skill}`),
  "earth-culture",
]);
