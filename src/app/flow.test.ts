import { describe, expect, test } from "vitest";

import { FULL_ARCHIVE, keepCount, type Archive } from "../generation/archive";
import { evenCurriculum } from "../generation/curriculum";
import { expeditionOffers } from "../generation/expedition";
import { passGeneration, type TurnChoices } from "../generation/turn";
import {
  canCoverTeam,
  canEndWatch,
  canLaunchEva,
  createShip,
  EXPEDITION_FUEL_COST,
  doorsOf,
  endWatch,
  issue,
  startWatch,
  step,
  type Failure,
  type Ship,
  type Watch,
} from "../sim";
import {
  afterFail,
  afterTurn,
  afterWatch,
  parseFeedstock,
  parseRunSeed,
  startRun,
  turnSeed,
  watchSeed,
  type TurnScreen,
  type WatchScreen,
} from "./flow";
import { breachOf } from "../sim/testing";

// Plays a watch to its breach, seals it and ends it, like a player closing the
// breached room's doors.
function sealAndEnd(screen: WatchScreen): Ship {
  let watch = startWatch(screen.ship, screen.seed);

  while (watch.failure === null && watch.tick < breachOf(watch).startTick) {
    watch = step(watch);
  }

  for (const door of doorsOf(breachOf(watch).roomId)) {
    if (watch.doors[door.id].open) {
      watch = issue(watch, { type: "toggleDoor", doorId: door.id });
    }
  }

  return endWatch(watch);
}

// Turn 1 of run 5; what it hands over is up to each test.
const TURN_1: TurnScreen = afterWatch(startRun(5), createShip(5));

function failureOf(watch: Watch): Failure {
  if (watch.failure === null) {
    throw new Error("expected the watch to have failed");
  }

  return watch.failure;
}

// Keeps the first records the keep rule allows.
function keepFirst(turn: TurnScreen): TurnChoices {
  return {
    curriculum: evenCurriculum(),
    kept: turn.archive.slice(0, keepCount(turn.archive, turn.ship.bays)),
  };
}

function stepUntil(watch: Watch, isDone: (current: Watch) => boolean): Watch {
  let current = watch;

  for (let count = 0; count < 10_000 && !isDone(current); count += 1) {
    current = step(current);
  }

  expect(isDone(current)).toBe(true);

  return current;
}

describe("the full loop with an expedition", () => {
  test("offer, choice charged, expedition watch, launch, a covered hit, recall, haul spent next turn", () => {
    // Run 11's first turn offers a debris field (the recorded browser route).
    let watchScreen = startRun(11);
    const turn1 = afterWatch(watchScreen, sealAndEnd(watchScreen));

    expect(expeditionOffers(turn1.seed)).toContain("debris-field");

    const outcome = passGeneration(
      turn1.ship,
      turn1.archive,
      { ...keepFirst(turn1), expedition: "debris-field" },
      turn1.seed,
    );

    expect(outcome.ship.resources.fuel).toBe(turn1.ship.resources.fuel - EXPEDITION_FUEL_COST);

    watchScreen = afterTurn(turn1, outcome);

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
});

describe("startRun", () => {
  test("starts watch 1 on a fresh ship with the full archive", () => {
    const screen = startRun(42);

    expect(screen.kind).toBe("watch");
    expect(screen.runSeed).toBe(42);
    expect(screen.number).toBe(1);
    expect(screen.ship).toEqual(createShip(42));
    expect(screen.archive).toBe(FULL_ARCHIVE);
    expect(screen.seed).toBe(watchSeed(42, 1));
  });

  test("normalises the run seed to 32 bits", () => {
    expect(startRun(-1).runSeed).toBe(2 ** 32 - 1);
  });

  test("can start with feedstock; the rest of the ship and the seeds are as without it", () => {
    const plain = startRun(42);
    const stocked = startRun(42, { feedstock: 200 });

    expect(plain.ship.resources.feedstock).toBe(0);
    expect(startRun(42, {}).ship).toEqual(plain.ship);
    expect(stocked.ship.resources.feedstock).toBe(200);
    expect({ ...stocked.ship, resources: { ...stocked.ship.resources, feedstock: 0 } }).toEqual(
      plain.ship,
    );
    expect(stocked.seed).toBe(plain.seed);
    expect(stocked.runSeed).toBe(plain.runSeed);
  });
});

describe("transitions", () => {
  test("a watch hands its ended ship and archive to the turn of the same number", () => {
    const watch = startRun(7);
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

  test("a turn hands its ship and archive to the next watch", () => {
    const turn = afterWatch(startRun(7), sealAndEnd(startRun(7)));
    const next = { ship: createShip(99), archive: ["earth-culture"] as Archive };
    const watch = afterTurn(turn, next);

    expect(watch.kind).toBe("watch");
    expect(watch.number).toBe(2);
    expect(watch.runSeed).toBe(7);
    expect(watch.ship).toBe(next.ship);
    expect(watch.archive).toBe(next.archive);
    expect(watch.seed).toBe(watchSeed(7, 2));
  });

  test("resources and crew pass through a real turn into the next watch unchanged", () => {
    const turn = afterWatch(startRun(3), sealAndEnd(startRun(3)));
    const outcome = passGeneration(
      turn.ship,
      turn.archive,
      {
        curriculum: evenCurriculum(),
        kept: ["manual:engineering", "manual:medicine", "earth-culture"],
      },
      turn.seed,
    );
    const watch = afterTurn(turn, outcome);
    const started = startWatch(watch.ship, watch.seed);

    expect(started.resources).toEqual(outcome.ship.resources);
    expect(started.resources).toEqual(turn.ship.resources);
    expect(started.crew.map((member) => member.id)).toEqual(outcome.ship.crew.map((p) => p.id));
    expect(watch.archive).toEqual(["manual:engineering", "manual:medicine", "earth-culture"]);

    // The next watch's end hands the reduced archive on, not a fresh one.
    const secondTurn = afterWatch(watch, sealAndEnd(watch));

    expect(secondTurn.number).toBe(2);
    expect(secondTurn.archive).toBe(outcome.archive);
  });

  test("a failed watch becomes the quiet screen with its number and run seed", () => {
    const watch = afterTurn(TURN_1, { ship: createShip(1), archive: FULL_ARCHIVE });

    expect(afterFail(watch, "air-out")).toEqual({
      kind: "quiet",
      runSeed: 5,
      number: 2,
      failure: "air-out",
    });
  });

  test("the quiet screen names the watch that failed, first or later", () => {
    const watch1 = startRun(9);
    const watch3 = afterTurn(
      afterWatch(afterTurn(afterWatch(watch1, watch1.ship), watch1), watch1.ship),
      watch1,
    );

    expect(afterFail(watch1, "crew-dead").number).toBe(1);
    expect(afterFail(watch3, "crew-dead").number).toBe(3);
  });
});

describe("fail routes across a turn", () => {
  test("an all-dead turn starts the next watch failed, crew dead", () => {
    const empty: Ship = { ...createShip(1), crew: [] };
    const watch = afterTurn(TURN_1, { ship: empty, archive: FULL_ARCHIVE });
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
    const watch = afterTurn(TURN_1, { ship: nearlyOut, archive: FULL_ARCHIVE });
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
  test("run 1 follows the replay schedule: ship 1, watch n 1000n + 2, turn n 1000n + 3", () => {
    const watch1 = startRun(1);
    const turn1 = afterWatch(watch1, watch1.ship);
    const watch2 = afterTurn(turn1, { ship: watch1.ship, archive: watch1.archive });
    const turn2 = afterWatch(watch2, watch2.ship);
    const watch3 = afterTurn(turn2, { ship: watch2.ship, archive: watch2.archive });

    expect([watch1.seed, turn1.seed, watch2.seed, turn2.seed, watch3.seed]).toEqual([
      1002, 1003, 2002, 2003, 3002,
    ]);
    expect([watch1.number, turn1.number, watch2.number, turn2.number, watch3.number]).toEqual([
      1, 1, 2, 2, 3,
    ]);
    expect(watch1.ship).toEqual(createShip(1));
  });

  test("seeds wrap to 32 bits", () => {
    expect(startRun(2 ** 32 - 1).seed).toBe(1000);
  });

  test.each([0, 1, 2 ** 31, 2 ** 32 - 1])(
    "ship, watch and turn seeds of run %i never coincide",
    (runSeed) => {
      const seeds = new Set<number>([startRun(runSeed).runSeed]);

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
  test.each([
    ["", 0],
    ["?feedstock=", 0],
    ["?feedstock=200", 200],
    ["?feedstock=0", 0],
    ["?feedstock=007", 7],
    ["?seed=5&feedstock=40", 40],
    ["?feedstock=40air", 0],
    ["?feedstock=-5", 0],
    ["?feedstock=1e3", 0],
    ["?feedstock=1.5", 0],
    ["?feedstock=%2040", 0],
    ["?feedstock=9007199254740992", 0],
    ["?feedstock=9007199254740991", 9007199254740991],
  ])("%s -> %s", (search, expected) => {
    expect(parseFeedstock(search)).toBe(expected);
  });

  test("leaves the seed alone", () => {
    expect(parseRunSeed("?seed=5&feedstock=40")).toBe(5);
  });
});
