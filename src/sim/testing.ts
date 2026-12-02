import type { Breach, Watch } from "./watch";

// Test support, not part of the sim's API (index.ts doesn't export it).

// A breach watch's breach; throws for an expedition watch.
export function breachOf(watch: Watch): Breach {
  if (watch.breach === null) {
    throw new Error("a breach watch needs a breach");
  }

  return watch.breach;
}
