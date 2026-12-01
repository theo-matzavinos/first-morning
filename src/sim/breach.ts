import { doorsOf } from "./deck";
import type { Watch } from "./watch";

export type BreachStatus = "pending" | "venting" | "sealed" | "patched";

// Started and not yet patched: the room vents to space, sealed or not.
export function isBreachActive(watch: Watch): boolean {
  const hasStarted = watch.tick >= watch.breach.startTick;

  return hasStarted && !watch.breach.patched;
}

// Sealed is derived from the doors, never stored, so reopening one makes the
// breach vent into the deck again.
export function breachStatus(watch: Watch): BreachStatus {
  if (watch.tick < watch.breach.startTick) {
    return "pending";
  }

  if (watch.breach.patched) {
    return "patched";
  }

  for (const door of doorsOf(watch.breach.roomId)) {
    if (watch.doors[door.id].open) {
      return "venting";
    }
  }

  return "sealed";
}

export function isBreachResolved(watch: Watch): boolean {
  const status = breachStatus(watch);

  return status === "sealed" || status === "patched";
}
