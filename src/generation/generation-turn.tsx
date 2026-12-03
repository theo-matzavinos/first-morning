import { createMemo, createSignal, flush, For, onSettled, Show } from "solid-js";
import {
  formatDistance,
  reachesStar,
  SKILLS,
  turnsToStar,
  type Person,
  type Ship,
  type SkillKind,
  type TargetKind,
} from "../sim";
import { keepCount, type Archive, type ArchiveRecordId } from "./archive";
import { CURRICULUM_POINTS, evenCurriculum, teachablePoints, type Curriculum } from "./curriculum";
import { expeditionOffers, recoverRecord } from "./expedition";
import { ExpeditionOffer, ExpeditionReport } from "./expedition-offer";
import { FuelPanel, FuelReport } from "./fuel-panel";
import "./generation-turn.css";
import { hasModule, type RefitPlan } from "./refit";
import { RefitPanel, RefitReport } from "./refit-panel";
import { isTeachable, JOURNEYMAN, teachingSources, type Teaching } from "./teaching";
import { passGeneration, type TurnOutcome } from "./turn";

export type GenerationTurnProps = {
  // The ship as the last watch left it (endWatch).
  ship: Ship;
  // The records still held, before any a probe's EVA brought home.
  archive: Archive;
  seed: number;
  // The turn's place in the voyage, from 1, for the heading. Read once, at
  // mount. The turn that reaches the star (reachesStar on the ship) is the
  // last: it offers no target (no watch follows it) and hands over to the
  // deceleration check.
  number: number;
  onContinue: (next: { ship: Ship; archive: Archive }) => void;
};

const SKILL_NAMES: Record<SkillKind, string> = {
  engineering: "Engineering",
  medicine: "Medicine",
  agriculture: "Agriculture",
  history: "History",
  doctrine: "Doctrine",
};

const RECORD_NAMES: Record<ArchiveRecordId, string> = {
  "manual:engineering": "Engineering manual",
  "manual:medicine": "Medicine manual",
  "manual:agriculture": "Agriculture manual",
  "manual:history": "History manual",
  "manual:doctrine": "Doctrine manual",
  "earth-culture": "Earth culture",
};

// The screen between watches: the player sets the curriculum, keeps half the
// archive and may plan a refit and an expedition, then twenty years pass.
// Mount one per turn (keyed); it never changes its props and hands the next
// ship and archive back through onContinue.
export function GenerationTurn(props: GenerationTurnProps) {
  const [curriculum, setCurriculum] = createSignal<Curriculum>(evenCurriculum());
  const [chosen, setChosen] = createSignal<readonly ArchiveRecordId[]>([]);
  const [outcome, setOutcome] = createSignal<TurnOutcome | null>(null);
  const [refit, setRefit] = createSignal<RefitPlan | null>(null);
  const [expedition, setExpedition] = createSignal<TargetKind | null>(null);
  // The archive this turn holds, a recovered record back in it: the same pure
  // call passGeneration makes. Props never change, so once is enough.
  const arrival = recoverRecord(props.ship, props.archive, props.seed);
  const held = arrival.archive;
  const isLastTurn = reachesStar(props.ship);
  let offers = expeditionOffers(props.seed);

  if (isLastTurn) {
    offers = [];
  }

  let chooseHeading: HTMLHeadingElement | undefined;
  let outcomeHeading: HTMLHeadingElement | undefined;
  // Claimed synchronously, so two presses before the host unmounts the screen
  // still hand the next ship over once.
  let isHandedOver = false;

  // Modules built as the turn starts; one finishing in it works from the next.
  const hasSchool = createMemo(() => hasModule(props.ship.bays, "school"));
  const hasVault = createMemo(() => hasModule(props.ship.bays, "archive-vault"));
  const toKeep = createMemo(() => keepCount(held, props.ship.bays));
  const vaultNote = createMemo(() => {
    if (!hasVault()) {
      return null;
    }

    if (toKeep() > Math.ceil(held.length / 2)) {
      return "+1 for the archive vault";
    }

    return "the archive vault has nothing more to keep";
  });
  // With no more records than room to keep them, nothing is chosen: all stay.
  const isForced = createMemo(() => held.length <= toKeep());
  const kept = createMemo(() => {
    if (isForced()) {
      return held;
    }

    return chosen();
  });
  const teaching = createMemo(() => teachingSources(props.ship.crew, kept()));
  const assigned = createMemo(() => {
    let total = 0;

    for (const skill of SKILLS) {
      total += curriculum()[skill];
    }

    return total;
  });
  const unassigned = createMemo(() => CURRICULUM_POINTS - assigned());
  const teachable = createMemo(() => teachablePoints(curriculum(), teaching()));
  // Unteachable before the turn (incoming crew and archive) and after it (the next ship and archive).
  const lostBefore = createMemo(() => unteachableSkills(props.ship.crew, held));
  const lostAfter = createMemo(() => {
    const result = outcome();

    if (result === null) {
      return [];
    }

    return unteachableSkills(result.ship.crew, result.archive);
  });
  const lostThisTurn = createMemo(() =>
    lostAfter().filter((skill) => !lostBefore().includes(skill)),
  );
  const stillLost = createMemo(() => lostAfter().filter((skill) => lostBefore().includes(skill)));
  const missing = createMemo(() => {
    if (unassigned() > 0) {
      return `Assign ${unassigned()} more ${plural(unassigned(), "hour", "hours")}.`;
    }

    const recordsLeft = toKeep() - kept().length;

    if (recordsLeft > 0) {
      return `Choose ${recordsLeft} more ${plural(recordsLeft, "record", "records")} to keep.`;
    }

    return null;
  });

  onSettled(() => {
    chooseHeading?.focus();
  });

  // The steppers stay focusable when they can't apply (aria-disabled, not
  // disabled), so keyboard focus isn't dropped when the last hour is placed.
  // Range checks read the updater's pending value: reads lag until Solid flushes.
  function changePoints(skill: SkillKind, change: number): void {
    setCurriculum((current) => {
      let total = 0;

      for (const other of SKILLS) {
        total += current[other];
      }

      const points = current[skill] + change;
      const isOutOfRange = points < 0 || total + change > CURRICULUM_POINTS;

      if (isOutOfRange) {
        return current;
      }

      return { ...current, [skill]: points };
    });
  }

  function toggleRecord(record: ArchiveRecordId, isKept: boolean): void {
    setChosen((current) => {
      if (isKept) {
        const isFull = current.length >= toKeep();

        if (isFull || current.includes(record)) {
          return current;
        }

        return [...current, record];
      }

      return current.filter((other) => other !== record);
    });
  }

  function pass(): void {
    // Edits made earlier in the same task are still queued; apply them before
    // reading the choices, and pass only if nothing is missing once they land.
    flush();

    if (missing() !== null) {
      return;
    }

    setOutcome(
      passGeneration(
        props.ship,
        props.archive,
        { curriculum: curriculum(), kept: kept(), refit: refit(), expedition: expedition() },
        props.seed,
      ),
    );
    onSettled(() => {
      outcomeHeading?.focus();
    });
  }

  function handOver(result: TurnOutcome): void {
    if (isHandedOver) {
      return;
    }

    isHandedOver = true;
    props.onContinue({ ship: result.ship, archive: result.archive });
  }

  return (
    <div class="generation-turn">
      <Show
        when={outcome()}
        fallback={
          <section class="turn-phase" aria-labelledby="turn-choose-heading">
            <h1
              id="turn-choose-heading"
              class="turn-heading"
              tabindex="-1"
              ref={(element) => (chooseHeading = element)}
            >
              Generation turn {props.number}
            </h1>
            <p class="turn-lede">{distanceLine(props.ship.distance, isLastTurn)}</p>
            <Show
              when={isLastTurn}
              fallback={
                <p class="turn-lede">
                  Twenty years will pass before the next watch. Decide what this generation learns,
                  and what the ship remembers.
                </p>
              }
            >
              <p class="turn-lede">
                Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide
                what this last generation learns, and what the ship remembers.
              </p>
            </Show>

            <div class="turn-columns">
              <section aria-labelledby="turn-crew-heading">
                <h2 id="turn-crew-heading">The crew ({props.ship.crew.length})</h2>
                <ul class="turn-roster">
                  <For each={props.ship.crew}>
                    {(person) => (
                      <li>
                        <span class="turn-name">{person.name}</span> {person.age} ·{" "}
                        {describeSkill(person)}
                      </li>
                    )}
                  </For>
                </ul>
              </section>

              <fieldset class="turn-curriculum">
                <legend>
                  Curriculum · {hours(CURRICULUM_POINTS)} of teaching, {unassigned()} left
                </legend>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Skill</th>
                      <th scope="col">Who can teach it</th>
                      <th scope="col">Hours</th>
                      <th scope="col">Target share</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={SKILLS}>
                      {(skill) => (
                        <tr class={{ "is-lost": !isTeachable(teaching()[skill]) }}>
                          <th scope="row">{SKILL_NAMES[skill]}</th>
                          <td>{describeTeaching(teaching()[skill])}</td>
                          <td class="turn-stepper">
                            <button
                              type="button"
                              aria-label={`Less time for ${skill}`}
                              aria-disabled={ariaBoolean(curriculum()[skill] === 0)}
                              onClick={() => changePoints(skill, -1)}
                            >
                              −
                            </button>
                            <output>{curriculum()[skill]}</output>
                            <button
                              type="button"
                              aria-label={`More time for ${skill}`}
                              aria-disabled={ariaBoolean(unassigned() === 0)}
                              onClick={() => changePoints(skill, 1)}
                            >
                              +
                            </button>
                          </td>
                          <td>
                            {apprenticeShare(curriculum()[skill], teaching()[skill], teachable())}
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
                <p class="turn-note">
                  Apprentices are whole people and about three are born a turn, so a small share may
                  get nobody.
                </p>
                <Show when={teachable() === 0 && unassigned() === 0}>
                  <p class="turn-warning">
                    No hours go to a skill anyone can teach: this generation will grow up untrained.
                  </p>
                </Show>
                <Show when={teachable() > 0 && teachable() < assigned()}>
                  <p class="turn-note">
                    {hours(assigned() - teachable())}{" "}
                    {plural(assigned() - teachable(), "goes", "go")} to skills nobody can teach;
                    their apprentices go to the others.
                  </p>
                </Show>
              </fieldset>
            </div>

            <fieldset class="turn-archive">
              <legend>
                Archive · keep {toKeep()} of {held.length}
                <Show when={vaultNote()}>{(note) => <> · {note()}</>}</Show>
                <Show when={arrival.recovered}>
                  {(record) => <> · Recovered from a derelict probe: {RECORD_NAMES[record()]}</>}
                </Show>
              </legend>
              <Show when={held.length > 0} fallback={<p>The archive is empty.</p>}>
                <ul>
                  <For each={held}>
                    {(record) => (
                      <li>
                        <label>
                          <input
                            type="checkbox"
                            checked={kept().includes(record)}
                            disabled={
                              isForced() || (!kept().includes(record) && kept().length >= toKeep())
                            }
                            onChange={(event) => toggleRecord(record, event.currentTarget.checked)}
                          />{" "}
                          {RECORD_NAMES[record]}
                        </label>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
              <Show
                when={isLastTurn}
                fallback={
                  <p class="turn-note">
                    The rest of the archive's cells die this turn. What is not kept is lost, unless
                    an expedition finds a copy.
                  </p>
                }
              >
                <p class="turn-note">
                  The rest of the archive's cells die this turn. What is not kept is lost: no
                  expedition is left to find a copy.
                </p>
              </Show>
            </fieldset>

            <FuelPanel ship={props.ship} expedition={expedition()} />

            <RefitPanel
              ship={props.ship}
              plan={refit()}
              onPlan={setRefit}
              isLastTurn={isLastTurn}
            />

            <Show
              when={!isLastTurn}
              fallback={
                <section class="turn-expedition" aria-labelledby="turn-expedition-heading">
                  <h2 id="turn-expedition-heading">Expedition</h2>
                  <p class="turn-note">The ship is turning to brake. No target can be met.</p>
                </section>
              }
            >
              <ExpeditionOffer
                ship={props.ship}
                seed={props.seed}
                offers={offers}
                choice={expedition()}
                onChoose={setExpedition}
              />
            </Show>

            <div class="turn-actions">
              <Show when={missing()}>{(reason) => <p class="turn-missing">{reason()}</p>}</Show>
              <button
                type="button"
                class="turn-primary"
                disabled={missing() !== null}
                onClick={pass}
              >
                Let twenty years pass
              </button>
            </div>
          </section>
        }
      >
        {(result) => (
          <section class="turn-phase" aria-labelledby="turn-outcome-heading">
            <h1
              id="turn-outcome-heading"
              class="turn-heading"
              tabindex="-1"
              ref={(element) => (outcomeHeading = element)}
            >
              Twenty years pass.
            </h1>
            <Show when={props.ship.breachedRoom}>
              {(room) => (
                <p class="turn-lede">
                  The crew patched the hull breach in the {room()} and reopened its doors.
                </p>
              )}
            </Show>

            <h2>Died</h2>
            <Show when={result().died.length > 0} fallback={<p>No one died.</p>}>
              <ul>
                <For each={result().died}>
                  {(death) => (
                    <li>
                      {death.person.name}, {describeSkill(death.person)}, at {death.ageAtDeath}
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <h2>Born</h2>
            <Show
              when={result().born.length > 0}
              fallback={
                <p>
                  No one was born.
                  <Show when={result().ship.crew.length === 0}>
                    {" "}
                    Nobody was left to raise them.
                  </Show>
                </p>
              }
            >
              <ul>
                <For each={result().born}>
                  {(person) => (
                    <li>
                      {person.name}, {person.age},{" "}
                      {describeApprentice(person, result().teaching, hasSchool())}
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <h2>Lost</h2>
            <Show when={lostThisTurn().length > 0}>
              <ul>
                <For each={lostThisTurn()}>
                  {(skill) => <li>Nobody aboard can teach {skill} any more.</li>}
                </For>
              </ul>
            </Show>
            <Show when={stillLost().length > 0}>
              <p>Still lost: {stillLost().join(", ")}.</p>
            </Show>
            <Show when={lostThisTurn().length === 0 && stillLost().length === 0}>
              <p>Every skill can still be taught.</p>
            </Show>

            <h2>Archive</h2>
            <Show when={result().recovered}>
              {(record) => (
                <p>
                  The crew brought a copy of the {RECORD_NAMES[record()]} home from a derelict
                  probe.
                </p>
              )}
            </Show>
            <Show
              when={result().forgotten.length > 0}
              fallback={<p>Nothing was forgotten this turn.</p>}
            >
              <p>
                Forgotten:{" "}
                {result()
                  .forgotten.map((record) => RECORD_NAMES[record])
                  .join(", ")}
                .
              </p>
            </Show>
            <p>
              <Show
                when={result().archive.includes("earth-culture")}
                fallback="Nobody aboard remembers Earth's music now."
              >
                The archive still holds Earth's songs.
              </Show>
            </p>

            <FuelReport yearsBurned={result().yearsBurned} fuel={result().ship.resources.fuel} />
            <RefitReport refits={result().refits} capacity={result().capacity} />
            <ExpeditionReport expedition={result().expedition} />

            <h2>The crew now ({result().ship.crew.length})</h2>
            <ul class="turn-roster">
              <For each={result().ship.crew}>
                {(person) => (
                  <li>
                    <span class="turn-name">{person.name}</span> {person.age} ·{" "}
                    {describeSkill(person)}
                  </li>
                )}
              </For>
            </ul>

            <div class="turn-actions">
              <button type="button" class="turn-primary" onClick={() => handOver(result())}>
                <Show when={isLastTurn} fallback="Begin the next watch">
                  Brake for the star
                </Show>
              </button>
            </div>
          </section>
        )}
      </Show>
    </div>
  );
}

function ariaBoolean(value: boolean): "true" | "false" {
  if (value) {
    return "true";
  }

  return "false";
}

function hours(count: number): string {
  return `${count} ${plural(count, "hour", "hours")}`;
}

function plural(count: number, one: string, many: string): string {
  if (count === 1) {
    return one;
  }

  return many;
}

// Two places, but a level below the journeyman line never shows as on it
// (0.495 shows 0.49, not 0.50): the same comparison the teaching rule uses.
function formatLevel(level: number): string {
  const rounded = Math.round(level * 100) / 100;
  const isBelowLine = level < JOURNEYMAN;

  if (isBelowLine && rounded >= JOURNEYMAN) {
    return (JOURNEYMAN - 0.01).toFixed(2);
  }

  return rounded.toFixed(2);
}

function describeSkill(person: Person): string {
  if (person.skill === null) {
    return "untrained";
  }

  const level = formatLevel(person.skill.level);

  if (person.skill.level >= JOURNEYMAN) {
    return `${person.skill.kind} ${level}, journeyman`;
  }

  return `${person.skill.kind} ${level}`;
}

function describeTeaching(teaching: Teaching): string {
  const sources: string[] = [];

  if (teaching.journeymen > 0) {
    sources.push(
      `${teaching.journeymen} ${plural(teaching.journeymen, "journeyman", "journeymen")}`,
    );
  }

  if (teaching.manual) {
    sources.push("manual");
  }

  if (sources.length === 0) {
    return "nobody can teach it";
  }

  return sources.join(" · ");
}

function apprenticeShare(points: number, teaching: Teaching, teachable: number): string {
  if (!isTeachable(teaching) || teachable === 0) {
    return "—";
  }

  return `${Math.round((points / teachable) * 100)}%`;
}

function describeApprentice(
  person: Person,
  teaching: Record<SkillKind, Teaching>,
  hasSchool: boolean,
): string {
  if (person.skill === null) {
    return "untrained";
  }

  const level = formatLevel(person.skill.level);

  if (teaching[person.skill.kind].journeymen > 0) {
    return `${person.skill.kind} ${level}, taught by journeymen`;
  }

  if (hasSchool) {
    return `${person.skill.kind} ${level}, from the manual, with the school`;
  }

  return `${person.skill.kind} ${level}, from the manual alone`;
}

function unteachableSkills(crew: readonly Person[], archive: Archive): SkillKind[] {
  const sources = teachingSources(crew, archive);
  const lost: SkillKind[] = [];

  for (const skill of SKILLS) {
    if (!isTeachable(sources[skill])) {
      lost.push(skill);
    }
  }

  return lost;
}

// Where the voyage stands as the turn starts, the coming turn included.
// `isLastTurn` is the screen's one arrival rule (`reachesStar`); the count is
// only the coasting ETA.
function distanceLine(distance: number, isLastTurn: boolean): string {
  if (isLastTurn) {
    return `${formatDistance(distance)} to the star: this turn reaches it.`;
  }

  return `${formatDistance(distance)} to the star: ${turnsToStar(distance)} turns of coasting, this one included.`;
}
