import { AIR_RESERVE_CAPACITY } from "./air";
import { BAY_IDS, type BayId } from "./bays";
import type { Resources } from "./ship";
import type { Watch } from "./watch";

// The rooms a refit can fit into a bay. The hydroponics bay and air scrubber
// work during a watch while the reactor has fuel; the school and archive vault
// do their work in the generation turn and draw nothing here. Modules have no
// power switch of their own (docs/adr/0002). Numbers are first guesses, to tune
// by play.

export const MODULE_KINDS = Object.freeze([
  "hydroponics-bay",
  "air-scrubber",
  "school",
  "archive-vault",
] as const);

export type ModuleKind = (typeof MODULE_KINDS)[number];

export type ModuleSpec = {
  // Spent when the refit is planned.
  readonly feedstockCost: number;
  // Burned like a room's while the module runs.
  readonly powerDraw: number;
};

const SPECS: Record<ModuleKind, ModuleSpec> = {
  "hydroponics-bay": { feedstockCost: 40, powerDraw: 3 },
  "air-scrubber": { feedstockCost: 40, powerDraw: 2 },
  school: { feedstockCost: 60, powerDraw: 0 },
  "archive-vault": { feedstockCost: 30, powerDraw: 0 },
};

for (const spec of Object.values(SPECS)) {
  Object.freeze(spec);
}

export const MODULES: Readonly<Record<ModuleKind, ModuleSpec>> = Object.freeze(SPECS);

const HYDROPONICS_BAY_WATER_PER_SECOND = 0.05;
const FOOD_PER_WATER = 1;
const SCRUBBER_AIR_PER_SECOND = 0.3;

// What a running module does to the ship's stores each tick. AIR_RESERVE_CAPACITY
// is only read inside a call: air.ts imports this file through power.ts.
const WATCH_EFFECTS: Record<ModuleKind, (resources: Resources, seconds: number) => void> = {
  "hydroponics-bay": (resources, seconds) => {
    const water = Math.min(HYDROPONICS_BAY_WATER_PER_SECOND * seconds, resources.water);

    resources.water -= water;
    resources.food += water * FOOD_PER_WATER;
  },
  "air-scrubber": (resources, seconds) => {
    if (resources.airReserve >= AIR_RESERVE_CAPACITY) {
      return;
    }

    resources.airReserve = Math.min(
      AIR_RESERVE_CAPACITY,
      resources.airReserve + SCRUBBER_AIR_PER_SECOND * seconds,
    );
  },
  school: () => {},
  "archive-vault": () => {},
};

// Built, of a kind that draws power, and the reactor has fuel.
export function isModulePowered(watch: Watch, bayId: BayId): boolean {
  const bay = watch.bays[bayId];

  if (bay.status !== "built") {
    return false;
  }

  const drawsPower = MODULES[bay.module].powerDraw > 0;

  return drawsPower && watch.resources.fuel > 0;
}

// Every module powered right now, in bay order.
export function poweredModules(watch: Watch): ModuleKind[] {
  const kinds: ModuleKind[] = [];

  for (const bayId of BAY_IDS) {
    const bay = watch.bays[bayId];

    if (bay.status === "built" && isModulePowered(watch, bayId)) {
      kinds.push(bay.module);
    }
  }

  return kinds;
}

export function runModule(kind: ModuleKind, resources: Resources, seconds: number): void {
  WATCH_EFFECTS[kind](resources, seconds);
}
