import { describe, expect, test } from "vitest";

import { evenCurriculum } from "../generation/curriculum";
import type { Archive } from "../generation/archive";
import { passGeneration } from "../generation/turn";
import { BRAKING_RESERVE, createShip, type Person, type Ship, type SkillKind } from "../sim";
import { writeEpilogue } from "./epilogue";

// People with one skill each at a level; ids and names from a fresh ship's.
function crewOf(skills: readonly [SkillKind | null, number][]): Person[] {
  return skills.map(([kind, level], index) => ({
    id: `crew-${index + 1}`,
    name: `Crew ${index + 1}`,
    age: 20,
    skill: kind === null ? null : { kind, level },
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

function shipWith(fuel: number, changes: Partial<Ship> = {}): Ship {
  const fresh = createShip(11);

  return { ...fresh, crew: TEN, ...changes, resources: { ...fresh.resources, fuel } };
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
  ])("bays %#", (bays, line) => {
    expect(writeEpilogue(shipWith(6000, { bays }), AGRICULTURE_ONLY, 6).paragraphs[4]).toBe(line);
  });

  test("a refit finished in the turn that reaches the star stands in the bays", () => {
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
    expect(outcome.ship.bays["bay-1"]).toEqual({ status: "built", module: "school" });
    expect(writeEpilogue(outcome.ship, outcome.archive, 6).paragraphs).toContain(
      "In the bays they left a school.",
    );
  });
});

function skillsLine(ship: Ship, archive: Archive): string | undefined {
  return writeEpilogue(ship, archive, 6).paragraphs[2];
}
