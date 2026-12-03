import { describe, expect, test } from "vitest";

import {
  createShip,
  type Person,
  type Ship,
  type Skill,
  type SkillKind,
  type SleeperId,
} from "../sim";
import { FULL_ARCHIVE, type ArchiveRecordId } from "./archive";
import type { Curriculum } from "./curriculum";
import { creditedSkills, integrationFor, schismOdds } from "./integration";
import { schismStall } from "./integration-panel";
import { describeProgress } from "./refit-panel";
import { JOURNEYMAN } from "./teaching";
import { passGeneration, type TurnChoices, type TurnOutcome } from "./turn";

// No doctrine manual kept, so doctrine is taught only by a journeyman.
const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

type Origin = { origin: Person["origin"]; integrated: boolean };

const SHIPBORN: Origin = { origin: "shipborn", integrated: true };
const PENDING: Origin = { origin: "earthborn", integrated: false };
const TAKEN_IN: Origin = { origin: "earthborn", integrated: true };

function person(id: number, skill: Skill | null, origin: Origin = SHIPBORN, age = 25): Person {
  return { id: `crew-${id}`, name: `P${id}`, age, skill, ...origin };
}

function skilled(kind: SkillKind, level = 0.7): Skill {
  return { kind, level };
}

function shipWith(crew: Person[], extra: Partial<Ship> = {}): Ship {
  return { ...createShip(1), crew, nextCrewNumber: 100, ...extra };
}

function allOn(skill: SkillKind): Curriculum {
  return { engineering: 0, medicine: 0, agriculture: 0, history: 0, doctrine: 0, [skill]: 10 };
}

function choices(extra: Partial<TurnChoices> = {}): TurnChoices {
  return { curriculum: allOn("engineering"), kept: KEEP_THREE, ...extra };
}

function ids(people: readonly Person[]): string[] {
  return people.map((member) => member.id);
}

// The first seed from 1 whose outcome passes the check; outcomes are fixed by
// the seed, so the search is deterministic.
function findSeed(run: (seed: number) => TurnOutcome, isWanted: (outcome: TurnOutcome) => boolean) {
  for (let seed = 1; seed <= 20_000; seed += 1) {
    if (isWanted(run(seed))) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

const nobodyDied = (outcome: TurnOutcome) => outcome.died.length === 0;

describe("integrationFor", () => {
  test("each integrated doctrine journeyman takes in two, earlier wakes first", () => {
    const crew = [
      person(1, skilled("doctrine")),
      person(2, skilled("medicine"), TAKEN_IN),
      person(3, skilled("history"), PENDING),
      person(4, skilled("agriculture"), PENDING),
      // Staged this turn: appended in bank order, after the earlier wakes.
      person(5, skilled("medicine"), PENDING),
    ];
    const plan = integrationFor(crew);

    expect(ids(plan.integrators)).toEqual(["crew-1"]);
    expect(plan.places).toBe(2);
    expect(ids(plan.integrating)).toEqual(["crew-3", "crew-4"]);
    expect(ids(plan.unintegrated)).toEqual(["crew-5"]);
    expect(plan.hours).toBe(3);
    expect(plan.schismOdds).toBe(0.25);
  });

  test("two journeymen take in four of five", () => {
    const crew = [
      person(1, skilled("doctrine")),
      person(2, skilled("doctrine", 0.5)),
      ...[3, 4, 5, 6, 7].map((id) => person(id, skilled("history"), PENDING)),
    ];
    const plan = integrationFor(crew);

    expect(plan.places).toBe(4);
    expect(ids(plan.integrating)).toEqual(["crew-3", "crew-4", "crew-5", "crew-6"]);
    expect(ids(plan.unintegrated)).toEqual(["crew-7"]);
  });

  test("only integrated doctrine journeymen take anyone in, never themselves", () => {
    const crew = [
      // An earthborn doctrine journeyman not yet taken in.
      person(1, skilled("doctrine", 0.9), PENDING),
      // A doctrine apprentice below the journeyman line.
      person(2, skilled("doctrine", 0.49)),
      person(3, skilled("engineering"), PENDING),
    ];
    const plan = integrationFor(crew);

    expect(plan.integrators).toEqual([]);
    expect(plan.places).toBe(0);
    expect(ids(plan.unintegrated)).toEqual(["crew-1", "crew-3"]);
    expect(plan.hours).toBe(6);
    expect(plan.schismOdds).toBe(0.5);
  });

  test("an earthborn taken in earlier counts as an integrator", () => {
    const plan = integrationFor([
      person(1, skilled("doctrine"), TAKEN_IN),
      person(2, null, PENDING),
    ]);

    expect(ids(plan.integrating)).toEqual(["crew-2"]);
  });

  test("hours and odds grow with those left over, to the curriculum and the cap", () => {
    const left = (count: number) =>
      integrationFor(
        Array.from({ length: count }, (_unused, index) => person(index + 1, null, PENDING)),
      );

    expect([0, 1, 2, 3, 4].map((count) => left(count).hours)).toEqual([0, 3, 6, 9, 10]);
    expect([0, 1, 2, 3, 4].map((count) => schismOdds(count))).toEqual([0, 0.25, 0.5, 0.75, 0.75]);
  });
});

describe("creditedSkills", () => {
  test("credits a skill only in a living integrated journeyman's hands", () => {
    const crew = [
      person(1, skilled("medicine"), PENDING),
      person(2, skilled("history"), TAKEN_IN),
      person(3, skilled("engineering")),
      person(4, skilled("agriculture", 0.4)),
      person(5, skilled("medicine"), TAKEN_IN),
    ];

    expect(creditedSkills(crew)).toEqual(["engineering", "medicine", "history"]);
    expect(creditedSkills([person(1, skilled("medicine"), PENDING)])).toEqual([]);
  });
});

describe("a generation turn's integration", () => {
  const fresh = createShip(1);

  function sleeperWith(kind: SkillKind): SleeperId {
    const sleeper = fresh.cryo.sleepers.find((candidate) => candidate.skill.kind === kind);

    if (sleeper === undefined) {
      throw new Error(`no ${kind} sleeper`);
    }

    return sleeper.id;
  }

  test("takes the woken in: survivors leave integrated, the dead are reported and not aboard", () => {
    const ship = shipWith([person(1, skilled("doctrine")), person(2, skilled("engineering"))]);
    const wake = [sleeperWith("medicine"), sleeperWith("history")];
    const run = (seed: number) =>
      passGeneration(ship, FULL_ARCHIVE, choices({ wake, crewTarget: 4 }), seed);
    const quiet = run(findSeed(run, nobodyDied));

    expect(ids(quiet.integration.integrators)).toEqual(["crew-1"]);
    expect(ids(quiet.integration.integrated)).toEqual(["crew-100", "crew-101"]);
    expect(quiet.integration.integrated[0]).toMatchObject({
      origin: "earthborn",
      integrated: false,
    });
    expect(quiet.integration).toMatchObject({
      unintegrated: [],
      hours: 0,
      untrained: 0,
      schism: false,
    });

    for (const id of ["crew-100", "crew-101"]) {
      expect(quiet.ship.crew.find((member) => member.id === id)).toMatchObject({
        origin: "earthborn",
        integrated: true,
      });
    }

    const lost = run(
      findSeed(run, (outcome) => outcome.died.some((death) => death.person.id === "crew-100")),
    );

    expect(ids(lost.integration.integrated)).toContain("crew-100");
    expect(ids(lost.ship.crew)).not.toContain("crew-100");
  });

  describe("the hours left over take from the cohort, by largest remainder", () => {
    // A shipborn engineer teaches; `left` earthborn wait with no doctrine
    // aboard; the refill target makes `born` births when nobody dies.
    function cohort(left: number, born: number) {
      const crew = [person(1, skilled("engineering"), SHIPBORN, 20)];

      for (let index = 0; index < left; index += 1) {
        crew.push(person(2 + index, skilled("history"), PENDING, 20));
      }

      const ship = shipWith(crew);

      return (seed: number) =>
        passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 1 + left + born }), seed);
    }

    function untrainedIn(outcome: TurnOutcome): number {
      return outcome.born.filter((child) => child.skill === null).length;
    }

    test.each([
      // left, born, untrained: 3 hours a head out of 10.
      [1, 1, 0],
      [1, 2, 1],
      [2, 1, 1],
      [2, 2, 1],
      [2, 5, 3],
    ])("%i left over, %i born: %i untrained", (left, born, untrained) => {
      const run = cohort(left, born);
      const outcome = run(findSeed(run, nobodyDied));

      expect(outcome.born).toHaveLength(born);
      expect(outcome.integration.hours).toBe(3 * left);
      expect(outcome.integration.untrained).toBe(untrained);
      expect(untrainedIn(outcome)).toBe(untrained);
    });

    test("untrained slots are shuffled in among the trained, in a fixed order per seed", () => {
      const layout = (outcome: TurnOutcome) =>
        outcome.born.map((child) => [child.id, child.skill?.level ?? null]);

      // One left over, five born: an exact half, here decided for one untrained.
      const half = cohort(1, 5)(4);

      expect(half.died).toEqual([]);
      expect(half.integration.untrained).toBe(1);
      expect(
        half.born.every((child) => child.skill === null || child.skill.kind === "engineering"),
      ).toBe(true);
      expect(layout(half)).toEqual([
        ["crew-100", expect.closeTo(0.8918, 4)],
        ["crew-101", expect.closeTo(0.6885, 4)],
        ["crew-102", null],
        ["crew-103", expect.closeTo(0.6392, 4)],
        ["crew-104", expect.closeTo(0.8152, 4)],
      ]);

      // The same half decided the other way.
      const other = cohort(1, 5)(2);

      expect(other.died).toEqual([]);
      expect(other.integration.untrained).toBe(2);
      expect(layout(other)).toEqual([
        ["crew-100", null],
        ["crew-101", expect.closeTo(0.8661, 4)],
        ["crew-102", expect.closeTo(0.5249, 4)],
        ["crew-103", expect.closeTo(0.5512, 4)],
        ["crew-104", null],
      ]);
    });

    test("an exact half goes either way on a draw", () => {
      const run = cohort(1, 5);
      const isHalfWith = (untrained: number) => (outcome: TurnOutcome) =>
        nobodyDied(outcome) && outcome.integration.untrained === untrained;

      expect(untrainedIn(run(findSeed(run, isHalfWith(1))))).toBe(1);
      expect(untrainedIn(run(findSeed(run, isHalfWith(2))))).toBe(2);
    });

    test("no hour on a teachable skill, or nobody born, loses no training to integration", () => {
      const crew = [person(1, skilled("engineering"), SHIPBORN, 20), person(2, null, PENDING, 20)];
      const ship = shipWith(crew);
      // Nobody holds agriculture and its manual isn't kept.
      const lost = (seed: number) =>
        passGeneration(
          ship,
          FULL_ARCHIVE,
          choices({ curriculum: allOn("agriculture"), crewTarget: 5 }),
          seed,
        );
      const untaught = lost(findSeed(lost, nobodyDied));

      expect(untaught.born).toHaveLength(3);
      expect(untaught.integration).toMatchObject({ hours: 3, untrained: 0 });

      const none = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 0 }), 1);

      expect(none.born).toEqual([]);
      expect(none.integration).toMatchObject({ hours: 3, untrained: 0 });
    });
  });

  test("a turn's schism comes at the odds for those left over: 1 in 4 each, up to 3 in 4", () => {
    // Three shipborn and `left` earthborn with no doctrine journeyman to take
    // them in; nobody born, so each turn is only the years and the roll.
    const rate = (left: number) => {
      const ship = shipWith([
        ...[1, 2, 3].map((id) => person(id, null, SHIPBORN, 30)),
        ...Array.from({ length: left }, (_unused, index) => person(10 + index, null, PENDING, 30)),
      ]);
      let schisms = 0;

      for (let seed = 1; seed <= 400; seed += 1) {
        if (
          passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 0 }), seed).integration.schism
        ) {
          schisms += 1;
        }
      }

      return schisms / 400;
    };
    const rates = [1, 2, 3, 4].map(rate);

    // Within 0.06 of 0.25, 0.5, 0.75 and the cap (over two standard errors).
    for (const [index, odds] of [0.25, 0.5, 0.75, 0.75].entries()) {
      expect(Math.abs((rates[index] ?? 0) - odds)).toBeLessThan(0.06);
    }
  });

  test("the odds are for those left after integration, not everyone pending", () => {
    // Seed 7's schism roll is about 0.40: under 2 in 4, over 1 in 4. Three
    // pending with Ama taking two in leaves one (1 in 4): no schism. Two
    // pending with no one to take them in leaves two (2 in 4): a schism.
    const turn = (crew: Person[]) =>
      passGeneration(shipWith(crew), FULL_ARCHIVE, choices({ crewTarget: 0 }), 7).integration;
    const takenIn = turn([
      person(1, skilled("doctrine"), SHIPBORN, 30),
      person(2, null, PENDING, 30),
      person(3, null, PENDING, 30),
      person(4, null, PENDING, 30),
    ]);
    const leftOver = turn([
      person(1, null, SHIPBORN, 30),
      person(2, null, PENDING, 30),
      person(3, null, PENDING, 30),
    ]);

    expect([takenIn.unintegrated.length, takenIn.schism]).toEqual([1, false]);
    expect([leftOver.unintegrated.length, leftOver.schism]).toEqual([2, true]);
  });

  test("the schism roll never moves the years' deaths, births or childhood", () => {
    // A narrow pool's natural births, with one earthborn left over or the same
    // adult already integrated (no roll).
    const narrow = (origin: Origin) =>
      shipWith(
        [1, 2, 3, 4, 5]
          .map((id) => person(id, null, SHIPBORN, 22))
          .concat(person(6, null, origin, 22)),
        {
          genePool: 30,
        },
      );
    const turn = (origin: Origin, seed: number) =>
      passGeneration(
        narrow(origin),
        FULL_ARCHIVE,
        choices({ birthSource: "natural", crewTarget: 10 }),
        seed,
      );
    const years = (outcome: TurnOutcome) => ({
      died: outcome.died.map((death) => [death.person.id, death.ageAtDeath]),
      born: outcome.born.map((child) => [child.id, child.name, child.age]),
      diedYoung: outcome.diedYoung.map((child) => child.id),
      genePool: outcome.ship.genePool,
    });

    // Seed 5 rolls a schism, seed 6 doesn't; both roll.
    for (const [seed, isSchism] of [
      [5, true],
      [6, false],
    ] as const) {
      const left = turn(PENDING, seed);

      expect(left.integration.unintegrated).toHaveLength(1);
      expect(left.integration.schism).toBe(isSchism);
      expect(years(left)).toEqual(years(turn(TAKEN_IN, seed)));
    }

    expect(turn(PENDING, 6).died.length).toBeGreaterThan(0);
    expect(turn(PENDING, 5).diedYoung.length).toBeGreaterThan(0);
  });

  // Only the children who live through childhood are apprenticed, so only
  // they share the lost hours: one survivor of two births takes 3 of 10 hours
  // (0.3, nobody untrained), where both births would take 0.6 (one).
  test("the hours fall on the children who live, not every birth", () => {
    const ship = shipWith(
      [person(1, skilled("engineering"), SHIPBORN, 20), person(2, null, PENDING, 20)],
      { genePool: 10 },
    );
    const run = (seed: number) =>
      passGeneration(ship, FULL_ARCHIVE, choices({ birthSource: "natural", crewTarget: 4 }), seed);
    const outcome = run(
      findSeed(
        run,
        (turn) => nobodyDied(turn) && turn.born.length === 1 && turn.diedYoung.length === 1,
      ),
    );

    expect(outcome.integration).toMatchObject({ hours: 3, untrained: 0 });
    expect(outcome.born[0]?.skill?.kind).toBe("engineering");
  });

  describe("a schism", () => {
    function hitAndQuiet(
      run: (seed: number) => TurnOutcome,
      isWanted: (outcome: TurnOutcome) => boolean = () => true,
    ) {
      const hit = run(findSeed(run, (outcome) => outcome.integration.schism && isWanted(outcome)));
      const quiet = run(
        findSeed(run, (outcome) => !outcome.integration.schism && isWanted(outcome)),
      );

      return { hit, quiet };
    }

    test("stalls a paid refit whose only engineer is left over; a shipborn engineer still builds", () => {
      const refit = { bayId: "bay-1", module: "school" } as const;
      const extra = { resources: { ...fresh.resources, feedstock: 200 } };
      const sole = shipWith(
        [person(1, skilled("engineering"), PENDING), person(2, skilled("medicine"))],
        extra,
      );
      const soleRun = (seed: number) =>
        passGeneration(sole, FULL_ARCHIVE, choices({ refit, crewTarget: 2 }), seed);
      const soleCase = hitAndQuiet(soleRun);

      expect(soleCase.hit.capacity).toBe(0);
      expect(soleCase.hit.refits).toMatchObject([{ ...refit, progress: 0, gained: 0 }]);
      // Paid all the same: it waits for the next turn.
      expect(soleCase.hit.ship.resources.feedstock).toBe(140);
      expect(soleCase.quiet.refits[0]?.gained).toBe(0.5);

      const pair = shipWith(
        [person(1, skilled("engineering"), PENDING), person(2, skilled("engineering"))],
        extra,
      );
      const pairRun = (seed: number) =>
        passGeneration(pair, FULL_ARCHIVE, choices({ refit, crewTarget: 2 }), seed);
      const pairCase = hitAndQuiet(pairRun);

      expect(pairCase.hit.capacity).toBe(0.5);
      expect(pairCase.quiet.capacity).toBe(1);
    });

    // A room repair the ray left (P3) waits the same way: paid, and no work.
    test("stalls a paid room repair whose only engineer is left over", () => {
      const repair = { roomId: "medbay" } as const;
      const damaged = shipWith(
        [person(1, skilled("engineering"), PENDING), person(2, skilled("medicine"))],
        {
          resources: { ...fresh.resources, feedstock: 40 },
          roomCondition: { ...fresh.roomCondition, medbay: { status: "offline" } },
        },
      );
      const run = (seed: number) =>
        passGeneration(damaged, FULL_ARCHIVE, choices({ refit: repair, crewTarget: 2 }), seed);
      const { hit, quiet } = hitAndQuiet(run);

      expect(hit.refits).toMatchObject([{ ...repair, progress: 0, gained: 0 }]);
      expect(hit.ship.roomCondition.medbay).toEqual({ status: "repairing", progress: 0 });
      expect(hit.ship.resources.feedstock).toBe(20);
      expect(quiet.refits[0]?.gained).toBeGreaterThan(0);
    });

    // The drive's repair (P4), planned the turn the archive restores the
    // navigation record: built on the turn's staged systems, at the schism's
    // capacity, and reported with the schism's reason.
    test("stalls a drive repair whose only engineer is left over, the turn navigation comes back", () => {
      const repair = { system: "drive" } as const;
      const blind = shipWith(
        [person(1, skilled("engineering"), PENDING), person(2, skilled("medicine"))],
        {
          resources: { ...fresh.resources, feedstock: 20 },
          systems: { drive: { status: "damaged" }, navigation: { status: "damaged" } },
        },
      );
      const run = (seed: number) =>
        passGeneration(
          blind,
          FULL_ARCHIVE,
          choices({ refit: repair, restore: "navigation", crewTarget: 2 }),
          seed,
        );
      const { hit, quiet } = hitAndQuiet(run);

      expect(hit.capacity).toBe(0);
      expect(hit.refits).toMatchObject([{ ...repair, progress: 0, gained: 0 }]);
      // Paid, and navigation works all the same: the repair waits for the next turn.
      expect(hit.ship.systems).toEqual({
        drive: { status: "repairing", progress: 0 },
        navigation: { status: "working" },
      });
      expect(hit.ship.resources.feedstock).toBe(0);
      expect(
        describeProgress(
          { ...repair, progress: 0, work: 0.5, gained: 0 },
          0,
          false,
          schismStall(hit),
        ),
      ).toBe(
        "The drive's repair stalled: its only engineers kept apart in the schism and did no work.",
      );
      expect(quiet.ship.systems.drive).toEqual({ status: "working" });
    });

    test("the left over teach no one; a kept manual and those taken in this turn still teach", () => {
      const ship = shipWith([
        person(1, skilled("doctrine")),
        person(2, skilled("history"), PENDING),
        person(3, skilled("agriculture"), PENDING),
        // Left over: the only medicine journeyman, with the medicine manual kept.
        person(4, skilled("medicine"), PENDING),
      ]);
      const curriculum = { engineering: 0, medicine: 5, agriculture: 0, history: 5, doctrine: 0 };
      const run = (seed: number) =>
        passGeneration(ship, FULL_ARCHIVE, choices({ curriculum, crewTarget: 8 }), seed);
      const learned = (outcome: TurnOutcome, kind: SkillKind) =>
        outcome.born.filter((child) => child.skill?.kind === kind);
      const learnsBoth = (outcome: TurnOutcome) =>
        nobodyDied(outcome) &&
        learned(outcome, "medicine").length > 0 &&
        learned(outcome, "history").length > 0;
      const { hit, quiet } = hitAndQuiet(run, learnsBoth);

      expect(ids(hit.integration.unintegrated)).toEqual(["crew-4"]);
      expect(hit.born).toHaveLength(quiet.born.length);
      expect(hit.teaching.medicine).toEqual({ journeymen: 0, manual: true });
      expect(quiet.teaching.medicine).toEqual({ journeymen: 1, manual: true });
      expect(hit.teaching.history.journeymen).toBe(1);
      expect(hit.teaching.agriculture.journeymen).toBe(1);

      // On the hit, medicine comes from the manual alone, slowly; history from
      // crew-2, taken in this turn, at a journeyman's pace.
      for (const child of learned(hit, "medicine")) {
        expect(child.skill?.level).toBeLessThan(JOURNEYMAN);
      }

      for (const child of [...learned(hit, "history"), ...learned(quiet, "medicine")]) {
        expect(child.skill?.level).toBeGreaterThanOrEqual(JOURNEYMAN);
      }
    });
  });

  describe("the doctrine route: a woken doctrine sleeper trains the ship's integrators", () => {
    // Four shipborn, none of doctrine, no doctrine manual kept; the doctrine
    // sleeper wakes and every hour goes to doctrine.
    const ship = shipWith(
      [1, 2, 3, 4].map((id) => person(id, skilled("engineering"), SHIPBORN, 20)),
      { cryo: fresh.cryo },
    );
    const run = (seed: number) =>
      passGeneration(
        ship,
        FULL_ARCHIVE,
        choices({ wake: [sleeperWith("doctrine")], curriculum: allOn("doctrine"), crewTarget: 8 }),
        seed,
      );

    function doctrineApprentices(outcome: TurnOutcome): Person[] {
      return outcome.born.filter((child) => child.skill?.kind === "doctrine");
    }

    test("on a quiet turn an apprentice learns doctrine and takes the sleeper in next turn", () => {
      const quiet = run(
        findSeed(run, (outcome) => nobodyDied(outcome) && !outcome.integration.schism),
      );

      expect(quiet.integration.integrators).toEqual([]);
      expect(ids(quiet.integration.unintegrated)).toEqual(["crew-100"]);
      expect(doctrineApprentices(quiet).length).toBeGreaterThan(0);

      const next = integrationFor(quiet.ship.crew);

      expect(next.places).toBeGreaterThanOrEqual(2);
      expect(ids(next.integrating)).toEqual(["crew-100"]);
    });

    test("a schism leaves no doctrine apprentice", () => {
      const hit = run(
        findSeed(run, (outcome) => outcome.integration.schism && outcome.born.length > 0),
      );

      expect(doctrineApprentices(hit)).toEqual([]);
      expect(hit.integration.untrained).toBe(0);
    });

    test("the sleeper dying in the years still leaves a taught apprentice", () => {
      const dies = run(
        findSeed(
          run,
          (outcome) =>
            !outcome.integration.schism &&
            outcome.died.some((death) => death.person.id === "crew-100") &&
            doctrineApprentices(outcome).length > 0,
        ),
      );

      expect(integrationFor(dies.ship.crew).places).toBeGreaterThanOrEqual(2);
    });
  });
});
