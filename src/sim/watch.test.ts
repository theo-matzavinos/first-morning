import { afterEach, describe, expect, test, vi } from "vitest";

import { EAT_FOOD_PER_SECOND, EAT_WATER_PER_SECOND } from "./crew";
import { DOOR_IDS, ROOM_IDS, SIDE_ROOM_IDS } from "./deck";
import {
  afterTheRay,
  breachStatus,
  canDispatchDrone,
  canEndWatch,
  createShip,
  DECK,
  DRONE_PHASE_TICKS,
  SKILLS,
  doorsOf,
  endWatch,
  issue,
  powerDraw,
  startWatch,
  step,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type Command,
  type CrewMember,
  type RoomId,
  type Watch,
} from "./index";
import { breachTask } from "./breach";
import { breachOf, stageBreach } from "./testing";

// For a test about what crosses End watch, not incidents: no kind the ship's
// state seeds holds the watch open after its breach is patched, and no
// fallback incident fills a watch without one (each kind has its own tests).
function withoutIncidents(): void {
  vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
  vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
}

// A watch with a breach, whatever the hull's odds.
function newWatch(seed = 7): Watch {
  return startWatch(createShip(seed), seed, { breach: true });
}

function runFor(watch: Watch, ticks: number): Watch {
  let current = watch;

  for (let count = 0; count < ticks; count += 1) {
    current = step(current);
  }

  return current;
}

function runUntil(watch: Watch, isDone: (current: Watch) => boolean, limit = 10_000): Watch {
  let current = watch;

  for (let count = 0; count < limit; count += 1) {
    if (isDone(current)) {
      return current;
    }

    current = step(current);
  }

  throw new Error(`not done after ${limit} ticks`);
}

// The first snapshot where the breach has started.
function atBreach(seed = 7): Watch {
  return runUntil(newWatch(seed), (current) => breachStatus(current) !== "pending");
}

// A test-owned copy with direct edits: Watch is plain public data.
function edit(watch: Watch, change: (draft: Watch) => void): Watch {
  const draft = structuredClone(watch);

  change(draft);

  return draft;
}

// A drone dispatched now patches 250 ticks later (DRONE_PHASE_TICKS), which
// clears the breach's incident in the same tick.
function patch(watch: Watch): Watch {
  return runFor(issue(watch, { type: "dispatchDrone" }), 250);
}

function seal(watch: Watch): Watch {
  let current = watch;

  for (const door of doorsOf(breachOf(current).roomId)) {
    if (current.doors[door.id].open) {
      current = issue(current, { type: "toggleDoor", doorId: door.id });
    }
  }

  return current;
}

function pressureOf(watch: Watch, roomId: RoomId): number {
  const room = DECK.rooms[roomId];

  return watch.rooms[roomId].air / (room.width * room.height);
}

function placeIn(member: CrewMember, roomId: RoomId): void {
  const room = DECK.rooms[roomId];

  member.roomId = roomId;
  member.x = room.x + room.width / 2;
  member.y = room.y + room.height / 2;
  member.activity = "idle";
  member.route = [];
  member.target = null;
}

function memberAt(watch: Watch, index: number): CrewMember {
  const member = watch.crew[index];

  if (member === undefined) {
    throw new Error(`no crew member ${index}`);
  }

  return member;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const nested of Object.values(value)) {
      deepFreeze(nested);
    }

    Object.freeze(value);
  }

  return value;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("determinism", () => {
  // One command trace, built once around seed 1234's breach and replayed
  // unchanged into both runs.
  const SEED = 1234;
  const traceSource = newWatch(SEED);
  const breachTick = breachTask(traceSource).opensAt;
  const breachDoorId = doorsOf(breachOf(traceSource).roomId)[0]?.id;

  if (breachDoorId === undefined) {
    throw new Error("the breach room has no door");
  }

  const trace = new Map<number, Command>([
    [10, { type: "toggleRoomPower", roomId: "archive" }],
    [20, { type: "toggleRoomPower", roomId: "archive" }],
    [breachTick + 5, { type: "dispatchDrone" }],
    [breachTick + 10, { type: "toggleDoor", doorId: breachDoorId }],
    [breachTick + 400, { type: "toggleDoor", doorId: breachDoorId }],
  ]);

  function play(seed: number, script: ReadonlyMap<number, Command>): Watch {
    let watch = newWatch(seed);

    for (let tick = 0; tick < 3_000; tick += 1) {
      const command = script.get(tick);

      if (command !== undefined) {
        const next = issue(watch, command);

        expect(next, `command at tick ${tick}`).not.toEqual(watch);
        watch = next;
      }

      watch = step(watch);
    }

    return watch;
  }

  test("the same seed and commands give the same watch", () => {
    // The trace plays the breach; a power trip left to short would fail the
    // watch before its end, so no incidents.
    withoutIncidents();

    const first = play(SEED, trace);
    const second = play(SEED, trace);

    expect(first.tick).toBe(3_000);
    expect(first.failure).toBeNull();
    expect(breachStatus(first)).toBe("patched");
    expect(first).toEqual(second);
  });

  test("different seeds give a different breach or crew from the same ship", () => {
    const ship = createShip(1);
    const generated = (watch: Watch) => ({ breach: watch.breach, crew: watch.crew });

    expect(generated(startWatch(ship, 1))).not.toEqual(generated(startWatch(ship, 2)));
  });

  test("seeds normalise to a uint32 that is stored", () => {
    const ship = createShip(1);

    expect(startWatch(ship, Number.NaN).seed).toBe(0);
    expect(startWatch(ship, 2 ** 32 + 5).seed).toBe(5);
    expect(startWatch(ship, 2 ** 32 + 5)).toEqual(startWatch(ship, 5));
  });

  test("issue and step never change their input", () => {
    const watch = deepFreeze(atBreach());

    expect(() => step(watch)).not.toThrow();
    expect(() => issue(watch, { type: "toggleDoor", doorId: "corridor-galley" })).not.toThrow();
    expect(() => issue(watch, { type: "toggleRoomPower", roomId: "galley" })).not.toThrow();
    expect(() => issue(watch, { type: "dispatchDrone" })).not.toThrow();
  });

  test("issue applies at once without time passing", () => {
    const watch = newWatch();
    const closed = issue(watch, { type: "toggleDoor", doorId: "corridor-galley" });
    const reopened = issue(closed, { type: "toggleDoor", doorId: "corridor-galley" });

    expect(closed.tick).toBe(watch.tick);
    expect(closed.doors["corridor-galley"].open).toBe(false);
    expect(reopened.doors["corridor-galley"].open).toBe(true);
  });
});

describe("breach", () => {
  test("vents its room and, through open doors, the deck", () => {
    const before = runUntil(
      newWatch(),
      (current) => current.tick === breachTask(current).opensAt - 1,
    );

    expect(breachStatus(before)).toBe("pending");

    const start = step(before);

    expect(breachStatus(start)).toBe("venting");
    expect(breachTask(start).state).toBe("open");

    const later = runFor(start, 5 * TICKS_PER_SECOND);
    const roomId = breachOf(start).roomId;

    // Open doors keep feeding it, so it settles low rather than at zero.
    expect(pressureOf(later, roomId)).toBeLessThan(0.5);
    expect(pressureOf(later, "corridor")).toBeLessThan(pressureOf(start, "corridor"));
    // Five seconds of the baseline leak would be 1 unit.
    expect(start.resources.airReserve - later.resources.airReserve).toBeGreaterThan(5);
  });

  test("sealing stops the deck losing air but leaves the room airless", () => {
    const venting = runFor(atBreach(), 10 * TICKS_PER_SECOND);
    const roomId = breachOf(venting).roomId;
    let watch = seal(venting);

    expect(breachStatus(watch)).toBe("sealed");
    // Sealing closes nothing: the incident stays open until a patch or its clock.
    expect(breachTask(watch).state).toBe("open");
    expect(canEndWatch(watch)).toBe(false);
    expect(watch.rooms[roomId].powered).toBe(true);

    let lowestNeighbour = 1;

    for (let count = 0; count < 50 * TICKS_PER_SECOND; count += 1) {
      watch = step(watch);

      for (const other of ROOM_IDS) {
        if (other !== roomId) {
          lowestNeighbour = Math.min(lowestNeighbour, pressureOf(watch, other));
        }
      }
    }

    const reserveBefore = watch.resources.airReserve;

    watch = runFor(watch, 10 * TICKS_PER_SECOND);

    const drainPerSecond = (reserveBefore - watch.resources.airReserve) / 10;

    expect(lowestNeighbour).toBeGreaterThanOrEqual(0.5);
    expect(pressureOf(watch, "corridor")).toBeGreaterThanOrEqual(0.9);
    expect(pressureOf(watch, roomId)).toBeLessThan(0.01);
    expect(drainPerSecond).toBeCloseTo(0.2, 5);

    const firstDoor = doorsOf(roomId)[0];

    if (firstDoor === undefined) {
      throw new Error("the breach room has no door");
    }

    const reopened = issue(watch, { type: "toggleDoor", doorId: firstDoor.id });

    expect(breachStatus(reopened)).toBe("venting");
  });

  test("a sealed room below breathable never refills while unpatched", () => {
    let watch = runFor(atBreach(), 3 * TICKS_PER_SECOND);
    const roomId = breachOf(watch).roomId;

    expect(pressureOf(watch, roomId)).toBeLessThan(0.5);

    watch = seal(watch);

    for (let count = 0; count < 60 * TICKS_PER_SECOND; count += 1) {
      const before = pressureOf(watch, roomId);

      watch = step(watch);
      expect(pressureOf(watch, roomId)).toBeLessThanOrEqual(before);
    }
  });

  test("a drone patches 250 ticks after dispatch and docks after 400", () => {
    const start = atBreach();
    const dispatched = issue(start, { type: "dispatchDrone" });

    expect(dispatched).not.toBe(start);
    expect(canDispatchDrone(dispatched)).toBe(false);
    expect(issue(dispatched, { type: "dispatchDrone" })).toBe(dispatched);

    const almost = runFor(dispatched, 249);

    expect(breachStatus(almost)).toBe("venting");

    const patched = step(almost);

    expect(breachStatus(patched)).toBe("patched");
    expect(breachTask(almost).state).toBe("open");
    expect(breachTask(patched).state).toBe("cleared");
    expect(canDispatchDrone(patched)).toBe(false);

    const recovered = runFor(patched, 30 * TICKS_PER_SECOND);

    expect(pressureOf(recovered, breachOf(start).roomId)).toBeGreaterThanOrEqual(0.5);

    const beforeDocking = runFor(patched, 149);
    const docked = step(beforeDocking);

    expect(beforeDocking.drones.some((drone) => drone.phase === "returning")).toBe(true);
    expect(docked.drones.every((drone) => drone.phase === "docked")).toBe(true);
  });

  test("a sealed breach can be patched with every door closed", () => {
    const sealed = seal(runFor(atBreach(), 10 * TICKS_PER_SECOND));
    const roomId = breachOf(sealed).roomId;

    expect(canDispatchDrone(sealed)).toBe(true);

    const patched = runFor(issue(sealed, { type: "dispatchDrone" }), 250);

    expect(breachStatus(patched)).toBe("patched");

    const recovered = runFor(patched, 30 * TICKS_PER_SECOND);

    for (const door of doorsOf(roomId)) {
      expect(recovered.doors[door.id].open).toBe(false);
    }

    expect(pressureOf(recovered, roomId)).toBeGreaterThanOrEqual(0.5);
  });
});

describe("failure", () => {
  test.each([1, 7, 42])("an ignored breach runs the air out (seed %i)", (seed) => {
    // About the breach alone: a fault left to short would kill crew first.
    withoutIncidents();

    const failed = runUntil(newWatch(seed), (current) => current.failure !== null);
    const secondsAfterBreach = (failed.tick - breachTask(failed).opensAt) / TICKS_PER_SECOND;

    expect(failed.failure).toBe("air-out");
    expect(secondsAfterBreach).toBeGreaterThanOrEqual(180);
    expect(secondsAfterBreach).toBeLessThanOrEqual(240);
    expect(failed.resources.food).toBeGreaterThanOrEqual(0);
    expect(failed.resources.water).toBeGreaterThanOrEqual(0);
    expect(failed.resources.fuel).toBeGreaterThanOrEqual(0);

    expect(step(failed)).toBe(failed);
    expect(canEndWatch(failed)).toBe(false);
    expect(canDispatchDrone(failed)).toBe(false);
    expect(issue(failed, { type: "dispatchDrone" })).toBe(failed);
    expect(issue(failed, { type: "toggleDoor", doorId: "corridor-galley" })).toBe(failed);
    expect(() => endWatch(failed)).toThrow();
  });

  test("everyone sealed in the breach dies: crew dead, air left", () => {
    const venting = runFor(atBreach(), 3 * TICKS_PER_SECOND);
    const trapped = edit(venting, (draft) => {
      for (const member of draft.crew) {
        placeIn(member, breachOf(draft).roomId);
      }
    });

    const failed = runUntil(seal(trapped), (current) => current.failure !== null, 200);

    expect(failed.failure).toBe("crew-dead");
    expect(failed.resources.airReserve).toBeGreaterThan(1_000);
  });

  test("sealing as the reserve runs out still fails the run, and can't end the watch first", () => {
    const venting = edit(atBreach(), (draft) => {
      draft.resources.airReserve = 0.01;
    });
    const sealed = seal(venting);

    expect(canEndWatch(sealed)).toBe(false);

    const next = step(sealed);

    expect(next.failure).toBe("air-out");
    expect(canEndWatch(next)).toBe(false);
  });

  test("a ship with nobody alive or no air starts the watch failed", () => {
    const handedOff = createShip(7);
    const nobody = startWatch({ ...handedOff, crew: [] }, 2);
    const noAir = startWatch(
      { ...handedOff, resources: { ...handedOff.resources, airReserve: 0 } },
      2,
    );

    expect(nobody.failure).toBe("crew-dead");
    expect(noAir.failure).toBe("air-out");

    for (const watch of [nobody, noAir]) {
      expect(watch.tick).toBe(0);
      expect(canEndWatch(watch)).toBe(false);
      expect(canDispatchDrone(watch)).toBe(false);
      expect(step(watch)).toBe(watch);
    }
  });
});

describe("crew", () => {
  test("someone sealed in a room without air dies after 10 s", () => {
    const venting = runFor(atBreach(), 3 * TICKS_PER_SECOND);
    const trapped = seal(
      edit(venting, (draft) => {
        placeIn(memberAt(draft, 0), breachOf(draft).roomId);
      }),
    );

    // 10 s at 10 ticks per second, pinned here rather than read from the sim.
    const almost = runFor(trapped, 99);

    expect(memberAt(almost, 0).alive).toBe(true);
    expect(memberAt(step(almost), 0).alive).toBe(false);
  });

  test("someone in a venting room flees to air even when nothing has power", () => {
    const start = edit(newWatch(), (draft) => {
      stageBreach(draft, "reactor");
      draft.resources.fuel = 0;
      placeIn(memberAt(draft, 0), "reactor");
    });

    const out = runUntil(
      start,
      (current) => memberAt(current, 0).roomId !== "reactor",
      5 * TICKS_PER_SECOND,
    );

    expect(memberAt(out, 0).alive).toBe(true);

    const sealed = runFor(seal(out), 30 * TICKS_PER_SECOND);

    expect(memberAt(sealed, 0).alive).toBe(true);
  });

  test("nobody heads into a venting room for a meal", () => {
    const start = edit(newWatch(), (draft) => {
      stageBreach(draft, "galley");
    });
    const venting = edit(runFor(start, 5 * TICKS_PER_SECOND), (draft) => {
      const member = memberAt(draft, 0);

      placeIn(member, "corridor");
      member.needs = { eat: 1, sleep: 0, work: 0 };
    });

    expect(pressureOf(venting, "galley")).toBeLessThan(0.5);
    expect(pressureOf(venting, "corridor")).toBeGreaterThanOrEqual(0.5);

    const next = step(venting);

    expect(memberAt(next, 0).activity).toBe("idle");
    expect(memberAt(next, 0).target).toBeNull();
  });

  test("a routine trip doesn't pass through a room without air", () => {
    function hungryForSleepInHydroponics(galleyAir: number): Watch {
      return edit(newWatch(), (draft) => {
        draft.rooms.galley.air = galleyAir;
        draft.doors["corridor-hydroponics"].open = false;

        const member = memberAt(draft, 0);

        placeIn(member, "hydroponics");
        member.needs = { eat: 0, sleep: 1, work: 0 };
      });
    }

    const throughFullGalley = step(hungryForSleepInHydroponics(32));

    expect(memberAt(throughFullGalley, 0).activity).toBe("walking");
    expect(memberAt(throughFullGalley, 0).route).toEqual([
      "galley-hydroponics",
      "corridor-galley",
      "corridor-quarters",
    ]);

    const throughEmptyGalley = step(hungryForSleepInHydroponics(0));

    expect(pressureOf(throughEmptyGalley, "hydroponics")).toBeGreaterThanOrEqual(0.5);
    expect(memberAt(throughEmptyGalley, 0).activity).toBe("idle");

    // Already on the way when the galley loses its air: they stop before it.
    const galleyLost = edit(throughFullGalley, (draft) => {
      draft.rooms.galley.air = 0;
    });
    const stopped = step(galleyLost);

    expect(memberAt(stopped, 0).activity).toBe("idle");
    expect(memberAt(stopped, 0).roomId).toBe("hydroponics");
  });

  test("cutting power to the room someone walks to sends them idle", () => {
    const tired = edit(newWatch(), (draft) => {
      const member = memberAt(draft, 0);

      placeIn(member, "corridor");
      member.needs = { eat: 0, sleep: 1, work: 0 };
    });

    const walking = step(tired);

    expect(memberAt(walking, 0).activity).toBe("walking");
    expect(memberAt(walking, 0).target?.roomId).toBe("quarters");

    const cut = step(issue(walking, { type: "toggleRoomPower", roomId: "quarters" }));

    expect(memberAt(cut, 0).activity).toBe("idle");
  });

  // Two crew in the galley mid-meal; everyone else is gone so nobody else eats.
  function twoAtDinner(change: (draft: Watch) => void): Watch {
    return edit(newWatch(), (draft) => {
      draft.rooms.hydroponics.powered = false;

      for (const [index, member] of draft.crew.entries()) {
        member.alive = index < 2;
      }

      for (const member of [memberAt(draft, 0), memberAt(draft, 1)]) {
        placeIn(member, "galley");
        member.activity = "eating";
        member.needs = { eat: 1, sleep: 0, work: 0 };
      }

      change(draft);
    });
  }

  const tickMeal = {
    food: EAT_FOOD_PER_SECOND / TICKS_PER_SECOND,
    water: EAT_WATER_PER_SECOND / TICKS_PER_SECOND,
  };

  test("the recycler returns 90% of a meal's water at once", () => {
    const dinner = twoAtDinner((draft) => {
      draft.resources.food = 100;
      draft.resources.water = tickMeal.water;
    });

    const next = step(dinner);

    expect(memberAt(next, 0).needs.eat).toBeLessThan(1);
    expect(memberAt(next, 1).needs.eat).toBeLessThan(1);
    expect(next.resources.water).toBeCloseTo(tickMeal.water * 0.81, 10);
  });

  test("the last portion goes to whoever is first in crew order", () => {
    const dinner = twoAtDinner((draft) => {
      draft.resources.food = tickMeal.food;
      draft.resources.water = 100;
    });

    const next = step(dinner);

    expect(next.resources.food).toBe(0);
    expect(memberAt(next, 0).activity).toBe("eating");
    expect(memberAt(next, 0).needs.eat).toBeLessThan(1);
    expect(memberAt(next, 1).activity).toBe("idle");
  });

  test("no water or no fuel stops a meal without taking anything", () => {
    const dry = twoAtDinner((draft) => {
      draft.resources.water = 0;
    });
    const dryNext = step(dry);

    expect(memberAt(dryNext, 0).activity).toBe("idle");
    expect(dryNext.resources.food).toBe(dry.resources.food);

    const lastFuel = twoAtDinner((draft) => {
      draft.resources.fuel = 0.0001;
    });
    const darkNext = step(lastFuel);

    expect(darkNext.resources.fuel).toBe(0);
    expect(memberAt(darkNext, 0).activity).toBe("idle");
    expect(darkNext.resources.food).toBe(lastFuel.resources.food);
    expect(darkNext.resources.water).toBe(lastFuel.resources.water);
  });
});

describe("deck", () => {
  test("the layout can't be changed from outside", () => {
    const galley = DECK.rooms.galley;
    const door = doorsOf("galley")[0];

    expect(() => {
      Object.assign(galley, { width: 32 });
    }).toThrow();
    expect(() => {
      Object.assign(DECK.rooms, { galley: { ...galley, width: 32 } });
    }).toThrow();
    expect(() => {
      Object.assign(door ?? {}, { x: 0 });
    }).toThrow();
    expect(() => {
      Object.assign(door?.rooms ?? [], { 0: "archive" });
    }).toThrow();
    expect(DECK.rooms.galley.width).toBe(8);
  });

  test("shared constants can't be changed from outside", () => {
    expect(() => {
      Object.assign(DRONE_PHASE_TICKS, { patching: 10 });
    }).toThrow();

    for (const ids of [ROOM_IDS, DOOR_IDS, SIDE_ROOM_IDS]) {
      expect(() => {
        Object.assign(ids, { 0: "corridor-archive" });
      }).toThrow();
    }

    expect(() => {
      Object.assign(SKILLS, { 0: "doctrine" });
    }).toThrow();
    expect(DRONE_PHASE_TICKS.patching).toBe(100);
  });
});

describe("offline rooms", () => {
  // Run 2's opening ship: hydroponics, the medbay and the archive offline.
  const opening = afterTheRay(createShip(2), 2);

  test("an offline room starts unpowered though its switch is on; the rest as the switches say", () => {
    const ship = { ...opening, roomPower: { ...opening.roomPower, galley: false } };
    const watch = startWatch(ship, 2);

    expect(ship.roomPower.hydroponics).toBe(true);

    for (const roomId of ROOM_IDS) {
      const isOffline = opening.roomCondition[roomId].status !== "online";

      expect(watch.rooms[roomId].powered).toBe(!isOffline && ship.roomPower[roomId]);
    }
  });

  test("its switch refuses: the same watch comes back", () => {
    const watch = startWatch(opening, 2);

    expect(issue(watch, { type: "toggleRoomPower", roomId: "hydroponics" })).toBe(watch);
    expect(issue(watch, { type: "toggleRoomPower", roomId: "galley" })).not.toBe(watch);
  });

  test("it draws no power", () => {
    const damaged = startWatch(opening, 2);
    const whole = startWatch({ ...opening, roomCondition: createShip(2).roomCondition }, 2);
    let offlineDraw = 0;

    for (const roomId of ROOM_IDS) {
      if (opening.roomCondition[roomId].status !== "online") {
        offlineDraw += DECK.rooms[roomId].powerDraw;
      }
    }

    expect(offlineDraw).toBeGreaterThan(0);
    expect(powerDraw(damaged)).toBe(powerDraw(whole) - offlineDraw);
  });

  test("endWatch hands back the rooms' condition, the systems and the corrupted records", () => {
    withoutIncidents();

    const ended = endWatch(patch(atBreachOf(startWatch(opening, 2, { breach: true }))));

    expect(ended.roomCondition).toEqual(opening.roomCondition);
    expect(ended.systems).toEqual(opening.systems);
    expect(ended.corrupted).toEqual(opening.corrupted);

    const expedition = endWatch(startWatch({ ...opening, expedition: "comet" }, 2));

    expect(expedition.roomCondition).toEqual(opening.roomCondition);
    expect(expedition.systems).toEqual(opening.systems);
    expect(expedition.corrupted).toEqual(opening.corrupted);
  });

  test("a breach in an offline room vents with someone inside, and stays unpowered once patched", () => {
    // A breach only opens in an online room; one that ran out has taken its
    // room offline, and the hole vents on. Staged here in run 2's offline medbay.
    const occupied = edit(startWatch(opening, 2), (draft) => {
      const [member] = draft.crew;

      if (member === undefined) {
        throw new Error("the opening has crew");
      }

      const { x, y, width, height } = DECK.rooms.medbay;

      member.roomId = "medbay";
      member.x = x + width / 2;
      member.y = y + height / 2;
      member.route = [];
      member.target = null;
    });
    // Shut in as the breach opens, so the occupant can't walk out.
    const breached = step(
      seal(
        edit(occupied, (draft) => {
          stageBreach(draft, "medbay");
        }),
      ),
    );

    expect(breachOf(breached).roomId).toBe("medbay");
    expect(breachStatus(breached)).toBe("sealed");

    const sealed = breached;
    const vented = runFor(sealed, 5 * TICKS_PER_SECOND);

    expect(pressureOf(vented, "medbay")).toBeLessThan(pressureOf(breached, "medbay"));
    expect(vented.crew[0]?.roomId).toBe("medbay");
    expect(vented.crew[0]?.ticksWithoutAir).toBeGreaterThan(0);

    let watch = runFor(issue(vented, { type: "dispatchDrone" }), 250);

    expect(breachStatus(watch)).toBe("patched");

    // Sealed, patched and unpowered: no vent drains the medbay and nothing tops
    // it back up.
    const afterPatch = pressureOf(watch, "medbay");
    const patchTick = watch.tick;

    for (let count = 0; count < 30 * TICKS_PER_SECOND; count += 1) {
      watch = step(watch);
      expect(watch.rooms.medbay.powered).toBe(false);
      expect(pressureOf(watch, "medbay")).toBe(afterPatch);
    }

    expect(watch.tick).toBe(patchTick + 30 * TICKS_PER_SECOND);
  });
});

describe("between watches", () => {
  test("createShip is seeded: ten distinct people, ids from crew-1", () => {
    const ship = createShip(5);

    expect(createShip(5)).toEqual(ship);
    expect(ship.crew.map((person) => person.id)).toEqual([
      "crew-1",
      "crew-2",
      "crew-3",
      "crew-4",
      "crew-5",
      "crew-6",
      "crew-7",
      "crew-8",
      "crew-9",
      "crew-10",
    ]);
    expect(new Set(ship.crew.map((person) => person.name)).size).toBe(10);
    expect(ship.nextCrewNumber).toBe(11);
  });

  test("a watch carries the distance to the star through unchanged", () => {
    // Not the fresh ship's 40, so a handoff that resets it can't pass.
    const ship = { ...createShip(7), distance: 13 };
    const watch = startWatch(ship, 7, { breach: true });

    expect(watch.distance).toBe(13);

    const sealed = patch(atBreachOf(watch));

    expect(endWatch(sealed).distance).toBe(13);
  });

  test("a watch carries the cryo bank through unchanged", () => {
    withoutIncidents();

    // Not the fresh ship's bank, so a handoff that rebuilds it can't pass.
    const fresh = createShip(7);
    const cryo = { sleepers: fresh.cryo.sleepers.slice(1), embryos: 17 };
    const breachShip = { ...fresh, cryo };
    const breachWatch = startWatch(breachShip, 7, { breach: true });

    expect(breachWatch.cryo).toEqual(cryo);

    const sealed = patch(atBreachOf(breachWatch));

    expect(endWatch(sealed).cryo).toEqual(cryo);

    const expeditionWatch = startWatch({ ...breachShip, expedition: "comet" }, 7);

    expect(endWatch(expeditionWatch).cryo).toEqual(cryo);
  });

  test("a watch carries the gene pool through unchanged", () => {
    withoutIncidents();

    // Not the fresh ship's 60, so a handoff that resets it can't pass.
    const ship = { ...createShip(7), genePool: 23 };
    const breachWatch = startWatch(ship, 7, { breach: true });

    expect(breachWatch.genePool).toBe(23);

    const sealed = patch(atBreachOf(breachWatch));

    expect(endWatch(sealed).genePool).toBe(23);

    const expeditionWatch = startWatch({ ...ship, expedition: "comet" }, 7);

    expect(endWatch(expeditionWatch).genePool).toBe(23);
  });

  test("End watch waits on the breach: pending, venting or sealed", () => {
    withoutIncidents();

    expect(canEndWatch(newWatch())).toBe(false);
    expect(() => endWatch(newWatch())).toThrow();
    expect(canEndWatch(atBreach())).toBe(false);
    expect(canEndWatch(seal(atBreach()))).toBe(false);
    expect(canEndWatch(patch(atBreach()))).toBe(true);
  });

  test("a breach left to run out loses its room: offline, unpowered, switch refused, handed back offline", () => {
    withoutIncidents();

    const sealed = seal(atBreach());
    const roomId = breachOf(sealed).roomId;

    expect(breachTask(sealed)).toMatchObject({ state: "open", clock: 90 * TICKS_PER_SECOND });

    const almost = runFor(sealed, 90 * TICKS_PER_SECOND - 1);

    expect(breachTask(almost)).toMatchObject({ state: "open", clock: 1 });
    expect(almost.roomCondition[roomId]).toEqual({ status: "online" });
    expect(canEndWatch(almost)).toBe(false);

    const lost = step(almost);

    expect(breachTask(lost).state).toBe("escalated");
    expect(lost.roomCondition[roomId]).toEqual({ status: "offline" });
    expect(lost.rooms[roomId].powered).toBe(false);
    expect(issue(lost, { type: "toggleRoomPower", roomId })).toBe(lost);
    expect(canEndWatch(lost)).toBe(true);
    // The hole vents on until a drone patches it.
    expect(breachStatus(lost)).toBe("sealed");
    expect(canDispatchDrone(lost)).toBe(true);

    const late = patch(lost);

    expect(breachStatus(late)).toBe("patched");
    expect(breachTask(late).state).toBe("escalated");

    // With a door reopened, the unpatched hole still vents the deck's air to
    // space; once patched, the lost room only shares the deck's air.
    const [door] = doorsOf(roomId);

    if (door === undefined) {
      throw new Error("the breach room has no door");
    }

    const reserveLoss = (watch: Watch): number => {
      const opened = issue(watch, { type: "toggleDoor", doorId: door.id });

      return (
        opened.resources.airReserve - runFor(opened, 20 * TICKS_PER_SECOND).resources.airReserve
      );
    };

    expect(reserveLoss(lost)).toBeGreaterThan(2 * reserveLoss(late));
    expect(late.roomCondition[roomId]).toEqual({ status: "offline" });
    expect(endWatch(late).roomCondition[roomId]).toEqual({ status: "offline" });
  });

  test("a breach left open to run out ends the watch still venting, its room handed back offline", () => {
    withoutIncidents();

    const open = atBreach();
    const roomId = breachOf(open).roomId;
    const lost = runFor(open, 90 * TICKS_PER_SECOND);

    expect(lost.failure).toBeNull();
    expect(breachTask(lost).state).toBe("escalated");
    expect(breachStatus(lost)).toBe("venting");
    expect(canEndWatch(lost)).toBe(true);
    expect(endWatch(lost).roomCondition[roomId]).toEqual({ status: "offline" });
  });

  test("a patch on the clock's last tick saves the room", () => {
    withoutIncidents();

    const sealed = seal(atBreach());
    const roomId = breachOf(sealed).roomId;
    // Dispatched 250 ticks before the clock's last tick: the patch lands on it.
    const dispatched = issue(runFor(sealed, 90 * TICKS_PER_SECOND - 250), {
      type: "dispatchDrone",
    });
    const before = runFor(dispatched, 249);

    expect(breachTask(before)).toMatchObject({ state: "open", clock: 1 });

    const saved = step(before);

    expect(breachStatus(saved)).toBe("patched");
    expect(breachTask(saved).state).toBe("cleared");
    expect(saved.roomCondition[roomId]).toEqual({ status: "online" });
    expect(canEndWatch(saved)).toBe(true);
  });

  test("ending as the patch lands hands off crew trapped inside alive; a tick later they are lost", () => {
    withoutIncidents();

    const patched = patch(seal(atBreach()));
    const trapped = edit(patched, (draft) => {
      const member = memberAt(draft, 0);

      placeIn(member, breachOf(draft).roomId);
      member.ticksWithoutAir = 99;
      placeIn(memberAt(draft, 1), "corridor");
    });
    const id = memberAt(trapped, 0).id;
    const survivor = memberAt(trapped, 1).id;
    const endedAtOnce = endWatch(trapped).crew.map((person) => person.id);
    const endedTickLater = endWatch(step(trapped)).crew.map((person) => person.id);

    expect(endedAtOnce).toContain(id);
    expect(endedTickLater).not.toContain(id);
    expect(endedTickLater).toContain(survivor);
  });

  test("End watch waits for a dispatched drone's patch; the next watch's drones start docked", () => {
    withoutIncidents();

    const enRoute = runFor(issue(seal(atBreach()), { type: "dispatchDrone" }), 10);

    expect(canEndWatch(enRoute)).toBe(false);

    const patched = runFor(enRoute, 240);

    expect(canEndWatch(patched)).toBe(true);
    expect(patched.drones.some((drone) => drone.phase === "returning")).toBe(true);
    expect(startWatch(endWatch(patched), 3).drones.every((drone) => drone.phase === "docked")).toBe(
      true,
    );
  });

  test("ids survive deaths, births and both conversions", () => {
    withoutIncidents();

    const patched = runFor(issue(atBreach(), { type: "dispatchDrone" }), 250);
    const withDeath = edit(patched, (draft) => {
      memberAt(draft, 9).alive = false;
    });
    const ship = endWatch(withDeath);

    expect(ship.crew.map((person) => person.id)).not.toContain(memberAt(withDeath, 9).id);
    expect(ship.nextCrewNumber).toBe(11);

    ship.crew.push({
      id: "crew-11",
      name: "Child",
      age: 0,
      skill: null,
      origin: "shipborn",
      integrated: true,
    });
    ship.nextCrewNumber = 12;

    const next = startWatch(ship, 8, { breach: true });
    const child = next.crew.find((member) => member.id === "crew-11");

    expect(child?.needs.work).toBe(0);

    const after = endWatch(patch(atBreachOf(next)));

    expect(after.crew.map((person) => person.id)).toContain("crew-11");
    expect(after.nextCrewNumber).toBe(12);
  });

  test("earthborn and integration marks survive a watch", () => {
    withoutIncidents();

    const ship = endWatch(patch(atBreach()));
    const [first, second] = ship.crew;

    if (first === undefined || second === undefined) {
      throw new Error("need two crew");
    }

    first.origin = "earthborn";
    first.integrated = false;
    second.origin = "earthborn";
    second.integrated = true;

    const after = endWatch(patch(atBreachOf(startWatch(ship, 8, { breach: true }))));

    expect(after.crew.find((person) => person.id === first.id)).toMatchObject({
      origin: "earthborn",
      integrated: false,
    });
    expect(after.crew.find((person) => person.id === second.id)).toMatchObject({
      origin: "earthborn",
      integrated: true,
    });
    expect(after.crew.filter((person) => person.origin === "shipborn")).toHaveLength(
      ship.crew.length - 2,
    );
  });

  test("ships and watches never share objects", () => {
    const ship = createShip(3);
    const watch = startWatch(ship, 3);
    const firstSkill = ship.crew[0]?.skill?.level;

    const member = memberAt(watch, 0);

    if (member.skill !== null) {
      member.skill.level = -1;
    }

    expect(ship.crew[0]?.skill?.level).toBe(firstSkill);

    withoutIncidents();

    const patched = patch(atBreach());
    const handedOff = endWatch(patched);
    const kept = structuredClone(patched);

    for (const person of handedOff.crew) {
      person.age += 20;
    }

    handedOff.resources.fuel = 0;
    expect(patched).toEqual(kept);
  });
});

describe("watch kinds", () => {
  test("a ship with a target starts an expedition watch with no breach", () => {
    const watch = startWatch({ ...createShip(7), expedition: "derelict-probe" }, 7);

    expect(watch.breach).toBeNull();
    expect(watch.expedition?.target).toBe("derelict-probe");
    expect(watch.expedition?.inRangeTick).toBeGreaterThanOrEqual(200);
    expect(watch.expedition?.inRangeTick).toBeLessThanOrEqual(400);
    expect(breachStatus(watch)).toBe("none");
    expect(watch.crew.every((member) => member.eva === null)).toBe(true);
  });

  test("when the target comes in range follows the watch seed, from 20 s to 40 s", () => {
    const ship = { ...createShip(7), expedition: "comet" as const };
    const ticks = new Set<number>();

    for (let seed = 1; seed <= 20; seed += 1) {
      const tick = startWatch(ship, seed).expedition?.inRangeTick ?? -1;

      expect(tick).toBeGreaterThanOrEqual(200);
      expect(tick).toBeLessThanOrEqual(400);
      ticks.add(tick);
    }

    // Twenty seeds over a 201-tick window give more than a handful of ticks.
    expect(ticks.size).toBeGreaterThan(5);
  });

  test("an expedition watch never breaches", () => {
    const watch = runFor(startWatch({ ...createShip(7), expedition: "comet" }, 7), 1_000);

    expect(watch.breach).toBeNull();
    expect(watch.failure).toBeNull();
    expect(Object.values(watch.rooms).every((room) => room.air > 0)).toBe(true);
  });

  test("an expedition watch has no breach even when a test forces one", () => {
    const watch = startWatch({ ...createShip(7), expedition: "comet" }, 7, { breach: true });

    expect(watch.breach).toBeNull();
    expect(watch.tasks.some((task) => task.kind === "breach")).toBe(false);
  });

  test("the target lasts one watch; a recovered record is handed back", () => {
    withoutIncidents();

    const watch = startWatch({ ...createShip(7), expedition: "derelict-probe" }, 7);
    const ship = endWatch({ ...watch, recoveredRecord: true });

    expect(ship.expedition).toBeNull();
    expect(ship.recoveredRecord).toBe(true);
    expect(endWatch(patch(atBreach())).recoveredRecord).toBe(false);
  });
});

function atBreachOf(watch: Watch): Watch {
  return runUntil(watch, (current) => breachStatus(current) !== "pending");
}
