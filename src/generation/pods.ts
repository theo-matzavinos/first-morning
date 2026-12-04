import type { Person, Ship, Sleeper, SleeperId } from "../sim";
import { nextFloat, toSeed } from "../sim/rng";

// Failing pods: the ray damaged some cryo pods (src/sim/ray.ts), and in every
// generation turn, the approach included, each pod that isn't sound (damaged,
// or repaired and awaiting its splice) still holding a sleeper may fail. A failing pod needs one answer before the years pass: wake
// the sleeper now, repair the pod for fuel, or let the sleeper go. A repaired
// pod awaits its splice in the next watch and can fail again until then; a
// repeat repair is free, and once spliced it is sound for the rest of the
// voyage (docs/adr/0014). passGeneration and the turn screen share these rules
// (docs/adr/0011). Numbers are the P5 balance's (prototype-1 to 3), to tune by
// play.

export const POD_FAILURE_ODDS = 0.5;
// Fuel, charged as the turn starts, before the expedition and the years.
export const POD_REPAIR_FUEL = 300;

// What repairing this pod costs: nothing when its repair is already paid and
// it only awaits its splice.
export function podRepairCost(sleeper: Pick<Sleeper, "pod">): number {
  if (sleeper.pod === "awaiting-splice") {
    return 0;
  }

  return POD_REPAIR_FUEL;
}

export type PodChoice = "wake" | "repair" | "let-go";

// One answer per failing pod, keyed by its sleeper; only own enumerable keys
// count (answersOf).
export type PodChoices = Partial<Record<SleeperId, PodChoice>>;

// What became of a failing pod: the sleeper as banked, the answer, and the
// person they woke as for a wake.
export type PodOutcome = {
  sleeper: Sleeper;
  choice: PodChoice;
  woken: Person | null;
};

// Each pod rolls from its own stream salted off the turn seed, so one pod's
// wake, loss or repair never moves another's roll. The P5 prototypes' salts,
// so the pods they saw fail fail here too.
const POD_SALTS = [0x1af8_20bd, 0x9b2f_3c61, 0xcd52_b78f, 0x4ea7_6aab, 0x76fc_90e5] as const;

const POD_CHOICES: readonly PodChoice[] = ["wake", "repair", "let-go"];

// "sleeper-3" is pod 3.
export function podNumber(id: SleeperId): number {
  return Number(id.slice("sleeper-".length));
}

// The sleepers whose pods fail this turn, in bank order: not sound (damaged,
// or repaired and awaiting its splice), still banked, and their pod's roll
// under the odds.
export function failingPods(ship: Ship, seed: number): SleeperId[] {
  const failing: SleeperId[] = [];

  for (const sleeper of ship.cryo.sleepers) {
    if (sleeper.pod === "sound") {
      continue;
    }

    // Its pod alarm ran out in the watch (src/sim/pod-alarm.ts,
    // docs/adr/0016): it fails without a roll.
    if (sleeper.alarmRanOut) {
      failing.push(sleeper.id);

      continue;
    }

    const salt = POD_SALTS[podNumber(sleeper.id) - 1];

    if (salt === undefined) {
      throw new Error(`${sleeper.id} has no pod`);
    }

    const fails = nextFloat({ rng: toSeed(seed ^ salt) }) < POD_FAILURE_ODDS;

    if (fails) {
      failing.push(sleeper.id);
    }
  }

  return failing;
}

// The answers as given: the record's own enumerable entries, what JSON
// carries. Every reader goes through it, so a hidden or inherited key is no
// answer anywhere.
function answersOf(pods: PodChoices): ReadonlyMap<string, PodChoice | undefined> {
  return new Map(Object.entries(pods));
}

// Null when the answers settle this turn's failing pods: one known answer for
// each failing pod and none for any other, no failing pod's sleeper among the
// elective wakes, and the repairs within the fuel. Whether the wakes fit life
// support stays wakeRefusal's (cryo.ts).
export function podChoicesRefusal(
  ship: Ship,
  seed: number,
  pods: PodChoices,
  wake: readonly SleeperId[],
): string | null {
  const isFailing = new Set<string>(failingPods(ship, seed));
  const answers = answersOf(pods);
  let fuel = 0;

  for (const sleeper of ship.cryo.sleepers) {
    const id = sleeper.id;

    if (!isFailing.has(id)) {
      continue;
    }

    const choice = answers.get(id);

    if (choice === undefined) {
      return `pod ${podNumber(id)} is failing and needs an answer`;
    }

    if (!POD_CHOICES.includes(choice)) {
      return `${String(choice)} is not an answer for a failing pod`;
    }

    if (choice === "repair") {
      fuel += podRepairCost(sleeper);
    }
  }

  for (const [id, choice] of answers) {
    if (choice !== undefined && !isFailing.has(id)) {
      return `${id}'s pod is not failing`;
    }
  }

  // An indexed loop, so a hole in a sparse array is checked rather than skipped.
  for (let index = 0; index < wake.length; index += 1) {
    const id = wake[index];

    if (id !== undefined && isFailing.has(id)) {
      return `pod ${podNumber(id)} is failing: answer it instead of waking ${id}`;
    }
  }

  if (fuel > ship.resources.fuel) {
    return `the repairs need ${fuel} fuel and the ship holds ${ship.resources.fuel}`;
  }

  return null;
}

// The ship as the turn starts once the failing pods are answered, before
// anyone wakes: each repaired pod awaits its splice, its fuel (podRepairCost)
// paid, and each sleeper let go has left the bank. The wake list is the
// elective one as submitted, then the failing pods answered with a wake;
// wakeSleepers checks it and wakes them in bank order. Only the bank and the fuel change, so it composes on top of
// any other staged ship. An unanswered failing pod is left as it is, so the
// screen can preview before every answer is in; passGeneration refuses that.
// Every pod alarm that ran out is answered this turn, so the bank it returns
// has every alarmRanOut cleared, also on a draft whose answers aren't all in.
// The ship it is given is never written: validation (podChoicesRefusal), the
// screen's failing pods and the report (podOutcomes) read the incoming bank.
export function settlePods(
  ship: Ship,
  seed: number,
  pods: PodChoices,
  wake: readonly SleeperId[],
): { ship: Ship; wake: SleeperId[] } {
  const isFailing = new Set(failingPods(ship, seed));
  const answers = answersOf(pods);
  const sleepers: Sleeper[] = [];
  const forced: SleeperId[] = [];
  let fuel = ship.resources.fuel;

  for (const sleeper of ship.cryo.sleepers) {
    let choice: PodChoice | undefined;

    if (isFailing.has(sleeper.id)) {
      choice = answers.get(sleeper.id);
    }

    if (choice === "let-go") {
      continue;
    }

    if (choice === "repair") {
      fuel -= podRepairCost(sleeper);
      sleepers.push({ ...sleeper, pod: "awaiting-splice" });

      continue;
    }

    if (choice === "wake") {
      forced.push(sleeper.id);
    }

    sleepers.push(sleeper);
  }

  return {
    ship: {
      ...ship,
      resources: { ...ship.resources, fuel },
      cryo: { ...ship.cryo, sleepers: withoutAlarms(sleepers) },
    },
    wake: [...wake, ...forced],
  };
}

// A pod alarm's flag lasts one turn: the settled bank carries none, whatever
// each pod's answer was. Only a flagged sleeper is copied.
function withoutAlarms(sleepers: readonly Sleeper[]): Sleeper[] {
  const cleared: Sleeper[] = [];

  for (const sleeper of sleepers) {
    if (sleeper.alarmRanOut) {
      cleared.push({ ...sleeper, alarmRanOut: false });

      continue;
    }

    cleared.push(sleeper);
  }

  return cleared;
}

// The turn's failing pods and what became of them, in bank order. `woken` is
// the crew who joined as the turn started, in bank order (wakeSleepers), so it
// pairs with every wake, elective and forced, in bank order: an earlier
// elective wake never shifts a pod's person.
export function podOutcomes(
  ship: Ship,
  seed: number,
  pods: PodChoices,
  wake: readonly SleeperId[],
  woken: readonly Person[],
): PodOutcome[] {
  const failing = new Set(failingPods(ship, seed));
  const answers = answersOf(pods);
  const waking = new Set(wake);
  const personFor = new Map<SleeperId, Person>();
  let next = 0;

  for (const sleeper of ship.cryo.sleepers) {
    if (!waking.has(sleeper.id)) {
      continue;
    }

    const person = woken[next];

    if (person !== undefined) {
      personFor.set(sleeper.id, structuredClone(person));
    }

    next += 1;
  }

  const outcomes: PodOutcome[] = [];

  for (const sleeper of ship.cryo.sleepers) {
    const choice = answers.get(sleeper.id);

    if (!failing.has(sleeper.id) || choice === undefined) {
      continue;
    }

    outcomes.push({
      sleeper: structuredClone(sleeper),
      choice,
      woken: personFor.get(sleeper.id) ?? null,
    });
  }

  return outcomes;
}
