import { doorsOf } from "./deck";
import type { Watch } from "./watch";

// "none": an expedition watch, which has no breach.
export type BreachStatus = "none" | "pending" | "venting" | "sealed" | "patched";

// Started and not yet patched: the room vents to space, sealed or not.
export function isBreachActive(watch: Watch): boolean {
  if (watch.breach === null) {
    return false;
  }

  const hasStarted = watch.tick >= watch.breach.startTick;

  return hasStarted && !watch.breach.patched;
}

// Sealed is derived from the doors, never stored, so reopening one makes the
// breach vent into the deck again.
export function breachStatus(watch: Watch): BreachStatus {
  const breach = watch.breach;

  if (breach === null) {
    return "none";
  }

  if (watch.tick < breach.startTick) {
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

// With no breach there is nothing to resolve.
export function isBreachResolved(watch: Watch): boolean {
  const status = breachStatus(watch);

  return status === "none" || status === "sealed" || status === "patched";
}
