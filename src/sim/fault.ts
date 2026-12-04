import { randomSpot } from "./crew";
import { SIDE_ROOM_IDS, type RoomId } from "./deck";
import { nextFloat, nextInt, pick, type RngSource } from "./rng";
import { isOnline, isWorking } from "./rooms";
import type { Ship } from "./ship";
import type { SeedContext, TaskKindSpec, TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";
import type { Watch } from "./watch";

// A system fault (docs/adr/0016): a damaged drive or navigation sparks, or a
// room's power trips. While it is open its room is tripped: unpowered whatever
// its switch says, and the switch refuses. An engineer's work clears it; left
// until its clock runs out, the room shorts: its air is blown out at once, and
// it stays unpowered and venting to space for the rest of the watch. Its
// effects are read from the task's state (isRoomTripped, isRoomShorted), so a
// fault adds no state of its own and nothing of it crosses End watch. Numbers
// are first guesses, for W6 to tune.

// What sparked: the subject of a fault task. A power trip has none.
type FaultCause = "drive" | "navigation";

const DRIVE_CHANCE = 1 / 2;
const NAVIGATION_CHANCE = 1 / 2;
const POWER_TRIP_CHANCE = 1 / 3;
const OPENS_EARLIEST = 20 * TICKS_PER_SECOND;
const OPENS_LATEST = 120 * TICKS_PER_SECOND;

export const FAULT: TaskKindSpec = {
  name: "Fault",
  label(task) {
    if (task.subject === "drive") {
      return "drive sparks";
    }

    if (task.subject === "navigation") {
      return "navigation sparks";
    }

    return "power trip";
  },
  canWork: (member) => member.skill?.kind === "engineering",
  work: 20 * TICKS_PER_SECOND,
  clock: 45 * TICKS_PER_SECOND,
  seed: seedFaults,
  // A watch with no breach either gets a power trip (docs/adr/0015).
  fallback: forcedTrip,
  escalate(draft, task) {
    draft.rooms[task.roomId].air = 0;
  },
};

// Each roll is drawn whether or not it can be placed: a damaged drive's, then a
// damaged navigation's, then the power trip's, which every watch rolls. A hit
// takes a room that is online, switched on, not this watch's breach (airless
// once it opens, so nobody could work it) and not already faulted this watch:
// the reactor for the drive, any of them otherwise. With none left it places
// nothing.
function seedFaults(ship: Ship, source: RngSource, context: SeedContext): TaskSeed[] {
  const faults: TaskSeed[] = [];
  const eligible = trippableRooms(ship, context);

  function place(roomId: RoomId, cause: FaultCause | null): void {
    eligible.splice(eligible.indexOf(roomId), 1);
    faults.push(faultSeed(source, roomId, cause));
  }

  if (!isWorking(ship.systems.drive)) {
    const sparks = nextFloat(source) < DRIVE_CHANCE;

    if (sparks && eligible.includes("reactor")) {
      place("reactor", "drive");
    }
  }

  if (!isWorking(ship.systems.navigation)) {
    const sparks = nextFloat(source) < NAVIGATION_CHANCE;

    if (sparks && eligible.length > 0) {
      place(pick(source, eligible), "navigation");
    }
  }

  const trips = nextFloat(source) < POWER_TRIP_CHANCE;

  if (trips && eligible.length > 0) {
    place(pick(source, eligible), null);
  }

  return faults;
}

// A power trip placed without its chance, for a watch nothing else gave an
// incident (startWatch, docs/adr/0015): in a room a trip could take, or null
// with none, drawing nothing then.
export function forcedTrip(ship: Ship, source: RngSource, context: SeedContext): TaskSeed | null {
  const eligible = trippableRooms(ship, context);

  if (eligible.length === 0) {
    return null;
  }

  return faultSeed(source, pick(source, eligible), null);
}

// Side rooms that are online, switched on and not this watch's breach.
function trippableRooms(ship: Ship, { breachRoom }: SeedContext): RoomId[] {
  return SIDE_ROOM_IDS.filter((roomId) => {
    const isLive = isOnline(ship.roomCondition[roomId]) && ship.roomPower[roomId];

    return isLive && roomId !== breachRoom;
  });
}

function faultSeed(source: RngSource, roomId: RoomId, cause: FaultCause | null): TaskSeed {
  return {
    kind: "fault",
    roomId,
    ...randomSpot(source, roomId),
    opensAt: nextInt(source, OPENS_EARLIEST, OPENS_LATEST),
    subject: cause,
  };
}

// A fault in the room is open or has shorted it: the room is unpowered and its
// switch refuses.
export function isRoomTripped(watch: Watch, roomId: RoomId): boolean {
  for (const task of watch.tasks) {
    const isLive = task.state === "open" || task.state === "escalated";

    if (task.kind === "fault" && task.roomId === roomId && isLive) {
      return true;
    }
  }

  return false;
}

// A fault in the room ran out: it vents to space for the rest of the watch.
export function isRoomShorted(watch: Watch, roomId: RoomId): boolean {
  for (const task of watch.tasks) {
    if (task.kind === "fault" && task.roomId === roomId && task.state === "escalated") {
      return true;
    }
  }

  return false;
}
