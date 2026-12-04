import { DECK } from "./deck";
import type { TaskKindSpec } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

// Splicing a record: the live step a historian does in the archive room to
// finish a restore a generation turn chose (docs/adr/0014). Spliced, the nav
// record brings navigation back at once; any other record is marked spliced,
// and the next turn admits it into the held archive as it starts. Without a
// clock it never holds End watch: one left undone waits for the following
// watch, from no work.
export const RECORD_SPLICE: TaskKindSpec = {
  name: "Splice",
  label: (task) => recordLabel(task.subject),
  canWork: (member) => member.skill?.kind === "history",
  work: 20 * TICKS_PER_SECOND,
  clock: null,
  seed(ship) {
    const restoring = ship.restoring;

    if (restoring === null || restoring.spliced) {
      return [];
    }

    const room = DECK.rooms.archive;

    return [
      {
        kind: "record-splice",
        roomId: "archive",
        x: room.x + room.width / 2,
        y: room.y + room.height / 2,
        opensAt: 0,
        subject: restoring.record,
      },
    ];
  },
  done(draft, task) {
    const restoring = draft.restoring;

    if (restoring === null || restoring.record !== task.subject) {
      return;
    }

    if (restoring.record === "navigation") {
      draft.systems.navigation = { status: "working" };
      draft.restoring = null;

      return;
    }

    restoring.spliced = true;
  },
};

// "nav record", "history manual", "Earth culture".
function recordLabel(subject: string | null): string {
  if (subject === "navigation") {
    return "nav record";
  }

  if (subject === "earth-culture") {
    return "Earth culture";
  }

  if (subject !== null && subject.startsWith("manual:")) {
    return `${subject.slice("manual:".length)} manual`;
  }

  return subject ?? "record";
}
