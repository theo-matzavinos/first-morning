import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  addTask,
  canEndWatch,
  canSendCrew,
  canSwitchModule,
  canSwitchRoom,
  createShip,
  DECK,
  endWatch,
  isModulePowered,
  isRoomPowered,
  issue,
  powerDraw,
  startWatch,
  step,
  TASK_KINDS,
  taskHalt,
  type CrewId,
  type Ship,
  type Task,
  type TaskId,
  type Watch,
} from "./index";
import { rollBreach } from "./breach";
import { toSeed } from "./rng";
import { seedTasks, TASK_SALT } from "./tasks";
import { stageBreach } from "./testing";

// The three live-step kinds (docs/adr/0014): what the ship's waiting work
// raises as a watch starts, and what finishing each one changes at once.

// About live steps alone: no incident (sickness, friction, a fault on the
// damaged navigation, a pod alarm on the unsound pods) is seeded beside them.
// A test that needs one adds it with addTask.
beforeEach(() => {
  vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
  vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SEED = 1;
const ENGINEER: CrewId = "crew-1";
const HISTORIAN: CrewId = "crew-2";
const APPRENTICE = 0.3;

// A comet watch (no breach to hold End watch or vent a room) whose ship waits
// on every kind of live step: an air scrubber in bay 2 and an archive vault in
// bay 3, the medbay's repair, the drive's repair, the repairs of pods 2 and 4
// and the nav record's restore. Beside them, work that raises none: a school
// still being built in bay 1, the hydroponics room's repair under way, the
// archive room offline and pod 3 damaged. crew-1 is an apprentice engineer and
// crew-2 an apprentice historian: any level does a live step.
function waitingShip({
  restoring = { record: "navigation", spliced: false },
  drive = { status: "awaiting-commission" },
}: { restoring?: Ship["restoring"]; drive?: Ship["systems"]["drive"] } = {}): Ship {
  const ship = createShip(SEED);
  const crew = ship.crew.map((person, index) => {
    if (index === 0) {
      return { ...person, skill: { kind: "engineering" as const, level: APPRENTICE } };
    }

    if (index === 1) {
      return { ...person, skill: { kind: "history" as const, level: APPRENTICE } };
    }

    return { ...person, skill: { kind: "agriculture" as const, level: 0.6 } };
  });
  const sleepers = ship.cryo.sleepers.map((sleeper) => {
    if (sleeper.id === "sleeper-2" || sleeper.id === "sleeper-4") {
      return { ...sleeper, pod: "awaiting-splice" as const };
    }

    if (sleeper.id === "sleeper-3") {
      return { ...sleeper, pod: "damaged" as const };
    }

    return sleeper;
  });

  return {
    ...ship,
    crew,
    cryo: { ...ship.cryo, sleepers },
    expedition: "comet",
    bays: {
      ...ship.bays,
      "bay-1": { status: "refitting", module: "school", progress: 0.5 },
      "bay-2": { status: "awaiting-commission", module: "air-scrubber" },
      "bay-3": { status: "awaiting-commission", module: "archive-vault" },
    },
    roomCondition: {
      ...ship.roomCondition,
      medbay: { status: "awaiting-commission" },
      hydroponics: { status: "repairing", progress: 0.25 },
      archive: { status: "offline" },
    },
    systems: { navigation: { status: "damaged" }, drive },
    restoring,
  };
}

function taskFor(watch: Watch, kind: Task["kind"], subject: string): Task {
  const task = watch.tasks.find(
    (candidate) => candidate.kind === kind && candidate.subject === subject,
  );

  if (task === undefined) {
    throw new Error(`no ${kind} for ${subject}`);
  }

  return task;
}

function stateOf(watch: Watch, id: TaskId): Task["state"] | undefined {
  return watch.tasks.find((task) => task.id === id)?.state;
}

function workOf(watch: Watch, id: TaskId): number | undefined {
  return watch.tasks.find((task) => task.id === id)?.work;
}

// The same snapshot with the crew called back, so the task never finishes:
// what the tick would have been without the live step.
function withoutFinishing(before: Watch, crewIds: CrewId[]): Watch {
  return step(issue(before, { type: "recallCrew", crewIds }));
}

function fuelBurnt(from: Watch, to: Watch): number {
  return from.resources.fuel - to.resources.fuel;
}

// Sends the crew to the task, then steps until the snapshot shows it done;
// returns that snapshot and the one just before it. A task is done on the
// tick its work reaches the kind's amount, never before.
function workUntilDone(
  watch: Watch,
  task: Task,
  crewIds: CrewId[],
): { before: Watch; done: Watch } {
  let before = issue(watch, { type: "sendCrew", taskId: task.id, crewIds });

  for (let tick = 0; tick < 3_000; tick += 1) {
    const next = step(before);

    if (stateOf(next, task.id) === "done") {
      const amount = TASK_KINDS[task.kind].work;

      expect(workOf(before, task.id)).toBe(amount - crewIds.length);
      expect(workOf(next, task.id)).toBe(amount);

      return { before, done: next };
    }

    before = next;
  }

  throw new Error(`${task.id} never finished`);
}

// Steps until the task is neither pending nor open, at most `limit` ticks. Each
// step must advance, so a watch that fails first fails here instead of
// spinning on the same snapshot.
function stepUntilClosed(start: Watch, id: TaskId, limit = 3_000): Watch {
  let watch = start;

  for (let tick = 0; tick < limit; tick += 1) {
    const state = stateOf(watch, id);

    if (state !== "pending" && state !== "open") {
      return watch;
    }

    const next = step(watch);

    expect(next.tick, `${id} open on a watch that stopped`).toBe(watch.tick + 1);
    watch = next;
  }

  throw new Error(`${id} still unresolved after ${limit} ticks`);
}

describe("seeding", () => {
  test("every waiting job, pod and restore raises one open, clockless task as the watch starts", () => {
    const watch = startWatch(waitingShip(), SEED);
    const tasks = watch.tasks.map((task) => ({
      kind: task.kind,
      subject: task.subject,
      roomId: task.roomId,
      state: task.state,
      clock: task.clock,
      work: task.work,
    }));

    expect(tasks).toEqual([
      {
        kind: "commission",
        subject: "bay-2",
        roomId: "medbay",
        state: "open",
        clock: null,
        work: 0,
      },
      {
        kind: "commission",
        subject: "bay-3",
        roomId: "archive",
        state: "open",
        clock: null,
        work: 0,
      },
      {
        kind: "commission",
        subject: "medbay",
        roomId: "medbay",
        state: "open",
        clock: null,
        work: 0,
      },
      {
        kind: "commission",
        subject: "drive",
        roomId: "reactor",
        state: "open",
        clock: null,
        work: 0,
      },
      {
        kind: "pod-splice",
        subject: "sleeper-2",
        roomId: "medbay",
        state: "open",
        clock: null,
        work: 0,
      },
      {
        kind: "pod-splice",
        subject: "sleeper-4",
        roomId: "medbay",
        state: "open",
        clock: null,
        work: 0,
      },
      {
        kind: "record-splice",
        subject: "navigation",
        roomId: "archive",
        state: "open",
        clock: null,
        work: 0,
      },
    ]);
  });

  test("seeding draws nothing from the task stream and leaves the ship as it was", () => {
    const ship = waitingShip();
    const untouched = structuredClone(ship);
    const source = { rng: 7 };

    seedTasks(ship, source, { breachRoom: null });

    expect(ship).toEqual(untouched);
    expect(source.rng).toBe(7);
    expect(startWatch(ship, SEED).taskRng).toBe(toSeed(toSeed(SEED) ^ TASK_SALT));
  });

  test("a drive still being repaired raises no commission", () => {
    const watch = startWatch(waitingShip({ drive: { status: "repairing", progress: 0.5 } }), SEED);

    expect(watch.tasks.some((task) => task.subject === "drive")).toBe(false);
  });

  test("a commission and a record splice take 20 s of one crew's work, a pod splice 15 s", () => {
    expect(TASK_KINDS.commission.work).toBe(200);
    expect(TASK_KINDS["pod-splice"].work).toBe(150);
    expect(TASK_KINDS["record-splice"].work).toBe(200);
  });

  test("a ship with nothing waiting, or a restore already spliced, raises none", () => {
    expect(startWatch(createShip(SEED), SEED).tasks).toEqual([]);

    const spliced = startWatch(
      waitingShip({ restoring: { record: "manual:history", spliced: true } }),
      SEED,
    );

    expect(spliced.tasks.some((task) => task.kind === "record-splice")).toBe(false);
  });

  test("a live step never holds End watch", () => {
    const watch = startWatch(waitingShip(), SEED);

    expect(watch.tasks).toHaveLength(7);
    expect(canEndWatch(watch)).toBe(true);
  });
});

describe("labels", () => {
  test("each task says what it is about, the same before and after its hook", () => {
    const watch = startWatch(
      waitingShip({ restoring: { record: "manual:history", spliced: false } }),
      SEED,
    );
    const labels = watch.tasks.map((task) => TASK_KINDS[task.kind].label?.(task, watch));

    expect(labels).toEqual([
      "air scrubber",
      "archive vault",
      "medbay",
      "drive",
      "pod 2",
      "pod 4",
      "history manual",
    ]);

    const bay = taskFor(watch, "commission", "bay-2");
    const { done } = workUntilDone(watch, bay, [ENGINEER]);

    expect(TASK_KINDS.commission.label?.(bay, done)).toBe("air scrubber");
    expect(TASK_KINDS["record-splice"].label?.({ ...bay, subject: "navigation" }, done)).toBe(
      "nav record",
    );
    expect(TASK_KINDS["record-splice"].label?.({ ...bay, subject: "earth-culture" }, done)).toBe(
      "Earth culture",
    );
  });
});

describe("skills", () => {
  test("engineers commission and splice pods; historians splice records", () => {
    const watch = startWatch(waitingShip(), SEED);
    const bay = taskFor(watch, "commission", "bay-2").id;
    const pod = taskFor(watch, "pod-splice", "sleeper-2").id;
    const record = taskFor(watch, "record-splice", "navigation").id;

    expect(canSendCrew(watch, bay, [ENGINEER])).toBe(true);
    expect(canSendCrew(watch, bay, [HISTORIAN])).toBe(false);
    expect(canSendCrew(watch, pod, [ENGINEER])).toBe(true);
    expect(canSendCrew(watch, pod, [HISTORIAN])).toBe(false);
    expect(canSendCrew(watch, record, [HISTORIAN])).toBe(true);
    expect(canSendCrew(watch, record, [ENGINEER])).toBe(false);
  });
});

describe("commissioning", () => {
  test("a commissioned module is built in that snapshot and draws from the next tick", () => {
    const watch = startWatch(waitingShip(), SEED);

    expect(canSwitchModule(watch, "bay-2")).toBe(false);

    const { before, done } = workUntilDone(watch, taskFor(watch, "commission", "bay-2"), [
      ENGINEER,
    ]);

    expect(before.bays["bay-2"]).toEqual({ status: "awaiting-commission", module: "air-scrubber" });
    expect(done.bays["bay-2"]).toEqual({ status: "built", module: "air-scrubber" });
    expect(canSwitchModule(done, "bay-2")).toBe(true);
    expect(isModulePowered(done, "bay-2")).toBe(true);
    expect(powerDraw(done)).toBe(powerDraw(before) + 2);

    // The finishing tick burns and scrubs as if it hadn't; the next one draws
    // the scrubber's 2 and refills the reserve.
    const control = withoutFinishing(before, [ENGINEER]);

    expect(done.resources.fuel).toBe(control.resources.fuel);
    expect(done.resources.airReserve).toBe(control.resources.airReserve);

    const after = step(done);
    const controlAfter = step(control);

    expect(fuelBurnt(done, after) - fuelBurnt(control, controlAfter)).toBeCloseTo(2 * 0.08 * 0.1);
    expect(after.resources.airReserve).toBeGreaterThan(controlAfter.resources.airReserve);
  });

  test("a commissioned room is online and powered at once, and the turn's switch stays with it", () => {
    const watch = startWatch(waitingShip(), SEED);

    expect(isRoomPowered(watch, "medbay")).toBe(false);
    expect(canSwitchRoom(watch, "medbay")).toBe(false);

    const { before, done } = workUntilDone(watch, taskFor(watch, "commission", "medbay"), [
      ENGINEER,
    ]);

    expect(done.roomCondition.medbay).toEqual({ status: "online" });
    expect(isRoomPowered(done, "medbay")).toBe(true);
    expect(canSwitchRoom(done, "medbay")).toBe(true);

    // The finishing tick burns as if it hadn't; the next one draws the room.
    const control = withoutFinishing(before, [ENGINEER]);

    expect(done.resources.fuel).toBe(control.resources.fuel);

    const after = step(done);
    const controlAfter = step(control);

    expect(fuelBurnt(done, after) - fuelBurnt(control, controlAfter)).toBeCloseTo(
      DECK.rooms.medbay.powerDraw * 0.08 * 0.1,
    );
  });

  test("a commissioned drive works", () => {
    const watch = startWatch(waitingShip(), SEED);
    const { done } = workUntilDone(watch, taskFor(watch, "commission", "drive"), [ENGINEER]);

    expect(done.systems.drive).toEqual({ status: "working" });
  });
});

describe("splicing", () => {
  test("a spliced pod is sound", () => {
    const watch = startWatch(waitingShip(), SEED);
    const { done } = workUntilDone(watch, taskFor(watch, "pod-splice", "sleeper-2"), [ENGINEER]);

    expect(done.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2")?.pod).toBe("sound");
  });

  test("a splice whose sleeper has left the bank changes nothing", () => {
    const watch = startWatch(waitingShip(), SEED);
    const pod = taskFor(watch, "pod-splice", "sleeper-2");
    const draft = structuredClone(watch);

    draft.cryo.sleepers = draft.cryo.sleepers.filter((sleeper) => sleeper.id !== "sleeper-2");

    const cryo = structuredClone(draft.cryo);

    TASK_KINDS["pod-splice"].done?.(draft, pod);

    expect(draft.cryo).toEqual(cryo);
  });

  test("the nav record's splice brings navigation back at once and ends the restore", () => {
    const watch = startWatch(waitingShip(), SEED);
    const { before, done } = workUntilDone(watch, taskFor(watch, "record-splice", "navigation"), [
      HISTORIAN,
    ]);

    expect(before.systems.navigation).toEqual({ status: "damaged" });
    expect(done.systems.navigation).toEqual({ status: "working" });
    expect(done.restoring).toBeNull();

    const ship = endWatch(done);

    expect(ship.systems.navigation).toEqual({ status: "working" });
    expect(ship.restoring).toBeNull();
  });

  test("a record's splice marks it spliced; it stays corrupted for the turn to admit", () => {
    const ship = {
      ...waitingShip({ restoring: { record: "manual:history", spliced: false } }),
      corrupted: ["manual:history" as const],
    };
    const watch = startWatch(ship, SEED);
    const { done } = workUntilDone(watch, taskFor(watch, "record-splice", "manual:history"), [
      HISTORIAN,
    ]);

    expect(done.restoring).toEqual({ record: "manual:history", spliced: true });
    expect(done.corrupted).toEqual(["manual:history"]);

    const handed = endWatch(done);

    expect(handed.restoring).toEqual({ record: "manual:history", spliced: true });
    expect(handed.corrupted).toEqual(["manual:history"]);
  });
});

describe("a quarrel in the room (docs/adr/0017)", () => {
  // Sends the historian to the nav record's splice and steps 300 ticks.
  function spliceFor300(watch: Watch): Watch {
    let current = issue(watch, {
      type: "sendCrew",
      taskId: taskFor(watch, "record-splice", "navigation").id,
      crewIds: [HISTORIAN],
    });

    for (let tick = 0; tick < 300; tick += 1) {
      current = step(current);
    }

    return current;
  }

  test("halts a live step there while it is open; settled, the step works on", () => {
    const watch = startWatch(waitingShip(), SEED);
    const splice = taskFor(watch, "record-splice", "navigation");
    const quarrel = addTask(
      watch.tasks,
      {
        kind: "friction",
        roomId: splice.roomId,
        x: splice.x,
        y: splice.y,
        opensAt: 0,
        subject: "crew-3",
      },
      0,
    );
    const halted = spliceFor300(watch);

    expect(taskHalt(halted, taskFor(halted, "record-splice", "navigation"))).toBe("open");
    expect(workOf(halted, splice.id)).toBe(0);
    // Without the quarrel the same 300 ticks bring the historian to work.
    expect(workOf(spliceFor300(startWatch(waitingShip(), SEED)), splice.id)).toBeGreaterThan(0);

    const settled: Watch = {
      ...halted,
      tasks: halted.tasks.map((task) => {
        if (task.id === quarrel.id) {
          return { ...task, state: "done" as const };
        }

        return task;
      }),
    };

    expect(workOf(step(settled), splice.id)).toBe(1);
  });
});

// docs/adr/0014 decision 7 with docs/adr/0016: a pod alarm on a pod awaiting
// its splice. The splice sets the pod sound whichever comes first; a flag set
// before it stays, and a sound pod ignores it.
describe("a pod alarm on a pod awaiting its splice", () => {
  function withAlarm(clock: number): { watch: Watch; alarm: Task } {
    const watch = structuredClone(startWatch(waitingShip(), SEED));
    const medbay = DECK.rooms.medbay;
    const alarm = addTask(
      watch.tasks,
      {
        kind: "pod-alarm",
        roomId: "medbay",
        x: medbay.x + medbay.width / 2,
        y: medbay.y + medbay.height - 1,
        opensAt: 0,
        subject: "sleeper-2",
      },
      0,
    );

    alarm.clock = clock;

    return { watch, alarm };
  }

  function podTwo(watch: Watch) {
    return watch.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2");
  }

  // A sound pod clears its alarm (docs/adr/0015).
  test("spliced before the alarm runs out, the pod is sound, its alarm cleared and never flagged", () => {
    const { watch, alarm } = withAlarm(1_500);
    const { done } = workUntilDone(watch, taskFor(watch, "pod-splice", "sleeper-2"), [ENGINEER]);

    expect(podTwo(done)?.pod).toBe("sound");

    const closed = stepUntilClosed(done, alarm.id);

    expect(stateOf(closed, alarm.id)).toBe("cleared");
    expect(podTwo(closed)).toMatchObject({ pod: "sound", alarmRanOut: false });
    expect(canEndWatch(closed)).toBe(true);
  }, 30_000);

  test("an alarm run out first flags the pod; the splice still makes it sound", () => {
    const { watch, alarm } = withAlarm(1);
    const ranOut = step(watch);

    expect(stateOf(ranOut, alarm.id)).toBe("escalated");
    expect(podTwo(ranOut)).toMatchObject({ pod: "awaiting-splice", alarmRanOut: true });

    const { done } = workUntilDone(ranOut, taskFor(ranOut, "pod-splice", "sleeper-2"), [ENGINEER]);

    expect(podTwo(done)).toMatchObject({ pod: "sound", alarmRanOut: true });
  });

  // The real seed, not an added task: on a bank whose only unsound pod is
  // paid and awaiting its splice, seed 2's roll raises an alarm on it.
  test("the seed picks a pod awaiting its splice, and the splice clears its alarm", () => {
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockRestore();

    const ship = waitingShip();
    const sleepers = ship.cryo.sleepers.map((sleeper) => {
      if (sleeper.id === "sleeper-2") {
        return sleeper;
      }

      return { ...sleeper, pod: "sound" as const };
    });
    const watch = startWatch({ ...ship, cryo: { ...ship.cryo, sleepers } }, 2);
    const alarm = taskFor(watch, "pod-alarm", "sleeper-2");

    expect(podTwo(watch)?.pod).toBe("awaiting-splice");
    expect(canEndWatch(watch)).toBe(false);

    const { done } = workUntilDone(watch, taskFor(watch, "pod-splice", "sleeper-2"), [ENGINEER]);

    expect(podTwo(done)?.pod).toBe("sound");

    const closed = stepUntilClosed(done, alarm.id);

    expect(closed.tick - done.tick).toBeLessThanOrEqual(1);
    expect(stateOf(closed, alarm.id)).toBe("cleared");
    expect(podTwo(closed)).toMatchObject({ pod: "sound", alarmRanOut: false });
    expect(canEndWatch(closed)).toBe(true);
  }, 30_000);
});

describe("End watch", () => {
  test("hands back what is still waiting, untouched, and what was finished", () => {
    const watch = startWatch(waitingShip(), SEED);
    const { done } = workUntilDone(watch, taskFor(watch, "commission", "drive"), [ENGINEER]);
    const ship = endWatch(done);

    expect(ship.systems.drive).toEqual({ status: "working" });
    expect(ship.bays["bay-2"]).toEqual({ status: "awaiting-commission", module: "air-scrubber" });
    expect(ship.roomCondition.medbay).toEqual({ status: "awaiting-commission" });
    expect(ship.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2")?.pod).toBe(
      "awaiting-splice",
    );
    expect(ship.restoring).toEqual({ record: "navigation", spliced: false });

    // The next watch raises the rest again, from no work.
    const next = startWatch(ship, SEED + 1);

    const liveSteps = next.tasks.filter((task) => task.kind !== "breach");

    expect(liveSteps.map((task) => [task.subject, task.work])).toEqual([
      ["bay-2", 0],
      ["bay-3", 0],
      ["medbay", 0],
      ["sleeper-2", 0],
      ["sleeper-4", 0],
      ["navigation", 0],
    ]);
  });
});

describe("inertness", () => {
  // Like tasks.test.ts's untouched drill: live steps nobody works leave the
  // watch exactly as it would be without them.
  test("live steps nobody works change nothing but the task list", () => {
    let plain = startWatch(waitingShip(), SEED);
    let waiting = startWatch(waitingShip(), SEED);

    plain = { ...plain, tasks: [] };

    for (let tick = 0; tick < 1_200; tick += 1) {
      expect({ ...waiting, tasks: [] }, `tick ${tick}`).toEqual(plain);

      plain = step(plain);
      waiting = step(waiting);
    }

    expect({ ...waiting, tasks: [] }).toEqual(plain);
    expect(waiting.tick).toBe(1_200);
    expect(waiting.failure).toBeNull();
    expect(waiting.tasks.every((task) => task.state === "open" && task.work === 0)).toBe(true);
  }, 30_000);
});

// W2 × W3 (docs/adr/0015): a breach that runs out in a room awaiting its
// commissioning loses the repair, and a splice beats its pod's alarm.
describe("a breach against the live steps", () => {
  // The reactor's repair, the drive's and a school in bay 1 all await
  // commissioning, all three worked from the reactor.
  function reactorShip(): Ship {
    const ship = waitingShip();

    return {
      ...ship,
      bays: { ...ship.bays, "bay-1": { status: "awaiting-commission", module: "school" } },
      roomCondition: { ...ship.roomCondition, reactor: { status: "awaiting-commission" } },
    };
  }

  test("a room lost while it awaits clears its own commission only, releasing its workers", () => {
    const watch = startWatch(reactorShip(), SEED);
    const room = taskFor(watch, "commission", "reactor");
    const drive = taskFor(watch, "commission", "drive");
    const bay = taskFor(watch, "commission", "bay-1");

    expect([room, drive, bay].map((task) => task.roomId)).toEqual([
      "reactor",
      "reactor",
      "reactor",
    ]);

    let sent = issue(watch, { type: "sendCrew", taskId: room.id, crewIds: [ENGINEER] });

    for (let tick = 0; tick < 50; tick += 1) {
      sent = step(sent);
    }

    // As a breach running out there would leave it.
    const lost = structuredClone(sent);

    lost.roomCondition.reactor = { status: "offline" };
    lost.rooms.reactor.powered = false;

    const after = step(lost);

    expect(stateOf(after, room.id)).toBe("cleared");
    expect(after.crew.find((member) => member.id === ENGINEER)?.task).toBeNull();
    expect(stateOf(after, drive.id)).toBe("open");
    expect(stateOf(after, bay.id)).toBe("open");
    expect(after.roomCondition.reactor).toEqual({ status: "offline" });

    // The drive's and the module's jobs still finish there.
    const { done } = workUntilDone(after, taskFor(after, "commission", "drive"), [ENGINEER]);

    expect(done.systems.drive).toEqual({ status: "working" });

    const { done: built } = workUntilDone(done, taskFor(done, "commission", "bay-1"), [ENGINEER]);

    expect(built.bays["bay-1"]).toEqual({ status: "built", module: "school" });
    expect(built.roomCondition.reactor).toEqual({ status: "offline" });
  }, 30_000);

  // The breach is first in the task list, natural or the fallback's, so on the
  // tick it runs out its room is lost before the commission's last work lands.
  test.each(["rolled", "fallback"] as const)(
    "a %s breach running out on the commission's last tick loses the room; the job clears",
    (breach) => {
      const ship: Ship = { ...waitingShip(), expedition: null };

      // A watch whose own roll hits, or one whose roll misses and takes the
      // fallback's breach.
      if (breach === "fallback") {
        vi.spyOn(TASK_KINDS.breach, "fallback").mockRestore();
      }

      const run = [1, 2, 3, 4, 5, 6, 7, 8].find((candidate) => {
        const rolled = rollBreach(ship, { rng: toSeed(toSeed(candidate) ^ TASK_SALT) });

        return (rolled !== null) === (breach === "rolled");
      });

      if (run === undefined) {
        throw new Error(`no watch among seeds 1 to 8 with a ${breach} breach`);
      }

      const start = startWatch(ship, run);

      expect(start.tasks[0]?.kind).toBe("breach");

      // Held off until the engineer is a tick from done.
      const quiet = structuredClone(start);

      quiet.tasks[0]!.opensAt = Number.MAX_SAFE_INTEGER;

      const job = taskFor(quiet, "commission", "medbay");
      const { before } = workUntilDone(quiet, job, [ENGINEER]);
      const draft = structuredClone(before);
      const hole = stageBreach(draft, "medbay");

      hole.clock = 1;

      const after = step(draft);

      expect(stateOf(after, hole.id)).toBe("escalated");
      expect(stateOf(after, job.id)).toBe("cleared");
      expect(after.roomCondition.medbay).toEqual({ status: "offline" });
      expect(after.rooms.medbay.powered).toBe(false);
      expect(after.crew.find((member) => member.id === ENGINEER)?.task).toBeNull();
    },
    30_000,
  );

  test("a commission's hook leaves a room no longer awaiting it as it is", () => {
    const watch = structuredClone(startWatch(waitingShip(), SEED));
    const job = taskFor(watch, "commission", "medbay");

    watch.roomCondition.medbay = { status: "offline" };
    watch.rooms.medbay.powered = false;
    TASK_KINDS.commission.done?.(watch, job);

    expect(watch.roomCondition.medbay).toEqual({ status: "offline" });
    expect(watch.rooms.medbay.powered).toBe(false);
  });

  test("a splice finishing on its alarm's last tick clears it; another pod's alarm runs on", () => {
    const medbay = DECK.rooms.medbay;
    const alarmOn = (subject: string) => ({
      kind: "pod-alarm" as const,
      roomId: "medbay" as const,
      x: medbay.x + medbay.width / 2,
      y: medbay.y + medbay.height - 1,
      opensAt: 0,
      subject,
    });

    // Seeded, so each alarm stands where the kind's order puts it.
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([
      alarmOn("sleeper-2"),
      alarmOn("sleeper-4"),
    ]);

    const watch = startWatch(waitingShip(), SEED);
    const mine = taskFor(watch, "pod-alarm", "sleeper-2");
    const other = taskFor(watch, "pod-alarm", "sleeper-4");
    const { before } = workUntilDone(watch, taskFor(watch, "pod-splice", "sleeper-2"), [ENGINEER]);

    expect(stateOf(before, mine.id)).toBe("open");
    expect(taskHalt(before, taskFor(before, "pod-splice", "sleeper-2"))).toBeNull();

    const draft = structuredClone(before);

    draft.tasks.find((task) => task.id === mine.id)!.clock = 1;

    const after = step(draft);

    expect(after.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2")).toMatchObject({
      pod: "sound",
      alarmRanOut: false,
    });
    expect(stateOf(after, mine.id)).toBe("cleared");
    expect(stateOf(after, other.id)).toBe("open");
  }, 30_000);
});
