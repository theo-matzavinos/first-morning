import { describe, expect, test } from "vitest";

import type { Archive } from "../generation/archive";
import { createShip, type Person, type Ship, type SkillKind } from "../sim";
import { colonyScore } from "./colony-score";

function crewOf(skills: readonly [SkillKind | null, number][]): Person[] {
  return skills.map(([kind, level], index) => ({
    id: `crew-${index + 1}`,
    name: `Crew ${index + 1}`,
    age: 30,
    skill: kind === null ? null : { kind, level },
  }));
}

// The vault emptied: these cases are about the crew, skills and archive.
function shipWith(crew: Person[]): Ship {
  return { ...createShip(1), crew, cryo: { sleepers: [], embryos: 0 } };
}

const ROUGH = { ending: "arrived", grade: "rough", multiplier: 0.75 } as const;
const CLEAN = { ending: "arrived", grade: "clean", multiplier: 1 } as const;

describe("the colony score", () => {
  test("counts each head, each skill a living journeyman holds once, and each record", () => {
    // Two engineering journeymen, one medicine journeyman, an agriculture
    // apprentice; agriculture's manual is kept but no journeyman holds it.
    const ship = shipWith(
      crewOf([
        ["engineering", 0.8],
        ["engineering", 0.6],
        ["medicine", 0.5],
        ["agriculture", 0.3],
      ]),
    );
    const archive: Archive = ["manual:agriculture", "earth-culture"];

    expect(colonyScore(ship, archive, CLEAN)).toEqual({
      terms: [
        { kind: "crew", count: 4, each: 10, points: 40 },
        { kind: "skills", count: 2, each: 30, points: 60 },
        { kind: "archive", count: 2, each: 60, points: 120 },
        { kind: "sleepers", count: 0, each: 20, points: 0 },
        { kind: "embryos", count: 0, each: 5, points: 0 },
      ],
      delivered: 220,
      grade: "clean",
      multiplier: 1,
      total: 220,
    });
  });

  test("the landing's grade and multiplier carry in, and the total is rounded once", () => {
    // One history journeyman and one record: 10 + 30 + 60 = 100, × 0.75 = 75;
    // rounding each term first would give 8 + 23 + 45 = 76.
    const one = colonyScore(shipWith(crewOf([["history", 0.9]])), ["earth-culture"], ROUGH);

    expect(one.delivered).toBe(100);
    expect(one.grade).toBe("rough");
    expect(one.multiplier).toBe(0.75);
    expect(one.total).toBe(75);

    // 270 × 0.75 = 202.5, rounded up, not truncated.
    const crew = crewOf([
      ["history", 0.9],
      [null, 0],
      [null, 0],
      [null, 0],
      [null, 0],
      [null, 0],
    ]);
    const odd = colonyScore(
      shipWith(crew),
      ["earth-culture", "manual:doctrine", "manual:history"],
      ROUGH,
    );

    expect(odd.delivered).toBe(60 + 30 + 180);
    expect(odd.total).toBe(203);
  });

  test("the frozen cargo scores 20 a sleeper and 5 an embryo, under the landing's multiplier", () => {
    const fresh = createShip(1);
    const ship: Ship = {
      ...fresh,
      crew: crewOf([["history", 0.9]]),
      cryo: { sleepers: fresh.cryo.sleepers.slice(0, 2), embryos: 7 },
    };
    const score = colonyScore(ship, [], ROUGH);

    expect(score.terms.slice(3)).toEqual([
      { kind: "sleepers", count: 2, each: 20, points: 40 },
      { kind: "embryos", count: 7, each: 5, points: 35 },
    ]);
    // 10 + 30 + 0 + 40 + 35 = 115, × 0.75 = 86.25.
    expect(score.delivered).toBe(115);
    expect(score.total).toBe(86);
    expect(colonyScore({ ...ship, cryo: fresh.cryo }, [], CLEAN).delivered).toBe(
      40 + 5 * 20 + 40 * 5,
    );
  });
});
