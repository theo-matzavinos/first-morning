import { describe, expect, test, vi } from "vitest";

import {
  afterTheRay,
  breachStatus,
  canLaunchEva,
  canSendCrew,
  createShip,
  doorsOf,
  endWatch,
  EXPEDITION_FUEL_COST,
  isInRange,
  issue,
  lifeSupportCapacity,
  startWatch,
  step,
  TASK_KINDS,
  type Person,
  type Ship,
  type SkillKind,
  type SleeperId,
} from "../sim";
import { FULL_ARCHIVE, keepCount, openingArchive, type ArchiveRecordId } from "./archive";
import {
  crewTargetRefusal,
  DEFAULT_CREW_TARGET,
  defaultCrewTarget,
  wakeRefusal,
  wakeSleepers,
} from "./cryo";
import { evenCurriculum, type Curriculum } from "./curriculum";
import { expeditionOffers } from "./expedition";
import { yearsBurn } from "./fuel";
import { JOURNEYMAN } from "./teaching";
import { passGeneration, type TurnChoices, type TurnOutcome } from "./turn";
import { breachOf, withSoundPods } from "../sim/testing";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function choices(extra: Partial<TurnChoices> = {}): TurnChoices {
  return { curriculum: evenCurriculum(), kept: KEEP_THREE, ...extra };
}

function person(id: number, age: number): Person {
  return {
    id: `crew-${id}`,
    name: `P${id}`,
    age,
    skill: null,
    origin: "shipborn",
    integrated: true,
  };
}

function sleeperWith(ship: Ship, kind: SkillKind): SleeperId {
  const sleeper = ship.cryo.sleepers.find((candidate) => candidate.skill.kind === kind);

  if (sleeper === undefined) {
    throw new Error(`no ${kind} sleeper`);
  }

  return sleeper.id;
}

// Nobody aboard holds the skill.
function without(ship: Ship, kind: SkillKind): Ship {
  return {
    ...ship,
    crew: ship.crew.map((member) => {
      if (member.skill?.kind === kind) {
        return { ...member, skill: null };
      }

      return member;
    }),
  };
}

// The first turn seed from 1 whose outcome passes the check.
function findSeed(
  run: (seed: number) => TurnOutcome,
  isWanted: (outcome: TurnOutcome, seed: number) => boolean,
): number {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    if (isWanted(run(seed), seed)) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

function allOn(skill: SkillKind): Curriculum {
  return { engineering: 0, medicine: 0, agriculture: 0, history: 0, doctrine: 0, [skill]: 10 };
}

describe("waking sleepers", () => {
  test("the default target is ten, or life support's limit when that is lower", () => {
    const ship = createShip(15);

    expect(DEFAULT_CREW_TARGET).toBe(10);
    expect(defaultCrewTarget(ship)).toBe(10);
    expect(lifeSupportCapacity(ship)).toBe(11);
  });

  test("after the ray: seven places for five awake, so two wake and a third is refused", () => {
    const opening = withSoundPods(afterTheRay(createShip(15), 15));
    const archive = openingArchive(opening);
    const turn = (extra: Partial<TurnChoices>) =>
      passGeneration(
        opening,
        archive,
        {
          curriculum: evenCurriculum(),
          kept: archive.slice(0, keepCount(archive, opening.bays)),
          ...extra,
        },
        3,
      );

    expect(lifeSupportCapacity(opening)).toBe(7);
    expect(defaultCrewTarget(opening)).toBe(7);
    expect(wakeRefusal(opening, ["sleeper-1", "sleeper-2"])).toBeNull();
    expect(wakeRefusal(opening, ["sleeper-1", "sleeper-2", "sleeper-3"])).toBe(
      "life support has 2 places free",
    );
    expect(crewTargetRefusal(opening, 7)).toBeNull();
    expect(crewTargetRefusal(opening, 8)).toBe(
      "the crew target must be a whole number from 0 to 7",
    );

    expect(turn({ wake: ["sleeper-1", "sleeper-2"], crewTarget: 7 }).woken).toHaveLength(2);
    expect(() => turn({ wake: ["sleeper-1", "sleeper-2", "sleeper-3"] })).toThrow(
      "life support has 2 places free",
    );
    expect(() => turn({ crewTarget: 8 })).toThrow("from 0 to 7");
  });

  test("the woken join with fresh crew ids in bank order, whatever order they're chosen in", () => {
    const fresh = createShip(15);
    const ship = { ...fresh, crew: fresh.crew.slice(1) };
    const forward = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices({ wake: ["sleeper-2", "sleeper-4"] }),
      3,
    );
    const backward = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices({ wake: ["sleeper-4", "sleeper-2"] }),
      3,
    );
    const [second, fourth] = [ship.cryo.sleepers[1], ship.cryo.sleepers[3]];

    expect(backward).toEqual(forward);
    // Woken from the bank: earthborn, not yet integrated.
    expect(forward.woken).toEqual([
      {
        id: "crew-11",
        name: second?.name,
        age: second?.age,
        skill: second?.skill,
        origin: "earthborn",
        integrated: false,
      },
      {
        id: "crew-12",
        name: fourth?.name,
        age: fourth?.age,
        skill: fourth?.skill,
        origin: "earthborn",
        integrated: false,
      },
    ]);
    expect(forward.ship.cryo.sleepers.map((sleeper) => sleeper.id)).toEqual([
      "sleeper-1",
      "sleeper-3",
      "sleeper-5",
    ]);
  });

  test("refuses an unknown, repeated, already woken or over-limit wake, and passGeneration throws with nothing applied", () => {
    const ship = createShip(15);
    const woken = wakeSleepers(ship, ["sleeper-1"]);
    const shipBefore = structuredClone(ship);
    const wokenBefore = structuredClone(woken);
    const sparse: SleeperId[] = [];

    sparse[1] = "sleeper-2";

    const refused: [Ship, SleeperId[], string][] = [
      [ship, ["sleeper-9"], "sleeper-9 is not in the cryo bank"],
      [ship, ["sleeper-1", "sleeper-1"], "sleeper-1 is named twice"],
      [woken, ["sleeper-1"], "sleeper-1 is not in the cryo bank"],
      [ship, ["sleeper-1", "sleeper-2"], "life support has 1 place free"],
      [woken, ["sleeper-2"], "life support has no place free"],
      [ship, sparse, "undefined is not in the cryo bank"],
    ];

    for (const [from, wake, reason] of refused) {
      expect(wakeRefusal(from, wake)).toBe(reason);
      expect(() => wakeSleepers(from, wake)).toThrow(reason);
      expect(() => passGeneration(from, FULL_ARCHIVE, choices({ wake }), 1)).toThrow(reason);
    }

    expect(ship).toEqual(shipBefore);
    expect(woken).toEqual(wokenBefore);
    expect(wakeRefusal(ship, [])).toBeNull();
    expect(wakeRefusal(ship, ["sleeper-5"])).toBeNull();
  });

  test("a woken sleeper teaches this turn: a lost skill becomes teachable", () => {
    const ship = without(createShip(15), "medicine");
    const kept: ArchiveRecordId[] = ["manual:engineering", "manual:history", "earth-culture"];
    const wake = [sleeperWith(ship, "medicine")];
    const run = (seed: number, extra: Partial<TurnChoices>): TurnOutcome =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices({ kept, curriculum: allOn("medicine"), ...extra }),
        seed,
      );
    const seed = findSeed(
      (candidate) => run(candidate, { wake }),
      (outcome) => outcome.born.length > 0,
    );
    const lost = run(seed, {});
    const rescued = run(seed, { wake });

    expect(lost.teaching.medicine).toEqual({ journeymen: 0, manual: false });
    expect(rescued.teaching.medicine).toEqual({ journeymen: 1, manual: false });

    for (const newborn of rescued.born) {
      expect(newborn.skill?.kind).toBe("medicine");
      expect(newborn.skill?.level).toBeGreaterThanOrEqual(JOURNEYMAN);
    }
  });

  test("a woken sleeper who dies in the turn has still left the bank", () => {
    const ship = createShip(15);
    const wake: SleeperId[] = ["sleeper-1"];
    const seed = findSeed(
      (candidate) => passGeneration(ship, FULL_ARCHIVE, choices({ wake }), candidate),
      (outcome) => outcome.died.some((death) => death.person.id === "crew-11"),
    );
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ wake }), seed);

    expect(outcome.woken.map((member) => member.id)).toEqual(["crew-11"]);
    expect(outcome.ship.crew.some((member) => member.id === "crew-11")).toBe(false);
    expect(outcome.ship.cryo.sleepers.map((sleeper) => sleeper.id)).not.toContain("sleeper-1");
    expect(outcome.ship.cryo.sleepers).toHaveLength(4);
  });
});

describe("births", () => {
  test("the crew the ship sets out with and every birth are shipborn and integrated", () => {
    const ship = createShip(4);
    const embryo = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 10 }), 2);
    const natural = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices({ crewTarget: 10, birthSource: "natural" }),
      2,
    );
    // A failing pool, so some natural births die in childhood.
    const failing = passGeneration(
      { ...ship, genePool: 10 },
      FULL_ARCHIVE,
      choices({ crewTarget: 10, birthSource: "natural" }),
      2,
    );
    const everyone = [
      ...ship.crew,
      ...embryo.born,
      ...natural.born,
      ...failing.born,
      ...failing.diedYoung,
    ];

    expect(embryo.born.length).toBeGreaterThan(0);
    expect(natural.born.length).toBeGreaterThan(0);
    expect(failing.diedYoung.length).toBeGreaterThan(0);

    for (const member of everyone) {
      expect(member).toMatchObject({ origin: "shipborn", integrated: true });
    }
  });

  test("stop at the refill target", () => {
    const ship = { ...createShip(15), crew: [person(1, 20), person(2, 20), person(3, 20)] };
    const seed = findSeed(
      (candidate) => passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 8 }), candidate),
      (outcome) => outcome.died.length === 0,
    );
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 8 }), seed);

    expect(outcome.born).toHaveLength(5);
    expect(outcome.ship.crew).toHaveLength(8);
    expect(outcome.ship.cryo.embryos).toBe(35);
    expect(outcome.birthStop).toBe("target");
  });

  test("a target exactly at life support's limit fills it and stops there", () => {
    const ship = createShip(15);
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 11 }), 1);

    expect(outcome.ship.crew).toHaveLength(11);
    expect(outcome.ship.cryo.embryos).toBe(40 - outcome.born.length);
    expect(outcome.birthStop).toBe("capacity");
  });

  test("stop when the bank runs out of embryos", () => {
    const fresh = createShip(15);
    const ship = { ...fresh, crew: [person(1, 20)], cryo: { ...fresh.cryo, embryos: 2 } };
    const seed = findSeed(
      (candidate) => passGeneration(ship, FULL_ARCHIVE, choices(), candidate),
      (outcome) => outcome.died.length === 0,
    );
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices(), seed);

    expect(outcome.born).toHaveLength(2);
    expect(outcome.ship.crew).toHaveLength(3);
    expect(outcome.ship.cryo.embryos).toBe(0);
    expect(outcome.birthStop).toBe("embryos");
  });

  test("a target of 0, or below the survivors, has no births and puts nobody back to sleep", () => {
    const ship = createShip(15);

    for (const [crewTarget, stop] of [
      [0, "zero"],
      [3, "target"],
    ] as const) {
      const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget }), 1);

      expect(outcome.born).toHaveLength(0);
      expect(outcome.ship.crew).toHaveLength(ship.crew.length - outcome.died.length);
      expect(outcome.ship.cryo).toEqual(ship.cryo);
      expect(outcome.birthStop).toBe(stop);
    }
  });

  test("with a wake into the last place and nobody dying, a lower target still reads as the target", () => {
    const ship = {
      ...createShip(15),
      crew: Array.from({ length: 10 }, (_, index) => person(index + 1, 20)),
    };
    const wake: SleeperId[] = ["sleeper-1"];
    const run = (seed: number, crewTarget: number): TurnOutcome =>
      passGeneration(ship, FULL_ARCHIVE, choices({ wake, crewTarget }), seed);
    const seed = findSeed(
      (candidate) => run(candidate, 0),
      (outcome) => outcome.died.length === 0,
    );

    for (const [crewTarget, stop] of [
      [0, "zero"],
      [5, "target"],
      [11, "capacity"],
    ] as const) {
      const outcome = run(seed, crewTarget);

      expect(outcome.died).toHaveLength(0);
      expect(outcome.ship.crew).toHaveLength(11);
      expect(outcome.born).toHaveLength(0);
      expect(outcome.birthStop).toBe(stop);
    }
  });

  test("a crew target out of range throws, on the last turn too", () => {
    const ship = createShip(15);
    const lastTurn = { ...ship, distance: 4 };

    for (const from of [ship, lastTurn]) {
      for (const crewTarget of [Number.NaN, Infinity, -Infinity, 2.5, -1, 12]) {
        expect(crewTargetRefusal(from, crewTarget)).toBe(
          "the crew target must be a whole number from 0 to 11",
        );
        expect(() => passGeneration(from, FULL_ARCHIVE, choices({ crewTarget }), 1)).toThrow(
          `can't refill the crew to ${crewTarget}`,
        );
      }

      expect(crewTargetRefusal(from, 0)).toBeNull();
      expect(crewTargetRefusal(from, 11)).toBeNull();
    }
  });

  test("a bad target alongside a valid wake and an affordable refit throws with nothing applied", () => {
    const fresh = createShip(15);
    const ship = { ...fresh, resources: { ...fresh.resources, feedstock: 200 } };
    const shipBefore = structuredClone(ship);
    const valid = choices({
      wake: ["sleeper-1"],
      refit: { bayId: "bay-1", module: "air-scrubber" },
    });

    expect(() => passGeneration(ship, FULL_ARCHIVE, valid, 1)).not.toThrow();
    expect(() => passGeneration(ship, FULL_ARCHIVE, { ...valid, crewTarget: 12 }, 1)).toThrow(
      "can't refill the crew to 12",
    );
    expect(ship).toEqual(shipBefore);
  });

  test("the turn that reaches the star thaws no embryos, though sleepers can still wake", () => {
    const fresh = createShip(15);
    const ship = { ...fresh, crew: fresh.crew.slice(0, 6), distance: 4 };
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ wake: ["sleeper-3"] }), 1);
    const earlier = passGeneration({ ...ship, distance: 5 }, FULL_ARCHIVE, choices(), 1);

    expect(outcome.born).toHaveLength(0);
    expect(outcome.woken).toHaveLength(1);
    expect(outcome.ship.cryo.embryos).toBe(40);
    expect(outcome.birthStop).toBe("approach");
    expect(outcome.ship.distance).toBe(0);
    expect(earlier.born.length).toBeGreaterThan(0);
  });

  test("ids are unique across wakes and births, and every sleeper and embryo is accounted for", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const fresh = createShip(seed);
      const ship = { ...fresh, crew: fresh.crew.slice(2) };
      const wake: SleeperId[] = ["sleeper-5", "sleeper-1"];
      const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ wake, crewTarget: 11 }), seed);
      const ids = [...ship.crew, ...outcome.woken, ...outcome.born].map((member) => member.id);

      expect(new Set(ids).size).toBe(ids.length);
      expect(outcome.woken.map((member) => member.id)).toEqual(["crew-11", "crew-12"]);
      expect(outcome.born.map((member) => member.id)).toEqual(
        outcome.born.map((_, index) => `crew-${13 + index}`),
      );
      expect(outcome.ship.nextCrewNumber).toBe(13 + outcome.born.length);
      expect(outcome.ship.cryo.sleepers.length + outcome.woken.length).toBe(5);
      expect(outcome.ship.cryo.embryos + outcome.born.length).toBe(40);
      expect(outcome.ship.crew.length).toBe(
        ship.crew.length + outcome.woken.length + outcome.born.length - outcome.died.length,
      );
    }
  });
});

describe("handoffs", () => {
  test("a woken survivor of a turn with an expedition is aboard the next watch and can go on EVA", () => {
    const ship = createShip(15);
    const wake: SleeperId[] = ["sleeper-2"];
    const run = (seed: number): TurnOutcome =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices({ wake, expedition: expeditionOffers(seed)[0] ?? null }),
        seed,
      );
    const seed = findSeed(
      run,
      (outcome) =>
        outcome.expedition !== null && outcome.ship.crew.some((member) => member.id === "crew-11"),
    );
    const outcome = run(seed);
    let watch = startWatch(outcome.ship, 2015);

    expect(outcome.ship.resources.fuel).toBe(
      ship.resources.fuel - EXPEDITION_FUEL_COST - yearsBurn(ship.bays),
    );
    expect(watch.crew.find((member) => member.id === "crew-11")?.alive).toBe(true);

    while (!isInRange(watch)) {
      const next = step(watch);

      expect(next.tick).toBe(watch.tick + 1);
      watch = next;
    }

    expect(canLaunchEva(watch, ["crew-11"])).toBe(true);

    const launched = issue(watch, { type: "launchEva", crewIds: ["crew-11"] });

    expect(launched.crew.find((member) => member.id === "crew-11")?.eva?.phase).toBe("to-airlock");
  });

  test("a refused expedition throws with the bank untouched", () => {
    const ship = createShip(15);
    const shipBefore = structuredClone(ship);
    const seed = findSeed(
      (candidate) => passGeneration(ship, FULL_ARCHIVE, choices(), candidate),
      (_, candidate) => !expeditionOffers(candidate).includes("comet"),
    );

    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices({ wake: ["sleeper-1"], expedition: "comet" }),
        seed,
      ),
    ).toThrow("can't meet the comet");
    expect(ship).toEqual(shipBefore);
  });

  test("a woken engineer finishes a hydroponics bay; its places and burn start once commissioned", ({
    onTestFinished,
  }) => {
    const fresh = without(createShip(15), "engineering");
    const ship: Ship = {
      ...fresh,
      bays: {
        ...fresh.bays,
        "bay-1": { status: "refitting", module: "hydroponics-bay", progress: 0.5 },
      },
    };
    const wake = [sleeperWith(ship, "engineering")];
    const run = (seed: number): TurnOutcome =>
      passGeneration(ship, FULL_ARCHIVE, choices({ wake, crewTarget: 11 }), seed);
    const seed = findSeed(run, (outcome) =>
      outcome.died.some((death) => death.person.id === "crew-11"),
    );
    const stalled = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 11 }), seed);
    const outcome = run(seed);

    expect(stalled.capacity).toBe(0);
    expect(stalled.ship.bays["bay-1"]).toEqual(ship.bays["bay-1"]);

    // Built though its builder died in the years, awaiting commissioning.
    expect(outcome.capacity).toBe(0.5);
    expect(outcome.ship.bays["bay-1"]).toEqual({
      status: "awaiting-commission",
      module: "hydroponics-bay",
    });
    expect(lifeSupportCapacity(outcome.ship)).toBe(11);

    // This turn: the rooms' 11 places and the old burn.
    expect(() =>
      passGeneration(ship, FULL_ARCHIVE, choices({ wake, crewTarget: 12 }), seed),
    ).toThrow("can't refill the crew to 12");
    expect(outcome.ship.crew).toHaveLength(11);
    expect(outcome.birthStop).toBe("capacity");
    expect(outcome.yearsBurned).toBe(yearsBurn(ship.bays));

    // The next watch: an engineering apprentice born this turn commissions it.
    // About the commission alone: no incident holds End watch or takes the
    // engineer.
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);

    let watch = startWatch(outcome.ship, seed);
    const commission = watch.tasks.find(
      (task) => task.kind === "commission" && task.subject === "bay-1",
    );
    const engineer = watch.crew.find(
      (member) => commission !== undefined && canSendCrew(watch, commission.id, [member.id]),
    );

    if (commission === undefined || engineer === undefined) {
      throw new Error("the waiting bay raises a commission an apprentice can do");
    }

    watch = issue(watch, { type: "sendCrew", taskId: commission.id, crewIds: [engineer.id] });

    for (let tick = 0; tick < 3_000; tick += 1) {
      if (watch.tasks.find((task) => task.id === commission.id)?.state === "done") {
        break;
      }

      watch = step(watch);
    }

    expect(watch.bays["bay-1"]).toEqual({ status: "built", module: "hydroponics-bay" });

    const breachStart = breachOf(watch).startTick;

    while (watch.failure === null && watch.tick < breachStart) {
      watch = step(watch);
    }

    expect(watch.failure).toBeNull();
    expect(breachStatus(watch)).not.toBe("pending");

    for (const door of doorsOf(breachOf(watch).roomId)) {
      if (watch.doors[door.id].open) {
        watch = issue(watch, { type: "toggleDoor", doorId: door.id });
      }
    }

    // Three more places and 120 more burn from the next turn.
    const commissioned = endWatch(watch);
    const kept = outcome.archive.slice(0, keepCount(outcome.archive, commissioned.bays));
    const next = passGeneration(
      commissioned,
      outcome.archive,
      { curriculum: evenCurriculum(), kept, crewTarget: 14 },
      seed + 1,
    );

    expect(lifeSupportCapacity(commissioned)).toBe(14);
    expect(crewTargetRefusal(commissioned, 15)).not.toBeNull();
    expect(next.yearsBurned).toBe(yearsBurn(ship.bays) + 120);
    expect(next.ship.crew).toHaveLength(14);
    expect(next.birthStop).toBe("capacity");
  });
});
