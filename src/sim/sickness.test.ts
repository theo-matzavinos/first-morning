import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  addTask,
  afterTheRay,
  canEndWatch,
  createShip,
  DECK,
  doorsOf,
  endWatch,
  isInRange,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  type CrewId,
  type CrewMember,
  type Ship,
  type TargetKind,
  type Task,
  type TaskId,
  type Watch,
} from "./index";
import { SUFFOCATION_TICKS } from "./crew";
import { nextFloat, toSeed } from "./rng";
import { TASK_SALT } from "./tasks";

// About sickness alone: no fault (fault.ts) or pod alarm (pod-alarm.ts) draws
// after it from the task stream, trips a room or holds End watch, and no
// fallback incident (docs/adr/0015) fills a watch without one.
beforeEach(() => {
  vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
  vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34];

// A test-owned copy with direct edits: Watch is plain public data.
function edit(watch: Watch, change: (draft: Watch) => void): Watch {
  const draft = structuredClone(watch);

  change(draft);

  return draft;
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

// The watch's sickness, found by kind: other kinds may seed tasks too.
function sicknessOf(watch: Watch): Task {
  const task = watch.tasks.find((candidate) => candidate.kind === "sickness");

  if (task === undefined) {
    throw new Error("no sickness");
  }

  return task;
}

function medicOf(ship: Pick<Ship, "crew">): CrewId {
  const medic = ship.crew.find((person) => person.skill?.kind === "medicine");

  if (medic === undefined) {
    throw new Error("the ship has no medic");
  }

  return medic.id;
}

// Seed 1's fresh ship has a medic among its ten.
const SHIP = createShip(1);
const MEDIC = medicOf(SHIP);
const PATIENT: CrewId = MEDIC === "crew-1" ? "crew-2" : "crew-1";

// A watch with no seeded incidents and one sickness about `patient`, open
// from the first tick at the medbay's middle.
function sickWatch(ship: Ship, seed: number, patient: CrewId): Watch {
  vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValueOnce([]);

  const watch = startWatch(ship, seed);

  addTask(
    watch.tasks,
    { kind: "sickness", roomId: "medbay", x: 12, y: 8, opensAt: 0, subject: patient },
    0,
  );

  return watch;
}

// The snapshot after the tick on which the sickness's clock runs out.
function expire(watch: Watch, taskId: TaskId = sicknessOf(watch).id): Watch {
  return step(edit(watch, (draft) => (taskOf(draft, taskId).clock = 1)));
}

describe("seeding", () => {
  test("no medic aboard: no sickness, and the task stream is untouched", () => {
    const ship: Ship = {
      ...SHIP,
      crew: SHIP.crew.filter((person) => person.skill?.kind !== "medicine"),
    };

    const seed = TASK_KINDS.sickness.seed;

    if (seed === undefined) {
      throw new Error("sickness seeds");
    }

    for (const state of SEEDS) {
      const source = { rng: toSeed(state ^ TASK_SALT) };

      expect(seed(ship, source, { breachRoom: null })).toEqual([]);
      expect(source.rng).toBe(toSeed(state ^ TASK_SALT));
    }
  });

  test("a medbay that isn't online makes it likelier: 1 in 2 instead of 3 in 10", () => {
    const between = rngWhere((draw) => draw >= 0.3 && draw < 0.5);
    const below = rngWhere((draw) => draw < 0.3);
    const offline: Ship = {
      ...SHIP,
      roomCondition: { ...SHIP.roomCondition, medbay: { status: "offline" } },
    };
    const seed = TASK_KINDS.sickness.seed;

    if (seed === undefined) {
      throw new Error("sickness seeds");
    }

    expect(seed(SHIP, { rng: between }, { breachRoom: null })).toEqual([]);
    expect(seed(offline, { rng: between }, { breachRoom: null })).toHaveLength(1);
    expect(seed(SHIP, { rng: below }, { breachRoom: null })).toHaveLength(1);
  });

  test("a seeded sickness names a living member, sits in the medbay and opens 20 s to 2 min in", () => {
    let seen = 0;

    for (let seed = 1; seed <= 60; seed += 1) {
      const sicknesses = startWatch(SHIP, seed).tasks.filter((task) => task.kind === "sickness");

      for (const task of sicknesses) {
        seen += 1;
        expect(task).toMatchObject({ kind: "sickness", roomId: "medbay", state: "pending" });
        expect(SHIP.crew.map((person) => person.id)).toContain(task.subject);
        expect(task.opensAt).toBeGreaterThanOrEqual(200);
        expect(task.opensAt).toBeLessThanOrEqual(1_200);
      }

      expect(sicknesses.length).toBeLessThanOrEqual(1);
    }

    expect(seen).toBeGreaterThan(0);
  });

  test("the run's opening, its medbay offline, still treats in the medbay", () => {
    const opening = afterTheRay(createShip(5), 5);
    const sicknesses = SEEDS.flatMap((seed) =>
      startWatch(opening, seed).tasks.filter((task) => task.kind === "sickness"),
    );

    expect(sicknesses.length).toBeGreaterThan(0);

    for (const task of sicknesses) {
      expect(task.roomId).toBe("medbay");
    }
  });

  test("a medbay breached this watch moves the station to the quarters", () => {
    const seed = TASK_KINDS.sickness.seed;

    if (seed === undefined) {
      throw new Error("sickness seeds");
    }

    const [task] = seed(SHIP, { rng: rngWhere((draw) => draw < 0.3) }, { breachRoom: "medbay" });

    expect(task?.roomId).toBe("quarters");
  });

  test("an untouched sickness leaves the watch's own stream as an unsick watch has it, until it kills", () => {
    const seed = SEEDS.find((candidate) =>
      startWatch(SHIP, candidate).tasks.some((task) => task.kind === "sickness"),
    );

    if (seed === undefined) {
      throw new Error("no seed rolls a sickness");
    }

    let sick = startWatch(SHIP, seed);

    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValueOnce([]);

    let plain = startWatch(SHIP, seed);

    // Bounded, and stopped by a failure: a failed watch steps to itself.
    for (let count = 0; count < 10_000; count += 1) {
      const isOver = sicknessOf(sick).state === "escalated" || sick.failure !== null;

      if (isOver) {
        break;
      }

      expect({ rng: sick.rng, crew: strip(sick.crew), rooms: sick.rooms }).toEqual({
        rng: plain.rng,
        crew: strip(plain.crew),
        rooms: plain.rooms,
      });

      sick = step(sick);
      plain = step(plain);
    }

    expect(sick.failure).toBeNull();
    expect(sicknessOf(sick).state).toBe("escalated");
  });
});

describe("treatment", () => {
  test("only medics can be sent, the patient too if they are one", () => {
    const watch = sickWatch(SHIP, 1, MEDIC);

    expect(TASK_KINDS.sickness.canWork(crewOf(watch, MEDIC))).toBe(true);
    expect(TASK_KINDS.sickness.canWork(crewOf(watch, PATIENT))).toBe(
      crewOf(watch, PATIENT).skill?.kind === "medicine",
    );
  });

  test("a medic who treats it in time saves the patient, and End watch is offered", () => {
    const sick = sickWatch({ ...SHIP, expedition: "comet" }, 1, PATIENT);
    const watch = issue(sick, { type: "sendCrew", taskId: sicknessOf(sick).id, crewIds: [MEDIC] });

    expect(canEndWatch(watch)).toBe(false);

    const treated = runUntil(watch, (current) => sicknessOf(current).state !== "open");

    expect(sicknessOf(treated).state).toBe("done");
    expect(crewOf(treated, PATIENT).alive).toBe(true);
    expect(crewOf(treated, MEDIC).task).toBeNull();
    expect(canEndWatch(treated)).toBe(true);
  });

  test("run out, the patient dies wherever they are and a medic on it is released", () => {
    const sick = sickWatch({ ...SHIP, expedition: "comet" }, 1, PATIENT);
    const watch = issue(sick, { type: "sendCrew", taskId: sicknessOf(sick).id, crewIds: [MEDIC] });
    const after = expire(watch);

    expect(sicknessOf(after).state).toBe("escalated");
    expect(crewOf(after, PATIENT).alive).toBe(false);
    expect(crewOf(after, MEDIC)).toMatchObject({ alive: true, task: null });
    expect(canEndWatch(after)).toBe(true);
  });

  test("a patient on another task is released as they die, and that task goes on", () => {
    const sick = sickWatch({ ...SHIP, expedition: "comet" }, 1, PATIENT);
    const drill = addTask(
      sick.tasks,
      { kind: "drill", roomId: "galley", x: 12, y: 2, opensAt: 0, subject: null },
      0,
    );
    const sent = issue(sick, { type: "sendCrew", taskId: drill.id, crewIds: [PATIENT] });
    const after = expire(sent);

    expect(crewOf(after, PATIENT)).toMatchObject({ alive: false, task: null, activity: "idle" });
    expect(taskOf(after, drill.id).state).toBe("open");
    expect(after.crew.some((member) => member.task === drill.id)).toBe(false);
  });
  test("a patient dead of something else clears it on the next tick, the medic released and nobody else touched", () => {
    const sick = sickWatch({ ...SHIP, expedition: "comet" }, 1, PATIENT);
    const sent = issue(sick, { type: "sendCrew", taskId: sicknessOf(sick).id, crewIds: [MEDIC] });
    const watch = edit(sent, (draft) => {
      crewOf(draft, PATIENT).alive = false;
    });
    const label = TASK_KINDS.sickness.label;

    expect(canEndWatch(watch)).toBe(false);
    expect(label?.(sicknessOf(watch), watch)).toBe(`${crewOf(watch, PATIENT).name}, dead`);

    const after = step(watch);

    expect(sicknessOf(after).state).toBe("cleared");
    expect(crewOf(after, MEDIC)).toMatchObject({ alive: true, task: null });
    expect(after.crew.filter((member) => !member.alive).map((member) => member.id)).toEqual([
      PATIENT,
    ]);
    expect(canEndWatch(after)).toBe(true);
  });

  test("a patient who suffocates on the clock's last tick clears it rather than escalating it", () => {
    // Crew breathe before tasks run (step.ts), so a death on this tick is seen
    // by the sickness's own last tick.
    const sick = sickWatch({ ...SHIP, expedition: "comet" }, 1, PATIENT);
    const sent = issue(sick, { type: "sendCrew", taskId: sicknessOf(sick).id, crewIds: [MEDIC] });
    const before = edit(sent, (draft) => {
      const archive = DECK.rooms.archive;

      Object.assign(crewOf(draft, PATIENT), {
        roomId: "archive",
        x: archive.x + archive.width / 2,
        y: archive.y + archive.height / 2,
        activity: "idle",
        target: null,
        route: [],
        ticksWithoutAir: SUFFOCATION_TICKS - 1,
      });

      for (const door of doorsOf("archive")) {
        draft.doors[door.id].open = false;
      }

      draft.rooms.archive.air = 0;
      draft.rooms.archive.powered = false;
      sicknessOf(draft).clock = 1;
    });

    expect(crewOf(before, PATIENT).alive).toBe(true);
    expect(crewOf(before, MEDIC).task).toBe(sicknessOf(before).id);

    const after = step(before);

    expect(crewOf(after, PATIENT)).toMatchObject({ alive: false, roomId: "archive" });
    expect(sicknessOf(after).state).toBe("cleared");
    expect(crewOf(after, MEDIC)).toMatchObject({ alive: true, task: null });
    expect(canEndWatch(after)).toBe(true);
  });

  test("a sickness still pending clears if its patient dies before it opens", () => {
    const watch = edit(sickWatch({ ...SHIP, expedition: "comet" }, 1, PATIENT), (draft) => {
      sicknessOf(draft).opensAt = 50;
      sicknessOf(draft).state = "pending";
      crewOf(draft, PATIENT).alive = false;
    });

    expect(sicknessOf(watch).state).toBe("pending");
    expect(sicknessOf(step(watch)).state).toBe("cleared");
  });

  test("the label names the patient, or their id once they aren't in the watch", () => {
    const watch = sickWatch(SHIP, 1, PATIENT);
    const task = sicknessOf(watch);
    const label = TASK_KINDS.sickness.label;

    expect(label?.(task, watch)).toBe(crewOf(watch, PATIENT).name);
    expect(label?.({ ...task, subject: "crew-99" }, watch)).toBe("crew-99");
  });

  test("the last living member's death fails the run", () => {
    const alone: Ship = { ...SHIP, crew: SHIP.crew.filter((person) => person.id === PATIENT) };
    const after = expire(sickWatch({ ...alone, expedition: "comet" }, 1, PATIENT));

    expect(after.failure).toBe("crew-dead");
  });
});

describe("a patient on EVA", () => {
  // Seed 7's comet (or another target and seed), with the patient picked and
  // launched once it is in range.
  function launched(patient: CrewId, target: TargetKind = "comet", seed = 7): Watch {
    const ship: Ship = { ...SHIP, expedition: target };
    const inRange = runUntil(sickWatch(ship, seed, patient), (current) => isInRange(current));

    return issue(inRange, { type: "launchEva", crewIds: [patient] });
  }

  function evaOf(watch: Watch, crewId: CrewId) {
    return crewOf(watch, crewId).eva;
  }

  test("dying on the walk to the airlock, one tick short, they never went", () => {
    const walking = launched(PATIENT);
    const shortWalk = runUntil(
      walking,
      (current) => evaOf(step(step(current)), PATIENT)?.phase === "outbound",
    );
    const after = expire(shortWalk);

    expect(crewOf(after, PATIENT)).toMatchObject({ alive: false, eva: null, activity: "idle" });
    expect(after.expedition?.returned).toEqual([]);
  });

  test("dying on the tick they step through, they are lost outside with their suit air left", () => {
    const walking = launched(PATIENT);
    const lastWalk = runUntil(
      walking,
      (current) => evaOf(step(current), PATIENT)?.phase === "outbound",
    );
    const after = expire(lastWalk);
    const eva = evaOf(after, PATIENT);

    expect(crewOf(after, PATIENT).alive).toBe(false);
    expect(eva).toMatchObject({ phase: "outbound", crossed: 0 });
    expect(eva?.suitAir).toBeGreaterThan(0);
  });

  test("dying outside, what they carried is lost and their suit air is left", () => {
    const working = runUntil(launched(PATIENT), (current) => {
      const eva = evaOf(current, PATIENT);

      return eva?.phase === "working" && eva.carried.feedstock + eva.carried.water > 0;
    });
    const feedstock = working.resources.feedstock;
    const after = expire(working);
    const eva = evaOf(after, PATIENT);

    expect(crewOf(after, PATIENT).alive).toBe(false);
    expect(eva?.carried).toEqual({ feedstock: 0, water: 0, record: false });
    expect(eva?.suitAir).toBeGreaterThan(0);
    expect(after.resources.feedstock).toBe(feedstock);
    expect(canEndWatch(after)).toBe(true);
  });

  test("landing on the tick it runs out with a probe's record, they die aboard and the record comes home", () => {
    // Seed 2's derelict probe holds a record the patient finds.
    // A long clock, so the patient finds the record before it runs out.
    const sortie = edit(launched(PATIENT, "derelict-probe", 2), (draft) => {
      sicknessOf(draft).clock = 100_000;
    });
    const carrying = runUntil(sortie, (current) => {
      return evaOf(current, PATIENT)?.carried.record === true;
    });
    const recalled = issue(carrying, { type: "recall" });
    const lastCrossing = runUntil(
      recalled,
      (current) => step(current).expedition?.returned.includes(PATIENT) === true,
    );
    const carried = evaOf(lastCrossing, PATIENT)?.carried;
    const after = expire(lastCrossing);

    expect(carried?.record).toBe(true);
    expect(crewOf(after, PATIENT)).toMatchObject({ alive: false, eva: null });
    expect(after.expedition?.returned).toEqual([PATIENT]);
    expect(after.expedition?.landed).toEqual({
      feedstock: carried?.feedstock,
      water: carried?.water,
    });
    expect(after.recoveredRecord).toBe(true);
    expect(canEndWatch(after)).toBe(true);
    expect(endWatch(after)).toMatchObject({ recoveredRecord: true });
    expect(endWatch(after).crew.map((person) => person.id)).not.toContain(PATIENT);
  });

  test("suit air running out on the same tick: the suit death stands", () => {
    const outside = runUntil(
      launched(PATIENT),
      (current) => evaOf(current, PATIENT)?.phase === "working",
    );
    const lastBreath = edit(outside, (draft) => {
      const eva = crewOf(draft, PATIENT).eva;

      if (eva !== null) {
        eva.suitAir = 1;
      }
    });
    const after = expire(lastBreath);

    expect(crewOf(after, PATIENT).alive).toBe(false);
    expect(evaOf(after, PATIENT)?.suitAir).toBe(0);
  });
});

// The crew without what only sent crew have, so a watch with an untouched
// task compares with one without.
function strip(crew: readonly CrewMember[]): unknown {
  return crew.map(({ task: _task, ...member }) => member);
}

// An RNG state whose next draw passes `accept`.
function rngWhere(accept: (draw: number) => boolean): number {
  for (let state = 1; state < 1_000_000; state += 1) {
    if (accept(nextFloat({ rng: state }))) {
      return state;
    }
  }

  throw new Error("no such RNG state");
}
