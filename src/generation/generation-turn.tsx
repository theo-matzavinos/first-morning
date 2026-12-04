import { createMemo, createSignal, flush, For, onSettled, Show } from "solid-js";
import {
  formatDistance,
  isWorking,
  lifeSupportCapacity,
  reachesStar,
  SKILLS,
  turnsToStar,
  type Burn,
  type CrewId,
  type Person,
  type Ship,
  type SkillKind,
  type SleeperId,
  type TargetKind,
} from "../sim";
import {
  keepCount,
  restoreName,
  restoreRefusal,
  skillReturn,
  type Archive,
  type ArchiveRecordId,
  type Restore,
} from "./archive";
import { BurnPanel, BurnReport, burnWithExpedition } from "./burn-panel";
import { defaultBirthSource, defaultCrewTarget, wakeRefusal, wakeSleepers } from "./cryo";
import {
  birthControl,
  birthsLine,
  canWake,
  CryoPanel,
  CryoReport,
  forcedWakes,
  noApprenticesReason as noApprenticesReasonFor,
  podAnswerRefusals,
  targetBearsChildren,
  type PodRefusals,
} from "./cryo-panel";
import { CURRICULUM_POINTS, evenCurriculum, teachablePoints, type Curriculum } from "./curriculum";
import { expeditionOffers, expeditionRefusal, recoverRecord, turnStart } from "./expedition";
import { ExpeditionOffer, ExpeditionReport } from "./expedition-offer";
import { burnRefusal } from "./fuel";
import { FuelPanel, FuelReport } from "./fuel-panel";
import { NATURAL_PARENTS, type BirthSource } from "./gene-pool";
import { integrationFor } from "./integration";
import { IntegrationPanel, IntegrationReport, schismStall } from "./integration-panel";
import { GenePoolPanel, GenePoolReport } from "./gene-pool-panel";
import "./generation-turn.css";
import {
  failingPods,
  podChoicesRefusal,
  podNumber,
  podOutcomes,
  settlePods,
  type PodChoice,
  type PodChoices,
} from "./pods";
import { driveRepairRefusal, hasModule, type RefitPlan } from "./refit";
import { missedWork, RefitPanel, RefitReport } from "./refit-panel";
import { isTeachable, JOURNEYMAN, skillChanges, teachingSources, type Teaching } from "./teaching";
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

// The elective wakes and the failing pods' answers: one draft, so a handler
// checks a candidate against both in one write.
type WakeDraft = {
  wake: readonly SleeperId[];
  pods: PodChoices;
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
  // The kept records, in the order they were checked, and the restore: apart,
  // since a restore no longer changes what this turn holds (docs/adr/0014).
  const [chosen, setChosen] = createSignal<readonly ArchiveRecordId[]>([]);
  const [restore, setRestore] = createSignal<Restore | null>(null);
  const [outcome, setOutcome] = createSignal<TurnOutcome | null>(null);
  const [refit, setRefit] = createSignal<RefitPlan | null>(null);
  const [expedition, setExpedition] = createSignal<TargetKind | null>(null);
  // Coast until a working drive and the fuel allow more; the notes say why
  // the screen dropped a drafted drive job or burn.
  const [burn, setBurn] = createSignal<Burn>("coast");
  const [burnNote, setBurnNote] = createSignal("");
  const [wakeDraft, setWakeDraft] = createSignal<WakeDraft>({ wake: [], pods: {} });
  const wake = () => wakeDraft().wake;
  const [crewTarget, setCrewTarget] = createSignal(defaultCrewTarget(props.ship));
  const [birthSource, setBirthSource] = createSignal<BirthSource>(defaultBirthSource(props.ship));
  // The archive this turn holds, a probe's record and the record spliced last
  // watch back in it, and the ship with that record admitted: the same pure
  // call passGeneration makes. Fixed for the turn; the restore offer, its
  // refusal and the handlers read `begun.ship`.
  const begun = turnStart(props.ship, props.archive, props.seed);
  const held = begun.archive;
  // The archive with only a probe's record back: what the skills report
  // compares against.
  const probed = recoverRecord(props.ship, props.archive, props.seed).archive;
  // A restore chosen in an earlier turn whose splice the last watch missed.
  const waitingRestore = begun.ship.restoring?.spliced === false ? begun.ship.restoring : null;

  // Restorable only while the archive room is online, no restore awaits its
  // splice and a watch follows; every corrupted record and the navigation
  // record share the reason.
  const restoreReason = restoreRefusalFor(begun.ship);
  const isNavigationDamaged = !isWorking(begun.ship.systems.navigation);
  const isLastTurn = reachesStar(props.ship);
  const capacity = lifeSupportCapacity(props.ship);
  // The pods failing this turn: seeded, so the same ones passGeneration sees.
  const failing = failingPods(props.ship, props.seed);
  let offers = expeditionOffers(props.seed);

  if (isLastTurn) {
    offers = [];
  }

  let chooseHeading: HTMLHeadingElement | undefined;
  let outcomeHeading: HTMLHeadingElement | undefined;
  // Claimed synchronously, so two presses before the host unmounts the screen
  // still hand the next ship over once.
  let isHandedOver = false;

  // The ship as the turn starts, the failing pods answered, and the wakes with
  // the forced ones: the same calls passGeneration makes, so the fuel, the
  // burn, the expedition and all that follows see the repairs.
  const settled = createMemo(() =>
    settlePods(begun.ship, props.seed, wakeDraft().pods, wakeDraft().wake),
  );
  // The ship as the turn starts, the chosen sleepers woken: teaching, the
  // refit pace, the drive and the distance show what the years will see. Only
  // a draft wakeRefusal accepts is woken: the handlers keep the draft legal,
  // and missing() says why if it isn't.
  const start = createMemo(() => {
    const { ship, wake: waking } = settled();

    if (wakeRefusal(ship, waking) !== null) {
      return wakeSleepers(ship, []);
    }

    return wakeSleepers(ship, waking);
  });
  // Each failing pod's answers, checked against the rest of the draft.
  const podRefusals = createMemo(() => {
    const refusals: Partial<Record<SleeperId, PodRefusals>> = {};
    const draft = { ...wakeDraft(), expedition: expedition(), burn: burn() };

    for (const id of failing) {
      refusals[id] = podAnswerRefusals(props.ship, props.seed, id, draft);
    }

    return refusals;
  });
  // Who a failing pod's wake answer brings in, by crew id, with the pod number.
  const failingWakes = createMemo(() => {
    const woken = start().crew.slice(props.ship.crew.length);
    const outcomes = podOutcomes(props.ship, props.seed, wakeDraft().pods, settled().wake, woken);
    const byCrew = new Map<CrewId, number>();

    for (const pod of outcomes) {
      if (pod.woken !== null) {
        byCrew.set(pod.woken.id, podNumber(pod.sleeper.id));
      }
    }

    return byCrew;
  });
  // Why the pod answers, the wakes, the expedition and the burn can't stand
  // together, or null: the checks passGeneration makes, on the settled ship.
  const podsMissing = createMemo(() => {
    const draft = wakeDraft();

    for (const id of failing) {
      if (draft.pods[id] === undefined) {
        return `Decide what happens to pod ${podNumber(id)}.`;
      }
    }

    const target = expedition();
    let reason =
      podChoicesRefusal(props.ship, props.seed, draft.pods, draft.wake) ??
      wakeRefusal(settled().ship, settled().wake);

    if (reason === null && target !== null) {
      reason = expeditionRefusal(settled().ship, props.seed, target);
    }

    reason ??= burnRefusal(settled().ship, burn(), target);

    if (reason === null) {
      return null;
    }

    return `${capitalise(reason)}.`;
  });
  // No births can happen this turn, so the curriculum teaches no one: Pass
  // sends the even split and keeps the draft for when births come back.
  const noApprenticesReason = createMemo(() =>
    noApprenticesReasonFor(props.ship, crewTarget(), birthSource(), start().crew.length),
  );
  // Modules built as the turn starts; one finishing in it works only once an
  // engineer commissions it in a watch (docs/adr/0014).
  const hasSchool = createMemo(() => hasModule(props.ship.bays, "school"));
  const hasVault = createMemo(() => hasModule(props.ship.bays, "archive-vault"));
  const toKeep = keepCount(held, props.ship.bays);
  const vaultNote = createMemo(() => {
    if (!hasVault()) {
      return null;
    }

    if (toKeep > Math.ceil(held.length / 2)) {
      return "+1 for the archive vault";
    }

    return "the archive vault has nothing more to keep";
  });
  // With no more records than room to keep them, nothing is chosen: all stay.
  const isForced = held.length <= toKeep;
  const kept = createMemo(() => {
    if (isForced) {
      return held;
    }

    return chosen();
  });
  const teaching = createMemo(() => teachingSources(start().crew, kept()));
  const assigned = createMemo(() => {
    let total = 0;

    for (const skill of SKILLS) {
      total += curriculum()[skill];
    }

    return total;
  });
  const unassigned = createMemo(() => CURRICULUM_POINTS - assigned());
  const teachable = createMemo(() => teachablePoints(curriculum(), teaching()));
  // The same integrationFor call passGeneration makes on the same crew: the
  // hours it will take, and who a schism would keep apart.
  const integration = createMemo(() => integrationFor(start().crew));
  // Journeymen of each skill who are left over, so teach no one on a schism.
  const apartJourneymen = createMemo(() => {
    const counts: Partial<Record<SkillKind, number>> = {};

    for (const person of integration().unintegrated) {
      if (person.skill !== null && person.skill.level >= JOURNEYMAN) {
        counts[person.skill.kind] = (counts[person.skill.kind] ?? 0) + 1;
      }
    }

    return counts;
  });
  // The hours someone would still teach if a schism kept the left over apart.
  const schismTeachable = createMemo(() =>
    teachablePoints(curriculum(), teachingDuringSchism(teaching(), apartJourneymen())),
  );
  // Measured from the incoming crew and the held archive, so a woken sleeper
  // who restores a skill shows as restoring it.
  const skills = createMemo(() => {
    const result = outcome();

    if (result === null) {
      return { lost: [], stillLost: [], restored: [] };
    }

    // Before the record spliced last watch joins, so an admitted manual that is
    // kept shows as bringing its skill back.
    return skillChanges(
      { crew: props.ship.crew, archive: probed },
      { crew: result.ship.crew, archive: result.archive },
    );
  });
  const lostThisTurn = () => skills().lost;
  const stillLost = () => skills().stillLost;
  // A skill back in reach is credited to whoever can teach it at the turn's
  // end: a living woken sleeper, a kept restored manual, both, or a journeyman
  // trained this turn.
  const restoredBy = createMemo(() => {
    const result = outcome();
    const bySleeper: SkillKind[] = [];
    const byManual: SkillKind[] = [];
    const byBoth: SkillKind[] = [];
    const byTrained: SkillKind[] = [];

    if (result === null) {
      return { bySleeper, byManual, byBoth, byTrained };
    }

    for (const skill of skills().restored) {
      const source = skillReturn(
        skill,
        { crew: result.ship.crew, archive: result.archive },
        result.woken,
      );

      if (source === "both") {
        byBoth.push(skill);
      } else if (source === "sleeper") {
        bySleeper.push(skill);
      } else if (source === "manual") {
        byManual.push(skill);
      } else {
        byTrained.push(skill);
      }
    }

    return { bySleeper, byManual, byBoth, byTrained };
  });
  const restored = () => skills().restored;
  // A restore chosen with nobody aboard who knows history yet: its splice
  // needs a historian in the next watch.
  const lacksHistorian = createMemo(
    () => restore() !== null && !start().crew.some((person) => person.skill?.kind === "history"),
  );
  const missing = createMemo(() => {
    const pods = podsMissing();

    if (pods !== null) {
      return pods;
    }

    if (noApprenticesReason() === null && unassigned() > 0) {
      return `Assign ${unassigned()} more ${plural(unassigned(), "hour", "hours")}.`;
    }

    const recordsLeft = toKeep - kept().length;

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

  // Checked against the draft the updater is given, not the rendered list.
  function toggleRecord(record: ArchiveRecordId, isKept: boolean): void {
    setChosen((current) => {
      const isChoice = held.includes(record) && !isForced;

      if (!isChoice) {
        return current;
      }

      if (!isKept) {
        return current.filter((other) => other !== record);
      }

      const isFull = current.length >= toKeep;

      if (isFull || current.includes(record)) {
        return current;
      }

      return [...current, record];
    });
  }

  // Only a restore the ship as the turn starts accepts: the record spliced
  // last watch has joined and frees the slot, and can't be chosen again.
  function chooseRestore(choice: Restore | null): void {
    if (choice !== null && restoreRefusal(begun.ship, choice) !== null) {
      return;
    }

    setRestore(choice);
  }

  // A drive repair only while the staged ship allows it.
  function chooseJob(plan: RefitPlan | null): void {
    flush();

    if (plan !== null && "system" in plan && driveRepairRefusal(start()) !== null) {
      return;
    }

    setRefit(plan);
  }

  // A burn the fuel left after the repairs can't pay for stays unchosen, so a
  // repair chosen first holds.
  function chooseBurn(choice: Burn): void {
    flush();

    if (burnRefusal(start(), choice, expedition()) !== null) {
      return;
    }

    setBurn(choice);
    setBurnNote("");
    // Apply it before the next activation in the same task: it can leave
    // too little fuel for a repair, whose radio must be disabled by then.
    flush();
  }

  // A target the fuel left after the repairs can't pay for stays unchosen, so
  // a repair chosen first holds. The target wins over the burn: one the
  // drafted burn can't be paid with after it drops the burn to coast
  // (docs/adr/0010).
  function chooseExpedition(target: TargetKind | null): void {
    flush();

    if (target !== null && expeditionRefusal(settled().ship, props.seed, target) !== null) {
      return;
    }

    const next = burnWithExpedition(start(), burn(), target);

    setExpedition(target);
    setBurn(next.burn);
    setBurnNote(next.note);
    // Apply it before the next activation in the same task: it can leave
    // too little fuel for a repair, whose radio must be disabled by then.
    flush();
  }

  // Only a sleeper still in the bank whose pod isn't failing, and only while
  // life support has a place after every wake, forced ones included.
  function toggleWake(id: SleeperId, isWaking: boolean): void {
    setWakeDraft((current) => {
      if (!isWaking) {
        return { ...current, wake: current.wake.filter((other) => other !== id) };
      }

      const awake =
        props.ship.crew.length + current.wake.length + forcedWakes(failing, current.pods);
      const isFull = awake >= capacity;

      if (isFull || current.wake.includes(id) || failing.includes(id)) {
        return current;
      }

      return { ...current, wake: [...current.wake, id] };
    });
  }

  // Checked against the draft the updater is given and the expedition once
  // earlier edits land, so a stale radio can't stage an answer the rest of the
  // draft refuses: whichever choice came first holds.
  function choosePod(id: SleeperId, choice: PodChoice): void {
    flush();

    const target = expedition();
    const drafted = burn();

    setWakeDraft((current) => {
      if (!failing.includes(id)) {
        return current;
      }

      const draft = { ...current, expedition: target, burn: drafted };

      if (podAnswerRefusals(props.ship, props.seed, id, draft)[choice] !== null) {
        return current;
      }

      return { ...current, pods: { ...current.pods, [id]: choice } };
    });
    // Apply it before the next activation in the same task: it can leave
    // too little fuel for a target or a burn, whose radios must be disabled by then.
    flush();
  }

  function changeCrewTarget(change: number): void {
    setCrewTarget((current) => Math.min(capacity, Math.max(0, current + change)));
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
        {
          curriculum: noApprenticesReason() === null ? curriculum() : evenCurriculum(),
          kept: kept(),
          restore: restore(),
          refit: refit(),
          expedition: expedition(),
          burn: burn(),
          wake: wake(),
          pods: wakeDraft().pods,
          crewTarget: crewTarget(),
          birthSource: birthSource(),
        },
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
          <section class="turn-phase turn-choose" aria-labelledby="turn-choose-heading">
            <h1
              id="turn-choose-heading"
              class="turn-heading"
              tabindex="-1"
              ref={(element) => (chooseHeading = element)}
            >
              Generation turn {props.number}
            </h1>
            <p class="turn-lede">{distanceLine(start(), burn())}</p>
            <p class="turn-lede">
              {turnLede(
                props.ship,
                crewTarget(),
                birthSource(),
                start().crew.length,
                !isWorking(start().systems.navigation),
              )}
            </p>
            <For each={failing}>
              {(id) => <p class="turn-lede turn-warning">Pod {podNumber(id)} is failing.</p>}
            </For>

            <div class="turn-columns">
              <section aria-labelledby="turn-crew-heading">
                <h2 id="turn-crew-heading">The crew ({start().crew.length})</h2>
                <ul class="turn-roster">
                  <For each={start().crew}>
                    {(person) => (
                      <li>
                        <span class="turn-name">{person.name}</span> {person.age} ·{" "}
                        {describeSkill(person)}
                        <Show when={!props.ship.crew.includes(person)} fallback={originTag(person)}>
                          {" "}
                          · waking
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </section>

              <Show
                when={noApprenticesReason()}
                fallback={
                  <fieldset class="turn-curriculum">
                    <legend>
                      Curriculum · {hours(CURRICULUM_POINTS)} of teaching, {unassigned()} left
                    </legend>
                    <div class="turn-table-scroll">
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
                                <td>
                                  {describeTeaching(
                                    teaching()[skill],
                                    apartJourneymen()[skill] ?? 0,
                                  )}
                                </td>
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
                                  {apprenticeShare(
                                    curriculum()[skill],
                                    teaching()[skill],
                                    teachable(),
                                  )}
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </div>
                    <p class="turn-note">
                      Apprentices are whole people, so a small share may get nobody.
                    </p>
                    <Show when={integration().hours > 0 && teachable() > 0}>
                      <p class="turn-warning">
                        Integration takes {integration().hours} of the {CURRICULUM_POINTS} hours:
                        about {integration().hours} in {CURRICULUM_POINTS} apprentices will grow up
                        untrained; the target shares are of the rest, if no schism.
                      </p>
                    </Show>
                    <Show when={teachable() > 0}>
                      <For
                        each={schismTeachingLines(
                          curriculum(),
                          teaching(),
                          apartJourneymen(),
                          hasSchool(),
                        )}
                      >
                        {(line) => <p class="turn-warning">{line}</p>}
                      </For>
                    </Show>
                    <Show when={teachable() === 0 && unassigned() === 0}>
                      <p class="turn-warning">
                        No hours go to a skill anyone can teach: this generation will grow up
                        untrained.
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
                }
              >
                {(reason) => (
                  <section class="turn-curriculum" aria-labelledby="turn-curriculum-heading">
                    <h2 id="turn-curriculum-heading">Curriculum</h2>
                    <p class="turn-note">{reason()}</p>
                  </section>
                )}
              </Show>

              <CryoPanel
                ship={props.ship}
                wake={wake()}
                failing={failing}
                pods={wakeDraft().pods}
                podRefusals={podRefusals()}
                onPodChoice={choosePod}
                crewTarget={crewTarget()}
                birthSource={birthSource()}
                onWake={toggleWake}
                onTargetChange={changeCrewTarget}
                onBirthSourceChange={setBirthSource}
              />
              <GenePoolPanel
                ship={props.ship}
                source={birthSource()}
                crewTarget={crewTarget()}
                staged={start()}
              />
              <IntegrationPanel
                ship={props.ship}
                staged={start()}
                noApprenticesReason={noApprenticesReason()}
                teachableHours={teachable()}
                schismTeachableHours={schismTeachable()}
                failingWakes={failingWakes()}
              />
            </div>

            <fieldset class="turn-archive">
              <legend>
                Archive · keep {toKeep} of {held.length}
                <Show when={vaultNote()}>{(note) => <> · {note()}</>}</Show>
                <Show when={begun.recovered}>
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
                              isForced || (!kept().includes(record) && kept().length >= toKeep)
                            }
                            onChange={(event) => toggleRecord(record, event.currentTarget.checked)}
                          />{" "}
                          {RECORD_NAMES[record]}
                          <Show when={begun.restored === record}> · spliced last watch</Show>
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
                    The rest of the archive's cells die this turn. A record above that is not kept
                    is lost, a restored one included, unless an expedition finds a copy.
                  </p>
                }
              >
                <p class="turn-note">
                  The rest of the archive's cells die this turn. A record above that is not kept is
                  lost, a restored one included: no expedition is left to find a copy.
                </p>
              </Show>
              <Show when={begun.ship.corrupted.length > 0 || isNavigationDamaged}>
                <Show
                  when={waitingRestore === null && !isLastTurn}
                  fallback={
                    <p id="turn-restore-note" class="turn-note">
                      {restoreNote(begun.ship, restoreReason, isLastTurn)}
                    </p>
                  }
                >
                  <fieldset
                    class="turn-restore"
                    aria-describedby="turn-restore-note"
                    disabled={restoreReason !== null}
                  >
                    <legend>Corrupted by the ray · restore one this turn</legend>
                    <ul>
                      <li>
                        <label>
                          <input
                            type="radio"
                            name="turn-restore"
                            checked={restore() === null}
                            onChange={() => chooseRestore(null)}
                          />{" "}
                          Restore none
                        </label>
                      </li>
                      <Show when={isNavigationDamaged}>
                        <li>
                          <label>
                            <input
                              type="radio"
                              name="turn-restore"
                              checked={restore() === "navigation"}
                              onChange={() => chooseRestore("navigation")}
                            />{" "}
                            Navigation record · shows the distance; the drive's repair needs it
                          </label>
                        </li>
                      </Show>
                      <For each={begun.ship.corrupted}>
                        {(record) => (
                          <li>
                            <label>
                              <input
                                type="radio"
                                name="turn-restore"
                                checked={restore() === record}
                                onChange={() => chooseRestore(record)}
                              />{" "}
                              {RECORD_NAMES[record]}
                            </label>
                          </li>
                        )}
                      </For>
                    </ul>
                    <p id="turn-restore-note" class="turn-note">
                      {restoreNote(begun.ship, restoreReason, isLastTurn)}
                    </p>
                    <Show when={lacksHistorian()}>
                      <p class="turn-warning">Nobody aboard knows history yet.</p>
                    </Show>
                  </fieldset>
                </Show>
              </Show>
            </fieldset>

            <FuelPanel ship={start()} expedition={expedition()} burn={burn()} />

            <RefitPanel ship={start()} plan={refit()} onPlan={chooseJob} isLastTurn={isLastTurn} />

            <Show when={!isLastTurn}>
              <BurnPanel
                ship={start()}
                expedition={expedition()}
                burn={burn()}
                note={burnNote()}
                onChoose={chooseBurn}
              />
            </Show>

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
                ship={settled().ship}
                seed={props.seed}
                offers={offers}
                choice={expedition()}
                burn={burn()}
                onChoose={chooseExpedition}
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

            <CryoReport incoming={props.ship} outcome={result()} isLastTurn={isLastTurn} />
            <IntegrationReport outcome={result()} />

            <h2>Died</h2>
            <Show when={result().died.length > 0} fallback={<p>{noDeathsLine(result())}</p>}>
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
            <p>{birthsLine(result())}</p>
            <GenePoolReport before={props.ship.genePool} outcome={result()} />
            <Show when={result().born.length > 0}>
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
            <Show when={restoredBy().bySleeper.length > 0}>
              <p>Restored by a woken sleeper: {restoredBy().bySleeper.join(", ")}.</p>
            </Show>
            <Show when={restoredBy().byManual.length > 0}>
              <p>Teachable again from a restored manual: {restoredBy().byManual.join(", ")}.</p>
            </Show>
            <Show when={restoredBy().byBoth.length > 0}>
              <p>
                Teachable again, by a woken sleeper and from a restored manual:{" "}
                {restoredBy().byBoth.join(", ")}.
              </p>
            </Show>
            <Show when={restoredBy().byTrained.length > 0}>
              <p>
                Teachable again by a journeyman trained this turn:{" "}
                {restoredBy().byTrained.join(", ")}.
              </p>
            </Show>
            <Show
              when={
                lostThisTurn().length === 0 && stillLost().length === 0 && restored().length === 0
              }
            >
              <p>Every skill can still be taught.</p>
            </Show>

            <h2>Archive</h2>
            <Show when={result().restored}>
              {(record) => (
                <p>The {restoreName(record())}, spliced last watch, joined the archive.</p>
              )}
            </Show>
            <Show when={waitingSplice(props.ship, result().ship, isLastTurn)}>
              {(line) => <p>{line()}</p>}
            </Show>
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
              {cultureLine(result().archive, result().ship, isLastTurn, reachesStar(result().ship))}
            </p>

            <Show when={!isLastTurn}>
              <BurnReport outcome={result()} />
            </Show>
            <FuelReport yearsBurned={result().yearsBurned} fuel={result().ship.resources.fuel} />
            <RefitReport
              refits={result().refits}
              capacity={result().capacity}
              isLastTurn={isLastTurn}
              stalledBecause={schismStall(result())}
              nextIsApproach={reachesStar(result().ship)}
              missed={missedWork(props.ship)}
            />
            <ExpeditionReport expedition={result().expedition} />

            <h2>The crew now ({result().ship.crew.length})</h2>
            <ul class="turn-roster">
              <For each={result().ship.crew}>
                {(person) => (
                  <li>
                    <span class="turn-name">{person.name}</span> {person.age} ·{" "}
                    {describeSkill(person)}
                    {originTag(person)}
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

// Why nothing can be restored this turn, or null: the archive room's state, a
// restore awaiting its splice or the approach, so the same for each corrupted
// record and for navigation. Pass the ship after turnStart.
function restoreRefusalFor(ship: Ship): string | null {
  const [first] = ship.corrupted;

  if (first !== undefined) {
    return restoreRefusal(ship, first);
  }

  if (!isWorking(ship.systems.navigation)) {
    return restoreRefusal(ship, "navigation");
  }

  return null;
}

// The note under the restore choices, from the ship after turnStart: what a
// restore does, or why none can be chosen and when one can. A restore waits
// for a historian to splice it in the next watch (docs/adr/0014), so one still
// waiting blocks another, and the approach, which no watch follows, offers
// none. Navigation's record never joins the archive, so it gets its own
// sentence while navigation is damaged.
export function restoreNote(ship: Ship, reason: string | null, isLastTurn: boolean): string {
  const hasRecords = ship.corrupted.length > 0;
  const isBlind = !isWorking(ship.systems.navigation);
  const restoring = ship.restoring;

  if (restoring !== null && !restoring.spliced) {
    const missed = `The ${restoreName(restoring.record)} still awaits its splice: last watch's crew didn't get to it.`;

    if (isLastTurn) {
      return `${missed} No watch follows to splice it.`;
    }

    return `${missed} It awaits its splice in the next watch; until then no other record can be restored.`;
  }

  if (isLastTurn && hasRecords) {
    return "No watch follows to splice a restored record: the corrupted records reach the star unreadable.";
  }

  if (isLastTurn) {
    return "No watch follows to splice a restored record.";
  }

  if (reason === null) {
    const parts: string[] = [];

    if (isBlind) {
      parts.push(
        "A restored navigation record waits for a historian to splice it in the next watch: then navigation works, the distance shows, and the drive's repair no longer waits for it.",
      );
    }

    if (hasRecords) {
      parts.push(
        "A restored record waits for a historian to splice it in the next watch, and joins the archive as the turn after it starts.",
        "The rest stay corrupted, outside the archive's decay: they can't teach, and nothing more is lost.",
      );
    }

    return parts.join(" ");
  }

  let hint = "repair it to restore a record";
  const room = ship.roomCondition.archive.status;

  if (room === "repairing") {
    hint = "a record can be restored once its repair is done and an engineer commissions it";
  } else if (room === "awaiting-commission") {
    hint = "a record can be restored once an engineer commissions it in the next watch";
  }

  const waits: string[] = [];

  if (isBlind) {
    waits.push("navigation stays down and the drive can't be repaired");
  }

  if (hasRecords) {
    waits.push(
      "corrupted records wait outside the archive's decay: they can't teach, and nothing more is lost",
    );
  }

  return `${capitalise(reason)}: ${hint}. Until then ${waits.join("; ")}.`;
}

// The report's line for a restore still awaiting its splice as the turn ends,
// or null: missed by the last watch (unspliced in `incoming`, the ship as the
// turn began), or chosen this turn.
export function waitingSplice(incoming: Ship, ship: Ship, isLastTurn: boolean): string | null {
  const restoring = ship.restoring;

  if (restoring === null || restoring.spliced) {
    return null;
  }

  const name = restoreName(restoring.record);
  const carried = incoming.restoring;

  if (carried !== null && !carried.spliced && carried.record === restoring.record) {
    const missed = `The ${name} still awaits its splice: last watch's crew didn't get to it.`;

    if (isLastTurn) {
      return `${missed} No watch follows to splice it.`;
    }

    return `${missed} It awaits its splice in the next watch.`;
  }

  if (isLastTurn) {
    return `The ${name} reaches the star awaiting its splice.`;
  }

  return `The ${name} awaits its splice in the next watch.`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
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

// Earthborn are tagged; shipborn, the ship's own, aren't. A staged wake is
// tagged "waking" instead, by the roster.
function originTag(person: Person): string {
  if (person.origin === "shipborn") {
    return "";
  }

  if (person.integrated) {
    return " · earthborn";
  }

  return " · earthborn · unintegrated";
}

// `apart` of the journeymen are earthborn left over: a schism would keep them
// from teaching this turn, so the cell says how many would still teach.
export function describeTeaching(teaching: Teaching, apart: number): string {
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

  if (apart > 0) {
    const remaining = teaching.journeymen - apart;
    let during = `${remaining} ${plural(remaining, "journeyman", "journeymen")}`;

    if (remaining === 0) {
      during = "no journeyman";
    }

    sources.push(`${during} during a schism`);
  }

  return sources.join(" · ");
}

// Who teaches each skill if a schism keeps the left over apart: their
// journeymen gone, the kept manuals still there.
export function teachingDuringSchism(
  teaching: Record<SkillKind, Teaching>,
  apart: Partial<Record<SkillKind, number>>,
): Record<SkillKind, Teaching> {
  const during = { ...teaching };

  for (const skill of SKILLS) {
    const sources = teaching[skill];

    during[skill] = { ...sources, journeymen: sources.journeymen - (apart[skill] ?? 0) };
  }

  return during;
}

// What a schism would do to the curriculum's chosen skills: those it would
// leave with nobody to teach, and those it would leave to a manual alone,
// whose apprentices train below journeyman without a school and often fall
// short with one. Empty when a schism would change no chosen skill's teaching.
export function schismTeachingLines(
  curriculum: Curriculum,
  teaching: Record<SkillKind, Teaching>,
  apart: Partial<Record<SkillKind, number>>,
  hasSchool: boolean,
): string[] {
  const during = teachingDuringSchism(teaching, apart);
  const chosen = SKILLS.filter((skill) => curriculum[skill] > 0);
  const lost = chosen.filter(
    (skill) => isTeachable(teaching[skill]) && !isTeachable(during[skill]),
  );
  const manualOnly = chosen.filter(
    (skill) =>
      teaching[skill].journeymen > 0 && during[skill].journeymen === 0 && during[skill].manual,
  );
  const lines: string[] = [];

  if (lost.length > 0) {
    let after = "any training left after integration would go to the skills still taught";

    if (teachablePoints(curriculum, during) === 0) {
      after = "this generation would grow up untrained";
    }

    lines.push(`During a schism nobody would teach ${listOf(lost)}: ${after}.`);
  }

  if (manualOnly.length > 0) {
    let manuals = "its manual";
    let level = "would fall short of journeyman";

    if (manualOnly.length > 1) {
      manuals = "their manuals";
    }

    if (hasSchool) {
      level = "would often fall short of journeyman, even with the school";
    }

    lines.push(
      `During a schism ${listOf(manualOnly)} could only be taught from ${manuals}: any apprentices trained that way ${level}.`,
    );
  }

  return lines;
}

function listOf(items: readonly string[]): string {
  return new Intl.ListFormat("en").format(items);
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

// The Died section's line when no one awake died: children who died young are
// reported under Born and sleepers let go under Failing pods, so it doesn't
// say no one died.
export function noDeathsLine(outcome: TurnOutcome): string {
  const letGo = outcome.pods.some((pod) => pod.choice === "let-go");

  if (outcome.diedYoung.length > 0 || letGo) {
    return "No one in the crew died.";
  }

  return "No one died.";
}

// Where the voyage stands as the turn starts, the coming turn included, from
// the staged ship and the chosen burn. `reachesStar` is the screen's one
// arrival rule, and the approach announces itself even blind (docs/adr/0010);
// otherwise the distance and the ETA show only while navigation works. The ETA
// assumes the burn every turn but the approach, which coasts.
export function distanceLine(ship: Ship, burn: Burn): string {
  const isLastTurn = reachesStar(ship);

  if (!isWorking(ship.systems.navigation)) {
    if (isLastTurn) {
      return "The star fills the forward view: this turn brakes for it.";
    }

    return "Navigation is down: the distance to the star is unknown.";
  }

  const distance = formatDistance(ship.distance);

  if (isLastTurn) {
    return `${distance} to the star: this turn reaches it.`;
  }

  const turns = turnsToStar(ship.distance, burn);

  if (burn === "coast") {
    return `${distance} to the star: ${turns} turns of coasting, this one included.`;
  }

  return `${distance} to the star: ${turns} turns if the ship ${BURN_VERBS[burn]} every turn until the last, this one included.`;
}

const BURN_VERBS: Record<Burn, string> = { coast: "coasts", cruise: "cruises", push: "pushes" };

// What the turn asks of the player, from the incoming ship, the refill target,
// the birth source and the crew awake (staged wakes counted): what the
// generation learns only when someone will be born, wakes only while a sleeper
// and a place are left (judged before any staged wake). Blind (navigation down
// as the turn starts), the approach says it brakes without saying how long
// until the star (docs/adr/0010).
export function turnLede(
  ship: Ship,
  crewTarget: number,
  source: BirthSource,
  awake: number,
  isBlind = false,
): string {
  const control = birthControl(ship);
  let decide = "what the ship remembers";

  if (control === "approach") {
    if (canWake(ship)) {
      decide = "who wakes for the landing, and what the ship remembers";
    }

    if (isBlind) {
      return `The ship turns and brakes for the star at this turn's end, if the fuel holds. Decide ${decide}.`;
    }

    return `Twenty years to the star. Then the ship turns and brakes, if the fuel holds. Decide ${decide}.`;
  }

  if (canWake(ship)) {
    decide = "who wakes, and what the ship remembers";
  }

  if (!targetBearsChildren(crewTarget, source)) {
    return `Twenty years will pass before the next watch. At a refill target of ${crewTarget} no one is born: decide ${decide}.`;
  }

  const lacksParents = source === "natural" && awake < NATURAL_PARENTS;

  if (lacksParents) {
    return `Twenty years will pass before the next watch. Natural births need ${NATURAL_PARENTS} adults, so no one is born: decide ${decide}.`;
  }

  return "Twenty years will pass before the next watch. Decide what this generation learns, and what the ship remembers.";
}

// Earth culture after the turn: held, still corrupted, or gone. A corrupted
// one awaiting its splice can still join; otherwise it is restorable only
// while a turn before the approach is left, since the approach refuses a new
// restore (docs/adr/0014).
export function cultureLine(
  archive: Archive,
  ship: Pick<Ship, "corrupted" | "restoring">,
  isLastTurn: boolean,
  nextIsApproach = false,
): string {
  if (archive.includes("earth-culture")) {
    return "The archive still holds Earth's songs.";
  }

  const isCorrupted = ship.corrupted.includes("earth-culture");
  const isAwaiting = ship.restoring?.record === "earth-culture";

  if (isCorrupted && isLastTurn) {
    return "Earth's songs are still corrupted from the ray.";
  }

  if (isCorrupted && isAwaiting) {
    return "Earth's songs are still corrupted from the ray; their record awaits its splice in the next watch.";
  }

  if (isCorrupted && nextIsApproach) {
    return "Earth's songs are still corrupted from the ray; the approach that follows can't restore them.";
  }

  if (isCorrupted) {
    return "Earth's songs are still corrupted from the ray; the archive can restore them.";
  }

  return "Nobody aboard remembers Earth's music now.";
}
