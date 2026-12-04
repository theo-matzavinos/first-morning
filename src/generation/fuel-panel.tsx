import {
  BRAKING_RESERVE,
  isWorking,
  LANDING_GRADES,
  reachesStar,
  travel,
  turnsToStar,
  type Burn,
  type Ship,
  type TargetKind,
} from "../sim";
import { turnFuel, yearsBurnParts, type YearsBurnParts } from "./fuel";
import { MODULE_NAMES } from "./refit-panel";

// The fuel part of the generation turn: the fuel now against the braking
// reserve, what the drive and the twenty years burn, what is left after the
// turn with the chosen expedition and burn, and what the turns after it still
// need, if navigation shows how many there are. The numbers come from
// turnFuel, the rule passGeneration applies.

type FuelPanelProps = {
  // The ship as the turn starts (turnStart), its failing pods answered and
  // its wakes woken.
  ship: Ship;
  // The target chosen so far; one expeditionRefusal accepts, or null.
  expedition: TargetKind | null;
  // The burn chosen so far; one burnRefusal accepts with the target.
  burn: Burn;
};

// The after-turn line is a polite live region: choosing or clearing a target
// changes it, and it carries the no-fuel warning, so a screen reader hears the
// new balance wherever focus is.
export function FuelPanel(props: FuelPanelProps) {
  const lines = () => fuelLines(props.ship, props.expedition, props.burn);

  return (
    <section class="turn-fuel" aria-labelledby="turn-fuel-heading">
      <h2 id="turn-fuel-heading">Fuel</h2>
      <p>{lines().now}</p>
      <p>{lines().years}</p>
      <p role="status">{lines().after}</p>
      <p>{lines().ahead}</p>
    </section>
  );
}

type FuelReportProps = {
  // TurnOutcome.yearsBurned.
  yearsBurned: number;
  // The fuel the outcome ship holds.
  fuel: number;
};

export function FuelReport(props: FuelReportProps) {
  return (
    <>
      <h2>Fuel</h2>
      <p>
        The years burned {formatFuel(props.yearsBurned)} fuel. Fuel {formatFuel(props.fuel)},{" "}
        {reserveMargin(props.fuel)}.
      </p>
    </>
  );
}

export type FuelLines = {
  now: string;
  years: string;
  // What is left after the turn; it changes with the chosen target.
  after: string;
  // What the turns after this one need, or on the last turn the check.
  ahead: string;
};

// The Fuel section's lines.
export function fuelLines(
  ship: Ship,
  expedition: TargetKind | null,
  driveBurn: Burn = "coast",
): FuelLines {
  const burn = yearsBurnParts(ship.bays);
  const fuel = turnFuel(ship, expedition, driveBurn);
  const now = `Fuel ${formatFuel(ship.resources.fuel)} · braking reserve ${BRAKING_RESERVE}`;
  const spends: string[] = [];

  if (expedition !== null) {
    spends.push("the expedition");
  }

  if (fuel.drive > 0) {
    spends.push(`the ${driveBurn}`);
  }

  const spent = spends.join(" and ");
  let years = yearsLine(
    burn,
    fuel.years,
    ship.resources.fuel - fuel.expedition - fuel.drive,
    spent,
  );

  if (fuel.drive > 0) {
    years = `The ${driveBurn} burns ${fuel.drive}. ${years}`;
  }

  let after = `After this turn: ${formatFuel(fuel.after)}, ${reserveMargin(fuel.after)}.`;

  if (spent !== "") {
    after = `After this turn, with ${spent}: ${formatFuel(fuel.after)}, ${reserveMargin(fuel.after)}.`;
  }

  const isLastTurn = reachesStar(ship);
  const isDry = fuel.after === 0;

  if (isDry && !isLastTurn) {
    after += " Nothing aboard will be powered in the next watch.";
  }

  if (isLastTurn) {
    const ahead = `Then the deceleration check: below ${BRAKING_RESERVE} the ship overshoots the star. ${landingThresholds()}`;

    return { now, years, after, ahead };
  }

  if (!isWorking(ship.systems.navigation)) {
    const ahead = `How many turns are left is unknown until navigation is restored. ${landingThresholds()}`;

    return { now, years, after, ahead };
  }

  // From where this turn's burn leaves the ship, coasting after it.
  const turnsLeft = turnsToStar(ship.distance - travel(ship, driveBurn));
  const needed = turnsLeft * burn.total;
  let turnsAfter = `the ${turnsLeft} turns after this one need`;

  if (turnsLeft === 1) {
    turnsAfter = "the turn after this one needs";
  }

  let ahead = `${capitalise(turnsAfter)} at least ${needed} for standing power, plus what watches and expeditions use. ${landingThresholds()}`;

  if (driveBurn !== "coast") {
    ahead = `If the ship coasts after this ${driveBurn}, ${turnsAfter} at least ${needed} for standing power, plus what watches and expeditions use. ${landingThresholds()}`;
  }

  return { now, years, after, ahead };
}

// "At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean
// one.", worst first.
function landingThresholds(): string {
  const parts: string[] = [];

  for (const tier of [...LANDING_GRADES].reverse()) {
    if (parts.length === 0) {
      parts.push(`${tier.fuel} for a ${tier.grade} landing`);
    } else {
      parts.push(`${tier.fuel} for a ${tier.grade} one`);
    }
  }

  return `At the star: ${parts.join(", ")}.`;
}

// How the fuel stands against the braking reserve, from the raw comparison.
export function reserveMargin(fuel: number): string {
  const spare = fuel - BRAKING_RESERVE;

  if (spare > 0) {
    return `${formatFuel(spare)} above the braking reserve`;
  }

  if (spare === 0) {
    return "exactly the braking reserve";
  }

  return `${formatShortfall(-spare)} below the braking reserve`;
}

// Whole units, as the watch shows fuel; a sliver above zero isn't shown as
// none, so the number agrees with the no-fuel warning and the reserve check.
export function formatFuel(fuel: number): string {
  if (fuel > 0 && fuel < 1) {
    return "under 1";
  }

  return String(Math.floor(fuel));
}

// A deficit against the floored fuel: rounded up, so the shown fuel and the
// shown shortfall add up to the reserve (770.4 is "770" and "30 below");
// a sliver is "under 1", so the raw check's verdict still shows.
export function formatShortfall(amount: number): string {
  if (amount > 0 && amount < 1) {
    return "under 1";
  }

  return String(Math.ceil(amount));
}

// `available` is the fuel the years can draw on: what is left after `spent`
// (the expedition, the drive's burn, both, or empty for neither). The
// breakdown stays when the years burn less than they need, so the player
// still sees where the need comes from.
function yearsLine(burn: YearsBurnParts, years: number, available: number, spent: string): string {
  const parts = [`rooms ${burn.rooms}`];

  for (const charge of burn.modules) {
    parts.push(`${MODULE_NAMES[charge.module]} ${charge.fuel}`);
  }

  const breakdown = parts.join(", ");
  const isCapped = years < burn.total;

  if (isCapped && spent !== "") {
    return `The twenty years need ${burn.total} (${breakdown}); ${formatFuel(available)} is left after ${spent}, and the years burn it all.`;
  }

  if (isCapped) {
    return `The twenty years need ${burn.total} (${breakdown}); the tank holds ${formatFuel(available)}, and the years burn it all.`;
  }

  return `The twenty years burn ${burn.total}: ${breakdown}.`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
