import type { CryoBank, SleeperId } from "./cryo";
import { DECK } from "./deck";
import { nextFloat, nextInt, pick, type RngSource } from "./rng";
import type { Ship } from "./ship";
import type { SeedContext, TaskKindSpec, TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

// A pod alarm (docs/adr/0016): a cryo pod that isn't sound alarms during a
// watch. Crew steady it from the medbay, by its south wall, the side facing
// the vault. Steadying only closes the alarm; left to run out, the pod fails
// in the next generation turn without its roll (Sleeper.alarmRanOut, read by
// failingPods in src/generation/pods.ts). Numbers are first guesses, for W6 to
// tune.

const ALARM_CHANCE = 1 / 2;
const OPENS_EARLIEST = 20 * TICKS_PER_SECOND;
const OPENS_LATEST = 120 * TICKS_PER_SECOND;

export const POD_ALARM: TaskKindSpec = {
  name: "Pod alarm",
  label(task) {
    if (task.subject === null) {
      return "pod";
    }

    return `pod ${podOf(task.subject)}`;
  },
  canWork(member) {
    const kind = member.skill?.kind;

    return kind === "engineering" || kind === "medicine";
  },
  work: 20 * TICKS_PER_SECOND,
  clock: 60 * TICKS_PER_SECOND,
  seed: seedAlarm,
  // A pod made sound during the watch (W2's splice) clears its alarm
  // (docs/adr/0015).
  cleared(watch, task) {
    const sleeper = watch.cryo.sleepers.find((candidate) => candidate.id === task.subject);

    return sleeper === undefined || sleeper.pod === "sound";
  },
  // A pod made sound on the tick it would run out is cleared first; this
  // stays as the total rule.
  escalate(draft, task) {
    for (const sleeper of draft.cryo.sleepers) {
      if (sleeper.id === task.subject && sleeper.pod !== "sound") {
        sleeper.alarmRanOut = true;
      }
    }
  },
};

// The chance is drawn every watch. On a hit, a pod that isn't sound and still
// holds its sleeper is picked, unless none is or the medbay is this watch's
// breach (airless once it opens, so nobody could work it); then nothing more is
// drawn.
function seedAlarm(ship: Ship, source: RngSource, { breachRoom }: SeedContext): TaskSeed[] {
  const sounds = nextFloat(source) < ALARM_CHANCE;
  const unsound: SleeperId[] = [];

  for (const sleeper of ship.cryo.sleepers) {
    if (sleeper.pod !== "sound") {
      unsound.push(sleeper.id);
    }
  }

  const isMedbayAirless = breachRoom === "medbay";

  if (!sounds || unsound.length === 0 || isMedbayAirless) {
    return [];
  }

  const medbay = DECK.rooms.medbay;
  const subject = pick(source, unsound);

  return [
    {
      kind: "pod-alarm",
      roomId: "medbay",
      x: medbay.x + medbay.width / 2,
      y: medbay.y + medbay.height - 1,
      opensAt: nextInt(source, OPENS_EARLIEST, OPENS_LATEST),
      subject,
    },
  ];
}

// The banked pods whose alarm ran out and that still aren't sound, by number
// in pod order ("pod 3 fails next turn", "pods 2 and 3 fail next turn"), or
// null when none is: what the watch's pod alarm cost, for the Cryo line. A pod
// spliced sound after its alarm ran out has nothing left to fail.
export function formatAlarmedPods(cryo: CryoBank): string | null {
  const numbers: string[] = [];

  for (const sleeper of cryo.sleepers) {
    if (sleeper.alarmRanOut && sleeper.pod !== "sound") {
      numbers.push(podOf(sleeper.id));
    }
  }

  const last = numbers.pop();

  if (last === undefined) {
    return null;
  }

  if (numbers.length === 0) {
    return `pod ${last} fails next turn`;
  }

  return `pods ${numbers.join(", ")} and ${last} fail next turn`;
}

// "sleeper-3" is pod 3.
function podOf(subject: string): string {
  return subject.slice("sleeper-".length);
}
