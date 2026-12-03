import { describe, expect, test } from "vitest";

import { createShip, type Person, type Ship } from "../sim";
import { FULL_ARCHIVE, type ArchiveRecordId } from "./archive";
import { wakeSleepers } from "./cryo";
import { evenCurriculum } from "./curriculum";
import { genePoolLines, genePoolReportLines } from "./gene-pool-panel";
import { passGeneration, type TurnChoices, type TurnOutcome } from "./turn";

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

function findSeed(run: (seed: number) => TurnOutcome, isWanted: (outcome: TurnOutcome) => boolean) {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    if (isWanted(run(seed))) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

function withPool(genePool: number): Ship {
  return { ...createShip(15), genePool };
}

describe("the Gene pool section", () => {
  test("the value, its tier and the standing rule", () => {
    expect(genePoolLines(withPool(60), "embryos", 10, withPool(60))).toEqual({
      value: "60 of 100 · healthy",
      thisTurn: "Embryo births this turn are healthy and widen it by 4 each, up to 100.",
      rule: "Each embryo birth widens it by 4, up to 100; each natural birth narrows it by 4, down to 0, whether the child lives or not. Below 40 each natural birth has a 1 in 2 chance to die in childhood, 3 in 4 below 20. The pool at the start of the turn sets the risk for every natural birth that turn. Embryo births are always healthy.",
    });
    expect(genePoolLines(withPool(40), "embryos", 10, withPool(40)).value).toBe(
      "40 of 100 · healthy",
    );
    expect(genePoolLines(withPool(39), "embryos", 10, withPool(39)).value).toBe(
      "39 of 100 · narrow, below 40",
    );
    expect(genePoolLines(withPool(19), "embryos", 10, withPool(19)).value).toBe(
      "19 of 100 · failing, below 20",
    );
  });

  test("what natural births do this turn, by tier", () => {
    expect(genePoolLines(withPool(52), "natural", 10, withPool(52)).thisTurn).toBe(
      "Natural births this turn are healthy. Up to 3 natural births leave it at 40 or above for next turn.",
    );
    expect(genePoolLines(withPool(44), "natural", 10, withPool(44)).thisTurn).toBe(
      "Natural births this turn are healthy. Up to 1 natural birth leaves it at 40 or above for next turn.",
    );
    expect(genePoolLines(withPool(40), "natural", 10, withPool(40)).thisTurn).toBe(
      "Natural births this turn are healthy; the first takes it below 40 for next turn.",
    );
    expect(genePoolLines(withPool(39), "natural", 10, withPool(39)).thisTurn).toBe(
      "Each natural birth this turn has a 1 in 2 chance to die in childhood.",
    );
    expect(genePoolLines(withPool(19), "natural", 10, withPool(19)).thisTurn).toBe(
      "Each natural birth this turn has a 3 in 4 chance to die in childhood.",
    );
  });

  test("at the bounds the line says the pool can't move further", () => {
    expect(genePoolLines(withPool(100), "embryos", 10, withPool(100)).thisTurn).toBe(
      "Embryo births this turn are healthy; the pool is already at 100.",
    );
    expect(genePoolLines(withPool(0), "natural", 10, withPool(0)).thisTurn).toBe(
      "Each natural birth this turn has a 3 in 4 chance to die in childhood; the pool is already at 0.",
    );
  });

  test("turns with no births say the pool can't change", () => {
    const approach = { ...withPool(30), distance: 0.4 };

    expect(genePoolLines(approach, "natural", 10, approach).thisTurn).toBe(
      "No one is born on the approach: the pool can't change.",
    );
    expect(genePoolLines(withPool(60), "natural", 2, withPool(60)).thisTurn).toBe(
      "No one is born at this refill target: the pool can't change.",
    );
    expect(genePoolLines(withPool(60), "embryos", 1, withPool(60)).thisTurn).toBe(
      "No one is born at this refill target: the pool can't change.",
    );
    expect(genePoolLines(withPool(60), "embryos", 2, withPool(60)).thisTurn).toBe(
      "Embryo births this turn are healthy and widen it by 4 each, up to 100.",
    );
  });

  test("with one awake, natural births name only the remedies this turn has", () => {
    const fresh = withPool(60);
    const lone = { ...fresh, crew: [person(1, 30)] };
    const loneEmpty = { ...lone, cryo: { ...lone.cryo, embryos: 0 } };
    const noSleepers = { ...lone, cryo: { ...lone.cryo, sleepers: [] } };
    const nothing = { ...loneEmpty, cryo: { ...loneEmpty.cryo, sleepers: [] } };

    expect(genePoolLines(lone, "natural", 10, lone).thisTurn).toBe(
      "Natural births need 2 adults: with only 1 awake, no one is born this turn. Wake a sleeper or thaw embryos instead.",
    );
    expect(genePoolLines(loneEmpty, "natural", 10, loneEmpty).thisTurn).toBe(
      "Natural births need 2 adults: with only 1 awake, no one is born this turn. Wake a sleeper instead.",
    );
    expect(genePoolLines(noSleepers, "natural", 10, noSleepers).thisTurn).toBe(
      "Natural births need 2 adults: with only 1 awake, no one is born this turn. Thaw embryos instead.",
    );
    expect(genePoolLines(nothing, "natural", 10, nothing).thisTurn).toBe(
      "Natural births need 2 adults: with only 1 awake, no one is born this turn.",
    );

    // A staged wake makes two: the line follows the awake count.
    const woken = wakeSleepers(loneEmpty, [loneEmpty.cryo.sleepers[0]?.id ?? "sleeper-1"]);

    // The remedies read the staged ship: a sleeper already staged isn't offered.
    const lastStaged = { ...loneEmpty, cryo: { ...loneEmpty.cryo, sleepers: [] } };

    expect(genePoolLines(loneEmpty, "natural", 10, lastStaged).thisTurn).toBe(
      "Natural births need 2 adults: with only 1 awake, no one is born this turn.",
    );

    expect(genePoolLines(loneEmpty, "natural", 10, woken).thisTurn).toBe(
      "Natural births this turn are healthy. Up to 5 natural births leave it at 40 or above for next turn.",
    );
  });
});

describe("the gene pool report", () => {
  const young: Person[] = [];

  for (let id = 1; id <= 6; id += 1) {
    young.push(person(id, 20));
  }

  const ship = { ...createShip(15), crew: young };

  test("embryo births widen it; a healthy natural turn narrows it", () => {
    const embryos = passGeneration({ ...ship, genePool: 36 }, FULL_ARCHIVE, choices(), 1);
    const runNatural = (seed: number) =>
      passGeneration(
        { ...ship, genePool: 52 },
        FULL_ARCHIVE,
        choices({ birthSource: "natural" }),
        seed,
      );
    const natural = runNatural(findSeed(runNatural, (outcome) => outcome.died.length === 0));
    const embryoBirths = embryos.born.length;
    const naturalBirths = natural.born.length;

    expect(embryoBirths).toBeGreaterThan(0);
    expect(genePoolReportLines(36, embryos)).toEqual([
      `Gene pool 36 → ${36 + 4 * embryoBirths} · healthy.`,
    ]);
    expect(naturalBirths).toBe(4);
    expect(genePoolReportLines(52, natural)).toEqual([
      "Gene pool 52 → 36 · narrow, below 40. Natural births next turn each have a 1 in 2 chance to die in childhood.",
    ]);
  });

  test("names the children who died young, and the tier that cost them", () => {
    const run = (seed: number) =>
      passGeneration(
        { ...ship, genePool: 32 },
        FULL_ARCHIVE,
        choices({ birthSource: "natural" }),
        seed,
      );
    const outcome = run(
      findSeed(run, (candidate) => candidate.died.length === 0 && candidate.diedYoung.length === 2),
    );
    const names = outcome.diedYoung.map((child) => child.name);

    expect(genePoolReportLines(32, outcome)).toEqual([
      `${names[0]} and ${names[1]} died in childhood: the gene pool was narrow, below 40.`,
      "Gene pool 32 → 16 · failing, below 20. Natural births next turn each have a 3 in 4 chance to die in childhood.",
    ]);
  });

  test("an unchanged pool says so, and the approach warns of no next turn", () => {
    const approach = passGeneration(
      { ...ship, genePool: 30, distance: 0.4 },
      FULL_ARCHIVE,
      choices({ birthSource: "natural" }),
      1,
    );
    const zero = passGeneration(
      { ...ship, genePool: 30 },
      FULL_ARCHIVE,
      choices({ crewTarget: 0 }),
      1,
    );

    expect(genePoolReportLines(30, approach)).toEqual([
      "Gene pool unchanged at 30 · narrow, below 40.",
    ]);
    expect(genePoolReportLines(30, zero)).toEqual([
      "Gene pool unchanged at 30 · narrow, below 40. Natural births next turn each have a 1 in 2 chance to die in childhood.",
    ]);
  });

  test("with nobody left awake, no next turn's births are forecast", () => {
    const lastShip = { ...ship, crew: [person(1, 85)], genePool: 12 };
    const run = (seed: number) =>
      passGeneration(lastShip, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);
    const extinct = run(findSeed(run, (outcome) => outcome.ship.crew.length === 0));

    expect(genePoolReportLines(12, extinct)).toEqual([
      "Gene pool unchanged at 12 · failing, below 20.",
    ]);
  });

  test("one survivor gets a forecast only while a wake can make a second parent", () => {
    const lone = { ...ship, crew: [person(1, 20)], genePool: 12 };
    const alone = { ...lone, cryo: { ...lone.cryo, sleepers: [] } };
    const runLone = (seed: number) =>
      passGeneration(lone, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);
    const runAlone = (seed: number) =>
      passGeneration(alone, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);
    const withSleepers = runLone(findSeed(runLone, (outcome) => outcome.ship.crew.length === 1));
    const withoutSleepers = runAlone(
      findSeed(runAlone, (outcome) => outcome.ship.crew.length === 1),
    );

    expect(genePoolReportLines(12, withSleepers)).toEqual([
      "Gene pool unchanged at 12 · failing, below 20. Natural births next turn each have a 3 in 4 chance to die in childhood.",
    ]);
    expect(genePoolReportLines(12, withoutSleepers)).toEqual([
      "Gene pool unchanged at 12 · failing, below 20.",
    ]);
  });
});
