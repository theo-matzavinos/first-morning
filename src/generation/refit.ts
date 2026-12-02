import {
  BAY_IDS,
  MODULES,
  type Bay,
  type BayId,
  type ModuleKind,
  type Person,
  type Ship,
} from "../sim";
import { JOURNEYMAN } from "./teaching";

// Refits: building a module into a bay. The player plans one in a generation
// turn; it is charged when the turn passes and the crew build it over the
// years, at a pace their engineers set. Numbers are first guesses, to tune by
// play.

const PROGRESS_PER_JOURNEYMAN = 0.5;
// A quarter, so every progress value is an exact binary fraction and a refit
// reaches 1 exactly.
const PROGRESS_PER_OTHER_ENGINEER = 0.25;

export type RefitPlan = { bayId: BayId; module: ModuleKind };

// A bay the crew worked on this turn: its progress at the turn's end (1 is
// built) and how much of that this turn added (0: it waited or stalled).
export type RefitProgress = RefitPlan & { progress: number; gained: number };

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
// rules: each is built once, so one built or under way rules it out, and the
// feedstock must cover it. Whether a bay is empty is refitRefusal's check.
export function moduleRefusal(ship: Ship, module: ModuleKind): string | null {
  for (const bayId of BAY_IDS) {
    const bay = ship.bays[bayId];

    if (bay.status === "built" && bay.module === module) {
      return "already built";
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
  if (ship.bays[plan.bayId].status !== "empty") {
    return `${plan.bayId} isn't empty`;
  }

  return moduleRefusal(ship, plan.module);
}

// The turn's refits: charges a valid plan's feedstock, starts it at 0, then
// spends the capacity on the bays being built, nearest done first (ties in bay
// order), each up to 1. Returns new bays and feedstock; the ship is unchanged.
export function buildRefits(
  ship: Ship,
  plan: RefitPlan | null,
  capacity: number,
): { bays: Ship["bays"]; feedstock: number; refits: RefitProgress[] } {
  const bays = structuredClone(ship.bays);
  let feedstock = ship.resources.feedstock;

  if (plan !== null) {
    feedstock -= MODULES[plan.module].feedstockCost;
    bays[plan.bayId] = { status: "refitting", module: plan.module, progress: 0 };
  }

  const refits: RefitProgress[] = [];

  for (const bayId of BAY_IDS) {
    const bay = bays[bayId];

    if (bay.status === "refitting") {
      refits.push({ bayId, module: bay.module, progress: bay.progress, gained: 0 });
    }
  }

  // Array sort is stable, so equal progress keeps bay order.
  const byProgress = [...refits].sort((first, second) => second.progress - first.progress);
  let left = capacity;

  for (const refit of byProgress) {
    refit.gained = Math.min(left, 1 - refit.progress);
    refit.progress += refit.gained;
    left -= refit.gained;

    let bay: Bay = { status: "refitting", module: refit.module, progress: refit.progress };

    if (refit.progress >= 1) {
      bay = { status: "built", module: refit.module };
    }

    bays[refit.bayId] = bay;
  }

  return { bays, feedstock, refits };
}
