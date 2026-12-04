import { DECK } from "./deck";
import type { TaskKindSpec, TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

// Splicing a pod: the live step that makes a pod repaired in a generation turn
// sound (docs/adr/0014). Until then it awaits its splice and can still fail in
// a turn. The next watch raises one for each such pod still holding its
// sleeper, worked by an engineer from the medbay, nearest the cryo vault, which
// crew can't enter. Without a clock it never holds End watch.
export const POD_SPLICE: TaskKindSpec = {
  name: "Splice",
  // "pod 2"; the sleeper's id says which pod even once they have left the bank.
  label: (task) => `pod ${(task.subject ?? "").slice("sleeper-".length)}`,
  canWork: (member) => member.skill?.kind === "engineering",
  work: 15 * TICKS_PER_SECOND,
  clock: null,
  seed(ship) {
    const room = DECK.rooms.medbay;
    const seeds: TaskSeed[] = [];

    for (const sleeper of ship.cryo.sleepers) {
      if (sleeper.pod !== "awaiting-splice") {
        continue;
      }

      seeds.push({
        kind: "pod-splice",
        roomId: "medbay",
        x: room.x + room.width / 2,
        y: room.y + room.height / 2,
        opensAt: 0,
        subject: sleeper.id,
      });
    }

    return seeds;
  },
  // A sleeper no longer in the bank leaves nothing to splice.
  done(draft, task) {
    const sleeper = draft.cryo.sleepers.find((candidate) => candidate.id === task.subject);

    if (sleeper !== undefined) {
      sleeper.pod = "sound";
    }
  },
};
