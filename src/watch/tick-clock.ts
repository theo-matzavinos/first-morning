import { step, TICKS_PER_SECOND, type Watch } from "../sim";

// The watch steps in fixed ticks, apart from how often the screen redraws.

export type Speed = 1 | 2 | 4;

export const SPEEDS: readonly Speed[] = [1, 2, 4];

const TICK_MS = 1_000 / TICKS_PER_SECOND;

// Ticks due after `elapsedMs` of real time at `speed`, the time carried to the
// next frame, and how far into the next tick it is (0..1) for interpolation.
// It has no cap of its own: Pixi's ticker already clamps a frame at 100 ms.
export function dueTicks(
  carryMs: number,
  elapsedMs: number,
  speed: Speed,
): { ticks: number; carryMs: number; alpha: number } {
  const totalMs = carryMs + elapsedMs * speed;
  const ticks = Math.floor(totalMs / TICK_MS);
  const leftMs = totalMs - ticks * TICK_MS;

  return { ticks, carryMs: leftMs, alpha: leftMs / TICK_MS };
}

// Steps up to `ticks` times and stops at the first failed snapshot, which is
// then both `previous` and `current`: a failed watch has nothing to animate.
export function runTicks(current: Watch, ticks: number): { previous: Watch; current: Watch } {
  let previous = current;
  let latest = current;

  for (let count = 0; count < ticks; count += 1) {
    previous = latest;
    latest = step(latest);

    if (latest.failure !== null) {
      return { previous: latest, current: latest };
    }
  }

  return { previous, current: latest };
}
