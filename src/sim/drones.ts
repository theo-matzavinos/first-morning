import { isBreachActive } from "./breach";
import type { Watch } from "./watch";

// Drones patch the hull from outside, so doors never block them.

export type DroneId = "drone-1" | "drone-2";

export type DronePhase = "docked" | "outbound" | "patching" | "returning";

export type Drone = {
  id: DroneId;
  phase: DronePhase;
  // Ticks until the next phase; 0 while docked.
  ticksLeft: number;
};

export const DRONE_PHASE_TICKS = Object.freeze({
  outbound: 150,
  patching: 100,
  returning: 150,
} as const);

export function dockedDrones(): Drone[] {
  return [
    { id: "drone-1", phase: "docked", ticksLeft: 0 },
    { id: "drone-2", phase: "docked", ticksLeft: 0 },
  ];
}

// The one rule both the UI and `issue` use.
export function canDispatchDrone(watch: Watch): boolean {
  if (watch.failure !== null || !isBreachActive(watch)) {
    return false;
  }

  let hasDockedDrone = false;

  for (const drone of watch.drones) {
    const isAssigned = drone.phase === "outbound" || drone.phase === "patching";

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
  for (const drone of draft.drones) {
    if (drone.phase === "docked") {
      drone.phase = "outbound";
      drone.ticksLeft = DRONE_PHASE_TICKS.outbound;

      return;
    }
  }
}

export function advanceDrones(draft: Watch): void {
  for (const drone of draft.drones) {
    if (drone.phase === "docked") {
      continue;
    }

    drone.ticksLeft -= 1;

    if (drone.ticksLeft > 0) {
      continue;
    }

    if (drone.phase === "outbound") {
      drone.phase = "patching";
      drone.ticksLeft = DRONE_PHASE_TICKS.patching;
    } else if (drone.phase === "patching") {
      drone.phase = "returning";
      drone.ticksLeft = DRONE_PHASE_TICKS.returning;
      draft.breach.patched = true;
    } else {
      drone.phase = "docked";
      drone.ticksLeft = 0;
    }
  }
}
