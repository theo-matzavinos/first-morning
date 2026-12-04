import { expect, test, vi } from "vitest";

import { clone } from "./clone";
import {
  breachStatus,
  canSwitchModule,
  createShip,
  doorsOf,
  endWatch,
  isModulePowered,
  issue,
  powerDraw,
  startWatch,
  step,
  TASK_KINDS,
  type Ship,
  type Watch,
} from "./index";
import { breachTask } from "./breach";
import { breachOf } from "./testing";

// A module's power switch: toggleModulePower, held like a room's.
const SEED = 1;
const ROOMS_DRAW = 11;
const SCRUBBER_DRAW = 2;
const FUEL_PER_DRAW_TICK = 0.08 / 10;

function shipWith(bays: Partial<Ship["bays"]>, resources: Partial<Ship["resources"]> = {}): Ship {
  const fresh = createShip(SEED);

  return {
    ...fresh,
    resources: { ...fresh.resources, ...resources },
    bays: { ...fresh.bays, ...bays },
  };
}

const SCRUBBER_SHIP = shipWith(
  { "bay-2": { status: "built", module: "air-scrubber" } },
  { airReserve: 1_000 },
);

function switchOff(watch: Watch): Watch {
  const off = issue(watch, { type: "toggleModulePower", bayId: "bay-2" });

  expect(off.modulePower["bay-2"]).toBe(false);

  return off;
}

// Steps to the breach's opening, seals it and has a drone patch it (250
// ticks), which closes its incident so End watch can be offered.
function patchBreach(start: Watch): Watch {
  let watch = start;

  // Each step must advance, so a watch that fails early fails here instead of
  // looping forever on the same snapshot.
  while (watch.tick < breachTask(start).opensAt) {
    const next = step(watch);

    expect(next.tick).toBe(watch.tick + 1);
    watch = next;
  }

  for (const door of doorsOf(breachOf(watch).roomId)) {
    watch = issue(watch, { type: "toggleDoor", doorId: door.id });
  }

  expect(breachStatus(watch)).toBe("sealed");

  watch = issue(watch, { type: "dispatchDrone" });

  for (let tick = 0; tick < 250; tick += 1) {
    watch = step(watch);
  }

  expect(breachStatus(watch)).toBe("patched");

  return watch;
}

test("every switch starts on", () => {
  const ship = createShip(SEED);
  const watch = startWatch(SCRUBBER_SHIP, SEED);

  expect(ship.modulePower).toEqual({ "bay-1": true, "bay-2": true, "bay-3": true });
  expect(watch.modulePower).toEqual({ "bay-1": true, "bay-2": true, "bay-3": true });
  expect(isModulePowered(watch, "bay-2")).toBe(true);
});

test("a switch applies at once, without a tick, and two toggles restore it", () => {
  const watch = step(startWatch(SCRUBBER_SHIP, SEED));
  const before = clone(watch);
  const off = switchOff(watch);

  expect(watch).toEqual(before);
  expect(off.tick).toBe(watch.tick);
  expect(off.resources).toEqual(watch.resources);
  expect(isModulePowered(off, "bay-2")).toBe(false);
  expect(powerDraw(off)).toBe(ROOMS_DRAW);
  expect(powerDraw(watch)).toBe(ROOMS_DRAW + SCRUBBER_DRAW);

  const on = issue(off, { type: "toggleModulePower", bayId: "bay-2" });

  expect(on).toEqual(watch);
});

test("a switched-off scrubber stops refilling and burns its draw less fuel each tick", () => {
  let on = startWatch(SCRUBBER_SHIP, SEED, { breach: true });
  let off = switchOff(on);
  const breachStart = breachTask(on).opensAt;

  for (let tick = 1; tick < breachStart; tick += 1) {
    const onBefore = on.resources;
    const offBefore = off.resources;

    on = step(on);
    off = step(off);

    const onBurn = onBefore.fuel - on.resources.fuel;
    const offBurn = offBefore.fuel - off.resources.fuel;

    expect(onBurn - offBurn).toBeCloseTo(SCRUBBER_DRAW * FUEL_PER_DRAW_TICK, 9);
    // The leak alone without the scrubber; 0.03 refilled first with it.
    expect(off.resources.airReserve - offBefore.airReserve).toBeCloseTo(-0.02, 9);
    expect(on.resources.airReserve - onBefore.airReserve).toBeCloseTo(0.01, 9);
  }
});

test("only a built module that draws power has a switch", () => {
  const ship = shipWith({
    "bay-1": { status: "refitting", module: "hydroponics-bay", progress: 0.5 },
    "bay-2": { status: "built", module: "school" },
    "bay-3": { status: "built", module: "archive-vault" },
  });
  const watch = startWatch(ship, SEED);
  const empty = startWatch(createShip(SEED), SEED);

  for (const bayId of ["bay-1", "bay-2", "bay-3"] as const) {
    expect(canSwitchModule(watch, bayId)).toBe(false);
    expect(issue(watch, { type: "toggleModulePower", bayId })).toBe(watch);
    expect(issue(empty, { type: "toggleModulePower", bayId })).toBe(empty);
  }

  expect(canSwitchModule(startWatch(SCRUBBER_SHIP, SEED), "bay-2")).toBe(true);
});

test("a failed watch refuses the switch", () => {
  const failed = startWatch({ ...SCRUBBER_SHIP, crew: [] }, SEED);

  expect(failed.failure).toBe("crew-dead");
  expect(issue(failed, { type: "toggleModulePower", bayId: "bay-2" })).toBe(failed);
});

test("with no fuel the switch still moves, and the module stays unpowered either way", () => {
  const dry = startWatch(
    { ...SCRUBBER_SHIP, resources: { ...SCRUBBER_SHIP.resources, fuel: 0 } },
    SEED,
  );
  const off = switchOff(dry);

  expect(isModulePowered(dry, "bay-2")).toBe(false);
  expect(isModulePowered(off, "bay-2")).toBe(false);
  expect(issue(off, { type: "toggleModulePower", bayId: "bay-2" }).modulePower["bay-2"]).toBe(true);
});

test("on the last fuelled tick only a switched-on scrubber refills, and neither does after", () => {
  // Less fuel than one tick of either draw, so both branches burn the last of it.
  const ship = { ...SCRUBBER_SHIP, resources: { ...SCRUBBER_SHIP.resources, fuel: 0.01 } };
  const on = startWatch(ship, SEED);
  const off = switchOff(on);
  const onFirst = step(on);
  const offFirst = step(off);

  expect(onFirst.resources.fuel).toBe(0);
  expect(offFirst.resources.fuel).toBe(0);
  expect(onFirst.resources.airReserve - offFirst.resources.airReserve).toBeCloseTo(0.03, 9);

  // With no fuel left, both lose only the leak.
  const onSecond = step(onFirst);
  const offSecond = step(offFirst);

  expect(onSecond.tick).toBe(2);
  expect(offSecond.tick).toBe(2);
  expect(onSecond.resources.airReserve - onFirst.resources.airReserve).toBeCloseTo(-0.02, 9);
  expect(offSecond.resources.airReserve - offFirst.resources.airReserve).toBeCloseTo(-0.02, 9);
});

test("each switch belongs to its own bay", () => {
  const ship = shipWith(
    {
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-3": { status: "built", module: "air-scrubber" },
    },
    { airReserve: 1_000 },
  );
  const on = startWatch(ship, SEED);
  const off = issue(on, { type: "toggleModulePower", bayId: "bay-1" });

  expect(off.modulePower).toEqual({ "bay-1": false, "bay-2": true, "bay-3": true });
  expect(isModulePowered(off, "bay-1")).toBe(false);
  expect(isModulePowered(off, "bay-3")).toBe(true);
  expect(powerDraw(on) - powerDraw(off)).toBe(3);

  const onNext = step(on);
  const offNext = step(off);

  // The hydroponics bay's food and water stop; the scrubber's refill doesn't.
  expect(onNext.resources.food - offNext.resources.food).toBeCloseTo(0.005, 9);
  expect(onNext.resources.water - offNext.resources.water).toBeCloseTo(-0.005, 9);
  expect(onNext.resources.airReserve).toBeCloseTo(offNext.resources.airReserve, 9);
  expect(offNext.resources.airReserve - off.resources.airReserve).toBeCloseTo(0.01, 9);
});

test("End watch carries the switch, a watch started from that ship keeps it", ({
  onTestFinished,
}) => {
  // About the switch: no incident pending, so End watch is open at once.
  const stubs = [
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]),
    vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]),
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]),
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]),
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null),
    vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null),
  ];

  onTestFinished(() => {
    for (const stub of stubs) {
      stub.mockRestore();
    }
  });

  // Paused: no step between the switch and End watch.
  const off = switchOff(patchBreach(startWatch(SCRUBBER_SHIP, SEED, { breach: true })));
  const ship = endWatch(off);
  const next = startWatch(ship, SEED + 1);

  expect(ship.modulePower["bay-2"]).toBe(false);
  expect(next.modulePower["bay-2"]).toBe(false);
  expect(isModulePowered(next, "bay-2")).toBe(false);

  // Copied at each handoff, never shared.
  expect(ship.modulePower).not.toBe(off.modulePower);
  expect(next.modulePower).not.toBe(ship.modulePower);
  expect(startWatch(SCRUBBER_SHIP, SEED).modulePower).not.toBe(SCRUBBER_SHIP.modulePower);
});
