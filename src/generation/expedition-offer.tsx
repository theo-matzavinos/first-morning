import { flush, For, Show } from "solid-js";

import {
  BRAKING_RESERVE,
  EXPEDITION_FUEL_COST,
  TARGETS,
  type Burn,
  type HazardKind,
  type Ship,
  type TargetKind,
} from "../sim";
import { expeditionRefusal } from "./expedition";
import { burnRefusal, fuelAfterTurn } from "./fuel";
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
  // The ship as the turn starts, the pod repairs paid: its fuel. It changes
  // as repairs are chosen, so each offer's refusal is read from it live.
  ship: Ship;
  // The turn seed the offers and refusals are read from.
  seed: number;
  // This turn's targets (expeditionOffers), in offer order.
  offers: readonly TargetKind[];
  choice: TargetKind | null;
  // The burn chosen so far: each offer's fuel left is quoted with it, or with
  // coasting when the target would leave too little for it.
  burn: Burn;
  // Called with the target, or null for none, on every choice.
  onChoose: (target: TargetKind | null) => void;
};

export function ExpeditionOffer(props: ExpeditionOfferProps) {
  // Reads lag until Solid flushes, so apply earlier edits before reading.
  function choose(target: TargetKind | null): void {
    flush();
    props.onChoose(target);
  }

  // The refused targets' labels, so a player moving by focus, which skips a
  // disabled radio, still hears why it is unavailable.
  function refusedOffers(): string | undefined {
    const ids = props.offers
      .filter((target) => expeditionRefusal(props.ship, props.seed, target) !== null)
      .map(refusedOfferId);

    return ids.length > 0 ? ids.join(" ") : undefined;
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
        <fieldset aria-describedby={refusedOffers()}>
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
                // Read from the ship as it changes: a pod repair can leave too
                // little fuel for a target offered all turn.
                const reason = () => expeditionRefusal(props.ship, props.seed, target);

                return (
                  <li>
                    <label id={refusedOfferId(target)} class={{ "is-refused": reason() !== null }}>
                      <input
                        type="radio"
                        name="expedition-target"
                        checked={props.choice === target}
                        disabled={reason() !== null}
                        onChange={() => choose(target)}
                      />{" "}
                      {capitalise(TARGET_NAMES[target])} · {describeHaul(target)} ·{" "}
                      {describeHazard(target)} · {EXPEDITION_FUEL_COST} fuel
                      <Show
                        when={reason()}
                        fallback={<>, {describeLeft(props.ship, target, props.burn)}</>}
                      >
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
          If you choose a target, its fuel is burned when the years pass, with the years' own burn,
          and the next watch is an expedition watch, which has no breach: send up to three crew out
          on EVA and call them back before their suit air runs out.
        </p>
      </Show>
    </section>
  );
}

function refusedOfferId(target: TargetKind): string {
  return `expedition-offer-${target}`;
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
// expedition, the drive's burn and the years' burn, as passGeneration charges
// them), and whether that is below the braking reserve or empty. With this
// target the drafted burn may cost more than the fuel left: then the turn
// coasts (the turn screen switches it when the target is chosen), so the offer
// quotes coasting and says so. Offers come only before the last turn, so an
// empty tank always means an unpowered next watch; the warning sits on the
// option so it shows where the choice is made.
export function describeLeft(ship: Ship, target: TargetKind, burn: Burn = "coast"): string {
  const isPayable = burnRefusal(ship, burn, target) === null;
  let passing: Burn = "coast";

  if (isPayable) {
    passing = burn;
  }

  const fuel = fuelAfterTurn(ship, target, passing);
  let left = `leaves ${formatFuel(fuel)} after the years`;

  if (fuel === 0) {
    left =
      "leaves 0 after the years, below the braking reserve: nothing aboard will be powered in the next watch";
  } else if (fuel < BRAKING_RESERVE) {
    left = `leaves ${formatFuel(fuel)} after the years, below the braking reserve`;
  }

  if (passing !== burn) {
    return `${left}; the drive coasts: the expedition leaves too little for the ${burn}`;
  }

  return left;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
