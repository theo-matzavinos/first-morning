import { describe, expect, test } from "vitest";

import {
  BRAKING_RESERVE,
  createShip,
  decelerationCheck,
  EXPEDITION_FUEL_COST,
  type Bay,
  type BayId,
  type Ship,
  type TargetKind,
} from "../sim";
import { FULL_ARCHIVE, type ArchiveRecordId } from "./archive";
import { evenCurriculum } from "./curriculum";
import { expeditionOffers } from "./expedition";
import { describeLeft } from "./expedition-offer";
import {
  burnRefusal,
  fuelAfterTurn,
  moduleYearsBurn,
  turnFuel,
  yearsBurn,
  yearsBurnParts,
} from "./fuel";
import { passGeneration, type TurnChoices } from "./turn";
import { withLiveStepsDone } from "../sim/testing";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function choices(extra: Partial<TurnChoices> = {}): TurnChoices {
  return { curriculum: evenCurriculum(), kept: KEEP_THREE, ...extra };
}

function shipWith({
  fuel = 10_000,
  bays = {},
}: {
  fuel?: number;
  bays?: Partial<Record<BayId, Bay>>;
}): Ship {
  const ship = createShip(1);

  return {
    ...ship,
    resources: { ...ship.resources, fuel },
    bays: { ...ship.bays, ...bays },
  };
}

// The first turn seed from 1 that offers `target`.
function seedOffering(target: TargetKind): number {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    if (expeditionOffers(seed).includes(target)) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

describe("the years' burn", () => {
  test("keeps every room running: 40 a unit of draw, 440 a turn", () => {
    expect(yearsBurn(createShip(1).bays)).toBe(440);
    expect(yearsBurnParts(createShip(1).bays)).toEqual({ rooms: 440, modules: [], total: 440 });
  });

  test("adds every built module that draws power, in bay order", () => {
    const bays = shipWith({
      bays: {
        "bay-1": { status: "built", module: "air-scrubber" },
        "bay-2": { status: "built", module: "school" },
        "bay-3": { status: "built", module: "hydroponics-bay" },
      },
    }).bays;

    expect(yearsBurn(bays)).toBe(640);
    expect(yearsBurnParts(bays)).toEqual({
      rooms: 440,
      modules: [
        { module: "air-scrubber", fuel: 80 },
        { module: "hydroponics-bay", fuel: 120 },
      ],
      total: 640,
    });
  });

  test("a module still refitting adds nothing yet", () => {
    const bays = shipWith({
      bays: { "bay-1": { status: "refitting", module: "hydroponics-bay", progress: 0.5 } },
    }).bays;

    expect(yearsBurn(bays)).toBe(440);
  });

  test("a module's switch doesn't matter: the years charge what is built", () => {
    const built = shipWith({ bays: { "bay-1": { status: "built", module: "air-scrubber" } } });
    const switchedOff = { ...built, modulePower: { ...built.modulePower, "bay-1": false } };
    const outcome = passGeneration(switchedOff, FULL_ARCHIVE, choices(), 1);

    expect(outcome.yearsBurned).toBe(520);
    expect(outcome.ship.resources.fuel).toBe(10_000 - 520);
  });

  test("a module finishing this turn adds once commissioned, not while it awaits it", () => {
    const ship = shipWith({
      bays: { "bay-1": { status: "refitting", module: "air-scrubber", progress: 0.75 } },
    });
    const first = passGeneration(ship, FULL_ARCHIVE, choices(), 1);
    const next = choices({ kept: first.archive.slice(0, 2) });

    expect(first.ship.bays["bay-1"]).toEqual({
      status: "awaiting-commission",
      module: "air-scrubber",
    });
    expect(first.yearsBurned).toBe(440);
    expect(passGeneration(first.ship, first.archive, next, 2).yearsBurned).toBe(440);
    expect(passGeneration(withLiveStepsDone(first.ship), first.archive, next, 2).yearsBurned).toBe(
      520,
    );
  });

  test("a module's price is its draw at the same rate", () => {
    expect(moduleYearsBurn("hydroponics-bay")).toBe(120);
    expect(moduleYearsBurn("air-scrubber")).toBe(80);
    expect(moduleYearsBurn("school")).toBe(0);
    expect(moduleYearsBurn("archive-vault")).toBe(0);
  });
});

describe("a turn's fuel", () => {
  test("charges the expedition first, then the years", () => {
    expect(turnFuel(shipWith({ fuel: 6_100 }), "comet")).toEqual({
      expedition: EXPEDITION_FUEL_COST,
      drive: 0,
      years: 440,
      after: 5_160,
    });
    expect(turnFuel(shipWith({ fuel: 6_100 }), null)).toEqual({
      expedition: 0,
      drive: 0,
      years: 440,
      after: 5_660,
    });
  });

  test("the years burn only what is left: a remainder after the expedition dries out", () => {
    expect(turnFuel(shipWith({ fuel: 700 }), "comet")).toEqual({
      expedition: 500,
      drive: 0,
      years: 200,
      after: 0,
    });
    expect(turnFuel(shipWith({ fuel: 300 }), null)).toEqual({
      expedition: 0,
      drive: 0,
      years: 300,
      after: 0,
    });
    expect(turnFuel(shipWith({ fuel: 0 }), null)).toEqual({
      expedition: 0,
      drive: 0,
      years: 0,
      after: 0,
    });
  });

  test("passGeneration applies the same rule and reports the years' share", () => {
    const seed = seedOffering("comet");

    for (const fuel of [10_000, 6_100, 700, 500]) {
      const ship = shipWith({ fuel });
      const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ expedition: "comet" }), seed);
      const expected = turnFuel(ship, "comet");

      expect(outcome.ship.resources.fuel).toBe(expected.after);
      expect(outcome.ship.resources.fuel).toBe(fuelAfterTurn(ship, "comet"));
      expect(outcome.yearsBurned).toBe(expected.years);
    }
  });

  test("an expedition is still refused below its cost, and exactly its cost leaves none", () => {
    const seed = seedOffering("comet");

    expect(() =>
      passGeneration(shipWith({ fuel: 499 }), FULL_ARCHIVE, choices({ expedition: "comet" }), seed),
    ).toThrow(`needs ${EXPEDITION_FUEL_COST} fuel`);

    const exact = passGeneration(
      shipWith({ fuel: 500 }),
      FULL_ARCHIVE,
      choices({ expedition: "comet" }),
      seed,
    );

    expect(exact.ship.resources.fuel).toBe(0);
    expect(exact.yearsBurned).toBe(0);
  });

  test("the turn that reaches the star is graded on what it leaves, not what it started with", () => {
    // The last leg: fuel for the reserve plus the years' 440, and just under.
    const atReserve = passGeneration(
      { ...shipWith({ fuel: BRAKING_RESERVE + 440 }), distance: 4 },
      FULL_ARCHIVE,
      choices(),
      1,
    );
    const justBelow = passGeneration(
      { ...shipWith({ fuel: BRAKING_RESERVE + 439.5 }), distance: 4 },
      FULL_ARCHIVE,
      choices(),
      1,
    );

    expect(atReserve.ship.distance).toBe(0);
    expect(atReserve.ship.resources.fuel).toBe(BRAKING_RESERVE);
    expect(decelerationCheck(atReserve.ship)).toEqual({
      ending: "arrived",
      grade: "hard",
      multiplier: 0.5,
    });
    expect(decelerationCheck(justBelow.ship)).toEqual({ ending: "overshot" });
  });
});

// A fresh ship 3.2 ly out, drive and navigation working, 440 standing draw.
function underWay(fuel: number, extra: Partial<Ship> = {}): Ship {
  return { ...shipWith({ fuel }), distance: 32, ...extra };
}

describe("the drive's burn", () => {
  test("charges the expedition, then the burn's full price, then the years", () => {
    expect(turnFuel(underWay(6_100), "comet", "push")).toEqual({
      expedition: 500,
      drive: 900,
      years: 440,
      after: 4_260,
    });
    expect(turnFuel(underWay(6_100), null, "cruise")).toEqual({
      expedition: 0,
      drive: 300,
      years: 440,
      after: 5_360,
    });
    expect(turnFuel(underWay(6_100), null)).toEqual(turnFuel(underWay(6_100), null, "coast"));
  });

  test("coasting is never refused; a paid burn needs a working drive, a turn before the approach and its full price", () => {
    const damaged: Ship["systems"] = {
      drive: { status: "damaged" },
      navigation: { status: "working" },
    };
    const repairing: Ship["systems"] = {
      drive: { status: "repairing", progress: 0.25 },
      navigation: { status: "working" },
    };

    expect(burnRefusal(underWay(0, { systems: damaged, distance: 4 }), "coast", null)).toBeNull();
    expect(burnRefusal(underWay(6_100, { systems: damaged }), "push", null)).toBe(
      "the drive is damaged",
    );
    expect(burnRefusal(underWay(6_100, { systems: repairing }), "cruise", null)).toBe(
      "the drive is still being repaired",
    );
    expect(burnRefusal(underWay(6_100, { distance: 4 }), "push", null)).toBe(
      "the ship is turning to brake",
    );
    expect(burnRefusal(underWay(899), "push", null)).toBe("needs 900 fuel");
    expect(burnRefusal(underWay(299), "cruise", null)).toBe("needs 300 fuel");
  });

  test("a push is allowed with exactly its 900 fuel", () => {
    expect(burnRefusal(underWay(900), "push", null)).toBeNull();
  });

  test("with a target, the burn is priced against what the expedition leaves: at 1399 the push is refused and the drive coasts", () => {
    const seed = seedOffering("comet");
    const short = underWay(1_399);

    expect(burnRefusal(short, "push", "comet")).toBe("needs 900 fuel");
    expect(describeLeft(short, "comet", "push")).toBe(
      "leaves 459 after the years, below the braking reserve; the drive coasts: the expedition leaves too little for the push",
    );
    expect(() =>
      passGeneration(short, FULL_ARCHIVE, choices({ expedition: "comet", burn: "push" }), seed),
    ).toThrow("can't push: needs 900 fuel");

    const coasted = passGeneration(
      short,
      FULL_ARCHIVE,
      choices({ expedition: "comet", burn: "coast" }),
      seed,
    );

    expect(coasted.ship.resources.fuel).toBe(459);
    expect(coasted.ship.distance).toBe(28);
    expect(coasted.driveFuel).toBe(0);
  });

  test("with a target, the burn is priced against what the expedition leaves: at 1400 the push goes", () => {
    const seed = seedOffering("comet");
    const exact = underWay(1_400);

    expect(burnRefusal(exact, "push", "comet")).toBeNull();
    expect(describeLeft(exact, "comet", "push")).toBe(
      "leaves 0 after the years, below the braking reserve: nothing aboard will be powered in the next watch",
    );

    const pushed = passGeneration(
      exact,
      FULL_ARCHIVE,
      choices({ expedition: "comet", burn: "push" }),
      seed,
    );

    expect(pushed.driveFuel).toBe(900);
    expect(pushed.yearsBurned).toBe(0);
    expect(pushed.ship.resources.fuel).toBe(0);
    expect(pushed.ship.distance).toBe(22);
    expect(pushed.travelled).toBe(10);
    expect(pushed.burn).toBe("push");
    expect(pushed.ship.expedition).toBe("comet");
  });
});
