import { describe, expect, test, vi } from "vitest";

import {
  afterTheRay,
  breachStatus,
  canEndWatch,
  createShip,
  doorsOf,
  endWatch,
  isModulePowered,
  issue,
  RAY,
  startWatch,
  step,
  TASK_KINDS,
  type Person,
  type Ship,
  type Skill,
  type Watch,
} from "../sim";
import { nextFloat, toSeed } from "../sim/rng";
import { FULL_ARCHIVE, type Archive, type ArchiveRecordId } from "./archive";
import { evenCurriculum, type Curriculum } from "./curriculum";
import { isTeachable, teachingSources } from "./teaching";
import { DEFAULT_CREW_TARGET } from "./cryo";
import { failingPods, POD_REPAIR_FUEL } from "./pods";
import { deathOdds, passGeneration, type TurnChoices, type TurnOutcome } from "./turn";
import { breachTask } from "../sim/breach";
import { DOOR_IDS, SIDE_ROOM_IDS } from "../sim/deck";
import { turnSeed, watchSeed } from "../app/flow";
import { breachOf, respondToIncidents, withSoundPods } from "../sim/testing";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function person(id: number, age: number, skill: Skill | null = null): Person {
  return { id: `crew-${id}`, name: `P${id}`, age, skill, origin: "shipborn", integrated: true };
}

function shipWith(crew: Person[]): Ship {
  return { ...createShip(1), crew, nextCrewNumber: 100 };
}

function choices(
  kept: ArchiveRecordId[] = KEEP_THREE,
  curriculum: Curriculum = evenCurriculum(),
): TurnChoices {
  return { curriculum, kept };
}

function allOn(skill: keyof Curriculum): Curriculum {
  return { engineering: 0, medicine: 0, agriculture: 0, history: 0, doctrine: 0, [skill]: 10 };
}

// The first seed from 1 whose outcome passes the check. Outcomes are fixed by
// the seed, so the search is deterministic.
function findSeed(
  run: (seed: number) => TurnOutcome,
  isWanted: (outcome: TurnOutcome) => boolean,
): number {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    if (isWanted(run(seed))) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

// passGeneration's first draw is the first crew member's death roll.
function seedWithFirstDraw(low: number, high: number): number {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    const draw = nextFloat({ rng: toSeed(seed) });

    if (draw > low && draw < high) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

describe("passGeneration", () => {
  test("is deterministic and leaves its inputs unchanged", () => {
    const ship = createShip(5);
    const archive: Archive = [...FULL_ARCHIVE];
    const shipBefore = structuredClone(ship);
    const archiveBefore = [...archive];

    const first = passGeneration(ship, archive, choices(), 42);
    const second = passGeneration(ship, archive, choices(), 42);

    expect(second).toEqual(first);
    expect(ship).toEqual(shipBefore);
    expect(archive).toEqual(archiveBefore);
  });

  test("an outcome shares no corruption or pending restore with its input or a sibling", () => {
    const ship: Ship = {
      ...createShip(5),
      corrupted: ["manual:history", "earth-culture"],
      restoring: { record: "navigation", spliced: false },
    };
    const kept = choices(["manual:engineering", "manual:medicine"]);
    const held: Archive = FULL_ARCHIVE.filter((record) => !ship.corrupted.includes(record));
    const first = passGeneration(ship, held, kept, 42);
    const second = passGeneration(ship, held, kept, 42);

    first.ship.corrupted.pop();
    first.ship.restoring!.spliced = true;

    expect(ship.corrupted).toEqual(["manual:history", "earth-culture"]);
    expect(ship.restoring).toEqual({ record: "navigation", spliced: false });
    expect(second.ship.corrupted).toEqual(["manual:history", "earth-culture"]);
    expect(second.ship.restoring).toEqual({ record: "navigation", spliced: false });
  });

  test.each([
    [40, 36],
    [5, 1],
    [4, 0],
    [1, 0],
  ])("the twenty years coast the ship on: %i tenths of a light-year left, then %i", (from, to) => {
    const ship = { ...createShip(5), distance: from };

    expect(passGeneration(ship, FULL_ARCHIVE, choices(), 42).ship.distance).toBe(to);
  });

  test.each([
    ["push", 32, 22, 10],
    ["cruise", 32, 26, 6],
    ["coast", 32, 28, 4],
    ["push", 10, 1, 9],
    ["push", 5, 1, 4],
  ] as const)("a %s from %i tenths leaves %i, having travelled %i", (burn, from, to, travelled) => {
    const ship = { ...createShip(5), distance: from };
    const outcome = passGeneration(ship, FULL_ARCHIVE, { ...choices(), burn }, 42);

    expect(outcome.ship.distance).toBe(to);
    expect(outcome.travelled).toBe(travelled);
    expect(outcome.burn).toBe(burn);
  });

  test("a push that stops 0.1 ly short makes the next turn the approach: it coasts in, with no births or target", () => {
    const ship = { ...createShip(5), distance: 10 };
    const outcome = passGeneration(ship, FULL_ARCHIVE, { ...choices(), burn: "push" }, 42);
    const next = outcome.ship;
    const kept = outcome.archive.slice(0, Math.ceil(outcome.archive.length / 2));

    expect(next.distance).toBe(1);
    expect(() =>
      passGeneration(next, outcome.archive, { ...choices(kept), burn: "push" }, 43),
    ).toThrow("can't push: the ship is turning to brake");
    expect(() =>
      passGeneration(next, outcome.archive, { ...choices(kept), expedition: "comet" }, 43),
    ).toThrow("can't meet the comet: the ship is turning to brake");

    const approach = passGeneration(next, outcome.archive, choices(kept), 43);

    expect(approach.ship.distance).toBe(0);
    expect(approach.travelled).toBe(1);
    expect(approach.born).toEqual([]);
    expect(approach.birthStop).toBe("approach");
    expect(approach.ship.genePool).toBe(next.genePool);
  });

  test("a paid burn needs a working drive, as the turn starts; an unknown burn is refused", () => {
    const damaged = {
      ...createShip(5),
      distance: 32,
      systems: { drive: { status: "damaged" }, navigation: { status: "working" } },
    } satisfies Ship;

    expect(() =>
      passGeneration(damaged, FULL_ARCHIVE, { ...choices(), burn: "cruise" }, 42),
    ).toThrow("can't cruise: the drive is damaged");
    expect(passGeneration(damaged, FULL_ARCHIVE, choices(), 42).ship.distance).toBe(28);
    expect(() =>
      passGeneration(
        { ...createShip(5), distance: 32 },
        FULL_ARCHIVE,
        // @ts-expect-error not a burn
        { ...choices(), burn: "warp" },
        42,
      ),
    ).toThrow("warp is not a burn");
    expect(() =>
      passGeneration(
        { ...createShip(5), distance: 32 },
        FULL_ARCHIVE,
        // @ts-expect-error an array that converts to a burn's name
        { ...choices(), burn: ["push"] },
        42,
      ),
    ).toThrow("push is not a burn");
  });

  test("survivors are twenty years older with the same skill; the dead die within the turn", () => {
    const ship = createShip(9);

    for (let seed = 1; seed <= 20; seed += 1) {
      const outcome = passGeneration(ship, FULL_ARCHIVE, choices(), seed);

      for (const before of ship.crew) {
        const after = outcome.ship.crew.find((member) => member.id === before.id);
        const death = outcome.died.find((entry) => entry.person.id === before.id);

        if (after === undefined) {
          expect(death?.person).toEqual(before);
          expect(death?.ageAtDeath).toBeGreaterThanOrEqual(before.age + 1);
          expect(death?.ageAtDeath).toBeLessThanOrEqual(before.age + 20);
        } else {
          expect(death).toBeUndefined();
          expect(after.age).toBe(before.age + 20);
          expect(after.skill).toEqual(before.skill);
        }
      }
    }
  });

  test("death odds follow the age at the turn's end", () => {
    expect([49, 50, 59, 60, 69, 70, 79, 80].map(deathOdds)).toEqual([
      0.05, 0.15, 0.15, 0.3, 0.3, 0.6, 0.6, 0.9,
    ]);

    const brackets = [
      { younger: 29, older: 30, low: 0.05, high: 0.15 },
      { younger: 39, older: 40, low: 0.15, high: 0.3 },
      { younger: 49, older: 50, low: 0.3, high: 0.6 },
      { younger: 59, older: 60, low: 0.6, high: 0.9 },
    ];

    for (const bracket of brackets) {
      const seed = seedWithFirstDraw(bracket.low, bracket.high);
      const younger = passGeneration(
        shipWith([person(1, bracket.younger)]),
        FULL_ARCHIVE,
        choices(),
        seed,
      );
      const older = passGeneration(
        shipWith([person(1, bracket.older)]),
        FULL_ARCHIVE,
        choices(),
        seed,
      );

      expect(younger.died).toHaveLength(0);
      expect(older.died).toHaveLength(1);
    }

    const unlucky = seedWithFirstDraw(0, 0.05);
    const young = passGeneration(shipWith([person(1, 25)]), FULL_ARCHIVE, choices(), unlucky);

    expect(young.died).toHaveLength(1);
  });

  test("cohorts die at about their bracket's odds", () => {
    for (const startAge of [25, 35, 45, 55, 65]) {
      const crew: Person[] = [];

      for (let id = 1; id <= 400; id += 1) {
        crew.push(person(id, startAge));
      }

      const outcome = passGeneration(shipWith(crew), FULL_ARCHIVE, choices(), startAge);
      const share = outcome.died.length / crew.length;

      expect(Math.abs(share - deathOdds(startAge + 20))).toBeLessThan(0.05);
    }
  });

  test("births refill the crew to the default target with fresh ids, one embryo each", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const ship = createShip(seed);
      const outcome = passGeneration(ship, FULL_ARCHIVE, choices(), seed);
      const survivors = ship.crew.length - outcome.died.length;
      const ids = outcome.ship.crew.map((member) => member.id);

      expect(outcome.born).toHaveLength(DEFAULT_CREW_TARGET - survivors);
      expect(outcome.ship.crew).toHaveLength(DEFAULT_CREW_TARGET);
      expect(outcome.ship.cryo.embryos).toBe(ship.cryo.embryos - outcome.born.length);
      expect(outcome.birthStop).toBe("target");
      expect(new Set(ids).size).toBe(ids.length);
      expect(outcome.born.map((member) => member.id)).toEqual(
        outcome.born.map((_, index) => `crew-${ship.nextCrewNumber + index}`),
      );
      expect(outcome.ship.nextCrewNumber).toBe(ship.nextCrewNumber + outcome.born.length);

      for (const newborn of outcome.born) {
        expect(newborn.age).toBeGreaterThanOrEqual(16);
        expect(newborn.age).toBeLessThanOrEqual(20);
      }
    }
  });

  test("a crew already at its target has no births", () => {
    const crew: Person[] = [];

    for (let id = 1; id <= 12; id += 1) {
      crew.push(person(id, 20));
    }

    const ship = shipWith(crew);
    const seed = findSeed(
      (candidate) => passGeneration(ship, FULL_ARCHIVE, choices(), candidate),
      (outcome) => outcome.died.length <= 2,
    );
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices(), seed);

    expect(outcome.born).toHaveLength(0);
    expect(outcome.ship.nextCrewNumber).toBe(ship.nextCrewNumber);
  });

  test("a crew that dies out has no births, and the next watch starts failed", () => {
    const ship = shipWith([person(1, 85)]);
    const seed = findSeed(
      (candidate) => passGeneration(ship, FULL_ARCHIVE, choices(), candidate),
      (outcome) => outcome.died.length === 1,
    );
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices(), seed);

    expect(outcome.ship.crew).toHaveLength(0);
    expect(outcome.born).toHaveLength(0);
    expect(outcome.birthStop).toBe("nobody");
    expect(outcome.ship.cryo).toEqual(ship.cryo);
    expect(startWatch(outcome.ship, 1).failure).toBe("crew-dead");
  });

  test("journeymen train journeymen; a manual alone trains slowly; with neither, nobody", () => {
    const ship = shipWith([
      person(1, 20, { kind: "engineering", level: 0.8 }),
      person(2, 20, { kind: "medicine", level: 0.3 }),
    ]);
    const curriculum: Curriculum = {
      engineering: 4,
      medicine: 3,
      agriculture: 0,
      history: 3,
      doctrine: 0,
    };

    for (let seed = 1; seed <= 20; seed += 1) {
      // Keeps the medicine manual only; history has neither source.
      const outcome = passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(["manual:medicine", "manual:doctrine", "earth-culture"], curriculum),
        seed,
      );

      expect(outcome.teaching.history).toEqual({ journeymen: 0, manual: false });

      for (const newborn of outcome.born) {
        const skill = newborn.skill;

        expect(skill).not.toBeNull();

        if (skill?.kind === "engineering") {
          expect(skill.level).toBeGreaterThanOrEqual(0.5);
          expect(skill.level).toBeLessThanOrEqual(0.9);
        } else {
          expect(skill?.kind).toBe("medicine");
          expect(skill?.level).toBeGreaterThanOrEqual(0.15);
          expect(skill?.level).toBeLessThanOrEqual(0.27);
        }
      }
    }
  });

  test("all hours on one skill train every apprentice in it", () => {
    const outcome = passGeneration(
      createShip(3),
      FULL_ARCHIVE,
      choices(KEEP_THREE, allOn("medicine")),
      8,
    );

    expect(outcome.born.length).toBeGreaterThan(0);

    for (const newborn of outcome.born) {
      expect(newborn.skill?.kind).toBe("medicine");
    }
  });

  test("hours on unteachable skills leave the apprentices untrained", () => {
    // Doctrine: no journeyman, manual not kept. Agriculture stays teachable.
    const ship = shipWith([person(1, 20, { kind: "agriculture", level: 0.9 })]);
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices(KEEP_THREE, allOn("doctrine")), 4);

    expect(isTeachable(outcome.teaching.agriculture)).toBe(true);
    expect(outcome.born.length).toBeGreaterThan(0);

    for (const newborn of outcome.born) {
      expect(newborn.skill).toBeNull();
    }
  });

  test("a journeyman who dies during the turn still taught it", () => {
    const ship = shipWith([
      person(1, 85, { kind: "engineering", level: 0.8 }),
      person(2, 20, { kind: "doctrine", level: 0.7 }),
    ]);
    const kept: ArchiveRecordId[] = ["manual:medicine", "manual:history", "earth-culture"];
    const teacherDies = (outcome: TurnOutcome) =>
      outcome.died.length === 1 && outcome.died[0]?.person.id === "crew-1";

    const taught = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices(kept, allOn("engineering")),
      findSeed(
        (seed) => passGeneration(ship, FULL_ARCHIVE, choices(kept, allOn("engineering")), seed),
        teacherDies,
      ),
    );

    expect(taught.born.length).toBeGreaterThan(0);

    for (const newborn of taught.born) {
      expect(newborn.skill?.kind).toBe("engineering");
      expect(newborn.skill?.level).toBeGreaterThanOrEqual(0.5);
    }

    expect(isTeachable(teachingSources(taught.ship.crew, taught.archive).engineering)).toBe(true);

    const neglected = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices(kept, allOn("doctrine")),
      findSeed(
        (seed) => passGeneration(ship, FULL_ARCHIVE, choices(kept, allOn("doctrine")), seed),
        teacherDies,
      ),
    );

    expect(isTeachable(teachingSources(neglected.ship.crew, neglected.archive).engineering)).toBe(
      false,
    );
  });

  test("the archive keeps the chosen records and forgets the rest", () => {
    const outcome = passGeneration(
      createShip(2),
      FULL_ARCHIVE,
      choices(["earth-culture", "manual:history", "manual:engineering"]),
      1,
    );

    expect(outcome.archive).toEqual(["manual:engineering", "manual:history", "earth-culture"]);
    expect(outcome.forgotten).toEqual(["manual:medicine", "manual:agriculture", "manual:doctrine"]);

    const second = passGeneration(
      outcome.ship,
      outcome.archive,
      choices(["earth-culture", "manual:engineering"]),
      2,
    );

    expect(second.archive).toEqual(["manual:engineering", "earth-culture"]);
    expect(second.forgotten).toEqual(["manual:history"]);
  });

  test("rejects choices the screen should have prevented", () => {
    const ship = createShip(2);

    expect(() =>
      passGeneration(ship, FULL_ARCHIVE, choices(["manual:engineering", "manual:medicine"]), 1),
    ).toThrow();
    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(["manual:engineering", "manual:engineering", "earth-culture"]),
        1,
      ),
    ).toThrow();
    expect(() =>
      passGeneration(
        ship,
        ["manual:engineering", "earth-culture"],
        choices(["manual:medicine"]),
        1,
      ),
    ).toThrow();

    // Too many: four distinct records where the archive keeps three.
    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(["manual:engineering", "manual:medicine", "manual:history", "earth-culture"]),
        1,
      ),
    ).toThrow();

    // Negative hours, though the total is still ten.
    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(KEEP_THREE, {
          engineering: 4,
          medicine: 2,
          agriculture: 2,
          history: 3,
          doctrine: -1,
        }),
        1,
      ),
    ).toThrow();

    // Three distinct records, but one listed twice.
    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(["manual:engineering", "manual:engineering", "manual:medicine", "earth-culture"]),
        1,
      ),
    ).toThrow();

    // A sparse array: three slots, two records, a hole in the middle.
    const sparse: ArchiveRecordId[] = [];

    sparse[0] = "manual:medicine";
    sparse[2] = "earth-culture";
    expect(() => passGeneration(ship, FULL_ARCHIVE, choices(sparse), 1)).toThrow();
    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(KEEP_THREE, { ...evenCurriculum(), doctrine: 1 }),
        1,
      ),
    ).toThrow();
    expect(() =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices(KEEP_THREE, { ...evenCurriculum(), doctrine: 1.5, history: 2.5 }),
        1,
      ),
    ).toThrow();
  });

  test("a breach left to run out hands the room over offline, for the turn to repair like the ray's damage", () => {
    // About the breach alone: no other incident holds the watch open.
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
    vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);

    try {
      let watch = startWatch(createShip(11), 1011, { breach: true });

      while (!canEndWatch(watch)) {
        const next = step(watch);

        expect(next.tick).toBe(watch.tick + 1);
        watch = next;
      }

      const roomId = breachOf(watch).roomId;

      expect(breachTask(watch).state).toBe("escalated");
      expect(breachStatus(watch)).toBe("venting");

      // An unrelated door shut and online room switched off cross End watch,
      // and the turn opens and switches them back on.
      const otherRoom = SIDE_ROOM_IDS.find(
        (candidate) => candidate !== roomId && watch.roomCondition[candidate].status === "online",
      );
      const otherDoor = DOOR_IDS.find(
        (doorId) => !doorsOf(roomId).some((door) => door.id === doorId),
      );

      if (otherRoom === undefined || otherDoor === undefined) {
        throw new Error("expected another online room and another door");
      }

      watch = issue(watch, { type: "toggleRoomPower", roomId: otherRoom });
      watch = issue(watch, { type: "toggleDoor", doorId: otherDoor });

      const ended = endWatch(watch);

      expect(ended.roomCondition[roomId]).toEqual({ status: "offline" });
      expect(ended.roomPower[otherRoom]).toBe(false);
      expect(ended.doorOpen[otherDoor]).toBe(false);

      const repaired = passGeneration(
        { ...ended, resources: { ...ended.resources, feedstock: 25 } },
        FULL_ARCHIVE,
        { ...choices(), refit: { roomId } },
        1012,
      );

      expect(repaired.ship.roomCondition[roomId].status).not.toBe("offline");
      expect(repaired.ship.resources.feedstock).toBe(5);

      const left = passGeneration(ended, FULL_ARCHIVE, choices(), 1012);

      expect(Object.values(left.ship.roomPower).every(Boolean)).toBe(true);
      expect(Object.values(left.ship.doorOpen).every(Boolean)).toBe(true);
      expect(left.ship.roomCondition[roomId]).toEqual({ status: "offline" });
      expect(startWatch(left.ship, 2011).rooms[roomId].powered).toBe(false);
    } finally {
      vi.restoreAllMocks();
    }
  });

  // Plays a watch from the ship as the scripted player does
  // (respondToIncidents) until End watch is offered, and ends it.
  function playedWatch(ship: Ship, seed: number): Watch {
    let watch = startWatch(ship, seed);

    // Each step must advance, so a watch that fails early (and stops changing)
    // fails here instead of looping forever.
    while (!canEndWatch(watch)) {
      const next = step(respondToIncidents(watch));

      expect(next.tick).toBe(watch.tick + 1);
      watch = next;
    }

    return watch;
  }

  // Seed 11's crew has one engineering journeyman: 0.5 of a refit a turn.
  function shipWithBays(crew: (crew: Person[]) => Person[] = (same) => same): Ship {
    const fresh = createShip(11);

    return {
      ...fresh,
      crew: crew(fresh.crew),
      resources: { ...fresh.resources, airReserve: 1_000, feedstock: 25 },
      bays: {
        "bay-1": { status: "built", module: "air-scrubber" },
        "bay-2": { status: "refitting", module: "school", progress: 0.5 },
        "bay-3": { status: "empty" },
      },
    };
  }

  test("with nobody to build, bays and feedstock pass from a watch through the turn into the next watch", () => {
    const ship = shipWithBays((crew) =>
      crew.map((member) => {
        if (member.skill?.kind === "engineering") {
          return { ...member, skill: null };
        }

        return member;
      }),
    );
    const outcome = passGeneration(
      endWatch(playedWatch(ship, 1011)),
      FULL_ARCHIVE,
      choices(),
      1012,
    );
    const next = startWatch(outcome.ship, 2011);
    const nextWithoutScrubber = startWatch(
      { ...outcome.ship, bays: { ...outcome.ship.bays, "bay-1": { status: "empty" } } },
      2011,
    );

    expect(outcome.capacity).toBe(0);
    expect(outcome.ship.bays).toEqual(ship.bays);
    expect(next.bays).toEqual(ship.bays);
    expect(next.resources.feedstock).toBe(25);

    // The scrubber still works: its first tick refills 0.03 the other watch lacks.
    const refilled =
      step(next).resources.airReserve - step(nextWithoutScrubber).resources.airReserve;

    expect(next.resources.airReserve).toBeLessThan(1_200);
    expect(refilled).toBeCloseTo(0.03, 9);
  });

  test("a refit under way builds over the turn without a new plan or a second charge", () => {
    const ship = shipWithBays();
    const ended = endWatch(playedWatch(ship, 1011));
    const outcome = passGeneration(ended, FULL_ARCHIVE, choices(), 1012);
    const next = startWatch(outcome.ship, 2011);

    expect(outcome.capacity).toBe(0.5);
    expect(outcome.refits).toEqual([
      { bayId: "bay-2", module: "school", progress: 1, work: 1, gained: 0.5 },
    ]);
    expect(outcome.ship.bays).toEqual({
      "bay-1": { status: "built", module: "air-scrubber" },
      "bay-2": { status: "awaiting-commission", module: "school" },
      "bay-3": { status: "empty" },
    });
    expect(ended.bays).toEqual(ship.bays);
    expect(next.bays).toEqual(outcome.ship.bays);
    expect(next.resources.feedstock).toBe(25);
  });

  test("a module switched off at End watch is switched back on by the turn", () => {
    const fresh = createShip(11);
    const ship: Ship = {
      ...fresh,
      bays: { ...fresh.bays, "bay-2": { status: "built", module: "air-scrubber" } },
    };
    const watch = playedWatch(ship, 1011);
    const ended = endWatch(issue(watch, { type: "toggleModulePower", bayId: "bay-2" }));
    const outcome = passGeneration(ended, FULL_ARCHIVE, choices(), 1012);
    const next = startWatch(outcome.ship, 2011);

    expect(ended.modulePower["bay-2"]).toBe(false);
    expect(outcome.ship.modulePower).toEqual({ "bay-1": true, "bay-2": true, "bay-3": true });
    expect(isModulePowered(next, "bay-2")).toBe(true);
  });

  test("a hydroponics bay switched off at End watch still gives life support places", () => {
    const fresh = createShip(11);
    const ship: Ship = {
      ...fresh,
      bays: { ...fresh.bays, "bay-2": { status: "built", module: "hydroponics-bay" } },
    };
    const watch = playedWatch(ship, 1011);
    const ended = endWatch(issue(watch, { type: "toggleModulePower", bayId: "bay-2" }));
    // The places beyond the rooms' 11 are the bay's.
    const wake = ended.cryo.sleepers
      .slice(0, 11 + 3 - ended.crew.length)
      .map((sleeper) => sleeper.id);
    const withoutBay: Ship = { ...ended, bays: fresh.bays };
    const outcome = passGeneration(ended, FULL_ARCHIVE, { ...choices(), wake }, 1012);

    expect(ended.modulePower["bay-2"]).toBe(false);
    expect(ended.crew.length + wake.length).toBe(14);
    expect(wake.length).toBeGreaterThan(3);
    expect(outcome.woken).toHaveLength(wake.length);
    expect(() => passGeneration(withoutBay, FULL_ARCHIVE, { ...choices(), wake }, 1012)).toThrow(
      "life support",
    );
  });
});

// docs/adr/0014 decision 8: a live step worked partway and left undone at End
// watch waits through the turn and comes back in the next watch from no work.
describe("a missed live step across a turn", () => {
  test("partial work on a record splice and a pod splice is dropped, the steps carried and reseeded at 0", ({
    onTestFinished,
  }) => {
    // About the live steps alone: no incident holds End watch.
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
    vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);

    const seed = 1;
    const base = createShip(seed);
    const crew = base.crew.map((member, index) => {
      if (index === 0) {
        return { ...member, skill: { kind: "engineering" as const, level: 0.3 } };
      }

      if (index === 1) {
        return { ...member, skill: { kind: "history" as const, level: 0.3 } };
      }

      return member;
    });
    const sleepers = base.cryo.sleepers.map((sleeper) => {
      if (sleeper.id === "sleeper-2") {
        return { ...sleeper, pod: "awaiting-splice" as const };
      }

      return sleeper;
    });
    // A comet watch: no breach holds End watch.
    const ship: Ship = {
      ...base,
      crew,
      cryo: { ...base.cryo, sleepers },
      expedition: "comet",
      systems: { ...base.systems, navigation: { status: "damaged" } },
      restoring: { record: "navigation", spliced: false },
    };
    let watch = startWatch(ship, seed);
    const splice = watch.tasks.find((task) => task.kind === "record-splice");
    const pod = watch.tasks.find((task) => task.kind === "pod-splice");

    if (splice === undefined || pod === undefined) {
      throw new Error("both splices are raised");
    }

    watch = issue(watch, { type: "sendCrew", taskId: splice.id, crewIds: ["crew-2"] });
    watch = issue(watch, { type: "sendCrew", taskId: pod.id, crewIds: ["crew-1"] });

    const workOf = (id: string) => watch.tasks.find((task) => task.id === id)?.work ?? 0;

    for (let tick = 0; tick < 3_000 && (workOf(splice.id) < 5 || workOf(pod.id) < 5); tick += 1) {
      watch = step(watch);
    }

    // Worked partway, then recalled: open, with work in, never done.
    expect(workOf(splice.id)).toBeGreaterThanOrEqual(5);
    expect(workOf(pod.id)).toBeGreaterThanOrEqual(5);
    watch = issue(watch, { type: "recallCrew", crewIds: ["crew-1", "crew-2"] });
    expect(watch.tasks.filter((task) => task.state === "open").map((task) => task.id)).toEqual([
      pod.id,
      splice.id,
    ]);
    expect(canEndWatch(watch)).toBe(true);

    const ended = endWatch(watch);

    expect(ended.restoring).toEqual({ record: "navigation", spliced: false });
    expect(ended.systems.navigation).toEqual({ status: "damaged" });

    // On turn seed 2 pod 2 holds: nothing to answer.
    const turnSeed = seed + 1;

    expect(failingPods(ended, turnSeed)).toEqual([]);

    const outcome = passGeneration(ended, FULL_ARCHIVE, choices(), turnSeed);

    expect(outcome.ship.restoring).toEqual({ record: "navigation", spliced: false });
    expect(outcome.ship.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2")?.pod).toBe(
      "awaiting-splice",
    );

    const next = startWatch(outcome.ship, seed + 2);

    expect(
      next.tasks
        .filter((task) => task.kind === "record-splice" || task.kind === "pod-splice")
        .map((task) => [task.kind, task.subject, task.state, task.work]),
    ).toEqual([
      ["pod-splice", "sleeper-2", "open", 0],
      ["record-splice", "navigation", "open", 0],
    ]);

    // On turn seed 4 pod 2 fails again. Repaired through Pass it costs
    // nothing and still awaits its splice: exactly one repair's fuel more is
    // left than for the same pod failing damaged.
    const failSeed = 4;
    const repair = { ...choices(), pods: { "sleeper-2": "repair" as const } };
    const damaged: Ship = {
      ...ended,
      cryo: {
        ...ended.cryo,
        sleepers: ended.cryo.sleepers.map((sleeper) => {
          if (sleeper.id === "sleeper-2") {
            return { ...sleeper, pod: "damaged" as const };
          }

          return sleeper;
        }),
      },
    };

    expect(failingPods(ended, failSeed)).toEqual(["sleeper-2"]);
    expect(failingPods(damaged, failSeed)).toEqual(["sleeper-2"]);

    const repeat = passGeneration(ended, FULL_ARCHIVE, repair, failSeed);
    const first = passGeneration(damaged, FULL_ARCHIVE, repair, failSeed);

    expect(repeat.pods.map((pod) => [pod.sleeper.id, pod.choice])).toEqual([
      ["sleeper-2", "repair"],
    ]);
    expect(repeat.ship.resources.fuel - first.ship.resources.fuel).toBeCloseTo(POD_REPAIR_FUEL, 9);
    expect(repeat.ship.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-2")?.pod).toBe(
      "awaiting-splice",
    );
    expect(
      startWatch(repeat.ship, seed + 2)
        .tasks.filter((task) => task.kind === "pod-splice")
        .map((task) => [task.subject, task.state, task.work]),
    ).toEqual([["sleeper-2", "open", 0]]);
  });
});

describe("a ship with no room left for an incident", () => {
  test("once breaches left to run out have taken every online side room, a watch starts without one", () => {
    // Nothing the ship's state seeds, so each watch's incident is its breach.
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
    vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);

    try {
      let ship = withSoundPods(afterTheRay(createShip(11), 11));
      const lost: string[] = [];

      for (let turn = 1; turn <= 3; turn += 1) {
        let watch = startWatch(ship, watchSeed(11, turn));
        const roomId = breachOf(watch).roomId;

        // Sealed once empty and never patched: the clock runs out.
        while (!canEndWatch(watch)) {
          const isEmpty = !watch.crew.some((member) => member.alive && member.roomId === roomId);

          if (breachStatus(watch) === "venting" && isEmpty) {
            for (const door of doorsOf(roomId)) {
              if (watch.doors[door.id].open) {
                watch = issue(watch, { type: "toggleDoor", doorId: door.id });
              }
            }
          }

          const next = step(watch);

          expect(next.tick).toBe(watch.tick + 1);
          watch = next;
        }

        expect(breachTask(watch).state).toBe("escalated");
        lost.push(roomId);
        ship = passGeneration(endWatch(watch), FULL_ARCHIVE, choices(), turnSeed(11, turn)).ship;
      }

      expect(lost.sort()).toEqual(
        SIDE_ROOM_IDS.filter((roomId) => !RAY.offline.some((offline) => offline === roomId)).sort(),
      );

      const waived = startWatch(ship, watchSeed(11, 4));

      expect(waived.breach).toBeNull();
      expect(waived.tasks.filter((task) => task.clock !== null)).toEqual([]);
      expect(canEndWatch(waived)).toBe(true);

      // With no room for a fallback, an incident the ship's state seeds still
      // comes through.
      vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([
        { kind: "sickness", roomId: "medbay", x: 12, y: 8, opensAt: 300, subject: "crew-1" },
      ]);

      const sick = startWatch(ship, watchSeed(11, 4));

      expect(sick.breach).toBeNull();
      expect(sick.tasks.filter((task) => task.clock !== null).map((task) => task.kind)).toEqual([
        "sickness",
      ]);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
