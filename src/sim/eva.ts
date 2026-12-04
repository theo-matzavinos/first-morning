import { strikeCover } from "./drones";
import {
  AIRLOCK,
  CROSSING_TICKS,
  EVA_TEAM_MAX,
  isInRange,
  SITE_SPOTS,
  SUIT_AIR_TICKS,
  TARGETS,
  type Expedition,
  type TargetSpec,
} from "./expedition";
import { nextFloat, pick } from "./rng";
import type { CrewId } from "./ship";
import { TICKS_PER_SECOND } from "./ticks";
import type { CrewMember, Watch } from "./watch";

// EVA: the team leaves through the airlock, crosses to the target, hauls and
// comes back. Aboard, a member walking to the airlock is moved by runCrew;
// past it, only runEva moves them and no room rule applies (docs/adr/0003).

// The one rule both the UI and `issue` use: the target is in range, nobody
// has launched yet, and 1–3 distinct crew, alive and aboard.
export function canLaunchEva(watch: Watch, crewIds: readonly CrewId[]): boolean {
  const expedition = watch.expedition;

  if (watch.failure !== null || expedition === null || expedition.launched || !isInRange(watch)) {
    return false;
  }

  if (
    crewIds.length === 0 ||
    crewIds.length > EVA_TEAM_MAX ||
    new Set(crewIds).size !== crewIds.length
  ) {
    return false;
  }

  for (const crewId of crewIds) {
    const member = watch.crew.find((candidate) => candidate.id === crewId);

    if (member === undefined || !member.alive || member.eva !== null) {
      return false;
    }
  }

  return true;
}

// Each member drops what they were doing and heads for the airlock; spots
// follow the order picked.
export function launchEva(draft: Watch, crewIds: readonly CrewId[]): void {
  if (draft.expedition === null) {
    return;
  }

  draft.expedition.launched = true;

  crewIds.forEach((crewId, spot) => {
    const member = draft.crew.find((candidate) => candidate.id === crewId);

    if (member === undefined) {
      return;
    }

    member.eva = {
      phase: "to-airlock",
      crossed: 0,
      suitAir: SUIT_AIR_TICKS,
      spot,
      work: 0,
      carried: { feedstock: 0, water: 0, record: false },
    };
    // EVA takes them off any task (docs/adr/0013).
    member.task = null;
    member.activity = "eva";
    member.target = { roomId: "corridor", x: AIRLOCK.x, y: AIRLOCK.y };
    member.route = [];
  });
}

// One recall per sortie, while anyone is still on EVA.
export function canRecall(watch: Watch): boolean {
  const expedition = watch.expedition;

  if (
    watch.failure !== null ||
    expedition === null ||
    !expedition.launched ||
    expedition.recalled
  ) {
    return false;
  }

  return watch.crew.some((member) => member.alive && member.eva !== null);
}

// Walkers stay aboard; anyone crossing out or working turns back from where
// they are.
export function recallTeam(draft: Watch): void {
  if (draft.expedition === null) {
    return;
  }

  draft.expedition.recalled = true;

  for (const member of draft.crew) {
    const eva = member.eva;

    if (!member.alive || eva === null) {
      continue;
    }

    if (eva.phase === "to-airlock") {
      member.eva = null;
      member.activity = "idle";
      member.target = null;
      member.route = [];
    } else if (eva.phase === "outbound" || eva.phase === "working") {
      eva.phase = "returning";
    }
  }
}

// One tick outside, for each living member on EVA in crew order: move, work,
// hazard, then suit air. A walker who reached the airlock this tick leaves
// through it and starts crossing next tick. Only an expedition watch draws
// from the RNG here, so any other watch steps exactly as before.
export function runEva(draft: Watch): void {
  const expedition = draft.expedition;

  if (expedition === null) {
    return;
  }

  const spec = TARGETS[expedition.target];

  for (const member of draft.crew) {
    const eva = member.eva;

    if (!member.alive || eva === null) {
      continue;
    }

    if (eva.phase === "to-airlock") {
      if (isAtAirlock(member)) {
        leaveShip(member);
      }

      continue;
    }

    if (eva.phase === "outbound") {
      eva.crossed += 1;

      if (eva.crossed >= CROSSING_TICKS) {
        eva.phase = "working";
      }
    } else if (eva.phase === "returning") {
      eva.crossed -= 1;

      if (eva.crossed <= 0) {
        land(draft, expedition, member);

        continue;
      }
    }

    placeOutside(member);

    if (eva.phase === "working") {
      work(expedition, spec, member);
      rollHazard(draft, expedition, spec, member);
    }

    eva.suitAir -= 1;

    if (eva.suitAir <= 0) {
      // Dies outside: what they carried is lost, not returned to the target.
      member.alive = false;
      eva.suitAir = 0;
      eva.carried = { feedstock: 0, water: 0, record: false };
    }
  }
}

function isAtAirlock(member: CrewMember): boolean {
  return member.roomId === "corridor" && member.x === AIRLOCK.x && member.y === AIRLOCK.y;
}

// Out of the room network (docs/adr/0003), crossed 0.
function leaveShip(member: CrewMember): void {
  if (member.eva === null) {
    return;
  }

  member.eva.phase = "outbound";
  member.eva.crossed = 0;
  member.x = AIRLOCK.x;
  member.y = AIRLOCK.y;
  member.target = null;
  member.route = [];
}

// Between the airlock and the member's spot, by how far they have crossed.
function placeOutside(member: CrewMember): void {
  const eva = member.eva;
  const spot = SITE_SPOTS[eva?.spot ?? 0];

  if (eva === null || spot === undefined) {
    return;
  }

  const progress = eva.crossed / CROSSING_TICKS;

  member.x = AIRLOCK.x + (spot.x - AIRLOCK.x) * progress;
  member.y = AIRLOCK.y + (spot.y - AIRLOCK.y) * progress;
}

function land(draft: Watch, expedition: Expedition, member: CrewMember): void {
  const carried = member.eva?.carried;

  if (carried === undefined) {
    return;
  }

  draft.resources.feedstock += carried.feedstock;
  draft.resources.water += carried.water;
  expedition.landed.feedstock += carried.feedstock;
  expedition.landed.water += carried.water;

  if (carried.record) {
    draft.recoveredRecord = true;
  }

  expedition.returned.push(member.id);

  member.eva = null;
  member.activity = "idle";
  member.target = null;
  member.route = [];
  member.x = AIRLOCK.x;
  member.y = AIRLOCK.y;
}

// Every `ticksPerUnit` working ticks the member takes one whole unit while the
// target holds any: feedstock while its share taken is not ahead of water's,
// otherwise water. Crew order settles who takes the last unit.
function work(expedition: Expedition, spec: TargetSpec, member: CrewMember): void {
  const eva = member.eva;

  if (eva === null) {
    return;
  }

  if (expedition.recordSearch !== null) {
    expedition.recordSearch -= 1;

    if (expedition.recordSearch <= 0) {
      expedition.recordSearch = null;
      eva.carried.record = true;
    }
  }

  eva.work += 1;

  if (eva.work < spec.ticksPerUnit) {
    return;
  }

  eva.work = 0;

  const pool = nextPool(expedition, spec);

  if (pool === null) {
    return;
  }

  expedition.left[pool] -= 1;
  eva.carried[pool] += 1;
}

function nextPool(expedition: Expedition, spec: TargetSpec): "feedstock" | "water" | null {
  const left = expedition.left;
  const cap = spec.haul;

  if (left.feedstock > 0 && left.water > 0) {
    // Shares compared without division: taken / cap for each pool.
    const feedstockShare = (cap.feedstock - left.feedstock) * cap.water;
    const waterShare = (cap.water - left.water) * cap.feedstock;

    return feedstockShare <= waterShare ? "feedstock" : "water";
  }

  if (left.feedstock > 0) {
    return "feedstock";
  }

  if (left.water > 0) {
    return "water";
  }

  return null;
}

// A covering drone takes the first hit and heads home; otherwise the member's
// suit air pays. The logged tick is the snapshot that first shows the hit.
function rollHazard(
  draft: Watch,
  expedition: Expedition,
  spec: TargetSpec,
  member: CrewMember,
): void {
  const eva = member.eva;
  const chance = 1 / (spec.hazardEverySeconds * TICKS_PER_SECOND);

  if (eva === null || nextFloat(draft) >= chance) {
    return;
  }

  const kind = pick(draft, spec.hazards);
  const drone = strikeCover(draft);

  if (drone !== null) {
    expedition.hazards.push({ tick: draft.tick + 1, struck: drone, kind });

    return;
  }

  eva.suitAir -= spec.hazardSuitAirSeconds * TICKS_PER_SECOND;
  expedition.hazards.push({ tick: draft.tick + 1, struck: member.id, kind });
}
