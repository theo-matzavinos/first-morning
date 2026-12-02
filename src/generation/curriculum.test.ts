import { describe, expect, test } from "vitest";

import { SKILLS, type SkillKind } from "../sim";
import { toSeed } from "../sim/rng";
import { apportion, evenCurriculum, type Curriculum } from "./curriculum";
import type { Teaching } from "./teaching";

const TEACHABLE: Teaching = { journeymen: 1, manual: false };
const UNTEACHABLE: Teaching = { journeymen: 0, manual: false };

function teachingWith(unteachable: SkillKind[] = []): Record<SkillKind, Teaching> {
  const teaching: Record<SkillKind, Teaching> = {
    engineering: TEACHABLE,
    medicine: TEACHABLE,
    agriculture: TEACHABLE,
    history: TEACHABLE,
    doctrine: TEACHABLE,
  };

  for (const skill of unteachable) {
    teaching[skill] = UNTEACHABLE;
  }

  return teaching;
}

function curriculum(
  engineering: number,
  medicine: number,
  agriculture: number,
  history: number,
  doctrine: number,
): Curriculum {
  return { engineering, medicine, agriculture, history, doctrine };
}

function source(seed: number) {
  return { rng: toSeed(seed) };
}

function total(counts: Record<SkillKind, number>): number {
  let sum = 0;

  for (const skill of SKILLS) {
    sum += counts[skill];
  }

  return sum;
}

describe("apportion", () => {
  test("splits apprentices by share when the quotas are whole", () => {
    const counts = apportion(5, curriculum(4, 2, 2, 2, 0), teachingWith(), source(1));

    expect(counts).toEqual(curriculum(2, 1, 1, 1, 0));
  });

  test("equal shares of a small cohort go to a seeded pick, not the first skills", () => {
    const pickedHistory = new Set<boolean>();
    const pickedDoctrine = new Set<boolean>();

    for (let seed = 1; seed <= 50; seed += 1) {
      const counts = apportion(3, evenCurriculum(), teachingWith(), source(seed));

      expect(total(counts)).toBe(3);
      expect(Math.max(...SKILLS.map((skill) => counts[skill]))).toBe(1);
      pickedHistory.add(counts.history === 1);
      pickedDoctrine.add(counts.doctrine === 1);
    }

    expect(pickedHistory).toEqual(new Set([true, false]));
    expect(pickedDoctrine).toEqual(new Set([true, false]));
  });

  test("equal integer remainders across different quotas tie by seed", () => {
    // 4 apprentices at 6/1/3: quotas 2.4 / 0.4 / 1.2, remainders 4 / 4 / 2 (of 10).
    const lastGoesTo = new Set<SkillKind>();

    for (let seed = 1; seed <= 50; seed += 1) {
      const counts = apportion(4, curriculum(6, 1, 3, 0, 0), teachingWith(), source(seed));

      expect(counts.agriculture).toBe(1);
      expect(counts.history + counts.doctrine).toBe(0);

      if (counts.engineering === 3) {
        expect(counts.medicine).toBe(0);
        lastGoesTo.add("engineering");
      } else {
        expect(counts).toMatchObject({ engineering: 2, medicine: 1 });
        lastGoesTo.add("medicine");
      }
    }

    expect(lastGoesTo).toEqual(new Set(["engineering", "medicine"]));
  });

  test("hours on a skill nobody can teach go to the others", () => {
    const counts = apportion(
      4,
      curriculum(5, 5, 0, 0, 0),
      teachingWith(["engineering"]),
      source(3),
    );

    expect(counts).toEqual(curriculum(0, 4, 0, 0, 0));
  });

  test("no apprentice is placed when no hour reaches a teachable skill", () => {
    const counts = apportion(
      4,
      curriculum(10, 0, 0, 0, 0),
      teachingWith(["engineering"]),
      source(3),
    );

    expect(counts).toEqual(curriculum(0, 0, 0, 0, 0));
  });

  test("places every apprentice whenever some hours reach a teachable skill", () => {
    for (let apprentices = 0; apprentices <= 10; apprentices += 1) {
      const counts = apportion(
        apprentices,
        curriculum(3, 0, 1, 4, 2),
        teachingWith(["history"]),
        source(apprentices),
      );

      expect(total(counts)).toBe(apprentices);
      expect(counts.history).toBe(0);
    }
  });
});
