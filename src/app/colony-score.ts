import { teachingSources, type Archive } from "../generation";
import { SKILLS, type Arrival, type LandingGrade, type Ship } from "../sim";

// What the colony starts with: what the ship delivers to the new world, term
// by term, times the landing grade's multiplier. Shown in the epilogue of a
// landing with someone aboard to found it.

export type ScoreTerm = {
  kind: "crew" | "skills" | "archive";
  count: number;
  // Points for each one counted.
  each: number;
  // count × each.
  points: number;
};

export type ColonyScore = {
  // In the order the epilogue lists them.
  terms: ScoreTerm[];
  // The terms' points summed.
  delivered: number;
  grade: LandingGrade;
  multiplier: number;
  // delivered × multiplier, rounded once.
  total: number;
};

const CREW_EACH = 10;
const SKILL_EACH = 30;
const RECORD_EACH = 60;

// `arrival` is the landing the deceleration check gave this ship; its grade and
// multiplier carry into the score. A skill counts once, when a living
// journeyman holds it: a skill kept by a manual alone counts as that manual,
// under the archive.
export function colonyScore(
  ship: Ship,
  archive: Archive,
  arrival: Extract<Arrival, { ending: "arrived" }>,
): ColonyScore {
  const sources = teachingSources(ship.crew, archive);
  let livingSkills = 0;

  for (const skill of SKILLS) {
    const hasJourneyman = sources[skill].journeymen > 0;

    if (hasJourneyman) {
      livingSkills += 1;
    }
  }

  const terms = [
    term("crew", ship.crew.length, CREW_EACH),
    term("skills", livingSkills, SKILL_EACH),
    term("archive", archive.length, RECORD_EACH),
  ];
  let delivered = 0;

  for (const { points } of terms) {
    delivered += points;
  }

  return {
    terms,
    delivered,
    grade: arrival.grade,
    multiplier: arrival.multiplier,
    total: Math.round(delivered * arrival.multiplier),
  };
}

function term(kind: ScoreTerm["kind"], count: number, each: number): ScoreTerm {
  return { kind, count, each, points: count * each };
}
