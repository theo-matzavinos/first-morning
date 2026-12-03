import { describe, expect, test } from "vitest";

import { createShip, type Person } from "../sim";
import { FULL_ARCHIVE, keepCount } from "./archive";
import { isTeachable, teachingSources } from "./teaching";

function person(id: number, kind: Person["skill"]): Person {
  return {
    id: `crew-${id}`,
    name: `P${id}`,
    age: 30,
    skill: kind,
    origin: "shipborn",
    integrated: true,
  };
}

describe("archive", () => {
  test("starts with the five manuals and Earth culture", () => {
    expect(FULL_ARCHIVE).toEqual([
      "manual:engineering",
      "manual:medicine",
      "manual:agriculture",
      "manual:history",
      "manual:doctrine",
      "earth-culture",
    ]);
  });

  test("keeps half of what is left, rounded up", () => {
    const bays = createShip(1).bays;
    const counts = [6, 3, 2, 1, 0].map((size) => keepCount(FULL_ARCHIVE.slice(0, size), bays));

    expect(counts).toEqual([3, 2, 1, 1, 0]);
  });
});

describe("teachingSources", () => {
  test("counts only journeymen (level 0.5 and up) of the matching skill", () => {
    const crew = [
      person(1, { kind: "engineering", level: 0.5 }),
      person(2, { kind: "engineering", level: 0.49 }),
      person(3, { kind: "medicine", level: 0.9 }),
      person(4, null),
    ];

    const teaching = teachingSources(crew, []);

    expect(teaching.engineering).toEqual({ journeymen: 1, manual: false });
    expect(teaching.medicine).toEqual({ journeymen: 1, manual: false });
    expect(teaching.history).toEqual({ journeymen: 0, manual: false });
  });

  test("reads manuals from the archive", () => {
    const teaching = teachingSources([], ["manual:history", "earth-culture"]);

    expect(teaching.history).toEqual({ journeymen: 0, manual: true });
    expect(teaching.doctrine).toEqual({ journeymen: 0, manual: false });
  });

  test("a skill with neither a journeyman nor a manual is not teachable", () => {
    const crew = [person(1, { kind: "doctrine", level: 0.3 })];
    const teaching = teachingSources(crew, ["manual:history"]);

    expect(isTeachable(teaching.doctrine)).toBe(false);
    expect(isTeachable(teaching.history)).toBe(true);
    expect(isTeachable({ journeymen: 1, manual: false })).toBe(true);
  });
});
