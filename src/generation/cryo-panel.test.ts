import { describe, expect, test } from "vitest";

import { createShip, type Person, type Ship, type SkillKind, type SleeperId } from "../sim";
import { FULL_ARCHIVE, type ArchiveRecordId } from "./archive";
import {
  birthControl,
  birthsLine,
  cryoLines,
  noApprenticesReason,
  wakeBox,
  wokenLines,
} from "./cryo-panel";
import { evenCurriculum, type Curriculum } from "./curriculum";
import { turnLede } from "./generation-turn";
import { describePace, refitsStall } from "./refit-panel";
import { wakeSleepers } from "./cryo";
import { skillChanges } from "./teaching";
import { passGeneration, type TurnChoices, type TurnOutcome } from "./turn";

const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

function choices(extra: Partial<TurnChoices> = {}): TurnChoices {
  return { curriculum: evenCurriculum(), kept: KEEP_THREE, ...extra };
}

function allOn(skill: SkillKind): Curriculum {
  return { engineering: 0, medicine: 0, agriculture: 0, history: 0, doctrine: 0, [skill]: 10 };
}

function without(ship: Ship, kind: SkillKind): Ship {
  return {
    ...ship,
    crew: ship.crew.map((member) => {
      if (member.skill?.kind === kind) {
        return { ...member, skill: null };
      }

      return member;
    }),
  };
}

function sleeperWith(ship: Ship, kind: SkillKind): SleeperId {
  const sleeper = ship.cryo.sleepers.find((candidate) => candidate.skill.kind === kind);

  if (sleeper === undefined) {
    throw new Error(`no ${kind} sleeper`);
  }

  return sleeper.id;
}

function findSeed(run: (seed: number) => TurnOutcome, isWanted: (outcome: TurnOutcome) => boolean) {
  for (let seed = 1; seed <= 10_000; seed += 1) {
    if (isWanted(run(seed))) {
      return seed;
    }
  }

  throw new Error("no seed found");
}

function person(id: number, age: number): Person {
  return { id: `crew-${id}`, name: `P${id}`, age, skill: null };
}

describe("the Cryo bank section", () => {
  test("a first turn: ten awake of eleven, the rooms' places, forty embryos", () => {
    expect(cryoLines(createShip(15), 0, 10)).toEqual({
      lifeSupport: "Life support: 10 of 11 places · rooms 11",
      full: null,
      sleepers:
        "A sleeper wakes before the years pass: they build, age and teach this turn's apprentices, if any are born. Each still frozen at the star: +20.",
      embryos: "Each birth thaws an embryo · 40 left · each still frozen at the star: +5.",
      lean: null,
    });
  });

  test("a staged wake fills the last place; built modules name their places", () => {
    const fresh = createShip(15);
    const ship: Ship = {
      ...fresh,
      bays: {
        "bay-1": { status: "built", module: "hydroponics-bay" },
        "bay-2": { status: "built", module: "school" },
        "bay-3": { status: "refitting", module: "air-scrubber", progress: 0.5 },
      },
    };

    expect(cryoLines(fresh, 1, 10)).toMatchObject({
      lifeSupport: "Life support: 11 of 11 places · 1 waking · rooms 11",
      full: "Life support is full: no one else can wake.",
    });
    expect(cryoLines(ship, 2, 10)).toMatchObject({
      lifeSupport: "Life support: 12 of 14 places · 2 waking · rooms 11 · hydroponics bay +3",
      full: null,
    });
  });

  test("a lean target warns, from seven down; an empty bank says no one can be born", () => {
    const fresh = createShip(15);
    const empty = { ...fresh, cryo: { ...fresh.cryo, embryos: 0 } };

    expect(cryoLines(fresh, 0, 8).lean).toBeNull();
    expect(cryoLines(fresh, 0, 7).lean).toBe(
      "A smaller crew keeps more embryos frozen, but one bad watch or turn can leave nobody awake.",
    );
    expect(cryoLines(empty, 0, 10).embryos).toBe("The embryo bank is empty: no one can be born.");
  });

  test("waking or leaving asleep the only engineer flips the refit pace and stall", () => {
    const ship = without(createShip(15), "engineering");
    const engineer = sleeperWith(ship, "engineering");
    const asleep = wakeSleepers(ship, []);
    const awake = wakeSleepers(ship, [engineer]);

    expect(describePace(ship)).toBe(describePace(asleep));
    expect(describePace(awake)).not.toBe(describePace(asleep));
    expect(describePace(awake)).toContain("journeyman");
    // Wake, then undo: the stall warning goes and comes back.
    expect([refitsStall(asleep), refitsStall(awake), refitsStall(wakeSleepers(ship, []))]).toEqual([
      true,
      false,
      true,
    ]);
  });

  test("a staged wake's checkbox stays enabled at full life support, so it can be undone", () => {
    const full = cryoLines(createShip(15), 1, 10).full;

    expect(full).not.toBeNull();
    expect(wakeBox(true, full)).toEqual({ disabled: false, describedBy: undefined });
    expect(wakeBox(false, full)).toEqual({ disabled: true, describedBy: "turn-cryo-full" });
    expect(wakeBox(false, null)).toEqual({ disabled: false, describedBy: undefined });
  });
});

describe("what the turn asks for", () => {
  const fresh = createShip(15);
  const approach = { ...fresh, distance: 0.4 };
  const empty = { ...fresh, cryo: { ...fresh.cryo, embryos: 0 } };
  // Refilled to 11 of 11 last turn: no place to wake into.
  const fullCrew = wakeSleepers(fresh, [fresh.cryo.sleepers[0]?.id ?? "sleeper-1"]);
  const noSleepers = { ...fresh, cryo: { ...fresh.cryo, sleepers: [] } };

  test("births: a refill stepper only when embryos can be thawed", () => {
    expect(birthControl(fresh)).toBe("refill");
    expect(birthControl(approach)).toBe("approach");
    expect(birthControl(empty)).toBe("empty");
    expect(birthControl({ ...empty, distance: 0.4 })).toBe("approach");
  });

  test("the curriculum gives way when no apprentices can come", () => {
    expect(noApprenticesReason(fresh, 10)).toBeNull();
    expect(noApprenticesReason(fresh, 0)).toBe(
      "The refill target is 0, so no one is born and there is no one to teach.",
    );
    expect(noApprenticesReason(fresh, 1)).toBe(
      "Anyone who survives already meets a refill target of 1, so no one is born and there is no one to teach.",
    );
    expect(noApprenticesReason(fresh, 2)).toBeNull();
    expect(noApprenticesReason(approach, 10)).toBe(
      "No one is born on the approach, so there is no one to teach.",
    );
    expect(noApprenticesReason(empty, 10)).toBe(
      "The embryo bank is empty, so no one is born and there is no one to teach.",
    );
  });

  test("the lede asks only for the decisions this turn has", () => {
    expect(turnLede(fresh, 10)).toBe(
      "Twenty years will pass before the next watch. Decide what this generation learns, and what the ship remembers.",
    );
    expect(turnLede(approach, 10)).toBe(
      "Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide who wakes for the landing, and what the ship remembers.",
    );
    expect(turnLede({ ...fullCrew, distance: 0.4 }, 10)).toBe(
      "Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide what the ship remembers.",
    );
    expect(turnLede({ ...noSleepers, distance: 0.4 }, 10)).toBe(
      "Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide what the ship remembers.",
    );
    expect(turnLede(empty, 10)).toBe(
      "Twenty years will pass before the next watch. No one can be born: decide who wakes, and what the ship remembers.",
    );
    expect(turnLede({ ...fullCrew, cryo: { ...fullCrew.cryo, embryos: 0 } }, 10)).toBe(
      "Twenty years will pass before the next watch. No one can be born: decide what the ship remembers.",
    );
    expect(turnLede(fresh, 0)).toBe(
      "Twenty years will pass before the next watch. At a refill target of 0 no one is born: decide who wakes, and what the ship remembers.",
    );
    expect(turnLede(fresh, 1)).toBe(
      "Twenty years will pass before the next watch. At a refill target of 1 no one is born: decide who wakes, and what the ship remembers.",
    );
    expect(turnLede(fresh, 2)).toBe(
      "Twenty years will pass before the next watch. Decide what this generation learns, and what the ship remembers.",
    );
  });
});

describe("the births line", () => {
  const ship = createShip(15);

  test("names how many embryos births thawed and what stopped them", () => {
    const refilled = passGeneration(ship, FULL_ARCHIVE, choices(), 1);
    const one = passGeneration(
      { ...ship, crew: ship.crew.slice(0, 1) },
      FULL_ARCHIVE,
      choices({ crewTarget: 2 }),
      findSeed(
        (seed) =>
          passGeneration(
            { ...ship, crew: ship.crew.slice(0, 1) },
            FULL_ARCHIVE,
            choices({ crewTarget: 2 }),
            seed,
          ),
        (outcome) => outcome.died.length === 0,
      ),
    );

    expect(birthsLine(refilled)).toBe(
      `${refilled.born.length} embryos thawed, ${40 - refilled.born.length} left: the crew reached the refill target.`,
    );
    expect(birthsLine(one)).toBe("1 embryo thawed, 39 left: the crew reached the refill target.");
  });

  test("says why no one was born", () => {
    const zero = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 0 }), 1);
    const approach = passGeneration({ ...ship, distance: 4 }, FULL_ARCHIVE, choices(), 1);
    const emptyShip = { ...ship, crew: [person(1, 20)], cryo: { ...ship.cryo, embryos: 0 } };
    const empty = passGeneration(
      emptyShip,
      FULL_ARCHIVE,
      choices(),
      findSeed(
        (seed) => passGeneration(emptyShip, FULL_ARCHIVE, choices(), seed),
        (outcome) => outcome.died.length === 0,
      ),
    );
    const above = passGeneration(ship, FULL_ARCHIVE, choices({ crewTarget: 3 }), 1);
    const deadShip = { ...ship, crew: [person(1, 85)] };
    const dead = passGeneration(
      deadShip,
      FULL_ARCHIVE,
      choices(),
      findSeed(
        (seed) => passGeneration(deadShip, FULL_ARCHIVE, choices(), seed),
        (outcome) => outcome.died.length === 1,
      ),
    );

    expect(birthsLine(zero)).toBe("No births: the refill target is 0.");
    expect(above.birthStop).toBe("target");
    expect(birthsLine(above)).toBe("No births: the crew already meets the refill target.");
    expect(birthsLine(approach)).toBe(
      "No children are born on the approach: 40 embryos stay frozen.",
    );
    expect(birthsLine(empty)).toBe("No births: the embryo bank is empty.");

    // A healthy crew at the target with an empty bank: the screen showed no
    // target, so the report doesn't credit one.
    const emptyFull = { ...ship, cryo: { ...ship.cryo, embryos: 0 } };
    const atTarget = passGeneration(
      emptyFull,
      FULL_ARCHIVE,
      choices(),
      findSeed(
        (seed) => passGeneration(emptyFull, FULL_ARCHIVE, choices(), seed),
        (outcome) => outcome.died.length === 0,
      ),
    );

    expect(atTarget.ship.crew.length).toBe(10);
    expect(atTarget.birthStop).toBe("embryos");
    expect(birthsLine(atTarget)).toBe("No births: the embryo bank is empty.");
    expect(birthsLine(dead)).toBe("No births: nobody was left to raise them.");
  });
});

describe("the Woken report", () => {
  // Doctrine is lost: nobody aboard holds it and its manual isn't kept.
  const ship = without(createShip(15), "doctrine");
  const wake = [sleeperWith(ship, "doctrine")];
  const name = ship.cryo.sleepers.find((sleeper) => sleeper.id === wake[0])?.name;
  const archive = FULL_ARCHIVE.filter((record) => record !== "manual:doctrine");
  const run = (seed: number, curriculum: Curriculum = allOn("doctrine")): TurnOutcome =>
    passGeneration(ship, archive, choices({ wake, curriculum }), seed);
  const changes = (outcome: TurnOutcome) =>
    skillChanges(
      { crew: ship.crew, archive },
      { crew: outcome.ship.crew, archive: outcome.archive },
    );

  test("a woken teacher who survives restores the skill", () => {
    const outcome = run(
      findSeed(
        run,
        (candidate) =>
          candidate.ship.crew.some((member) => member.id === "crew-11") &&
          candidate.born.length > 0,
      ),
    );

    const trained = outcome.born.filter((newborn) => newborn.skill?.kind === "doctrine").length;
    const apprentices = trained === 1 ? "1 doctrine apprentice" : `${trained} doctrine apprentices`;

    expect(trained).toBeGreaterThan(0);
    expect(wokenLines(outcome)).toEqual([
      `${name}, doctrine · survived the years · ${apprentices} trained · a journeyman holds doctrine.`,
    ]);
    expect(changes(outcome).restored).toEqual(["doctrine"]);
  });

  test("with another journeyman of the skill awake, the line counts apprentices without naming a teacher", () => {
    const fresh = createShip(15);
    // Old, so a seed where both teachers die is quick to find.
    const medic = { ...person(99, 70), skill: { kind: "medicine" as const, level: 0.8 } };
    const withMedic = { ...fresh, crew: [...fresh.crew.slice(1), medic] };
    const wakeMedic = [sleeperWith(withMedic, "medicine")];
    const runMedic = (seed: number): TurnOutcome =>
      passGeneration(
        withMedic,
        FULL_ARCHIVE,
        choices({ wake: wakeMedic, curriculum: allOn("medicine") }),
        seed,
      );
    // Both teachers die, so only the graduate holds medicine at the end.
    const outcome = runMedic(
      findSeed(
        runMedic,
        (candidate) =>
          candidate.died.some((death) => death.person.id === "crew-11") &&
          candidate.died.some((death) => death.person.id === "crew-99") &&
          candidate.born.filter((newborn) => newborn.skill?.kind === "medicine").length === 1,
      ),
    );
    const woken = outcome.woken[0];
    const death = outcome.died.find((other) => other.person.id === "crew-11");

    expect(outcome.teaching.medicine.journeymen).toBeGreaterThan(1);
    expect(wokenLines(outcome)).toEqual([
      `${woken?.name}, medicine · died at ${death?.ageAtDeath} · 1 medicine apprentice trained · a journeyman holds medicine.`,
    ]);
  });

  test("a woken teacher who dies with no apprentice of theirs leaves the skill lost", () => {
    const curriculum = allOn("engineering");
    const seed = findSeed(
      (candidate) => run(candidate, curriculum),
      (candidate) => candidate.died.some((death) => death.person.id === "crew-11"),
    );
    const outcome = run(seed, curriculum);
    const death = outcome.died.find((other) => other.person.id === "crew-11");

    expect(wokenLines(outcome)).toEqual([
      `${name}, doctrine · died at ${death?.ageAtDeath} · no journeyman holds doctrine now.`,
    ]);
    expect(changes(outcome).stillLost).toEqual(["doctrine"]);
    expect(changes(outcome).restored).toEqual([]);
  });
});
