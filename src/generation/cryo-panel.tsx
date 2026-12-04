import { flush, For, Show } from "solid-js";

import {
  BURNS,
  EMBRYO_POINTS,
  EXPEDITION_FUEL_COST,
  GENE_POOL_MAX,
  lifeSupportCapacity,
  lifeSupportParts,
  reachesStar,
  SLEEPER_POINTS,
  type Person,
  type Burn,
  type Ship,
  type SkillKind,
  type Sleeper,
  type SleeperId,
  type TargetKind,
} from "../sim";
import { birthSourceRefusal } from "./cryo";
import { formatFuel } from "./fuel-panel";
import { childhoodDeathOdds, GENE_POOL_STEP, NATURAL_PARENTS, type BirthSource } from "./gene-pool";
import {
  failingPods,
  POD_FAILURE_ODDS,
  POD_REPAIR_FUEL,
  podNumber,
  podRepairCost,
  type PodChoice,
  type PodChoices,
} from "./pods";
import { MODULE_NAMES } from "./refit-panel";
import { JOURNEYMAN } from "./teaching";
import type { TurnOutcome } from "./turn";

// The cryo part of the generation turn: life support's places, the sleepers
// to wake, each failing pod's answer, the crew size births refill to and where
// the births come from in the choose phase, and what became of the failing
// pods, who woke and what the births did in the outcome. The turn screen owns
// the wake selection, the pod answers, the target and the birth source and
// passes them to passGeneration (docs/adr/0006, docs/adr/0007, docs/adr/0011).

// Below this refill target the panel warns that the crew may die out: the P2
// balance lost lean crews of 6 and 7 to a crew-dead watch (prototype-3).
const LEAN_CREW = 8;

type CryoPanelProps = {
  // The ship as the turn starts, before anyone wakes: its crew, bays and bank.
  // The turn that reaches the star has no births, so it has no target and no
  // source to choose (birthControl).
  ship: Ship;
  // The sleepers chosen so far, each still in `ship.cryo`. A failing pod's
  // sleeper is never among them: they wake through their pod's answer.
  wake: readonly SleeperId[];
  // This turn's failing pods (failingPods), in bank order.
  failing: readonly SleeperId[];
  // The answers given so far, one per failing pod at most.
  pods: PodChoices;
  // Each failing pod's answers checked against the rest of the draft
  // (podAnswerRefusals).
  podRefusals: Partial<Record<SleeperId, PodRefusals>>;
  onPodChoice: (id: SleeperId, choice: PodChoice) => void;
  crewTarget: number;
  birthSource: BirthSource;
  onWake: (id: SleeperId, isWaking: boolean) => void;
  // Called with -1 or +1; the screen keeps the target in range.
  onTargetChange: (change: number) => void;
  onBirthSourceChange: (source: BirthSource) => void;
};

// The rows come from the incoming bank, so a staged wake keeps its checkbox to
// undo it, and a failing pod keeps its answers to change. An unchecked box is
// disabled while no place is free; a checked one never is. Wakes are counted
// together, elective and forced.
export function CryoPanel(props: CryoPanelProps) {
  const waking = () => props.wake.length + forcedWakes(props.failing, props.pods);
  const lines = () => cryoLines(props.ship, waking(), props.crewTarget, props.birthSource);
  const capacity = () => lifeSupportParts(props.ship).total;
  const isApproach = () => birthControl(props.ship) === "approach";
  const sources = () =>
    birthSourceLines(props.ship, props.crewTarget, props.ship.crew.length + waking());
  const hasDamagedPods = () => props.ship.cryo.sleepers.some((sleeper) => sleeper.pod !== "sound");
  const embryoRefusalId = () => {
    if (sources().embryoRefusal === null) {
      return undefined;
    }

    return "turn-embryo-refusal";
  };
  const parentsNoteId = () => {
    if (sources().parents === null) {
      return undefined;
    }

    return "turn-natural-parents";
  };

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
                    <Show
                      when={props.failing.includes(sleeper.id)}
                      fallback={
                        <label class={{ "is-refused": box().disabled }}>
                          <input
                            type="checkbox"
                            checked={isWaking()}
                            disabled={box().disabled}
                            aria-describedby={box().describedBy}
                            onChange={(event) => {
                              const input = event.currentTarget;

                              props.onWake(sleeper.id, input.checked);
                              flush();
                              // A refused wake leaves the box as clicked.
                              input.checked = isWaking();
                            }}
                          />{" "}
                          Wake <span class="turn-name">{sleeper.name}</span> {sleeper.age} ·{" "}
                          {sleeperSkill(sleeper)}
                          <Show when={sleeper.pod !== "sound"}>
                            {" "}
                            ·{" "}
                            <span class="turn-pod-damaged">
                              {sleeper.pod === "awaiting-splice"
                                ? awaitingPodNote()
                                : damagedPodNote()}
                            </span>
                          </Show>
                        </label>
                      }
                    >
                      <FailingPod
                        sleeper={sleeper}
                        choice={props.pods[sleeper.id]}
                        refusals={props.podRefusals[sleeper.id]}
                        onChoose={(choice) => props.onPodChoice(sleeper.id, choice)}
                      />
                    </Show>
                  </li>
                );
              }}
            </For>
          </ul>
          <p id="turn-cryo-full" class="turn-note">
            {lines().full}
          </p>
          <p class="turn-note">{lines().sleepers}</p>
          <Show when={hasDamagedPods()}>
            <p class="turn-note">{damagedPodsNote(isApproach())}</p>
          </Show>
        </fieldset>
      </Show>
      <Show when={isApproach()}>
        <p class="turn-note">
          No children are born on the approach. The embryos stay frozen; if a colony is founded,
          each counts +{EMBRYO_POINTS}.
        </p>
      </Show>
      <Show when={!isApproach()}>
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
        <p class="turn-note">{stepperNote(props.birthSource)}</p>
      </Show>
      <fieldset class="turn-birth-source" disabled={isApproach()}>
        <legend>Births</legend>
        <label class={{ "is-refused": sources().embryoRefusal !== null }}>
          <input
            type="radio"
            name="turn-birth-source"
            checked={props.birthSource === "embryos"}
            disabled={sources().embryoRefusal !== null}
            aria-describedby={embryoRefusalId()}
            onChange={() => props.onBirthSourceChange("embryos")}
          />
          <span>{sources().embryos}</span>
        </label>
        <Show when={sources().embryoRefusal}>
          {(refusal) => (
            <p id="turn-embryo-refusal" class="turn-note">
              {refusal()}
            </p>
          )}
        </Show>
        <label>
          <input
            type="radio"
            name="turn-birth-source"
            checked={props.birthSource === "natural"}
            aria-describedby={parentsNoteId()}
            onChange={() => props.onBirthSourceChange("natural")}
          />
          <span>{sources().natural}</span>
        </label>
        <Show when={sources().parents}>
          {(parents) => (
            <p id="turn-natural-parents" class="turn-note">
              {parents()}
            </p>
          )}
        </Show>
      </fieldset>
      <Show when={!isApproach()}>
        <p class="turn-note">{lines().embryos}</p>
        <Show when={lines().lean}>{(lean) => <p class="turn-warning">{lean()}</p>}</Show>
      </Show>
    </section>
  );
}

const POD_ANSWERS: readonly { choice: PodChoice; label: (sleeper: Sleeper) => string }[] = [
  { choice: "wake", label: () => "Wake them now" },
  { choice: "repair", label: repairLabel },
  { choice: "let-go", label: () => "Let them go" },
];

// A pod whose repair is paid and only awaits its splice is repaired again free.
export function repairLabel(sleeper: Pick<Sleeper, "pod">): string {
  const cost = podRepairCost(sleeper);

  if (cost === 0) {
    return "Repair the pod · already paid";
  }

  return `Repair the pod · ${cost} fuel`;
}

type FailingPodProps = {
  sleeper: Sleeper;
  choice: PodChoice | undefined;
  refusals: PodRefusals | undefined;
  onChoose: (choice: PodChoice) => void;
};

// A failing pod's answers: one radio group of its own, so answering one pod
// never clears another, and nothing checked until the player answers. A
// refused answer is disabled with its reason shown under it; the checked one
// never is, so it can always be kept. The group is described by the reasons
// too, since a disabled radio takes no focus: someone tabbing in hears why
// only the others are open.
function FailingPod(props: FailingPodProps) {
  const pod = podNumber(props.sleeper.id);
  const refusalOf = (choice: PodChoice) => {
    if (props.choice === choice) {
      return null;
    }

    return props.refusals?.[choice] ?? null;
  };
  const refusalIdOf = (choice: PodChoice) => `turn-pod-${pod}-${choice}-refusal`;
  const describedBy = () => {
    const ids = POD_ANSWERS.filter((answer) => refusalOf(answer.choice) !== null).map((answer) =>
      refusalIdOf(answer.choice),
    );

    return ids.length > 0 ? ids.join(" ") : undefined;
  };

  return (
    <fieldset class="turn-pod" aria-describedby={describedBy()}>
      <legend>
        <span class="turn-pod-mark" aria-hidden="true">
          ▲
        </span>{" "}
        Pod {pod} is failing{failingCause(props.sleeper)}:{" "}
        <span class="turn-name">{props.sleeper.name}</span> {props.sleeper.age} ·{" "}
        {sleeperSkill(props.sleeper)}
      </legend>
      <For each={POD_ANSWERS}>
        {(answer) => {
          const isChecked = () => props.choice === answer.choice;
          const refusal = () => refusalOf(answer.choice);
          const refusalId = refusalIdOf(answer.choice);

          return (
            <>
              <label class={{ "is-refused": refusal() !== null }}>
                <input
                  type="radio"
                  name={`turn-pod-${pod}`}
                  value={answer.choice}
                  checked={isChecked()}
                  disabled={refusal() !== null}
                  aria-describedby={refusal() === null ? undefined : refusalId}
                  onChange={() => props.onChoose(answer.choice)}
                />{" "}
                {answer.label(props.sleeper)}
              </label>
              <Show when={refusal()}>
                {(reason) => (
                  <p id={refusalId} class="turn-note">
                    {reason()}
                  </p>
                )}
              </Show>
            </>
          );
        }}
      </For>
    </fieldset>
  );
}

// Why a failing pod's row says more than "is failing": its repair paid and its
// splice missed, its alarm ran out last watch (docs/adr/0016), or both.
export function failingCause(sleeper: Pick<Sleeper, "pod" | "alarmRanOut">): string {
  const isAwaiting = sleeper.pod === "awaiting-splice";

  if (isAwaiting && sleeper.alarmRanOut) {
    return " again after its splice was missed and its alarm ran out last watch";
  }

  if (isAwaiting) {
    return " again, its splice missed";
  }

  if (sleeper.alarmRanOut) {
    return " after its alarm ran out last watch";
  }

  return "";
}

function sleeperSkill(sleeper: Sleeper): string {
  return `${sleeper.skill.kind} ${sleeper.skill.level.toFixed(2)}, journeyman`;
}

// The Cryo note while any pod isn't sound: the odds stay stated even when
// every such pod is failing and no row says them, with the alarm's exception
// (docs/adr/0016).
// On the approach no watch follows to splice a pod repaired now.
export function damagedPodsNote(isApproach = false): string {
  const failing = `The ray damaged some pods. Each pod damaged, or repaired and awaiting its splice, has a ${chanceWords(POD_FAILURE_ODDS)} chance to fail every turn, the approach included, and fails for certain if its alarm ran out in the last watch: then its sleeper wakes now, the pod is repaired (${POD_REPAIR_FUEL} fuel, or nothing if its repair is already paid), or the sleeper is let go.`;

  if (isApproach) {
    return `${failing} No watch follows to splice a repaired pod: its sleeper reaches the star in it.`;
  }

  return `${failing} A repaired pod is sound once an engineer splices it in the next watch; until then it can fail again, and repairing it again costs nothing.`;
}

export function damagedPodNote(): string {
  return `pod damaged: ${chanceWords(POD_FAILURE_ODDS)} a turn to fail`;
}

export function awaitingPodNote(): string {
  return `repair paid, awaits its splice: ${chanceWords(POD_FAILURE_ODDS)} a turn to fail`;
}

// How many failing pods are answered with a wake.
export function forcedWakes(failing: readonly SleeperId[], pods: PodChoices): number {
  return failing.filter((id) => pods[id] === "wake").length;
}

// What a failing pod's answers are weighed against: the rest of the turn's
// draft.
export type PodDraft = {
  // The elective wakes.
  wake: readonly SleeperId[];
  pods: PodChoices;
  // The target chosen so far, or null.
  expedition: TargetKind | null;
  // The drive's burn chosen so far.
  burn: Burn;
};

// Each answer's refusal for a pod, or null when it can be chosen.
export type PodRefusals = Record<PodChoice, string | null>;

// Why each answer for a failing pod would be refused against the rest of the
// draft. The pod's own answer is set aside, so replacing it frees its place or
// its fuel first; whatever else was chosen first holds. Wake needs a place in
// life support after the other wakes; repair needs its fuel after the other
// repairs, the expedition and the drive's burn. Letting go is never refused.
export function podAnswerRefusals(
  ship: Ship,
  seed: number,
  id: SleeperId,
  draft: PodDraft,
): PodRefusals {
  let otherWakes = 0;
  // The other repairs that cost fuel, and what they cost together: a repeat
  // repair is free, so it takes nothing.
  let otherRepairs = 0;
  let otherRepairFuel = 0;
  const failing = new Set(failingPods(ship, seed));

  // Read per failing pod, the way settlePods reads the answers.
  for (const sleeper of ship.cryo.sleepers) {
    if (sleeper.id === id || !failing.has(sleeper.id)) {
      continue;
    }

    if (draft.pods[sleeper.id] === "wake") {
      otherWakes += 1;
    }

    if (draft.pods[sleeper.id] === "repair" && podRepairCost(sleeper) > 0) {
      otherRepairs += 1;
      otherRepairFuel += podRepairCost(sleeper);
    }
  }

  const own = ship.cryo.sleepers.find((sleeper) => sleeper.id === id);
  const cost = own === undefined ? POD_REPAIR_FUEL : podRepairCost(own);

  const places = lifeSupportCapacity(ship) - ship.crew.length - draft.wake.length - otherWakes;
  let wake: string | null = null;

  if (places <= 0) {
    wake = "Life support is full: no place to wake them.";
  }

  // What else this turn's fuel is drafted for, named for the refusal.
  const takers: { name: string; fuel: number }[] = [];

  if (draft.expedition !== null) {
    takers.push({ name: "the expedition", fuel: EXPEDITION_FUEL_COST });
  }

  if (BURNS[draft.burn].fuel > 0) {
    takers.push({ name: `the ${draft.burn}`, fuel: BURNS[draft.burn].fuel });
  }

  if (otherRepairs === 1) {
    takers.push({ name: "the other repair", fuel: otherRepairFuel });
  } else if (otherRepairs > 1) {
    takers.push({ name: "the other repairs", fuel: otherRepairFuel });
  }

  let taken = 0;

  for (const taker of takers) {
    taken += taker.fuel;
  }

  const fuel = ship.resources.fuel;
  let repair: string | null = null;

  if (fuel - taken < cost) {
    const held = formatFuel(fuel);
    let detail = `the ship holds ${held}`;

    if (takers.length > 0) {
      const names = takers.map((taker) => taker.name);
      const isOne = takers.length === 1 && otherRepairs <= 1;

      detail = `${andList(names)} ${isOne ? "takes" : "take"} ${taken} of ${held}`;
    }

    repair = `Repair needs ${cost} fuel; ${detail}.`;
  }

  return { wake, repair, "let-go": null };
}

// What the births part of the panel shows: the approach note, or the refill
// stepper and the birth source. An empty bank still refills, with natural
// births.
export type BirthControl = "approach" | "refill";

export function birthControl(ship: Ship): BirthControl {
  if (reachesStar(ship)) {
    return "approach";
  }

  return "refill";
}

// Why this turn trains no apprentices, or null when births can come: the
// curriculum gives way to this reason and the turn passes an even one.
// `awake` counts the staged wakes, so undoing one can't leave the curriculum
// asking for hours no one will use.
export function noApprenticesReason(
  ship: Ship,
  crewTarget: number,
  source: BirthSource,
  awake: number,
): string | null {
  if (birthControl(ship) === "approach") {
    return "No one is born on the approach, so there is no one to teach.";
  }

  if (crewTarget === 0) {
    return "The refill target is 0, so no one is born and there is no one to teach.";
  }

  if (crewTarget === 1) {
    return "Anyone who survives already meets a refill target of 1, so no one is born and there is no one to teach.";
  }

  if (!targetBearsChildren(crewTarget, source)) {
    return `Natural births need ${NATURAL_PARENTS} adults, who already meet a refill target of ${crewTarget}, so no one is born and there is no one to teach.`;
  }

  const lacksParents = source === "natural" && awake < NATURAL_PARENTS;

  if (lacksParents) {
    return `Natural births need ${NATURAL_PARENTS} adults, so no one is born and there is no one to teach.`;
  }

  return null;
}

// Whether a refill target can bring a birth: births only come while someone is
// left alive, and anyone left alive already meets a target of 1. Natural births
// need two survivors, who already meet a target of 2.
export function targetBearsChildren(crewTarget: number, source: BirthSource): boolean {
  if (source === "natural") {
    return crewTarget > NATURAL_PARENTS;
  }

  return crewTarget > 1;
}

// The note under the stepper: which targets bring no births from this source.
export function stepperNote(source: BirthSource): string {
  if (source === "natural") {
    return `0 to ${NATURAL_PARENTS}: no natural births, since the ${NATURAL_PARENTS} adults they need already meet it. Nobody is put back to sleep.`;
  }

  return "0 or 1: no births, since anyone who survives meets 1. Nobody is put back to sleep.";
}

export type BirthSourceLines = {
  // Each radio option's label: what a birth from it costs, does to the gene
  // pool and risks this turn.
  embryos: string;
  natural: string;
  // Why embryo births can't be chosen, or null.
  embryoRefusal: string | null;
  // Who must survive for natural births, or null when there are none to have.
  parents: string | null;
};

// The source options, from the incoming ship, the target and the crew awake
// as the turn starts (staged wakes counted). Natural births are never refused:
// with fewer than two awake they say no one is born.
export function birthSourceLines(ship: Ship, crewTarget: number, awake: number): BirthSourceLines {
  const isApproach = birthControl(ship) === "approach";
  const refusal = birthSourceRefusal(ship, "embryos");
  let embryoRefusal: string | null = null;

  if (refusal !== null && !isApproach) {
    embryoRefusal = `${capitalize(refusal)}.`;
  }

  let embryoEffect = `+${GENE_POOL_STEP} each, up to ${GENE_POOL_MAX} · always healthy`;

  if (ship.genePool >= GENE_POOL_MAX) {
    embryoEffect = `always healthy · the pool is already at ${GENE_POOL_MAX}`;
  }

  const bearsEmbryos =
    !isApproach && refusal === null && targetBearsChildren(crewTarget, "embryos");

  if (!bearsEmbryos) {
    embryoEffect = "no embryo births this turn";
  }

  const hasParents = awake >= NATURAL_PARENTS;
  const bearsNaturally = !isApproach && hasParents && targetBearsChildren(crewTarget, "natural");
  let naturalEffect = "no natural births this turn";
  let parents: string | null = null;

  if (bearsNaturally) {
    naturalEffect = `−${GENE_POOL_STEP} each, down to 0 · ${childhoodRisk(ship.genePool)}`;

    if (ship.genePool <= 0) {
      naturalEffect = `the pool is already at 0 · ${childhoodRisk(ship.genePool)}`;
    }

    parents = `${NATURAL_PARENTS} adults must survive the years for natural births.`;

    if (awake === NATURAL_PARENTS) {
      parents = "Every adult awake must survive the years for natural births.";
    }
  }

  return {
    embryos: `Thaw embryos · ${ship.cryo.embryos} left · ${embryoEffect}`,
    natural: `Natural births · no embryo · ${naturalEffect}`,
    embryoRefusal,
    parents,
  };
}

// This turn's risk to each natural birth, from the pool as the turn starts.
function childhoodRisk(genePool: number): string {
  const odds = childhoodDeathOdds(genePool);

  if (odds === 0) {
    return "healthy this turn";
  }

  return `${chanceWords(odds)} die in childhood this turn`;
}

// The odds the screen states, in words: "1 in 4", "1 in 2", "3 in 4".
export function chanceWords(odds: number): string {
  if (odds === 0.25) {
    return "1 in 4";
  }

  if (odds === 0.75) {
    return "3 in 4";
  }

  if (odds === 0.5) {
    return "1 in 2";
  }

  return `${Math.round(odds * 100)} in 100`;
}

function capitalize(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

// Whether a sleeper can wake into the incoming crew: one is banked and life
// support has a place. Read on the incoming ship, so a staged wake into the
// last place doesn't change it.
export function canWake(ship: Ship): boolean {
  return wakeableCount(ship) > 0;
}

// How many sleepers can wake into this crew: those banked, up to the places
// life support has free.
export function wakeableCount(ship: Ship): number {
  const places = lifeSupportParts(ship).total - ship.crew.length;

  return Math.max(0, Math.min(ship.cryo.sleepers.length, places));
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

export function cryoLines(
  ship: Ship,
  waking: number,
  crewTarget: number,
  source: BirthSource,
): CryoLines {
  const parts = lifeSupportParts(ship);
  const awake = ship.crew.length + waking;
  const sources = [`rooms ${parts.rooms}`];
  const offline: string[] = [];
  const awaiting: string[] = [];

  for (const { room } of parts.offline) {
    if (ship.roomCondition[room].status === "awaiting-commission") {
      awaiting.push(room);
    } else {
      offline.push(room);
    }
  }

  // Rooms out of order give no places until repaired, and a repaired one none
  // until it is commissioned in a watch, so say which.
  if (offline.length > 0) {
    sources.push(`${andList(offline)} offline`);
  }

  if (awaiting.length > 0) {
    sources.push(
      `${andList(awaiting)} ${awaiting.length === 1 ? "awaits" : "await"} commissioning`,
    );
  }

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

  let embryos = `Each embryo birth thaws one embryo; each still frozen at the star: +${EMBRYO_POINTS}.`;

  if (source === "natural") {
    embryos = `Natural births thaw no embryos; each still frozen at the star: +${EMBRYO_POINTS}.`;
  }

  if (ship.cryo.embryos === 0) {
    embryos = "No embryos will count at the star.";
  }

  let lean: string | null = null;

  if (crewTarget < LEAN_CREW) {
    lean = "With a smaller crew, one bad watch or turn can leave nobody awake.";

    if (source === "embryos") {
      lean =
        "A smaller crew keeps more embryos frozen, but one bad watch or turn can leave nobody awake.";
    }
  }

  return {
    lifeSupport: `${counts} · ${sources.join(" · ")}`,
    full,
    sleepers: `A sleeper wakes before the years pass and ages this turn. They wake earthborn. An engineer can build, and a sleeper can teach their skill where the curriculum gives it hours; during a schism, anyone left unintegrated does neither (see Integration). Each still frozen at the star: +${SLEEPER_POINTS}.`,
    embryos,
    lean,
  };
}

// The outcome's cryo lines: what became of each failing pod, then each pod
// whose splice the last watch missed that didn't fail, then who woke and what
// became of them, before the deaths. `incoming` is the ship as the turn began.
export function CryoReport(props: { incoming: Ship; outcome: TurnOutcome; isLastTurn?: boolean }) {
  const missed = () => missedPodLines(props.incoming, props.outcome, props.isLastTurn);

  return (
    <>
      <Show when={props.outcome.pods.length > 0}>
        <h2>Failing pods</h2>
        <ul>
          <For each={podReportLines(props.outcome, props.isLastTurn)}>
            {(line) => <li>{line}</li>}
          </For>
        </ul>
      </Show>
      <Show when={missed().length > 0}>
        <h2>Repaired pods</h2>
        <ul>
          <For each={missed()}>{(line) => <li>{line}</li>}</For>
        </ul>
      </Show>
      <Show when={props.outcome.woken.length > 0}>
        <h2>Woken</h2>
        <ul>
          <For each={wokenLines(props.outcome)}>{(line) => <li>{line}</li>}</For>
        </ul>
      </Show>
    </>
  );
}

// One line per pod whose splice the last watch missed and that didn't fail this
// turn, in bank order: it still awaits its splice, or its sleeper was woken
// from it and it needs none. A missed pod that failed is under Failing pods.
export function missedPodLines(incoming: Ship, outcome: TurnOutcome, isLastTurn = false): string[] {
  const lines: string[] = [];

  for (const sleeper of incoming.cryo.sleepers) {
    const hasFailed = outcome.pods.some((pod) => pod.sleeper.id === sleeper.id);

    if (sleeper.pod !== "awaiting-splice" || hasFailed) {
      continue;
    }

    const pod = `Pod ${podNumber(sleeper.id)}`;
    const isBanked = outcome.ship.cryo.sleepers.some((other) => other.id === sleeper.id);

    if (!isBanked) {
      lines.push(
        `${pod}'s splice was missed last watch, but ${sleeper.name} was woken from it: it needs none now.`,
      );
    } else if (isLastTurn) {
      lines.push(
        `${pod} still awaits its splice: last watch's crew didn't get to it. No watch follows to splice it.`,
      );
    } else {
      lines.push(
        `${pod} still awaits its splice: last watch's crew didn't get to it. It awaits its splice in the next watch.`,
      );
    }
  }

  return lines;
}

// One line per pod that failed this turn, in bank order: the answer and what
// it did. A woken sleeper's own line follows under Woken. A repaired pod
// awaits its splice (docs/adr/0014); `pod.sleeper` is the bank as the turn
// started, so a repeat repair reads as already paid.
export function podReportLines(outcome: TurnOutcome, isLastTurn = false): string[] {
  return outcome.pods.map((pod) => {
    const number = podNumber(pod.sleeper.id);
    let failed = `Pod ${number} failed.`;
    const name = pod.sleeper.name;

    if (pod.sleeper.pod === "awaiting-splice") {
      failed = `Pod ${number} failed again, its splice missed last watch.`;
    }

    if (pod.choice === "wake") {
      return `${failed} ${pod.woken?.name ?? name} was woken.`;
    }

    if (pod.choice === "repair") {
      let waits = "it awaits its splice in the next watch";

      if (isLastTurn) {
        waits = "it reaches the star awaiting its splice";
      }

      if (pod.sleeper.pod === "awaiting-splice") {
        return `${failed} It was repaired, its repair already paid; ${name} sleeps on, and ${waits}.`;
      }

      return `Pod ${number} failed and was repaired for ${podRepairCost(pod.sleeper)} fuel; ${name} sleeps on, and ${waits}.`;
    }

    return `${failed} ${name} was let go and died in it.`;
  });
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

// What the births thawed, how many joined the crew, and what stopped them.
// The stop is judged on every birth, a child who died in childhood included.
export function birthsLine(outcome: TurnOutcome): string {
  const count = outcome.born.length;
  const attempts = count + outcome.diedYoung.length;
  const left = outcome.ship.cryo.embryos;

  if (outcome.birthStop === "approach") {
    if (left === 1) {
      return "No children are born on the approach: 1 embryo stays frozen.";
    }

    return `No children are born on the approach: ${left} embryos stay frozen.`;
  }

  if (attempts === 0) {
    if (outcome.birthStop === "target") {
      return "No births: the crew already meets the refill target.";
    }

    return `No births: ${STOP_REASONS[outcome.birthStop]}.`;
  }

  if (outcome.birthSource === "natural") {
    return naturalBirthsLine(outcome, attempts, outcome.birthStop);
  }

  return `${count} ${embryosWord(count)} thawed, ${left} left: ${STOP_REASONS[outcome.birthStop]}.`;
}

const STOP_REASONS: Record<Exclude<TurnOutcome["birthStop"], "approach">, string> = {
  zero: "the refill target is 0",
  nobody: "nobody was left to raise them",
  capacity: "life support is full",
  target: "the crew reached the refill target",
  parents: `natural births need ${NATURAL_PARENTS} adults to survive the years`,
  embryos: "the embryo bank is empty",
};

// "4 natural births, 2 joined the crew; the refill counts the 2 who died in
// childhood: births stopped at the refill target."
// With children lost the crew falls short of what stopped the births, so the
// stop names the limit the births reached, not the crew.
function naturalBirthsLine(
  outcome: TurnOutcome,
  attempts: number,
  birthStop: Exclude<TurnOutcome["birthStop"], "approach">,
): string {
  const count = outcome.born.length;
  const lost = outcome.diedYoung.length;
  const left = outcome.ship.cryo.embryos;
  let birth = "births";

  if (attempts === 1) {
    birth = "birth";
  }

  let detail = `${count} joined the crew; no embryos thawed, ${left} left`;

  if (lost === 1) {
    detail = `${count} joined the crew; the refill counts the child who died in childhood`;
  }

  if (lost > 1) {
    detail = `${count} joined the crew; the refill counts the ${lost} who died in childhood`;
  }

  let stop = STOP_REASONS[birthStop];
  const fellShort = lost > 0;

  if (fellShort && birthStop === "target") {
    stop = "births stopped at the refill target";
  }

  if (fellShort && birthStop === "capacity") {
    stop = "births stopped at the life support limit";
  }

  return `${attempts} natural ${birth}, ${detail}: ${stop}.`;
}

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

function andList(items: readonly string[]): string {
  if (items.length <= 1) {
    return items.join("");
  }

  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
