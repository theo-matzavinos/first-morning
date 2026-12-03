import { For, Show } from "solid-js";

import {
  EMBRYO_POINTS,
  lifeSupportParts,
  reachesStar,
  SLEEPER_POINTS,
  type Person,
  type Ship,
  type SkillKind,
  type SleeperId,
} from "../sim";
import { MODULE_NAMES } from "./refit-panel";
import { JOURNEYMAN } from "./teaching";
import type { TurnOutcome } from "./turn";

// The cryo part of the generation turn: life support's places, the sleepers
// to wake and the crew size births refill to in the choose phase, and who woke
// and what the births thawed in the outcome. The turn screen owns the wake
// selection and the target and passes them to passGeneration (docs/adr/0006).

// Below this refill target the panel warns that the crew may die out: the P2
// balance lost lean crews of 6 and 7 to a crew-dead watch (prototype-3).
const LEAN_CREW = 8;

type CryoPanelProps = {
  // The ship as the turn starts, before anyone wakes: its crew, bays and bank.
  // The turn that reaches the star, or an empty bank, thaws no embryos, so it
  // has no target (birthControl).
  ship: Ship;
  // The sleepers chosen so far, each still in `ship.cryo`.
  wake: readonly SleeperId[];
  crewTarget: number;
  onWake: (id: SleeperId, isWaking: boolean) => void;
  // Called with -1 or +1; the screen keeps the target in range.
  onTargetChange: (change: number) => void;
};

// The rows come from the incoming bank, so a staged wake keeps its checkbox to
// undo it. An unchecked box is disabled while no place is free; a checked one
// never is.
export function CryoPanel(props: CryoPanelProps) {
  const lines = () => cryoLines(props.ship, props.wake.length, props.crewTarget);
  const capacity = () => lifeSupportParts(props.ship.bays).total;

  return (
    <section class="turn-cryo" aria-labelledby="turn-cryo-heading">
      <h2 id="turn-cryo-heading">Cryo bank</h2>
      <p class="turn-note" role="status">
        {lines().lifeSupport}
      </p>
      <Show
        when={props.ship.cryo.sleepers.length > 0}
        fallback={<p class="turn-note">No sleepers are left in the bank.</p>}
      >
        <fieldset>
          <legend>Sleepers</legend>
          <ul>
            <For each={props.ship.cryo.sleepers}>
              {(sleeper) => {
                const isWaking = () => props.wake.includes(sleeper.id);
                const box = () => wakeBox(isWaking(), lines().full);

                return (
                  <li>
                    <label class={{ "is-refused": box().disabled }}>
                      <input
                        type="checkbox"
                        checked={isWaking()}
                        disabled={box().disabled}
                        aria-describedby={box().describedBy}
                        onChange={(event) => props.onWake(sleeper.id, event.currentTarget.checked)}
                      />{" "}
                      Wake <span class="turn-name">{sleeper.name}</span> {sleeper.age} ·{" "}
                      {sleeper.skill.kind} {sleeper.skill.level.toFixed(2)}, journeyman
                    </label>
                  </li>
                );
              }}
            </For>
          </ul>
          <p id="turn-cryo-full" class="turn-note">
            {lines().full}
          </p>
          <p class="turn-note">{lines().sleepers}</p>
        </fieldset>
      </Show>
      <Show when={birthControl(props.ship) === "approach"}>
        <p class="turn-note">
          No children are born on the approach. The embryos stay frozen; if a colony is founded,
          each counts +{EMBRYO_POINTS}.
        </p>
      </Show>
      <Show when={birthControl(props.ship) === "empty"}>
        <p class="turn-note">{lines().embryos}</p>
      </Show>
      <Show when={birthControl(props.ship) === "refill"}>
        <div class="turn-birth-control">
          <span id="turn-crew-target-label">Refill the crew to</span>
          <span class="turn-stepper">
            <button
              type="button"
              aria-label="Refill to one fewer"
              aria-disabled={ariaBoolean(props.crewTarget === 0)}
              onClick={() => props.onTargetChange(-1)}
            >
              −
            </button>
            <output aria-labelledby="turn-crew-target-label">{props.crewTarget}</output>
            <button
              type="button"
              aria-label="Refill to one more"
              aria-disabled={ariaBoolean(props.crewTarget >= capacity())}
              onClick={() => props.onTargetChange(1)}
            >
              +
            </button>
          </span>
        </div>
        <p class="turn-note">{lines().embryos}</p>
        <p class="turn-note">
          0 or 1: no births, since anyone who survives meets 1. Nobody is put back to sleep.
        </p>
        <Show when={lines().lean}>{(lean) => <p class="turn-warning">{lean()}</p>}</Show>
      </Show>
    </section>
  );
}

// What the births part of the panel shows: the approach note, the empty bank's
// note, or the refill stepper. Only with embryos to thaw does a target change
// anything.
export type BirthControl = "approach" | "empty" | "refill";

export function birthControl(ship: Ship): BirthControl {
  if (reachesStar(ship)) {
    return "approach";
  }

  if (ship.cryo.embryos === 0) {
    return "empty";
  }

  return "refill";
}

// Why this turn trains no apprentices, or null when births can come: the
// curriculum gives way to this reason and the turn passes an even one.
export function noApprenticesReason(ship: Ship, crewTarget: number): string | null {
  const control = birthControl(ship);

  if (control === "approach") {
    return "No one is born on the approach, so there is no one to teach.";
  }

  if (control === "empty") {
    return "The embryo bank is empty, so no one is born and there is no one to teach.";
  }

  if (crewTarget === 0) {
    return "The refill target is 0, so no one is born and there is no one to teach.";
  }

  if (!targetBearsChildren(crewTarget)) {
    return "Anyone who survives already meets a refill target of 1, so no one is born and there is no one to teach.";
  }

  return null;
}

// Whether a refill target can bring a birth: births only come while someone is
// left alive, and anyone left alive already meets a target of 1.
export function targetBearsChildren(crewTarget: number): boolean {
  return crewTarget > 1;
}

// Whether a sleeper can wake into the incoming crew: one is banked and life
// support has a place. Read on the incoming ship, so a staged wake into the
// last place doesn't change it.
export function canWake(ship: Ship): boolean {
  return ship.cryo.sleepers.length > 0 && ship.crew.length < lifeSupportParts(ship.bays).total;
}

// A sleeper's checkbox: an unchecked one is disabled, and says why, while life
// support is full; a checked one never is, so a staged wake can be undone.
export function wakeBox(
  isWaking: boolean,
  full: string | null,
): { disabled: boolean; describedBy: string | undefined } {
  if (isWaking || full === null) {
    return { disabled: false, describedBy: undefined };
  }

  return { disabled: true, describedBy: "turn-cryo-full" };
}

export type CryoLines = {
  // Places taken and where they come from.
  lifeSupport: string;
  // Why no one else can wake, or null while a place is free.
  full: string | null;
  sleepers: string;
  embryos: string;
  // The die-out warning for a lean target, or null.
  lean: string | null;
};

export function cryoLines(ship: Ship, waking: number, crewTarget: number): CryoLines {
  const parts = lifeSupportParts(ship.bays);
  const awake = ship.crew.length + waking;
  const sources = [`rooms ${parts.rooms}`];
  let counts = `Life support: ${awake} of ${parts.total} places`;

  for (const { module, places } of parts.modules) {
    sources.push(`${MODULE_NAMES[module]} +${places}`);
  }

  if (waking > 0) {
    counts += ` · ${waking} waking`;
  }

  let full: string | null = null;

  if (awake >= parts.total) {
    full = "Life support is full: no one else can wake.";
  }

  let embryos = "The embryo bank is empty: no one can be born.";

  if (ship.cryo.embryos > 0) {
    embryos = `Each birth thaws an embryo · ${ship.cryo.embryos} left · each still frozen at the star: +${EMBRYO_POINTS}.`;
  }

  let lean: string | null = null;

  if (crewTarget < LEAN_CREW) {
    lean =
      "A smaller crew keeps more embryos frozen, but one bad watch or turn can leave nobody awake.";
  }

  return {
    lifeSupport: `${counts} · ${sources.join(" · ")}`,
    full,
    sleepers: `A sleeper wakes before the years pass: they build, age and teach this turn's apprentices, if any are born. Each still frozen at the star: +${SLEEPER_POINTS}.`,
    embryos,
    lean,
  };
}

// The outcome's cryo lines: who woke and what became of them, before the deaths.
export function CryoReport(props: { outcome: TurnOutcome }) {
  return (
    <Show when={props.outcome.woken.length > 0}>
      <h2>Woken</h2>
      <ul>
        <For each={wokenLines(props.outcome)}>{(line) => <li>{line}</li>}</For>
      </ul>
    </Show>
  );
}

// One line per woken sleeper: their skill, whether they survived the years,
// how many apprentices trained in that skill (the turn doesn't track who
// taught whom) and whether a journeyman still holds it at the turn's end.
export function wokenLines(outcome: TurnOutcome): string[] {
  return outcome.woken.map((person) => {
    const death = outcome.died.find((other) => other.person.id === person.id);
    const kind = person.skill?.kind;
    const parts = [`${person.name}, ${kind ?? "untrained"}`];

    if (death === undefined) {
      parts.push("survived the years");
    } else {
      parts.push(`died at ${death.ageAtDeath}`);
    }

    if (kind === undefined) {
      return `${parts.join(" · ")}.`;
    }

    const trained = outcome.born.filter((newborn) => newborn.skill?.kind === kind).length;

    if (trained === 1) {
      parts.push(`1 ${kind} apprentice trained`);
    } else if (trained > 1) {
      parts.push(`${trained} ${kind} apprentices trained`);
    }

    if (holdsSkill(outcome.ship.crew, kind)) {
      parts.push(`a journeyman holds ${kind}`);
    } else {
      parts.push(`no journeyman holds ${kind} now`);
    }

    return `${parts.join(" · ")}.`;
  });
}

// What the births thawed and what stopped them.
export function birthsLine(outcome: TurnOutcome): string {
  const count = outcome.born.length;
  const left = outcome.ship.cryo.embryos;

  if (outcome.birthStop === "approach") {
    if (left === 1) {
      return "No children are born on the approach: 1 embryo stays frozen.";
    }

    return `No children are born on the approach: ${left} embryos stay frozen.`;
  }

  if (count === 0) {
    if (outcome.birthStop === "target") {
      return "No births: the crew already meets the refill target.";
    }

    return `No births: ${STOP_REASONS[outcome.birthStop]}.`;
  }

  return `${count} ${embryosWord(count)} thawed, ${left} left: ${STOP_REASONS[outcome.birthStop]}.`;
}

const STOP_REASONS: Record<Exclude<TurnOutcome["birthStop"], "approach">, string> = {
  zero: "the refill target is 0",
  nobody: "nobody was left to raise them",
  capacity: "life support is full",
  target: "the crew reached the refill target",
  embryos: "the embryo bank is empty",
};

function embryosWord(count: number): string {
  if (count === 1) {
    return "embryo";
  }

  return "embryos";
}

function holdsSkill(crew: readonly Person[], kind: SkillKind): boolean {
  return crew.some((member) => member.skill?.kind === kind && member.skill.level >= JOURNEYMAN);
}

function ariaBoolean(value: boolean): "true" | "false" {
  if (value) {
    return "true";
  }

  return "false";
}
