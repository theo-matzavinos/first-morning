import { runAir } from "./air";
import { clone } from "./clone";
import { runCrew } from "./crew";
import { advanceDrones } from "./drones";
import { runEva } from "./eva";
import { checkFailure } from "./failure";
import { runPower } from "./power";
import type { Watch } from "./watch";

export const TICKS_PER_SECOND = 10;

const SECONDS_PER_TICK = 1 / TICKS_PER_SECOND;

// Advances the watch by one tick and returns the new state; the input is never
// changed. A failed watch is returned as is.
export function step(watch: Watch): Watch {
  if (watch.failure !== null) {
    return watch;
  }

  const draft = clone(watch);

  advanceDrones(draft);
  runPower(draft, SECONDS_PER_TICK);
  runAir(draft, SECONDS_PER_TICK);
  runCrew(draft, SECONDS_PER_TICK);
  runEva(draft);
  draft.tick += 1;
  checkFailure(draft);

  return draft;
}
