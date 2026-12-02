import { describe, expect, test } from "vitest";

import { createShip, type Person, type Ship, type Skill } from "../sim";
import { FULL_ARCHIVE, keepCount, type Archive, type ArchiveRecordId } from "./archive";
import { evenCurriculum, type Curriculum } from "./curriculum";
import { buildCapacity, buildRefits, countEngineers, moduleRefusal, refitRefusal } from "./refit";
import { passGeneration, type TurnChoices } from "./turn";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function person(id: number, skill: Skill | null = null): Person {
  return { id: `crew-${id}`, name: `P${id}`, age: 20, skill };
}

function engineer(id: number, level: number): Person {
  return person(id, { kind: "engineering", level });
}

function ship({
  crew = [engineer(1, 0.6)],
  feedstock = 200,
  fuel = createShip(1).resources.fuel,
  bays = {},
}: {
  crew?: Person[];
  feedstock?: number;
  fuel?: number;
  bays?: Partial<Ship["bays"]>;
} = {}): Ship {
  const fresh = createShip(1);

  return {
    ...fresh,
    crew,
    nextCrewNumber: 100,
    resources: { ...fresh.resources, feedstock, fuel },
    bays: { ...fresh.bays, ...bays },
  };
}

function choices(refit: TurnChoices["refit"], kept: ArchiveRecordId[] = KEEP_THREE): TurnChoices {
  return { curriculum: evenCurriculum(), kept, refit };
}

function medicineOnly(): Curriculum {
  return { engineering: 0, medicine: 10, agriculture: 0, history: 0, doctrine: 0 };
}

describe("build capacity", () => {
  test("counts every engineer: a journeyman builds half a refit a turn, anyone else a quarter", () => {
    const crew = [
      engineer(1, 0.5),
      engineer(2, 0.9),
      engineer(3, 0.49),
      engineer(4, 0.15),
      person(5, { kind: "medicine", level: 0.9 }),
      person(6),
    ];

    expect(countEngineers(crew)).toEqual({ journeymen: 2, others: 2 });
    expect(buildCapacity(crew)).toBe(1.5);
    expect(buildCapacity([person(1), person(2, { kind: "history", level: 0.8 })])).toBe(0);
  });
});

describe("planning a refit", () => {
  test("charges its feedstock once, when the turn passes; exact stock is enough", () => {
    const outcome = passGeneration(
      ship({ feedstock: 40 }),
      FULL_ARCHIVE,
      choices({ bayId: "bay-2", module: "air-scrubber" }),
      1,
    );

    expect(outcome.ship.resources.feedstock).toBe(0);
    expect(outcome.ship.bays["bay-2"]).toEqual({
      status: "refitting",
      module: "air-scrubber",
      progress: 0.5,
    });
    expect(outcome.refits).toEqual([
      { bayId: "bay-2", module: "air-scrubber", progress: 0.5, gained: 0.5 },
    ]);
    expect(outcome.capacity).toBe(0.5);

    const carried = passGeneration(
      outcome.ship,
      outcome.archive,
      choices(null, ["manual:engineering", "manual:medicine"]),
      2,
    );

    expect(carried.ship.resources.feedstock).toBe(0);
  });

  test("refuses a plan the rules don't allow, and leaves the ship as it was", () => {
    const occupied = ship({
      bays: {
        "bay-1": { status: "built", module: "school" },
        "bay-3": { status: "refitting", module: "archive-vault", progress: 0.25 },
      },
    });
    const cases = [
      {
        ship: ship({ feedstock: 39 }),
        plan: { bayId: "bay-1", module: "air-scrubber" },
        reason: "needs 40 feedstock",
      },
      {
        ship: occupied,
        plan: { bayId: "bay-1", module: "air-scrubber" },
        reason: "bay-1 isn't empty",
      },
      {
        ship: occupied,
        plan: { bayId: "bay-3", module: "air-scrubber" },
        reason: "bay-3 isn't empty",
      },
      { ship: occupied, plan: { bayId: "bay-2", module: "school" }, reason: "already built" },
      {
        ship: occupied,
        plan: { bayId: "bay-2", module: "archive-vault" },
        reason: "already under way",
      },
    ] as const;

    for (const { ship: refused, plan, reason } of cases) {
      const before = structuredClone(refused);

      expect(refitRefusal(refused, plan)).toBe(reason);
      expect(() => passGeneration(refused, FULL_ARCHIVE, choices(plan), 1)).toThrow(reason);
      expect(refused).toEqual(before);
    }

    expect(moduleRefusal(occupied, "air-scrubber")).toBeNull();
    expect(refitRefusal(occupied, { bayId: "bay-2", module: "air-scrubber" })).toBeNull();
  });

  test("with no refit planned and none under way, bays and feedstock are unchanged", () => {
    const start = ship();

    for (const refit of [undefined, null]) {
      const outcome = passGeneration(start, FULL_ARCHIVE, choices(refit), 1);

      expect(outcome.ship.bays).toEqual(start.bays);
      expect(outcome.ship.resources.feedstock).toBe(200);
      expect(outcome.refits).toEqual([]);
    }
  });
});

describe("building over the turn", () => {
  test("two journeymen finish a refit in the turn it is planned", () => {
    const outcome = passGeneration(
      ship({ crew: [engineer(1, 0.6), engineer(2, 0.7)] }),
      FULL_ARCHIVE,
      choices({ bayId: "bay-1", module: "hydroponics-bay" }),
      1,
    );

    expect(outcome.ship.bays["bay-1"]).toEqual({ status: "built", module: "hydroponics-bay" });
    expect(outcome.refits).toEqual([
      { bayId: "bay-1", module: "hydroponics-bay", progress: 1, gained: 1 },
    ]);
  });

  test("with nobody who knows engineering a refit stalls and carries over, charged once", () => {
    const start = ship({ crew: [person(1), person(2, { kind: "medicine", level: 0.8 })] });
    const first = passGeneration(
      start,
      FULL_ARCHIVE,
      choices({ bayId: "bay-1", module: "school" }),
      1,
    );

    expect(first.capacity).toBe(0);
    expect(first.refits).toEqual([{ bayId: "bay-1", module: "school", progress: 0, gained: 0 }]);
    expect(first.ship.resources.feedstock).toBe(140);

    const stalled = { ...first.ship, crew: start.crew };
    const second = passGeneration(stalled, FULL_ARCHIVE, choices(null), 2);

    expect(second.ship.bays["bay-1"]).toEqual({
      status: "refitting",
      module: "school",
      progress: 0,
    });
    expect(second.ship.resources.feedstock).toBe(140);
  });

  test("an engineer who dies in the skip still builds that turn, not the next", () => {
    // Seed 2: the 80-year-old journeyman dies; no hours go to engineering, so
    // no apprentice replaces them.
    const start = ship({ crew: [{ ...engineer(1, 0.6), age: 80 }, person(2), person(3)] });
    const noEngineering = {
      ...choices({ bayId: "bay-1", module: "school" }),
      curriculum: medicineOnly(),
    };
    const first = passGeneration(start, FULL_ARCHIVE, noEngineering, 2);

    expect(first.died.map((death) => death.person.id)).toEqual(["crew-1"]);
    expect(first.capacity).toBe(0.5);
    expect(first.ship.bays["bay-1"]).toEqual({
      status: "refitting",
      module: "school",
      progress: 0.5,
    });
    expect(countEngineers(first.ship.crew)).toEqual({ journeymen: 0, others: 0 });

    const second = passGeneration(
      first.ship,
      first.archive,
      { ...choices(null, ["manual:engineering", "manual:medicine"]), curriculum: medicineOnly() },
      3,
    );

    expect(second.capacity).toBe(0);
    expect(second.refits).toEqual([{ bayId: "bay-1", module: "school", progress: 0.5, gained: 0 }]);
  });

  test("the refit nearest done gets the work first; equal progress goes in bay order", () => {
    const bays: Ship["bays"] = {
      "bay-1": { status: "empty" },
      "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.75 },
      "bay-3": { status: "refitting", module: "archive-vault", progress: 0 },
    };
    const queued = buildRefits(ship({ bays }), { bayId: "bay-1", module: "school" }, 0.75);

    // 0.25 finishes the scrubber; the new school in bay 1 beats the vault at 0.
    expect(queued.refits).toEqual([
      { bayId: "bay-1", module: "school", progress: 0.5, gained: 0.5 },
      { bayId: "bay-2", module: "air-scrubber", progress: 1, gained: 0.25 },
      { bayId: "bay-3", module: "archive-vault", progress: 0, gained: 0 },
    ]);
    expect(queued.bays["bay-2"]).toEqual({ status: "built", module: "air-scrubber" });
    expect(queued.feedstock).toBe(140);
  });

  test("mixed rates add up to exactly 1 over several turns", () => {
    let bays = ship().bays;
    const plans = [
      { bayId: "bay-2", module: "air-scrubber" },
      { bayId: "bay-3", module: "archive-vault" },
      { bayId: "bay-1", module: "school" },
      null,
      null,
    ] as const;
    const capacities = [0.75, 0, 0.75, 1.25, 0.25];

    for (const [turn, plan] of plans.entries()) {
      const capacity = capacities[turn] ?? 0;
      const built = buildRefits(ship({ bays }), plan, capacity);

      for (const refit of built.refits) {
        expect(Number.isInteger(refit.progress * 4)).toBe(true);
      }

      bays = built.bays;
    }

    expect(bays).toEqual({
      "bay-1": { status: "built", module: "school" },
      "bay-2": { status: "built", module: "air-scrubber" },
      "bay-3": { status: "built", module: "archive-vault" },
    });
  });

  test("a refit planned behind another waits when the other takes the whole capacity", () => {
    const outcome = passGeneration(
      ship({ bays: { "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.5 } } }),
      FULL_ARCHIVE,
      choices({ bayId: "bay-1", module: "school" }),
      1,
    );

    expect(outcome.capacity).toBe(0.5);
    expect(outcome.refits).toEqual([
      { bayId: "bay-1", module: "school", progress: 0, gained: 0 },
      { bayId: "bay-2", module: "air-scrubber", progress: 1, gained: 0.5 },
    ]);
  });
});

describe("the school", () => {
  // Medicine taught from its manual alone: no medicine journeyman aboard. The
  // two engineering journeymen finish a school started at 0.5 within the turn.
  // No fuel: the school needs none.
  const crew = [person(1), person(2), person(3), engineer(4, 0.6), engineer(5, 0.6)];

  function apprenticeLevels(bays: Partial<Ship["bays"]>, seed: number): number[] {
    const outcome = passGeneration(
      ship({ crew, bays, fuel: 0 }),
      FULL_ARCHIVE,
      {
        curriculum: medicineOnly(),
        kept: KEEP_THREE,
      },
      seed,
    );
    const levels: number[] = [];

    expect(outcome.ship.bays["bay-1"]).toEqual({ status: "built", module: "school" });

    for (const born of outcome.born) {
      expect(born.skill?.kind).toBe("medicine");
      levels.push(born.skill?.level ?? 0);
    }

    expect(levels.length).toBeGreaterThan(0);

    return levels;
  }

  test("built at the turn's start, it lifts manual-only apprentices to 0.35–0.63", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      for (const level of apprenticeLevels(
        { "bay-1": { status: "built", module: "school" } },
        seed,
      )) {
        expect(level).toBeGreaterThanOrEqual(0.35);
        expect(level).toBeLessThanOrEqual(0.63);
      }
    }
  });

  test("it leaves apprentices taught by a journeyman as they would be without it", () => {
    const taught = [person(1), person(2), person(3), person(4, { kind: "medicine", level: 0.8 })];

    for (let seed = 1; seed <= 20; seed += 1) {
      const levels = [{}, { "bay-1": { status: "built", module: "school" } } as const].map(
        (bays) => {
          const outcome = passGeneration(
            ship({ crew: taught, bays }),
            FULL_ARCHIVE,
            { curriculum: medicineOnly(), kept: KEEP_THREE },
            seed,
          );

          return outcome.born.map((born) => born.skill?.level);
        },
      );

      expect(levels[0]?.length).toBeGreaterThan(0);
      expect(levels[1]).toEqual(levels[0]);

      for (const level of levels[1] ?? []) {
        expect(level).toBeGreaterThanOrEqual(0.5);
      }
    }
  });

  test("still being built, it doesn't help this turn's apprentices even if it finishes", () => {
    const finishing = {
      "bay-1": { status: "refitting", module: "school", progress: 0.5 },
    } as const;

    for (let seed = 1; seed <= 20; seed += 1) {
      for (const level of apprenticeLevels(finishing, seed)) {
        expect(level).toBeLessThanOrEqual(0.27);
      }
    }
  });
});

describe("the archive vault", () => {
  const vault = { "bay-3": { status: "built", module: "archive-vault" } } as const;
  // No fuel: the vault needs none.

  test("built, it keeps one more record a turn, never more than the archive holds", () => {
    const bays = ship({ bays: vault }).bays;
    const counts = [6, 4, 3, 2, 1, 0].map((size) => keepCount(FULL_ARCHIVE.slice(0, size), bays));

    expect(counts).toEqual([4, 3, 3, 2, 1, 0]);
  });

  test("the turn requires the vault's count, and a vault finishing this turn doesn't count yet", () => {
    const four: ArchiveRecordId[] = [...KEEP_THREE, "manual:history"];
    const built = ship({ bays: vault, fuel: 0 });
    const finishing = ship({
      crew: [engineer(1, 0.6), engineer(2, 0.6)],
      fuel: 0,
      bays: { "bay-3": { status: "refitting", module: "archive-vault", progress: 0.5 } },
    });
    const archive: Archive = FULL_ARCHIVE;

    expect(passGeneration(built, archive, choices(null, four), 1).archive).toHaveLength(4);
    expect(() => passGeneration(built, archive, choices(null), 1)).toThrow("keep 4");

    const outcome = passGeneration(finishing, archive, choices(null), 1);

    expect(outcome.archive).toHaveLength(3);
    expect(outcome.ship.bays["bay-3"]).toEqual({ status: "built", module: "archive-vault" });
    expect(keepCount(outcome.archive, outcome.ship.bays)).toBe(3);
  });
});
