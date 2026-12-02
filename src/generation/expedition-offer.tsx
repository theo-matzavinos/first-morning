import { flush, For, Show } from "solid-js";

import {
  BRAKING_RESERVE,
  EXPEDITION_FUEL_COST,
  TARGETS,
  type HazardKind,
  type Ship,
  type TargetKind,
} from "../sim";
import { expeditionRefusal } from "./expedition";
import { fuelAfterTurn } from "./fuel";
import { formatFuel } from "./fuel-panel";

// The expedition part of the generation turn: the targets in range this turn
// and one optional choice in the choose phase, and what was chosen in the
// outcome. The turn screen owns the choice and passes it to passGeneration.

export const TARGET_NAMES: Record<TargetKind, string> = {
  comet: "comet",
  "derelict-probe": "derelict probe",
  "debris-field": "debris field",
};

const HAZARD_NAMES: Record<HazardKind, string> = {
  "ice-fragments": "ice fragments",
  "live-reactor": "a live reactor",
  "hull-collapse": "hull collapse",
  "drifting-debris": "drifting debris",
};

type ExpeditionOfferProps = {
  // The ship as the turn starts: its fuel.
  ship: Ship;
  // The turn seed the offers and refusals are read from.
  seed: number;
  // This turn's targets (expeditionOffers), in offer order.
  offers: readonly TargetKind[];
  choice: TargetKind | null;
  // Called with the target, or null for none, on every choice.
  onChoose: (target: TargetKind | null) => void;
};

export function ExpeditionOffer(props: ExpeditionOfferProps) {
  // Reads lag until Solid flushes, so apply earlier edits before reading.
  function choose(target: TargetKind | null): void {
    flush();
    props.onChoose(target);
  }

  return (
    <section class="turn-expedition" aria-labelledby="turn-expedition-heading">
      <h2 id="turn-expedition-heading">
        Expedition · {formatFuel(props.ship.resources.fuel)} fuel
      </h2>
      <Show
        when={props.offers.length > 0}
        fallback={<p class="turn-note">No targets in range this turn.</p>}
      >
        <fieldset>
          <legend>Match course with</legend>
          <ul>
            <li>
              <label>
                <input
                  type="radio"
                  name="expedition-target"
                  checked={props.choice === null}
                  onChange={() => choose(null)}
                />{" "}
                No expedition
              </label>
            </li>
            <For each={props.offers}>
              {(target) => {
                const reason = expeditionRefusal(props.ship, props.seed, target);

                return (
                  <li>
                    <label class={{ "is-refused": reason !== null }}>
                      <input
                        type="radio"
                        name="expedition-target"
                        checked={props.choice === target}
                        disabled={reason !== null}
                        onChange={() => choose(target)}
                      />{" "}
                      {capitalise(TARGET_NAMES[target])} · {describeHaul(target)} ·{" "}
                      {describeHazard(target)} · {EXPEDITION_FUEL_COST} fuel
                      <Show when={reason} fallback={<>, {describeLeft(props.ship, target)}</>}>
                        {(text) => <> · {text()}</>}
                      </Show>
                    </label>
                  </li>
                );
              }}
            </For>
          </ul>
        </fieldset>
        <p class="turn-note">
          The fuel is burned when the years pass, with the years' own burn. The target is in range
          during the next watch, in place of a breach: send up to three crew out on EVA and call
          them back before their suit air runs out.
        </p>
      </Show>
    </section>
  );
}

type ExpeditionReportProps = {
  // TurnOutcome.expedition.
  expedition: TargetKind | null;
};

export function ExpeditionReport(props: ExpeditionReportProps) {
  return (
    <Show when={props.expedition}>
      {(target) => (
        <>
          <h2>Expedition</h2>
          <p>
            The ship burned {EXPEDITION_FUEL_COST} fuel to meet the {TARGET_NAMES[target()]}. It
            will be in range during the next watch.
          </p>
        </>
      )}
    </Show>
  );
}

function describeHaul(target: TargetKind): string {
  const spec = TARGETS[target];
  const parts: string[] = [];

  if (spec.haul.water > 0) {
    parts.push(`${spec.haul.water} water ice`);
  }

  if (spec.haul.feedstock > 0) {
    parts.push(`${spec.haul.feedstock} feedstock`);
  }

  if (spec.recordChance > 0) {
    parts.push("maybe a lost archive record");
  }

  return parts.join(", ");
}

// How often, on average, each crew member working the target is struck.
function describeHazard(target: TargetKind): string {
  const spec = TARGETS[target];
  const names = spec.hazards.map((hazard) => HAZARD_NAMES[hazard]).join(" or ");

  return `${names} about every ${spec.hazardEverySeconds} s each`;
}

// What an offer expeditionRefusal accepts leaves after the turn (the
// expedition and the years' burn, as passGeneration charges them), and whether
// that is below the braking reserve or empty. Offers come only before the last
// turn, so an empty tank always means an unpowered next watch; the warning
// sits on the option so it shows where the choice is made.
export function describeLeft(ship: Ship, target: TargetKind): string {
  const fuel = fuelAfterTurn(ship, target);

  if (fuel === 0) {
    return "leaves 0 after the years, below the braking reserve: nothing aboard will be powered in the next watch";
  }

  if (fuel < BRAKING_RESERVE) {
    return `leaves ${formatFuel(fuel)} after the years, below the braking reserve`;
  }

  return `leaves ${formatFuel(fuel)} after the years`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
