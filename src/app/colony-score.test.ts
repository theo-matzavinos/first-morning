import { describe, expect, test } from "vitest";

import type { Archive } from "../generation/archive";
import { evenCurriculum } from "../generation/curriculum";
import { passGeneration, type TurnOutcome } from "../generation/turn";
import { createShip, type Person, type Ship, type SkillKind, type SleeperId } from "../sim";
import { colonyScore } from "./colony-score";

function crewOf(skills: readonly [SkillKind | null, number][]): Person[] {
  return skills.map(([kind, level], index) => ({
    id: `crew-${index + 1}`,
    name: `Crew ${index + 1}`,
    age: 30,
    skill: kind === null ? null : { kind, level },
    origin: "shipborn" as const,
    integrated: true,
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

// docs/adr/0009: at the star a skill counts only in integrated hands.
describe("the colony score under integration", () => {
  const PENDING = { origin: "earthborn", integrated: false } as const;

  function pendingWith(kind: SkillKind, level: number): Person {
    return { id: "crew-9", name: "Crew 9", age: 30, skill: { kind, level }, ...PENDING };
  }

  const skillsOf = (ship: Ship, archive: Archive = []) =>
    colonyScore(ship, archive, CLEAN).terms.find((term) => term.kind === "skills");

  test("a skill an integrated journeyman holds counts once, whoever else holds it", () => {
    const crew = [...crewOf([["medicine", 0.6]]), pendingWith("medicine", 0.9)];

    expect(skillsOf(shipWith(crew))).toEqual({ kind: "skills", count: 1, each: 30, points: 30 });
  });

  test("an unintegrated earthborn counts as crew, not for their skill; a kept manual still counts", () => {
    const ship = shipWith([pendingWith("medicine", 0.9)]);
    const bare = colonyScore(ship, [], CLEAN);

    expect(bare.terms.slice(0, 3)).toEqual([
      { kind: "crew", count: 1, each: 10, points: 10 },
      { kind: "skills", count: 0, each: 30, points: 0 },
      { kind: "archive", count: 0, each: 60, points: 0 },
    ]);
    expect(bare.total).toBe(10);
    expect(colonyScore(ship, ["manual:medicine"], CLEAN).terms.slice(1, 3)).toEqual([
      { kind: "skills", count: 0, each: 30, points: 0 },
      { kind: "archive", count: 1, each: 60, points: 60 },
    ]);
  });

  describe("a sleeper woken on the approach", () => {
    const fresh = createShip(1);
    const medic = medicineSleeper(fresh);

    // An engineer, and a doctrine journeyman when `hasIntegrator`; the turn
    // reaches the star and wakes the medicine sleeper as it starts.
    function approach(hasIntegrator: boolean, seed: number) {
      const crew = crewOf([
        ["engineering", 0.8],
        ["doctrine", hasIntegrator ? 0.8 : 0.3],
      ]);
      const ship: Ship = { ...fresh, crew, distance: 4 };

      return passGeneration(
        ship,
        [],
        { curriculum: evenCurriculum(), kept: [], wake: [medic] },
        seed,
      );
    }

    // The fresh ship's next id: the woken medic.
    const WOKEN = `crew-${fresh.nextCrewNumber}`;
    const isAlive = (outcome: TurnOutcome, id: string) =>
      outcome.ship.crew.some((member) => member.id === id);

    function seedWhere(isWanted: (outcome: TurnOutcome) => boolean, hasIntegrator: boolean) {
      for (let seed = 1; seed <= 5_000; seed += 1) {
        const outcome = approach(hasIntegrator, seed);

        if (outcome.ship.distance === 0 && isWanted(outcome)) {
          return outcome;
        }
      }

      throw new Error("no seed found");
    }

    test("counts their skill when a place takes them in and they land", () => {
      const outcome = seedWhere(
        (turn) => ["crew-1", "crew-2", WOKEN].every((id) => isAlive(turn, id)),
        true,
      );
      const woken = outcome.ship.crew.find((member) => member.id === WOKEN);

      expect(woken).toMatchObject({ origin: "earthborn", integrated: true });
      // Engineering, doctrine and the medic's medicine.
      expect(skillsOf(outcome.ship)?.count).toBe(3);
    });

    test("doesn't count it with no place left, though they land as crew", () => {
      const outcome = seedWhere(
        (turn) => ["crew-1", "crew-2", WOKEN].every((id) => isAlive(turn, id)),
        false,
      );
      const crewTerm = colonyScore(outcome.ship, outcome.archive, CLEAN).terms.find(
        (term) => term.kind === "crew",
      );

      expect(outcome.ship.crew.find((member) => member.id === WOKEN)).toMatchObject({
        integrated: false,
      });
      expect(crewTerm?.count).toBe(outcome.ship.crew.length);
      // Engineering alone: the doctrine apprentice isn't a journeyman.
      expect(skillsOf(outcome.ship)?.count).toBe(1);
    });

    test("doesn't count it when they die on the way, though they were taken in", () => {
      const outcome = seedWhere(
        (turn) =>
          turn.died.some((death) => death.person.id === WOKEN) &&
          isAlive(turn, "crew-1") &&
          isAlive(turn, "crew-2"),
        true,
      );

      expect(outcome.integration.integrated.map((member) => member.id)).toEqual([WOKEN]);
      // Engineering and doctrine.
      expect(skillsOf(outcome.ship)?.count).toBe(2);
    });
  });
});

function medicineSleeper(ship: Ship): SleeperId {
  const sleeper = ship.cryo.sleepers.find((candidate) => candidate.skill.kind === "medicine");

  if (sleeper === undefined) {
    throw new Error("no medicine sleeper");
  }

  return sleeper.id;
}
