import { describe, expect, test } from "vitest";

import {
  afterTheRay,
  breachStatus,
  createShip,
  doorsOf,
  endWatch,
  issue,
  lifeSupportCapacity,
  startWatch,
  step,
  type Person,
  type RoomId,
  type Ship,
  type Skill,
} from "../sim";
import {
  FULL_ARCHIVE,
  keepCount,
  openingArchive,
  type Archive,
  type ArchiveRecordId,
} from "./archive";
import { crewTargetRefusal } from "./cryo";
import { evenCurriculum, type Curriculum } from "./curriculum";
import {
  buildCapacity,
  buildRefits,
  countEngineers,
  DRIVE_REPAIR,
  moduleRefusal,
  refitRefusal,
  REPAIR,
} from "./refit";
import { describeProgress } from "./refit-panel";
import { breachOf, withLiveStepsDone, withSoundPods } from "../sim/testing";
import { passGeneration, type TurnChoices } from "./turn";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function person(id: number, skill: Skill | null = null): Person {
  return { id: `crew-${id}`, name: `P${id}`, age: 20, skill, origin: "shipborn", integrated: true };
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
      { bayId: "bay-2", module: "air-scrubber", progress: 0.5, work: 1, gained: 0.5 },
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
    // Built over the years, not yet commissioned: still the one school.
    const waiting = ship({
      bays: { "bay-1": { status: "awaiting-commission", module: "school" } },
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
      {
        ship: waiting,
        plan: { bayId: "bay-2", module: "school" },
        reason: "awaits commissioning",
      },
      {
        ship: waiting,
        plan: { bayId: "bay-1", module: "air-scrubber" },
        reason: "bay-1 isn't empty",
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
  test("two journeymen finish a refit in the turn it is planned; it awaits commissioning", () => {
    const outcome = passGeneration(
      ship({ crew: [engineer(1, 0.6), engineer(2, 0.7)] }),
      FULL_ARCHIVE,
      choices({ bayId: "bay-1", module: "hydroponics-bay" }),
      1,
    );

    expect(outcome.ship.bays["bay-1"]).toEqual({
      status: "awaiting-commission",
      module: "hydroponics-bay",
    });
    expect(outcome.refits).toEqual([
      { bayId: "bay-1", module: "hydroponics-bay", progress: 1, work: 1, gained: 1 },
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
    expect(first.refits).toEqual([
      { bayId: "bay-1", module: "school", progress: 0, work: 1, gained: 0 },
    ]);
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
    expect(second.refits).toEqual([
      { bayId: "bay-1", module: "school", progress: 0.5, work: 1, gained: 0 },
    ]);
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
      { bayId: "bay-1", module: "school", progress: 0.5, work: 1, gained: 0.5 },
      { bayId: "bay-2", module: "air-scrubber", progress: 1, work: 1, gained: 0.25 },
      { bayId: "bay-3", module: "archive-vault", progress: 0, work: 1, gained: 0 },
    ]);
    expect(queued.bays["bay-2"]).toEqual({ status: "awaiting-commission", module: "air-scrubber" });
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
      "bay-1": { status: "awaiting-commission", module: "school" },
      "bay-2": { status: "awaiting-commission", module: "air-scrubber" },
      "bay-3": { status: "awaiting-commission", module: "archive-vault" },
    });
  });

  test("a job awaiting commissioning takes none of the capacity and is no refit", () => {
    const bays: Ship["bays"] = {
      "bay-1": { status: "awaiting-commission", module: "school" },
      "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.5 },
      "bay-3": { status: "empty" },
    };
    const waiting: Ship = {
      ...ship({ bays }),
      roomCondition: { ...createShip(1).roomCondition, medbay: { status: "awaiting-commission" } },
      systems: { drive: { status: "awaiting-commission" }, navigation: { status: "working" } },
    };
    const built = buildRefits(waiting, null, 0.25);

    expect(built.refits).toEqual([
      { bayId: "bay-2", module: "air-scrubber", progress: 0.75, work: 1, gained: 0.25 },
    ]);
    expect(built.bays["bay-1"]).toEqual({ status: "awaiting-commission", module: "school" });
    expect(built.roomCondition.medbay).toEqual({ status: "awaiting-commission" });
    expect(built.systems.drive).toEqual({ status: "awaiting-commission" });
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
      { bayId: "bay-1", module: "school", progress: 0, work: 1, gained: 0 },
      { bayId: "bay-2", module: "air-scrubber", progress: 1, work: 1, gained: 0.5 },
    ]);
  });
});

// The rooms the ray leaves offline, on the test ship.
function afterRay(
  base: Ship,
  rooms: readonly RoomId[] = ["hydroponics", "medbay", "archive"],
): Ship {
  const roomCondition = { ...base.roomCondition };

  for (const roomId of rooms) {
    roomCondition[roomId] = { status: "offline" };
  }

  return { ...base, roomCondition };
}

describe("room repairs", () => {
  test("20 feedstock and half a module's work", () => {
    expect(REPAIR).toEqual({ feedstockCost: 20, work: 0.5 });
  });

  test("only an offline room, with 20 feedstock; full bays don't matter", () => {
    const full: Partial<Ship["bays"]> = {
      "bay-1": { status: "built", module: "school" },
      "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.25 },
      "bay-3": { status: "built", module: "archive-vault" },
    };
    const damaged = afterRay(ship({ feedstock: 20, bays: full }));
    const repairing: Ship = {
      ...damaged,
      roomCondition: { ...damaged.roomCondition, medbay: { status: "repairing", progress: 0 } },
    };

    expect(refitRefusal(damaged, { roomId: "medbay" })).toBeNull();
    expect(refitRefusal(damaged, { roomId: "galley" })).toBe("the galley isn't offline");
    expect(refitRefusal(repairing, { roomId: "medbay" })).toBe("the medbay isn't offline");
    expect(refitRefusal(afterRay(ship({ feedstock: 19 })), { roomId: "medbay" })).toBe(
      "needs 20 feedstock",
    );
    expect(() =>
      passGeneration(
        afterRay(ship({ feedstock: 19 })),
        FULL_ARCHIVE,
        choices({ roomId: "medbay" }),
        1,
      ),
    ).toThrow("can't repair the medbay: needs 20 feedstock");
  });

  test("one journeyman repairs a room in the turn it is planned, charged once; it is online once commissioned", () => {
    const damaged = afterRay(ship({ feedstock: 40 }));
    const outcome = passGeneration(damaged, FULL_ARCHIVE, choices({ roomId: "medbay" }), 1);

    expect(outcome.capacity).toBe(0.5);
    expect(outcome.refits).toEqual([{ roomId: "medbay", progress: 0.5, work: 0.5, gained: 0.5 }]);
    expect(outcome.ship.resources.feedstock).toBe(20);
    expect(outcome.ship.roomCondition.medbay).toEqual({ status: "awaiting-commission" });
    expect(outcome.ship.roomCondition.hydroponics).toEqual({ status: "offline" });
    expect(refitRefusal(outcome.ship, { roomId: "medbay" })).toBe(
      "the medbay awaits commissioning",
    );

    const watch = startWatch(outcome.ship, 7);

    expect(watch.rooms.medbay.powered).toBe(false);
    expect(watch.rooms.hydroponics.powered).toBe(false);
    expect(startWatch(withLiveStepsDone(outcome.ship), 7).rooms.medbay.powered).toBe(true);

    // Handed over switched on, as End watch does, even if the turn's switch
    // were off.
    const switchedOff = {
      ...outcome.ship,
      roomPower: { ...outcome.ship.roomPower, medbay: false },
    };

    expect(withLiveStepsDone(switchedOff).roomPower.medbay).toBe(true);

    const next = passGeneration(outcome.ship, FULL_ARCHIVE, choices(null), 2);

    expect(next.ship.resources.feedstock).toBe(20);
    expect(next.refits).toEqual([]);
  });

  test("the repaired room's places count once commissioned, not in the turn it is repaired", () => {
    const damaged = afterRay(ship({ feedstock: 40 }));
    const plan = choices({ roomId: "medbay" });

    expect(lifeSupportCapacity(damaged)).toBe(7);
    expect(() => passGeneration(damaged, FULL_ARCHIVE, { ...plan, crewTarget: 8 }, 1)).toThrow(
      "from 0 to 7",
    );

    const outcome = passGeneration(damaged, FULL_ARCHIVE, { ...plan, crewTarget: 7 }, 1);

    expect(outcome.ship.roomCondition.medbay).toEqual({ status: "awaiting-commission" });
    expect(lifeSupportCapacity(outcome.ship)).toBe(7);
    expect(crewTargetRefusal(outcome.ship, 8)).not.toBeNull();

    const commissioned = withLiveStepsDone(outcome.ship);

    expect(commissioned.roomCondition.medbay).toEqual({ status: "online" });
    expect(lifeSupportCapacity(commissioned)).toBe(9);
    expect(crewTargetRefusal(commissioned, 8)).toBeNull();
    expect(() =>
      passGeneration(
        commissioned,
        outcome.archive,
        {
          ...choices(null, outcome.archive.slice(0, keepCount(outcome.archive, outcome.ship.bays))),
          crewTarget: 8,
        },
        2,
      ),
    ).not.toThrow();
  });

  test("a fresh repair ties a half-built module and goes first; a module with less left beats it", () => {
    const halfBuilt = afterRay(
      ship({ bays: { "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.5 } } }),
    );
    const tie = buildRefits(halfBuilt, { roomId: "medbay" }, 0.5);

    expect(tie.refits).toEqual([
      { roomId: "medbay", progress: 0.5, work: 0.5, gained: 0.5 },
      { bayId: "bay-2", module: "air-scrubber", progress: 0.5, work: 1, gained: 0 },
    ]);
    expect(tie.roomCondition.medbay).toEqual({ status: "awaiting-commission" });
    expect(describeProgress(tie.refits[0]!, 0.5)).toBe(
      "The crew repaired the medbay: once commissioned in the next watch, +2 life support places.",
    );
    // On the turn that reaches the star no watch follows to commission it.
    expect(describeProgress(tie.refits[0]!, 0.5, true)).toBe(
      "The crew repaired the medbay: it reaches the star awaiting commissioning.",
    );

    const nearlyBuilt = afterRay(
      ship({ bays: { "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.75 } } }),
    );
    const behind = buildRefits(nearlyBuilt, { roomId: "medbay" }, 0.5);

    expect(behind.refits).toEqual([
      { roomId: "medbay", progress: 0.25, work: 0.5, gained: 0.25 },
      { bayId: "bay-2", module: "air-scrubber", progress: 1, work: 1, gained: 0.25 },
    ]);
    expect(behind.roomCondition.medbay).toEqual({ status: "repairing", progress: 0.25 });
    expect(describeProgress(behind.refits[0]!, 0.5)).toBe("The repair of the medbay is half done.");
  });

  test("a paid repair with no engineer waits, then resumes once the engineering sleeper wakes", () => {
    const opening = withSoundPods(afterTheRay(createShip(1), 1));
    const engineer = opening.cryo.sleepers.find((sleeper) => sleeper.skill.kind === "engineering");

    if (engineer === undefined) {
      throw new Error("the bank always holds an engineer");
    }

    const noEngineers: Ship = {
      ...opening,
      crew: opening.crew.map((member) => ({ ...member, skill: null })),
    };
    const archive = openingArchive(opening);
    // No births, so the next turn has a place for the sleeper.
    const stalled = passGeneration(
      noEngineers,
      archive,
      {
        ...choices({ roomId: "hydroponics" }, archive.slice(0, keepCount(archive, opening.bays))),
        crewTarget: 0,
      },
      1,
    );

    expect(stalled.capacity).toBe(0);
    expect(stalled.ship.resources.feedstock).toBe(opening.resources.feedstock - 20);
    expect(stalled.ship.roomCondition.hydroponics).toEqual({ status: "repairing", progress: 0 });
    expect(describeProgress(stalled.refits[0]!, 0)).toBe(
      "The repair of hydroponics stalled: there were no engineers aboard when the turn began.",
    );
    expect(startWatch(stalled.ship, 7).rooms.hydroponics.powered).toBe(false);

    const held = stalled.archive;
    const resumed = passGeneration(
      stalled.ship,
      held,
      { ...choices(null, held.slice(0, keepCount(held, stalled.ship.bays))), wake: [engineer.id] },
      2,
    );

    // The bank's engineer is a journeyman: half a module's work, the whole repair.
    expect(resumed.capacity).toBe(0.5);
    expect(resumed.refits).toEqual([
      { roomId: "hydroponics", progress: 0.5, work: 0.5, gained: 0.5 },
    ]);
    expect(resumed.ship.roomCondition.hydroponics).toEqual({ status: "awaiting-commission" });
    expect(resumed.ship.resources.feedstock).toBe(stalled.ship.resources.feedstock);
  });
});

describe("the drive's repair", () => {
  // Navigation restored, the drive still damaged, as on the turn after the
  // nav record comes back.
  function navigating(changes: Parameters<typeof ship>[0] = {}): Ship {
    const base = ship(changes);

    return {
      ...base,
      systems: { drive: { status: "damaged" }, navigation: { status: "working" } },
    };
  }

  test("20 feedstock and half a module's work", () => {
    expect(DRIVE_REPAIR).toEqual({ feedstockCost: 20, work: 0.5 });
  });

  test("only a damaged drive, once navigation works, with 20 feedstock", () => {
    const blind: Ship = {
      ...ship(),
      systems: { drive: { status: "damaged" }, navigation: { status: "damaged" } },
    };
    const repairing: Ship = {
      ...navigating(),
      systems: {
        drive: { status: "repairing", progress: 0.25 },
        navigation: { status: "working" },
      },
    };

    expect(refitRefusal(blind, { system: "drive" })).toBe("needs navigation");
    expect(refitRefusal(repairing, { system: "drive" })).toBe("already under way");
    expect(refitRefusal(ship(), { system: "drive" })).toBe("the drive works");
    expect(refitRefusal(navigating({ feedstock: 19 }), { system: "drive" })).toBe(
      "needs 20 feedstock",
    );
    expect(refitRefusal(navigating({ feedstock: 20 }), { system: "drive" })).toBeNull();
    // @ts-expect-error navigation comes back through the archive, not as a job
    expect(refitRefusal(navigating(), { system: "navigation" })).toBe(
      "navigation isn't repaired as a job",
    );
    expect(() =>
      // @ts-expect-error not a job
      passGeneration(navigating(), FULL_ARCHIVE, choices({ system: "navigation" }), 1),
    ).toThrow("navigation isn't repaired as a job");
  });

  test("one journeyman repairs it in the turn it is planned; it works once commissioned", () => {
    const planned = navigating({ fuel: 10_000 });

    expect(() =>
      passGeneration(planned, FULL_ARCHIVE, { ...choices({ system: "drive" }), burn: "push" }, 1),
    ).toThrow("can't push: the drive is damaged");

    const outcome = passGeneration(planned, FULL_ARCHIVE, choices({ system: "drive" }), 1);
    const held = outcome.archive;
    const pushNext = {
      ...choices(null, held.slice(0, keepCount(held, outcome.ship.bays))),
      burn: "push",
    } as const;

    expect(refitRefusal(outcome.ship, { system: "drive" })).toBe("the drive awaits commissioning");
    expect(() => passGeneration(outcome.ship, held, pushNext, 2)).toThrow("can't push");

    const next = passGeneration(withLiveStepsDone(outcome.ship), held, pushNext, 2);

    expect(next.burn).toBe("push");
    expect(next.travelled).toBe(10);

    expect(outcome.refits).toEqual([{ system: "drive", progress: 0.5, work: 0.5, gained: 0.5 }]);
    expect(outcome.ship.systems.drive).toEqual({ status: "awaiting-commission" });
    expect(outcome.ship.resources.feedstock).toBe(180);
    expect(describeProgress(outcome.refits[0]!, outcome.capacity)).toBe(
      "The crew repaired the drive: once commissioned in the next watch, it can cruise or push.",
    );
  });

  test("the nav record's restore can't bring the drive's repair into its own turn; the turn after its splice can", () => {
    const blind: Ship = {
      ...ship({ fuel: 10_000 }),
      systems: { drive: { status: "damaged" }, navigation: { status: "damaged" } },
    };
    const sameTurn = { ...choices({ system: "drive" }), restore: "navigation" } as const;

    expect(() => passGeneration(blind, FULL_ARCHIVE, sameTurn, 1)).toThrow(
      "can't repair the drive: needs navigation",
    );

    const restored = passGeneration(blind, FULL_ARCHIVE, { ...sameTurn, refit: null }, 1);

    expect(restored.ship.systems.navigation).toEqual({ status: "damaged" });
    expect(restored.ship.restoring).toEqual({ record: "navigation", spliced: false });

    const spliced = withLiveStepsDone(restored.ship);
    const held = restored.archive;
    const next = passGeneration(
      spliced,
      held,
      choices({ system: "drive" }, held.slice(0, keepCount(held, spliced.bays))),
      2,
    );

    expect(spliced.restoring).toBeNull();
    expect(next.ship.systems).toEqual({
      drive: { status: "awaiting-commission" },
      navigation: { status: "working" },
    });
    expect(next.driveFuel).toBe(0);
  });

  test("an apprentice engineer takes two turns; the repair crosses a watch and is charged once", () => {
    const slow = navigating({ crew: [engineer(1, 0.3), person(2), person(3)] });
    const first = passGeneration(
      slow,
      FULL_ARCHIVE,
      { ...choices({ system: "drive" }), crewTarget: 0 },
      1,
    );

    expect(first.capacity).toBe(0.25);
    expect(first.ship.systems.drive).toEqual({ status: "repairing", progress: 0.25 });
    expect(describeProgress(first.refits[0]!, first.capacity)).toBe(
      "The drive's repair is half done.",
    );

    let watch = startWatch(first.ship, 7);

    while (breachStatus(watch) === "pending") {
      watch = step(watch);
    }

    for (const door of doorsOf(breachOf(watch).roomId)) {
      watch = issue(watch, { type: "toggleDoor", doorId: door.id });
    }

    const watched = endWatch(watch);

    expect(watched.systems.drive).toEqual({ status: "repairing", progress: 0.25 });

    const held = first.archive;
    const second = passGeneration(
      watched,
      held,
      { ...choices(null, held.slice(0, keepCount(held, watched.bays))), crewTarget: 0 },
      2,
    );

    expect(second.ship.systems.drive).toEqual({ status: "awaiting-commission" });
    expect(second.ship.resources.feedstock).toBe(first.ship.resources.feedstock);
  });

  test("with nobody who knows engineering it stalls and carries over", () => {
    const outcome = passGeneration(
      navigating({ crew: [person(1), person(2), person(3)] }),
      FULL_ARCHIVE,
      { ...choices({ system: "drive" }), crewTarget: 0 },
      1,
    );

    expect(outcome.ship.systems.drive).toEqual({ status: "repairing", progress: 0 });
    expect(describeProgress(outcome.refits[0]!, 0)).toBe(
      "The drive's repair stalled: there were no engineers aboard when the turn began.",
    );
  });

  test("ties go rooms first, then the drive, then bays; least work left first", () => {
    const tied = (capacity: number, schoolProgress: number) =>
      buildRefits(
        {
          ...navigating({
            bays: { "bay-1": { status: "refitting", module: "school", progress: schoolProgress } },
          }),
          systems: {
            drive: { status: "repairing", progress: 0 },
            navigation: { status: "working" },
          },
          roomCondition: {
            ...createShip(1).roomCondition,
            medbay: { status: "repairing", progress: 0 },
          },
        },
        null,
        capacity,
      ).refits;

    // All three have half a module's work left: the room, then the drive.
    expect(tied(0.75, 0.5)).toEqual([
      { roomId: "medbay", progress: 0.5, work: 0.5, gained: 0.5 },
      { system: "drive", progress: 0.25, work: 0.5, gained: 0.25 },
      { bayId: "bay-1", module: "school", progress: 0.5, work: 1, gained: 0 },
    ]);
    // A school with a quarter left goes first, whatever the order.
    expect(tied(0.75, 0.75)).toEqual([
      { roomId: "medbay", progress: 0.5, work: 0.5, gained: 0.5 },
      { system: "drive", progress: 0, work: 0.5, gained: 0 },
      { bayId: "bay-1", module: "school", progress: 1, work: 1, gained: 0.25 },
    ]);
  });

  test("the report lists rooms, the drive, then bays", () => {
    const busy: Ship = {
      ...navigating({
        bays: { "bay-1": { status: "refitting", module: "school", progress: 0.5 } },
      }),
      systems: { drive: { status: "repairing", progress: 0 }, navigation: { status: "working" } },
      roomCondition: {
        ...createShip(1).roomCondition,
        medbay: { status: "repairing", progress: 0 },
      },
    };
    const built = buildRefits(busy, null, 0.5);

    expect(built.refits).toEqual([
      { roomId: "medbay", progress: 0.5, work: 0.5, gained: 0.5 },
      { system: "drive", progress: 0, work: 0.5, gained: 0 },
      { bayId: "bay-1", module: "school", progress: 0.5, work: 1, gained: 0 },
    ]);
  });
});

describe("the school", () => {
  // Medicine taught from its manual alone: no medicine journeyman aboard. The
  // two engineering journeymen finish a school started at 0.5 within the turn.
  // No fuel: the school needs none.
  const crew = [person(1), person(2), person(3), engineer(4, 0.6), engineer(5, 0.6)];

  function apprenticeLevels(
    bays: Partial<Ship["bays"]>,
    seed: number,
    school: Ship["bays"]["bay-1"] = { status: "built", module: "school" },
  ): number[] {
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

    expect(outcome.ship.bays["bay-1"]).toEqual(school);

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

  test("still being built or awaiting commissioning, it doesn't help this turn's apprentices", () => {
    const finishing = {
      "bay-1": { status: "refitting", module: "school", progress: 0.5 },
    } as const;
    const waiting = { status: "awaiting-commission", module: "school" } as const;

    for (let seed = 1; seed <= 20; seed += 1) {
      const levels = [
        ...apprenticeLevels(finishing, seed, waiting),
        ...apprenticeLevels({ "bay-1": waiting }, seed, waiting),
      ];

      for (const level of levels) {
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

  test("the turn requires the vault's count; a vault finishing this turn, or awaiting commissioning, doesn't count yet", () => {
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
    expect(outcome.ship.bays["bay-3"]).toEqual({
      status: "awaiting-commission",
      module: "archive-vault",
    });
    expect(keepCount(FULL_ARCHIVE, outcome.ship.bays)).toBe(3);
    expect(keepCount(FULL_ARCHIVE, withLiveStepsDone(outcome.ship).bays)).toBe(4);
  });
});
