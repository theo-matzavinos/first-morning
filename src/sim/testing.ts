import type { Ship } from "./ship";
import type { Breach, Watch } from "./watch";

// Test support, not part of the sim's API (index.ts doesn't export it).

// A breach watch's breach; throws for an expedition watch.
export function breachOf(watch: Watch): Breach {
  if (watch.breach === null) {
    throw new Error("a breach watch needs a breach");
  }

  return watch.breach;
}

// The ship with every cryo pod sound, for tests about something other than
// failing pods that start from the ray's opening (which damages three).
export function withSoundPods(ship: Ship): Ship {
  const sleepers = ship.cryo.sleepers.map((sleeper) => ({ ...sleeper, pod: "sound" as const }));

  return { ...ship, cryo: { ...ship.cryo, sleepers } };
}
