import { DECK, doorsOf, ROOM_IDS, SIDE_ROOM_IDS } from "./deck";
import { nextFloat, nextInt, pick, type RngSource } from "./rng";
import { isOnline } from "./rooms";
import type { Ship } from "./ship";
import type { Task, TaskKindSpec, TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";
import type { Watch } from "./watch";

// A hull breach (docs/adr/0015): an incident the hull's damage seeds. The
// hole (Watch.breach) vents its room from the incident's opening until a drone
// patches it; sealing the room's doors keeps the deck's air but closes
// nothing. A patch before the clock runs out clears the incident and saves the
// room. Run out, the room is lost: offline and unpowered for the rest of the
// watch and until a generation turn repairs it. The hole keeps venting until
// patched, but no longer holds End watch.
export const BREACH: TaskKindSpec = {
  name: "Breach",
  // Only a drone patches a hull breach (drones.ts); nobody can be sent to it.
  canWork: () => false,
  work: Infinity,
  clock: 90 * TICKS_PER_SECOND,
  // A watch nothing else gave an incident gets a breach whatever the odds.
  fallback: (ship, source) => rollBreach(ship, source, { force: true }),
  // A patch lands in the drone pass, before this tick's task pass.
  cleared: (watch) => watch.breach?.patched === true,
  escalate(draft, task) {
    draft.roomCondition[task.roomId] = { status: "offline" };
    draft.rooms[task.roomId].powered = false;
  },
};

// The chance a watch's hull breaches: 1 in 5, and 1 in 10 more for each room
// that isn't online (offline, repairing or awaiting commissioning).
const BASE_CHANCE = 1 / 5;
const CHANCE_PER_DAMAGED_ROOM = 1 / 10;
const OPENS_EARLIEST = 30 * TICKS_PER_SECOND;
const OPENS_LATEST = 90 * TICKS_PER_SECOND;

// From the task stream: the chance draw, then on a hit (or `force`, for tests
// and the fallback) a side room that is online or awaiting commissioning, and
// the opening time. A breach run out in a room awaiting commissioning loses the
// repair the turn paid for. An expedition watch never breaches and draws
// nothing; with no such side room nothing is placed, so a repair still under
// way is never lost to one.
export function rollBreach(
  ship: Ship,
  source: RngSource,
  { force = false }: { force?: boolean } = {},
): TaskSeed | null {
  if (ship.expedition !== null) {
    return null;
  }

  let damagedRooms = 0;

  for (const roomId of ROOM_IDS) {
    if (!isOnline(ship.roomCondition[roomId])) {
      damagedRooms += 1;
    }
  }

  const hits = nextFloat(source) < BASE_CHANCE + damagedRooms * CHANCE_PER_DAMAGED_ROOM;

  if (!hits && !force) {
    return null;
  }

  const targets = SIDE_ROOM_IDS.filter((roomId) => {
    const status = ship.roomCondition[roomId].status;

    return status === "online" || status === "awaiting-commission";
  });

  if (targets.length === 0) {
    return null;
  }

  const roomId = pick(source, targets);
  const room = DECK.rooms[roomId];

  return {
    kind: "breach",
    roomId,
    x: room.x + room.width / 2,
    y: room.y + room.height / 2,
    opensAt: nextInt(source, OPENS_EARLIEST, OPENS_LATEST),
    subject: null,
  };
}

// "none": a watch without a breach.
export type BreachStatus = "none" | "pending" | "venting" | "sealed" | "patched";

// The breach's incident; throws for a watch without a breach.
export function breachTask(watch: Watch): Task {
  const task = watch.tasks.find((candidate) => candidate.id === watch.breach?.taskId);

  if (task === undefined) {
    throw new Error("a watch without a breach has no breach incident");
  }

  return task;
}

// Opened and not yet patched: the room vents to space, sealed or not, whether
// or not its incident has run out.
export function isBreachActive(watch: Watch): boolean {
  if (watch.breach === null) {
    return false;
  }

  return !watch.breach.patched && watch.tick >= breachTask(watch).opensAt;
}

// Sealed is derived from the doors, never stored, so reopening one makes the
// breach vent into the deck again.
export function breachStatus(watch: Watch): BreachStatus {
  const breach = watch.breach;

  if (breach === null) {
    return "none";
  }

  if (watch.tick < breachTask(watch).opensAt) {
    return "pending";
  }

  if (breach.patched) {
    return "patched";
  }

  for (const door of doorsOf(breach.roomId)) {
    if (watch.doors[door.id].open) {
      return "venting";
    }
  }

  return "sealed";
}
