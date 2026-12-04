import { isBreachActive } from "./breach";
import { isTeamOut } from "./expedition";
import type { Watch } from "./watch";

// Drones work from outside the hull, so doors never block them: in a breach
// watch they patch the breach, in an expedition watch they cover the EVA team.

export type DroneId = "drone-1" | "drone-2";

export type DronePhase = "docked" | "outbound" | "patching" | "covering" | "returning";

export type DroneTask = "patch" | "cover";

export type Drone = {
  id: DroneId;
  phase: DronePhase;
  // Ticks until the next phase; 0 while docked or covering.
  ticksLeft: number;
  // What it was sent to do; null while docked.
  task: DroneTask | null;
};

export const DRONE_PHASE_TICKS = Object.freeze({
  outbound: 150,
  patching: 100,
  returning: 150,
} as const);

export function dockedDrones(): Drone[] {
  return [
    { id: "drone-1", phase: "docked", ticksLeft: 0, task: null },
    { id: "drone-2", phase: "docked", ticksLeft: 0, task: null },
  ];
}

// The one rule both the UI and `issue` use.
export function canDispatchDrone(watch: Watch): boolean {
  if (watch.failure !== null || !isBreachActive(watch)) {
    return false;
  }

  let hasDockedDrone = false;

  for (const drone of watch.drones) {
    const isAssigned =
      drone.task === "patch" && (drone.phase === "outbound" || drone.phase === "patching");

    if (isAssigned) {
      return false;
    }

    if (drone.phase === "docked") {
      hasDockedDrone = true;
    }
  }

  return hasDockedDrone;
}

export function launchDrone(draft: Watch): void {
  launch(draft, "patch");
}

// One drone covers the team at a time: the one flying out to cover or covering.
function holdsCover(drone: Drone): boolean {
  return drone.phase === "covering" || (drone.task === "cover" && drone.phase === "outbound");
}

// The one rule both the UI and `issue` use.
export function canCoverTeam(watch: Watch): boolean {
  if (watch.failure !== null || !isTeamOut(watch)) {
    return false;
  }

  let hasDockedDrone = false;

  for (const drone of watch.drones) {
    if (holdsCover(drone)) {
      return false;
    }

    if (drone.phase === "docked") {
      hasDockedDrone = true;
    }
  }

  return hasDockedDrone;
}

export function launchCover(draft: Watch): void {
  launch(draft, "cover");
}

// The covering drone takes a hazard meant for the team and heads home; returns
// its id, or null when no drone is covering.
export function strikeCover(draft: Watch): DroneId | null {
  for (const drone of draft.drones) {
    if (drone.phase === "covering") {
      returnHome(drone);

      return drone.id;
    }
  }

  return null;
}

function launch(draft: Watch, task: DroneTask): void {
  for (const drone of draft.drones) {
    if (drone.phase === "docked") {
      drone.phase = "outbound";
      drone.ticksLeft = DRONE_PHASE_TICKS.outbound;
      drone.task = task;

      return;
    }
  }
}

function returnHome(drone: Drone): void {
  drone.phase = "returning";
  drone.ticksLeft = DRONE_PHASE_TICKS.returning;
}

export function advanceDrones(draft: Watch): void {
  for (const drone of draft.drones) {
    if (drone.phase === "docked") {
      continue;
    }

    // Covers until the team is back in or gone: recalled, dead or never out.
    if (drone.phase === "covering") {
      if (!isTeamOut(draft)) {
        returnHome(drone);
      }

      continue;
    }

    drone.ticksLeft -= 1;

    if (drone.ticksLeft > 0) {
      continue;
    }

    if (drone.phase === "outbound" && drone.task === "cover") {
      if (isTeamOut(draft)) {
        drone.phase = "covering";
        drone.ticksLeft = 0;
      } else {
        returnHome(drone);
      }
    } else if (drone.phase === "outbound") {
      drone.phase = "patching";
      drone.ticksLeft = DRONE_PHASE_TICKS.patching;
    } else if (drone.phase === "patching") {
      drone.phase = "returning";
      drone.ticksLeft = DRONE_PHASE_TICKS.returning;

      // Only a watch with a breach dispatches a drone to patch. The hole stops
      // venting now, and its incident clears in this tick's task pass
      // (breach.ts), unless it already ran out.
      if (draft.breach !== null) {
        draft.breach.patched = true;
      }
    } else {
      drone.phase = "docked";
      drone.ticksLeft = 0;
      drone.task = null;
    }
  }
}
