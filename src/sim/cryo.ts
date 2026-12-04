import { nextFloat, nextInt, pick, type RngSource } from "./rng";
import { SKILLS, type Skill, type SkillKind } from "./ship";

// The cryo bank: the ship's frozen cargo. Sleepers are earthborn adults frozen
// at the age they left, each in their own pod; embryos are a count. A
// generation turn can wake a sleeper into the crew and thaw an embryo for each
// birth; what is still banked at the star counts toward the colony score
// (docs/adr/0006). A watch carries the bank, changing it only when crew splice
// a repaired pod sound (docs/adr/0014) or a pod alarm left to run out flags its
// sleeper (alarmRanOut, docs/adr/0016). Numbers are the P2 balance's
// (prototype-1 to 4), to tune by play.

// Pod n holds sleeper-n; ids are never reused, so a woken sleeper's pod stays
// empty.
export type SleeperId = `sleeper-${number}`;

// The ray damages some pods (ray.ts); a damaged pod can fail in a generation
// turn (src/generation/pods.ts). A repair paid in a turn leaves the pod
// awaiting its splice: still at risk until crew splice it in a watch, which
// makes it sound (docs/adr/0014).
export type PodCondition = "sound" | "damaged" | "awaiting-splice";

export type Sleeper = {
  id: SleeperId;
  name: string;
  // Frozen: a sleeper ages only once woken.
  age: number;
  // Every sleeper left Earth with a trade.
  skill: Skill;
  // The sleeper's pod; it leaves the bank with them when they wake or are lost.
  pod: PodCondition;
  // This watch's pod alarm on the pod ran out (pod-alarm.ts): unless the pod
  // is sound by then, it fails in the next generation turn without a roll,
  // which clears this (src/generation/pods.ts).
  alarmRanOut: boolean;
};

export type CryoBank = {
  // In pod order.
  sleepers: Sleeper[];
  embryos: number;
};

// One sleeper per skill, so each wake is a choice of skill. A literal, not
// SKILLS.length: ship.ts imports this module, so SKILLS isn't ready when it loads.
export const STARTING_SLEEPERS = 5;
export const STARTING_EMBRYOS = 40;

// What each still frozen at the star adds to the colony score: a sleeper is a
// trained adult, an embryo a child the colony still has to raise.
// The colony score's crew term (src/app/colony-score.ts), kept beside the
// cargo weights a wake trades it against.
export const CREW_POINTS = 10;
export const SLEEPER_POINTS = 20;
export const EMBRYO_POINTS = 5;

const SLEEPER_AGE_MIN = 25;
const SLEEPER_AGE_MAX = 45;
// Journeymen all: earthborn experts.
const SLEEPER_LEVEL_MIN = 0.6;
const SLEEPER_LEVEL_SPREAD = 0.3;

// Rolled after the crew, from the names the crew didn't take (`unusedNames`
// loses each one picked), so the crew's draws are the same with or without a
// bank. Pod 1 gets a seeded skill and the rest follow SKILLS' order from it,
// the draws the P2 balance and UI prototypes ran. SKILLS is read only inside
// the call: ship.ts imports this module.
export function createCryoBank(source: RngSource, unusedNames: string[]): CryoBank {
  const firstSkill = nextInt(source, 0, SKILLS.length - 1);
  const sleepers: Sleeper[] = [];

  for (let index = 0; index < STARTING_SLEEPERS; index += 1) {
    const name = pick(source, unusedNames);
    const kind = skillAt(firstSkill + index);

    unusedNames.splice(unusedNames.indexOf(name), 1);
    sleepers.push({
      id: `sleeper-${index + 1}`,
      name,
      age: nextInt(source, SLEEPER_AGE_MIN, SLEEPER_AGE_MAX),
      skill: { kind, level: SLEEPER_LEVEL_MIN + nextFloat(source) * SLEEPER_LEVEL_SPREAD },
      pod: "sound",
      alarmRanOut: false,
    });
  }

  return { sleepers, embryos: STARTING_EMBRYOS };
}

// "5 sleepers · 40 embryos": the bank as the watch's sidebar shows it; the
// vault label puts each count on its own line.
export function formatCryoBank(cryo: CryoBank, separator = " · "): string {
  const sleepers = cryo.sleepers.length;
  let sleeperText = `${sleepers} sleepers`;
  let embryoText = `${cryo.embryos} embryos`;

  if (sleepers === 1) {
    sleeperText = "1 sleeper";
  }

  if (cryo.embryos === 1) {
    embryoText = "1 embryo";
  }

  return `${sleeperText}${separator}${embryoText}`;
}

// The banked pods the ray damaged, by number in pod order, then those repaired
// and awaiting their splice (docs/adr/0014): "pods 2, 4 and 5 damaged", "pod 3
// damaged · pod 2 awaits its splice", "pods 1 and 4 await their splice"; null
// when every pod is sound. The vault's glass, in words.
export function formatDamagedPods(cryo: CryoBank): string | null {
  const parts: string[] = [];
  const damaged = podNumbers(cryo, "damaged");
  const awaiting = podNumbers(cryo, "awaiting-splice");

  if (damaged.length > 0) {
    parts.push(`${podList(damaged)} damaged`);
  }

  if (awaiting.length === 1) {
    parts.push(`${podList(awaiting)} awaits its splice`);
  } else if (awaiting.length > 1) {
    parts.push(`${podList(awaiting)} await their splice`);
  }

  if (parts.length === 0) {
    return null;
  }

  return parts.join(" · ");
}

function podNumbers(cryo: CryoBank, pod: PodCondition): string[] {
  return cryo.sleepers
    .filter((sleeper) => sleeper.pod === pod)
    .map((sleeper) => sleeper.id.slice("sleeper-".length));
}

// "pod 3", "pods 1 and 3", "pods 2, 4 and 5".
function podList(numbers: readonly string[]): string {
  const rest = [...numbers];
  const last = rest.pop();

  if (rest.length === 0) {
    return `pod ${last}`;
  }

  return `pods ${rest.join(", ")} and ${last}`;
}

function skillAt(position: number): SkillKind {
  const kind = SKILLS[position % SKILLS.length];

  if (kind === undefined) {
    throw new Error("SKILLS is empty");
  }

  return kind;
}
