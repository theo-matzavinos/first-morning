import { describe, expect, test } from "vitest";

import {
  COAST_DISTANCE,
  createShip,
  type Person,
  type Ship,
  type Skill,
  type SkillKind,
} from "../sim";
import { FULL_ARCHIVE, type ArchiveRecordId } from "./archive";
import { wakeSleepers } from "./cryo";
import { evenCurriculum, teachablePoints, type Curriculum } from "./curriculum";
import { describeTeaching, schismTeachingLines, teachingDuringSchism } from "./generation-turn";
import { integrationLines, integrationReportLines, schismStall } from "./integration-panel";
import { describeProgress } from "./refit-panel";
import { teachingSources } from "./teaching";
import { passGeneration, type TurnOutcome } from "./turn";

type Origin = Pick<Person, "origin" | "integrated">;

const SHIPBORN: Origin = { origin: "shipborn", integrated: true };
const PENDING: Origin = { origin: "earthborn", integrated: false };
const TAKEN_IN: Origin = { origin: "earthborn", integrated: true };

function person(id: number, name: string, skill: Skill | null, origin: Origin = SHIPBORN): Person {
  return { id: `crew-${id}`, name, age: 30, skill, ...origin };
}

function skilled(kind: SkillKind, level = 0.7): Skill {
  return { kind, level };
}

// The fresh ship's bank, so sleepers can be staged; nobody else aboard.
function shipWith(crew: Person[], extra: Partial<Ship> = {}): Ship {
  return { ...createShip(1), crew, nextCrewNumber: 100, ...extra };
}

// The item at `index`, failing the test when it's missing.
function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];

  if (item === undefined) {
    throw new Error(`no item ${index}`);
  }

  return item;
}

const NO_BIRTHS = "At a refill target of 0 no one is born.";

// The panel's lines with every curriculum hour on a teachable skill, during a
// schism too, unless `teachable` or `schismTeachable` says otherwise.
function linesOf(
  ship: Ship,
  staged: Ship,
  noApprenticesReason: string | null,
  teachable = 10,
  schismTeachable = teachable,
) {
  return integrationLines(ship, staged, noApprenticesReason, teachable, schismTeachable);
}

describe("the Integration section", () => {
  test("with no earthborn awake, states the rules and the places a wake could take", () => {
    const ship = shipWith([person(1, "Ama", skilled("doctrine"))]);

    expect(linesOf(ship, ship, null)).toEqual({
      rule: "Each integrated doctrine journeyman takes 2 earthborn into the ship's doctrine a turn. A sleeper wakes earthborn.",
      places: "Places this turn: 2 (Ama, doctrine) · free for sleepers woken now: 2.",
      people: [],
      cost: "No earthborn are awake.",
      star: [
        "At the star, a skill counts for the colony only when an integrated journeyman holds it.",
      ],
    });
  });

  test("before any wake is staged, the free places say how many a wake could fill", () => {
    const none = shipWith([person(1, "Ama", skilled("doctrine", 0.4))]);
    const full = shipWith([
      person(1, "Ama", skilled("doctrine")),
      person(2, "Kenji", null, PENDING),
      person(3, "Ilse", null, PENDING),
    ]);
    const one = shipWith([
      person(1, "Ama", skilled("doctrine")),
      person(2, "Kenji", null, PENDING),
    ]);
    const alone = shipWith([person(1, "Ama", skilled("doctrine"))]);

    expect(linesOf(none, none, null).places).toBe(
      "No integrated doctrine journeyman is awake: no one can be taken in this turn.",
    );
    expect(linesOf(full, full, null).places).toBe(
      "Places this turn: 2 (Ama, doctrine) · free for sleepers woken now: 0.",
    );
    expect(linesOf(one, one, null).places).toBe(
      "Places this turn: 2 (Ama, doctrine) · free for sleepers woken now: 1.",
    );

    // Staging keeps the planning number and says what the staged wakes leave.
    const staged = wakeSleepers(one, [nth(one.cryo.sleepers, 0).id]);
    const stagedAlone = wakeSleepers(alone, [nth(alone.cryo.sleepers, 0).id]);

    expect(linesOf(one, staged, null).places).toBe(
      "Places this turn: 2 (Ama, doctrine) · free for sleepers woken now: 1, 0 left after the staged wakes.",
    );
    expect(linesOf(alone, stagedAlone, null).places).toBe(
      "Places this turn: 2 (Ama, doctrine) · free for sleepers woken now: 2, 1 left after the staged wakes.",
    );
  });

  test("a mixed roster: one journeyman's two places go to the earlier wake, then the staged", () => {
    const ship = shipWith([
      person(1, "Ama", skilled("doctrine")),
      person(2, "Tobias", skilled("engineering"), TAKEN_IN),
      person(3, "Kenji", skilled("history", 0.3), PENDING),
    ]);
    const first = nth(ship.cryo.sleepers, 0);
    const second = nth(ship.cryo.sleepers, 1);
    const staged = wakeSleepers(ship, [first.id, second.id]);
    const lines = linesOf(ship, staged, null);
    const mara = nth(staged.crew, 3);
    const ilse = nth(staged.crew, 4);

    expect(lines.places).toBe(
      "Places this turn: 2 (Ama, doctrine) · free for sleepers woken now: 1, 0 left after the staged wakes.",
    );
    expect(lines.people.map((line) => line.name)).toEqual([
      "Tobias",
      "Kenji",
      mara.name,
      ilse.name,
    ]);
    expect(lines.people.map((line) => line.status)).toEqual([
      "· engineering journeyman · earthborn · integrated",
      "· history · earthborn · integrating this turn",
      `· ${first.skill.kind} journeyman · earthborn · integrating this turn · waking`,
      `· ${second.skill.kind} journeyman · earthborn · stays unintegrated · waking`,
    ]);
    expect(lines.cost).toBe(
      `1 earthborn stays unintegrated: integration takes 3 of the curriculum's 10 hours (about 3 in 10 apprentices grow up untrained), and a 1 in 4 chance of a schism: the unintegrated teach no one and do no work this turn (${ilse.name}: ${second.skill.kind} journeyman).`,
    );
  });

  test("two journeymen take four of five; the fifth stays", () => {
    const crew = [person(1, "Ama", skilled("doctrine")), person(2, "Bo", skilled("doctrine", 0.5))];

    for (let index = 0; index < 5; index += 1) {
      crew.push(person(3 + index, `E${index + 1}`, null, PENDING));
    }

    const ship = shipWith(crew);
    const lines = linesOf(ship, ship, null);

    expect(lines.places).toBe(
      "Places this turn: 4 (Ama and Bo, doctrine) · free for sleepers woken now: 0.",
    );
    expect(lines.people.filter((line) => line.status.includes("integrating"))).toHaveLength(4);
    expect(lines.people.at(-1)).toEqual({
      name: "E5",
      status: "· untrained · earthborn · stays unintegrated",
    });
    expect(lines.cost).toContain("1 earthborn stays unintegrated");
  });

  test("with no doctrine journeyman, nobody can be taken in and the odds climb", () => {
    const ship = shipWith([
      person(1, "Ama", skilled("doctrine", 0.4)),
      person(2, "Kenji", skilled("medicine"), PENDING),
      person(3, "Ilse", skilled("history"), PENDING),
    ]);
    const lines = linesOf(ship, ship, null);

    expect(lines.places).toBe(
      "No integrated doctrine journeyman is awake: no one can be taken in this turn.",
    );
    expect(lines.cost).toBe(
      "2 earthborn stay unintegrated: integration takes 6 of the curriculum's 10 hours (about 6 in 10 apprentices grow up untrained), and a 1 in 2 chance of a schism: the unintegrated teach no one and do no work this turn (Kenji: medicine journeyman and Ilse: history journeyman).",
    );
  });

  test("an earthborn doctrine journeyman not yet integrated can't take anyone in", () => {
    const ship = shipWith([person(1, "Ama", skilled("doctrine"), PENDING)]);

    expect(linesOf(ship, ship, null).places).toBe(
      "No integrated doctrine journeyman is awake: no one can be taken in this turn.",
    );
  });

  test("with no births possible, the lost hours train no one less", () => {
    const ship = shipWith([person(1, "Kenji", skilled("medicine"), PENDING)]);

    expect(linesOf(ship, ship, NO_BIRTHS).cost).toBe(
      "1 earthborn stays unintegrated: no one is born this turn, so the lost hours train no one less, and a 1 in 4 chance of a schism: the unintegrated teach no one and do no work this turn (Kenji: medicine journeyman).",
    );
  });

  test("with no hour on a teachable skill, the lost hours train no one less; the odds stay", () => {
    const ship = shipWith([person(1, "Kenji", skilled("medicine"), PENDING)]);

    expect(linesOf(ship, ship, null, 0).cost).toBe(
      "1 earthborn stays unintegrated: no hour goes to a skill anyone can teach, so the lost hours train no one less, and a 1 in 4 chance of a schism: the unintegrated teach no one and do no work this turn (Kenji: medicine journeyman).",
    );
  });

  describe("on the approach", () => {
    // One doctrine journeyman, one place already taken by an earlier wake
    // when `isOneTaken`.
    function approach(isOneTaken: boolean): Ship {
      const crew = [person(1, "Ama", skilled("doctrine"))];

      if (isOneTaken) {
        crew.push(person(2, "Kenji", skilled("history", 0.3), PENDING));
      }

      return shipWith(crew, { distance: COAST_DISTANCE });
    }

    const journeymen = createShip(1).cryo.sleepers.filter((sleeper) => sleeper.skill.level >= 0.5);

    test("each staged wake says what they are worth at the star", () => {
      const ship = approach(true);
      const first = nth(journeymen, 0);
      const second = nth(journeymen, 1);
      const staged = wakeSleepers(ship, [first.id, second.id]);
      const taken = nth(staged.crew, 2);
      const left = nth(staged.crew, 3);
      const lines = linesOf(ship, staged, NO_BIRTHS);

      expect(lines.star.slice(1)).toEqual([
        `${taken.name} is taken in this turn: ${first.skill.kind} counts at the star if they land, unless another integrated ${first.skill.kind} journeyman who lands already holds it.`,
        `${left.name} has no place left: ${second.skill.kind} won't count at the star through them; waking them trades 20 of frozen cargo for 10 as crew if they land, nothing if they die.`,
      ]);
    });

    test("undoing the first staged wake moves the second into its place", () => {
      const ship = approach(true);
      const first = nth(journeymen, 0);
      const second = nth(journeymen, 1);
      const both = linesOf(ship, wakeSleepers(ship, [first.id, second.id]), NO_BIRTHS);
      const secondOnly = linesOf(ship, wakeSleepers(ship, [second.id]), NO_BIRTHS);

      expect(both.people.at(-1)?.status).toContain("stays unintegrated");
      expect(secondOnly.people.at(-1)?.status).toContain("integrating this turn");
      expect(secondOnly.star.at(-1)).toContain("is taken in this turn");
    });

    test("with no place free, the older pending earthborn holds none either way", () => {
      const ship = shipWith(
        [
          person(1, "Ama", skilled("doctrine")),
          person(2, "Kenji", null, PENDING),
          person(3, "Ilse", null, PENDING),
        ],
        { distance: COAST_DISTANCE },
      );
      const first = nth(journeymen, 0);
      const lines = linesOf(ship, wakeSleepers(ship, [first.id]), NO_BIRTHS);

      expect(lines.star.at(-1)).toContain("has no place left");
    });

    test("a failing pod's wake weighs the pod, not frozen cargo, beside the integration status", () => {
      const ship = approach(true);
      const first = nth(journeymen, 0);
      const second = nth(journeymen, 1);
      const staged = wakeSleepers(ship, [first.id, second.id]);
      const taken = nth(staged.crew, 2);
      const left = nth(staged.crew, 3);
      const failingWakes = new Map([
        [taken.id, 1],
        [left.id, 4],
      ]);
      const lines = integrationLines(ship, staged, NO_BIRTHS, 10, 10, failingWakes);

      expect(lines.star.slice(1)).toEqual([
        `Pod 1 is failing: let go, ${taken.name} is lost; woken, they count 10 as crew if they land, nothing if they die. They are taken in this turn: ${first.skill.kind} counts at the star if they land, unless another integrated ${first.skill.kind} journeyman who lands already holds it.`,
        `Pod 4 is failing: let go, ${left.name} is lost; woken, they count 10 as crew if they land, nothing if they die. No integration place is left for them: ${second.skill.kind} won't count at the star through them.`,
      ]);
    });

    test("away from the star, staged wakes get no star line", () => {
      const ship = shipWith([person(1, "Ama", skilled("doctrine"))]);
      const first = nth(journeymen, 0);

      expect(linesOf(ship, wakeSleepers(ship, [first.id]), null).star).toHaveLength(1);
    });
  });
});

describe("the Integration report", () => {
  function findSeed(
    run: (seed: number) => TurnOutcome,
    isWanted: (outcome: TurnOutcome) => boolean,
  ) {
    for (let seed = 1; seed <= 10_000; seed += 1) {
      if (isWanted(run(seed))) {
        return run(seed);
      }
    }

    throw new Error("no seed found");
  }

  // Ama takes two of three in; Ilse is left over. Births fill to 6.
  const ship = shipWith([
    person(1, "Ama", skilled("doctrine")),
    person(2, "Bo", skilled("engineering")),
    person(3, "Kenji", null, PENDING),
    person(4, "Mara", null, PENDING),
    person(5, "Ilse", skilled("medicine"), PENDING),
  ]);
  const run = (seed: number) =>
    passGeneration(
      ship,
      FULL_ARCHIVE,
      { curriculum: evenCurriculum(), kept: FULL_ARCHIVE.slice(0, 3), crewTarget: 6 },
      seed,
    );

  test("a schism and a quiet turn", () => {
    const hit = findSeed(run, (outcome) => outcome.integration.schism && outcome.born.length === 1);
    const quiet = findSeed(
      run,
      (outcome) => !outcome.integration.schism && outcome.born.length === 1,
    );

    expect(integrationReportLines(hit)).toEqual([
      "Ama took Kenji and Mara into the ship's doctrine.",
      "Schism: Ilse kept apart from the ship's doctrine. They taught no one and did no work.",
      "Integration took 3 hours: no apprentice lost their training.",
    ]);
    expect(integrationReportLines(quiet).slice(1)).toEqual([
      "Ilse stayed unintegrated. No schism this turn.",
      "Integration took 3 hours: no apprentice lost their training.",
    ]);
  });

  test("a schism that kept the only engineers apart names that as the stall", () => {
    const repair = { roomId: "medbay" } as const;
    const fresh = createShip(1);
    const damaged = shipWith(
      [person(1, "Ravi", skilled("engineering"), PENDING), person(2, "Noor", skilled("medicine"))],
      {
        resources: { ...fresh.resources, feedstock: 40 },
        roomCondition: { ...fresh.roomCondition, medbay: { status: "offline" } },
      },
    );
    const turn = (seed: number) =>
      passGeneration(
        damaged,
        FULL_ARCHIVE,
        {
          curriculum: evenCurriculum(),
          kept: FULL_ARCHIVE.slice(0, 3),
          refit: repair,
          crewTarget: 2,
        },
        seed,
      );
    const hit = findSeed(turn, (outcome) => outcome.integration.schism);
    const quiet = findSeed(turn, (outcome) => !outcome.integration.schism);

    expect(hit.capacity).toBe(0);
    expect(schismStall(hit)).toBe("its only engineers kept apart in the schism and did no work");
    expect(describeProgress(nth(hit.refits, 0), hit.capacity, false, schismStall(hit))).toBe(
      "The repair of the medbay stalled: its only engineers kept apart in the schism and did no work.",
    );
    expect(schismStall(quiet)).toBeNull();

    // A ship with no engineer at all keeps RefitReport's own reason.
    const none = shipWith([person(1, "Noor", skilled("medicine"), PENDING)], {
      resources: damaged.resources,
      roomCondition: damaged.roomCondition,
    });
    const bare = findSeed(
      (seed) =>
        passGeneration(
          none,
          FULL_ARCHIVE,
          {
            curriculum: evenCurriculum(),
            kept: FULL_ARCHIVE.slice(0, 3),
            refit: repair,
            crewTarget: 1,
          },
          seed,
        ),
      (outcome) => outcome.integration.schism,
    );

    expect(schismStall(bare)).toBeNull();
  });

  test("an untrained apprentice is counted", () => {
    const outcome = findSeed(run, (turn) => turn.integration.untrained === 1);

    expect(integrationReportLines(outcome).at(-1)).toBe(
      "Integration took 3 hours: 1 apprentice grew up untrained.",
    );
  });

  test("no earthborn, no lines", () => {
    const shipborn = shipWith([person(1, "Ama", skilled("doctrine"))]);

    expect(
      integrationReportLines(
        passGeneration(
          shipborn,
          FULL_ARCHIVE,
          { curriculum: evenCurriculum(), kept: FULL_ARCHIVE.slice(0, 3) },
          1,
        ),
      ),
    ).toEqual([]);
  });
});

// The curriculum's "Who can teach it" cell while a schism is possible: the
// total, then how many would still teach during one.
describe("the teacher cell under a possible schism", () => {
  test.each([
    [{ journeymen: 2, manual: false }, 1, "2 journeymen · 1 journeyman during a schism"],
    [{ journeymen: 1, manual: false }, 1, "1 journeyman · no journeyman during a schism"],
    [{ journeymen: 3, manual: true }, 1, "3 journeymen · manual · 2 journeymen during a schism"],
    [{ journeymen: 1, manual: true }, 0, "1 journeyman · manual"],
    [{ journeymen: 0, manual: false }, 0, "nobody can teach it"],
  ])("%j with %i apart: %s", (teaching, apart, cell) => {
    expect(describeTeaching(teaching, apart)).toBe(cell);
  });
});

// What a schism does to the curriculum's forecast: a skill only the left over
// teach loses its teachers, or keeps only its manual; with every chosen skill
// lost the generation grows up untrained.
describe("the forecast under a schism", () => {
  const NONE: Curriculum = { engineering: 0, medicine: 0, agriculture: 0, history: 0, doctrine: 0 };
  const allOn = (skill: keyof Curriculum): Curriculum => ({ ...NONE, [skill]: 10 });
  // Ama, the only doctrine journeyman, woke last turn and has no one to take
  // her in; Bo teaches engineering. A refill target of 5 brings 3 births.
  const ship = shipWith([
    person(1, "Bo", skilled("engineering")),
    person(2, "Noor", null),
    person(3, "Ama", skilled("doctrine"), PENDING),
  ]);
  const withSchool = shipWith(ship.crew, {
    bays: { ...ship.bays, "bay-1": { status: "built", module: "school" } },
  });
  const forecast = (curriculum: Curriculum, kept: ArchiveRecordId[] = [], hasSchool = false) => {
    const teaching = teachingSources(ship.crew, kept);
    const apart = { doctrine: 1 };

    return {
      lines: schismTeachingLines(curriculum, teaching, apart, hasSchool),
      cost: linesOf(
        ship,
        ship,
        null,
        teachablePoints(curriculum, teaching),
        teachablePoints(curriculum, teachingDuringSchism(teaching, apart)),
      ).cost,
    };
  };
  // The first seed from 1 whose 3-birth turn has (or hasn't) a schism.
  const turnOn = (
    from: Ship,
    curriculum: Curriculum,
    kept: ArchiveRecordId[],
    isSchism: boolean,
  ) => {
    for (let seed = 1; seed <= 10_000; seed += 1) {
      // The archive holds only what is kept, so the keep is the whole archive.
      const outcome = passGeneration(from, kept, { curriculum, kept, crewTarget: 5 }, seed);

      if (outcome.integration.schism === isSchism && outcome.born.length === 3) {
        return outcome;
      }
    }

    throw new Error("no seed found");
  };
  // The trained apprentices' levels; integration's hours leave 1 of 3 untrained.
  const levels = (outcome: TurnOutcome) =>
    outcome.born.flatMap((child) => (child.skill === null ? [] : [child.skill.level]));

  test("with every hour on a skill only the left over teach, a schism leaves the generation untrained", () => {
    const hit = turnOn(ship, allOn("doctrine"), [], true);
    const quiet = turnOn(ship, allOn("doctrine"), [], false);

    expect(hit.born.map((child) => child.skill)).toEqual([null, null, null]);
    expect(quiet.born.filter((child) => child.skill?.kind === "doctrine")).toHaveLength(2);
    expect(forecast(allOn("doctrine")).lines).toEqual([
      "During a schism nobody would teach doctrine: this generation would grow up untrained.",
    ]);
    expect(forecast(allOn("doctrine")).cost).toBe(
      "1 earthborn stays unintegrated: integration takes 3 of the curriculum's 10 hours (about 3 in 10 apprentices grow up untrained; a schism would leave no teacher for any chosen skill, so none would train), and a 1 in 4 chance of a schism: the unintegrated teach no one and do no work this turn (Ama: doctrine journeyman).",
    );
    // The report says why the hours took nothing: nobody could teach.
    expect(integrationReportLines(hit).at(-1)).toBe(
      "Integration took 3 hours: nobody could teach the chosen skills, so the hours took no training away.",
    );
  });

  test("with other skills still taught, a schism sends the lost skill's apprentices to them", () => {
    expect(forecast(evenCurriculum()).lines).toEqual([
      "During a schism nobody would teach doctrine: any training left after integration would go to the skills still taught.",
    ]);
    expect(forecast(evenCurriculum()).cost).toContain(
      "(about 3 in 10 apprentices grow up untrained), and",
    );
  });

  test("with a kept manual, a schism leaves the skill to the manual: below journeyman without a school", () => {
    const kept: ArchiveRecordId[] = ["manual:doctrine"];
    const hit = turnOn(ship, allOn("doctrine"), kept, true);
    const quiet = turnOn(ship, allOn("doctrine"), kept, false);
    const schooled = turnOn(withSchool, allOn("doctrine"), kept, true);

    // Manual-only levels: (0.5 to 0.9) × 0.3, or × 0.7 with the school.
    expect(levels(hit)).toHaveLength(2);
    expect(levels(schooled)).toHaveLength(2);

    for (const level of levels(hit)) {
      expect(level).toBeLessThan(0.5);
    }

    expect(levels(quiet).filter((level) => level >= 0.5)).toHaveLength(2);

    for (const level of levels(schooled)) {
      expect(level).toBeGreaterThanOrEqual(0.35);
      expect(level).toBeLessThan(0.63);
    }

    expect(forecast(allOn("doctrine"), kept).lines).toEqual([
      "During a schism doctrine could only be taught from its manual: any apprentices trained that way would fall short of journeyman.",
    ]);
    expect(forecast(allOn("doctrine"), kept, true).lines).toEqual([
      "During a schism doctrine could only be taught from its manual: any apprentices trained that way would often fall short of journeyman, even with the school.",
    ]);
    expect(forecast(allOn("doctrine"), kept).cost).toContain(
      "(about 3 in 10 apprentices grow up untrained), and",
    );
  });

  test("two skills left to their manuals are named together", () => {
    const teaching = teachingSources(
      [...ship.crew, person(4, "Ravi", skilled("medicine"), PENDING)],
      ["manual:doctrine", "manual:medicine"],
    );

    expect(
      schismTeachingLines(evenCurriculum(), teaching, { doctrine: 1, medicine: 1 }, false),
    ).toEqual([
      "During a schism medicine and doctrine could only be taught from their manuals: any apprentices trained that way would fall short of journeyman.",
    ]);
  });

  test("another journeyman keeps the skill taught; no hours, no line", () => {
    const teaching = teachingSources(ship.crew, []);

    expect(
      schismTeachingLines(
        allOn("doctrine"),
        { ...teaching, doctrine: { journeymen: 2, manual: false } },
        { doctrine: 1 },
        false,
      ),
    ).toEqual([]);
    expect(schismTeachingLines(allOn("engineering"), teaching, { doctrine: 1 }, false)).toEqual([]);
    expect(teachingDuringSchism(teaching, { doctrine: 1 }).doctrine).toEqual({
      journeymen: 0,
      manual: false,
    });
  });
});
