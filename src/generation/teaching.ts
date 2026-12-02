import type { Person, SkillKind } from "../sim";
import type { Archive } from "./archive";

// Only journeymen teach their skill; a manual teaches it slowly. A skill with
// neither is lost: nobody can be taught it again, unless an expedition brings a
// copy of its manual home and the archive keeps it.

export const JOURNEYMAN = 0.5;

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
