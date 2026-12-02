import { SKILLS, type SkillKind } from "../sim";
import { nextFloat, type RngSource } from "../sim/rng";
import { isTeachable, type Teaching } from "./teaching";

// The share of the next generation's training given to each skill, as whole
// hours out of CURRICULUM_POINTS.

export const CURRICULUM_POINTS = 10;

export type Curriculum = Record<SkillKind, number>;

export function evenCurriculum(): Curriculum {
  return { engineering: 2, medicine: 2, agriculture: 2, history: 2, doctrine: 2 };
}

// Points on teachable skills only; hours on a skill nobody can teach go to the others.
export function teachablePoints(
  curriculum: Curriculum,
  teaching: Record<SkillKind, Teaching>,
): number {
  let total = 0;

  for (const skill of SKILLS) {
    if (isTeachable(teaching[skill])) {
      total += curriculum[skill];
    }
  }

  return total;
}

// Largest remainder in whole numbers over the teachable skills: a skill's quota
// is floor(apprentices × points / T), its remainder (apprentices × points) % T,
// with T the points on teachable skills. All zeros when T is 0; otherwise the
// counts sum to `apprentices`. Equal remainders are ordered by a seeded draw.
export function apportion(
  apprentices: number,
  curriculum: Curriculum,
  teaching: Record<SkillKind, Teaching>,
  source: RngSource,
): Record<SkillKind, number> {
  const counts: Record<SkillKind, number> = {
    engineering: 0,
    medicine: 0,
    agriculture: 0,
    history: 0,
    doctrine: 0,
  };
  const total = teachablePoints(curriculum, teaching);

  if (total === 0) {
    return counts;
  }

  const candidates: { skill: SkillKind; remainder: number; tieBreak: number }[] = [];
  let assigned = 0;

  for (const skill of SKILLS) {
    if (!isTeachable(teaching[skill])) {
      continue;
    }

    const weighted = apprentices * curriculum[skill];

    counts[skill] = Math.floor(weighted / total);
    assigned += counts[skill];
    candidates.push({ skill, remainder: weighted % total, tieBreak: nextFloat(source) });
  }

  candidates.sort(
    (first, second) => second.remainder - first.remainder || first.tieBreak - second.tieBreak,
  );

  for (let index = 0; assigned < apprentices; index += 1) {
    const candidate = candidates[index];

    if (candidate === undefined) {
      throw new Error("apportion ran out of skills before placing every apprentice");
    }

    counts[candidate.skill] += 1;
    assigned += 1;
  }

  return counts;
}
