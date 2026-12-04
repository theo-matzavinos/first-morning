import { BAY_IDS, type Bay, type BayId } from "./bays";
import { DECK, ROOM_IDS, type RoomId } from "./deck";
import type { TaskKindSpec, TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

// Commissioning: the live step that switches on a job the years finished
// (docs/adr/0014). A module, a room repair or the drive's repair that a
// generation turn built awaits commissioning; the next watch raises one of
// these for each, and once an engineer has worked it the job works at once.
// Without a clock it never holds End watch: one left undone waits for the
// following watch, from no work. A room's job clears once the room no longer
// awaits it: a breach that ran out there lost the repair (docs/adr/0015).
export const COMMISSION: TaskKindSpec = {
  name: "Commission",
  label: (task, watch) => commissionLabel(task.subject, watch.bays),
  canWork: (member) => member.skill?.kind === "engineering",
  work: 20 * TICKS_PER_SECOND,
  clock: null,
  cleared(watch, task) {
    const roomId = roomOf(task.subject);

    return roomId !== undefined && watch.roomCondition[roomId].status !== "awaiting-commission";
  },
  seed(ship) {
    const seeds: TaskSeed[] = [];

    for (const bayId of BAY_IDS) {
      if (ship.bays[bayId].status === "awaiting-commission") {
        seeds.push(commissionSeed(bayId, BAY_ROOMS[bayId]));
      }
    }

    for (const roomId of ROOM_IDS) {
      if (ship.roomCondition[roomId].status === "awaiting-commission") {
        seeds.push(commissionSeed(roomId, roomId));
      }
    }

    if (ship.systems.drive.status === "awaiting-commission") {
      seeds.push(commissionSeed(DRIVE, "reactor"));
    }

    return seeds;
  },
  done(draft, task) {
    const subject = task.subject;

    if (subject === DRIVE) {
      draft.systems.drive = { status: "working" };

      return;
    }

    const bayId = BAY_IDS.find((candidate) => candidate === subject);

    if (bayId !== undefined) {
      const bay = draft.bays[bayId];

      if (bay.status === "awaiting-commission") {
        draft.bays[bayId] = { status: "built", module: bay.module };
      }

      return;
    }

    const roomId = roomOf(subject);

    // The turn switched every room on (Ship.roomPower); a room that wasn't
    // online started the watch unpowered, so it powers up with its condition.
    // A room lost since then stays offline (cleared above clears it first).
    if (roomId !== undefined && draft.roomCondition[roomId].status === "awaiting-commission") {
      draft.roomCondition[roomId] = { status: "online" };
      draft.rooms[roomId].powered = true;
    }
  },
};

const DRIVE = "drive";

// The room a room job is about; undefined for a bay's or the drive's, whose
// work site (a room) is not what they commission.
function roomOf(subject: string | null): RoomId | undefined {
  return ROOM_IDS.find((candidate) => candidate === subject);
}

// Crew can't enter a bay, so a module is commissioned from the room north of it.
const BAY_ROOMS: Readonly<Record<BayId, RoomId>> = Object.freeze({
  "bay-1": "reactor",
  "bay-2": "medbay",
  "bay-3": "archive",
});

// At the room's centre, opening as the watch starts: fixed, so seeding draws
// nothing from the task stream.
function commissionSeed(subject: string, roomId: RoomId): TaskSeed {
  const room = DECK.rooms[roomId];

  return {
    kind: "commission",
    roomId,
    x: room.x + room.width / 2,
    y: room.y + room.height / 2,
    opensAt: 0,
    subject,
  };
}

// "air scrubber" for a bay (its module, there both while it awaits
// commissioning and once built), the room's id for a room, "drive".
function commissionLabel(subject: string | null, bays: Record<BayId, Bay>): string {
  const bayId = BAY_IDS.find((candidate) => candidate === subject);

  if (bayId === undefined) {
    return subject ?? "job";
  }

  const bay = bays[bayId];

  if (bay.status === "empty") {
    return bayId;
  }

  return bay.module.replaceAll("-", " ");
}
