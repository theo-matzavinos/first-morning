import { SKILLS, type Person, type SkillKind } from "../sim";
import { CURRICULUM_POINTS } from "./curriculum";
import { JOURNEYMAN } from "./teaching";

// Earthborn integration: a sleeper woken from the cryo bank is earthborn and
// stands outside the ship's doctrine until an integrated doctrine journeyman
// takes them in. Each such journeyman takes in INTEGRATION_PLACES a turn. Those
// left over take curriculum hours from the turn's apprentices and risk a
// schism, and at the star a skill counts for the colony only in integrated
// hands (docs/adr/0009). Numbers are P7's first guesses (prototype-2), to
// retune across the arc.

// Earthborn each integrated doctrine journeyman takes in a turn.
export const INTEGRATION_PLACES = 2;
// Curriculum hours each earthborn left unintegrated takes, out of the 10.
export const INTEGRATION_HOURS = 3;
// The chance of a schism for each earthborn left unintegrated, up to the cap.
export const SCHISM_ODDS_EACH = 0.25;
export const SCHISM_ODDS_MAX = 0.75;

export type Integration = {
  // Integrated doctrine journeymen in the crew given, counted before anyone is
  // taken in: someone integrated this turn takes others in from the next.
  integrators: Person[];
  places: number;
  // The earthborn taken in this turn, in crew order: earlier wakes first, then
  // this turn's in bank order (wakeSleepers appends them so).
  integrating: Person[];
  // The earthborn left over.
  unintegrated: Person[];
  // Curriculum hours the left over take this turn.
  hours: number;
  schismOdds: number;
};

// The turn's integration, judged on the crew as the turn starts, the sleepers
// it wakes included. Pure: the turn screen's preview and passGeneration call
// it on the same wakeSleepers result.
export function integrationFor(crew: readonly Person[]): Integration {
  const integrators: Person[] = [];
  const pending: Person[] = [];

  for (const person of crew) {
    if (isIntegrator(person)) {
      integrators.push(person);
    }

    if (!person.integrated) {
      pending.push(person);
    }
  }

  const places = INTEGRATION_PLACES * integrators.length;
  const unintegrated = pending.slice(places);

  return {
    integrators,
    places,
    integrating: pending.slice(0, places),
    unintegrated,
    hours: Math.min(CURRICULUM_POINTS, INTEGRATION_HOURS * unintegrated.length),
    schismOdds: schismOdds(unintegrated.length),
  };
}

export function schismOdds(unintegrated: number): number {
  return Math.min(SCHISM_ODDS_MAX, SCHISM_ODDS_EACH * unintegrated);
}

// The skills the colony is credited with at the star: those a living
// integrated journeyman holds. An unintegrated earthborn's skill doesn't count.
export function creditedSkills(crew: readonly Person[]): SkillKind[] {
  const credited: SkillKind[] = [];

  for (const skill of SKILLS) {
    const isHeld = crew.some(
      (person) =>
        person.integrated && person.skill?.kind === skill && person.skill.level >= JOURNEYMAN,
    );

    if (isHeld) {
      credited.push(skill);
    }
  }

  return credited;
}

function isIntegrator(person: Person): boolean {
  const isDoctrineJourneyman =
    person.skill?.kind === "doctrine" && person.skill.level >= JOURNEYMAN;

  return person.integrated && isDoctrineJourneyman;
}
