import { JOURNEYMAN, SKILLS, type Person, type SkillKind } from "../sim";
import type { Archive } from "./archive";

// Only journeymen teach their skill; a manual teaches it slowly. A skill with
// neither is lost: nobody can be taught it again, unless a sleeper who holds it
// is woken, or its manual returns to the archive (an expedition brings a copy
// home, or the corrupted one is restored) and the archive keeps it.

// The journeyman level lives in the sim, which friction reads too; re-exported
// here for the generation turn's modules.
export { JOURNEYMAN };

export type Teaching = { journeymen: number; manual: boolean };

export function teachingSources(
  crew: readonly Person[],
  archive: Archive,
): Record<SkillKind, Teaching> {
  const journeymen: Record<SkillKind, number> = {
    engineering: 0,
    medicine: 0,
    agriculture: 0,
    history: 0,
    doctrine: 0,
  };

  for (const person of crew) {
    if (person.skill !== null && person.skill.level >= JOURNEYMAN) {
      journeymen[person.skill.kind] += 1;
    }
  }

  function sourceFor(skill: SkillKind): Teaching {
    return { journeymen: journeymen[skill], manual: archive.includes(`manual:${skill}`) };
  }

  return {
    engineering: sourceFor("engineering"),
    medicine: sourceFor("medicine"),
    agriculture: sourceFor("agriculture"),
    history: sourceFor("history"),
    doctrine: sourceFor("doctrine"),
  };
}

export function isTeachable(teaching: Teaching): boolean {
  return teaching.journeymen > 0 || teaching.manual;
}

// The skills nobody can teach: no journeyman aboard and no manual kept.
export function unteachableSkills(crew: readonly Person[], archive: Archive): SkillKind[] {
  const sources = teachingSources(crew, archive);

  return SKILLS.filter((skill) => !isTeachable(sources[skill]));
}

export type SkillChanges = {
  // Teachable before, unteachable after.
  lost: SkillKind[];
  // Unteachable before and after.
  stillLost: SkillKind[];
  // Unteachable before, teachable after: a woken journeyman or a kept manual
  // (recovered or restored) brought it back; skillReturn says which.
  restored: SkillKind[];
};

// What a turn did to the skills, from the crew and archive before it to the
// ones after it.
export function skillChanges(
  before: { crew: readonly Person[]; archive: Archive },
  after: { crew: readonly Person[]; archive: Archive },
): SkillChanges {
  const lostBefore = unteachableSkills(before.crew, before.archive);
  const lostAfter = unteachableSkills(after.crew, after.archive);

  return {
    lost: lostAfter.filter((skill) => !lostBefore.includes(skill)),
    stillLost: lostAfter.filter((skill) => lostBefore.includes(skill)),
    restored: lostBefore.filter((skill) => !lostAfter.includes(skill)),
  };
}
