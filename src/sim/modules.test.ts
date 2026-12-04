import { expect, test } from "vitest";

import { clone } from "./clone";
import { roomArea } from "./deck";
import {
  BAY_IDS,
  createShip,
  isModulePowered,
  issue,
  MODULE_KINDS,
  MODULES,
  powerDraw,
  startWatch,
  step,
  type Ship,
  type Watch,
} from "./index";
import { runModule } from "./modules";
import { breachTask } from "./breach";

// Every case runs a ship against the same ship with empty bays (the control),
// from the same seed, so any difference is the modules'.
const SEED = 1;
const ROOMS_DRAW = 11;

function shipWith(bays: Partial<Ship["bays"]>, resources: Partial<Ship["resources"]> = {}): Ship {
  const fresh = createShip(SEED);

  return {
    ...fresh,
    resources: { ...fresh.resources, ...resources },
    bays: { ...fresh.bays, ...bays },
  };
}

function controlOf(ship: Ship): Ship {
  return { ...ship, bays: createShip(SEED).bays };
}

// Steps both watches together; `check` sees each pair after every tick.
function runPair(
  ship: Ship,
  ticks: number,
  check: (withModules: Watch, control: Watch, tick: number) => void = () => {},
): { withModules: Watch; control: Watch } {
  let withModules = startWatch(ship, SEED);
  let control = startWatch(controlOf(ship), SEED);

  for (let tick = 1; tick <= ticks; tick += 1) {
    withModules = step(withModules);
    control = step(control);

    expect(withModules.tick).toBe(tick);
    expect(control.tick).toBe(tick);
    check(withModules, control, tick);
  }

  return { withModules, control };
}

function withoutBays(watch: Watch): Omit<Watch, "bays"> {
  const { bays: _bays, ...rest } = watch;

  return rest;
}

test("a built hydroponics bay turns water into food and burns fuel for its draw", () => {
  const ship = shipWith({ "bay-1": { status: "built", module: "hydroponics-bay" } });
  const { withModules, control } = runPair(ship, 600);

  expect(withModules.resources.food - control.resources.food).toBeCloseTo(0.05 * 60, 6);
  expect(withModules.resources.water - control.resources.water).toBeCloseTo(-0.05 * 60, 6);
  expect(withModules.resources.fuel - control.resources.fuel).toBeCloseTo(-3 * 0.08 * 60, 6);
});

test("a built air scrubber refills the reserve 0.3/s, net 0.1/s after the leak", () => {
  const ship = shipWith(
    { "bay-2": { status: "built", module: "air-scrubber" } },
    { airReserve: 1_000 },
  );
  const breachStart = breachTask(startWatch(ship, SEED, { breach: true })).opensAt;

  // With full rooms life support draws nothing, so before the breach only the
  // leak and the scrubber move the reserve.
  runPair(ship, breachStart - 1, (withModules, control, tick) => {
    expect(withModules.resources.airReserve - control.resources.airReserve).toBeCloseTo(
      0.03 * tick,
      9,
    );
    expect(withModules.resources.airReserve).toBeCloseTo(1_000 + 0.01 * tick, 9);
  });
});

test("an air scrubber tops the reserve up to 1 200 at most, before the leak", () => {
  const ship = shipWith({ "bay-2": { status: "built", module: "air-scrubber" } });
  const breachStart = breachTask(startWatch(ship, SEED, { breach: true })).opensAt;

  runPair(ship, breachStart - 1, (withModules) => {
    expect(withModules.resources.airReserve).toBeCloseTo(1_199.98, 9);
  });
});

test("modules run on the tick the fuel runs out, and not after", () => {
  const ship = shipWith(
    {
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": { status: "built", module: "air-scrubber" },
    },
    { fuel: 0.01, airReserve: 1_000 },
  );

  runPair(ship, 3, (withModules, control) => {
    expect(withModules.resources.fuel).toBe(0);
    expect(control.resources.fuel).toBe(0);

    // The first tick's output, and nothing more after it.
    expect(withModules.resources.food - control.resources.food).toBeCloseTo(0.005, 9);
    expect(withModules.resources.airReserve - control.resources.airReserve).toBeCloseTo(0.03, 9);
  });
});

test("with no fuel a built module draws nothing and does nothing", () => {
  const ship = shipWith(
    {
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": { status: "built", module: "air-scrubber" },
    },
    { fuel: 0, airReserve: 1_000 },
  );
  const watch = startWatch(ship, SEED);

  expect(isModulePowered(watch, "bay-1")).toBe(false);
  expect(isModulePowered(watch, "bay-2")).toBe(false);
  expect(powerDraw(watch)).toBe(0);

  runPair(ship, 10, (withModules, control) => {
    expect(withoutBays(withModules)).toEqual(withoutBays(control));
  });
});

test("empty and refitting bays, a school and an archive vault draw nothing and do nothing", () => {
  const ship = shipWith(
    {
      "bay-1": { status: "refitting", module: "hydroponics-bay", progress: 0.9 },
      "bay-2": { status: "built", module: "school" },
      "bay-3": { status: "built", module: "archive-vault" },
    },
    { airReserve: 1_000 },
  );
  const watch = startWatch(ship, SEED);

  for (const bayId of BAY_IDS) {
    expect(isModulePowered(watch, bayId), bayId).toBe(false);
  }

  expect(powerDraw(watch)).toBe(ROOMS_DRAW);

  const refittingScrubber = shipWith(
    { "bay-1": { status: "refitting", module: "air-scrubber", progress: 0.5 } },
    { airReserve: 1_000 },
  );

  for (const candidate of [ship, refittingScrubber]) {
    runPair(candidate, 100, (withModules, control) => {
      expect(withoutBays(withModules)).toEqual(withoutBays(control));
    });
  }
});

test("power draw adds exactly the built modules that draw power", () => {
  const watch = startWatch(
    shipWith({
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": { status: "built", module: "air-scrubber" },
      "bay-3": { status: "built", module: "school" },
    }),
    SEED,
  );

  expect(isModulePowered(watch, "bay-1")).toBe(true);
  expect(isModulePowered(watch, "bay-2")).toBe(true);
  expect(isModulePowered(watch, "bay-3")).toBe(false);
  expect(powerDraw(watch)).toBe(ROOMS_DRAW + 3 + 2);
});

test("every module kind has a positive feedstock cost and a draw of zero or more", () => {
  expect(Object.keys(MODULES)).toEqual([...MODULE_KINDS]);
  expect(Object.isFrozen(MODULES)).toBe(true);

  for (const kind of MODULE_KINDS) {
    const { feedstockCost, powerDraw: draw } = MODULES[kind];

    expect(Number.isFinite(feedstockCost) && feedstockCost > 0, `${kind} cost`).toBe(true);
    expect(Number.isFinite(draw) && draw >= 0, `${kind} draw`).toBe(true);
    expect(Object.isFrozen(MODULES[kind]), kind).toBe(true);
  }
});

test("the scrubber refills before life support draws on the reserve", () => {
  const ship = shipWith(
    { "bay-2": { status: "built", module: "air-scrubber" } },
    { airReserve: 0.095 },
  );
  const sealed = issue(startWatch(ship, SEED), { type: "toggleDoor", doorId: "corridor-quarters" });
  const short = clone(sealed);

  short.rooms.quarters.air -= 0.1;

  const next = step(short);

  // 0.095 + 0.03 covers the 0.1 top-up; drawn before the refill, the reserve
  // would have given only 0.095.
  expect(next.rooms.quarters.air).toBeCloseTo(roomArea("quarters"), 9);
  expect(next.resources.airReserve).toBeCloseTo(0.095 + 0.03 - 0.1 - 0.02, 9);
  expect(next.failure).toBeNull();
});

test("switching the reactor room off doesn't stop modules while there is fuel", () => {
  const ship = shipWith(
    {
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": { status: "built", module: "air-scrubber" },
    },
    { airReserve: 1_000 },
  );
  const reactorOff = (watch: Watch): Watch =>
    issue(watch, { type: "toggleRoomPower", roomId: "reactor" });
  const withModules = reactorOff(startWatch(ship, SEED));
  const control = reactorOff(startWatch(controlOf(ship), SEED));

  expect(withModules.rooms.reactor.powered).toBe(false);
  expect(isModulePowered(withModules, "bay-1")).toBe(true);
  expect(isModulePowered(withModules, "bay-2")).toBe(true);
  expect(powerDraw(withModules)).toBe(ROOMS_DRAW - 3 + 3 + 2);

  const next = step(withModules);
  const nextControl = step(control);

  expect(next.resources.food - nextControl.resources.food).toBeCloseTo(0.005, 9);
  expect(next.resources.airReserve - nextControl.resources.airReserve).toBeCloseTo(0.03, 9);
});

test("a hydroponics bay converts only the water the hydroponics room leaves", () => {
  const ship = shipWith(
    { "bay-1": { status: "built", module: "hydroponics-bay" } },
    { water: 0.007, airReserve: 1_000 },
  );

  // The room takes its 0.005 first and the bay only the last 0.002, so the
  // ship's water ends at exactly 0, never below.
  const first = step(startWatch(ship, SEED));

  expect(first.resources.water).toBe(0);
  expect(step(first).resources.water).toBe(0);

  // The bay's own effect: 0.002 water left becomes 0.002 food; none left, nothing.
  const resources = { ...ship.resources, water: 0.002, food: 10 };

  runModule("hydroponics-bay", resources, 0.1);

  expect(resources.water).toBe(0);
  expect(resources.food).toBeCloseTo(10.002, 9);

  runModule("hydroponics-bay", resources, 0.1);

  expect(resources.water).toBe(0);
  expect(resources.food).toBeCloseTo(10.002, 9);
});
