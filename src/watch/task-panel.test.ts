import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  addTask,
  createShip,
  doorsOf,
  isOnSlot,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type CrewId,
  type CrewMember,
  type Task,
  type TaskKindSpec,
  type Watch,
} from "../sim";
import {
  crewPhase,
  expectedLine,
  isPanelTask,
  panelTasks,
  prunePicks,
  taskLine,
  taskTransitions,
} from "./task-panel";

// The panel's cases are built on the drill: no kind the ship's state seeds may
// draw from the task stream before it or add tasks of its own.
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

// Seed 1's comet watch with its drill (in the archive) already open.
function openDrill(): Watch {
  const watch = structuredClone(
    startWatch({ ...createShip(1), expedition: "comet" }, 1, { drill: true }),
  );

  taskOf(watch, "task-1").state = "open";

  return watch;
}

function taskOf(watch: Watch, id: string): Task {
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

// A second drill in the medbay, open, after the archive one.
function twoDrills(): Watch {
  const watch = openDrill();

  addTask(
    watch.tasks,
    { kind: "drill", roomId: "medbay", x: 3, y: 3, opensAt: 0, subject: null },
    0,
  );

  return watch;
}

// The open drill with a quarrel about Kofi (crew-8), woken earthborn not yet
// integrated, open beside it in the archive (task-2), and Mateo (crew-1) sent
// to the drill.
function quarrelBeside(): Watch {
  const watch = openDrill();
  const drill = taskOf(watch, "task-1");
  const kofi = crewOf(watch, "crew-8");

  kofi.origin = "earthborn";
  kofi.integrated = false;

  addTask(
    watch.tasks,
    { kind: "friction", roomId: "archive", x: drill.x, y: drill.y, opensAt: 0, subject: "crew-8" },
    0,
  );

  return issue(watch, { type: "sendCrew", taskId: "task-1", crewIds: ["crew-1"] });
}

// Stood on their slot, as if they had walked there.
function onSlot(watch: Watch, id: CrewId): Watch {
  const placed = structuredClone(watch);
  const member = crewOf(placed, id);

  if (member.target !== null) {
    member.roomId = member.target.roomId;
    member.x = member.target.x;
    member.y = member.target.y;
  }

  return placed;
}

describe("taskLine", () => {
  test("a drill as it opens shows its full clock and no work", () => {
    const watch = openDrill();

    expect(taskLine(taskOf(watch, "task-1"), watch)).toEqual({
      title: "Drill · Archive",
      halt: null,
      clock: "1:00",
      isShort: false,
      work: "0 / 15 s",
    });
  });

  test("the clock is short under 10 s, rounded down, and work is whole crew-seconds", () => {
    const watch = openDrill();
    const task = taskOf(watch, "task-1");

    expect(taskLine({ ...task, clock: 10 * TICKS_PER_SECOND, work: 74 }, watch)).toMatchObject({
      clock: "0:10",
      isShort: false,
      work: "7 / 15 s",
    });
    expect(taskLine({ ...task, clock: 10 * TICKS_PER_SECOND - 1 }, watch)).toMatchObject({
      clock: "0:09",
      isShort: true,
    });
  });

  test("a task without a clock shows only its work", () => {
    const watch = openDrill();
    const task = taskOf(watch, "task-1");

    expect(taskLine({ ...task, clock: null }, watch)).toMatchObject({
      clock: null,
      isShort: false,
    });
  });

  test("a kind's label names what each task is about, in the title and the announcements", () => {
    const kind: TaskKindSpec = TASK_KINDS.drill;
    const before = twoDrills();

    taskOf(before, "task-1").subject = "crew-1";
    taskOf(before, "task-2").subject = "crew-2";
    taskOf(before, "task-2").roomId = "archive";

    // As a real label would: read the subject's record, falling back to the
    // subject alone once the record is gone.
    kind.label = (task, watch) =>
      watch.crew.find((member) => member.id === task.subject)?.name ?? `${task.subject ?? "?"}`;

    try {
      const first = crewOf(before, "crew-1").name;
      const second = crewOf(before, "crew-2").name;

      expect(taskLine(taskOf(before, "task-1"), before).title).toBe(`Drill (${first}) · Archive`);
      expect(taskLine(taskOf(before, "task-2"), before).title).toBe(`Drill (${second}) · Archive`);

      // The closing's hook removed its subject's record: it is still named as
      // the player last saw it.
      const after = structuredClone(before);

      taskOf(after, "task-1").state = "done";
      after.crew = after.crew.filter((member) => member.id !== "crew-1");

      expect(taskTransitions(before, after)).toBe(`Drill (${first}) in the archive done`);

      // Opened and closed between two snapshots: named from the later one.
      const unseen = structuredClone(before);

      taskOf(unseen, "task-2").state = "pending";

      const ranOut = structuredClone(after);

      taskOf(ranOut, "task-2").state = "escalated";
      ranOut.crew = ranOut.crew.filter((member) => member.id !== "crew-2");

      expect(taskTransitions(unseen, ranOut)).toBe(
        `Drill (${first}) in the archive done · Drill (crew-2) in the archive ran out`,
      );
    } finally {
      delete kind.label;
    }
  });
});

describe("a quarrel's halt", () => {
  test("the heading says so while the quarrel is open, for the watch once it ran out, and nothing once settled", () => {
    const open = quarrelBeside();

    expect(taskLine(taskOf(open, "task-1"), open).halt).toBe("halted by friction");
    expect(taskLine(taskOf(open, "task-2"), open)).toMatchObject({
      title: "Friction (Kofi) · Archive",
      halt: null,
    });

    const settled = structuredClone(open);

    taskOf(settled, "task-2").state = "done";

    expect(taskLine(taskOf(settled, "task-1"), settled).halt).toBeNull();

    const ranOut = structuredClone(open);

    taskOf(ranOut, "task-2").state = "escalated";

    expect(taskLine(taskOf(ranOut, "task-1"), ranOut).halt).toBe("halted for this watch");
  });

  test("its running out is announced with the room that stays halted, and the spread's opening", () => {
    const open = quarrelBeside();
    const last = structuredClone(open);

    taskOf(last, "task-2").clock = 1;

    const after = step(last);
    const spread = after.tasks.find((task) => task.id === "task-3");

    expect(spread?.kind).toBe("friction");
    expect(taskTransitions(open, after)).toBe(
      `Friction (Kofi) in the archive ran out, the archive stays halted · Friction (Kofi) in the ${spread?.roomId}, 1:00 to act`,
    );
  });
});

describe("taskTransitions", () => {
  test("a drill opening is announced with the time to act", () => {
    const pending = startWatch({ ...createShip(1), expedition: "comet" }, 1, { drill: true });

    expect(taskTransitions(pending, openDrill())).toBe("Drill in the archive, 1:00 to act");
  });

  test("a closing is announced once, and clock ticks never are", () => {
    const open = openDrill();
    const ticked = structuredClone(open);

    taskOf(ticked, "task-1").clock = 500;

    const done = structuredClone(ticked);

    taskOf(done, "task-1").state = "done";

    expect(taskTransitions(open, ticked)).toBe("");
    expect(taskTransitions(ticked, done)).toBe("Drill in the archive done");
    expect(taskTransitions(done, done)).toBe("");
  });

  test("a task cleared while open is announced; cleared from pending, or on mount, is silent", () => {
    const open = openDrill();
    const cleared = structuredClone(open);

    taskOf(cleared, "task-1").state = "cleared";

    const pending = structuredClone(open);

    taskOf(pending, "task-1").state = "pending";

    expect(taskTransitions(open, cleared)).toBe("Drill in the archive cleared");
    expect(taskTransitions(pending, cleared)).toBe("");
    expect(taskTransitions(null, cleared)).toBe("");
    expect(taskTransitions(cleared, cleared)).toBe("");
  });

  test("one batch lists every change, closings first", () => {
    const before = twoDrills();

    taskOf(before, "task-2").state = "pending";

    const after = structuredClone(before);

    taskOf(after, "task-1").state = "escalated";
    taskOf(after, "task-2").state = "open";

    expect(taskTransitions(before, after)).toBe(
      "Drill in the archive ran out · Drill in the medbay, 1:00 to act",
    );
  });

  test("a later task closing is still announced before an earlier one opening", () => {
    const before = twoDrills();

    taskOf(before, "task-1").state = "pending";

    const after = structuredClone(before);

    taskOf(after, "task-1").state = "open";
    taskOf(after, "task-2").state = "done";

    expect(taskTransitions(before, after)).toBe(
      "Drill in the medbay done · Drill in the archive, 1:00 to act",
    );
  });
});

describe("crewPhase", () => {
  test("walking on the way, waiting behind a closed door, working on the slot", () => {
    let watch = issue(openDrill(), { type: "sendCrew", taskId: "task-1", crewIds: ["crew-1"] });

    expect(crewOf(watch, "crew-1").roomId).not.toBe("archive");
    expect(crewPhase(watch, crewOf(watch, "crew-1"))).toBe("walking");

    const shut = structuredClone(watch);

    for (const door of doorsOf("archive")) {
      shut.doors[door.id].open = false;
    }

    expect(crewPhase(shut, crewOf(shut, "crew-1"))).toBe("waiting");

    for (let count = 0; count < 600 && !isOnSlot(crewOf(watch, "crew-1")); count += 1) {
      watch = step(watch);
    }

    expect(crewPhase(watch, crewOf(watch, "crew-1"))).toBe("working");
  });

  test("on the slot in a room that lost its air is waiting, not working", () => {
    const watch = issue(openDrill(), { type: "sendCrew", taskId: "task-1", crewIds: ["crew-1"] });
    const vented = structuredClone(watch);
    const member = crewOf(vented, "crew-1");

    if (member.target !== null) {
      member.roomId = member.target.roomId;
      member.x = member.target.x;
      member.y = member.target.y;
    }

    expect(crewPhase(vented, crewOf(vented, "crew-1"))).toBe("working");

    vented.rooms.archive.air = 0;

    expect(crewPhase(vented, crewOf(vented, "crew-1"))).toBe("waiting");
  });

  test("on the slot under a quarrel is halted; on the way, walking or waiting as ever", () => {
    const sent = quarrelBeside();

    expect(crewPhase(sent, crewOf(sent, "crew-1"))).toBe("walking");

    const shut = structuredClone(sent);

    for (const door of doorsOf("archive")) {
      shut.doors[door.id].open = false;
    }

    expect(crewPhase(shut, crewOf(shut, "crew-1"))).toBe("waiting");

    const placed = onSlot(sent, "crew-1");

    expect(crewPhase(placed, crewOf(placed, "crew-1"))).toBe("halted");

    const vented = structuredClone(placed);

    vented.rooms.archive.air = 0;

    expect(crewPhase(vented, crewOf(vented, "crew-1"))).toBe("waiting");

    const settled = structuredClone(placed);

    taskOf(settled, "task-2").state = "done";

    expect(crewPhase(settled, crewOf(settled, "crew-1"))).toBe("working");
  });

  test("off the slot in a room that lost its air is waiting, not walking", () => {
    const watch = issue(openDrill(), { type: "sendCrew", taskId: "task-1", crewIds: ["crew-1"] });
    const vented = structuredClone(watch);
    const roomId = crewOf(vented, "crew-1").roomId;

    expect(roomId).not.toBe("archive");
    expect(crewPhase(vented, crewOf(vented, "crew-1"))).toBe("walking");

    vented.rooms[roomId].air = 0;

    expect(crewPhase(vented, crewOf(vented, "crew-1"))).toBe("waiting");
  });
});

describe("prunePicks", () => {
  test("a pick who goes on EVA is dropped, and stays unpicked once back aboard", () => {
    const watch = openDrill();
    const picks = new Map([["task-1", ["crew-2", "crew-7"]]] as const);

    expect(prunePicks(picks, watch)).toBe(picks);

    // The target in range, crew-2 launched, then recalled before the airlock.
    const inRange = structuredClone(watch);

    if (inRange.expedition !== null) {
      inRange.expedition.inRangeTick = 0;
    }

    const onEva = issue(inRange, { type: "launchEva", crewIds: ["crew-2"] });
    const pruned = prunePicks(picks, onEva);

    expect(pruned.get("task-1")).toEqual(["crew-7"]);

    const back = issue(onEva, { type: "recall" });

    expect(crewOf(back, "crew-2").eva).toBeNull();
    expect(prunePicks(pruned, back).get("task-1")).toEqual(["crew-7"]);
  });

  test("a closed task's picks go", () => {
    const watch = openDrill();

    taskOf(watch, "task-1").state = "done";

    expect(prunePicks(new Map([["task-1", ["crew-2"]]] as const), watch).size).toBe(0);
  });
});

describe("the breach", () => {
  test("the panel never announces it opening or running out", () => {
    const pending = startWatch(createShip(1), 1, { breach: true });
    const breach = pending.tasks.find((task) => task.kind === "breach");

    expect(breach?.state).toBe("pending");
    expect(isPanelTask(breach!)).toBe(false);

    const opened = structuredClone(pending);
    const task = opened.tasks.find((candidate) => candidate.kind === "breach")!;

    task.state = "open";

    const ranOut = structuredClone(opened);

    ranOut.tasks.find((candidate) => candidate.kind === "breach")!.state = "escalated";

    expect(taskTransitions(null, opened)).toBe("");
    expect(taskTransitions(pending, opened)).toBe("");
    expect(taskTransitions(opened, ranOut)).toBe("");
  });

  test("beside another task, it is neither a row nor counted as expected", () => {
    const watch = structuredClone(startWatch(createShip(1), 1, { breach: true }));

    addTask(
      watch.tasks,
      { kind: "drill", roomId: "medbay", x: 3, y: 3, opensAt: 9999, subject: null },
      0,
    );

    const drill = watch.tasks.find((task) => task.kind === "drill")!;
    const breach = watch.tasks.find((task) => task.kind === "breach")!;

    expect(breach.state).toBe("pending");
    expect(drill.state).toBe("pending");
    expect(expectedLine(watch)).toBe("Drill expected");

    breach.state = "open";
    drill.state = "open";

    expect(panelTasks(watch, "open").map((task) => task.id)).toEqual([drill.id]);
    expect(panelTasks(watch, "pending")).toEqual([]);
  });
});
