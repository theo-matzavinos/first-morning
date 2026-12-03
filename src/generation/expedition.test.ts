import { describe, expect, test } from "vitest";

import { createShip, EXPEDITION_FUEL_COST, TARGET_KINDS, type Ship, type TargetKind } from "../sim";
import { FULL_ARCHIVE, keepCount, type Archive, type ArchiveRecordId } from "./archive";
import { evenCurriculum } from "./curriculum";
import { expeditionOffers, expeditionRefusal, recoverRecord } from "./expedition";
import { yearsBurn } from "./fuel";
import { passGeneration, type TurnChoices } from "./turn";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function choices(
  extra: Partial<TurnChoices> = {},
  kept: readonly ArchiveRecordId[] = KEEP_THREE,
): TurnChoices {
  return { curriculum: evenCurriculum(), kept, ...extra };
}

// The first turn seed from 1 whose offers pass the check.
function offerSeed(isWanted: (offers: readonly TargetKind[]) => boolean): number {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    if (isWanted(expeditionOffers(seed))) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

function withFuel(ship: Ship, fuel: number): Ship {
  return { ...ship, resources: { ...ship.resources, fuel } };
}

function homeWithRecord(ship: Ship = createShip(1)): Ship {
  return { ...ship, recoveredRecord: true };
}

describe("offers", () => {
  test("are 0–2 distinct targets, seeded, about 25/50/25", () => {
    const counts = [0, 0, 0];
    const seen = new Set<TargetKind>();

    for (let seed = 1; seed <= 4_000; seed += 1) {
      const offers = expeditionOffers(seed);

      expect(new Set(offers).size).toBe(offers.length);
      expect(expeditionOffers(seed)).toEqual(offers);
      counts[offers.length] = (counts[offers.length] ?? 0) + 1;

      for (const target of offers) {
        seen.add(target);
      }
    }

    expect(counts[0]).toBeGreaterThan(900);
    expect(counts[0]).toBeLessThan(1_100);
    expect(counts[1]).toBeGreaterThan(1_900);
    expect(counts[1]).toBeLessThan(2_100);
    expect(counts[2]).toBeGreaterThan(900);
    expect(counts[2]).toBeLessThan(1_100);
    expect([...seen].sort()).toEqual([...TARGET_KINDS].sort());
  });

  test("a target not offered, or any target on a turn with none, is refused", () => {
    const one = offerSeed((offers) => offers.length === 1);
    const offered = expeditionOffers(one)[0];
    const other = TARGET_KINDS.find((target) => target !== offered) ?? "comet";
    const none = offerSeed((offers) => offers.length === 0);
    const ship = createShip(1);

    expect(expeditionRefusal(ship, one, other)).toBe("not in range this turn");

    for (const target of TARGET_KINDS) {
      expect(expeditionRefusal(ship, none, target)).toBe("not in range this turn");
    }

    expect(() => passGeneration(ship, FULL_ARCHIVE, choices({ expedition: other }), one)).toThrow(
      `can't meet the ${other}: not in range this turn`,
    );
  });

  test("short fuel is refused; exactly enough is accepted and leaves none", () => {
    const seed = offerSeed((offers) => offers.includes("comet"));
    const ship = createShip(1);

    expect(expeditionRefusal(withFuel(ship, EXPEDITION_FUEL_COST - 1), seed, "comet")).toBe(
      `needs ${EXPEDITION_FUEL_COST} fuel`,
    );
    expect(() =>
      passGeneration(
        withFuel(ship, EXPEDITION_FUEL_COST - 1),
        FULL_ARCHIVE,
        choices({ expedition: "comet" }),
        seed,
      ),
    ).toThrow(`needs ${EXPEDITION_FUEL_COST} fuel`);
    expect(expeditionRefusal(withFuel(ship, EXPEDITION_FUEL_COST), seed, "comet")).toBeNull();

    const outcome = passGeneration(
      withFuel(ship, EXPEDITION_FUEL_COST),
      FULL_ARCHIVE,
      choices({ expedition: "comet" }),
      seed,
    );

    expect(outcome.ship.resources.fuel).toBe(0);
  });
});

describe("the turn that reaches the star", () => {
  test.each([4, 1])(
    "passGeneration refuses an offered, affordable target at %i: no watch follows to meet it",
    (distance) => {
      const seed = offerSeed((offers) => offers.includes("comet"));
      const arriving = { ...createShip(1), distance };

      expect(() =>
        passGeneration(arriving, FULL_ARCHIVE, choices({ expedition: "comet" }), seed),
      ).toThrow("can't meet the comet: the ship is turning to brake");
    },
  );

  test.each([4, 1])("expeditionRefusal names the reason at %i", (distance) => {
    const seed = offerSeed((offers) => offers.includes("comet"));

    expect(expeditionRefusal({ ...createShip(1), distance }, seed, "comet")).toBe(
      "the ship is turning to brake",
    );
  });

  test("one turn further out the same target is met: charged and carried into the next watch", () => {
    const seed = offerSeed((offers) => offers.includes("comet"));
    const ship = { ...createShip(1), distance: 5 };
    const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ expedition: "comet" }), seed);

    expect(expeditionRefusal(ship, seed, "comet")).toBeNull();
    expect(outcome.ship.resources.fuel).toBe(
      ship.resources.fuel - EXPEDITION_FUEL_COST - yearsBurn(ship.bays),
    );
    expect(outcome.ship.expedition).toBe("comet");
    expect(outcome.ship.distance).toBe(1);
  });
});

describe("choosing a target", () => {
  test("charges the fuel once and carries the target into the next watch", () => {
    const seed = offerSeed((offers) => offers.includes("derelict-probe"));
    const ship = createShip(1);
    const outcome = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices({ expedition: "derelict-probe" }),
      seed,
    );

    expect(outcome.ship.resources.fuel).toBe(
      ship.resources.fuel - EXPEDITION_FUEL_COST - yearsBurn(ship.bays),
    );
    expect(outcome.ship.expedition).toBe("derelict-probe");
    expect(outcome.expedition).toBe("derelict-probe");
  });

  test("declining burns only the years' fuel and sends no target", () => {
    const seed = offerSeed((offers) => offers.length > 0);
    const ship = createShip(1);

    for (const declined of [choices(), choices({ expedition: null })]) {
      const outcome = passGeneration(ship, FULL_ARCHIVE, declined, seed);

      expect(outcome.ship.resources.fuel).toBe(ship.resources.fuel - yearsBurn(ship.bays));
      expect(outcome.ship.expedition).toBeNull();
      expect(outcome.expedition).toBeNull();
    }
  });

  test("doesn't change who dies, who is born or what they learn", () => {
    const seed = offerSeed((offers) => offers.includes("comet"));
    const ship = createShip(3);
    const without = passGeneration(ship, FULL_ARCHIVE, choices(), seed);
    const with_ = passGeneration(ship, FULL_ARCHIVE, choices({ expedition: "comet" }), seed);

    expect(with_.died).toEqual(without.died);
    expect(with_.born).toEqual(without.born);
    expect(with_.teaching).toEqual(without.teaching);
    expect(with_.ship.crew).toEqual(without.ship.crew);
  });

  test("goes with a refit in the same turn", () => {
    const seed = offerSeed((offers) => offers.includes("debris-field"));
    const fresh = createShip(1);
    const ship = { ...fresh, resources: { ...fresh.resources, feedstock: 200 } };
    const outcome = passGeneration(
      ship,
      FULL_ARCHIVE,
      choices({ expedition: "debris-field", refit: { bayId: "bay-1", module: "air-scrubber" } }),
      seed,
    );

    expect(outcome.ship.expedition).toBe("debris-field");
    expect(outcome.ship.bays["bay-1"]).toMatchObject({ module: "air-scrubber" });
    // The scrubber is only refitting, so the years charge the rooms alone.
    expect(outcome.ship.resources.fuel).toBe(
      ship.resources.fuel - EXPEDITION_FUEL_COST - yearsBurn(ship.bays),
    );
  });
});

describe("a recovered record", () => {
  const TWO: Archive = ["manual:medicine", "earth-culture"];

  test("comes back in archive order and counts toward the keep rule", () => {
    const ship = homeWithRecord();
    const arrival = recoverRecord(ship, TWO, 9);

    expect(arrival.recovered).not.toBeNull();
    expect(arrival.archive).toHaveLength(3);
    expect(arrival.archive).toEqual(
      FULL_ARCHIVE.filter((record) => arrival.archive.includes(record)),
    );
    expect(TWO.every((record) => arrival.archive.includes(record))).toBe(true);
    expect(keepCount(arrival.archive, ship.bays)).toBe(2);

    // The screen's list is the archive passGeneration holds.
    const kept = arrival.archive.slice(0, 2);
    const outcome = passGeneration(ship, TWO, choices({}, kept), 9);

    expect(outcome.recovered).toBe(arrival.recovered);
    expect(outcome.archive).toEqual(kept);
    expect(outcome.ship.recoveredRecord).toBe(false);
  });

  test("which record comes back follows the turn seed", () => {
    const ship = homeWithRecord();
    const recovered = new Set<ArchiveRecordId | null>();

    for (let seed = 0; seed < 20; seed += 1) {
      const arrival = recoverRecord(ship, TWO, seed);
      const outcome = passGeneration(ship, TWO, choices({}, arrival.archive.slice(0, 2)), seed);

      expect(outcome.recovered).toBe(arrival.recovered);
      recovered.add(outcome.recovered);
    }

    // Four records are lost from TWO; twenty seeds bring back more than one of them.
    expect(recovered.size).toBeGreaterThan(1);
    expect(recovered.has(null)).toBe(false);
  });

  test("with an archive vault, all three are kept", () => {
    const fresh = homeWithRecord();
    const ship: Ship = {
      ...fresh,
      bays: { ...fresh.bays, "bay-1": { status: "built", module: "archive-vault" } },
    };
    const arrival = recoverRecord(ship, TWO, 9);

    expect(keepCount(arrival.archive, ship.bays)).toBe(3);
    expect(passGeneration(ship, TWO, choices({}, arrival.archive), 9).archive).toEqual(
      arrival.archive,
    );
  });

  test("nothing comes back with nothing lost, or no record brought home", () => {
    expect(recoverRecord(homeWithRecord(), FULL_ARCHIVE, 9)).toEqual({
      archive: FULL_ARCHIVE,
      recovered: null,
    });
    expect(recoverRecord(createShip(1), TWO, 9)).toEqual({ archive: TWO, recovered: null });
    expect(
      passGeneration(createShip(1), TWO, choices({}, ["manual:medicine"]), 9).recovered,
    ).toBeNull();
  });

  test("a kept recovered manual teaches; dropped again, it is forgotten", () => {
    const seed = [...Array(200).keys()].find((candidate) => {
      return recoverRecord(homeWithRecord(), TWO, candidate).recovered === "manual:engineering";
    });

    if (seed === undefined) {
      throw new Error("no seed recovers the engineering manual");
    }

    const ship = homeWithRecord({ ...createShip(1), crew: [] });
    const keptIt = passGeneration(
      ship,
      TWO,
      choices({}, ["manual:engineering", "manual:medicine"]),
      seed,
    );
    const droppedIt = passGeneration(
      ship,
      TWO,
      choices({}, ["manual:medicine", "earth-culture"]),
      seed,
    );

    expect(keptIt.teaching.engineering.manual).toBe(true);
    expect(keptIt.forgotten).toEqual(["earth-culture"]);
    expect(droppedIt.teaching.engineering.manual).toBe(false);
    expect(droppedIt.forgotten).toEqual(["manual:engineering"]);
  });
});
