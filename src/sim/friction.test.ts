import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { SIDE_ROOM_IDS, type RoomId } from "./deck";
import {
  addTask,
  canEndWatch,
  createShip,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  taskHalt,
  type CrewId,
  type CrewMember,
  type EvaPhase,
  type Ship,
  type Task,
  type TaskId,
  type Watch,
} from "./index";
import { breachTask } from "./breach";
import { nextFloat, toSeed } from "./rng";
import { JOURNEYMAN, type Person } from "./ship";
import { TASK_SALT } from "./tasks";

// Every case below adds its own tasks; the seeded route stubs nothing, and
// no fallback incident (docs/adr/0015) fills the watch they leave empty.
beforeEach(() => {
  vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
  vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34];
const FRICTION = TASK_KINDS.friction;
const DRILL = TASK_KINDS.drill;

// Seed 1's ten, with Mateo (crew-1) an integrated doctrine journeyman who can
// settle a quarrel, and Kofi (crew-8) and Leila (crew-9) earthborn woken and
// not yet integrated.
const SETTLER: CrewId = "crew-1";
const WORKER: CrewId = "crew-2";
const KOFI: CrewId = "crew-8";
const LEILA: CrewId = "crew-9";

function quarrelShip(unintegrated: CrewId[] = [KOFI, LEILA]): Ship {
  const ship = createShip(1);

  return {
    ...ship,
    expedition: "comet",
    crew: ship.crew.map((person) => {
      if (person.id === SETTLER) {
        return { ...person, skill: { kind: "doctrine", level: JOURNEYMAN } };
      }

      if (unintegrated.includes(person.id)) {
        return { ...person, origin: "earthborn", integrated: false };
      }

      return person;
    }),
  };
}

// A test-owned copy with direct edits: Watch is plain public data.
function edit(watch: Watch, change: (draft: Watch) => void): Watch {
  const draft = structuredClone(watch);

  change(draft);

  return draft;
}

function steps(watch: Watch, count: number): Watch {
  let current = watch;

  for (let tick = 0; tick < count; tick += 1) {
    current = step(current);
  }

  return current;
}

function crewOf(watch: Watch, crewId: CrewId): CrewMember {
  const member = watch.crew.find((candidate) => candidate.id === crewId);

  if (member === undefined) {
    throw new Error(`no ${crewId}`);
  }

  return member;
}

function taskOf(watch: Watch, taskId: TaskId): Task {
  const task = watch.tasks.find((candidate) => candidate.id === taskId);

  if (task === undefined) {
    throw new Error(`no ${taskId}`);
  }

  return task;
}

function quarrelsOf(watch: Watch): Task[] {
  return watch.tasks.filter((task) => task.kind === "friction");
}

// Stood on their slot, as if they had walked there.
function placeOnSlot(draft: Watch, crewId: CrewId): void {
  const member = crewOf(draft, crewId);

  if (member.target === null) {
    throw new Error(`${crewId} has no slot`);
  }

  member.roomId = member.target.roomId;
  member.x = member.target.x;
  member.y = member.target.y;
}

// Seed 1's comet watch before the target is in range: its drill (task-1) and
// a quarrel about Kofi (task-2) both open in the drill's room, Mei (crew-2)
// on the drill's slot and Mateo on the quarrel's.
function haltedDrill(): Watch {
  const watch = startWatch(quarrelShip(), 1, { drill: true });
  const drill = taskOf(watch, "task-1");

  drill.state = "open";
  addTask(
    watch.tasks,
    { kind: "friction", roomId: drill.roomId, x: drill.x, y: drill.y, opensAt: 0, subject: KOFI },
    0,
  );

  const sent = issue(issue(watch, { type: "sendCrew", taskId: "task-1", crewIds: [WORKER] }), {
    type: "sendCrew",
    taskId: "task-2",
    crewIds: [SETTLER],
  });

  return edit(sent, (draft) => {
    placeOnSlot(draft, WORKER);
    placeOnSlot(draft, SETTLER);
  });
}

// The same tasks with the quarrel listed first.
function quarrelFirst(watch: Watch): Watch {
  return edit(watch, (draft) => draft.tasks.reverse());
}

describe("seeding", () => {
  const seed = FRICTION.seed;

  if (seed === undefined) {
    throw new Error("friction seeds");
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test("nobody unintegrated, nobody to settle it or a crew of one: no quarrel, and the stream is untouched", () => {
    const ship = quarrelShip();
    const ships: Ship[] = [
      quarrelShip([]),
      {
        ...ship,
        crew: ship.crew.filter((person) => person.skill?.kind !== "doctrine"),
      },
      { ...ship, crew: ship.crew.filter((person) => person.id === KOFI) },
    ];

    for (const candidate of ships) {
      for (const state of SEEDS) {
        const source = { rng: toSeed(state ^ TASK_SALT) };

        expect(seed(candidate, source, { breachRoom: null })).toEqual([]);
        expect(source.rng).toBe(toSeed(state ^ TASK_SALT));
      }
    }
  });

  test("1 in 4 for each unintegrated earthborn, up to 3 in 4", () => {
    const between = rngWhere((draw) => draw >= 0.25 && draw < 0.5);
    const atCap = rngWhere((draw) => draw >= 0.75);
    const four: CrewId[] = ["crew-6", "crew-7", KOFI, LEILA];
    const five: CrewId[] = ["crew-5", ...four];

    expect(seed(quarrelShip([KOFI]), { rng: between }, { breachRoom: null })).toEqual([]);
    expect(seed(quarrelShip([KOFI, LEILA]), { rng: between }, { breachRoom: null })).toHaveLength(
      1,
    );
    expect(seed(quarrelShip(four), { rng: atCap }, { breachRoom: null })).toEqual([]);
    expect(seed(quarrelShip(five), { rng: atCap }, { breachRoom: null })).toEqual([]);
  });

  test("a seeded quarrel names someone unintegrated, sits in a side room other than the breach's and opens 20 s to 2 min in", () => {
    const ship = quarrelShip();
    let seeded = 0;

    for (let state = 1; state <= 400; state += 1) {
      for (const quarrel of seed(ship, { rng: toSeed(state) }, { breachRoom: "galley" })) {
        seeded += 1;
        expect([KOFI, LEILA]).toContain(quarrel.subject);
        expect(SIDE_ROOM_IDS).toContain(quarrel.roomId);
        expect(quarrel.roomId).not.toBe("galley");
        expect(quarrel.opensAt).toBeGreaterThanOrEqual(200);
        expect(quarrel.opensAt).toBeLessThanOrEqual(1_200);
        expect(quarrel.kind).toBe("friction");
      }
    }

    expect(seeded).toBeGreaterThan(0);
  });
});

describe("who settles it", () => {
  // Kofi, given a skill, an origin and whether he is integrated.
  function as(change: Partial<Person>): CrewMember {
    return { ...crewOf(haltedDrill(), KOFI), ...change };
  }

  test.each([
    ["a shipborn doctrine journeyman", { origin: "shipborn", integrated: true }, 0.5, true],
    [
      "an integrated earthborn doctrine journeyman",
      { origin: "earthborn", integrated: true },
      0.5,
      true,
    ],
    ["an integrated doctrine member just below journeyman", { integrated: true }, 0.49, false],
    [
      "an unintegrated earthborn doctrine master",
      { origin: "earthborn", integrated: false },
      0.9,
      false,
    ],
  ] as const)("%s", (_, origin, level, canSettle) => {
    const member = as({ ...origin, skill: { kind: "doctrine", level } });

    expect(FRICTION.canWork(member)).toBe(canSettle);
  });

  test("a journeyman of another trade, or someone without one, can't", () => {
    expect(
      FRICTION.canWork(as({ integrated: true, skill: { kind: "medicine", level: 0.9 } })),
    ).toBe(false);
    expect(FRICTION.canWork(as({ integrated: true, skill: null }))).toBe(false);
  });
});

describe("the halt", () => {
  test("while the quarrel is open the drill there gains nothing and keeps its worker; settled, it goes on from where it was", () => {
    const start = edit(haltedDrill(), (draft) => (taskOf(draft, "task-1").work = 50));
    const quarrelling = steps(start, 10);

    expect(taskOf(quarrelling, "task-1").work).toBe(50);
    expect(taskOf(quarrelling, "task-2").work).toBe(10);
    expect(crewOf(quarrelling, WORKER).task).toBe("task-1");
    expect(taskHalt(quarrelling, taskOf(quarrelling, "task-1"))).toBe("open");
    expect(taskHalt(quarrelling, taskOf(quarrelling, "task-2"))).toBeNull();

    const settled = step(
      edit(quarrelling, (draft) => (taskOf(draft, "task-2").work = FRICTION.work - 1)),
    );

    expect(taskOf(settled, "task-2").state).toBe("done");
    expect(quarrelsOf(settled)).toHaveLength(1);
    expect(taskHalt(settled, taskOf(settled, "task-1"))).toBeNull();
    expect(taskOf(step(settled), "task-1").work).toBe(51);
  });

  test.each([
    ["drill listed first", (watch: Watch) => watch],
    ["quarrel listed first", quarrelFirst],
  ])("%s: the halt is the room's as the tick began", (_, order) => {
    const placed = order(haltedDrill());

    // A quarrel opening this tick halts from the next.
    const opening = edit(placed, (draft) => {
      const quarrel = taskOf(draft, "task-2");

      quarrel.state = "pending";
      quarrel.opensAt = draft.tick + 1;
    });
    const opened = step(opening);

    expect(taskOf(opened, "task-2").state).toBe("open");
    expect(taskOf(opened, "task-1").work).toBe(1);
    expect(taskOf(step(opened), "task-1").work).toBe(1);

    // A quarrel settled this tick still halted it.
    const settling = edit(placed, (draft) => (taskOf(draft, "task-2").work = FRICTION.work - 1));
    const settled = step(settling);

    expect(taskOf(settled, "task-2").state).toBe("done");
    expect(taskOf(settled, "task-1").work).toBe(0);
    expect(taskOf(step(settled), "task-1").work).toBe(1);

    // A quarrel running out on the drill's last tick keeps it from finishing,
    // and its room stays halted after.
    const lastTick = edit(placed, (draft) => {
      taskOf(draft, "task-1").work = DRILL.work - 1;
      taskOf(draft, "task-2").clock = 1;
    });
    const ranOut = step(lastTick);

    expect(taskOf(ranOut, "task-2").state).toBe("escalated");
    expect(taskOf(ranOut, "task-1")).toMatchObject({ state: "open", work: DRILL.work - 1 });

    const later = steps(ranOut, 20);

    expect(taskOf(later, "task-1").work).toBe(DRILL.work - 1);
    expect(taskHalt(later, taskOf(later, "task-1"))).toBe("escalated");
  });
});

describe("the spread", () => {
  test("draws from the task stream and writes it back, leaving the watch's own stream alone", () => {
    const escalate = FRICTION.escalate;

    if (escalate === undefined) {
      throw new Error("friction escalates");
    }

    const before = haltedDrill();
    const after = edit(before, (draft) => {
      const quarrel = taskOf(draft, "task-2");

      quarrel.state = "escalated";
      escalate(draft, quarrel);
    });

    expect(quarrelsOf(after)).toHaveLength(2);
    expect(after.rng).toBe(before.rng);
    expect(after.taskRng).not.toBe(before.taskRng);
  });

  // The snapshot after the tick on which `taskId` runs out.
  function expire(watch: Watch, taskId: TaskId): Watch {
    return step(edit(watch, (draft) => (taskOf(draft, taskId).clock = 1)));
  }

  test("run out, a quarrel opens at once in another breathable room, three rooms at most, each staying halted", () => {
    const placed = haltedDrill();
    const first = taskOf(placed, "task-2");
    const once = expire(placed, "task-2");
    const second = quarrelsOf(once).at(-1);

    expect(quarrelsOf(once)).toHaveLength(2);
    expect(second).toMatchObject({ state: "open", subject: KOFI, opensAt: once.tick });
    expect(SIDE_ROOM_IDS).toContain(second?.roomId);
    expect(second?.roomId).not.toBe(first.roomId);

    const twice = expire(once, second?.id ?? "task-0");
    const third = quarrelsOf(twice).at(-1);

    expect(quarrelsOf(twice)).toHaveLength(3);
    expect(third?.roomId).not.toBe(first.roomId);
    expect(third?.roomId).not.toBe(second?.roomId);

    const thrice = expire(twice, third?.id ?? "task-0");

    expect(quarrelsOf(thrice)).toHaveLength(3);
    expect(quarrelsOf(thrice).every((quarrel) => quarrel.state === "escalated")).toBe(true);
    expect(canEndWatch(thrice)).toBe(false);

    // The drill's room stays halted; the drill still holds End watch.
    expect(taskHalt(thrice, taskOf(thrice, "task-1"))).toBe("escalated");
  });

  test("work in another room goes on, and a task in the spread's room finishes on the tick the quarrel spreads there", () => {
    const placed = haltedDrill();
    const halted = taskOf(placed, "task-1").roomId;
    const elsewhere = SIDE_ROOM_IDS.find((roomId) => roomId !== halted);

    if (elsewhere === undefined) {
      throw new Error("no other room");
    }

    // A drill there, listed after the quarrel, two crew-ticks short, with
    // Yusuf (crew-3) on its slot; every other side room airless, so the
    // quarrel can only spread there.
    const ready = edit(placed, (draft) => {
      const drill = addTask(
        draft.tasks,
        { kind: "drill", roomId: elsewhere, x: 0, y: 0, opensAt: 0, subject: null },
        draft.tick,
      );

      drill.work = DRILL.work - 2;

      for (const roomId of SIDE_ROOM_IDS) {
        if (roomId !== halted && roomId !== elsewhere) {
          draft.rooms[roomId].air = 0;
        }
      }
    });
    const sent = edit(
      issue(ready, { type: "sendCrew", taskId: "task-3", crewIds: ["crew-3"] }),
      (draft) => {
        placeOnSlot(draft, "crew-3");
      },
    );
    const going = step(sent);

    expect(taskOf(going, "task-3").work).toBe(DRILL.work - 1);
    expect(taskOf(going, "task-1").work).toBe(0);

    const spread = step(edit(going, (draft) => (taskOf(draft, "task-2").clock = 1)));

    expect(quarrelsOf(spread).at(-1)).toMatchObject({ roomId: elsewhere, state: "open" });
    expect(taskOf(spread, "task-3").state).toBe("done");
  });

  test("it spreads only into a room with air, never an unpatched breach's, and ends where there is none", () => {
    // Seed 1's watch with a breach, before it opens, with a quarrel in a
    // room of its own: only that room, `open` and the breach's room keep
    // their air.
    function breachWatch(open: RoomId | null, patched: boolean): Watch {
      const watch = startWatch({ ...quarrelShip(), expedition: null }, 1, { breach: true });
      const breach = watch.breach;

      if (breach === null) {
        throw new Error("the watch needs a breach");
      }

      const quarrelRoom = SIDE_ROOM_IDS.find(
        (roomId) => roomId !== breach.roomId && roomId !== open,
      );

      if (quarrelRoom === undefined) {
        throw new Error("no room for the quarrel");
      }

      addTask(
        watch.tasks,
        { kind: "friction", roomId: quarrelRoom, x: 0, y: 0, opensAt: 0, subject: KOFI },
        0,
      );

      return edit(watch, (draft) => {
        draft.breach = { ...breach, patched };

        for (const roomId of SIDE_ROOM_IDS) {
          const keepsAir = roomId === open || roomId === breach.roomId || roomId === quarrelRoom;

          if (!keepsAir) {
            draft.rooms[roomId].air = 0;
          }
        }
      });
    }

    const watch = startWatch({ ...quarrelShip(), expedition: null }, 1, { breach: true });
    const breachRoom = watch.breach?.roomId ?? null;
    const open = SIDE_ROOM_IDS.find((roomId) => roomId !== breachRoom) ?? null;

    expect(breachTask(watch).opensAt).toBeGreaterThan(1);

    // The quarrel is the watch's only task after its breach, task-2. Its own
    // room has air but already a quarrel, so the breach's room is the only
    // other way out.
    expect(quarrelsOf(expire(breachWatch(open, false), "task-2")).at(-1)?.roomId).toBe(open);
    expect(quarrelsOf(expire(breachWatch(null, false), "task-2"))).toHaveLength(1);
    expect(quarrelsOf(expire(breachWatch(null, true), "task-2")).at(-1)?.roomId).toBe(breachRoom);
  });

  test("it names another unintegrated member aboard once the first is gone, and ends when none is left aboard", () => {
    const hook = FRICTION.escalate;

    if (hook === undefined) {
      throw new Error("friction escalates");
    }

    const escalate: (draft: Watch, task: Task) => void = hook;

    const placed = haltedDrill();

    // As the hook runs inside a tick: on a draft, with the task escalated.
    function spreadFrom(change: (draft: Watch) => void): Task[] {
      return quarrelsOf(
        edit(placed, (draft) => {
          change(draft);

          const quarrel = taskOf(draft, "task-2");

          quarrel.state = "escalated";
          escalate(draft, quarrel);
        }),
      );
    }

    expect(spreadFrom(() => {}).at(-1)?.subject).toBe(KOFI);

    const kofiDead = spreadFrom((draft) => (crewOf(draft, KOFI).alive = false));

    expect(kofiDead).toHaveLength(2);
    expect(kofiDead.at(-1)?.subject).toBe(LEILA);

    // Leila on EVA, in `phase`: still aboard while she walks to the airlock,
    // outside from the tick she steps through.
    function onEva(phase: EvaPhase): (draft: Watch) => void {
      return (draft) => {
        crewOf(draft, KOFI).alive = false;
        crewOf(draft, LEILA).eva = {
          phase,
          crossed: 0,
          suitAir: 1_000,
          spot: 0,
          work: 0,
          carried: { feedstock: 0, water: 0, record: false },
        };
      };
    }

    expect(spreadFrom(onEva("to-airlock")).at(-1)?.subject).toBe(LEILA);
    expect(spreadFrom(onEva("outbound"))).toHaveLength(1);
    expect(spreadFrom(onEva("working"))).toHaveLength(1);
    expect(
      spreadFrom((draft) => {
        crewOf(draft, KOFI).alive = false;
        crewOf(draft, LEILA).alive = false;
      }),
    ).toHaveLength(1);

    // Kofi left alone aboard: nobody to quarrel with.
    expect(
      spreadFrom((draft) => {
        for (const member of draft.crew) {
          member.alive = member.id === KOFI;
        }
      }),
    ).toHaveLength(1);
  });
});

describe("End watch", () => {
  test("waits while any quarrel is open, and is offered once all are closed", () => {
    const watch = startWatch(quarrelShip(), 1);

    addTask(
      watch.tasks,
      { kind: "friction", roomId: "galley", x: 0, y: 0, opensAt: 0, subject: KOFI },
      0,
    );

    expect(canEndWatch(edit(watch, (draft) => (draft.tasks = [])))).toBe(true);
    expect(canEndWatch(watch)).toBe(false);

    const spread = step(edit(watch, (draft) => (taskOf(draft, "task-1").clock = 1)));

    expect(quarrelsOf(spread).map((quarrel) => quarrel.state)).toEqual(["escalated", "open"]);
    expect(canEndWatch(spread)).toBe(false);

    const settled = edit(spread, (draft) => {
      for (const quarrel of quarrelsOf(draft)) {
        if (quarrel.state === "open") {
          quarrel.state = "done";
        }
      }
    });

    expect(canEndWatch(settled)).toBe(true);
  });
});

describe("with sickness", () => {
  test("seeded together, a patient who is the lone quarreller dies before the spread looks for one", () => {
    vi.restoreAllMocks();
    // Both W5 seeders real; no fault (fault.ts) pending to hold End watch.
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);

    const ship = quarrelShip([KOFI]);
    const seed = Array.from({ length: 5_000 }, (_, index) => index + 1).find((candidate) => {
      const tasks = startWatch(ship, candidate).tasks;
      const isKofiSick = tasks.some((task) => task.kind === "sickness" && task.subject === KOFI);

      return isKofiSick && tasks.some((task) => task.kind === "friction");
    });

    if (seed === undefined) {
      throw new Error("no seed makes Kofi both sick and quarrelling");
    }

    const isOurs = (task: Task) => task.kind === "sickness" || task.kind === "friction";

    // Both open and running out on the same tick.
    const watch = edit(startWatch(ship, seed), (draft) => {
      for (const task of draft.tasks.filter(isOurs)) {
        task.state = "open";
        task.clock = 1;
      }
    });
    const after = step(watch);

    expect(crewOf(after, KOFI).alive).toBe(false);
    expect(quarrelsOf(after)).toHaveLength(1);
    expect(after.tasks.filter(isOurs).map((task) => task.state)).toEqual([
      "escalated",
      "escalated",
    ]);
    expect(canEndWatch(after)).toBe(true);
  });
});

// An RNG state whose next draw passes `accept`.
function rngWhere(accept: (draw: number) => boolean): number {
  for (let state = 1; state < 1_000_000; state += 1) {
    if (accept(nextFloat({ rng: state }))) {
      return state;
    }
  }

  throw new Error("no such RNG state");
}
