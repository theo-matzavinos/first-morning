import { afterEach, describe, expect, test, vi } from "vitest";

import {
  addTask,
  afterTheRay,
  canEndWatch,
  canSendCrew,
  createShip,
  DECK,
  endWatch,
  formatAlarmedPods,
  issue,
  POD_ALARM,
  startWatch,
  step,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type Ship,
  type Task,
  type Watch,
} from "./index";
import { nextFloat, nextInt, pick, toSeed, type RngSource } from "./rng";
import { respondToIncidents } from "./testing";

afterEach(() => {
  vi.restoreAllMocks();
});

const RUNS = Array.from({ length: 400 }, (_, index) => index + 1);

// A run's opening ship: three of the five pods damaged, the medbay offline.
function opening(run: number): Ship {
  return afterTheRay(createShip(run), run);
}

function alarmsOf(watch: Watch): Task[] {
  const alarms: Task[] = [];

  for (const task of watch.tasks) {
    if (task.kind === "pod-alarm") {
      alarms.push(task);
    }
  }

  return alarms;
}

// A source whose first draw is the alarm's chance, landing as asked.
function sourceWhose(hits: boolean): RngSource {
  for (let seed = 1; ; seed += 1) {
    const probe: RngSource = { rng: toSeed(seed) };

    if (nextFloat(probe) < 1 / 2 === hits) {
      return { rng: toSeed(seed) };
    }
  }
}

describe("seeding", () => {
  test("draws only from the task stream: the watch's own stream, crew and rooms are as without alarms", () => {
    // Compared seeding alone: no fallback fills the watch without alarms.
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
    vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);

    let seeded = 0;

    for (const run of RUNS.slice(0, 50)) {
      const withAlarms = startWatch(opening(run), run);
      const seed = vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
      const without = startWatch(opening(run), run);

      seed.mockRestore();
      seeded += alarmsOf(withAlarms).length;

      // The alarm's chance is drawn in every watch, from the task stream.
      expect(withAlarms.taskRng).not.toBe(without.taskRng);
      expect(withAlarms.rng).toBe(without.rng);
      expect(withAlarms.crew).toEqual(without.crew);
      expect(withAlarms.rooms).toEqual(without.rooms);
      expect(withAlarms.breach).toEqual(without.breach);
      expect(withAlarms.cryo).toEqual(without.cryo);
    }

    expect(seeded).toBeGreaterThan(0);
  });

  test("at most one, pending with its full clock, opening 20 to 120 s in, on a banked pod that isn't sound", () => {
    for (const run of RUNS) {
      const ship = opening(run);
      const alarms = alarmsOf(startWatch(ship, run));

      expect(alarms.length).toBeLessThanOrEqual(1);

      for (const alarm of alarms) {
        const sleeper = ship.cryo.sleepers.find((candidate) => candidate.id === alarm.subject);

        expect(alarm).toMatchObject({ state: "pending", work: 0, clock: 60 * TICKS_PER_SECOND });
        expect(alarm.opensAt).toBeGreaterThanOrEqual(20 * TICKS_PER_SECOND);
        expect(alarm.opensAt).toBeLessThanOrEqual(120 * TICKS_PER_SECOND);
        expect(sleeper?.pod).toBe("damaged");
      }
    }
  });

  test("crew work it in the medbay, by its south wall", () => {
    const medbay = DECK.rooms.medbay;
    let seeded = 0;

    for (const run of RUNS) {
      for (const alarm of alarmsOf(startWatch(opening(run), run))) {
        seeded += 1;

        expect(alarm).toMatchObject({
          roomId: "medbay",
          x: medbay.x + medbay.width / 2,
          y: medbay.y + medbay.height - 1,
        });
      }
    }

    expect(seeded).toBeGreaterThan(0);
  });

  test("never while every banked pod is sound: a fresh ship", () => {
    for (const run of RUNS) {
      expect(alarmsOf(startWatch(createShip(run), run))).toEqual([]);
    }
  });

  test("the chance is drawn every watch; with the medbay this watch's breach, nothing more is drawn or placed", () => {
    const source = sourceWhose(true);
    const oneDraw = { rng: source.rng };

    nextFloat(oneDraw);

    expect(POD_ALARM.seed?.(opening(1), source, { breachRoom: "medbay" })).toEqual([]);
    expect(source.rng).toBe(oneDraw.rng);

    // The same draw places one in the medbay when it isn't breached.
    expect(POD_ALARM.seed?.(opening(1), sourceWhose(true), { breachRoom: null })).toHaveLength(1);

    const miss = sourceWhose(false);
    const missDraw = { rng: miss.rng };

    nextFloat(missDraw);

    expect(POD_ALARM.seed?.(opening(1), miss, { breachRoom: null })).toEqual([]);
    expect(miss.rng).toBe(missDraw.rng);
  });

  test("a bank of sound pods still draws the chance, and nothing more", () => {
    for (const hits of [true, false]) {
      const source = sourceWhose(hits);
      const oneDraw = { rng: source.rng };

      nextFloat(oneDraw);

      expect(POD_ALARM.seed?.(createShip(1), source, { breachRoom: null })).toEqual([]);
      expect(source.rng).toBe(oneDraw.rng);
    }
  });

  test("a hit picks among the pods that aren't sound, then its opening, in that order", () => {
    const ship = opening(1);
    const unsound: string[] = [];

    for (const sleeper of ship.cryo.sleepers) {
      if (sleeper.pod !== "sound") {
        unsound.push(sleeper.id);
      }
    }

    const picked = new Set<string | null>();

    for (let seed = 1; seed <= 200; seed += 1) {
      const source: RngSource = { rng: toSeed(seed) };
      const replay: RngSource = { rng: toSeed(seed) };
      const [alarm] = POD_ALARM.seed?.(ship, source, { breachRoom: null }) ?? [];

      if (nextFloat(replay) >= 1 / 2) {
        expect(alarm).toBeUndefined();

        continue;
      }

      expect(alarm?.subject).toBe(pick(replay, unsound));
      expect(alarm?.opensAt).toBe(nextInt(replay, 20 * TICKS_PER_SECOND, 120 * TICKS_PER_SECOND));
      expect(source.rng).toBe(replay.rng);
      picked.add(alarm?.subject ?? null);
    }

    // Every pod that isn't sound comes up, not only the first.
    expect([...picked].sort()).toEqual([...unsound].sort());
  });

  test("the chance lands near 1 in 2 with a damaged pod banked", () => {
    const runs = Array.from({ length: 2_000 }, (_, index) => index + 1);
    let seeded = 0;

    for (const run of runs) {
      seeded += alarmsOf(startWatch(opening(run), run)).length;
    }

    expect(seeded / runs.length).toBeCloseTo(1 / 2, 1);
  });
});

describe("the task", () => {
  test("engineers and medics can be sent, others can't", () => {
    const watch = startWatch(opening(1), 1);
    const draft = structuredClone(watch);
    const [member] = draft.crew;

    if (member === undefined) {
      throw new Error("expected a crew member");
    }

    for (const kind of ["engineering", "medicine"] as const) {
      member.skill = { kind, level: 0.1 };
      expect(POD_ALARM.canWork(member)).toBe(true);
    }

    for (const kind of ["agriculture", "history"] as const) {
      member.skill = { kind, level: 0.9 };
      expect(POD_ALARM.canWork(member)).toBe(false);
    }

    member.skill = null;
    expect(POD_ALARM.canWork(member)).toBe(false);
  });

  test("the panel names the pod", () => {
    const watch = startWatch(opening(1), 1);
    const [first] = watch.tasks;

    if (first === undefined) {
      throw new Error("expected a task");
    }

    expect(POD_ALARM.label?.({ ...first, kind: "pod-alarm", subject: "sleeper-3" }, watch)).toBe(
      "pod 3",
    );
  });

  test("an open alarm takes the medic sent to it", () => {
    for (const run of RUNS) {
      const ship = opening(run);
      const watch = startWatch(ship, run);
      const [alarm] = alarmsOf(watch);
      const medic = watch.crew.find((member) => member.skill?.kind === "medicine");

      if (alarm === undefined || medic === undefined) {
        continue;
      }

      const opened = structuredClone(watch);
      const task = opened.tasks.find((candidate) => candidate.id === alarm.id);

      if (task === undefined) {
        throw new Error("expected the alarm");
      }

      task.state = "open";

      expect(canSendCrew(opened, alarm.id, [medic.id])).toBe(true);

      const sent = issue(opened, { type: "sendCrew", taskId: alarm.id, crewIds: [medic.id] });

      expect(sent.crew.find((member) => member.id === medic.id)?.task).toBe(alarm.id);

      return;
    }

    throw new Error("expected a run with an alarm and a medic");
  });
});

// Run 1's opening on a comet watch (no breach), with no seeded incident but
// an open alarm on pod 2 (damaged) with `clock` ticks left.
function alarmOnPod2(clock: number): Watch {
  const faults = vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
  const alarms = vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
  const trip = vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
  const watch = structuredClone(startWatch({ ...opening(1), expedition: "comet" }, 1));

  faults.mockRestore();
  alarms.mockRestore();
  trip.mockRestore();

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

  return watch;
}

describe("running out", () => {
  function flagOf(watch: Watch, id: string): boolean | undefined {
    return watch.cryo.sleepers.find((sleeper) => sleeper.id === id)?.alarmRanOut;
  }

  function spliced(watch: Watch): Watch {
    const draft = structuredClone(watch);

    for (const sleeper of draft.cryo.sleepers) {
      if (sleeper.id === "sleeper-2") {
        sleeper.pod = "sound";
      }
    }

    return draft;
  }

  test("on the snapshot it runs out the pod is flagged, and End watch hands the flag on", () => {
    const watch = alarmOnPod2(1);

    expect(canEndWatch(watch)).toBe(false);
    expect(flagOf(watch, "sleeper-2")).toBe(false);

    const ranOut = step(watch);

    expect(ranOut.tasks[0]?.state).toBe("escalated");
    expect(flagOf(ranOut, "sleeper-2")).toBe(true);
    expect(canEndWatch(ranOut)).toBe(true);

    const ship = endWatch(ranOut);
    const flagged: string[] = [];

    for (const sleeper of ship.cryo.sleepers) {
      if (sleeper.alarmRanOut) {
        flagged.push(sleeper.id);
      }
    }

    expect(flagged).toEqual(["sleeper-2"]);
  });

  test("steadied, the pod is left as it was", () => {
    let watch = structuredClone(alarmOnPod2(60 * TICKS_PER_SECOND));
    const [member] = watch.crew;

    if (member === undefined) {
      throw new Error("expected a crew member");
    }

    member.skill = { kind: "medicine", level: 0.5 };

    for (let count = 0; count < 3_000 && watch.tasks[0]?.state === "open"; count += 1) {
      watch = step(respondToIncidents(watch));
    }

    expect(watch.tasks[0]?.state).toBe("done");
    expect(flagOf(watch, "sleeper-2")).toBe(false);
    // Steadying mends nothing: the pod is still damaged when the watch ends.
    expect(
      endWatch(watch).cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2"),
    ).toMatchObject({ pod: "damaged", alarmRanOut: false });
  });

  test("a pod spliced sound clears its alarm on the next tick, even its last, releasing its crew", () => {
    const sent = structuredClone(alarmOnPod2(1));
    const [member] = sent.crew;
    const [alarm] = sent.tasks;

    if (member === undefined || alarm === undefined) {
      throw new Error("expected a crew member and the alarm");
    }

    member.skill = { kind: "medicine", level: 0.5 };

    const watch = spliced(
      issue(sent, { type: "sendCrew", taskId: alarm.id, crewIds: [member.id] }),
    );

    expect(canEndWatch(watch)).toBe(false);

    const after = step(watch);

    expect(after.tasks[0]?.state).toBe("cleared");
    expect(after.crew[0]?.task).toBeNull();
    expect(flagOf(after, "sleeper-2")).toBe(false);
    expect(canEndWatch(after)).toBe(true);
  });

  test("an alarm stays open while its own pod is damaged, whatever the other pods are", () => {
    const watch = structuredClone(alarmOnPod2(2));

    for (const sleeper of watch.cryo.sleepers) {
      if (sleeper.id !== "sleeper-2") {
        sleeper.pod = "sound";
      }
    }

    expect(step(watch).tasks[0]?.state).toBe("open");
  });

  test("a pod spliced sound after it ran out keeps its flag, which a sound pod ignores", () => {
    const after = spliced(step(alarmOnPod2(1)));

    expect(flagOf(after, "sleeper-2")).toBe(true);
    expect(
      endWatch(after).cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2"),
    ).toMatchObject({ pod: "sound", alarmRanOut: true });
  });
});

describe("the Cryo line", () => {
  // Run 1's bank (pods 1, 2 and 5 damaged), with the alarm run out on `ids`.
  function ranOut(ids: string[]) {
    const cryo = structuredClone(opening(1).cryo);

    for (const sleeper of cryo.sleepers) {
      sleeper.alarmRanOut = ids.includes(sleeper.id);
    }

    return cryo;
  }

  test("names each pod whose alarm ran out, in pod order", () => {
    expect(formatAlarmedPods(ranOut([]))).toBeNull();
    expect(formatAlarmedPods(ranOut(["sleeper-2"]))).toBe("pod 2 fails next turn");
    expect(formatAlarmedPods(ranOut(["sleeper-5", "sleeper-1"]))).toBe(
      "pods 1 and 5 fail next turn",
    );
    expect(formatAlarmedPods(ranOut(["sleeper-1", "sleeper-2", "sleeper-5"]))).toBe(
      "pods 1, 2 and 5 fail next turn",
    );
  });

  test("not a pod spliced sound after its alarm ran out", () => {
    const cryo = ranOut(["sleeper-2", "sleeper-3"]);

    // Pod 3 is sound in run 1; make pod 2 sound too.
    for (const sleeper of cryo.sleepers) {
      if (sleeper.id === "sleeper-2") {
        sleeper.pod = "sound";
      }
    }

    expect(formatAlarmedPods(cryo)).toBeNull();
  });

  test("on the snapshot the alarm runs out", () => {
    const watch = alarmOnPod2(1);

    expect(formatAlarmedPods(watch.cryo)).toBeNull();
    expect(formatAlarmedPods(step(watch).cryo)).toBe("pod 2 fails next turn");
  });
});
