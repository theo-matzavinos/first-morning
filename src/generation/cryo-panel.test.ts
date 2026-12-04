import { describe, expect, test } from "vitest";

import {
  afterTheRay,
  createShip,
  type Person,
  type Ship,
  type SkillKind,
  type SleeperId,
  type TargetKind,
} from "../sim";
import { FULL_ARCHIVE, keepCount, openingArchive, type ArchiveRecordId } from "./archive";
import {
  birthControl,
  birthsLine,
  birthSourceLines,
  cryoLines,
  damagedPodNote,
  damagedPodsNote,
  failingCause,
  podReportLines,
  forcedWakes,
  noApprenticesReason,
  missedPodLines,
  podAnswerRefusals,
  type PodDraft,
  repairLabel,
  stepperNote,
  wakeableCount,
  wakeBox,
  wokenLines,
} from "./cryo-panel";
import { evenCurriculum, type Curriculum } from "./curriculum";
import { noDeathsLine, turnLede } from "./generation-turn";
import { describePace, refitsStall } from "./refit-panel";
import { wakeRefusal, wakeSleepers } from "./cryo";
import { expeditionOffers, expeditionRefusal } from "./expedition";
import {
  failingPods,
  podChoicesRefusal,
  settlePods,
  type PodChoice,
  type PodChoices,
} from "./pods";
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
  return {
    id: `crew-${id}`,
    name: `P${id}`,
    age,
    skill: null,
    origin: "shipborn",
    integrated: true,
  };
}

describe("wakeable sleepers", () => {
  test("counts the banked sleepers, up to life support's free places", () => {
    const fresh = createShip(15);
    const lone = { ...fresh, crew: fresh.crew.slice(0, 1) };
    const full = wakeSleepers(fresh, [fresh.cryo.sleepers[0]?.id ?? "sleeper-1"]);

    expect(wakeableCount(fresh)).toBe(1);
    expect(wakeableCount(lone)).toBe(fresh.cryo.sleepers.length);
    expect(wakeableCount(full)).toBe(0);
    expect(wakeableCount({ ...lone, cryo: { ...lone.cryo, sleepers: [] } })).toBe(0);
  });
});

describe("the Cryo bank section", () => {
  test("a first turn: ten awake of eleven, the rooms' places, forty embryos", () => {
    expect(cryoLines(createShip(15), 0, 10, "embryos")).toEqual({
      lifeSupport: "Life support: 10 of 11 places · rooms 11",
      full: null,
      sleepers:
        "A sleeper wakes before the years pass and ages this turn. They wake earthborn. An engineer can build, and a sleeper can teach their skill where the curriculum gives it hours; during a schism, anyone left unintegrated does neither (see Integration). Each still frozen at the star: +20.",
      embryos: "Each embryo birth thaws one embryo; each still frozen at the star: +5.",
      lean: null,
    });
  });

  test("after the ray: five awake of seven places, the rooms that give none named", () => {
    const opening = afterTheRay(createShip(15), 15);

    expect(cryoLines(opening, 0, 7, "embryos").lifeSupport).toBe(
      "Life support: 5 of 7 places · rooms 7 · hydroponics and medbay offline",
    );
    expect(cryoLines(opening, 2, 7, "embryos")).toMatchObject({
      lifeSupport:
        "Life support: 7 of 7 places · 2 waking · rooms 7 · hydroponics and medbay offline",
      full: "Life support is full: no one else can wake.",
    });
  });

  test("a repaired room awaiting commissioning is named apart from the offline ones", () => {
    const opening = afterTheRay(createShip(15), 15);
    const waiting: Ship = {
      ...opening,
      roomCondition: { ...opening.roomCondition, medbay: { status: "awaiting-commission" } },
    };

    expect(cryoLines(waiting, 0, 7, "embryos").lifeSupport).toBe(
      "Life support: 5 of 7 places · rooms 7 · hydroponics offline · medbay awaits commissioning",
    );

    const both: Ship = {
      ...waiting,
      roomCondition: { ...waiting.roomCondition, hydroponics: { status: "awaiting-commission" } },
    };

    expect(cryoLines(both, 0, 7, "embryos").lifeSupport).toBe(
      "Life support: 5 of 7 places · rooms 7 · hydroponics and medbay await commissioning",
    );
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

    expect(cryoLines(fresh, 1, 10, "embryos")).toMatchObject({
      lifeSupport: "Life support: 11 of 11 places · 1 waking · rooms 11",
      full: "Life support is full: no one else can wake.",
    });
    expect(cryoLines(ship, 2, 10, "embryos")).toMatchObject({
      lifeSupport: "Life support: 12 of 14 places · 2 waking · rooms 11 · hydroponics bay +3",
      full: null,
    });
  });

  test("a lean target warns, from seven down; the embryo line follows the source", () => {
    const fresh = createShip(15);
    const empty = { ...fresh, cryo: { ...fresh.cryo, embryos: 0 } };

    expect(cryoLines(fresh, 0, 8, "embryos").lean).toBeNull();
    expect(cryoLines(fresh, 0, 7, "embryos").lean).toBe(
      "A smaller crew keeps more embryos frozen, but one bad watch or turn can leave nobody awake.",
    );
    expect(cryoLines(fresh, 0, 7, "natural").lean).toBe(
      "With a smaller crew, one bad watch or turn can leave nobody awake.",
    );
    expect(cryoLines(fresh, 0, 10, "natural").embryos).toBe(
      "Natural births thaw no embryos; each still frozen at the star: +5.",
    );
    expect(cryoLines(empty, 0, 10, "natural").embryos).toBe("No embryos will count at the star.");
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
    const full = cryoLines(createShip(15), 1, 10, "embryos").full;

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

  test("births: a refill stepper except on the approach, an empty bank included", () => {
    expect(birthControl(fresh)).toBe("refill");
    expect(birthControl(approach)).toBe("approach");
    expect(birthControl(empty)).toBe("refill");
    expect(birthControl({ ...empty, distance: 0.4 })).toBe("approach");
  });

  test("the curriculum gives way when no apprentices can come", () => {
    expect(noApprenticesReason(fresh, 10, "embryos", 10)).toBeNull();
    expect(noApprenticesReason(fresh, 0, "embryos", 10)).toBe(
      "The refill target is 0, so no one is born and there is no one to teach.",
    );
    expect(noApprenticesReason(fresh, 1, "natural", 10)).toBe(
      "Anyone who survives already meets a refill target of 1, so no one is born and there is no one to teach.",
    );
    expect(noApprenticesReason(fresh, 2, "embryos", 10)).toBeNull();
    expect(noApprenticesReason(fresh, 2, "natural", 10)).toBe(
      "Natural births need 2 adults, who already meet a refill target of 2, so no one is born and there is no one to teach.",
    );
    expect(noApprenticesReason(fresh, 3, "natural", 2)).toBeNull();
    expect(noApprenticesReason(fresh, 10, "natural", 1)).toBe(
      "Natural births need 2 adults, so no one is born and there is no one to teach.",
    );
    expect(noApprenticesReason(fresh, 10, "embryos", 1)).toBeNull();
    expect(noApprenticesReason(approach, 10, "natural", 1)).toBe(
      "No one is born on the approach, so there is no one to teach.",
    );
    // An empty bank still brings natural births.
    expect(noApprenticesReason(empty, 10, "natural", 10)).toBeNull();
  });

  test("each source option says what it costs and risks this turn", () => {
    const narrow = { ...fresh, genePool: 32 };
    const failing = { ...fresh, genePool: 12 };

    expect(birthSourceLines(fresh, 10, 10)).toEqual({
      embryos: "Thaw embryos · 40 left · +4 each, up to 100 · always healthy",
      natural: "Natural births · no embryo · −4 each, down to 0 · healthy this turn",
      embryoRefusal: null,
      parents: "2 adults must survive the years for natural births.",
    });
    // At the bounds the pool can't move further; the risk still shows.
    expect(birthSourceLines({ ...fresh, genePool: 100 }, 10, 10).embryos).toBe(
      "Thaw embryos · 40 left · always healthy · the pool is already at 100",
    );
    expect(birthSourceLines({ ...fresh, genePool: 0 }, 10, 10).natural).toBe(
      "Natural births · no embryo · the pool is already at 0 · 3 in 4 die in childhood this turn",
    );
    expect(birthSourceLines(narrow, 10, 10).natural).toBe(
      "Natural births · no embryo · −4 each, down to 0 · 1 in 2 die in childhood this turn",
    );
    expect(birthSourceLines(failing, 10, 10).natural).toBe(
      "Natural births · no embryo · −4 each, down to 0 · 3 in 4 die in childhood this turn",
    );
    expect(birthSourceLines(fresh, 10, 2).parents).toBe(
      "Every adult awake must survive the years for natural births.",
    );
    // No natural births at target 2 or with one awake; no births at all at 1.
    expect(birthSourceLines(fresh, 2, 10)).toMatchObject({
      embryos: "Thaw embryos · 40 left · +4 each, up to 100 · always healthy",
      natural: "Natural births · no embryo · no natural births this turn",
      parents: null,
    });
    expect(birthSourceLines(fresh, 10, 1).natural).toBe(
      "Natural births · no embryo · no natural births this turn",
    );
    expect(birthSourceLines(fresh, 1, 10).embryos).toBe(
      "Thaw embryos · 40 left · no embryo births this turn",
    );
    expect(birthSourceLines(empty, 10, 10)).toMatchObject({
      embryos: "Thaw embryos · 0 left · no embryo births this turn",
      embryoRefusal: "The embryo bank is empty.",
    });
    // On the approach the whole fieldset is disabled; nothing is refused.
    expect(birthSourceLines({ ...empty, distance: 0.4 }, 10, 10)).toMatchObject({
      embryos: "Thaw embryos · 0 left · no embryo births this turn",
      natural: "Natural births · no embryo · no natural births this turn",
      embryoRefusal: null,
      parents: null,
    });
  });

  test("the stepper's note names the targets that bring no births from the source", () => {
    expect(stepperNote("embryos")).toBe(
      "0 or 1: no births, since anyone who survives meets 1. Nobody is put back to sleep.",
    );
    expect(stepperNote("natural")).toBe(
      "0 to 2: no natural births, since the 2 adults they need already meet it. Nobody is put back to sleep.",
    );
  });

  test("the lede asks only for the decisions this turn has", () => {
    expect(turnLede(fresh, 10, "embryos", 10)).toBe(
      "Twenty years will pass before the next watch. Decide what this generation learns, and what the ship remembers.",
    );
    expect(turnLede(approach, 10, "embryos", 10)).toBe(
      "Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide who wakes for the landing, and what the ship remembers.",
    );
    expect(turnLede({ ...fullCrew, distance: 0.4 }, 10, "embryos", 11)).toBe(
      "Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide what the ship remembers.",
    );
    expect(turnLede({ ...noSleepers, distance: 0.4 }, 10, "embryos", 10)).toBe(
      "Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide what the ship remembers.",
    );
    expect(turnLede(empty, 10, "natural", 10)).toBe(
      "Twenty years will pass before the next watch. Decide what this generation learns, and what the ship remembers.",
    );
    expect(turnLede(fresh, 10, "natural", 1)).toBe(
      "Twenty years will pass before the next watch. Natural births need 2 adults, so no one is born: decide who wakes, and what the ship remembers.",
    );
    expect(
      turnLede({ ...fullCrew, cryo: { ...fullCrew.cryo, embryos: 0 } }, 2, "natural", 11),
    ).toBe(
      "Twenty years will pass before the next watch. At a refill target of 2 no one is born: decide what the ship remembers.",
    );
    expect(turnLede(fresh, 0, "embryos", 10)).toBe(
      "Twenty years will pass before the next watch. At a refill target of 0 no one is born: decide who wakes, and what the ship remembers.",
    );
    expect(turnLede(fresh, 1, "embryos", 10)).toBe(
      "Twenty years will pass before the next watch. At a refill target of 1 no one is born: decide who wakes, and what the ship remembers.",
    );
    expect(turnLede(fresh, 2, "embryos", 10)).toBe(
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
    // An empty bank turns to natural births, which a lone survivor can't have.
    expect(empty.birthSource).toBe("natural");
    expect(birthsLine(empty)).toBe("No births: natural births need 2 adults to survive the years.");

    // A healthy crew at the target with an empty bank: natural births would
    // have refilled it, so the target is the reason.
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
    expect(atTarget.birthStop).toBe("target");
    expect(birthsLine(atTarget)).toBe("No births: the crew already meets the refill target.");
    expect(birthsLine(dead)).toBe("No births: nobody was left to raise them.");
  });

  test("natural births say how many joined and that the refill counts those who died young", () => {
    const young: Person[] = [];

    for (let id = 1; id <= 6; id += 1) {
      young.push(person(id, 20));
    }

    const natural = choices({ birthSource: "natural" });
    const run = (genePool: number) => (seed: number) =>
      passGeneration({ ...ship, crew: young, genePool }, FULL_ARCHIVE, natural, seed);
    const healthy = run(60)(findSeed(run(60), (outcome) => outcome.died.length === 0));
    const oneLost = run(32)(
      findSeed(run(32), (outcome) => outcome.died.length === 0 && outcome.diedYoung.length === 1),
    );
    const someLost = run(32)(
      findSeed(run(32), (outcome) => outcome.died.length === 0 && outcome.diedYoung.length === 3),
    );

    expect(birthsLine(healthy)).toBe(
      "4 natural births, 4 joined the crew; no embryos thawed, 40 left: the crew reached the refill target.",
    );
    expect(birthsLine(oneLost)).toBe(
      "4 natural births, 3 joined the crew; the refill counts the child who died in childhood: births stopped at the refill target.",
    );
    expect(birthsLine(someLost)).toBe(
      "4 natural births, 1 joined the crew; the refill counts the 3 who died in childhood: births stopped at the refill target.",
    );
  });

  test("natural births that fill life support with children lost say births stopped at the limit", () => {
    const eight: Person[] = [];

    for (let id = 1; id <= 8; id += 1) {
      eight.push(person(id, 20));
    }

    const run = (seed: number) =>
      passGeneration(
        { ...ship, crew: eight, genePool: 12 },
        FULL_ARCHIVE,
        choices({ birthSource: "natural", crewTarget: 11 }),
        seed,
      );
    const allLost = run(
      findSeed(run, (outcome) => outcome.died.length === 0 && outcome.born.length === 0),
    );

    expect(allLost.birthStop).toBe("capacity");
    expect(allLost.ship.crew).toHaveLength(8);
    expect(birthsLine(allLost)).toBe(
      "3 natural births, 0 joined the crew; the refill counts the 3 who died in childhood: births stopped at the life support limit.",
    );
    expect(noDeathsLine(allLost)).toBe("No one in the crew died.");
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

describe("a failing pod's answers", () => {
  // Run 1's ray damages pods 1, 2 and 5; turn seed 19 fails all three and
  // offers a target. Five awake, so life support has two places.
  const RUN = 1;
  const ALL_THREE = 19;
  const ANSWERS: readonly PodChoice[] = ["wake", "repair", "let-go"];

  function opening(fuel = 10_000): Ship {
    const ship = afterTheRay(createShip(RUN), RUN);

    return { ...ship, resources: { ...ship.resources, fuel } };
  }

  function target(): TargetKind {
    const offer = expeditionOffers(ALL_THREE)[0];

    if (offer === undefined) {
      throw new Error("no target in range");
    }

    return offer;
  }

  function draft(extra: Partial<PodDraft> = {}): PodDraft {
    return { wake: [], pods: {}, expedition: null, burn: "coast", ...extra };
  }

  test("a wake needs a place after the elective and the other forced wakes", () => {
    const ship = opening();

    expect(failingPods(ship, ALL_THREE)).toEqual(["sleeper-1", "sleeper-2", "sleeper-5"]);

    const oneEach = draft({ wake: ["sleeper-3"], pods: { "sleeper-1": "wake" } });

    expect(podAnswerRefusals(ship, ALL_THREE, "sleeper-2", oneEach).wake).toBe(
      "Life support is full: no place to wake them.",
    );
    // The pod's own answer is set aside, so keeping or replacing it is free.
    expect(podAnswerRefusals(ship, ALL_THREE, "sleeper-1", oneEach).wake).toBeNull();

    const twoForced = draft({ pods: { "sleeper-1": "wake", "sleeper-2": "wake" } });

    expect(podAnswerRefusals(ship, ALL_THREE, "sleeper-5", twoForced).wake).not.toBeNull();
    expect(podAnswerRefusals(ship, ALL_THREE, "sleeper-2", twoForced).wake).toBeNull();
    expect(forcedWakes(["sleeper-1", "sleeper-2", "sleeper-5"], twoForced.pods)).toBe(2);
  });

  // One test per case, so a wrong refusal can't hide the allowance after it.
  describe("a repair needs its fuel after the other repairs and the expedition, and says what took it", () => {
    const cases: [number, Partial<PodDraft>, string | null][] = [
      [299, {}, "Repair needs 300 fuel; the ship holds 299."],
      [300, {}, null],
      [799, { expedition: target() }, "Repair needs 300 fuel; the expedition takes 500 of 799."],
      [800, { expedition: target() }, null],
      [
        599,
        { pods: { "sleeper-1": "repair" } },
        "Repair needs 300 fuel; the other repair takes 300 of 599.",
      ],
      [
        899,
        { pods: { "sleeper-1": "repair", "sleeper-2": "repair" } },
        "Repair needs 300 fuel; the other repairs take 600 of 899.",
      ],
      [
        1399,
        { pods: { "sleeper-1": "repair", "sleeper-2": "repair" }, expedition: target() },
        "Repair needs 300 fuel; the expedition and the other repairs take 1100 of 1399.",
      ],
      [
        1400,
        { pods: { "sleeper-1": "repair", "sleeper-2": "repair" }, expedition: target() },
        null,
      ],
      [1199, { burn: "push" }, "Repair needs 300 fuel; the push takes 900 of 1199."],
      [1200, { burn: "push" }, null],
      [
        1399,
        { burn: "cruise", expedition: target(), pods: { "sleeper-1": "repair" } },
        "Repair needs 300 fuel; the expedition, the cruise and the other repair take 1100 of 1399.",
      ],
      [1400, { burn: "cruise", expedition: target(), pods: { "sleeper-1": "repair" } }, null],
    ];

    test.each(cases)("%i fuel, %j: %s", (fuel, extra, reason) => {
      expect(podAnswerRefusals(opening(fuel), ALL_THREE, "sleeper-5", draft(extra)).repair).toBe(
        reason,
      );
    });
  });

  // Pod 1's repair was paid last turn and its splice missed: it fails again.
  function awaitingOne(fuel: number): Ship {
    const ship = opening(fuel);

    return {
      ...ship,
      cryo: {
        ...ship.cryo,
        sleepers: ship.cryo.sleepers.map((sleeper) => {
          if (sleeper.id === "sleeper-1") {
            return { ...sleeper, pod: "awaiting-splice" as const };
          }

          return sleeper;
        }),
      },
    };
  }

  test("a repair already paid costs nothing, is never refused for fuel and takes none from another repair", () => {
    expect(failingPods(awaitingOne(0), ALL_THREE)).toEqual(["sleeper-1", "sleeper-2", "sleeper-5"]);
    expect(podAnswerRefusals(awaitingOne(0), ALL_THREE, "sleeper-1", draft()).repair).toBeNull();

    const both = draft({ pods: { "sleeper-1": "repair" } });

    expect(podAnswerRefusals(awaitingOne(300), ALL_THREE, "sleeper-5", both).repair).toBeNull();
    expect(podAnswerRefusals(awaitingOne(299), ALL_THREE, "sleeper-5", both).repair).toBe(
      "Repair needs 300 fuel; the ship holds 299.",
    );
  });

  test("the repair answer names its cost, or that it is already paid", () => {
    expect(repairLabel({ pod: "damaged" })).toBe("Repair the pod · 300 fuel");
    expect(repairLabel({ pod: "awaiting-splice" })).toBe("Repair the pod · already paid");
  });

  test("letting go is never refused", () => {
    const full = draft({ wake: ["sleeper-3", "sleeper-4"], expedition: target() });

    expect(podAnswerRefusals(opening(0), ALL_THREE, "sleeper-1", full)["let-go"]).toBeNull();
  });

  // A helper invariant: staging an answer or a target only when these
  // refusals accept it, in either order, leaves a draft the turn's own checks
  // accept, whichever came first holding. The screen's wiring of the same
  // rules (handlers, radios, Pass) is proven in the browser run.
  test("answers and a target staged by the refusals in either order leave a draft the turn's checks accept", () => {
    const failing = ["sleeper-1", "sleeper-2", "sleeper-5"] as const;
    const wanted: PodChoices[] = [];

    for (const first of ANSWERS) {
      for (const second of ANSWERS) {
        for (const third of ANSWERS) {
          wanted.push({ "sleeper-1": first, "sleeper-2": second, "sleeper-5": third });
        }
      }
    }

    for (const fuel of [299, 600, 799, 1100, 1399]) {
      for (const isTargetFirst of [true, false]) {
        for (const answers of wanted) {
          const ship = opening(fuel);
          let staged: PodDraft = draft({ wake: ["sleeper-3"] });

          function chooseTarget(): void {
            const settledShip = settlePods(ship, ALL_THREE, staged.pods, staged.wake).ship;

            if (expeditionRefusal(settledShip, ALL_THREE, target()) === null) {
              staged = { ...staged, expedition: target() };
            }
          }

          if (isTargetFirst) {
            chooseTarget();
          }

          for (const id of failing) {
            let choice = answers[id] ?? "let-go";

            if (podAnswerRefusals(ship, ALL_THREE, id, staged)[choice] !== null) {
              choice = "let-go";
            }

            staged = { ...staged, pods: { ...staged.pods, [id]: choice } };
          }

          if (!isTargetFirst) {
            chooseTarget();
          }

          const settled = settlePods(ship, ALL_THREE, staged.pods, staged.wake);
          let reason =
            podChoicesRefusal(ship, ALL_THREE, staged.pods, staged.wake) ??
            wakeRefusal(settled.ship, settled.wake);

          if (reason === null && staged.expedition !== null) {
            reason = expeditionRefusal(settled.ship, ALL_THREE, staged.expedition);
          }

          expect(reason, `${fuel} fuel, ${JSON.stringify(staged)}`).toBeNull();
        }
      }
    }
  });

  // The note functions' text; the rows and the Cryo note render them
  // (browser run).
  test("the damaged-pod notes state the odds, the panel's note whatever is failing", () => {
    expect(damagedPodNote()).toBe("pod damaged: 1 in 2 a turn to fail");
    expect(damagedPodsNote()).toBe(
      "The ray damaged some pods. Each pod damaged, or repaired and awaiting its splice, has a 1 in 2 chance to fail every turn, the approach included, and fails for certain if its alarm ran out in the last watch: then its sleeper wakes now, the pod is repaired (300 fuel, or nothing if its repair is already paid), or the sleeper is let go. A repaired pod is sound once an engineer splices it in the next watch; until then it can fail again, and repairing it again costs nothing.",
    );
    expect(damagedPodsNote(true)).toBe(
      "The ray damaged some pods. Each pod damaged, or repaired and awaiting its splice, has a 1 in 2 chance to fail every turn, the approach included, and fails for certain if its alarm ran out in the last watch: then its sleeper wakes now, the pod is repaired (300 fuel, or nothing if its repair is already paid), or the sleeper is let go. No watch follows to splice a repaired pod: its sleeper reaches the star in it.",
    );
  });
});

// The failing row's legend reads "Pod 3 is failing" plus this.
test("a failing row names a missed splice and an alarm run out, alone or together", () => {
  expect(failingCause({ pod: "damaged", alarmRanOut: false })).toBe("");
  expect(failingCause({ pod: "awaiting-splice", alarmRanOut: false })).toBe(
    " again, its splice missed",
  );
  expect(failingCause({ pod: "damaged", alarmRanOut: true })).toBe(
    " after its alarm ran out last watch",
  );
  expect(failingCause({ pod: "awaiting-splice", alarmRanOut: true })).toBe(
    " again after its splice was missed and its alarm ran out last watch",
  );
});

describe("the Failing pods report", () => {
  test("names each failed pod and what became of its sleeper, in bank order", () => {
    // Run 1's turn seed 19 fails pods 1, 2 and 5.
    const ship = afterTheRay(createShip(1), 1);
    const archive = openingArchive(ship);
    const [one, two, , , five] = ship.cryo.sleepers;
    const base: TurnChoices = {
      curriculum: evenCurriculum(),
      kept: archive.slice(0, keepCount(archive, ship.bays)),
      crewTarget: 0,
    };
    const outcome = passGeneration(
      ship,
      archive,
      { ...base, pods: { "sleeper-5": "let-go", "sleeper-1": "wake", "sleeper-2": "repair" } },
      19,
    );

    expect(podReportLines(outcome)).toEqual([
      `Pod 1 failed. ${one?.name} was woken.`,
      `Pod 2 failed and was repaired for 300 fuel; ${two?.name} sleeps on, and it awaits its splice in the next watch.`,
      `Pod 5 failed. ${five?.name} was let go and died in it.`,
    ]);

    // A sleeper let go died, so with no crew death the Died section doesn't
    // say no one died; without a let-go it does.
    const noCrewDeaths = { ...outcome, died: [], diedYoung: [] };

    expect(noDeathsLine(noCrewDeaths)).toBe("No one in the crew died.");
    expect(
      noDeathsLine({
        ...noCrewDeaths,
        pods: noCrewDeaths.pods.filter((pod) => pod.choice !== "let-go"),
      }),
    ).toBe("No one died.");
    // Turn seed 2 fails none: no section.
    expect(podReportLines(passGeneration(ship, archive, base, 2))).toEqual([]);
  });

  test("a pod repaired again is already paid, and on the approach reaches the star awaiting its splice", () => {
    const opening = afterTheRay(createShip(1), 1);
    const ship: Ship = {
      ...opening,
      cryo: {
        ...opening.cryo,
        sleepers: opening.cryo.sleepers.map((sleeper) => {
          if (sleeper.id === "sleeper-2") {
            return { ...sleeper, pod: "awaiting-splice" as const };
          }

          return sleeper;
        }),
      },
    };
    const archive = openingArchive(ship);
    const [, two] = ship.cryo.sleepers;
    const outcome = passGeneration(
      ship,
      archive,
      {
        curriculum: evenCurriculum(),
        kept: archive.slice(0, keepCount(archive, ship.bays)),
        crewTarget: 0,
        pods: { "sleeper-1": "let-go", "sleeper-2": "repair", "sleeper-5": "let-go" },
      },
      19,
    );

    expect(podReportLines(outcome)[1]).toBe(
      `Pod 2 failed again, its splice missed last watch. It was repaired, its repair already paid; ${two?.name} sleeps on, and it awaits its splice in the next watch.`,
    );
    expect(podReportLines(outcome, true)[1]).toBe(
      `Pod 2 failed again, its splice missed last watch. It was repaired, its repair already paid; ${two?.name} sleeps on, and it reaches the star awaiting its splice.`,
    );
    // Its failure says the miss, so it isn't named again with the pods that held.
    expect(missedPodLines(ship, outcome)).toEqual([]);
  });

  // Run 1's ship with these pods' repairs paid and their splices missed.
  function missedPods(ids: readonly SleeperId[]): Ship {
    const opening = afterTheRay(createShip(1), 1);

    return {
      ...opening,
      cryo: {
        ...opening.cryo,
        sleepers: opening.cryo.sleepers.map((sleeper) => {
          if (ids.includes(sleeper.id)) {
            return { ...sleeper, pod: "awaiting-splice" as const };
          }

          return sleeper;
        }),
      },
    };
  }

  test("a missed pod that fails again and is woken or let go says the miss", () => {
    const ship = missedPods(["sleeper-1", "sleeper-5"]);
    const archive = openingArchive(ship);
    const [one, , , , five] = ship.cryo.sleepers;
    const outcome = passGeneration(
      ship,
      archive,
      {
        curriculum: evenCurriculum(),
        kept: archive.slice(0, keepCount(archive, ship.bays)),
        crewTarget: 0,
        pods: { "sleeper-1": "wake", "sleeper-2": "let-go", "sleeper-5": "let-go" },
      },
      19,
    );

    expect(podReportLines(outcome)).toEqual([
      `Pod 1 failed again, its splice missed last watch. ${one?.name} was woken.`,
      `Pod 2 failed. ${ship.cryo.sleepers[1]?.name} was let go and died in it.`,
      `Pod 5 failed again, its splice missed last watch. ${five?.name} was let go and died in it.`,
    ]);
    expect(missedPodLines(ship, outcome)).toEqual([]);
  });

  test("a missed pod that held still awaits its splice; one woken from needs none", () => {
    // Pods 3 and 4 were repaired and missed; turn seed 27 fails no pod.
    const ship = missedPods(["sleeper-3", "sleeper-4"]);
    const archive = openingArchive(ship);
    const four = ship.cryo.sleepers[3];
    const base: TurnChoices = {
      curriculum: evenCurriculum(),
      kept: archive.slice(0, keepCount(archive, ship.bays)),
      crewTarget: 0,
    };
    const outcome = passGeneration(ship, archive, { ...base, wake: ["sleeper-4"] }, 27);

    expect(outcome.pods).toEqual([]);
    expect(missedPodLines(ship, outcome)).toEqual([
      "Pod 3 still awaits its splice: last watch's crew didn't get to it. It awaits its splice in the next watch.",
      `Pod 4's splice was missed last watch, but ${four?.name} was woken from it: it needs none now.`,
    ]);
    expect(missedPodLines(ship, outcome, true)[0]).toBe(
      "Pod 3 still awaits its splice: last watch's crew didn't get to it. No watch follows to splice it.",
    );
    expect(missedPodLines(ship, passGeneration(ship, archive, base, 27))).toHaveLength(2);
  });
});
