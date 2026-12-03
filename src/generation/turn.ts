import {
  COAST_DISTANCE,
  eachBay,
  SKILLS,
  type Person,
  type Ship,
  type SkillKind,
  type TargetKind,
} from "../sim";
import { eachDoor, eachRoom } from "../sim/deck";
import { nextFloat, nextInt, pick, toSeed, type RngSource } from "../sim/rng";
import { FULL_ARCHIVE, keepCount, type Archive, type ArchiveRecordId } from "./archive";
import { apportion, CURRICULUM_POINTS, type Curriculum } from "./curriculum";
import { expeditionRefusal, recoverRecord } from "./expedition";
import { turnFuel } from "./fuel";
import { SHIPBORN_NAMES } from "./names";
import {
  buildCapacity,
  buildRefits,
  hasModule,
  refitRefusal,
  type RefitPlan,
  type RefitProgress,
} from "./refit";
import { JOURNEYMAN, teachingSources, type Teaching } from "./teaching";

// The twenty years between watches: who can teach, who dies, who is born and
// what they learn, and what the crew build. Pure and seeded: the same inputs
// give the same outcome.

export const TARGET_CREW = 10;
export const YEARS_PER_TURN = 20;

const MANUAL_ONLY_RATE = 0.3;
// With a school built, an apprentice taught from a manual alone learns this much.
const SCHOOL_MANUAL_ONLY_RATE = 0.7;

export type TurnChoices = {
  curriculum: Curriculum;
  kept: readonly ArchiveRecordId[];
  // At most one new refit a turn; omitted or null starts none.
  refit?: RefitPlan | null;
  // One of this turn's offered targets, met in the next watch; omitted or null
  // meets none.
  expedition?: TargetKind | null;
};

export type Death = {
  // As they were at the turn's start.
  person: Person;
  ageAtDeath: number;
};

export type TurnOutcome = {
  ship: Ship;
  archive: Archive;
  died: Death[];
  // This turn's apprentices; skill null when no hour went to a teachable skill.
  born: Person[];
  // Judged at the turn's start: how this turn's apprentices learned.
  teaching: Record<SkillKind, Teaching>;
  // Records dropped this turn.
  forgotten: ArchiveRecordId[];
  // Every bay under way this turn, the one just planned included, in bay order.
  refits: RefitProgress[];
  // How much of a refit the crew could build this turn, judged at its start.
  capacity: number;
  // The target chosen this turn, in range during the next watch.
  expedition: TargetKind | null;
  // The record a derelict probe's EVA brought home, back in the archive this turn.
  recovered: ArchiveRecordId | null;
  // The fuel the twenty years burned after the expedition's (yearsBurn's total,
  // or less when the tank ran dry).
  yearsBurned: number;
};

// The chance to die during the turn, by the age the person would reach at its end.
export function deathOdds(ageAtTurnEnd: number): number {
  if (ageAtTurnEnd < 50) {
    return 0.05;
  }

  if (ageAtTurnEnd < 60) {
    return 0.15;
  }

  if (ageAtTurnEnd < 70) {
    return 0.3;
  }

  if (ageAtTurnEnd < 80) {
    return 0.6;
  }

  return 0.9;
}

export function passGeneration(
  ship: Ship,
  archive: Archive,
  choices: TurnChoices,
  seed: number,
): TurnOutcome {
  // A recovered record is held this turn, so it counts toward the keep rule.
  const { archive: held, recovered } = recoverRecord(ship, archive, seed);
  const nextArchive = validateKept(held, choices.kept, keepCount(held, ship.bays));
  const { refit = null, expedition = null } = choices;

  validateCurriculum(choices.curriculum);
  validateRefit(ship, refit);
  validateExpedition(ship, expedition, seed);

  const source: RngSource = { rng: toSeed(seed) };
  // Judged at the turn's start, like teaching: crew who die in the skip still
  // build, and modules finishing this turn work from the next one.
  const teaching = teachingSources(ship.crew, nextArchive);
  // The expedition first, then the years, from the bays as the turn starts.
  const fuel = turnFuel(ship, expedition);
  const capacity = buildCapacity(ship.crew);
  const built = buildRefits(ship, refit, capacity);
  let manualOnlyRate = MANUAL_ONLY_RATE;

  if (hasModule(ship.bays, "school")) {
    manualOnlyRate = SCHOOL_MANUAL_ONLY_RATE;
  }

  const died: Death[] = [];
  const survivors: Person[] = [];

  for (const person of ship.crew) {
    const dies = nextFloat(source) < deathOdds(person.age + YEARS_PER_TURN);

    if (dies) {
      died.push({
        person: structuredClone(person),
        ageAtDeath: person.age + nextInt(source, 1, YEARS_PER_TURN),
      });
    } else {
      survivors.push({ ...structuredClone(person), age: person.age + YEARS_PER_TURN });
    }
  }

  const born = bear(source, survivors, ship.nextCrewNumber);

  teach(source, born, choices.curriculum, teaching, manualOnlyRate);

  const forgotten: ArchiveRecordId[] = [];

  for (const record of held) {
    if (!nextArchive.includes(record)) {
      forgotten.push(record);
    }
  }

  return {
    ship: {
      crew: [...survivors, ...born],
      nextCrewNumber: ship.nextCrewNumber + born.length,
      resources: { ...ship.resources, feedstock: built.feedstock, fuel: fuel.after },
      roomPower: eachRoom(() => true),
      doorOpen: eachDoor(() => true),
      breachedRoom: null,
      bays: built.bays,
      modulePower: eachBay(() => true),
      expedition,
      // Consumed: recoverRecord put it back in the archive above.
      recoveredRecord: false,
      // The twenty years coast on toward the star; 0 is arrival.
      distance: Math.max(0, ship.distance - COAST_DISTANCE),
    },
    archive: nextArchive,
    died,
    born,
    teaching,
    forgotten,
    refits: built.refits,
    capacity,
    expedition,
    recovered,
    yearsBurned: fuel.years,
  };
}

// Newborns refill the crew to TARGET_CREW, if anyone is left to raise them.
// Born in the turn's first years, they are 16 to 20 at its end.
function bear(source: RngSource, survivors: readonly Person[], firstNumber: number): Person[] {
  const born: Person[] = [];

  if (survivors.length === 0) {
    return born;
  }

  const usedNames = new Set(survivors.map((person) => person.name));

  for (let number = firstNumber; survivors.length + born.length < TARGET_CREW; number += 1) {
    let unused = SHIPBORN_NAMES.filter((name) => !usedNames.has(name));

    if (unused.length === 0) {
      unused = [...SHIPBORN_NAMES];
    }

    const name = pick(source, unused);

    usedNames.add(name);
    born.push({
      id: `crew-${number}`,
      name,
      age: nextInt(source, 16, YEARS_PER_TURN),
      skill: null,
    });
  }

  return born;
}

// Deals the curriculum's apprentice slots to the newborns in a seeded order.
function teach(
  source: RngSource,
  born: Person[],
  curriculum: Curriculum,
  teaching: Record<SkillKind, Teaching>,
  manualOnlyRate: number,
): void {
  const counts = apportion(born.length, curriculum, teaching, source);
  const slots: SkillKind[] = [];

  for (const skill of SKILLS) {
    for (let slot = 0; slot < counts[skill]; slot += 1) {
      slots.push(skill);
    }
  }

  for (let index = slots.length - 1; index > 0; index -= 1) {
    const other = nextInt(source, 0, index);
    const slot = slots[index];
    const swapped = slots[other];

    if (slot !== undefined && swapped !== undefined) {
      slots[index] = swapped;
      slots[other] = slot;
    }
  }

  for (const [index, person] of born.entries()) {
    const skill = slots[index];

    if (skill === undefined) {
      continue;
    }

    let level = JOURNEYMAN + 0.4 * nextFloat(source);

    if (teaching[skill].journeymen === 0) {
      level *= manualOnlyRate;
    }

    person.skill = { kind: skill, level };
  }
}

// The kept records must be ones still held, without repeats, and exactly as
// many as the archive's dying cells leave room for. Returns them in archive order.
function validateKept(archive: Archive, kept: readonly ArchiveRecordId[], count: number): Archive {
  const seen = new Set<ArchiveRecordId>();

  // An indexed loop, so a hole in a sparse array is checked rather than skipped.
  for (let index = 0; index < kept.length; index += 1) {
    const record = kept[index];
    const isValid = record !== undefined && archive.includes(record) && !seen.has(record);

    if (!isValid) {
      throw new Error(`keep ${count} distinct records the archive still holds`);
    }

    seen.add(record);
  }

  if (seen.size !== count) {
    throw new Error(`keep ${count} distinct records the archive still holds`);
  }

  return FULL_ARCHIVE.filter((record) => kept.includes(record));
}

function validateRefit(ship: Ship, refit: RefitPlan | null): void {
  if (refit === null) {
    return;
  }

  const reason = refitRefusal(ship, refit);

  if (reason !== null) {
    throw new Error(`can't refit ${refit.bayId} with the ${refit.module}: ${reason}`);
  }
}

function validateExpedition(ship: Ship, expedition: TargetKind | null, seed: number): void {
  if (expedition === null) {
    return;
  }

  const reason = expeditionRefusal(ship, seed, expedition);

  if (reason !== null) {
    throw new Error(`can't meet the ${expedition}: ${reason}`);
  }
}

function validateCurriculum(curriculum: Curriculum): void {
  let total = 0;

  for (const skill of SKILLS) {
    const points = curriculum[skill];

    if (!Number.isInteger(points) || points < 0) {
      throw new Error(`curriculum hours must be whole and non-negative (${skill}: ${points})`);
    }

    total += points;
  }

  if (total !== CURRICULUM_POINTS) {
    throw new Error(`the curriculum must assign exactly ${CURRICULUM_POINTS} hours (got ${total})`);
  }
}
