import { describe, expect, test } from "vitest";

import { evenCurriculum } from "../generation/curriculum";
import type { Archive } from "../generation/archive";
import { passGeneration, type TurnOutcome } from "../generation/turn";
import {
  afterTheRay,
  BRAKING_RESERVE,
  createShip,
  type Person,
  type Ship,
  type SkillKind,
  type SleeperId,
} from "../sim";
import { writeEpilogue } from "./epilogue";
import { withSoundPods } from "../sim/testing";

// People with one skill each at a level; ids and names from a fresh ship's.
function crewOf(skills: readonly [SkillKind | null, number][]): Person[] {
  return skills.map(([kind, level], index) => ({
    id: `crew-${index + 1}`,
    name: `Crew ${index + 1}`,
    age: 20,
    skill: kind === null ? null : { kind, level },
    origin: "shipborn" as const,
    integrated: true,
  }));
}

// Ten aboard: engineering and medicine journeymen, an agriculture apprentice,
// the rest children.
const TEN = crewOf([
  ["engineering", 0.8],
  ["engineering", 0.6],
  ["medicine", 0.7],
  ["agriculture", 0.3],
  [null, 0],
  [null, 0],
  [null, 0],
  [null, 0],
  [null, 0],
  [null, 0],
]);

// The vault emptied, unless `changes` sets it: these cases are about the rest
// of the ship; the frozen cargo has its own below.
const EMPTY_VAULT: Ship["cryo"] = { sleepers: [], embryos: 0 };

function shipWith(fuel: number, changes: Partial<Ship> = {}): Ship {
  const fresh = createShip(11);

  return {
    ...fresh,
    crew: TEN,
    cryo: EMPTY_VAULT,
    ...changes,
    resources: { ...fresh.resources, fuel },
  };
}

const BAYS_SAMPLE: Ship["bays"] = {
  "bay-1": { status: "built", module: "school" },
  "bay-2": { status: "built", module: "air-scrubber" },
  "bay-3": { status: "refitting", module: "hydroponics-bay", progress: 0.5 },
};

const AGRICULTURE_ONLY: Archive = ["manual:agriculture"];

const FULL: Archive = [
  "manual:engineering",
  "manual:medicine",
  "manual:agriculture",
  "manual:history",
  "manual:doctrine",
  "earth-culture",
];

describe("writeEpilogue", () => {
  test("arrived: the plan's sample, in full", () => {
    expect(writeEpilogue(shipWith(6240, { bays: BAYS_SAMPLE }), AGRICULTURE_ONLY, 6)).toEqual({
      ending: "arrived",
      fuel: 6240,
      heading: "They arrived.",
      score: {
        terms: [
          { kind: "crew", count: 10, each: 10, points: 100 },
          { kind: "skills", count: 2, each: 30, points: 60 },
          { kind: "archive", count: 1, each: 60, points: 60 },
          { kind: "sleepers", count: 0, each: 20, points: 0 },
          { kind: "embryos", count: 0, each: 5, points: 0 },
        ],
        delivered: 220,
        grade: "clean",
        multiplier: 1,
        total: 220,
      },
      paragraphs: [
        "In year 120 the ship turned and burned for the star, and the fuel held. It braked into a low orbit with 5440 to spare.",
        "They landed ten. The lander made every trip it needed.",
        "They kept engineering and medicine in living hands, and agriculture in the archive alone. History and doctrine did not reach the new world.",
        "The archive kept the agriculture manual and lost the songs of Earth.",
        "In the bays they left a school and an air scrubber, and a hydroponics bay half built.",
        "The vault was empty.",
        "The lander came down on the first morning.",
      ],
    });
  });

  test("overshot: the plan's sample, in full", () => {
    // Engineering and medicine with journeymen, nothing in the archive alone.
    expect(writeEpilogue(shipWith(160, { bays: BAYS_SAMPLE }), ["earth-culture"], 6)).toEqual({
      ending: "overshot",
      fuel: 160,
      heading: "The star went by.",
      score: null,
      paragraphs: [
        "In year 120 the ship turned to brake, 640 fuel short. It slowed, but not enough.",
        "Ten aboard watched the star grow bright and fall behind.",
        "They carried engineering and medicine on into the dark.",
        "The vault was empty.",
        "The ship went on, quiet, carrying them.",
      ],
    });
  });

  test.each([
    [BRAKING_RESERVE, "arrived", "It braked into a long, ragged orbit with nothing to spare."],
    [
      BRAKING_RESERVE + 0.4,
      "arrived",
      "It braked into a long, ragged orbit with under 1 to spare.",
    ],
    [BRAKING_RESERVE - 0.4, "overshot", "the ship turned to brake, under 1 fuel short."],
    [BRAKING_RESERVE - 1, "overshot", "the ship turned to brake, 1 fuel short."],
  ])("fuel %d is %s", (fuel, ending, line) => {
    const text = writeEpilogue(shipWith(fuel), AGRICULTURE_ONLY, 6);

    expect(text.ending).toBe(ending);
    expect(text.fuel).toBe(fuel);
    expect(text.paragraphs[0]).toContain(line);
  });

  test("the shortfall rounds up against the floored fuel in the facts line", () => {
    const text = writeEpilogue(shipWith(181.5), AGRICULTURE_ONLY, 6);

    expect(text.paragraphs[0]).toContain("the ship turned to brake, 619 fuel short.");
    expect(text.fuel).toBe(181.5);
  });

  test("a dry tank says so instead of a shortfall", () => {
    expect(writeEpilogue(shipWith(0), AGRICULTURE_ONLY, 6).paragraphs[0]).toBe(
      "In year 120 the ship turned to brake, and the tank was dry. It could not slow at all.",
    );
  });

  test.each([
    [4_100, "a low orbit", "The lander made every trip it needed."],
    [2_600, "a wide, slow orbit", "The lander left some cargo aboard."],
    [800, "a long, ragged orbit", "The lander came down hard, and not every trip was made."],
  ])(
    "fuel %d: the orbit and, with someone aboard, the landing follow the grade",
    (fuel, orbit, landing) => {
      const crewed = writeEpilogue(shipWith(fuel), AGRICULTURE_ONLY, 6);
      const uncrewed = writeEpilogue(shipWith(fuel, { crew: [] }), AGRICULTURE_ONLY, 6);

      expect(crewed.paragraphs[0]).toContain(`It braked into ${orbit} with`);
      expect(crewed.paragraphs[1]).toBe(`They landed ten. ${landing}`);
      expect(uncrewed.paragraphs[0]).toContain(`It braked into ${orbit} with`);
      expect(uncrewed.paragraphs.join(" ")).not.toContain("The lander");
      expect(uncrewed.score).toBeNull();
    },
  );

  test.each([
    [4_100, "clean", 220],
    [2_600, "rough", 165],
    [800, "hard", 110],
  ])("fuel %d: a crewed landing scores the colony, %s", (fuel, grade, total) => {
    const score = writeEpilogue(shipWith(fuel), AGRICULTURE_ONLY, 6).score;

    expect(score?.delivered).toBe(220);
    expect(score?.grade).toBe(grade);
    expect(score?.total).toBe(total);
  });

  test("one survivor", () => {
    const one = crewOf([["history", 0.9]]);

    expect(writeEpilogue(shipWith(6000, { crew: one }), [], 6).paragraphs.slice(1, 3)).toEqual([
      "They landed one. The lander made every trip it needed.",
      "They kept history in living hands. Engineering, medicine, agriculture and doctrine did not reach the new world.",
    ]);
    expect(writeEpilogue(shipWith(400, { crew: one }), [], 6).paragraphs.slice(1, 3)).toEqual([
      "One aboard watched the star grow bright and fall behind.",
      "They carried history on into the dark.",
    ]);
  });

  test("no one left: the fuel still decides, and the ship's own lines stay", () => {
    expect(
      writeEpilogue(shipWith(5500, { crew: [], bays: BAYS_SAMPLE }), ["earth-culture"], 6),
    ).toEqual({
      ending: "arrived",
      fuel: 5500,
      heading: "The ship arrived.",
      score: null,
      paragraphs: [
        "In year 120 the ship turned and burned for the star, and the fuel held. It braked into a low orbit with 4700 to spare.",
        "No one was left aboard to land.",
        "The archive kept the songs of Earth and no manual.",
        "In the bays stood a school and an air scrubber, and a hydroponics bay half built.",
        "The vault was empty.",
        "It circles the star still.",
      ],
    });
    expect(
      writeEpilogue(shipWith(300, { crew: [], bays: BAYS_SAMPLE }), ["manual:medicine"], 6),
    ).toEqual({
      ending: "overshot",
      fuel: 300,
      heading: "The star went by.",
      score: null,
      paragraphs: [
        "In year 120 the ship turned to brake, 500 fuel short. It slowed, but not enough.",
        "No one was left aboard to see it pass.",
        "The archive kept the medicine manual and lost the songs of Earth.",
        "In the bays stood a school and an air scrubber, and a hydroponics bay half built.",
        "The vault was empty.",
        "The ship went on into the dark.",
      ],
    });
  });

  test("skills: none lost, archive alone, and none left to teach", () => {
    const allManuals: Archive = [
      "manual:engineering",
      "manual:medicine",
      "manual:agriculture",
      "manual:history",
      "manual:doctrine",
    ];

    expect(skillsLine(shipWith(6000), allManuals)).toBe(
      "They kept engineering and medicine in living hands, and agriculture, history and doctrine in the archive alone. Every skill could still be taught.",
    );
    // Apprentices alone don't keep a skill.
    expect(
      skillsLine(shipWith(6000, { crew: crewOf([["medicine", 0.4]]) }), ["manual:doctrine"]),
    ).toBe(
      "They kept doctrine in the archive alone. Engineering, medicine, agriculture and history did not reach the new world.",
    );
    expect(skillsLine(shipWith(6000, { crew: crewOf([[null, 0]]) }), [])).toBe(
      "They kept no skill anyone could still teach. Engineering, medicine, agriculture, history and doctrine did not reach the new world.",
    );
    expect(writeEpilogue(shipWith(400, { crew: crewOf([[null, 0]]) }), [], 6).paragraphs[2]).toBe(
      "They carried nothing they could still teach.",
    );
  });

  test("the quiet ending keeps the split between living hands and the archive", () => {
    expect(writeEpilogue(shipWith(400), AGRICULTURE_ONLY, 6).paragraphs[2]).toBe(
      "They carried engineering and medicine on into the dark, and agriculture in the archive alone.",
    );
    expect(
      writeEpilogue(shipWith(400, { crew: crewOf([[null, 0]]) }), ["manual:doctrine"], 6)
        .paragraphs[2],
    ).toBe("They carried doctrine on into the dark, in the archive alone.");
  });

  test.each<[Archive, string]>([
    [
      FULL,
      "The archive kept the engineering, medicine, agriculture, history and doctrine manuals and the songs of Earth.",
    ],
    [
      ["manual:medicine", "manual:history"],
      "The archive kept the medicine and history manuals and lost the songs of Earth.",
    ],
    [[], "The archive kept nothing: no manual, and no songs of Earth."],
  ])("archive %j", (archive, line) => {
    expect(writeEpilogue(shipWith(6000), archive, 6).paragraphs[3]).toBe(line);
  });

  test.each<[Ship["bays"], string]>([
    [createShip(11).bays, "The bays stood empty, as they had at launch."],
    [
      {
        "bay-1": { status: "empty" },
        "bay-2": { status: "built", module: "archive-vault" },
        "bay-3": { status: "empty" },
      },
      "In the bays they left an archive vault.",
    ],
    [
      {
        "bay-1": { status: "refitting", module: "air-scrubber", progress: 0 },
        "bay-2": { status: "refitting", module: "school", progress: 0.75 },
        "bay-3": { status: "refitting", module: "hydroponics-bay", progress: 0.25 },
      },
      "In the bays they left an air scrubber waiting for its builders, a school three quarters built and a hydroponics bay a quarter built.",
    ],
    [
      {
        "bay-1": { status: "built", module: "school" },
        "bay-2": { status: "awaiting-commission", module: "air-scrubber" },
        "bay-3": { status: "empty" },
      },
      "In the bays they left a school, and an air scrubber, built but never commissioned.",
    ],
  ])("bays %#", (bays, line) => {
    expect(writeEpilogue(shipWith(6000, { bays }), AGRICULTURE_ONLY, 6).paragraphs[4]).toBe(line);
  });

  test("a refit finished in the turn that reaches the star stands in the bays, never commissioned", () => {
    const before = shipWith(6000, {
      distance: 4,
      bays: {
        "bay-1": { status: "refitting", module: "school", progress: 0.75 },
        "bay-2": { status: "empty" },
        "bay-3": { status: "empty" },
      },
    });
    const outcome = passGeneration(
      before,
      AGRICULTURE_ONLY,
      { curriculum: evenCurriculum(), kept: AGRICULTURE_ONLY },
      6013,
    );

    expect(outcome.ship.distance).toBe(0);
    expect(outcome.ship.bays["bay-1"]).toEqual({ status: "awaiting-commission", module: "school" });
    expect(writeEpilogue(outcome.ship, outcome.archive, 6).paragraphs).toContain(
      "In the bays they left a school, built but never commissioned.",
    );
  });
});

describe("records still corrupted", () => {
  const corrupted: Ship["corrupted"] = ["manual:medicine", "earth-culture"];

  test("arrived: the songs of Earth read as corrupted, not lost, and the ray's records are named", () => {
    const paragraphs = writeEpilogue(shipWith(6240, { corrupted }), AGRICULTURE_ONLY, 6).paragraphs;

    expect(paragraphs).toContain("The archive kept the agriculture manual.");
    expect(paragraphs).toContain(
      "The medicine manual and the songs of Earth were still corrupted from the ray.",
    );
    expect(paragraphs.join(" ")).not.toContain("lost the songs of Earth");
  });

  test("a dropped Earth culture is still lost while a manual stays corrupted", () => {
    const paragraphs = writeEpilogue(
      shipWith(6240, { corrupted: ["manual:history"] }),
      AGRICULTURE_ONLY,
      6,
    ).paragraphs;

    expect(paragraphs).toContain(
      "The archive kept the agriculture manual and lost the songs of Earth.",
    );
    expect(paragraphs).toContain("The history manual was still corrupted from the ray.");
  });

  test("the songs of Earth alone are still plural", () => {
    expect(
      writeEpilogue(shipWith(6240, { corrupted: ["earth-culture"] }), AGRICULTURE_ONLY, 6)
        .paragraphs,
    ).toContain("The songs of Earth were still corrupted from the ray.");
  });

  test("every ending names them, the living overshoot and the empty arrival included", () => {
    const line = "The medicine manual and the songs of Earth were still corrupted from the ray.";
    const nobody = { corrupted, crew: [] };

    expect(writeEpilogue(shipWith(160, { corrupted }), [], 6).paragraphs).toContain(line);
    expect(writeEpilogue(shipWith(160, nobody), [], 6).paragraphs).toContain(line);
    expect(writeEpilogue(shipWith(6240, nobody), [], 6).paragraphs).toContain(line);
    expect(writeEpilogue(shipWith(6240, nobody), [], 6).paragraphs).toContain(
      "The archive kept no manual it could read.",
    );
  });

  test("a record spliced in the last watch joins the archive on the last turn and scores at the landing", () => {
    // Two held keep one; the spliced third joins as the last turn starts, so
    // two are kept, and both score.
    const opening = withSoundPods(afterTheRay(createShip(4), 4));
    const lastTurn: Ship = {
      ...opening,
      distance: 0.4,
      roomCondition: { ...opening.roomCondition, archive: { status: "online" } },
      restoring: { record: "manual:history", spliced: true },
    };
    const held: Archive = ["manual:medicine", "manual:agriculture"];
    const outcome = passGeneration(
      lastTurn,
      held,
      { curriculum: evenCurriculum(), kept: ["manual:medicine", "manual:history"] },
      4,
    );
    const landed = { ...outcome.ship, resources: { ...outcome.ship.resources, fuel: 6240 } };
    const archiveTerm = writeEpilogue(landed, outcome.archive, 6).score?.terms.find(
      (scored) => scored.kind === "archive",
    );

    expect(archiveTerm?.points).toBe(120);
    expect(archiveTerm?.count).toBe(2);
    expect(outcome.archive).toEqual(["manual:medicine", "manual:history"]);
  });

  test("the score counts only the held archive, never a corrupted record", () => {
    const whole = writeEpilogue(shipWith(6240), AGRICULTURE_ONLY, 6).score;
    const damaged = writeEpilogue(shipWith(6240, { corrupted }), AGRICULTURE_ONLY, 6).score;

    expect(damaged).toEqual(whole);
  });
});

function skillsLine(ship: Ship, archive: Archive): string | undefined {
  return writeEpilogue(ship, archive, 6).paragraphs[2];
}

describe("the frozen cargo", () => {
  const fresh = createShip(11);
  const cargo: Ship["cryo"] = { sleepers: fresh.cryo.sleepers.slice(0, 2), embryos: 7 };

  test("is named as it was at the star when a crew lands, and scores", () => {
    const text = writeEpilogue(shipWith(6000, { cryo: cargo }), AGRICULTURE_ONLY, 6);

    expect(text.paragraphs).toContain(
      "At the star, two sleepers and 7 embryos were still frozen in the vault.",
    );
    expect(text.score?.terms.slice(3)).toEqual([
      { kind: "sleepers", count: 2, each: 20, points: 40 },
      { kind: "embryos", count: 7, each: 5, points: 35 },
    ]);
  });

  // The grade scales the whole score; nothing says which cargo the lander
  // left aboard, so the line claims no transfer.
  test("after a rough landing, says only what was frozen, and the grade scales it", () => {
    const text = writeEpilogue(shipWith(2_600, { cryo: cargo }), AGRICULTURE_ONLY, 6);

    expect(text.paragraphs[1]).toBe("They landed ten. The lander left some cargo aboard.");
    expect(text.paragraphs).toContain(
      "At the star, two sleepers and 7 embryos were still frozen in the vault.",
    );
    expect(text.paragraphs.join(" ")).not.toContain("went down");
    expect(text.score?.grade).toBe("rough");
    expect(text.score?.delivered).toBe(220 + 40 + 35);
    expect(text.score?.total).toBe(Math.round((220 + 40 + 35) * 0.75));
  });

  // The score counts a sleeper as cargo, not their skill; the prose agrees
  // and doesn't call the skill gone.
  test("a skill whose only journeyman is frozen is named as frozen, not lost", () => {
    // The medicine apprentice below journeyman can't teach it, and no manual is kept.
    const historian = crewOf([
      ["history", 0.9],
      ["medicine", 0.3],
    ]);
    const sleeperOf = (kind: SkillKind) => {
      const sleeper = fresh.cryo.sleepers.find((candidate) => candidate.skill.kind === kind);

      if (sleeper === undefined) {
        throw new Error(`no ${kind} sleeper`);
      }

      return sleeper;
    };
    const skills = (sleepers: Ship["cryo"]["sleepers"]) =>
      writeEpilogue(shipWith(6000, { crew: historian, cryo: { sleepers, embryos: 0 } }), [], 6)
        .paragraphs[2];

    expect(skills([sleeperOf("medicine")])).toBe(
      "They kept history in living hands. The only medicine journeyman was still frozen in the vault. Engineering, agriculture and doctrine did not reach the new world.",
    );
    expect(skills(fresh.cryo.sleepers)).toBe(
      "They kept history in living hands. The only engineering, medicine, agriculture and doctrine journeymen were still frozen in the vault.",
    );
  });

  test("stays aboard when no one is awake to land it, and founds no colony", () => {
    const text = writeEpilogue(shipWith(6000, { cryo: cargo, crew: [] }), AGRICULTURE_ONLY, 6);

    expect(text.paragraphs).toContain(
      "In the vault, two sleepers and 7 embryos were still frozen, with no one awake to take them down.",
    );
    expect(text.score).toBeNull();
  });

  test.each([
    ["with a crew", TEN],
    ["with no one awake", []],
  ])("never reaches a world when the ship overshoots, %s", (_, crew) => {
    const text = writeEpilogue(shipWith(300, { cryo: cargo, crew }), AGRICULTURE_ONLY, 6);

    expect(text.ending).toBe("overshot");
    expect(text.paragraphs).toContain(
      "In the vault, two sleepers and 7 embryos were still frozen, and never reached a world.",
    );
    expect(text.score).toBeNull();
  });

  test("one of a kind reads in the singular", () => {
    const one = (cryo: Ship["cryo"]) =>
      writeEpilogue(shipWith(6000, { cryo }), AGRICULTURE_ONLY, 6).paragraphs;

    expect(one({ sleepers: [], embryos: 1 })).toContain(
      "At the star, 1 embryo was still frozen in the vault.",
    );
    expect(one({ sleepers: cargo.sleepers.slice(0, 1), embryos: 0 })).toContain(
      "At the star, one sleeper was still frozen in the vault.",
    );
    expect(one({ sleepers: cargo.sleepers.slice(0, 1), embryos: 1 })).toContain(
      "At the star, one sleeper and 1 embryo were still frozen in the vault.",
    );
  });
});

test("a crew as large as life support allows is counted in words", () => {
  const sixteen = crewOf(Array.from({ length: 16 }, (): [SkillKind | null, number] => [null, 0]));

  expect(writeEpilogue(shipWith(6000, { crew: sixteen }), [], 6).paragraphs[1]).toBe(
    "They landed sixteen. The lander made every trip it needed.",
  );
});

// docs/adr/0009: a skill held only by earthborn never taken in scores nothing
// as a skill, and the epilogue says why.
describe("skills held only by unintegrated earthborn", () => {
  // Ids from crew-90, clear of crewOf's.
  function pending(people: Person[]): Person[] {
    return people.map((member, index) => ({
      ...member,
      id: `crew-${90 + index}`,
      origin: "earthborn",
      integrated: false,
    }));
  }

  const UNCOUNTED_MEDICINE =
    "Every medicine journeyman who landed was earthborn and never taken in, so the colony's score doesn't count medicine as a skill.";

  test("are still kept in living hands, and named by rank as uncounted; a kept manual still scores", () => {
    // An integrated medicine apprentice knows some medicine; only the
    // journeyman is earthborn.
    const crew = [
      ...crewOf([
        ["engineering", 0.8],
        ["medicine", 0.4],
      ]),
      ...pending(crewOf([["medicine", 0.9]])),
    ];
    const text = writeEpilogue(shipWith(6000, { crew }), ["manual:medicine"], 6);

    expect(text.paragraphs[2]).toBe(
      `They kept engineering and medicine in living hands. ${UNCOUNTED_MEDICINE} Agriculture, history and doctrine did not reach the new world.`,
    );
    expect(text.score?.terms.slice(1, 3)).toEqual([
      { kind: "skills", count: 1, each: 30, points: 30 },
      { kind: "archive", count: 1, each: 60, points: 60 },
    ]);
  });

  test("an integrated holder of the same skill keeps it counted, with no such line", () => {
    const crew = [...crewOf([["medicine", 0.6]]), ...pending(crewOf([["medicine", 0.9]]))];

    expect(skillsLine(shipWith(6000, { crew }), [])).toBe(
      "They kept medicine in living hands. Engineering, agriculture, history and doctrine did not reach the new world.",
    );
  });

  test("a lone unintegrated survivor founds a colony, counted as crew only", () => {
    const crew = pending(
      crewOf([
        ["history", 0.9],
        ["medicine", 0.7],
      ]),
    );
    const text = writeEpilogue(shipWith(6000, { crew: crew.slice(0, 1) }), [], 6);

    expect(text.paragraphs[2]).toBe(
      "They kept history in living hands. Every history journeyman who landed was earthborn and never taken in, so the colony's score doesn't count history as a skill. Engineering, medicine, agriculture and doctrine did not reach the new world.",
    );
    expect(text.score?.delivered).toBe(10);
    expect(skillsLine(shipWith(6000, { crew }), [])).toContain(
      "Every medicine and history journeyman who landed was earthborn and never taken in, so the colony's score doesn't count them as skills.",
    );
  });

  test("an overshoot carries their skill on, with no score to explain", () => {
    const crew = pending(crewOf([["history", 0.9]]));
    const text = writeEpilogue(shipWith(400, { crew }), [], 6);

    expect(text.ending).toBe("overshot");
    expect(text.score).toBeNull();
    expect(text.paragraphs[2]).toBe("They carried history on into the dark.");
    expect(text.paragraphs.join(" ")).not.toContain("never taken in");
  });

  // The turn that reaches the star wakes the medicine sleeper; a doctrine
  // journeyman takes them in when `hasIntegrator`, and `medic` adds a
  // shipborn medicine journeyman.
  describe("a sleeper woken on the approach", () => {
    const fresh = createShip(11);
    const wake = [medicineSleeper(fresh)];
    const woken = `crew-${fresh.nextCrewNumber}`;

    function approach(hasIntegrator: boolean, hasMedic: boolean, seed: number) {
      const skills: [SkillKind | null, number][] = [
        ["engineering", 0.8],
        ["doctrine", hasIntegrator ? 0.8 : 0.3],
      ];

      if (hasMedic) {
        skills.push(["medicine", 0.7]);
      }

      const ship = shipWith(6000, { crew: crewOf(skills), cryo: fresh.cryo, distance: 4 });

      return passGeneration(ship, [], { curriculum: evenCurriculum(), kept: [], wake }, seed);
    }

    function landing(
      hasIntegrator: boolean,
      hasMedic: boolean,
      isWanted: (outcome: TurnOutcome) => boolean,
    ) {
      for (let seed = 1; seed <= 5_000; seed += 1) {
        const outcome = approach(hasIntegrator, hasMedic, seed);
        const isEveryoneElseAlive = outcome.died.every((death) => death.person.id === woken);

        if (outcome.ship.distance === 0 && isEveryoneElseAlive && isWanted(outcome)) {
          return { outcome, text: writeEpilogue(outcome.ship, outcome.archive, 6) };
        }
      }

      throw new Error("no seed found");
    }

    const medicLives = (outcome: TurnOutcome) =>
      outcome.ship.crew.some((member) => member.id === woken);
    const medicDies = (outcome: TurnOutcome) =>
      outcome.died.some((death) => death.person.id === woken);

    test("taken in and landed: medicine scores, with no uncounted line", () => {
      const { outcome, text } = landing(true, false, medicLives);

      expect(outcome.ship.crew.find((member) => member.id === woken)?.integrated).toBe(true);
      expect(text.paragraphs[2]).toContain("medicine");
      expect(text.paragraphs.join(" ")).not.toContain("never taken in");
      // Engineering, doctrine and medicine.
      expect(text.score?.terms[1]?.count).toBe(3);
    });

    test("no place, landed: medicine is named as uncounted", () => {
      const { outcome, text } = landing(false, false, medicLives);

      expect(outcome.ship.crew.find((member) => member.id === woken)?.integrated).toBe(false);
      expect(text.paragraphs[2]).toContain(UNCOUNTED_MEDICINE);
      expect(text.score?.terms[0]?.count).toBe(outcome.ship.crew.length);
      expect(text.score?.terms[1]?.count).toBe(1);
    });

    test("no place, but a shipborn medic landed too: medicine scores, with no uncounted line", () => {
      const { outcome, text } = landing(false, true, medicLives);

      expect(outcome.ship.crew.find((member) => member.id === woken)?.integrated).toBe(false);
      expect(text.paragraphs.join(" ")).not.toContain("never taken in");
      // Engineering and medicine.
      expect(text.score?.terms[1]?.count).toBe(2);
    });

    test("taken in, but died on the way: medicine is neither kept nor scored", () => {
      const { outcome, text } = landing(true, false, medicDies);

      expect(outcome.integration.integrated.map((member) => member.id)).toEqual([woken]);
      expect(text.paragraphs[2]).not.toContain("medicine in living hands");
      expect(text.paragraphs.join(" ")).not.toContain("never taken in");
      // Engineering and doctrine.
      expect(text.score?.terms[1]?.count).toBe(2);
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
