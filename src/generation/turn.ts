import {
  BURN_KINDS,
  eachBay,
  lifeSupportCapacity,
  reachesStar,
  SKILLS,
  travel,
  type Burn,
  type Person,
  type Ship,
  type SkillKind,
  type SleeperId,
  type TargetKind,
} from "../sim";
import { eachDoor, eachRoom } from "../sim/deck";
import { nextFloat, nextInt, pick, toSeed, type RngSource } from "../sim/rng";
import {
  FULL_ARCHIVE,
  keepCount,
  restoredRecord,
  restoreRefusal,
  systemsForTurn,
  type Archive,
  type ArchiveRecordId,
  type Restore,
} from "./archive";
import {
  birthSourceRefusal,
  crewTargetRefusal,
  defaultBirthSource,
  defaultCrewTarget,
  wakeSleepers,
} from "./cryo";
import { apportion, CURRICULUM_POINTS, teachablePoints, type Curriculum } from "./curriculum";
import { archiveForTurn, expeditionRefusal } from "./expedition";
import { burnRefusal, turnFuel } from "./fuel";
import { childhoodDeathOdds, genePoolAfter, NATURAL_PARENTS, type BirthSource } from "./gene-pool";
import { integrationFor } from "./integration";
import { SHIPBORN_NAMES } from "./names";
import {
  podChoicesRefusal,
  podOutcomes,
  settlePods,
  type PodChoices,
  type PodOutcome,
} from "./pods";
import {
  buildCapacity,
  buildRefits,
  hasModule,
  refitRefusal,
  type RefitPlan,
  type RefitProgress,
} from "./refit";
import { JOURNEYMAN, teachingSources, type Teaching } from "./teaching";

// The twenty years between watches: who wakes, who can teach, who dies, who is
// born and what they learn, and what the crew build. Pure and seeded: the same
// inputs give the same outcome.

export const YEARS_PER_TURN = 20;

const MANUAL_ONLY_RATE = 0.3;
// The childhood rolls' own stream (surviveChildhood): P6 prototype-1's salt,
// the stream its balance ran on.
const CHILDHOOD_SALT = 0x31c48df5;
// With a school built, an apprentice taught from a manual alone learns this much.
const SCHOOL_MANUAL_ONLY_RATE = 0.7;
// The schism roll's own stream: P7 prototype-2's salt.
const SCHISM_SALT = 0x7f4a7c15;

export type TurnChoices = {
  curriculum: Curriculum;
  kept: readonly ArchiveRecordId[];
  // Sleepers to wake as the turn starts (cryo.ts); omitted wakes none.
  wake?: readonly SleeperId[];
  // Births after the deaths refill the crew up to this; omitted is
  // defaultCrewTarget. 0 means no births.
  crewTarget?: number;
  // Where this turn's births come from (gene-pool.ts); omitted is
  // defaultBirthSource. Embryo births need an embryo in the bank.
  birthSource?: BirthSource;
  // At most one new job a turn, a module, a room repair or the drive's repair;
  // omitted or null starts none.
  refit?: RefitPlan | null;
  // One of this turn's offered targets, met in the next watch; omitted or null
  // meets none.
  expedition?: TargetKind | null;
  // One corrupted record, or the navigation record, to restore as the turn
  // starts (restoreRefusal); omitted or null restores none.
  restore?: Restore | null;
  // How hard the drive burns over the twenty years (burnRefusal); omitted is
  // coast, the only burn before the drive works and on the approach.
  burn?: Burn;
  // One answer for each pod failing this turn (pods.ts), keyed by its sleeper;
  // passGeneration refuses a failing pod left unanswered.
  pods?: PodChoices;
};

export type Death = {
  // As they were at the turn's start.
  person: Person;
  ageAtDeath: number;
};

// Why births stopped where they did, judged on every birth, a child who died
// in childhood included: the ship was on its approach (the turn that reaches
// the star has none), the refill target was 0, nobody survived to raise them,
// life support was full, the crew reached (or already met) the refill target,
// fewer than two survived to have natural births, or the bank ran out of
// embryos.
export type BirthStop =
  | "approach"
  | "zero"
  | "nobody"
  | "capacity"
  | "target"
  | "parents"
  | "embryos";

// The turn's integration (integration.ts), judged at its start. Everyone as
// the turn started, so an earthborn integrated this turn who dies in it is
// here and in `died`.
export type TurnIntegration = {
  // The integrated doctrine journeymen as the turn started, who could take
  // earthborn in, whether or not anyone was waiting.
  integrators: Person[];
  // Earthborn taken into the ship's doctrine this turn.
  integrated: Person[];
  // Earthborn left over: each took curriculum hours and raised the schism odds.
  unintegrated: Person[];
  // Curriculum hours the left over took.
  hours: number;
  // Apprentices those hours left untrained; 0 when no hour was on a skill
  // anyone could teach, since nobody could be trained anyway.
  untrained: number;
  // The left over kept apart this turn: they taught no one and did no work.
  schism: boolean;
};

export type TurnOutcome = {
  ship: Ship;
  archive: Archive;
  // Sleepers woken as the turn started, with their crew ids, as they woke.
  woken: Person[];
  // Every death of the crew awake as the turn started, woken sleepers' included.
  died: Death[];
  // This turn's apprentices who joined the crew; skill null when no hour went
  // to a teachable skill.
  born: Person[];
  // Natural births who died in childhood, as they were born: each took a crew
  // id, never reused, and moved the gene pool. Not trained, not in `died`.
  diedYoung: Person[];
  // Where this turn's births came from: the choice, else the default. On the
  // approach it does nothing.
  birthSource: BirthSource;
  birthStop: BirthStop;
  // Judged at the turn's start: how this turn's apprentices learned.
  teaching: Record<SkillKind, Teaching>;
  // Records dropped this turn.
  forgotten: ArchiveRecordId[];
  integration: TurnIntegration;
  // Every job under way this turn, the one just planned included: room repairs
  // ({ roomId }) in deck order, the drive's ({ system }), then bay refits
  // ({ bayId, module }) in bay order. The crew's work went to them in a
  // different order: least work left first, ties in this list's order.
  refits: RefitProgress[];
  // How much of a refit the crew could build this turn, judged at its start.
  capacity: number;
  // The target chosen this turn, in range during the next watch.
  expedition: TargetKind | null;
  // The record a derelict probe's EVA brought home, back in the archive this turn.
  recovered: ArchiveRecordId | null;
  // The corrupted record restored as this turn started; kept or dropped like
  // any other held record. A navigation restore is navigationRestored instead.
  restored: ArchiveRecordId | null;
  // The navigation record was restored as this turn started: navigation works
  // from this turn on.
  navigationRestored: boolean;
  // The fuel the twenty years burned after the expedition's (yearsBurn's total,
  // or less when the tank ran dry).
  yearsBurned: number;
  // The burn the twenty years flew at, and the tenths it covered (travel):
  // the approach covers what was left.
  burn: Burn;
  travelled: number;
  // The fuel the drive burned for it, after the expedition and before the
  // years: the burn's price, 0 for coast.
  driveFuel: number;
  // The pods that failed this turn and what became of each, in bank order: a
  // woken sleeper is also in `woken`, a repair paid its fuel before the
  // expedition, the burn and the years.
  pods: PodOutcome[];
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
  const { restore = null } = choices;

  validateRestore(ship, restore);

  // A recovered or restored record is held this turn, so it counts toward the
  // keep rule; the navigation record isn't one.
  const {
    archive: held,
    recovered,
    restored,
  } = archiveForTurn(ship, archive, seed, restoredRecord(restore));
  // The ship as the turn starts, its navigation restored if that was the
  // choice: the drive's repair can be planned on it this turn.
  const staged: Ship = { ...ship, systems: systemsForTurn(ship, restore) };
  const nextArchive = validateKept(held, choices.kept, keepCount(held, ship.bays));
  const {
    refit = null,
    expedition = null,
    wake = [],
    crewTarget = defaultCrewTarget(ship),
    birthSource = defaultBirthSource(ship),
    burn = "coast",
    pods: given = {},
  } = choices;
  // The answers read once, as their readers read them (own enumerable string
  // keys), so validation, settling and the report see the same values (a
  // getter can't answer twice).
  const pods: PodChoices = Object.fromEntries(Object.entries(given));

  validateCurriculum(choices.curriculum);
  validatePods(staged, seed, pods, wake);

  // The failing pods are answered first, on the staged ship: a repair's fuel
  // is paid before the expedition, the drive's burn and the years, and a pod
  // answered with a wake joins the wakes.
  const settled = settlePods(staged, seed, pods, wake);

  validateRefit(staged, refit);
  validateExpedition(settled.ship, expedition, seed);
  validateCrewTarget(ship, crewTarget);
  validateBirthSource(ship, birthSource);
  validateBurn(settled.ship, burn, expedition);

  // The woken join before anything else happens: they age and can die this
  // turn, and teach and build unless a schism keeps them apart. Life support
  // is judged once, here; a module finishing this turn adds its places from
  // the next, as does a room repaired this turn.
  const start = wakeSleepers(settled.ship, settled.wake);
  const woken = start.crew.slice(ship.crew.length);
  const lifeSupport = lifeSupportCapacity(ship);
  const source: RngSource = { rng: toSeed(seed) };
  // Integration is judged as the turn starts, like teaching. A schism is rolled
  // only while someone is left over, from its own stream.
  const integration = integrationFor(start.crew);
  let isSchism = false;

  if (integration.unintegrated.length > 0) {
    const roll = nextFloat({ rng: toSeed(seed ^ SCHISM_SALT) });

    isSchism = roll < integration.schismOdds;
  }

  // Who teaches and works this turn: everyone, unless a schism keeps the left
  // over apart.
  let contributors = start.crew;

  if (isSchism) {
    const apart = new Set(integration.unintegrated.map((person) => person.id));

    contributors = start.crew.filter((person) => !apart.has(person.id));
  }

  const integratedIds = new Set(integration.integrating.map((person) => person.id));
  // Judged at the turn's start, like teaching: crew who die in the skip still
  // build, and modules finishing this turn work from the next one.
  const teaching = teachingSources(contributors, nextArchive);
  // The expedition first, then the drive's burn, then the years, from the bays
  // as the turn starts, after the pod repairs.
  const fuel = turnFuel(settled.ship, expedition, burn);
  const travelled = travel(ship, burn);
  // The schism's capacity builds the jobs on the ship as the turn starts, its
  // navigation restore applied, so a drive repair planned on it is built.
  const capacity = buildCapacity(contributors);
  const built = buildRefits(staged, refit, capacity);
  let manualOnlyRate = MANUAL_ONLY_RATE;

  if (hasModule(ship.bays, "school")) {
    manualOnlyRate = SCHOOL_MANUAL_ONLY_RATE;
  }

  const died: Death[] = [];
  const survivors: Person[] = [];

  for (const person of start.crew) {
    const dies = nextFloat(source) < deathOdds(person.age + YEARS_PER_TURN);

    if (dies) {
      died.push({
        person: structuredClone(person),
        ageAtDeath: person.age + nextInt(source, 1, YEARS_PER_TURN),
      });
    } else {
      survivors.push({
        ...structuredClone(person),
        age: person.age + YEARS_PER_TURN,
        integrated: person.integrated || integratedIds.has(person.id),
      });
    }
  }

  const refillTo = Math.min(crewTarget, lifeSupport);
  const isApproach = reachesStar(ship);
  const isNatural = birthSource === "natural";
  const hasParents = survivors.length >= NATURAL_PARENTS;
  // Natural births need no embryo, only parents; embryo births stop when the
  // bank does.
  let supply = start.cryo.embryos;

  if (isNatural) {
    supply = refillTo;
  }

  // Every birth, a child who dies in childhood included: each takes a crew id
  // and moves the pool.
  let births: Person[] = [];
  const canBear = !isApproach && (!isNatural || hasParents);

  if (canBear) {
    births = bear(source, survivors, start.nextCrewNumber, refillTo, supply);
  }

  const { born, diedYoung } = surviveChildhood(births, isNatural, start.genePool, seed);
  let thawed = births.length;

  if (isNatural) {
    thawed = 0;
  }

  const birthStop = whyBirthsStopped({
    isApproach,
    awake: survivors.length + births.length,
    refillTo,
    lifeSupport,
    lacksParents: isNatural && !hasParents,
  });

  const untrained = teach(
    source,
    born,
    choices.curriculum,
    teaching,
    manualOnlyRate,
    integration.hours,
  );

  const forgotten: ArchiveRecordId[] = [];

  for (const record of held) {
    if (!nextArchive.includes(record)) {
      forgotten.push(record);
    }
  }

  return {
    ship: {
      crew: [...survivors, ...born],
      cryo: {
        sleepers: structuredClone(start.cryo.sleepers),
        embryos: start.cryo.embryos - thawed,
      },
      genePool: genePoolAfter(start.genePool, birthSource, births.length),
      nextCrewNumber: start.nextCrewNumber + births.length,
      resources: { ...ship.resources, feedstock: built.feedstock, fuel: fuel.after },
      roomPower: eachRoom(() => true),
      doorOpen: eachDoor(() => true),
      breachedRoom: null,
      bays: built.bays,
      modulePower: eachBay(() => true),
      expedition,
      // Consumed: recoverRecord put it back in the archive above.
      recoveredRecord: false,
      // The twenty years carry the ship on toward the star at the burn; 0 is
      // arrival, and only the approach reaches it.
      distance: ship.distance - travelled,
      roomCondition: built.roomCondition,
      systems: built.systems,
      corrupted: ship.corrupted.filter((record) => record !== restored),
    },
    archive: nextArchive,
    woken: structuredClone(woken),
    died,
    born,
    diedYoung,
    birthSource,
    birthStop,
    teaching,
    forgotten,
    integration: {
      integrators: structuredClone(integration.integrators),
      integrated: structuredClone(integration.integrating),
      unintegrated: structuredClone(integration.unintegrated),
      hours: integration.hours,
      untrained,
      schism: isSchism,
    },
    refits: built.refits,
    capacity,
    expedition,
    recovered,
    restored,
    navigationRestored: restore === "navigation",
    yearsBurned: fuel.years,
    burn,
    travelled,
    driveFuel: fuel.drive,
    pods: podOutcomes(ship, seed, pods, settled.wake, woken),
  };
}

// Births refill the crew up to `refillTo` while `supply` lasts (the embryos
// left, or no limit for natural births), if anyone is left to raise them. Born
// in the turn's first years, they are 16 to 20 at its end.
function bear(
  source: RngSource,
  survivors: readonly Person[],
  firstNumber: number,
  refillTo: number,
  supply: number,
): Person[] {
  const born: Person[] = [];

  if (survivors.length === 0) {
    return born;
  }

  const usedNames = new Set(survivors.map((person) => person.name));
  const limit = Math.min(refillTo, survivors.length + supply);

  for (let number = firstNumber; survivors.length + born.length < limit; number += 1) {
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
      origin: "shipborn",
      integrated: true,
    });
  }

  return born;
}

// Below the narrow line each natural birth may die in childhood, at the odds
// the pool held as the turn started. The rolls come from their own stream, in
// birth order, once every birth's name, age and id is drawn: they never advance
// the main stream, though teaching later draws only for the children who live.
// Embryo births and healthy turns roll none.
function surviveChildhood(
  births: Person[],
  isNatural: boolean,
  incomingPool: number,
  seed: number,
): { born: Person[]; diedYoung: Person[] } {
  const odds = childhoodDeathOdds(incomingPool);
  const isAtRisk = isNatural && odds > 0;

  if (!isAtRisk) {
    return { born: births, diedYoung: [] };
  }

  const childhood: RngSource = { rng: toSeed(seed ^ CHILDHOOD_SALT) };
  const born: Person[] = [];
  const diedYoung: Person[] = [];

  for (const child of births) {
    const diesYoung = nextFloat(childhood) < odds;

    if (diesYoung) {
      diedYoung.push(child);
    } else {
      born.push(child);
    }
  }

  return { born, diedYoung };
}

// Deals the curriculum's apprentice slots to the newborns in a seeded order.
// Integration's hours come off the top: that share of the cohort, by largest
// remainder over the curriculum's hours (a half decided by one draw), grows up
// untrained, and the rest are apportioned as usual; trained and untrained slots
// are shuffled together (P7 prototype-2's sequence). With no such hours, no
// one born or no hour on a skill anyone can teach, it deals exactly as before
// integration existed. Returns how many the hours left untrained.
function teach(
  source: RngSource,
  born: Person[],
  curriculum: Curriculum,
  teaching: Record<SkillKind, Teaching>,
  manualOnlyRate: number,
  integrationHours: number,
): number {
  const isCosting =
    integrationHours > 0 && born.length > 0 && teachablePoints(curriculum, teaching) > 0;
  let untrained = 0;

  if (isCosting) {
    const weighted = born.length * integrationHours;
    const remainder = weighted % CURRICULUM_POINTS;
    const half = CURRICULUM_POINTS / 2;

    untrained = Math.floor(weighted / CURRICULUM_POINTS);

    // Only an exact half draws, from the main stream.
    if (remainder > half) {
      untrained += 1;
    } else if (remainder === half) {
      const roll = nextFloat(source);

      if (roll < 0.5) {
        untrained += 1;
      }
    }

    if (untrained === born.length) {
      return untrained;
    }
  }

  const counts = apportion(born.length - untrained, curriculum, teaching, source);
  const slots: (SkillKind | null)[] = [];

  for (const skill of SKILLS) {
    for (let slot = 0; slot < counts[skill]; slot += 1) {
      slots.push(skill);
    }
  }

  for (let slot = 0; slot < untrained; slot += 1) {
    slots.push(null);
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

    if (skill === undefined || skill === null) {
      continue;
    }

    let level = JOURNEYMAN + 0.4 * nextFloat(source);

    if (teaching[skill].journeymen === 0) {
      level *= manualOnlyRate;
    }

    person.skill = { kind: skill, level };
  }

  return untrained;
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

// The first rule that held births back, judged after them on every birth. A
// target of 0 is the player's own choice, so it reads as that even with a full
// roster; the target never exceeds life support, so a crew that reached a
// target equal to the limit reads as life support being full. An empty bank
// can't stop embryo births before they start: birthSourceRefusal turns that
// choice away. Too few parents comes before the target, since natural births
// were never possible.
function whyBirthsStopped({
  isApproach,
  awake,
  refillTo,
  lifeSupport,
  lacksParents,
}: {
  isApproach: boolean;
  // Survivors plus every birth.
  awake: number;
  refillTo: number;
  lifeSupport: number;
  // Natural births with fewer than two survivors to have them.
  lacksParents: boolean;
}): BirthStop {
  if (isApproach) {
    return "approach";
  }

  if (refillTo === 0) {
    return "zero";
  }

  if (awake === 0) {
    return "nobody";
  }

  if (lacksParents) {
    return "parents";
  }

  if (awake >= refillTo) {
    if (refillTo === lifeSupport) {
      return "capacity";
    }

    return "target";
  }

  return "embryos";
}

function validateCrewTarget(ship: Ship, crewTarget: number): void {
  const reason = crewTargetRefusal(ship, crewTarget);

  if (reason !== null) {
    throw new Error(`can't refill the crew to ${crewTarget}: ${reason}`);
  }
}

function validateBirthSource(ship: Ship, birthSource: BirthSource): void {
  const reason = birthSourceRefusal(ship, birthSource);

  if (reason !== null) {
    throw new Error(`can't use ${String(birthSource)} for births: ${reason}`);
  }
}

// A record restore is checked where archiveForTurn takes it; the navigation
// record is checked here, against the ship as the turn starts.
function validateRestore(ship: Ship, restore: Restore | null): void {
  if (restore !== "navigation") {
    return;
  }

  const reason = restoreRefusal(ship, restore);

  if (reason !== null) {
    throw new Error(`can't restore navigation: ${reason}`);
  }
}

function validateBurn(ship: Ship, burn: Burn, expedition: TargetKind | null): void {
  // An index check would accept ["push"], which converts to the key.
  const isKnown = BURN_KINDS.includes(burn);

  if (!isKnown) {
    throw new Error(`${String(burn)} is not a burn`);
  }

  const reason = burnRefusal(ship, burn, expedition);

  if (reason !== null) {
    throw new Error(`can't ${burn}: ${reason}`);
  }
}

function validateRefit(ship: Ship, refit: RefitPlan | null): void {
  if (refit === null) {
    return;
  }

  const reason = refitRefusal(ship, refit);

  if (reason === null) {
    return;
  }

  if ("system" in refit) {
    throw new Error(`can't repair the drive: ${reason}`);
  }

  if ("roomId" in refit) {
    throw new Error(`can't repair the ${refit.roomId}: ${reason}`);
  }

  throw new Error(`can't refit ${refit.bayId} with the ${refit.module}: ${reason}`);
}

function validatePods(
  ship: Ship,
  seed: number,
  pods: PodChoices,
  wake: readonly SleeperId[],
): void {
  const reason = podChoicesRefusal(ship, seed, pods, wake);

  if (reason !== null) {
    throw new Error(`can't settle the failing pods: ${reason}`);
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
