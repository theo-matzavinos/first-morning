import { beforeEach, describe, expect, test, vi } from "vitest";

import type * as sim from "../sim";
import { createShip, doorsOf, startWatch, step, type Watch } from "../sim";
import { dueTicks, runTicks, type Speed } from "./tick-clock";

// Counts the steps runTicks takes; a failed watch returns itself from step, so
// only the count shows whether stepping went on after a failure.
vi.mock("../sim", async (importOriginal) => {
  const original = await importOriginal<typeof sim>();

  return { ...original, step: vi.fn(original.step) };
});

beforeEach(() => {
  vi.mocked(step).mockClear();
});

// Frames of `frameMs` over one second of real time.
function ticksPerSecond(speed: Speed, frameMs: number): number {
  let carryMs = 0;
  let ticks = 0;

  for (let elapsed = 0; elapsed < 1_000 - 1e-9; elapsed += frameMs) {
    const due = dueTicks(carryMs, frameMs, speed);

    ticks += due.ticks;
    carryMs = due.carryMs;
  }

  return ticks;
}

// A watch that starts with a sealed galley breach (carried from an earlier
// watch, so already airless) and an all but empty air reserve: its first tick
// runs the air out.
function failsOnFirstTick(): Watch {
  const ship = createShip(52);

  ship.breachedRoom = "galley";

  for (const door of doorsOf("galley")) {
    ship.doorOpen[door.id] = false;
  }

  ship.resources.airReserve = 0.01;

  return startWatch(ship, 52);
}

describe("dueTicks", () => {
  test.each([
    [1, 10],
    [2, 20],
    [4, 40],
  ] as const)("at %ix and 60 fps, one second is %i ticks", (speed, expected) => {
    expect(ticksPerSecond(speed, 1_000 / 60)).toBe(expected);
  });

  test("a 100 ms frame at 4x is due 4 ticks", () => {
    expect(dueTicks(0, 100, 4)).toEqual({ ticks: 4, carryMs: 0, alpha: 0 });
  });

  test("the time left over is carried and becomes alpha", () => {
    const due = dueTicks(30, 45, 1);

    expect(due.ticks).toBe(0);
    expect(due.carryMs).toBeCloseTo(75);
    expect(due.alpha).toBeCloseTo(0.75);
  });
});

describe("runTicks", () => {
  test("a healthy batch advances one tick per step", () => {
    const start = startWatch(createShip(7), 7);
    const batch = runTicks(start, 4);

    expect(batch.current.tick).toBe(4);
    expect(batch.previous.tick).toBe(3);
  });

  test("no ticks due keeps the same snapshot", () => {
    const start = startWatch(createShip(7), 7);
    const batch = runTicks(start, 0);

    expect(batch.previous).toBe(start);
    expect(batch.current).toBe(start);
  });

  test("the first failure ends the batch", () => {
    const start = failsOnFirstTick();

    expect(start.failure).toBeNull();

    const batch = runTicks(start, 4);

    expect(batch.current.failure).toBe("air-out");
    expect(batch.current.tick).toBe(1);
    expect(batch.previous).toBe(batch.current);
    expect(step).toHaveBeenCalledTimes(1);
  });

  test("a one-tick batch that fails returns the failed snapshot as both previous and current", () => {
    const start = failsOnFirstTick();
    const batch = runTicks(start, 1);

    expect(batch.previous).toBe(batch.current);
  });
});
