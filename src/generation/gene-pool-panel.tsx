import { For } from "solid-js";

import { GENE_POOL_MAX, reachesStar, type Ship } from "../sim";
import { canWake, chanceWords, targetBearsChildren, wakeableCount } from "./cryo-panel";
import {
  childhoodDeathOdds,
  GENE_POOL_FAILING,
  GENE_POOL_NARROW,
  GENE_POOL_STEP,
  genePoolTier,
  NATURAL_PARENTS,
  naturalBirthsKeepingHealthy,
  type BirthSource,
} from "./gene-pool";
import type { TurnOutcome } from "./turn";

// The gene pool part of the generation turn: the meter, its standing rule and
// what this turn's births will do in the choose phase, and what they did in
// the outcome (docs/adr/0007).

type GenePoolPanelProps = {
  // The ship as the turn starts, before anyone wakes.
  ship: Ship;
  source: BirthSource;
  crewTarget: number;
  // The ship with this turn's wakes staged: who is awake, and who is left to
  // wake.
  staged: Ship;
};

export function GenePoolPanel(props: GenePoolPanelProps) {
  const lines = () => genePoolLines(props.ship, props.source, props.crewTarget, props.staged);

  return (
    <section class="turn-gene-pool" aria-labelledby="turn-gene-pool-heading">
      <h2 id="turn-gene-pool-heading">Gene pool</h2>
      <p id="turn-gene-pool-value" class="turn-gene-value">
        {lines().value}
      </p>
      <div class="turn-gene-meter">
        <meter
          min={0}
          max={GENE_POOL_MAX}
          low={GENE_POOL_NARROW}
          optimum={GENE_POOL_MAX}
          value={props.ship.genePool}
          aria-labelledby="turn-gene-pool-heading"
          aria-describedby="turn-gene-pool-value"
        />
        <span
          class="turn-gene-threshold"
          style={{ left: `${(GENE_POOL_NARROW / GENE_POOL_MAX) * 100}%` }}
          aria-hidden="true"
        >
          {GENE_POOL_NARROW}
        </span>
      </div>
      <p role="status">{lines().thisTurn}</p>
      <p class="turn-note">{lines().rule}</p>
    </section>
  );
}

export type GenePoolLines = {
  // The value and its tier.
  value: string;
  // What the current choice does to the pool, and risks, this turn.
  thisTurn: string;
  // How births move the pool and what it costs below the line.
  rule: string;
};

export function genePoolLines(
  ship: Ship,
  source: BirthSource,
  crewTarget: number,
  staged: Ship,
): GenePoolLines {
  return {
    value: `${ship.genePool} of ${GENE_POOL_MAX} · ${tierLabel(ship.genePool)}`,
    thisTurn: thisTurnLine(ship, source, crewTarget, staged),
    rule: `Each embryo birth widens it by ${GENE_POOL_STEP}, up to ${GENE_POOL_MAX}; each natural birth narrows it by ${GENE_POOL_STEP}, down to 0, whether the child lives or not. Below ${GENE_POOL_NARROW} each natural birth has a ${chanceWords(childhoodDeathOdds(GENE_POOL_NARROW - 1))} chance to die in childhood, ${chanceWords(childhoodDeathOdds(GENE_POOL_FAILING - 1))} below ${GENE_POOL_FAILING}. The pool at the start of the turn sets the risk for every natural birth that turn. Embryo births are always healthy.`,
  };
}

function thisTurnLine(ship: Ship, source: BirthSource, crewTarget: number, staged: Ship): string {
  if (reachesStar(ship)) {
    return "No one is born on the approach: the pool can't change.";
  }

  if (!targetBearsChildren(crewTarget, source)) {
    return "No one is born at this refill target: the pool can't change.";
  }

  if (source === "embryos") {
    if (ship.genePool >= GENE_POOL_MAX) {
      return `Embryo births this turn are healthy; the pool is already at ${GENE_POOL_MAX}.`;
    }

    return `Embryo births this turn are healthy and widen it by ${GENE_POOL_STEP} each, up to ${GENE_POOL_MAX}.`;
  }

  if (staged.crew.length < NATURAL_PARENTS) {
    return lacksParentsLine(staged);
  }

  const odds = childhoodDeathOdds(ship.genePool);

  if (odds > 0) {
    let risk = `Each natural birth this turn has a ${chanceWords(odds)} chance to die in childhood`;

    if (ship.genePool <= 0) {
      risk += "; the pool is already at 0";
    }

    return `${risk}.`;
  }

  const keepingHealthy = naturalBirthsKeepingHealthy(ship.genePool);

  if (keepingHealthy === 0) {
    return `Natural births this turn are healthy; the first takes it below ${GENE_POOL_NARROW} for next turn.`;
  }

  let birth = "births leave";

  if (keepingHealthy === 1) {
    birth = "birth leaves";
  }

  return `Natural births this turn are healthy. Up to ${keepingHealthy} natural ${birth} it at ${GENE_POOL_NARROW} or above for next turn.`;
}

// Natural births with too few awake: no one is born, and only the remedies
// still open after the staged wakes are named.
function lacksParentsLine(staged: Ship): string {
  const awake = staged.crew.length;
  const reason = `Natural births need ${NATURAL_PARENTS} adults: with only ${awake} awake, no one is born this turn.`;
  const remedies: string[] = [];

  if (canWake(staged)) {
    remedies.push("wake a sleeper");
  }

  const canThaw = staged.cryo.embryos > 0 && awake > 0;

  if (canThaw) {
    remedies.push("thaw embryos");
  }

  if (remedies.length === 0) {
    return reason;
  }

  const remedy = remedies.join(" or ");

  return `${reason} ${remedy.charAt(0).toUpperCase()}${remedy.slice(1)} instead.`;
}

function tierLabel(pool: number): string {
  const tier = genePoolTier(pool);

  if (tier === "narrow") {
    return `narrow, below ${GENE_POOL_NARROW}`;
  }

  if (tier === "failing") {
    return `failing, below ${GENE_POOL_FAILING}`;
  }

  return tier;
}

// The outcome's gene pool lines, after the births.
export function GenePoolReport(props: { before: number; outcome: TurnOutcome }) {
  return (
    <For each={genePoolReportLines(props.before, props.outcome)}>{(line) => <p>{line}</p>}</For>
  );
}

// Who died in childhood, how the pool moved, and whether next turn's natural
// births are at risk. `before` is the pool as the turn started.
export function genePoolReportLines(before: number, outcome: TurnOutcome): string[] {
  const lines: string[] = [];
  const lost = outcome.diedYoung;

  if (lost.length > 0) {
    const names = new Intl.ListFormat("en").format(lost.map((child) => child.name));

    lines.push(`${names} died in childhood: the gene pool was ${tierLabel(before)}.`);
  }

  const after = outcome.ship.genePool;
  let change = `Gene pool ${before} → ${after} · ${tierLabel(after)}.`;

  if (after === before) {
    change = `Gene pool unchanged at ${after} · ${tierLabel(after)}.`;
  }

  const isAtRisk = childhoodDeathOdds(after) > 0;
  // No next turn's natural births to warn of: the next turn is the approach,
  // the ship has arrived, or the crew can't reach the parents they need.
  const hasNextBirths =
    !reachesStar(outcome.ship) && outcome.ship.distance > 0 && canReachParents(outcome.ship);

  if (isAtRisk && hasNextBirths) {
    change += ` Natural births next turn each have a ${chanceWords(childhoodDeathOdds(after))} chance to die in childhood.`;
  }

  lines.push(change);

  return lines;
}

// Whether next turn's crew can have natural births: someone is awake to carry
// the ship through the watch, and they and the sleepers who can wake make up
// the parents.
function canReachParents(ship: Ship): boolean {
  const awake = ship.crew.length;

  if (awake === 0) {
    return false;
  }

  return awake + wakeableCount(ship) >= NATURAL_PARENTS;
}
