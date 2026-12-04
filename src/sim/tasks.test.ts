import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  addTask,
  canEndWatch,
  canLaunchEva,
  canSendCrew,
  createShip,
  DECK,
  doorsOf,
  isOnSlot,
  issue,
  releaseCrew,
  startWatch,
  step,
  TASK_KINDS,
  type CrewId,
  type CrewMember,
  type RoomId,
  type Ship,
  type TaskSeed,
  type Watch,
} from "./index";
import { nextFloat, toSeed } from "./rng";
import { TASK_SALT } from "./tasks";
import { rollBreach } from "./breach";
import { breachOf } from "./testing";

const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34];

function comet(seed: number): Ship {
  return { ...createShip(seed), expedition: "comet" };
}

// The parts of a watch a task nobody works must leave alone.
function untasked(watch: Watch): unknown {
  return { rng: watch.rng, crew: watch.crew, rooms: watch.rooms, expedition: watch.expedition };
}

// A test-owned copy with direct edits: Watch is plain public data.
function edit(watch: Watch, change: (draft: Watch) => void): Watch {
  const draft = structuredClone(watch);

  change(draft);

  return draft;
}

// Seed 1's comet watch with its drill (in the archive) already open: before
// the target is in range nothing else holds End watch.
function openDrill(): Watch {
  return edit(startWatch(comet(1), 1, { drill: true }), (draft) => {
    taskOf(draft, "task-1").state = "open";
  });
}

function taskOf(watch: Watch, id: string) {
  const task = watch.tasks.find((candidate) => candidate.id === id);

  if (task === undefined) {
    throw new Error(`no ${id}`);
  }

  return task;
}

function crewOf(watch: Watch, id: CrewId): CrewMember {
  const member = watch.crew.find((candidate) => candidate.id === id);

  if (member === undefined) {
    throw new Error(`no ${id}`);
  }

  return member;
}

function send(watch: Watch, crewIds: CrewId[], taskId: `task-${number}` = "task-1"): Watch {
  return issue(watch, { type: "sendCrew", taskId, crewIds });
}

function steps(watch: Watch, count: number): Watch {
  let current = watch;

  for (let index = 0; index < count; index += 1) {
    current = step(current);
  }

  return current;
}

function closeDoorsOf(draft: Watch, roomId: RoomId): void {
  for (const door of doorsOf(roomId)) {
    draft.doors[door.id].open = false;
  }
}

// These tests are about the framework and its drill: no kind the ship's state
// seeds may draw from the task stream before the drill or add tasks of its own.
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

describe("the task stream", () => {
  // 9 600 steps, so like parity.test.ts it gets room for a loaded machine.
  test("a drill nobody works leaves a watch with a breach its own stream, crew and rooms unchanged", () => {
    for (const seed of SEEDS) {
      let plain = startWatch(createShip(seed), seed, { breach: true });
      let drilled = startWatch(createShip(seed), seed, { breach: true, drill: true });

      expect(drilled.tasks.map((task) => task.kind)).toEqual(["breach", "drill"]);
      expect(drilled.taskRng).not.toBe(toSeed(seed ^ TASK_SALT));

      for (let tick = 0; tick <= 600; tick += 1) {
        expect(untasked(drilled), `seed ${seed}, tick ${tick}`).toEqual(untasked(plain));

        plain = step(plain);
        drilled = step(drilled);
      }
    }
  }, 60_000);

  test("a drill nobody works leaves an expedition and its EVA draws unchanged", () => {
    let plain = startWatch(comet(1), 1);
    let drilled = startWatch(comet(1), 1, { drill: true });
    let launched = false;
    let worked = false;

    for (let tick = 0; tick <= 800; tick += 1) {
      expect(untasked(drilled), `tick ${tick}`).toEqual(untasked(plain));

      if (!launched && canLaunchEva(plain, ["crew-1"])) {
        plain = issue(plain, { type: "launchEva", crewIds: ["crew-1"] });
        drilled = issue(drilled, { type: "launchEva", crewIds: ["crew-1"] });
        launched = true;
      }

      plain = step(plain);
      drilled = step(drilled);

      if (plain.crew[0]?.eva?.phase === "working") {
        worked = true;
      }
    }

    // Working is where EVA draws hazards from the watch's stream.
    expect(launched).toBe(true);
    expect(worked).toBe(true);
  }, 60_000);

  test("a kind's seed draws from the task stream, never the watch's", () => {
    // An expedition rolls no breach, so the drill's seed is the first draw.
    const seed = 5;
    const control = startWatch(comet(seed), seed);
    let drawn = 0;
    const seedHook = vi.fn((_ship: Ship, source: { rng: number }): TaskSeed[] => {
      drawn = nextFloat(source);

      return [{ kind: "drill", roomId: "galley", x: 10, y: 2, opensAt: 50, subject: "crew-1" }];
    });

    TASK_KINDS.drill.seed = seedHook;

    try {
      const watch = startWatch(comet(seed), seed);
      const expected = { rng: toSeed(seed ^ TASK_SALT) };

      expect(nextFloat(expected)).toBe(drawn);
      expect(seedHook).toHaveBeenCalledTimes(1);
      expect(watch.taskRng).toBe(expected.rng);
      expect(watch.rng).toBe(control.rng);
      expect(watch.tasks).toEqual([
        {
          id: "task-1",
          kind: "drill",
          roomId: "galley",
          x: 10,
          y: 2,
          opensAt: 50,
          subject: "crew-1",
          work: 0,
          clock: TASK_KINDS.drill.clock,
          state: "pending",
        },
      ]);
    } finally {
      delete TASK_KINDS.drill.seed;
    }
  });

  test("on an ordinary watch the kinds seed from the task stream right after the breach's roll", () => {
    const seed = 5;
    let handed = 0;

    TASK_KINDS.drill.seed = (_ship, source) => {
      handed = source.rng;

      return [];
    };

    try {
      startWatch(createShip(seed), seed);

      const afterRoll = { rng: toSeed(seed ^ TASK_SALT) };

      rollBreach(createShip(seed), afterRoll);
      expect(handed).toBe(afterRoll.rng);
    } finally {
      delete TASK_KINDS.drill.seed;
    }
  });

  test("a task that opens at 0 is open as the watch starts", () => {
    TASK_KINDS.drill.seed = () => [
      { kind: "drill", roomId: "galley", x: 10, y: 2, opensAt: 0, subject: null },
    ];

    try {
      const watch = startWatch(comet(1), 1);

      expect(watch.tasks[0]?.state).toBe("open");
      expect(watch.tasks[0]?.clock).toBe(TASK_KINDS.drill.clock);
    } finally {
      delete TASK_KINDS.drill.seed;
    }
  });

  test("the drill never lands in the breach's room", () => {
    // Without the rule, the drill would land in the breach's room on 3, 34 and 38.
    for (const seed of [...SEEDS, 38]) {
      const watch = startWatch(createShip(seed), seed, { breach: true, drill: true });
      const drill = watch.tasks.find((task) => task.kind === "drill");

      expect(watch.tasks, `seed ${seed}`).toHaveLength(2);
      expect(drill?.roomId, `seed ${seed}`).not.toBe(breachOf(watch).roomId);
    }
  });

  test("the drill opens 10 s in with a 60 s clock and 15 s of work", () => {
    const [drill] = startWatch(comet(1), 1, { drill: true }).tasks;

    expect(drill).toMatchObject({
      id: "task-1",
      kind: "drill",
      opensAt: 100,
      clock: 600,
      work: 0,
      state: "pending",
      subject: null,
    });
    expect(TASK_KINDS.drill.work).toBe(150);
  });

  test("a watch without the drill or a breach has no tasks", () => {
    expect(startWatch(comet(1), 1).tasks).toEqual([]);
  });
});

describe("sending and recalling crew", () => {
  test("a send that can't apply returns the same watch", () => {
    const watch = openDrill();
    const pending = startWatch(comet(1), 1, { drill: true });
    const noTrade = edit(watch, (draft) => (crewOf(draft, "crew-1").skill = null));
    const dead = edit(watch, (draft) => (crewOf(draft, "crew-1").alive = false));
    const onIt = send(watch, ["crew-1"]);

    expect(send(pending, ["crew-1"])).toBe(pending);
    expect(send(noTrade, ["crew-1"])).toBe(noTrade);
    expect(send(dead, ["crew-1"])).toBe(dead);
    expect(send(watch, [])).toBe(watch);
    expect(send(watch, ["crew-1", "crew-1"])).toBe(watch);
    expect(send(watch, ["crew-1", "crew-99"])).toBe(watch);
    expect(send(watch, ["crew-1"], "task-9")).toBe(watch);
    expect(send(onIt, ["crew-1"])).toBe(onIt);
    expect(send(onIt, ["crew-2", "crew-1"])).toBe(onIt);
  });

  test("a group send takes slots in pick order and leaves the snapshot it was given", () => {
    const watch = openDrill();
    const before = structuredClone(watch);
    const sent = send(watch, ["crew-2", "crew-1"]);
    const oneByOne = send(send(watch, ["crew-2"]), ["crew-1"]);

    expect(watch).toEqual(before);
    expect(crewOf(sent, "crew-2").task).toBe("task-1");
    expect(crewOf(sent, "crew-1").task).toBe("task-1");
    expect(crewOf(sent, "crew-2").target).toEqual(crewOf(oneByOne, "crew-2").target);
    expect(crewOf(sent, "crew-1").target).toEqual(crewOf(oneByOne, "crew-1").target);
    expect(crewOf(sent, "crew-2").target).not.toEqual(crewOf(sent, "crew-1").target);
  });

  test("a recall that can't apply returns the same watch", () => {
    const sent = send(openDrill(), ["crew-1"]);

    expect(issue(sent, { type: "recallCrew", crewIds: ["crew-1", "crew-2"] })).toBe(sent);
    expect(issue(sent, { type: "recallCrew", crewIds: ["crew-1", "crew-1"] })).toBe(sent);
    expect(issue(sent, { type: "recallCrew", crewIds: ["crew-1", "crew-99"] })).toBe(sent);
  });

  test("a send applies at once, also while paused, and puts needs on hold", () => {
    const watch = openDrill();
    const before = crewOf(watch, "crew-1");
    const sent = send(watch, ["crew-1"]);
    const member = crewOf(sent, "crew-1");

    expect(sent.tick).toBe(watch.tick);
    expect(member.task).toBe("task-1");
    expect(member.activity).toBe("tasked");
    expect(member.target?.roomId).toBe("archive");

    const later = crewOf(steps(sent, 100), "crew-1");

    expect(later.needs).toEqual(before.needs);
    expect(later.task).toBe("task-1");
  });

  test("a member on another task moves over", () => {
    const watch = edit(openDrill(), (draft) => {
      addTask(
        draft.tasks,
        { kind: "drill", roomId: "galley", x: 12, y: 2, opensAt: 0, subject: null },
        0,
      );
    });
    const moved = send(send(watch, ["crew-1"]), ["crew-1"], "task-2");

    expect(crewOf(moved, "crew-1").task).toBe("task-2");
    expect(crewOf(moved, "crew-1").target?.roomId).toBe("galley");
  });

  test("recall sends them back to their own needs", () => {
    const sent = steps(send(openDrill(), ["crew-1"]), 20);
    const recalled = issue(sent, { type: "recallCrew", crewIds: ["crew-1"] });
    const member = crewOf(recalled, "crew-1");

    expect(member).toMatchObject({ task: null, activity: "idle", target: null, route: [] });
    expect(issue(recalled, { type: "recallCrew", crewIds: ["crew-1"] })).toBe(recalled);
    expect(issue(recalled, { type: "recallCrew", crewIds: [] })).toBe(recalled);
  });

  test("a worker keeps their slot when another worker is recalled", () => {
    let watch = send(send(openDrill(), ["crew-2"]), ["crew-1"]);

    for (let tick = 0; tick < 1_000 && !isOnSlot(crewOf(watch, "crew-1")); tick += 1) {
      watch = step(watch);
    }

    const placed = crewOf(watch, "crew-1");

    expect(isOnSlot(placed)).toBe(true);

    const after = steps(issue(watch, { type: "recallCrew", crewIds: ["crew-2"] }), 10);

    expect(crewOf(after, "crew-1").target).toEqual(placed.target);
    expect(isOnSlot(crewOf(after, "crew-1"))).toBe(true);
  });

  test("workers on two tasks at one spot take different slots", () => {
    const watch = edit(openDrill(), (draft) => {
      const first = taskOf(draft, "task-1");

      addTask(draft.tasks, { ...first, opensAt: 0 }, 0);
    });
    const sent = send(send(watch, ["crew-1"], "task-1"), ["crew-2"], "task-2");

    expect(crewOf(sent, "crew-1").task).toBe("task-1");
    expect(crewOf(sent, "crew-2").task).toBe("task-2");
    expect(crewOf(sent, "crew-2").target).not.toEqual(crewOf(sent, "crew-1").target);
  });

  test("a full grid's sharing order ignores workers on another grid in the room", () => {
    const room = DECK.rooms.archive;
    const watch = edit(openDrill(), (draft) => {
      const task = taskOf(draft, "task-1");
      const template = crewOf(draft, "crew-1");

      task.x = room.x + room.width - 1;
      task.y = room.y + room.height - 1;
      addTask(draft.tasks, { ...task, x: room.x + 1, y: room.y + 1, opensAt: 0 }, 0);

      for (let number = 11; number <= 14; number += 1) {
        draft.crew.push({ ...structuredClone(template), id: `crew-${number}` });
      }
    });
    let current = watch;

    for (let number = 1; number <= 12; number += 1) {
      current = send(current, [`crew-${number}`]);
    }

    current = send(send(current, ["crew-13"], "task-2"), ["crew-14"]);

    expect(crewOf(current, "crew-13").target).not.toEqual(crewOf(current, "crew-1").target);
    expect(crewOf(current, "crew-14").target).toEqual(crewOf(current, "crew-1").target);
  });

  test("slots stay in the room and near the task, and are shared only once all 12 are held", () => {
    const room = DECK.rooms.archive;
    const watch = edit(openDrill(), (draft) => {
      const task = taskOf(draft, "task-1");
      const template = crewOf(draft, "crew-1");

      task.x = room.x + room.width - 1;
      task.y = room.y + room.height - 1;

      for (let number = 11; number <= 15; number += 1) {
        draft.crew.push({ ...structuredClone(template), id: `crew-${number}` });
      }
    });
    const task = taskOf(watch, "task-1");
    let current = watch;

    for (let number = 1; number <= 14; number += 1) {
      current = send(current, [`crew-${number}`]);

      if (number <= 12) {
        const held = current.crew
          .slice(0, number)
          .map((member) => `${member.target?.x},${member.target?.y}`);

        expect(new Set(held).size, `after crew-${number}`).toBe(number);
      }
    }

    const slots = current.crew.slice(0, 14).map((member) => member.target);
    const distinct = new Set(slots.map((slot) => `${slot?.x},${slot?.y}`));

    expect(distinct.size).toBe(12);

    for (const slot of slots) {
      expect(slot?.roomId).toBe("archive");
      expect(slot?.x).toBeGreaterThanOrEqual(room.x + 1);
      expect(slot?.x).toBeLessThanOrEqual(room.x + room.width - 1);
      expect(slot?.y).toBeGreaterThanOrEqual(room.y + 1);
      expect(slot?.y).toBeLessThanOrEqual(room.y + room.height - 1);
      expect(Math.hypot((slot?.x ?? 0) - task.x, (slot?.y ?? 0) - task.y)).toBeLessThanOrEqual(2);
    }

    // crew-13 shares crew-1's slot; crew-4 holds one alone.
    expect(crewOf(current, "crew-13").target).toEqual(crewOf(current, "crew-1").target);

    const freed = crewOf(current, "crew-4").target;
    const before = current.crew.map((member) => member.target);
    const refilled = send(issue(current, { type: "recallCrew", crewIds: ["crew-13", "crew-4"] }), [
      "crew-15",
    ]);

    expect(crewOf(refilled, "crew-15").target).toEqual(freed);

    for (const [index, member] of refilled.crew.entries()) {
      if (member.task !== null && member.id !== "crew-15") {
        expect(member.target).toEqual(before[index]);
      }
    }
  });

  test("with no route to the task they wait where they are", () => {
    const watch = edit(send(openDrill(), ["crew-1"]), (draft) => closeDoorsOf(draft, "reactor"));
    const before = crewOf(watch, "crew-1");
    const later = crewOf(steps(watch, 50), "crew-1");

    expect(later.task).toBe("task-1");
    expect({ x: later.x, y: later.y }).toEqual({ x: before.x, y: before.y });
  });

  test("losing their room's air makes them drop the task and flee", () => {
    const watch = edit(send(openDrill(), ["crew-1"]), (draft) => {
      draft.rooms.reactor.air = 0;
    });
    const member = crewOf(step(watch), "crew-1");

    expect(member.task).toBe(null);
    expect(member.activity).toBe("fleeing");
    expect(taskOf(step(watch), "task-1").state).toBe("open");
  });

  test("tasked crew breathe: a safe tick clears air debt, and with no escape they suffocate on time", () => {
    const sent = send(openDrill(), ["crew-1"]);
    const recovering = edit(sent, (draft) => (crewOf(draft, "crew-1").ticksWithoutAir = 50));

    expect(crewOf(step(recovering), "crew-1").ticksWithoutAir).toBe(0);

    let trapped = edit(sent, (draft) => {
      closeDoorsOf(draft, "reactor");
      draft.rooms.reactor.air = 0;
      draft.rooms.reactor.powered = false;
    });

    trapped = steps(trapped, 99);
    expect(crewOf(trapped, "crew-1").alive).toBe(true);

    trapped = step(trapped);
    expect(crewOf(trapped, "crew-1")).toMatchObject({ alive: false, task: null });
  });
});

describe("tasks and EVA", () => {
  function inRange(): Watch {
    let watch = openDrill();

    for (let tick = 0; tick < 2_000 && !canLaunchEva(watch, ["crew-1"]); tick += 1) {
      watch = step(watch);
    }

    return watch;
  }

  test("launching takes a tasked member off their task", () => {
    const launched = issue(send(inRange(), ["crew-1"]), { type: "launchEva", crewIds: ["crew-1"] });

    expect(crewOf(launched, "crew-1")).toMatchObject({ task: null, activity: "eva" });
  });

  test("crew on EVA can't be sent, and an EVA recall sends walkers back to their needs", () => {
    const launched = issue(inRange(), { type: "launchEva", crewIds: ["crew-1"] });

    expect(canSendCrew(launched, "task-1", ["crew-1"])).toBe(false);
    expect(send(launched, ["crew-1"])).toBe(launched);

    const recalled = issue(launched, { type: "recall" });

    expect(crewOf(recalled, "crew-1")).toMatchObject({ task: null, eva: null, activity: "idle" });
    expect(canSendCrew(recalled, "task-1", ["crew-1"])).toBe(true);
  });
});

describe("running tasks", () => {
  // Seed 1's comet watch with its drill, stepped to `tick`.
  function drillAt(tick: number): Watch {
    return steps(startWatch(comet(1), 1, { drill: true }), tick);
  }

  // A member standing on their slot of task-1, so the next tick counts.
  function onSlot(watch: Watch, crewId: CrewId): Watch {
    return edit(send(watch, [crewId]), (draft) => {
      const member = crewOf(draft, crewId);

      if (member.target !== null) {
        member.roomId = member.target.roomId;
        member.x = member.target.x;
        member.y = member.target.y;
      }
    });
  }

  test("a drill opens in the snapshot at 100 with its full clock, and the clock runs from 101", () => {
    const control = steps(startWatch(comet(1), 1), 100);
    const before = drillAt(99);
    const opened = step(before);

    expect(taskOf(before, "task-1").state).toBe("pending");
    expect(canEndWatch(before)).toBe(false);
    expect(send(before, ["crew-1"])).toBe(before);
    expect(taskOf(opened, "task-1")).toMatchObject({ state: "open", clock: 600 });
    expect(canEndWatch(opened)).toBe(false);
    expect(canEndWatch(control)).toBe(true);
    expect(crewOf(send(opened, ["crew-1"]), "crew-1").task).toBe("task-1");
    expect(taskOf(step(opened), "task-1").clock).toBe(599);
    expect(canEndWatch(drillAt(0))).toBe(false);
  });

  test("a drill nobody works escalates at 700 and stops holding End watch", () => {
    const last = drillAt(699);
    const ended = step(last);

    expect(taskOf(last, "task-1")).toMatchObject({ state: "open", clock: 1 });
    expect(canEndWatch(last)).toBe(false);
    expect(taskOf(ended, "task-1")).toMatchObject({ state: "escalated", clock: 0 });
    expect(canEndWatch(ended)).toBe(true);
  });

  test("work counts before the clock: finishing on the last tick is done", () => {
    const ready = onSlot(openDrill(), "crew-1");
    const finishing = edit(ready, (draft) => {
      taskOf(draft, "task-1").work = TASK_KINDS.drill.work - 1;
      taskOf(draft, "task-1").clock = 1;
    });
    const short = edit(finishing, (draft) => (taskOf(draft, "task-1").work -= 1));

    expect(taskOf(step(finishing), "task-1")).toMatchObject({ state: "done", clock: 1 });
    expect(taskOf(step(short), "task-1")).toMatchObject({ state: "escalated", clock: 0 });
  });

  test("arriving on the last stride still counts that tick's work", () => {
    // A stride is 0.2 tiles a tick (2 tiles a second).
    function nearSlot(gap: number): Watch {
      return edit(onSlot(openDrill(), "crew-1"), (draft) => {
        const member = crewOf(draft, "crew-1");

        member.x -= gap;
        taskOf(draft, "task-1").work = TASK_KINDS.drill.work - 1;
        taskOf(draft, "task-1").clock = 1;
      });
    }

    expect(taskOf(step(nearSlot(0.1)), "task-1").state).toBe("done");
    expect(taskOf(step(nearSlot(0.3)), "task-1").state).toBe("escalated");
  });

  test("an escalation runs its hook on the closed task, then sends its crew back to their needs", () => {
    const seen: { state: string; crew: (string | null)[] }[] = [];

    TASK_KINDS.drill.escalate = (draft, task) => {
      seen.push({ state: task.state, crew: draft.crew.map((member) => member.task) });
    };

    try {
      const expiring = edit(send(openDrill(), ["crew-1", "crew-2"]), (draft) => {
        taskOf(draft, "task-1").clock = 1;
      });
      const after = step(expiring);

      expect(taskOf(after, "task-1").state).toBe("escalated");
      expect(seen).toHaveLength(1);
      expect(seen[0]?.state).toBe("escalated");
      expect(seen[0]?.crew.slice(0, 2)).toEqual(["task-1", "task-1"]);

      for (const crewId of ["crew-1", "crew-2"] as const) {
        expect(crewOf(after, crewId)).toMatchObject({
          task: null,
          activity: "idle",
          target: null,
          route: [],
        });
      }
    } finally {
      delete TASK_KINDS.drill.escalate;
    }
  });

  test("a closed task sends its crew back to their needs and frees End watch", () => {
    let watch = send(openDrill(), ["crew-1", "crew-2"]);

    for (let tick = 0; tick < 2_000 && taskOf(watch, "task-1").state === "open"; tick += 1) {
      watch = step(watch);
    }

    expect(taskOf(watch, "task-1").state).toBe("done");
    expect(canEndWatch(watch)).toBe(true);

    for (const crewId of ["crew-1", "crew-2"] as const) {
      expect(crewOf(watch, crewId)).toMatchObject({ task: null, activity: "idle", target: null });
    }
  });

  test("each hook runs once, on its own path", () => {
    const done = vi.fn();
    const escalate = vi.fn();

    TASK_KINDS.drill.done = done;
    TASK_KINDS.drill.escalate = escalate;

    try {
      const finishing = edit(onSlot(openDrill(), "crew-1"), (draft) => {
        taskOf(draft, "task-1").work = TASK_KINDS.drill.work - 1;
      });

      steps(finishing, 5);
      expect(done).toHaveBeenCalledTimes(1);
      expect(escalate).not.toHaveBeenCalled();

      steps(drillAt(699), 5);
      expect(escalate).toHaveBeenCalledTimes(1);
      expect(done).toHaveBeenCalledTimes(1);
    } finally {
      delete TASK_KINDS.drill.done;
      delete TASK_KINDS.drill.escalate;
    }
  });

  test("a cleared task runs no hook, keeps its work, releases its crew and frees End watch", () => {
    const done = vi.fn();
    const escalate = vi.fn();
    const cleared = vi.fn(() => true);

    TASK_KINDS.drill.done = done;
    TASK_KINDS.drill.escalate = escalate;
    TASK_KINDS.drill.cleared = cleared;

    try {
      // Its last tick, one stride from finishing: clearing still comes first.
      const closing = edit(onSlot(openDrill(), "crew-1"), (draft) => {
        const task = taskOf(draft, "task-1");

        task.work = TASK_KINDS.drill.work - 1;
        task.clock = 1;
      });
      const after = step(closing);

      expect(taskOf(after, "task-1")).toMatchObject({
        state: "cleared",
        work: TASK_KINDS.drill.work - 1,
      });
      expect(done).not.toHaveBeenCalled();
      expect(escalate).not.toHaveBeenCalled();
      expect(crewOf(after, "crew-1")).toMatchObject({ task: null, activity: "idle", target: null });
      expect(canEndWatch(after)).toBe(true);

      steps(after, 5);
      expect(cleared).toHaveBeenCalledTimes(1);
    } finally {
      delete TASK_KINDS.drill.done;
      delete TASK_KINDS.drill.escalate;
      delete TASK_KINDS.drill.cleared;
    }
  });

  test("a pending task clears before it opens, and a closed one is never cleared", () => {
    const pending = startWatch(comet(1), 1, { drill: true });

    expect(taskOf(pending, "task-1").state).toBe("pending");
    TASK_KINDS.drill.cleared = () => true;

    try {
      expect(taskOf(step(pending), "task-1").state).toBe("cleared");
    } finally {
      delete TASK_KINDS.drill.cleared;
    }

    const escalated = drillAt(701);

    expect(taskOf(escalated, "task-1").state).toBe("escalated");
    TASK_KINDS.drill.cleared = () => true;

    try {
      expect(taskOf(step(escalated), "task-1").state).toBe("escalated");
    } finally {
      delete TASK_KINDS.drill.cleared;
    }
  });

  test("a hook that vents a later task's room and kills a worker stops that work at once", () => {
    TASK_KINDS.drill.escalate = (draft, task) => {
      if (task.id !== "task-1") {
        return;
      }

      draft.rooms.galley.air = 0;

      const victim = crewOf(draft, "crew-3");

      victim.alive = false;
      releaseCrew(victim);
    };

    try {
      let watch = edit(openDrill(), (draft) => {
        addTask(
          draft.tasks,
          { kind: "drill", roomId: "galley", x: 12, y: 2, opensAt: 0, subject: null },
          0,
        );
        taskOf(draft, "task-1").clock = 1;
      });

      watch = send(watch, ["crew-3", "crew-7"], "task-2");
      watch = edit(watch, (draft) => {
        for (const crewId of ["crew-3", "crew-7"] as const) {
          const member = crewOf(draft, crewId);

          if (member.target !== null) {
            member.roomId = member.target.roomId;
            member.x = member.target.x;
            member.y = member.target.y;
          }
        }
      });

      const after = step(watch);

      expect(taskOf(after, "task-1").state).toBe("escalated");
      expect(taskOf(after, "task-2").work).toBe(0);
      expect(crewOf(after, "crew-3")).toMatchObject({ alive: false, task: null });
    } finally {
      delete TASK_KINDS.drill.escalate;
    }
  });

  test("work is kept across a recall, and a worker keeps earning after another is recalled", () => {
    let watch = send(send(openDrill(), ["crew-2"]), ["crew-1"]);

    for (let tick = 0; tick < 1_000; tick += 1) {
      if (isOnSlot(crewOf(watch, "crew-1")) && isOnSlot(crewOf(watch, "crew-2"))) {
        break;
      }

      watch = step(watch);
    }

    const recalled = issue(watch, { type: "recallCrew", crewIds: ["crew-2"] });
    const workAtRecall = taskOf(recalled, "task-1").work;

    expect(workAtRecall).toBeGreaterThan(0);
    expect(taskOf(steps(recalled, 5), "task-1").work).toBe(workAtRecall + 5);

    const allRecalled = issue(recalled, { type: "recallCrew", crewIds: ["crew-1"] });

    expect(taskOf(steps(allRecalled, 5), "task-1").work).toBe(workAtRecall);

    let resent = send(steps(allRecalled, 5), ["crew-1"]);

    expect(taskOf(resent, "task-1").work).toBe(workAtRecall);

    for (let tick = 0; tick < 1_000 && !isOnSlot(crewOf(resent, "crew-1")); tick += 1) {
      resent = step(resent);
    }

    expect(taskOf(steps(resent, 3), "task-1").work).toBeGreaterThan(workAtRecall);
  });

  test("an escalation can raise a follow-on incident with its own id and full clock", () => {
    TASK_KINDS.drill.escalate = (draft, task) => {
      if (task.id === "task-1") {
        addTask(
          draft.tasks,
          {
            kind: "drill",
            roomId: "galley",
            x: 12,
            y: 2,
            opensAt: draft.tick + 1,
            subject: null,
          },
          draft.tick + 1,
        );
      }
    };

    try {
      const escalated = step(drillAt(699));
      const successor = taskOf(escalated, "task-2");

      expect(taskOf(escalated, "task-1").state).toBe("escalated");
      expect(successor).toMatchObject({ state: "open", clock: 600, work: 0 });
      expect(canEndWatch(escalated)).toBe(false);
      expect(taskOf(step(escalated), "task-2").clock).toBe(599);

      const sent = send(escalated, ["crew-1"], "task-2");

      expect(crewOf(sent, "crew-1").task).toBe("task-2");
      expect(send(escalated, ["crew-1"], "task-1")).toBe(escalated);
    } finally {
      delete TASK_KINDS.drill.escalate;
    }
  });

  test("a task without a clock never holds End watch", () => {
    const clock = TASK_KINDS.drill.clock;

    TASK_KINDS.drill.clock = null;

    try {
      const watch = drillAt(100);

      expect(taskOf(watch, "task-1")).toMatchObject({ state: "open", clock: null });
      expect(canEndWatch(watch)).toBe(true);
      expect(taskOf(steps(watch, 700), "task-1").state).toBe("open");
    } finally {
      TASK_KINDS.drill.clock = clock;
    }
  });
});
