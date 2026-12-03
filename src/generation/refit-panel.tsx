import { createMemo, createSignal, flush, For, Show, untrack } from "solid-js";

import {
  BAY_IDS,
  MODULE_KINDS,
  MODULES,
  type Bay,
  type BayId,
  type ModuleKind,
  type Ship,
} from "../sim";
import { moduleYearsBurn } from "./fuel";
import {
  buildCapacity,
  countEngineers,
  moduleRefusal,
  type RefitPlan,
  type RefitProgress,
} from "./refit";

// The refit part of the generation turn: the bays, the crew's pace and one
// optional plan in the choose phase, and what the crew built in the outcome.
// The turn screen owns the plan and passes it to passGeneration.

export const MODULE_NAMES: Record<ModuleKind, string> = {
  "hydroponics-bay": "hydroponics bay",
  "air-scrubber": "air scrubber",
  school: "school",
  "archive-vault": "archive vault",
};

const BAY_NAMES: Record<BayId, string> = {
  "bay-1": "Bay 1, behind the reactor",
  "bay-2": "Bay 2, behind the medbay",
  "bay-3": "Bay 3, behind the archive",
};

const BAY_NUMBERS: Record<BayId, string> = { "bay-1": "bay 1", "bay-2": "bay 2", "bay-3": "bay 3" };

// Nobody aboard knows engineering, so a planned refit spends its feedstock and
// waits: the panel's warning and each module's described-by pace line.
export function refitsStall(ship: Ship): boolean {
  return buildCapacity(ship.crew) === 0;
}

type RefitPanelProps = {
  // The ship as the turn starts, any sleepers chosen to wake already in its
  // crew: its bays, feedstock and crew.
  ship: Ship;
  // The draft; when set, its bay is the one shown as chosen.
  plan: RefitPlan | null;
  // Called with one whole plan, or null for none, on every choice.
  onPlan: (plan: RefitPlan | null) => void;
  // On the voyage's last turn no later turn burns fuel for what is built, so
  // a module's price in fuel isn't shown.
  isLastTurn: boolean;
};

export function RefitPanel(props: RefitPanelProps) {
  const emptyBays: BayId[] = [];

  // Bays and feedstock are fixed for the turn; only the crew follows the wake
  // choice, so these are read once.
  const incoming = untrack(() => props.ship);

  for (const bayId of BAY_IDS) {
    if (incoming.bays[bayId].status === "empty") {
      emptyBays.push(bayId);
    }
  }

  // The bay a module goes into while no module is chosen; kept when one is.
  const [preferredBay, setPreferredBay] = createSignal<BayId | undefined>(emptyBays[0]);
  const hasEmptyBay = emptyBays.length > 0;
  const hasFeedstock = incoming.resources.feedstock > 0;
  // The crew can change while the panel is up (a sleeper woken or left asleep),
  // so these follow it.
  const canBuild = createMemo(() => !refitsStall(props.ship));
  // With nobody to build, each module choice is described by the pace line.
  const stallNote = createMemo(() => {
    if (canBuild()) {
      return undefined;
    }

    return "turn-refit-pace";
  });

  function chosenBay(): BayId | undefined {
    if (props.plan !== null) {
      return props.plan.bayId;
    }

    return preferredBay();
  }

  // Reads lag until Solid flushes, so apply earlier edits before reading.
  function chooseModule(module: ModuleKind | null): void {
    flush();

    const bayId = chosenBay();

    if (module === null || bayId === undefined) {
      props.onPlan(null);

      return;
    }

    props.onPlan({ bayId, module });
  }

  function chooseBay(bayId: BayId): void {
    flush();
    setPreferredBay(bayId);

    const plan = props.plan;

    if (plan === null) {
      props.onPlan(null);

      return;
    }

    props.onPlan({ bayId, module: plan.module });
  }

  return (
    <section class="turn-refit" aria-labelledby="turn-refit-heading">
      <h2 id="turn-refit-heading">Refit · {props.ship.resources.feedstock} feedstock</h2>
      <ul class="turn-bays">
        <For each={BAY_IDS}>
          {(bayId) => (
            <li>
              {BAY_NAMES[bayId]}: {describeBay(props.ship.bays[bayId])}
            </li>
          )}
        </For>
      </ul>
      <p id="turn-refit-pace" class="turn-note">
        {describePace(props.ship)}
      </p>
      <Show when={!hasFeedstock}>
        <p class="turn-note">No feedstock yet: expeditions bring it in.</p>
      </Show>
      <Show when={!hasEmptyBay}>
        <p class="turn-note">Every bay is in use.</p>
      </Show>

      <div class="turn-refit-choices">
        <fieldset>
          <legend>Module</legend>
          <ul>
            <li>
              <label>
                <input
                  type="radio"
                  name="refit-module"
                  checked={props.plan === null}
                  onChange={() => chooseModule(null)}
                />{" "}
                No refit
              </label>
            </li>
            <For each={MODULE_KINDS}>
              {(module) => {
                const reason = moduleRefusal(incoming, module);
                const isOffered = reason === null && hasEmptyBay;

                return (
                  <li>
                    <label class={{ "is-refused": !isOffered }}>
                      <input
                        type="radio"
                        name="refit-module"
                        checked={props.plan?.module === module}
                        disabled={!isOffered}
                        aria-describedby={stallNote()}
                        onChange={() => chooseModule(module)}
                      />{" "}
                      {capitalise(MODULE_NAMES[module])} · {MODULES[module].feedstockCost} feedstock
                      <Show when={refitNote(module, props.isLastTurn)}>
                        {(note) => <> · {note()}</>}
                      </Show>
                      <Show when={reason}>{(text) => <> · {text()}</>}</Show>
                    </label>
                  </li>
                );
              }}
            </For>
          </ul>
        </fieldset>

        <Show when={hasEmptyBay}>
          <fieldset>
            <legend>Into</legend>
            <ul>
              <For each={emptyBays}>
                {(bayId) => (
                  <li>
                    <label>
                      <input
                        type="radio"
                        name="refit-bay"
                        checked={chosenBay() === bayId}
                        onChange={() => chooseBay(bayId)}
                      />{" "}
                      {BAY_NAMES[bayId]}
                    </label>
                  </li>
                )}
              </For>
            </ul>
          </fieldset>
        </Show>
      </div>
      <p class="turn-warning" role="status">
        <Show when={props.plan !== null && !canBuild()}>
          If you let twenty years pass, this refit spends its feedstock and waits for an engineer.
        </Show>
      </p>
      <p class="turn-note">
        The feedstock is spent when the years pass. The crew build the refit nearest done first.
      </p>
    </section>
  );
}

type RefitReportProps = {
  refits: readonly RefitProgress[];
  // What the crew could build this turn (TurnOutcome.capacity).
  capacity: number;
};

export function RefitReport(props: RefitReportProps) {
  return (
    <Show when={props.refits.length > 0}>
      <h2>Refits</h2>
      <ul>
        <For each={props.refits}>
          {(refit) => <li>{describeProgress(refit, props.capacity)}</li>}
        </For>
      </ul>
    </Show>
  );
}

function describeBay(bay: Bay): string {
  if (bay.status === "empty") {
    return "empty";
  }

  if (bay.status === "built") {
    return MODULE_NAMES[bay.module];
  }

  return `${MODULE_NAMES[bay.module]}, ${percent(bay.progress)} built`;
}

export function describePace(ship: Ship): string {
  const engineers = countEngineers(ship.crew);
  const capacity = buildCapacity(ship.crew);

  if (capacity === 0) {
    return "Nobody aboard knows engineering: refits stall.";
  }

  const parts: string[] = [];

  if (engineers.journeymen > 0) {
    parts.push(
      `${engineers.journeymen} engineering ${plural(engineers.journeymen, "journeyman", "journeymen")}`,
    );
  }

  if (engineers.others > 0) {
    parts.push(`${engineers.others} other ${plural(engineers.others, "engineer", "engineers")}`);
  }

  return `${parts.join(" and ")}: ${capacity} of a refit a turn.`;
}

function describeProgress(refit: RefitProgress, capacity: number): string {
  const module = MODULE_NAMES[refit.module];
  const where = BAY_NUMBERS[refit.bayId];

  if (refit.progress >= 1) {
    return `The crew finished the ${module} in ${where}.`;
  }

  if (refit.gained > 0) {
    return `The ${module} in ${where} is ${percent(refit.progress)} built.`;
  }

  if (capacity > 0) {
    return `The ${module} in ${where} waited: the crew spent the years on another refit.`;
  }

  return `The ${module} refit in ${where} stalled: there were no engineers aboard when the turn began.`;
}

function percent(progress: number): string {
  return `${Math.round(progress * 100)}%`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(count: number, one: string, many: string): string {
  if (count === 1) {
    return one;
  }

  return many;
}

// What a module changes for every later turn, shown where the refit is chosen:
// the fuel it adds to the years' burn and the places it adds to life support.
// None on the last turn, whatever the option's state, since no turn follows;
// none for a module that does neither.
export function refitNote(module: ModuleKind, isLastTurn: boolean): string | null {
  const fuel = moduleYearsBurn(module);
  const places = MODULES[module].lifeSupport;
  const changes = [];

  if (fuel > 0) {
    changes.push(`+${fuel} fuel a turn`);
  }

  if (places > 0) {
    changes.push(`+${places} life support places`);
  }

  if (isLastTurn || changes.length === 0) {
    return null;
  }

  return `${changes.join(" and ")}, from the turn after it is built`;
}
