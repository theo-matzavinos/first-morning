import { SKILLS, type SkillKind } from "./ship";

// The ship AI's archive records: a manual for each skill and one cultural
// record. They live here, beside Ship, because the ship carries the ones the
// ray corrupted (Ship.corrupted); the generation turn owns which of the rest
// are still held (src/generation/archive.ts).

export type ArchiveRecordId = `manual:${SkillKind}` | "earth-culture";

// What a generation turn can restore through the archive: a corrupted record,
// or the navigation record, which brings navigation back and never joins the
// held archive (docs/adr/0010).
export type Restore = ArchiveRecordId | "navigation";

// A restore chosen in a generation turn, waiting for a historian to splice it
// in the next watch (docs/adr/0014). A record splice sets `spliced`, and the
// next turn admits the record into the held archive as it starts; a navigation
// splice brings navigation back at once and clears the restore instead, so
// `spliced` is only ever true for a record. The record stays in
// Ship.corrupted until the turn admits it.
export type Restoring = { record: Restore; spliced: boolean };

// Archive order: the manuals in SKILLS order, then Earth culture. ship.ts
// imports only the type from here, so SKILLS is ready when this loads.
export const ARCHIVE_RECORDS: readonly ArchiveRecordId[] = Object.freeze([
  ...SKILLS.map((skill): ArchiveRecordId => `manual:${skill}`),
  "earth-culture",
]);
