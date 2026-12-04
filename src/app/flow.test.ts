import { afterEach, describe, expect, test, vi } from "vitest";

import { FULL_ARCHIVE, keepCount, openingArchive, type Archive } from "../generation/archive";
import { evenCurriculum } from "../generation/curriculum";
import { expeditionOffers } from "../generation/expedition";
import { yearsBurn } from "../generation/fuel";
import { failingPods, type PodChoices } from "../generation/pods";
import { passGeneration, type TurnChoices } from "../generation/turn";
import {
  afterTheRay,
  BRAKING_RESERVE,
  canCoverTeam,
  canEndWatch,
  canLaunchEva,
  canSendCrew,
  createShip,
  EXPEDITION_FUEL_COST,
  doorsOf,
  endWatch,
  isOutside,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  type CrewId,
  type CrewMember,
  type Failure,
  type Ship,
  RAY,
  type Watch,
} from "../sim";
import {
  afterFail,
  afterTurn,
  afterWatch,
  parseDrill,
  parseFeedstock,
  parseRunSeed,
  afterTheRayScreen,
  startRun,
  turnSeed,
  watchSeed,
  type Screen,
  type TurnScreen,
  type WatchScreen,
} from "./flow";
import { breachOf, respondToIncidents } from "../sim/testing";
import { writeEpilogue } from "./epilogue";

afterEach(() => {
  vi.restoreAllMocks();
});

// Watch 1 of a run, past the ray's opening.
function firstWatch(seed: number): WatchScreen {
  return afterTheRayScreen(startRun(seed));
}

// Plays a watch to its breach, seals it and ends it, like a player closing the
// breached room's doors, sending crew to each incident as it opens
// (respondToIncidents) and waiting for the incidents to close before ending.
function sealAndEnd(screen: WatchScreen): Ship {
  return endWatch(sealAndPlay(screen));
}

// sealAndEnd up to the snapshot that offers End watch.
function sealAndPlay(screen: WatchScreen): Watch {
  let watch = stepUntil(startWatch(screen.ship, screen.seed), (current) => {
    return current.tick >= breachOf(current).startTick;
  });

  for (const door of doorsOf(breachOf(watch).roomId)) {
    if (watch.doors[door.id].open) {
      watch = issue(watch, { type: "toggleDoor", doorId: door.id });
    }
  }

  return stepUntil(watch, canEndWatch);
}

function memberOf(watch: Watch, id: CrewId): CrewMember {
  const member = watch.crew.find((candidate) => candidate.id === id);

  if (member === undefined) {
    throw new Error(`no ${id} aboard`);
  }

  return member;
}

// afterTurn for a turn before the last, which always starts the next watch.
function nextWatch(turn: TurnScreen, next: { ship: Ship; archive: Archive }): WatchScreen {
  const screen = afterTurn(turn, next);

  if (screen.kind !== "watch") {
    throw new Error(`expected a watch after turn ${turn.number}, got ${screen.kind}`);
  }

  return screen;
}

// Turn 1 of run 5; what it hands over is up to each test.
const TURN_1: TurnScreen = afterWatch(firstWatch(5), createShip(5));

function failureOf(watch: Watch): Failure {
  if (watch.failure === null) {
    throw new Error("expected the watch to have failed");
  }

  return watch.failure;
}

// Run 5's failing pods, [turn, sleeper], under keepFirst's play.
const RUN_5_FAILED: [number, string][] = [
  [1, "sleeper-1"],
  [1, "sleeper-2"],
  [2, "sleeper-5"],
];

// Keeps the first records the keep rule allows, and lets every failing pod's
// sleeper go: always allowed, and it spends no fuel or place.
function keepFirst(turn: TurnScreen): TurnChoices {
  const pods: PodChoices = {};

  for (const id of failingPods(turn.ship, turn.seed)) {
    pods[id] = "let-go";
  }

  return {
    curriculum: evenCurriculum(),
    kept: turn.archive.slice(0, keepCount(turn.archive, turn.ship.bays)),
    pods,
  };
}

// Steps, answering incidents before each tick (`respond`, respondToIncidents
// unless a test leaves them), until `isDone`; a watch that fails or runs
// 10 000 ticks first fails the test with what happened.
function stepUntil(
  watch: Watch,
  isDone: (current: Watch) => boolean,
  respond: (current: Watch) => Watch = respondToIncidents,
): Watch {
  let current = watch;

  for (let count = 0; ; count += 1) {
    if (current.failure !== null) {
      throw new Error(`the watch failed at tick ${current.tick}: ${current.failure}`);
    }

    if (isDone(current)) {
      return current;
    }

    if (count === 10_000) {
      throw new Error(`still not done after 10 000 ticks, at tick ${current.tick}`);
    }

    current = step(respond(current));
  }
}

describe("the full loop with an expedition", () => {
  test("offer, choice charged, expedition watch, launch, a covered hit, recall, haul spent next turn", () => {
    // Run 11's first turn offers a debris field (the recorded browser route).
    let watchScreen = firstWatch(11);
    const turn1 = afterWatch(watchScreen, sealAndEnd(watchScreen));

    expect(expeditionOffers(turn1.seed)).toContain("debris-field");

    const outcome = passGeneration(
      turn1.ship,
      turn1.archive,
      { ...keepFirst(turn1), expedition: "debris-field" },
      turn1.seed,
    );

    expect(outcome.ship.resources.fuel).toBe(
      turn1.ship.resources.fuel - EXPEDITION_FUEL_COST - yearsBurn(turn1.ship.bays),
    );

    watchScreen = nextWatch(turn1, outcome);

    let watch = startWatch(watchScreen.ship, watchScreen.seed);

    expect(watch.breach).toBeNull();
    expect(watch.expedition?.target).toBe("debris-field");

    const team = watch.crew.slice(1, 3).map((member) => member.id);

    watch = stepUntil(watch, (current) => canLaunchEva(current, team));
    watch = issue(watch, { type: "launchEva", crewIds: team });
    watch = stepUntil(watch, canCoverTeam);
    watch = issue(watch, { type: "coverTeam" });

    expect(watch.drones.filter((drone) => drone.task === "cover")).toHaveLength(1);

    watch = stepUntil(watch, (current) => {
      return (
        current.crew.reduce((sum, member) => sum + (member.eva?.carried.feedstock ?? 0), 0) >= 30
      );
    });
    watch = issue(watch, { type: "recall" });
    watch = stepUntil(watch, canEndWatch);

    expect(watch.expedition?.landed.feedstock).toBeGreaterThanOrEqual(30);
    expect(watch.expedition?.returned).toHaveLength(2);
    // The covering drone took the sortie's only hit.
    expect(watch.expedition?.hazards.map((hazard) => hazard.struck)).toEqual(["drone-1"]);

    const turn2 = afterWatch(watchScreen, endWatch(watch));

    expect(turn2.ship.resources.feedstock).toBeGreaterThanOrEqual(30);
    expect(turn2.ship.expedition).toBeNull();

    const refitted = passGeneration(
      turn2.ship,
      turn2.archive,
      { ...keepFirst(turn2), refit: { bayId: "bay-1", module: "archive-vault" } },
      turn2.seed,
    );

    expect(refitted.ship.resources.feedstock).toBe(turn2.ship.resources.feedstock - 30);
    expect(refitted.refits[0]).toMatchObject({ bayId: "bay-1", module: "archive-vault" });
  });

  test("a fault that opens while the only engineer is out waits for them to land the haul", () => {
    // Run 5's opening crew has no engineer; the first becomes the only one.
    // Watch seed 2008 on this debris-field watch opens its one fault, in the
    // galley, while that engineer is outside.
    const opening = firstWatch(5);
    const [first, ...rest] = opening.ship.crew;

    if (first === undefined) {
      throw new Error("expected an opening crew");
    }

    const engineer = { ...first, skill: { kind: "engineering" as const, level: 1 } };
    const screen: WatchScreen = {
      ...opening,
      number: 2,
      seed: 2008,
      ship: { ...opening.ship, expedition: "debris-field", crew: [engineer, ...rest] },
    };
    const team = [engineer.id];
    let watch = startWatch(screen.ship, screen.seed);
    const fault = watch.tasks.find((task) => task.kind === "fault" && task.roomId === "galley");

    if (fault === undefined) {
      throw new Error("expected a fault in the galley");
    }

    const faultIn = (current: Watch) => current.tasks.find((task) => task.id === fault.id);

    watch = stepUntil(watch, (current) => canLaunchEva(current, team));
    watch = issue(watch, { type: "launchEva", crewIds: team });
    watch = stepUntil(watch, (current) => current.tick === fault.opensAt);

    const outside = memberOf(watch, engineer.id);

    expect(faultIn(watch)?.state).toBe("open");
    expect(isOutside(outside)).toBe(true);
    expect(canSendCrew(watch, fault.id, team)).toBe(false);
    expect(memberOf(respondToIncidents(watch), engineer.id).task).toBeNull();

    const haul = outside.eva?.carried.feedstock ?? 0;

    expect(haul).toBeGreaterThan(0);

    watch = issue(watch, { type: "recall" });

    const landed = stepUntil(watch, (current) => memberOf(current, engineer.id).eva === null);

    expect(landed.expedition?.returned).toEqual(team);
    expect(landed.expedition?.landed.feedstock).toBe(haul);
    expect(faultIn(landed)).toMatchObject({ state: "open", work: 0 });
    expect(canEndWatch(landed)).toBe(false);
    expect(memberOf(respondToIncidents(landed), engineer.id).task).toBe(fault.id);

    const repaired = stepUntil(landed, canEndWatch);

    expect(faultIn(repaired)?.state).toBe("done");

    const turn = afterWatch(screen, endWatch(repaired));

    expect(turn.ship.resources.feedstock).toBe(screen.ship.resources.feedstock + haul);
  });
});

describe("a pod alarm in the voyage", () => {
  // Run 2's first watch alarms on pod 3, whose own roll holds in turn 1: only
  // the alarm can fail it. Plays the watch like sealAndEnd, answering the
  // incidents or leaving them all.
  function playRun2(respond: (current: Watch) => Watch): { watch: Watch; turn: TurnScreen } {
    const screen = firstWatch(2);
    let watch = stepUntil(
      startWatch(screen.ship, screen.seed),
      (current) => current.tick >= breachOf(current).startTick,
      respond,
    );

    for (const door of doorsOf(breachOf(watch).roomId)) {
      if (watch.doors[door.id].open) {
        watch = issue(watch, { type: "toggleDoor", doorId: door.id });
      }
    }

    watch = stepUntil(watch, canEndWatch, respond);

    return { watch, turn: afterWatch(screen, endWatch(watch)) };
  }

  function alarmOf(watch: Watch) {
    return watch.tasks.find((task) => task.kind === "pod-alarm");
  }

  function pass(turn: TurnScreen, pods: PodChoices) {
    return passGeneration(turn.ship, turn.archive, { ...keepFirst(turn), pods }, turn.seed);
  }

  test("left to run out, it fails its pod next turn though the pod's roll holds", () => {
    const opening = firstWatch(2);

    expect(alarmOf(startWatch(opening.ship, opening.seed))?.subject).toBe("sleeper-3");
    expect(failingPods(opening.ship, turnSeed(2, 1))).toEqual([]);

    const { watch, turn } = playRun2((current) => current);

    expect(alarmOf(watch)?.state).toBe("escalated");
    expect(failingPods(turn.ship, turn.seed)).toEqual(["sleeper-3"]);
    expect(() => pass(turn, {})).toThrow("pod 3 is failing and needs an answer");

    const outcome = pass(turn, { "sleeper-3": "repair" });

    expect(outcome.pods.map((pod) => [pod.sleeper.id, pod.choice])).toEqual([
      ["sleeper-3", "repair"],
    ]);
    expect(outcome.ship.cryo.sleepers.some((sleeper) => sleeper.alarmRanOut)).toBe(false);
  });

  test("steadied by the crew, the pod only rolls as usual", () => {
    const { watch, turn } = playRun2(respondToIncidents);

    expect(alarmOf(watch)?.state).toBe("done");
    // Still damaged: the pod keeps its 1-in-2 risk, which turn 1's roll spares.
    expect(turn.ship.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-3")?.pod).toBe(
      "damaged",
    );
    expect(failingPods(turn.ship, turn.seed)).toEqual([]);
    expect(pass(turn, {}).pods).toEqual([]);
  });
});

describe("startRun", () => {
  test("opens on the ray: the damaged ship and its archive, before watch 1", () => {
    const screen = startRun(42);
    const ship = afterTheRay(createShip(42), 42);

    expect(screen.kind).toBe("ray");
    expect(screen.runSeed).toBe(42);
    expect(screen.ship).toEqual(ship);
    expect(screen.archive).toEqual(openingArchive(ship));
  });

  test("taking the first watch starts watch 1 on the opening ship and archive", () => {
    const opening = startRun(42);
    const watch = afterTheRayScreen(opening);

    expect(watch).toEqual({
      kind: "watch",
      runSeed: 42,
      number: 1,
      ship: opening.ship,
      archive: opening.archive,
      seed: watchSeed(42, 1),
    });
    expect(watch.ship).toBe(opening.ship);
  });

  test("normalises the run seed to 32 bits", () => {
    expect(startRun(-1).runSeed).toBe(2 ** 32 - 1);
  });

  test("can start with feedstock; the rest of the ship is as without it", () => {
    const plain = startRun(42);
    const stocked = startRun(42, { feedstock: 200 });

    expect(plain.ship.resources.feedstock).toBe(RAY.salvage);
    expect(startRun(42, {}).ship).toEqual(plain.ship);
    expect(startRun(42, { feedstock: undefined }).ship).toEqual(plain.ship);
    expect(startRun(42, { feedstock: 0 }).ship.resources.feedstock).toBe(0);
    expect(stocked.ship.resources.feedstock).toBe(200);
    expect({
      ...stocked.ship,
      resources: { ...stocked.ship.resources, feedstock: RAY.salvage },
    }).toEqual(plain.ship);
    expect(stocked.archive).toEqual(plain.archive);
    expect(stocked.runSeed).toBe(plain.runSeed);
  });
});

describe("transitions", () => {
  test("a watch hands its ended ship and archive to the turn of the same number", () => {
    const watch = firstWatch(7);
    const ended = sealAndEnd(watch);
    const turn = afterWatch(watch, ended);

    expect(turn).toEqual({
      kind: "turn",
      runSeed: 7,
      number: 1,
      ship: ended,
      archive: watch.archive,
      seed: turnSeed(7, 1),
    });
    expect(turn.ship).toBe(ended);
    expect(turn.archive).toBe(watch.archive);
  });

  test("a sickness the ship's state seeds in watch 1 is treated before the hand-off, and the patient goes on", () => {
    const seed = Array.from({ length: 100 }, (_, index) => index + 1).find((candidate) => {
      const screen = firstWatch(candidate);

      return startWatch(screen.ship, screen.seed).tasks.some((task) => task.kind === "sickness");
    });

    if (seed === undefined) {
      throw new Error("no run of the first 100 seeds a sickness in watch 1");
    }

    const screen = firstWatch(seed);
    const sickness = startWatch(screen.ship, screen.seed).tasks.find(
      (task) => task.kind === "sickness",
    );
    const played = sealAndPlay(screen);
    const treated = played.tasks.find((task) => task.id === sickness?.id);
    const turn = afterWatch(screen, endWatch(played));

    expect(treated?.state).toBe("done");
    expect(turn.ship.crew.map((person) => person.id)).toContain(sickness?.subject);
  });

  test("a turn hands its ship and archive to the next watch", () => {
    const turn = afterWatch(firstWatch(7), sealAndEnd(firstWatch(7)));
    const next = { ship: createShip(99), archive: ["earth-culture"] as Archive };
    const watch = nextWatch(turn, next);

    expect(watch.kind).toBe("watch");
    expect(watch.number).toBe(2);
    expect(watch.runSeed).toBe(7);
    expect(watch.ship).toBe(next.ship);
    expect(watch.archive).toBe(next.archive);
    expect(watch.seed).toBe(watchSeed(7, 2));
  });

  test("resources and crew pass through a real turn into the next watch, less the years' fuel", () => {
    const turn = afterWatch(firstWatch(3), sealAndEnd(firstWatch(3)));
    const choices = keepFirst(turn);
    const outcome = passGeneration(turn.ship, turn.archive, choices, turn.seed);
    const watch = nextWatch(turn, outcome);
    const started = startWatch(watch.ship, watch.seed);

    expect(started.resources).toEqual(outcome.ship.resources);
    expect(started.resources).toEqual({
      ...turn.ship.resources,
      fuel: turn.ship.resources.fuel - yearsBurn(turn.ship.bays),
    });
    expect(started.crew.map((member) => member.id)).toEqual(outcome.ship.crew.map((p) => p.id));
    expect(watch.archive).toEqual(choices.kept);

    // The next watch's end hands the reduced archive on, not a fresh one.
    const secondTurn = afterWatch(watch, sealAndEnd(watch));

    expect(secondTurn.number).toBe(2);
    expect(secondTurn.archive).toBe(outcome.archive);
  });

  test("the ray's damage passes through a watch and a turn into the next watch", () => {
    const opening = startRun(3);
    const watch1 = afterTheRayScreen(opening);
    const turn = afterWatch(watch1, sealAndEnd(watch1));
    const outcome = passGeneration(turn.ship, turn.archive, keepFirst(turn), turn.seed);
    const watch2 = startWatch(nextWatch(turn, outcome).ship, watchSeed(3, 2));

    expect(watch2.systems).toEqual({
      drive: { status: "damaged" },
      navigation: { status: "damaged" },
    });
    expect(watch2.roomCondition).toEqual(opening.ship.roomCondition);
    expect(watch2.corrupted).toEqual(opening.ship.corrupted);
    expect(watch2.rooms.hydroponics.powered).toBe(false);
  });

  test("a failed watch becomes the quiet screen with its number and run seed", () => {
    const watch = nextWatch(TURN_1, { ship: createShip(1), archive: FULL_ARCHIVE });

    expect(afterFail(watch, "air-out")).toEqual({
      kind: "quiet",
      runSeed: 5,
      number: 2,
      failure: "air-out",
    });
  });

  test("the quiet screen names the watch that failed, first or later", () => {
    const watch1 = firstWatch(9);
    const watch3 = nextWatch(
      afterWatch(nextWatch(afterWatch(watch1, watch1.ship), watch1), watch1.ship),
      watch1,
    );

    expect(afterFail(watch1, "crew-dead").number).toBe(1);
    expect(afterFail(watch3, "crew-dead").number).toBe(3);
  });
});

describe("the voyage", () => {
  // 10 and past: no fixed cap, a slower voyage plays on.
  test.each([1, 2, 3, 4, 5, 9, 10, 11, 14])(
    "turn %i with distance left starts the next watch",
    (number) => {
      const turn: TurnScreen = { ...TURN_1, number, seed: turnSeed(5, number) };
      const next = { ship: createShip(99), archive: FULL_ARCHIVE };

      expect(afterTurn(turn, next)).toEqual({
        kind: "watch",
        runSeed: 5,
        number: number + 1,
        ship: next.ship,
        archive: next.archive,
        seed: watchSeed(5, number + 1),
      });
    },
  );

  test("the distance left decides, not the turn's number", () => {
    const turn7: TurnScreen = { ...TURN_1, number: 7, seed: turnSeed(5, 7) };
    const short = afterTurn(turn7, {
      ship: { ...createShip(99), distance: 1 },
      archive: FULL_ARCHIVE,
    });
    const arrived = afterTurn(turn7, {
      ship: { ...createShip(99), distance: 0 },
      archive: FULL_ARCHIVE,
    });

    expect(short.kind === "watch" && short.number).toBe(8);
    expect(arrived.kind === "epilogue" && arrived.turns).toBe(7);
  });

  test("the turn that reaches the star leads to the epilogue with the outcome's ship and archive", () => {
    const turn: TurnScreen = { ...TURN_1, number: 10, seed: turnSeed(5, 10) };
    const next = {
      ship: { ...createShip(99), distance: 0 },
      archive: ["earth-culture"] as Archive,
    };
    const epilogue = afterTurn(turn, next);

    expect(epilogue).toEqual({
      kind: "epilogue",
      runSeed: 5,
      turns: 10,
      ship: next.ship,
      archive: next.archive,
    });

    if (epilogue.kind !== "epilogue") {
      throw new Error("expected the epilogue");
    }

    expect(epilogue.ship).toBe(next.ship);
    expect(epilogue.archive).toBe(next.archive);
  });

  test("a short last leg: 0.5 ly from watch 6 is two played turns, and the year follows the turn", () => {
    // About distance and the epilogue's year. Seed 5's watch 6 seals all five
    // crew in the breached galley, and an incident still to open (a sickness,
    // a fault or a pod alarm) would hold End watch until they suffocate (W3
    // owns that), so no incidents here.
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);

    const fresh = firstWatch(5);
    let screen: Screen = {
      ...fresh,
      number: 6,
      ship: { ...fresh.ship, distance: 5 },
      seed: watchSeed(5, 6),
    };
    const distances: number[] = [];

    // Two turns at most: a third watch would mean arrival didn't happen.
    while (screen.kind === "watch" && distances.length < 2) {
      const turn = afterWatch(screen, sealAndEnd(screen));

      expect(turn.ship.distance).toBe(screen.ship.distance);

      const outcome = passGeneration(turn.ship, turn.archive, keepFirst(turn), turn.seed);

      distances.push(outcome.ship.distance);
      screen = afterTurn(turn, outcome);
    }

    expect(distances).toEqual([1, 0]);
    expect(screen.kind).toBe("epilogue");
    expect(screen.kind === "epilogue" && screen.turns).toBe(7);

    if (screen.kind !== "epilogue") {
      throw new Error("expected the epilogue");
    }

    expect(writeEpilogue(screen.ship, screen.archive, screen.turns).paragraphs[0]).toContain(
      "In year 140 ",
    );
  });

  test.each([
    [440, "arrived", 0.5],
    [439.5, "overshot", null],
  ])(
    "the last turn's outcome is what the epilogue grades: the reserve + %d",
    (aboveReserve, ending, multiplier) => {
      const fresh = createShip(5);
      const ship: Ship = {
        ...fresh,
        distance: 4,
        resources: { ...fresh.resources, fuel: BRAKING_RESERVE + aboveReserve },
      };
      const turn: TurnScreen = { ...TURN_1, number: 10, ship, seed: turnSeed(5, 10) };
      const outcome = passGeneration(turn.ship, turn.archive, keepFirst(turn), turn.seed);
      const screen = afterTurn(turn, outcome);

      if (screen.kind !== "epilogue") {
        throw new Error("expected the epilogue");
      }

      const text = writeEpilogue(screen.ship, screen.archive, screen.turns);

      expect(text.ending).toBe(ending);
      expect(text.score?.multiplier ?? null).toBe(multiplier);
    },
  );

  test("a played run from a fresh ship reaches the epilogue after ten watches and ten turns", () => {
    let screen: Screen = firstWatch(5);
    const watches: number[] = [];
    let last: Ship | null = null;
    // Each failing pod as [turn, sleeper], let go by keepFirst.
    const failed: [number, string][] = [];

    // Capped one past the expected ten, so a voyage that never arrives fails
    // instead of playing on.
    while (screen.kind === "watch" && watches.length < 11) {
      watches.push(screen.number);

      const turn = afterWatch(screen, sealAndEnd(screen));
      const outcome = passGeneration(turn.ship, turn.archive, keepFirst(turn), turn.seed);

      for (const pod of outcome.pods) {
        failed.push([turn.number, pod.sleeper.id]);
      }

      last = outcome.ship;
      screen = afterTurn(turn, outcome);
    }

    // The ray's damaged pods carried through the watches and failed in the
    // turns; every sleeper let go left the bank for good.
    expect(failed).toEqual(RUN_5_FAILED);
    expect(last?.cryo.sleepers.map((sleeper) => sleeper.id)).toEqual(
      ["sleeper-1", "sleeper-2", "sleeper-3", "sleeper-4", "sleeper-5"].filter(
        (id) => !failed.some(([, lost]) => lost === id),
      ),
    );

    expect(watches).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(screen.kind).toBe("epilogue");
    expect(screen.kind === "epilogue" && screen.turns).toBe(10);
    expect(screen.kind === "epilogue" && screen.ship).toBe(last);
  });

  test("a failed watch on the last leg goes quiet; the deceleration check never runs", () => {
    const turn9: TurnScreen = { ...TURN_1, number: 9, seed: turnSeed(5, 9) };
    const watch10 = nextWatch(turn9, {
      ship: { ...createShip(1), crew: [], distance: 4 },
      archive: FULL_ARCHIVE,
    });

    expect(afterFail(watch10, failureOf(startWatch(watch10.ship, watch10.seed)))).toEqual({
      kind: "quiet",
      runSeed: 5,
      number: 10,
      failure: "crew-dead",
    });
  });
});

describe("fail routes across a turn", () => {
  test("an all-dead turn starts the next watch failed, crew dead", () => {
    const empty: Ship = { ...createShip(1), crew: [] };
    const watch = nextWatch(TURN_1, { ship: empty, archive: FULL_ARCHIVE });
    const started = startWatch(watch.ship, watch.seed);

    expect(afterFail(watch, failureOf(started))).toEqual({
      kind: "quiet",
      runSeed: 5,
      number: 2,
      failure: "crew-dead",
    });
  });

  test("a near-empty air reserve fails the next watch on its first tick", () => {
    const fresh = createShip(1);
    const nearlyOut: Ship = {
      ...fresh,
      breachedRoom: null,
      resources: { ...fresh.resources, airReserve: 0.01 },
    };
    const watch = nextWatch(TURN_1, { ship: nearlyOut, archive: FULL_ARCHIVE });
    const started = startWatch(watch.ship, watch.seed);

    expect(started.failure).toBeNull();
    expect(started.crew.length).toBeGreaterThan(0);

    const firstTick = step(started);

    expect(afterFail(watch, failureOf(firstTick))).toEqual({
      kind: "quiet",
      runSeed: 5,
      number: 2,
      failure: "air-out",
    });
  });
});

describe("seeds", () => {
  test("run 1 follows the replay schedule: ship 1 after the ray, watch n 1000n + 2, turn n 1000n + 3", () => {
    const watch1 = firstWatch(1);
    const turn1 = afterWatch(watch1, watch1.ship);
    const watch2 = nextWatch(turn1, { ship: watch1.ship, archive: watch1.archive });
    const turn2 = afterWatch(watch2, watch2.ship);
    const watch3 = nextWatch(turn2, { ship: watch2.ship, archive: watch2.archive });

    expect([watch1.seed, turn1.seed, watch2.seed, turn2.seed, watch3.seed]).toEqual([
      1002, 1003, 2002, 2003, 3002,
    ]);
    expect([watch1.number, turn1.number, watch2.number, turn2.number, watch3.number]).toEqual([
      1, 1, 2, 2, 3,
    ]);
    expect(watch1.ship).toEqual(afterTheRay(createShip(1), 1));
  });

  test("seeds wrap to 32 bits", () => {
    expect(firstWatch(2 ** 32 - 1).seed).toBe(1000);
  });

  test.each([0, 1, 2 ** 31, 2 ** 32 - 1])(
    "ship, watch and turn seeds of run %i never coincide",
    (runSeed) => {
      const seeds = new Set<number>([firstWatch(runSeed).runSeed]);

      for (let number = 1; number <= 50; number += 1) {
        seeds.add(watchSeed(runSeed, number));
        seeds.add(turnSeed(runSeed, number));
      }

      expect(seeds.size).toBe(101);
    },
  );
});

describe("parseRunSeed", () => {
  test.each([
    ["", null],
    ["?seed=", null],
    ["?seed=abc", null],
    ["?other=3", null],
    ["?seed=42", 42],
    ["?seed=0", 0],
    ["?seed=1.5", 1],
    ["?seed=1xyz", 1],
    ["?seed=-1", 2 ** 32 - 1],
  ])("%s -> %s", (search, expected) => {
    expect(parseRunSeed(search)).toBe(expected);
  });
});

describe("parseFeedstock", () => {
  test.each<[string, number | undefined]>([
    ["", undefined],
    ["?feedstock=", undefined],
    ["?feedstock=200", 200],
    ["?feedstock=0", 0],
    ["?feedstock=007", 7],
    ["?seed=5&feedstock=40", 40],
    ["?feedstock=40air", undefined],
    ["?feedstock=-5", undefined],
    ["?feedstock=1e3", undefined],
    ["?feedstock=1.5", undefined],
    ["?feedstock=%2040", undefined],
    ["?feedstock=9007199254740992", undefined],
    ["?feedstock=9007199254740991", 9007199254740991],
  ])("%s -> %s", (search, expected) => {
    expect(parseFeedstock(search)).toBe(expected);
  });

  test("leaves the seed alone", () => {
    expect(parseRunSeed("?seed=5&feedstock=40")).toBe(5);
  });
});

describe("parseDrill", () => {
  test.each<[string, boolean]>([
    ["", false],
    ["?seed=1", false],
    ["?drill", true],
    ["?drill=", true],
    ["?seed=1&drill", true],
    ["?drills", false],
  ])("%s -> %s", (search, expected) => {
    expect(parseDrill(search)).toBe(expected);
  });
});
