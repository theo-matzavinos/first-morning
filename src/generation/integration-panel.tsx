import { For, Show } from "solid-js";

import {
  CREW_POINTS,
  reachesStar,
  SLEEPER_POINTS,
  type CrewId,
  type Person,
  type Ship,
} from "../sim";
import { chanceWords } from "./cryo-panel";
import { CURRICULUM_POINTS } from "./curriculum";
import { INTEGRATION_PLACES, integrationFor, type Integration } from "./integration";
import { buildCapacity } from "./refit";
import { JOURNEYMAN } from "./teaching";
import type { TurnOutcome } from "./turn";

// The integration part of the generation turn (docs/adr/0009): in the choose
// phase, who the doctrine journeymen take in, who stays unintegrated and what
// that costs, from the same integrationFor call passGeneration makes; in the
// outcome, what happened.

type IntegrationPanelProps = {
  // The ship as the turn starts, before anyone wakes.
  ship: Ship;
  // The ship with this turn's wakes staged.
  staged: Ship;
  // Why no one can be born this turn, or null (cryo-panel's
  // noApprenticesReason): with no births, the lost hours train no one less.
  noApprenticesReason: string | null;
  // The curriculum's hours on a skill someone can teach this turn
  // (teachablePoints): with none, nobody is trained anyway.
  teachableHours: number;
  // The same if a schism kept the left over apart: with none, a schism leaves
  // the whole generation untrained.
  schismTeachableHours: number;
  // The staged wakes a failing pod forced, by crew id, each with its pod
  // number: on the approach their line weighs the pod, not frozen cargo.
  failingWakes: ReadonlyMap<CrewId, number>;
};

export function IntegrationPanel(props: IntegrationPanelProps) {
  const lines = () =>
    integrationLines(
      props.ship,
      props.staged,
      props.noApprenticesReason,
      props.teachableHours,
      props.schismTeachableHours,
      props.failingWakes,
    );

  return (
    <section class="turn-integration" aria-labelledby="turn-integration-heading">
      <h2 id="turn-integration-heading">Integration</h2>
      <p class="turn-note">{lines().rule}</p>
      <div class="turn-integration-body">
        <div>
          <p>{lines().places}</p>
          <Show when={lines().people.length > 0}>
            <ul>
              <For each={lines().people}>
                {(line) => (
                  <li>
                    <span class="turn-name">{line.name}</span> {line.status}
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
        <div>
          <p role="status">{lines().cost}</p>
          <For each={lines().star}>{(line) => <p class="turn-note">{line}</p>}</For>
        </div>
      </div>
    </section>
  );
}

export type IntegrationPersonLine = { name: string; status: string };

export type IntegrationLines = {
  // The standing rule.
  rule: string;
  // Who takes earthborn in this turn, and how many places are left for
  // sleepers woken now.
  places: string;
  // Every earthborn awake as the turn starts, the staged wakes included.
  people: IntegrationPersonLine[];
  // What the left over cost this turn, or that nobody is left over.
  cost: string;
  // What integration means at the star: the rule, and on the approach turn
  // a line for each staged wake.
  star: string[];
};

export function integrationLines(
  ship: Ship,
  staged: Ship,
  noApprenticesReason: string | null,
  teachableHours: number,
  schismTeachableHours: number,
  failingWakes: ReadonlyMap<CrewId, number> = new Map(),
): IntegrationLines {
  const integration = integrationFor(staged.crew);
  const waking = new Set(staged.crew.slice(ship.crew.length).map((person) => person.id));
  const earthborn = staged.crew.filter((person) => person.origin === "earthborn");
  const rule = `Each integrated doctrine journeyman takes ${INTEGRATION_PLACES} earthborn into the ship's doctrine a turn. A sleeper wakes earthborn.`;
  const star = [
    "At the star, a skill counts for the colony only when an integrated journeyman holds it.",
  ];

  const places = placesLine(integrationFor(ship.crew), waking.size);

  if (earthborn.length === 0) {
    return { rule, places, people: [], cost: "No earthborn are awake.", star };
  }

  const integrating = new Set(integration.integrating.map((person) => person.id));
  const people = earthborn.map((person) => ({
    name: person.name,
    status: personStatus(person, integrating.has(person.id), waking.has(person.id)),
  }));

  if (reachesStar(ship)) {
    for (const person of staged.crew) {
      const pod = failingWakes.get(person.id);

      if (pod !== undefined) {
        star.push(failingPodLine(person, pod, integrating.has(person.id)));
      } else if (waking.has(person.id)) {
        star.push(approachLine(person, integrating.has(person.id)));
      }
    }
  }

  return {
    rule,
    places,
    people,
    cost: costLine(integration, noApprenticesReason, teachableHours, schismTeachableHours),
    star,
  };
}

// Judged on the incoming crew, so the number stays the planning number while
// wakes are staged; how many of those places the staged wakes leave is said
// beside it.
function placesLine(incoming: Integration, staged: number): string {
  if (incoming.integrators.length === 0) {
    return "No integrated doctrine journeyman is awake: no one can be taken in this turn.";
  }

  const names = listOf(incoming.integrators.map((person) => person.name));
  const free = Math.max(0, incoming.places - incoming.integrating.length);

  let line = `Places this turn: ${incoming.places} (${names}, doctrine) · free for sleepers woken now: ${free}`;

  if (staged > 0) {
    line += `, ${Math.max(0, free - staged)} left after the staged wakes`;
  }

  return `${line}.`;
}

function personStatus(person: Person, isIntegrating: boolean, isWaking: boolean): string {
  let status = "earthborn · integrated";

  if (isIntegrating) {
    status = "earthborn · integrating this turn";
  } else if (!person.integrated) {
    status = "earthborn · stays unintegrated";
  }

  if (isWaking) {
    status += " · waking";
  }

  return `· ${skillWords(person)} · ${status}`;
}

function costLine(
  integration: Integration,
  noApprenticesReason: string | null,
  teachableHours: number,
  schismTeachableHours: number,
): string {
  const left = integration.unintegrated;

  if (left.length === 0) {
    return "No one stays unintegrated: no hours lost, and no schism.";
  }

  let who = `${left.length} earthborn stay unintegrated`;

  if (left.length === 1) {
    who = "1 earthborn stays unintegrated";
  }

  let hours = `integration takes ${integration.hours} of the curriculum's ${CURRICULUM_POINTS} hours (about ${integration.hours} in ${CURRICULUM_POINTS} apprentices grow up untrained)`;

  if (noApprenticesReason !== null) {
    hours = "no one is born this turn, so the lost hours train no one less";
  } else if (teachableHours === 0) {
    hours = "no hour goes to a skill anyone can teach, so the lost hours train no one less";
  } else if (schismTeachableHours === 0) {
    hours = `integration takes ${integration.hours} of the curriculum's ${CURRICULUM_POINTS} hours (about ${integration.hours} in ${CURRICULUM_POINTS} apprentices grow up untrained; a schism would leave no teacher for any chosen skill, so none would train)`;
  }

  const atRisk = listOf(left.map((person) => `${person.name}: ${skillWords(person)}`));

  return `${who}: ${hours}, and a ${chanceWords(integration.schismOdds)} chance of a schism: the unintegrated teach no one and do no work this turn (${atRisk}).`;
}

// On the approach turn, what a staged wake is worth at the star.
function approachLine(person: Person, isIntegrating: boolean): string {
  const skill = person.skill;
  const isJourneyman = skill !== null && skill.level >= JOURNEYMAN;

  if (isIntegrating) {
    if (!isJourneyman) {
      return `${person.name} is taken in this turn; waking them trades ${SLEEPER_POINTS} of frozen cargo for ${CREW_POINTS} as crew if they land, nothing if they die.`;
    }

    return `${person.name} is taken in this turn: ${skill.kind} counts at the star if they land, unless another integrated ${skill.kind} journeyman who lands already holds it.`;
  }

  let skillLine = "";

  if (isJourneyman) {
    skillLine = `${skill.kind} won't count at the star through them; `;
  }

  return `${person.name} has no place left: ${skillLine}waking them trades ${SLEEPER_POINTS} of frozen cargo for ${CREW_POINTS} as crew if they land, nothing if they die.`;
}

// On the approach turn, a wake a failing pod forced: the choice isn't cargo
// against crew, since a sleeper let go is lost.
function failingPodLine(person: Person, pod: number, isIntegrating: boolean): string {
  const skill = person.skill;
  const isJourneyman = skill !== null && skill.level >= JOURNEYMAN;
  const line = `Pod ${pod} is failing: let go, ${person.name} is lost; woken, they count ${CREW_POINTS} as crew if they land, nothing if they die.`;

  if (isIntegrating) {
    if (!isJourneyman) {
      return `${line} They are taken in this turn.`;
    }

    return `${line} They are taken in this turn: ${skill.kind} counts at the star if they land, unless another integrated ${skill.kind} journeyman who lands already holds it.`;
  }

  if (!isJourneyman) {
    return `${line} No integration place is left for them.`;
  }

  return `${line} No integration place is left for them: ${skill.kind} won't count at the star through them.`;
}

function skillWords(person: Person): string {
  if (person.skill === null) {
    return "untrained";
  }

  if (person.skill.level >= JOURNEYMAN) {
    return `${person.skill.kind} journeyman`;
  }

  return person.skill.kind;
}

// The outcome's integration lines; none when no earthborn was awake.
export function IntegrationReport(props: { outcome: TurnOutcome }) {
  return (
    <Show when={integrationReportLines(props.outcome).length > 0}>
      <h2>Integration</h2>
      <For each={integrationReportLines(props.outcome)}>{(line) => <p>{line}</p>}</For>
    </Show>
  );
}

// Why the crew built nothing though engineers were aboard: a schism kept the
// only ones apart. Null otherwise, for RefitReport's own wording.
export function schismStall(outcome: TurnOutcome): string | null {
  const { integration } = outcome;
  const isStalled =
    integration.schism && outcome.capacity === 0 && buildCapacity(integration.unintegrated) > 0;

  if (!isStalled) {
    return null;
  }

  return "its only engineers kept apart in the schism and did no work";
}

export function integrationReportLines(outcome: TurnOutcome): string[] {
  const { integration } = outcome;
  const lines: string[] = [];

  if (integration.integrated.length > 0) {
    const integrators = listOf(integration.integrators.map((person) => person.name));
    const taken = listOf(integration.integrated.map((person) => person.name));

    lines.push(`${integrators} took ${taken} into the ship's doctrine.`);
  }

  const left = integration.unintegrated;

  if (left.length === 0) {
    return lines;
  }

  const names = listOf(left.map((person) => person.name));

  if (integration.schism) {
    lines.push(
      `Schism: ${names} kept apart from the ship's doctrine. They taught no one and did no work.`,
    );
  } else {
    lines.push(`${names} stayed unintegrated. No schism this turn.`);
  }

  if (outcome.born.length > 0) {
    let untrained = `${integration.untrained} apprentices grew up untrained`;
    const isNoneTaught = outcome.born.every((child) => child.skill === null);

    if (integration.untrained === 1) {
      untrained = "1 apprentice grew up untrained";
    } else if (integration.untrained === 0 && isNoneTaught) {
      // Nobody could teach the chosen skills: the hours had no training to take.
      untrained = "nobody could teach the chosen skills, so the hours took no training away";
    } else if (integration.untrained === 0) {
      untrained = "no apprentice lost their training";
    }

    lines.push(`Integration took ${integration.hours} hours: ${untrained}.`);
  }

  return lines;
}

function listOf(items: readonly string[]): string {
  return new Intl.ListFormat("en").format(items);
}
