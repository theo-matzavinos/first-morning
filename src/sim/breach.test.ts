import { afterEach, describe, expect, test, vi } from "vitest";

import { breachTask, rollBreach } from "./breach";
import { ROOM_IDS, SIDE_ROOM_IDS, type RoomId } from "./deck";
import {
  afterTheRay,
  breachStatus,
  canDispatchDrone,
  canEndWatch,
  canSendCrew,
  createShip,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type Ship,
  type Watch,
} from "./index";
import { nextFloat, toSeed, type RngSource } from "./rng";
import { isIncident, TASK_SALT } from "./tasks";
import { breachOf } from "./testing";

const RUNS = Array.from({ length: 400 }, (_, index) => index + 1);

afterEach(() => {
  vi.restoreAllMocks();
});

function withRooms(ship: Ship, offline: readonly RoomId[]): Ship {
  const roomCondition = { ...ship.roomCondition };

  for (const roomId of offline) {
    roomCondition[roomId] = { status: "offline" };
  }

  return { ...ship, roomCondition };
}

function runFor(watch: Watch, ticks: number): Watch {
  let current = watch;

  for (let count = 0; count < ticks; count += 1) {
    current = step(current);
  }

  return current;
}

describe("rolling a breach", () => {
  test("its first draw hits under 1 in 5, plus 1 in 10 for each room that isn't online", () => {
    const ray = afterTheRay(createShip(1), 1);
    const ships: [Ship, number][] = [
      [createShip(1), 1 / 5],
      [ray, 1 / 5 + 3 / 10],
      [withRooms(createShip(1), ["galley"]), 1 / 5 + 1 / 10],
    ];

    for (const [ship, chance] of ships) {
      for (const run of RUNS) {
        const replay: RngSource = { rng: toSeed(run) };

        expect(rollBreach(ship, { rng: toSeed(run) }) !== null, `run ${run}`).toBe(
          nextFloat(replay) < chance,
        );
      }
    }
  });

  test("a healthy hull breaches about 1 in 5 watches, the ray's about 1 in 2", () => {
    // The roll's own rate: no fallback breach for a watch nothing else filled.
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);

    let healthy = 0;
    let damaged = 0;

    for (const run of RUNS) {
      if (startWatch(createShip(run), run).breach !== null) {
        healthy += 1;
      }

      if (startWatch(afterTheRay(createShip(run), run), run).breach !== null) {
        damaged += 1;
      }
    }

    expect(healthy / RUNS.length).toBeGreaterThan(0.15);
    expect(healthy / RUNS.length).toBeLessThan(0.25);
    expect(damaged / RUNS.length).toBeGreaterThan(0.43);
    expect(damaged / RUNS.length).toBeLessThan(0.57);
  });

  test("it hits a side room online or awaiting commissioning, opening 30 s to 90 s in", () => {
    // The ray left hydroponics, the medbay and the archive offline: a turn has
    // paid for hydroponics' repair, the medbay's is under way.
    const after = afterTheRay(createShip(1), 1);
    const ray: Ship = {
      ...after,
      roomCondition: {
        ...after.roomCondition,
        hydroponics: { status: "awaiting-commission" },
        medbay: { status: "repairing", progress: 0.5 },
      },
    };
    const hit = new Set<RoomId>();

    for (const run of RUNS) {
      const seed = rollBreach(ray, { rng: toSeed(run) }, { force: true });

      if (seed === null) {
        throw new Error(`run ${run}: a forced breach on the ray's ship`);
      }

      expect(SIDE_ROOM_IDS).toContain(seed.roomId);
      expect(["online", "awaiting-commission"]).toContain(ray.roomCondition[seed.roomId].status);
      expect(seed.opensAt).toBeGreaterThanOrEqual(30 * TICKS_PER_SECOND);
      expect(seed.opensAt).toBeLessThanOrEqual(90 * TICKS_PER_SECOND);
      hit.add(seed.roomId);
    }

    expect([...hit].sort()).toEqual(["galley", "hydroponics", "quarters", "reactor"]);
  });

  test("with no side room online or awaiting commissioning nothing is placed, even forced", () => {
    const ship = withRooms(createShip(1), SIDE_ROOM_IDS);

    for (const run of RUNS.slice(0, 50)) {
      expect(rollBreach(ship, { rng: toSeed(run) }, { force: true })).toBeNull();
      expect(startWatch(ship, run, { breach: true }).breach).toBeNull();
    }
  });

  test("an expedition never breaches and draws nothing, even forced", () => {
    const ship: Ship = { ...createShip(1), expedition: "comet" };
    const source: RngSource = { rng: toSeed(7) };

    expect(rollBreach(ship, source, { force: true })).toBeNull();
    expect(source.rng).toBe(toSeed(7));
  });

  test("a forced breach is the one the roll would place, and the watch's first task", () => {
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);

    for (const run of RUNS.slice(0, 50)) {
      const forced = startWatch(createShip(run), run, { breach: true });
      const rolled = rollBreach(
        createShip(run),
        { rng: toSeed(toSeed(run) ^ TASK_SALT) },
        {
          force: true,
        },
      );

      expect(forced.tasks[0]).toMatchObject({ ...rolled, id: "task-1", state: "pending" });
      expect(forced.breach).toEqual({
        roomId: rolled?.roomId,
        taskId: "task-1",
        patched: false,
      });

      const unforced = startWatch(createShip(run), run);

      if (unforced.breach !== null) {
        expect(unforced.tasks[0]).toEqual(forced.tasks[0]);
      }
    }
  });

  test("the kinds seed knowing this watch's breach room, and nothing without one", () => {
    const seen: (RoomId | null)[] = [];

    vi.spyOn(TASK_KINDS.sickness, "seed").mockImplementation((_ship, _source, context) => {
      seen.push(context.breachRoom);

      return [];
    });

    const breached = startWatch(createShip(3), 3, { breach: true });
    const expedition = startWatch({ ...createShip(3), expedition: "comet" }, 3);

    expect(seen).toEqual([breachOf(breached).roomId, null]);
    expect(expedition.breach).toBeNull();
  });

  test("the watch's own stream and its crew don't depend on the breach", () => {
    let misses = 0;

    for (const run of RUNS.slice(0, 50)) {
      const forced = startWatch(createShip(run), run, { breach: true });
      const unforced = startWatch(createShip(run), run);
      const expedition = startWatch({ ...createShip(run), expedition: "comet" }, run);

      expect(forced.crew).toEqual(expedition.crew);
      expect(forced.crew).toEqual(unforced.crew);
      expect(forced.rng).toBe(unforced.rng);

      if (unforced.breach === null) {
        misses += 1;
        expect(forced.breach).not.toBeNull();
      }
    }

    expect(misses).toBeGreaterThan(0);
  });
});

describe("the breach's incident", () => {
  // Every other kind off: the breach alone holds End watch.
  function quiet(seed = 7): Watch {
    for (const kind of ["sickness", "friction", "fault", "pod-alarm"] as const) {
      vi.spyOn(TASK_KINDS[kind], "seed").mockReturnValue([]);
    }

    return startWatch(createShip(seed), seed, { breach: true });
  }

  test("pending, it holds End watch and refuses a drone; it opens on time with its full 90 s clock", () => {
    const watch = quiet();
    const task = breachTask(watch);

    expect(task).toMatchObject({ kind: "breach", state: "pending", clock: 90 * TICKS_PER_SECOND });
    expect(canEndWatch(watch)).toBe(false);
    expect(canDispatchDrone(watch)).toBe(false);
    expect(issue(watch, { type: "dispatchDrone" })).toBe(watch);

    const before = runFor(watch, task.opensAt - 1);
    const opened = step(before);

    expect(breachStatus(before)).toBe("pending");
    expect(breachTask(opened)).toMatchObject({ state: "open", clock: 90 * TICKS_PER_SECOND });
    expect(breachStatus(opened)).toBe("venting");
    expect(canDispatchDrone(opened)).toBe(true);
    expect(breachTask(step(opened)).clock).toBe(90 * TICKS_PER_SECOND - 1);
  });

  test("nobody can be sent to it", () => {
    const watch = quiet();
    const opened = runFor(watch, breachTask(watch).opensAt);

    for (const member of opened.crew) {
      expect(TASK_KINDS.breach.canWork(member)).toBe(false);
      expect(canSendCrew(opened, breachTask(opened).id, [member.id])).toBe(false);
    }
  });

  test("a patch a tick before the clock's last tick clears it and saves the room", () => {
    const watch = quiet();
    const opened = runFor(watch, breachTask(watch).opensAt);
    const roomId = breachOf(opened).roomId;
    // Lands 251 ticks after dispatch's snapshot is stepped: clock 2 then.
    const dispatched = issue(runFor(opened, 90 * TICKS_PER_SECOND - 251), {
      type: "dispatchDrone",
    });
    const before = runFor(dispatched, 249);

    expect(breachTask(before)).toMatchObject({ state: "open", clock: 2 });

    const saved = step(before);

    expect(breachTask(saved)).toMatchObject({ state: "cleared", clock: 2 });
    expect(saved.roomCondition[roomId]).toEqual({ status: "online" });
  });

  test("run out, its escalation takes only its own room offline", () => {
    const watch = quiet();
    const opened = runFor(watch, breachTask(watch).opensAt);
    const roomId = breachOf(opened).roomId;
    const lost = runFor(opened, 90 * TICKS_PER_SECOND);

    expect(breachTask(lost).state).toBe("escalated");

    for (const other of ROOM_IDS) {
      expect(lost.roomCondition[other], other).toEqual(
        other === roomId ? { status: "offline" } : opened.roomCondition[other],
      );
    }
  });
});

describe("every watch has an incident", () => {
  // Nothing the ship's state seeds: the watch is left to its fallback.
  function seedingNothing(): void {
    for (const kind of ["sickness", "friction", "fault", "pod-alarm"] as const) {
      vi.spyOn(TASK_KINDS[kind], "seed").mockReturnValue([]);
    }
  }

  function incidentsOf(watch: Watch) {
    return watch.tasks.filter((task) => isIncident(task));
  }

  test("a watch nothing seeded gets a breach, first in the list, wherever one could open", () => {
    seedingNothing();

    for (const run of RUNS.slice(0, 50)) {
      const ship = afterTheRay(createShip(run), run);
      const watch = startWatch(ship, run);

      expect(
        incidentsOf(watch).map((task) => task.kind),
        `run ${run}`,
      ).toEqual(["breach"]);
      expect(watch.breach).toEqual({
        roomId: watch.tasks[0]?.roomId,
        taskId: "task-1",
        patched: false,
      });
      expect(ship.roomCondition[breachOf(watch).roomId]).toEqual({ status: "online" });
    }
  });

  test("ahead of tasks without a clock, which don't count", () => {
    seedingNothing();
    vi.spyOn(TASK_KINDS.commission, "seed").mockReturnValue([
      { kind: "commission", roomId: "reactor", x: 20, y: 8, opensAt: 0, subject: "drive" },
    ]);

    const watch = startWatch(createShip(1), 1);

    expect(watch.tasks.map((task) => [task.id, task.kind])).toEqual([
      ["task-1", "breach"],
      ["task-2", "commission"],
    ]);
  });

  test("an expedition watch nothing seeded gets a power trip instead", () => {
    seedingNothing();

    for (const run of RUNS.slice(0, 50)) {
      const watch = startWatch({ ...createShip(run), expedition: "comet" }, run);

      expect(watch.breach).toBeNull();
      expect(incidentsOf(watch), `run ${run}`).toMatchObject([{ kind: "fault", subject: null }]);
    }
  });

  test("the trip takes the one side room that is online, switched on and not breached", () => {
    seedingNothing();

    // The galley is the lone room a trip could take: quarters is offline,
    // the reactor switched off, and every other side room is lost.
    const ship = withRooms(
      { ...createShip(1), expedition: "comet", roomPower: { ...createShip(1).roomPower } },
      SIDE_ROOM_IDS.filter((roomId) => roomId !== "galley" && roomId !== "reactor"),
    );

    ship.roomPower.reactor = false;

    expect(ship.roomCondition.reactor.status).toBe("online");
    expect(ship.roomPower.galley).toBe(true);

    for (const run of RUNS.slice(0, 50)) {
      expect(incidentsOf(startWatch(ship, run)), `run ${run}`).toMatchObject([
        { kind: "fault", roomId: "galley", subject: null },
      ]);
    }
  });

  test("a side room awaiting commissioning can take the fallback breach, never the trip", () => {
    seedingNothing();

    const lost = withRooms(createShip(1), SIDE_ROOM_IDS);
    const ship: Ship = {
      ...lost,
      roomCondition: { ...lost.roomCondition, medbay: { status: "awaiting-commission" } },
    };

    for (const run of RUNS.slice(0, 20)) {
      expect(incidentsOf(startWatch(ship, run)), `run ${run}`).toMatchObject([
        { kind: "breach", roomId: "medbay" },
      ]);
      expect(incidentsOf(startWatch({ ...ship, expedition: "comet" }, run))).toEqual([]);
    }
  });

  test("with no room for either, the watch starts without an incident", () => {
    seedingNothing();

    const lost = withRooms(createShip(1), SIDE_ROOM_IDS);

    expect(incidentsOf(startWatch(lost, 1))).toEqual([]);
    expect(incidentsOf(startWatch({ ...lost, expedition: "comet" }, 1))).toEqual([]);

    // The same, with the trip's rooms switched off rather than lost.
    const dark: Ship = {
      ...createShip(1),
      expedition: "comet",
      roomPower: { ...createShip(1).roomPower },
    };

    for (const roomId of SIDE_ROOM_IDS) {
      dark.roomPower[roomId] = false;
    }

    expect(incidentsOf(startWatch(dark, 1))).toEqual([]);
  });

  test("a seeded incident or a rolled breach means no fallback; the drill never counts", () => {
    seedingNothing();

    const breached = startWatch(createShip(1), 1, { breach: true });

    expect(incidentsOf(breached).map((task) => task.kind)).toEqual(["breach"]);

    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([
      { kind: "sickness", roomId: "medbay", x: 12, y: 8, opensAt: 300, subject: "crew-1" },
    ]);

    expect(incidentsOf(startWatch(createShip(1), 1)).map((task) => task.kind)).toEqual([
      "sickness",
    ]);

    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);

    const drilled = startWatch({ ...createShip(1), expedition: "comet" }, 1, { drill: true });

    expect(drilled.tasks.map((task) => task.kind)).toEqual(["fault", "drill"]);
  });

  test("seeded naturally, every watch from a fresh ship, the ray's or an expedition has one", () => {
    for (const run of RUNS) {
      const ships: Ship[] = [
        createShip(run),
        afterTheRay(createShip(run), run),
        { ...afterTheRay(createShip(run), run), expedition: "debris-field" },
      ];

      for (const ship of ships) {
        expect(incidentsOf(startWatch(ship, run)).length, `run ${run}`).toBeGreaterThan(0);
      }
    }
  });
});
