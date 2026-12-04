import {
  BAY_IDS,
  DRIVE_WORK,
  MODULES,
  REPAIR_WORK,
  ROOM_IDS,
  type Bay,
  type BayId,
  type ModuleKind,
  type Person,
  type RoomCondition,
  type RoomId,
  type Ship,
  type SystemCondition,
} from "../sim";
import { JOURNEYMAN } from "./teaching";

// Refits: the crew's work in a generation turn, a module built into a bay or a
// room the ray left offline repaired. The player plans at most one new job a
// turn; it is charged when the turn passes and the crew build it, with every
// job under way, over the years, at a pace their engineers set. A finished job
// awaits commissioning, by an engineer in the next watch, before it works
// (docs/adr/0014). Numbers are first guesses, to tune by play.

const PROGRESS_PER_JOURNEYMAN = 0.5;
// A quarter, so every progress value is an exact binary fraction and a refit
// reaches 1 exactly.
const PROGRESS_PER_OTHER_ENGINEER = 0.25;

// The turn's one new job: a module into an empty bay, a repair of an offline
// room, or the drive's repair.
export type RefitPlan =
  | { bayId: BayId; module: ModuleKind }
  | { roomId: RoomId }
  | { system: "drive" };

// A room repair: its feedstock and the work it takes (a module's is 1).
export const REPAIR = Object.freeze({ feedstockCost: 20, work: REPAIR_WORK });

// The drive's repair, priced like a room's (P4 balance: prototype-1).
export const DRIVE_REPAIR = Object.freeze({ feedstockCost: 20, work: DRIVE_WORK });

// A job the crew worked on this turn: the work done by the turn's end (done
// at `work`) and how much of that this turn added (0: it waited or stalled).
export type RefitProgress = RefitPlan & {
  progress: number;
  work: number;
  gained: number;
};

// Everyone with engineering, split at the journeyman line.
export type Engineers = { journeymen: number; others: number };

export function countEngineers(crew: readonly Person[]): Engineers {
  const engineers: Engineers = { journeymen: 0, others: 0 };

  for (const person of crew) {
    if (person.skill === null || person.skill.kind !== "engineering") {
      continue;
    }

    if (person.skill.level >= JOURNEYMAN) {
      engineers.journeymen += 1;
    } else {
      engineers.others += 1;
    }
  }

  return engineers;
}

// How much of a refit the crew build in one turn; 0 means refits stall.
export function buildCapacity(crew: readonly Person[]): number {
  const engineers = countEngineers(crew);

  return (
    engineers.journeymen * PROGRESS_PER_JOURNEYMAN + engineers.others * PROGRESS_PER_OTHER_ENGINEER
  );
}

// A module finished in some bay: what the school and archive vault check.
export function hasModule(bays: Ship["bays"], module: ModuleKind): boolean {
  for (const bayId of BAY_IDS) {
    const bay = bays[bayId];

    if (bay.status === "built" && bay.module === module) {
      return true;
    }
  }

  return false;
}

// Why this module can't be planned this turn, or null. Checks only the module
// rules: each is built once, so one built, awaiting commissioning or under way
// rules it out, and the feedstock must cover it. Whether a bay is empty is
// refitRefusal's check.
export function moduleRefusal(ship: Ship, module: ModuleKind): string | null {
  for (const bayId of BAY_IDS) {
    const bay = ship.bays[bayId];

    if (bay.status === "built" && bay.module === module) {
      return "already built";
    }

    if (bay.status === "awaiting-commission" && bay.module === module) {
      return "awaits commissioning";
    }

    if (bay.status === "refitting" && bay.module === module) {
      return "already under way";
    }
  }

  const cost = MODULES[module].feedstockCost;

  if (ship.resources.feedstock < cost) {
    return `needs ${cost} feedstock`;
  }

  return null;
}

// Why this plan can't go ahead, or null: the screen offers only plans with
// none, and passGeneration refuses the rest.
export function refitRefusal(ship: Ship, plan: RefitPlan): string | null {
  if ("system" in plan) {
    // Only the drive is repaired as a job; navigation comes back through the
    // archive. Checked here, since buildRefits treats any system as the drive.
    const isDrive = plan.system === "drive";

    if (!isDrive) {
      return `${String(plan.system)} isn't repaired as a job`;
    }

    return driveRepairRefusal(ship);
  }

  if ("roomId" in plan) {
    return repairRefusal(ship, plan.roomId);
  }

  if (ship.bays[plan.bayId].status !== "empty") {
    return `${plan.bayId} isn't empty`;
  }

  return moduleRefusal(ship, plan.module);
}

// Why this room can't be repaired this turn, or null: only an offline room
// can be, once, and the feedstock must cover it.
export function repairRefusal(ship: Ship, roomId: RoomId): string | null {
  if (ship.roomCondition[roomId].status === "awaiting-commission") {
    return `the ${roomId} awaits commissioning`;
  }

  if (ship.roomCondition[roomId].status !== "offline") {
    return `the ${roomId} isn't offline`;
  }

  if (ship.resources.feedstock < REPAIR.feedstockCost) {
    return `needs ${REPAIR.feedstockCost} feedstock`;
  }

  return null;
}

// Why the drive can't be this turn's job, or null: only a damaged drive, once
// navigation works as the turn starts (a nav record spliced in a watch), and
// the feedstock must cover it.
export function driveRepairRefusal(ship: Ship): string | null {
  if (ship.systems.navigation.status !== "working") {
    return "needs navigation";
  }

  const drive = ship.systems.drive;

  if (drive.status === "repairing") {
    return "already under way";
  }

  if (drive.status === "awaiting-commission") {
    return "the drive awaits commissioning";
  }

  if (drive.status === "working") {
    return "the drive works";
  }

  if (ship.resources.feedstock < DRIVE_REPAIR.feedstockCost) {
    return `needs ${DRIVE_REPAIR.feedstockCost} feedstock`;
  }

  return null;
}

// The turn's work: charges a valid plan's feedstock and starts it at 0, then
// spends the capacity on every job under way, least work left first (ties:
// rooms in deck order, then the drive, then bays in bay order), each up to its
// work. With modules alone that is nearest done first. A job whose work is in
// awaits commissioning; one already waiting takes no capacity. Returns new
// bays, rooms, systems and feedstock; the ship is unchanged.
export function buildRefits(
  ship: Ship,
  plan: RefitPlan | null,
  capacity: number,
): {
  bays: Ship["bays"];
  roomCondition: Ship["roomCondition"];
  systems: Ship["systems"];
  feedstock: number;
  refits: RefitProgress[];
} {
  const bays = structuredClone(ship.bays);
  const roomCondition = structuredClone(ship.roomCondition);
  const systems = structuredClone(ship.systems);
  let feedstock = ship.resources.feedstock;

  if (plan !== null && "system" in plan) {
    feedstock -= DRIVE_REPAIR.feedstockCost;
    systems.drive = { status: "repairing", progress: 0 };
  } else if (plan !== null && "roomId" in plan) {
    feedstock -= REPAIR.feedstockCost;
    roomCondition[plan.roomId] = { status: "repairing", progress: 0 };
  } else if (plan !== null) {
    feedstock -= MODULES[plan.module].feedstockCost;
    bays[plan.bayId] = { status: "refitting", module: plan.module, progress: 0 };
  }

  const refits: RefitProgress[] = [];

  for (const roomId of ROOM_IDS) {
    const condition = roomCondition[roomId];

    if (condition.status === "repairing") {
      refits.push({ roomId, progress: condition.progress, work: REPAIR.work, gained: 0 });
    }
  }

  if (systems.drive.status === "repairing") {
    refits.push({
      system: "drive",
      progress: systems.drive.progress,
      work: DRIVE_REPAIR.work,
      gained: 0,
    });
  }

  for (const bayId of BAY_IDS) {
    const bay = bays[bayId];

    if (bay.status === "refitting") {
      refits.push({ bayId, module: bay.module, progress: bay.progress, work: 1, gained: 0 });
    }
  }

  // Array sort is stable, so equal work left keeps rooms, then the drive, then
  // bays, in order.
  const byWorkLeft = [...refits].sort((first, second) => workLeft(first) - workLeft(second));
  let left = capacity;

  for (const refit of byWorkLeft) {
    refit.gained = Math.min(left, workLeft(refit));
    refit.progress += refit.gained;
    left -= refit.gained;

    const isDone = refit.progress >= refit.work;

    if ("system" in refit) {
      let condition: SystemCondition = { status: "repairing", progress: refit.progress };

      if (isDone) {
        condition = { status: "awaiting-commission" };
      }

      systems.drive = condition;
    } else if ("roomId" in refit) {
      let condition: RoomCondition = { status: "repairing", progress: refit.progress };

      if (isDone) {
        condition = { status: "awaiting-commission" };
      }

      roomCondition[refit.roomId] = condition;
    } else {
      let bay: Bay = { status: "refitting", module: refit.module, progress: refit.progress };

      if (isDone) {
        bay = { status: "awaiting-commission", module: refit.module };
      }

      bays[refit.bayId] = bay;
    }
  }

  return { bays, roomCondition, systems, feedstock, refits };
}

function workLeft(refit: RefitProgress): number {
  return refit.work - refit.progress;
}
