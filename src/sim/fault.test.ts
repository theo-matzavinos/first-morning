import { afterEach, describe, expect, test, vi } from "vitest";

import { SIDE_ROOM_IDS, type RoomId } from "./deck";
import {
  addTask,
  afterTheRay,
  canEndWatch,
  canSendCrew,
  canToggleRoomPower,
  createShip,
  DECK,
  doorsOf,
  endWatch,
  FAULT,
  isRoomPowered,
  isRoomShorted,
  isRoomTripped,
  issue,
  powerDraw,
  startWatch,
  step,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type Ship,
  type Task,
  type Watch,
} from "./index";
import { nextFloat, toSeed, type RngSource } from "./rng";
import { respondToIncidents, stageBreach } from "./testing";

afterEach(() => {
  vi.restoreAllMocks();
});

const RUNS = Array.from({ length: 400 }, (_, index) => index + 1);

// A run's opening ship: the drive and navigation damaged, the hydroponics
// room, the medbay and the archive offline.
function opening(run: number): Ship {
  return afterTheRay(createShip(run), run);
}

function faultsOf(watch: Watch): Task[] {
  const faults: Task[] = [];

  for (const task of watch.tasks) {
    if (task.kind === "fault") {
      faults.push(task);
    }
  }

  return faults;
}

function stepUntil(watch: Watch, isDone: (current: Watch) => boolean): Watch {
  let current = watch;

  for (let count = 0; count < 3_000 && !isDone(current); count += 1) {
    current = step(current);
  }

  expect(isDone(current)).toBe(true);

  return current;
}

describe("seeding", () => {
  test("draws only from the task stream: the watch's own stream, crew and rooms are as without faults", () => {
    // Compared seeding alone: no fallback fills the watch without faults.
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
    vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);

    let seeded = 0;

    for (const run of RUNS.slice(0, 50)) {
      const withFaults = startWatch(opening(run), run);
      const seed = vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
      const without = startWatch(opening(run), run);

      seed.mockRestore();
      seeded += faultsOf(withFaults).length;

      // The roll for a power trip is drawn in every watch, from the task stream.
      expect(withFaults.taskRng).not.toBe(without.taskRng);
      expect(withFaults.rng).toBe(without.rng);
      expect(withFaults.crew).toEqual(without.crew);
      expect(withFaults.rooms).toEqual(without.rooms);
      expect(withFaults.breach).toEqual(without.breach);
    }

    expect(seeded).toBeGreaterThan(0);
  });

  test("each fault is pending with its full clock, opening 20 to 120 s in, in a room of its own", () => {
    for (const run of RUNS) {
      const faults = faultsOf(startWatch(opening(run), run));
      const rooms = new Set<RoomId>();

      for (const fault of faults) {
        expect(fault).toMatchObject({ state: "pending", work: 0, clock: 45 * TICKS_PER_SECOND });
        expect(fault.opensAt).toBeGreaterThanOrEqual(20 * TICKS_PER_SECOND);
        expect(fault.opensAt).toBeLessThanOrEqual(120 * TICKS_PER_SECOND);
        rooms.add(fault.roomId);
      }

      expect(rooms.size).toBe(faults.length);
    }
  });

  test("a damaged drive sparks in the reactor; navigation and power trips in an online, switched-on side room", () => {
    for (const run of RUNS) {
      const ray = opening(run);
      // The galley switched off: online, but nothing to trip.
      const ship: Ship = { ...ray, roomPower: { ...ray.roomPower, galley: false } };

      for (const fault of faultsOf(startWatch(ship, run))) {
        const room = fault.roomId;

        expect(ship.roomCondition[room].status).toBe("online");
        expect(ship.roomPower[room]).toBe(true);
        expect(SIDE_ROOM_IDS).toContain(room);

        if (fault.subject === "drive") {
          expect(room).toBe("reactor");
        }
      }
    }
  });

  test("never in this watch's breach room, which has no air to work in once it opens", () => {
    let seeded = 0;
    let inReactor = 0;

    for (const run of RUNS) {
      const watch = startWatch(opening(run), run, { breach: true });
      const breachRoom = watch.breach?.roomId;

      for (const fault of faultsOf(watch)) {
        seeded += 1;

        expect(fault.roomId).not.toBe(breachRoom);

        if (breachRoom === "reactor") {
          expect(fault.subject).not.toBe("drive");
        }
      }

      if (breachRoom === "reactor") {
        inReactor += 1;
      }
    }

    expect(seeded).toBeGreaterThan(0);
    expect(inReactor).toBeGreaterThan(0);
  });

  test("a ship whose systems work rolls only the power trip", () => {
    let trips = 0;

    for (const run of RUNS) {
      const faults = faultsOf(startWatch(createShip(run), run));

      expect(faults.length).toBeLessThanOrEqual(1);

      for (const fault of faults) {
        expect(fault.subject).toBeNull();
        trips += 1;
      }
    }

    expect(trips).toBeGreaterThan(0);
  });

  test("with no room left to fault the watch still starts, with none", () => {
    const ship = opening(1);
    const allOff: Ship = {
      ...ship,
      roomPower: { ...ship.roomPower, quarters: false, galley: false, reactor: false },
    };

    for (const run of RUNS.slice(0, 50)) {
      expect(faultsOf(startWatch(allOff, run))).toEqual([]);
    }

    // Every roll is still drawn, so the kinds seeded after faults draw as they
    // would with rooms to fault: the drive's, navigation's and the power trip's.
    const seed = FAULT.seed;

    if (seed === undefined) {
      throw new Error("faults seed");
    }

    for (const run of RUNS.slice(0, 50)) {
      const source: RngSource = { rng: toSeed(run) };
      const threeDraws: RngSource = { rng: toSeed(run) };

      expect(seed(allOff, source, { breachRoom: null })).toEqual([]);

      nextFloat(threeDraws);
      nextFloat(threeDraws);
      nextFloat(threeDraws);

      expect(source.rng).toBe(threeDraws.rng);
    }

    // Only the reactor left: the drive's fault takes it and the other rolls
    // find nothing.
    const reactorOnly: Ship = { ...allOff, roomPower: { ...allOff.roomPower, reactor: true } };

    for (const run of RUNS.slice(0, 50)) {
      const faults = faultsOf(startWatch(reactorOnly, run));

      expect(faults.length).toBeLessThanOrEqual(1);
    }
  });

  test("the rolls land near 1 in 2 for each damaged system and 1 in 3 for a power trip", () => {
    const counts = { drive: 0, navigation: 0, trip: 0 };
    const runs = Array.from({ length: 2_000 }, (_, index) => index + 1);

    for (const run of runs) {
      // Every side room online, so only the rolls decide.
      const ship: Ship = { ...opening(run), roomCondition: createShip(run).roomCondition };

      for (const fault of faultsOf(startWatch(ship, run))) {
        if (fault.subject === "drive") {
          counts.drive += 1;
        } else if (fault.subject === "navigation") {
          counts.navigation += 1;
        } else {
          counts.trip += 1;
        }
      }
    }

    expect(counts.drive / runs.length).toBeCloseTo(1 / 2, 1);
    expect(counts.navigation / runs.length).toBeCloseTo(1 / 2, 1);
    expect(counts.trip / runs.length).toBeCloseTo(1 / 3, 1);
  });
});

describe("the task", () => {
  // The first opening watch that seeds a fault, past that fault's opening.
  function openFault(): { watch: Watch; fault: Task } {
    const run = RUNS.find(
      (candidate) => faultsOf(startWatch(opening(candidate), candidate)).length > 0,
    );

    if (run === undefined) {
      throw new Error("expected a run whose opening watch seeds a fault");
    }

    const start = startWatch(opening(run), run);
    const [first] = faultsOf(start);

    if (first === undefined) {
      throw new Error("expected a fault");
    }

    const watch = stepUntil(start, (current) => current.tick >= first.opensAt);
    const fault = watch.tasks.find((task) => task.id === first.id);

    if (fault === undefined) {
      throw new Error("expected the fault to stay listed");
    }

    return { watch, fault };
  }

  test("only engineers can be sent", () => {
    const { watch, fault } = openFault();

    expect(fault.state).toBe("open");

    for (const member of watch.crew) {
      const isEngineer = member.skill?.kind === "engineering";

      expect(canSendCrew(watch, fault.id, [member.id])).toBe(isEngineer && member.alive);
    }
  });

  test("its label names what sparked, and a power trip", () => {
    const { watch, fault } = openFault();
    const label = FAULT.label;

    if (label === undefined) {
      throw new Error("the fault kind has a label");
    }

    expect(label({ ...fault, subject: "drive" }, watch)).toBe("drive sparks");
    expect(label({ ...fault, subject: "navigation" }, watch)).toBe("navigation sparks");
    expect(label({ ...fault, subject: null }, watch)).toBe("power trip");
  });
});

// Watch 1 of a fresh ship, without its own faults, with one fault open in
// `roomId` at the room's middle: a test-owned draft (Watch is plain data).
// An expedition watch, so no breach shares the task list, and no fallback
// trip: the fault is task-1.
function withOpenFault(roomId: RoomId): Watch {
  const seed = vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
  const fallback = vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
  const watch = structuredClone(startWatch({ ...createShip(1), expedition: "comet" }, 1));

  seed.mockRestore();
  fallback.mockRestore();

  const room = DECK.rooms[roomId];

  addTask(
    watch.tasks,
    {
      kind: "fault",
      roomId,
      x: room.x + room.width / 2,
      y: room.y + room.height / 2,
      opensAt: 0,
      subject: null,
    },
    0,
  );

  return watch;
}

function closeDoorsOf(watch: Watch, roomId: RoomId): Watch {
  let current = watch;

  for (const door of doorsOf(roomId)) {
    if (current.doors[door.id].open) {
      current = issue(current, { type: "toggleDoor", doorId: door.id });
    }
  }

  return current;
}

describe("an open fault trips its room", () => {
  test("unpowered whatever its switch says: no draw, and no life support", () => {
    const tripped = closeDoorsOf(withOpenFault("galley"), "galley");
    const control = structuredClone(tripped);

    control.tasks = [];

    expect(tripped.rooms.galley.powered).toBe(true);
    expect(isRoomTripped(tripped, "galley")).toBe(true);
    expect(isRoomPowered(tripped, "galley")).toBe(false);
    expect(powerDraw(tripped)).toBe(powerDraw(control) - DECK.rooms.galley.powerDraw);

    // Half its air gone: life support refills the control's, not the tripped one's.
    tripped.rooms.galley.air /= 2;
    control.rooms.galley.air /= 2;

    expect(step(tripped).rooms.galley.air).toBe(tripped.rooms.galley.air);
    expect(step(control).rooms.galley.air).toBeGreaterThan(control.rooms.galley.air);
  });

  test("a meal in it stops: whoever is eating there goes idle, still hungry", () => {
    const tripped = withOpenFault("galley");
    const [member] = tripped.crew;

    if (member === undefined) {
      throw new Error("expected a crew member");
    }

    const room = DECK.rooms.galley;
    const spot = { roomId: "galley" as const, x: room.x + 2, y: room.y + 2 };

    Object.assign(member, spot, { activity: "eating", target: spot, route: [] });
    member.needs.eat = 0.8;

    const control = structuredClone(tripped);

    control.tasks = [];

    const fed = step(control);
    const stopped = step(tripped);

    expect(fed.crew[0]?.activity).toBe("eating");
    expect(fed.crew[0]?.needs.eat).toBeLessThan(0.8);
    expect(stopped.crew[0]?.activity).toBe("idle");
    expect(stopped.crew[0]?.needs.eat).toBeGreaterThanOrEqual(0.8);
    // The meal the control ate, the tripped galley never served.
    expect(stopped.resources.food).toBeGreaterThan(fed.resources.food);
  });

  test("its power switch refuses", () => {
    const tripped = withOpenFault("galley");

    expect(canToggleRoomPower(tripped, "galley")).toBe(false);
    expect(issue(tripped, { type: "toggleRoomPower", roomId: "galley" })).toBe(tripped);
    // Another room's switch still flips.
    expect(issue(tripped, { type: "toggleRoomPower", roomId: "quarters" })).not.toBe(tripped);
  });

  test("an engineer's last tick of work lights it again, as its switch says", () => {
    const tripped = withOpenFault("galley");
    const [fault] = tripped.tasks;
    const [member] = tripped.crew;

    if (fault === undefined || member === undefined) {
      throw new Error("expected the fault and a crew member");
    }

    member.skill = { kind: "engineering", level: 0.5 };
    fault.work = FAULT.work - 1;

    const sent = structuredClone(
      issue(tripped, { type: "sendCrew", taskId: fault.id, crewIds: [member.id] }),
    );
    const onSlot = sent.crew[0];

    if (onSlot === undefined || onSlot.target === null) {
      throw new Error("expected the engineer on their way to a slot");
    }

    onSlot.roomId = onSlot.target.roomId;
    onSlot.x = onSlot.target.x;
    onSlot.y = onSlot.target.y;

    const fixed = step(sent);

    expect(fixed.tasks[0]?.state).toBe("done");
    expect(isRoomTripped(fixed, "galley")).toBe(false);
    expect(isRoomPowered(fixed, "galley")).toBe(true);
    expect(issue(fixed, { type: "toggleRoomPower", roomId: "galley" }).rooms.galley.powered).toBe(
      false,
    );
  });
});

describe("a neglected fault shorts its room", () => {
  // A comet watch (no breach) with only this fault, one tick from running out.
  function aboutToShort(): Watch {
    const seed = vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
    const fallback = vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
    const watch = structuredClone(startWatch({ ...createShip(1), expedition: "comet" }, 1));

    seed.mockRestore();
    fallback.mockRestore();

    const room = DECK.rooms.galley;
    const fault = addTask(
      watch.tasks,
      {
        kind: "fault",
        roomId: "galley",
        x: room.x + 2,
        y: room.y + 2,
        opensAt: 0,
        subject: null,
      },
      0,
    );

    fault.clock = 1;

    return watch;
  }

  test("on the snapshot it runs out the room is airless and shorted, and End watch opens", () => {
    const watch = aboutToShort();

    expect(canEndWatch(watch)).toBe(false);

    const shorted = step(watch);

    expect(shorted.tasks[0]?.state).toBe("escalated");
    expect(shorted.rooms.galley.air).toBe(0);
    expect(isRoomShorted(shorted, "galley")).toBe(true);
    expect(isRoomPowered(shorted, "galley")).toBe(false);
    expect(canToggleRoomPower(shorted, "galley")).toBe(false);
    expect(canEndWatch(shorted)).toBe(true);
    // The switch is handed back as it stood: the turn never sees the short.
    expect(endWatch(shorted).roomPower.galley).toBe(true);
  });

  test("ending on that snapshot hands back the same ship as a fault with a tick to spare", () => {
    const shorted = step(aboutToShort());
    const spare = aboutToShort();
    const [spareFault] = spare.tasks;

    if (spareFault === undefined) {
      throw new Error("expected the fault");
    }

    spareFault.clock = 2;

    const stillOpen = step(spare);

    expect(stillOpen.tasks[0]?.state).toBe("open");

    // Closed by hand so End watch accepts it; the handoff reads no task.
    const [openFault] = stillOpen.tasks;

    if (openFault === undefined) {
      throw new Error("expected the fault");
    }

    openFault.state = "done";

    // No reserve, fuel or crew is spent by the short itself.
    expect(endWatch(shorted)).toEqual(endWatch(stillOpen));
  });

  test("the next tick, whoever is inside flees and an open door lets the deck's air in", () => {
    const watch = aboutToShort();
    const [member] = watch.crew;

    if (member === undefined) {
      throw new Error("expected a crew member");
    }

    Object.assign(member, { roomId: "galley", x: 10, y: 2, activity: "idle", target: null });

    const shorted = step(watch);
    const after = step(shorted);

    expect(after.crew[0]?.activity).toBe("fleeing");
    expect(after.rooms.corridor.air).toBeLessThan(shorted.rooms.corridor.air);
    expect(after.rooms.galley.air).toBeGreaterThan(0);
  });

  test("it vents at the breach's rate, doors closed or not, where a switched-off room keeps its air", () => {
    const shorted = closeDoorsOf(aboutToShort(), "galley");
    const [fault] = shorted.tasks;

    if (fault === undefined) {
      throw new Error("expected the fault");
    }

    fault.state = "escalated";
    fault.clock = 0;

    // The same watch with the galley breached instead, and with it switched off.
    const breached = structuredClone(shorted);

    breached.tasks = [];
    stageBreach(breached, "galley");

    const switchedOff = structuredClone(shorted);

    switchedOff.tasks = [];
    switchedOff.rooms.galley.powered = false;

    // Both: one vent, not two.
    const both = structuredClone(shorted);

    stageBreach(both, "galley");

    const full = shorted.rooms.galley.air;

    expect(step(shorted).rooms.galley.air).toBeLessThan(full);
    expect(step(shorted).rooms.galley.air).toBe(step(breached).rooms.galley.air);
    expect(step(both).rooms.galley.air).toBe(step(breached).rooms.galley.air);
    expect(step(switchedOff).rooms.galley.air).toBe(full);

    // Patching the breach leaves the short venting.
    const patched = structuredClone(both);

    if (patched.breach !== null) {
      patched.breach.patched = true;
    }

    expect(step(patched).rooms.galley.air).toBe(step(shorted).rooms.galley.air);
  });

  test("the scripted player seals a shorted room only once nobody alive is inside", () => {
    const shorted = structuredClone(step(aboutToShort()));
    const [member] = shorted.crew;

    if (member === undefined) {
      throw new Error("expected a crew member");
    }

    const galleyDoors = doorsOf("galley");

    function openDoors(watch: Watch): number {
      let open = 0;

      for (const door of galleyDoors) {
        if (watch.doors[door.id].open) {
          open += 1;
        }
      }

      return open;
    }

    expect(openDoors(shorted)).toBe(galleyDoors.length);

    // One crew member in the galley, the rest in the corridor.
    for (const other of shorted.crew) {
      other.roomId = "corridor";
    }

    // Someone alive inside: the doors stay open for them to leave by.
    member.roomId = "galley";

    expect(openDoors(respondToIncidents(shorted))).toBe(galleyDoors.length);

    // Only the dead inside: sealed.
    const dead = structuredClone(shorted);
    const [corpse] = dead.crew;

    if (corpse !== undefined) {
      corpse.alive = false;
    }

    expect(openDoors(respondToIncidents(dead))).toBe(0);

    // Out in the corridor: sealed.
    const left = structuredClone(shorted);
    const [walker] = left.crew;

    if (walker !== undefined) {
      walker.roomId = "corridor";
    }

    expect(openDoors(respondToIncidents(left))).toBe(0);
  });
});
