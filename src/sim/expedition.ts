import type { DroneId } from "./drones";
import { nextFloat, nextInt, type RngSource } from "./rng";
import type { CrewId } from "./ship";
import type { CrewMember, Watch } from "./watch";

// Expeditions: a target the ship matched course with in a generation turn, in
// range during the next watch. EVA crew leave through the airlock, haul what
// the target holds and carry it back aboard (eva.ts). Numbers are first
// guesses, to tune by play.

export const TARGET_KINDS = Object.freeze(["comet", "derelict-probe", "debris-field"] as const);

export type TargetKind = (typeof TARGET_KINDS)[number];

export type HazardKind = "ice-fragments" | "live-reactor" | "hull-collapse" | "drifting-debris";

export type Haul = { feedstock: number; water: number };

export type TargetSpec = {
  // What the target holds, in whole units.
  readonly haul: Readonly<Haul>;
  // Working ticks a member needs to take one unit.
  readonly ticksPerUnit: number;
  // On average, how often a hazard strikes each working member.
  readonly hazardEverySeconds: number;
  // The suit air a hazard costs the member it strikes.
  readonly hazardSuitAirSeconds: number;
  // The chance the target holds one lost archive record.
  readonly recordChance: number;
  readonly hazards: readonly HazardKind[];
};

const SPECS: Record<TargetKind, TargetSpec> = {
  comet: {
    haul: { feedstock: 30, water: 150 },
    ticksPerUnit: 16,
    hazardEverySeconds: 40,
    hazardSuitAirSeconds: 25,
    recordChance: 0,
    hazards: ["ice-fragments"],
  },
  "derelict-probe": {
    haul: { feedstock: 70, water: 0 },
    ticksPerUnit: 20,
    hazardEverySeconds: 60,
    hazardSuitAirSeconds: 50,
    recordChance: 0.5,
    hazards: ["live-reactor", "hull-collapse"],
  },
  "debris-field": {
    haul: { feedstock: 40, water: 0 },
    ticksPerUnit: 10,
    hazardEverySeconds: 120,
    hazardSuitAirSeconds: 20,
    recordChance: 0,
    hazards: ["drifting-debris"],
  },
};

for (const spec of Object.values(SPECS)) {
  Object.freeze(spec.haul);
  Object.freeze(spec.hazards);
  Object.freeze(spec);
}

export const TARGETS: Readonly<Record<TargetKind, TargetSpec>> = Object.freeze(SPECS);

// The fuel a generation turn burns to meet a target: one number, for the
// voyage's fuel balance to tune.
export const EXPEDITION_FUEL_COST = 500;

export const EVA_TEAM_MAX = 3;

// In ticks (10 a second): 180 s of suit air, 15 s to cross each way.
export const SUIT_AIR_TICKS = 1_800;
export const CROSSING_TICKS = 150;

// When the target comes in range, in ticks: 20 to 40 s into the watch.
const IN_RANGE_EARLIEST_TICK = 200;
const IN_RANGE_LATEST_TICK = 400;
// Member-ticks of work before a probe's record turns up: 20 to 60 s.
const RECORD_SEARCH_LEAST = 200;
const RECORD_SEARCH_MOST = 600;

// Deck tiles. The airlock is a point on the corridor's east wall, not a room or
// a door (docs/adr/0003); the site lies beyond the east hull, and each member
// works at one of its spots, in launch order.
export const AIRLOCK = Object.freeze({ x: 24, y: 5 });

export const SITE = Object.freeze({ x: 26.5, y: 2.5, width: 4.5, height: 5 });

export const SITE_SPOTS = Object.freeze([
  Object.freeze({ x: 28.15, y: 4.6 }),
  Object.freeze({ x: 29.35, y: 5.4 }),
  Object.freeze({ x: 28.1, y: 6.2 }),
]);

export type Hazard = { tick: number; struck: CrewId | DroneId; kind: HazardKind };

export type Expedition = {
  target: TargetKind;
  // The first tick the target is in range; it stays in range after.
  inRangeTick: number;
  // What the target still holds.
  left: Haul;
  // Member-ticks of work until the probe's record turns up; null when there is
  // none to find or it has been found.
  recordSearch: number | null;
  // One sortie: launched once, recalled once.
  launched: boolean;
  recalled: boolean;
  // Brought aboard so far.
  landed: Haul;
  // Members back aboard from outside, in the order they landed; a walker
  // recalled before the airlock never left, so isn't here.
  returned: CrewId[];
  // Every hazard this watch, oldest first.
  hazards: Hazard[];
};

export type EvaPhase = "to-airlock" | "outbound" | "working" | "returning";

// One member's EVA, from launch until they are back aboard. Outside, the
// member's x and y run from the AIRLOCK to their spot as they cross and roomId
// stays "corridor"; a member who dies outside keeps their eva and position.
export type Eva = {
  phase: EvaPhase;
  // Ticks crossed from the airlock toward the site, 0 to CROSSING_TICKS.
  crossed: number;
  // Ticks of suit air left; the member dies outside at 0.
  suitAir: number;
  // Index into SITE_SPOTS.
  spot: number;
  // Working ticks toward the next whole unit.
  work: number;
  // Taken from the target; emptied if the member dies outside, as it is lost.
  carried: { feedstock: number; water: number; record: boolean };
};

// The expedition's own rolls, in a fixed order: when it comes in range, then
// whether a probe holds a record and how long it takes to find.
export function startExpedition(source: RngSource, target: TargetKind): Expedition {
  const spec = TARGETS[target];
  const inRangeTick = nextInt(source, IN_RANGE_EARLIEST_TICK, IN_RANGE_LATEST_TICK);
  let recordSearch: number | null = null;

  if (spec.recordChance > 0 && nextFloat(source) < spec.recordChance) {
    recordSearch = nextInt(source, RECORD_SEARCH_LEAST, RECORD_SEARCH_MOST);
  }

  return {
    target,
    inRangeTick,
    left: { ...spec.haul },
    recordSearch,
    launched: false,
    recalled: false,
    landed: { feedstock: 0, water: 0 },
    returned: [],
    hazards: [],
  };
}

export function isInRange(watch: Watch): boolean {
  return watch.expedition !== null && watch.tick >= watch.expedition.inRangeTick;
}

// Past the airlock: crossing, working or on the way back.
export function isOutside(member: CrewMember): boolean {
  return member.eva !== null && member.eva.phase !== "to-airlock";
}

// Someone alive crossing out or working: the team a drone can cover.
export function isTeamOut(watch: Watch): boolean {
  for (const member of watch.crew) {
    const phase = member.eva?.phase;

    if (member.alive && (phase === "outbound" || phase === "working")) {
      return true;
    }
  }

  return false;
}
