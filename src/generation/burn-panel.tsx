import { For, Show } from "solid-js";

import {
  BURN_KINDS,
  BURNS,
  formatDistance,
  isWorking,
  travel,
  turnsToStar,
  type Burn,
  type Ship,
  type TargetKind,
} from "../sim";
import { burnRefusal } from "./fuel";
import type { TurnOutcome } from "./turn";

// The drive part of the generation turn: this turn's burn (coast, cruise or
// push) in the choose phase, and how far the ship went in the outcome. The
// turn screen owns the burn and passes it to passGeneration; the approach
// always coasts, so the screen doesn't show the section on it.

export const BURN_NAMES: Record<Burn, string> = { coast: "Coast", cruise: "Cruise", push: "Push" };

type BurnPanelProps = {
  // The ship as the turn starts (turnStart), its failing pods answered and
  // its wakes woken: navigation shows the distance once a historian has
  // spliced its record.
  ship: Ship;
  // The target chosen so far: a burn is paid from what it leaves.
  expedition: TargetKind | null;
  burn: Burn;
  // Why the burn was switched back to coast, or empty.
  note: string;
  onChoose: (burn: Burn) => void;
};

export function BurnPanel(props: BurnPanelProps) {
  return (
    <section class="turn-drive" aria-labelledby="turn-drive-heading">
      <h2 id="turn-drive-heading">Drive</h2>
      <Show
        when={isWorking(props.ship.systems.drive)}
        fallback={<p class="turn-note">{driveNote(props.ship)}</p>}
      >
        <fieldset>
          <legend>Burn this turn</legend>
          <ul>
            <For each={BURN_KINDS}>
              {(burn) => {
                const reason = () => burnRefusal(props.ship, burn, props.expedition);

                return (
                  <li>
                    <label class={{ "is-refused": reason() !== null }}>
                      <input
                        type="radio"
                        name="turn-burn"
                        checked={props.burn === burn}
                        disabled={reason() !== null}
                        onChange={() => props.onChoose(burn)}
                      />{" "}
                      {describeBurn(props.ship, burn)}
                      <Show when={reason()}>{(text) => <> · {text()}</>}</Show>
                    </label>
                  </li>
                );
              }}
            </For>
          </ul>
        </fieldset>
        <p class="turn-note">
          Cruise and push burn their fuel when the years pass, after the expedition and before the
          years' own burn. The turn that reaches the star always coasts.
        </p>
      </Show>
      <p class="turn-note" role="status">
        {props.note}
      </p>
    </section>
  );
}

type BurnReportProps = {
  outcome: TurnOutcome;
};

export function BurnReport(props: BurnReportProps) {
  return (
    <>
      <h2>Drive</h2>
      <p>{burnLine(props.outcome)}</p>
    </>
  );
}

// One burn option: how far it goes this turn, its fuel, and, while navigation
// works, the turns to the star if it were burned every turn. A paid burn that
// reaches the star no sooner than coasting says so: it spends fuel the landing
// could use for nothing (docs/adr/0010). Blind, the distance is unknown, so
// only the fuel shows.
export function describeBurn(ship: Ship, burn: Burn): string {
  const fuel = describeBurnFuel(burn);

  if (!isWorking(ship.systems.navigation)) {
    return `${BURN_NAMES[burn]} · ${fuel}`;
  }

  const turns = turnsToStar(ship.distance, burn);
  const parts = [
    BURN_NAMES[burn],
    formatDistance(travel(ship, burn)),
    fuel,
    `the star in ${turns} turns at this burn`,
  ];

  if (burn !== "coast" && turns === turnsToStar(ship.distance, "coast")) {
    parts.push("no sooner at the star than coasting");
  }

  return parts.join(" · ");
}

function describeBurnFuel(burn: Burn): string {
  const fuel = BURNS[burn].fuel;

  if (fuel === 0) {
    return "no extra fuel";
  }

  return `${fuel} fuel`;
}

// Why the drive offers no burn: it is damaged, being repaired or awaiting
// commissioning, so the ship coasts. Only read while the drive doesn't work.
export function driveNote(ship: Ship): string {
  if (ship.systems.drive.status === "repairing") {
    return "The drive is being repaired: the ship coasts until the repair is done and an engineer commissions it.";
  }

  if (ship.systems.drive.status === "awaiting-commission") {
    return "The drive is repaired but awaits commissioning: the ship coasts until an engineer commissions it in a watch.";
  }

  if (!isWorking(ship.systems.navigation)) {
    return "The drive is damaged: the ship coasts. Its repair needs navigation back first.";
  }

  return "The drive is damaged: the ship coasts. Its repair is a job under Work.";
}

// The burn the turn keeps when the target changes, and why it changed: a
// cruise or push the expedition leaves too little fuel for drops to coast
// (docs/adr/0010). Other refusals don't depend on the target, so a burn the
// screen accepted is only ever dropped for fuel.
export function burnWithExpedition(
  ship: Ship,
  burn: Burn,
  expedition: TargetKind | null,
): { burn: Burn; note: string } {
  if (burnRefusal(ship, burn, expedition) === null) {
    return { burn, note: "" };
  }

  return {
    burn: "coast",
    note: `Switched from ${burn} to coast: with the expedition, the fuel left can't pay for the ${burn}.`,
  };
}

// What the drive did over the turn, from the outcome. Blind (navigation still
// down at the turn's end), the distance isn't shown.
export function burnLine(outcome: TurnOutcome): string {
  const { burn, travelled, driveFuel, ship } = outcome;
  let did = `The ship coasted`;

  if (burn === "cruise") {
    did = `The drive cruised for ${driveFuel} fuel`;
  } else if (burn === "push") {
    did = `The drive pushed for ${driveFuel} fuel`;
  }

  if (!isWorking(ship.systems.navigation)) {
    return `${did}; how far is unknown until navigation is restored.`;
  }

  return `${did}: ${formatDistance(travelled)}. ${formatDistance(ship.distance)} to the star.`;
}
