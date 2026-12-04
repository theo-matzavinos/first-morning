import { randomSpot } from "./crew";
import { SIDE_ROOM_IDS, type RoomId } from "./deck";
import { pick, type RngSource } from "./rng";
import type { TaskKindSpec, TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

// The drill: the task framework's own test kind. Play never raises one; tests
// and the `?drill` dev lever (src/app/app.tsx) add it, so the framework can be
// proved and played before the real incident kinds exist. Anyone with a trade
// can work it, and when it runs out nothing happens beyond the escalation.
export const DRILL: TaskKindSpec = {
  name: "Drill",
  canWork: (member) => member.skill !== null,
  work: 15 * TICKS_PER_SECOND,
  clock: 60 * TICKS_PER_SECOND,
};

const DRILL_OPENS_AT = 10 * TICKS_PER_SECOND;

// A drill in a side room other than `avoid` (the watch's breach room, so a
// sealed breach never cuts it off), at a spot inside it, opening 10 s in.
export function drillSeed(source: RngSource, avoid: RoomId | null): TaskSeed {
  const rooms: RoomId[] = [];

  for (const roomId of SIDE_ROOM_IDS) {
    if (roomId !== avoid) {
      rooms.push(roomId);
    }
  }

  const roomId = pick(source, rooms);

  return {
    kind: "drill",
    roomId,
    ...randomSpot(source, roomId),
    opensAt: DRILL_OPENS_AT,
    subject: null,
  };
}
