import { creditedSkills, type Archive } from "../generation";
import {
  CREW_POINTS,
  EMBRYO_POINTS,
  SLEEPER_POINTS,
  type Arrival,
  type LandingGrade,
  type Ship,
} from "../sim";

// What the colony starts with: what the ship delivers to the new world, term
// by term, times the landing grade's multiplier. Shown in the epilogue of a
// landing with someone aboard to found it.

export type ScoreTerm = {
  kind: "crew" | "skills" | "archive" | "sleepers" | "embryos";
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

const SKILL_EACH = 30;
const RECORD_EACH = 60;

// `arrival` is the landing the deceleration check gave this ship; its grade and
// multiplier carry into the score. A skill counts once, when a living
// integrated journeyman holds it (docs/adr/0009): an unintegrated earthborn
// counts as crew but not for their skill, and a skill kept by a manual alone
// counts as that manual, under the archive.
export function colonyScore(
  ship: Ship,
  archive: Archive,
  arrival: Extract<Arrival, { ending: "arrived" }>,
): ColonyScore {
  const terms = [
    term("crew", ship.crew.length, CREW_POINTS),
    term("skills", creditedSkills(ship.crew).length, SKILL_EACH),
    term("archive", archive.length, RECORD_EACH),
    // The frozen cargo the colony wakes and raises (docs/adr/0006).
    term("sleepers", ship.cryo.sleepers.length, SLEEPER_POINTS),
    term("embryos", ship.cryo.embryos, EMBRYO_POINTS),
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
