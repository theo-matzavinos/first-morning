import { createMemo, createSignal, flush, For, Show, untrack } from "solid-js";

import {
  BAY_IDS,
  DECK,
  isWorking,
  reachesStar,
  travel,
  turnsToStar,
  MODULE_KINDS,
  MODULES,
  ROOM_IDS,
  type Bay,
  type BayId,
  type ModuleKind,
  type RoomId,
  type Ship,
} from "../sim";
import { moduleYearsBurn } from "./fuel";
import {
  buildCapacity,
  countEngineers,
  DRIVE_REPAIR,
  driveRepairRefusal,
  moduleRefusal,
  REPAIR,
  repairRefusal,
  type RefitPlan,
  type RefitProgress,
} from "./refit";

// The work part of the generation turn: the bays, rooms and drive under way or
// awaiting commissioning, the crew's pace and one optional new job (a module, a
// room repair or the drive's repair) in the choose phase, and what the crew
// built in the outcome. A finished job awaits commissioning by an engineer in
// the next watch before it works (docs/adr/0014). The turn screen owns the plan
// and passes it to passGeneration.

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

export const ROOM_NAMES: Record<RoomId, string> = {
  quarters: "the quarters",
  galley: "the galley",
  hydroponics: "hydroponics",
  reactor: "the reactor",
  medbay: "the medbay",
  archive: "the archive",
  corridor: "the corridor",
};

// Nobody aboard knows engineering, so a planned refit spends its feedstock and
// waits: the panel's warning and each module's described-by pace line.
// Why a module can't be this turn's job, or null. A module already built or
// under way says so; otherwise full bays come before feedstock, since more
// feedstock wouldn't make room for it.
export function moduleJobRefusal(ship: Ship, module: ModuleKind): string | null {
  let isPlaced = false;
  let hasEmptyBay = false;

  for (const bayId of BAY_IDS) {
    const bay = ship.bays[bayId];

    if (bay.status === "empty") {
      hasEmptyBay = true;
    } else if (bay.module === module) {
      isPlaced = true;
    }
  }

  if (!isPlaced && !hasEmptyBay) {
    return "every bay is in use";
  }

  return moduleRefusal(ship, module);
}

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
  const offlineRooms: RoomId[] = [];
  const repairing: { roomId: RoomId; progress: number }[] = [];
  const waitingRooms: RoomId[] = [];

  // Bays, rooms, systems and feedstock are fixed for the turn, so these are
  // read once. The crew follows the wake choice, so the pace and the drive's
  // refusal read props.ship live.
  const incoming = untrack(() => props.ship);
  const isDriveDamaged = incoming.systems.drive.status === "damaged";
  const driveRepairing = incoming.systems.drive.status === "repairing";
  const isDriveWaiting = incoming.systems.drive.status === "awaiting-commission";
  const missed = missedWork(incoming);

  for (const bayId of BAY_IDS) {
    if (incoming.bays[bayId].status === "empty") {
      emptyBays.push(bayId);
    }
  }

  for (const roomId of ROOM_IDS) {
    const condition = incoming.roomCondition[roomId];

    if (condition.status === "offline") {
      offlineRooms.push(roomId);
    } else if (condition.status === "repairing") {
      repairing.push({ roomId, progress: condition.progress });
    } else if (condition.status === "awaiting-commission") {
      waitingRooms.push(roomId);
    }
  }

  // The bay a module goes into while no module is chosen; kept when one is.
  const [preferredBay, setPreferredBay] = createSignal<BayId | undefined>(emptyBays[0]);
  const hasEmptyBay = emptyBays.length > 0;
  const hasFeedstock = incoming.resources.feedstock > 0;
  const driveReason = createMemo(() => driveRepairRefusal(props.ship));
  // The crew can change while the panel is up (a sleeper woken or left asleep),
  // so these follow it.
  const canBuild = createMemo(() => !refitsStall(props.ship));
  // With nobody to build, each job choice is described by the pace line.
  const stallNote = createMemo(() => {
    if (canBuild()) {
      return undefined;
    }

    return "turn-refit-pace";
  });

  function chosenModule(): ModuleKind | undefined {
    const plan = props.plan;

    if (plan !== null && "module" in plan) {
      return plan.module;
    }

    return undefined;
  }

  function chosenRoom(): RoomId | undefined {
    const plan = props.plan;

    if (plan !== null && "roomId" in plan) {
      return plan.roomId;
    }

    return undefined;
  }

  function isDriveChosen(): boolean {
    const plan = props.plan;

    return plan !== null && "system" in plan;
  }

  function chosenBay(): BayId | undefined {
    const plan = props.plan;

    if (plan !== null && "bayId" in plan) {
      return plan.bayId;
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

    const module = chosenModule();

    // The bay goes with a module; a repair or no job stays as it is.
    if (module !== undefined) {
      props.onPlan({ bayId, module });
    }
  }

  return (
    <section class="turn-refit" aria-labelledby="turn-refit-heading">
      <h2 id="turn-refit-heading">Work · {props.ship.resources.feedstock} feedstock</h2>
      <ul class="turn-bays">
        <For each={BAY_IDS}>
          {(bayId) => (
            <li>
              {BAY_NAMES[bayId]}: {describeBay(props.ship.bays[bayId])}
            </li>
          )}
        </For>
        <For each={repairing}>
          {({ roomId, progress }) => (
            <li>
              {capitalise(ROOM_NAMES[roomId])}: repair {share(progress / REPAIR.work)} done
            </li>
          )}
        </For>
        <For each={waitingRooms}>
          {(roomId) => <li>{capitalise(ROOM_NAMES[roomId])}: repaired, awaits commissioning</li>}
        </For>
        <Show when={driveRepairing}>
          <li>The drive: repair {share(driveProgress(incoming) / DRIVE_REPAIR.work)} done</li>
        </Show>
        <Show when={isDriveWaiting}>
          <li>The drive: repaired, awaits commissioning</li>
        </Show>
      </ul>
      <For each={missed}>{(line) => <p class="turn-warning">{line}</p>}</For>
      <p id="turn-refit-pace" class="turn-note">
        {describePace(props.ship)}
      </p>
      <Show when={!hasFeedstock}>
        <p class="turn-note">No feedstock yet: expeditions bring it in.</p>
      </Show>
      <Show when={describeSystems(props.ship, props.isLastTurn)}>
        {(note) => <p class="turn-note">{note()}</p>}
      </Show>

      <div class="turn-refit-choices">
        <fieldset>
          <legend>Start one job</legend>
          <ul>
            <li>
              <label>
                <input
                  type="radio"
                  name="refit-job"
                  checked={props.plan === null}
                  onChange={() => chooseModule(null)}
                />{" "}
                No new job
              </label>
            </li>
            <For each={offlineRooms}>
              {(roomId) => {
                const reason = repairRefusal(incoming, roomId);
                const isOffered = reason === null;

                return (
                  <li>
                    <label class={{ "is-refused": !isOffered }}>
                      <input
                        type="radio"
                        name="refit-job"
                        checked={chosenRoom() === roomId}
                        disabled={!isOffered}
                        aria-describedby={stallNote()}
                        onChange={() => props.onPlan({ roomId })}
                      />{" "}
                      Repair {ROOM_NAMES[roomId]} · {REPAIR.feedstockCost} feedstock ·{" "}
                      {workAmount(REPAIR.work)}
                      <Show when={repairNote(roomId, props.isLastTurn)}>
                        {(note) => <> · {note()}</>}
                      </Show>
                      <Show when={reason}>{(text) => <> · {text()}</>}</Show>
                    </label>
                  </li>
                );
              }}
            </For>
            <Show when={isDriveDamaged}>
              <li>
                <label class={{ "is-refused": driveReason() !== null }}>
                  <input
                    type="radio"
                    name="refit-job"
                    checked={isDriveChosen()}
                    disabled={driveReason() !== null}
                    aria-describedby={stallNote()}
                    onChange={() => props.onPlan({ system: "drive" })}
                  />{" "}
                  Repair the drive · {DRIVE_REPAIR.feedstockCost} feedstock ·{" "}
                  {workAmount(DRIVE_REPAIR.work)}
                  <Show when={driveRepairNote(props.ship, props.isLastTurn)}>
                    {(note) => <> · {note()}</>}
                  </Show>
                  <Show when={driveReason()}>{(text) => <> · {text()}</>}</Show>
                </label>
              </li>
            </Show>
            <For each={MODULE_KINDS}>
              {(module) => {
                const reason = moduleJobRefusal(incoming, module);
                const isOffered = reason === null;

                return (
                  <li>
                    <label class={{ "is-refused": !isOffered }}>
                      <input
                        type="radio"
                        name="refit-job"
                        checked={chosenModule() === module}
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

        {/* Only a module goes into a bay; the preferred bay is kept meanwhile. */}
        <Show when={hasEmptyBay && chosenModule() !== undefined}>
          <fieldset>
            <legend>Module into</legend>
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
          If you let twenty years pass, this job spends its feedstock and waits for an engineer.
        </Show>
      </p>
      <p class="turn-note">
        The feedstock is spent when the years pass. The crew work first on the job with the least
        work left; a room repair goes first on a tie, then the drive.
      </p>
    </section>
  );
}

type RefitReportProps = {
  refits: readonly RefitProgress[];
  // What the crew could build this turn (TurnOutcome.capacity).
  capacity: number;
  // Why the capacity was 0 though engineers were aboard (a schism kept them
  // apart, docs/adr/0009), or null when there were none.
  stalledBecause?: string | null;
  // The turn that reaches the star: no later turn gains what was finished.
  isLastTurn: boolean;
  // The next turn is the approach (reachesStar on the outcome ship), which
  // always coasts: a drive repaired now has no turn to burn in.
  nextIsApproach: boolean;
  // The jobs the last watch left waiting (missedWork on the ship as the turn
  // began): the years can't commission them, so they still wait.
  missed: readonly string[];
};

export function RefitReport(props: RefitReportProps) {
  return (
    <Show when={props.refits.length > 0 || props.missed.length > 0}>
      <h2>Work</h2>
      <ul>
        <For each={props.refits}>
          {(refit) => (
            <li>
              {describeProgress(
                refit,
                props.capacity,
                props.isLastTurn,
                props.stalledBecause,
                props.nextIsApproach,
              )}
            </li>
          )}
        </For>
        <For each={props.missed}>{(line) => <li>{line}</li>}</For>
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

  if (bay.status === "awaiting-commission") {
    return `${MODULE_NAMES[bay.module]}, awaits commissioning`;
  }

  return `${MODULE_NAMES[bay.module]}, ${percent(bay.progress)} built`;
}

export function describePace(ship: Ship): string {
  const engineers = countEngineers(ship.crew);
  const capacity = buildCapacity(ship.crew);

  if (capacity === 0) {
    return "Nobody aboard knows engineering: work stalls.";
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

  return `${parts.join(" and ")}: ${workAmount(capacity)} a turn.`;
}

// Work in a module's measure (a module is 1).
function workAmount(work: number): string {
  if (work === 1) {
    return "a module's work";
  }

  if (work === 0.5) {
    return "half a module's work";
  }

  if (work === 0.25) {
    return "a quarter of a module's work";
  }

  return `${work} modules' work`;
}

// What the ray left of navigation and the drive as the turn starts, or null
// once neither is damaged (a repair under way has its own line).
export function describeSystems(ship: Ship, isLastTurn = false): string | null {
  const isBlind = !isWorking(ship.systems.navigation);
  const isDriveDamaged = ship.systems.drive.status === "damaged";
  const isDriveWaiting = ship.systems.drive.status === "awaiting-commission";

  // On the approach no watch follows to splice a restored record.
  if (isBlind && isLastTurn) {
    return "Navigation is damaged: no watch follows to splice its record.";
  }

  if (isBlind && isDriveDamaged) {
    return "Navigation and the drive are damaged: the drive's repair needs navigation, whose record the archive can restore.";
  }

  if (isBlind) {
    return "Navigation is damaged: the archive can restore its record.";
  }

  if (isDriveDamaged) {
    return "The drive is damaged: the ship can only coast until it is repaired.";
  }

  // On the approach no watch follows to commission it.
  if (isDriveWaiting && isLastTurn) {
    return "The drive is repaired but awaits commissioning, and no watch follows to commission it: the approach coasts.";
  }

  if (isDriveWaiting) {
    return "The drive is repaired but awaits commissioning: the ship can only coast until an engineer commissions it in a watch.";
  }

  return null;
}

// The jobs the years finished that the last watch's crew left waiting, one line
// each in bay, room and drive order. A watch never makes work wait, so
// whatever waits as a turn starts was missed.
export function missedWork(ship: Ship): string[] {
  const lines: string[] = [];
  const missed = "still awaits commissioning: last watch's crew didn't get to it.";

  for (const bayId of BAY_IDS) {
    const bay = ship.bays[bayId];

    if (bay.status === "awaiting-commission") {
      lines.push(`The ${MODULE_NAMES[bay.module]} in ${BAY_NUMBERS[bayId]} ${missed}`);
    }
  }

  for (const roomId of ROOM_IDS) {
    if (ship.roomCondition[roomId].status === "awaiting-commission") {
      lines.push(`${capitalise(ROOM_NAMES[roomId])} ${missed}`);
    }
  }

  if (ship.systems.drive.status === "awaiting-commission") {
    lines.push(`The drive ${missed}`);
  }

  return lines;
}

function driveProgress(ship: Ship): number {
  const drive = ship.systems.drive;

  if (drive.status === "repairing") {
    return drive.progress;
  }

  return 0;
}

// What the drive's repair gives, shown where it is chosen: cruise and push
// from the turn after the repair is done and an engineer commissions it in the
// watch between, which may take more than this turn.
// None on the last turn. While navigation works (the drive needs it anyway),
// it says when the repair comes too late to gain a turn: the ship coasts
// through the turns the crew take at their pace as the turn starts, and the
// approach comes before it is done, or is next once it is, or even a push
// reaches the star no sooner than coasting (docs/adr/0010). Other jobs sharing the crew's work only make
// it later. Blind, or with no engineer to set a pace, it gives the plain
// promise; Work's pace line says when refits stall.
export function driveRepairNote(ship: Ship, isLastTurn: boolean): string | null {
  if (isLastTurn) {
    return null;
  }

  const capacity = buildCapacity(ship.crew);

  if (!isWorking(ship.systems.navigation) || capacity === 0) {
    return DRIVE_PROMISE;
  }

  let repaired = ship;

  // This turn isn't the approach; a later turn of the repair may be, and the
  // ship is at the star before it is done.
  for (let turn = 0; turn < Math.ceil(DRIVE_REPAIR.work / capacity); turn += 1) {
    if (reachesStar(repaired)) {
      return "too late to burn: at this crew's pace the approach comes before it is repaired";
    }

    repaired = { ...repaired, distance: repaired.distance - travel(repaired, "coast") };
  }

  if (reachesStar(repaired)) {
    return "too late to burn: once it is repaired at this crew's pace, the next turn is the approach, which always coasts";
  }

  if (turnsToStar(repaired.distance, "push") === turnsToStar(repaired.distance, "coast")) {
    return "too late to arrive sooner: once it is repaired at this crew's pace, no burn reaches the star sooner than coasting";
  }

  return DRIVE_PROMISE;
}

const DRIVE_PROMISE =
  "unlocks cruise and push once it is repaired and an engineer commissions it in the watch after";

// What a repair gives every later turn, shown where it is chosen: once it is
// repaired, an engineer commissions it in the following watch. None on the
// last turn, since no turn follows.
export function repairNote(roomId: RoomId, isLastTurn: boolean): string | null {
  if (isLastTurn) {
    return null;
  }

  if (roomId === "archive") {
    return "lets the archive restore one corrupted record or the navigation record a turn, once repaired and commissioned";
  }

  const places = DECK.rooms[roomId].lifeSupport;

  if (places === 0) {
    return null;
  }

  return `+${places} life support places, once repaired and commissioned`;
}

export function describeProgress(
  refit: RefitProgress,
  capacity: number,
  isLastTurn = false,
  stalledBecause: string | null = null,
  nextIsApproach = false,
): string {
  const stall = stalledBecause ?? "there were no engineers aboard when the turn began";

  if ("system" in refit) {
    return describeDriveRepair(refit, capacity, isLastTurn, isLastTurn || nextIsApproach, stall);
  }

  if ("roomId" in refit) {
    return describeRepair(refit, refit.roomId, capacity, isLastTurn, nextIsApproach, stall);
  }

  const module = MODULE_NAMES[refit.module];
  const where = BAY_NUMBERS[refit.bayId];

  if (refit.progress >= refit.work && isLastTurn) {
    return `The crew finished the ${module} in ${where}: it reaches the star awaiting commissioning.`;
  }

  if (refit.progress >= refit.work) {
    return `The crew finished the ${module} in ${where}: it awaits commissioning in the next watch.`;
  }

  if (refit.gained > 0) {
    return `The ${module} in ${where} is ${percent(refit.progress)} built.`;
  }

  if (capacity > 0) {
    return `The ${module} in ${where} waited: the crew spent the years on other work.`;
  }

  return `The ${module} refit in ${where} stalled: ${stall}.`;
}

function describeRepair(
  refit: RefitProgress,
  roomId: RoomId,
  capacity: number,
  isLastTurn: boolean,
  nextIsApproach: boolean,
  stall: string,
): string {
  const room = ROOM_NAMES[roomId];

  if (refit.progress >= refit.work) {
    const places = DECK.rooms[roomId].lifeSupport;

    if (isLastTurn) {
      return `The crew repaired ${room}: it reaches the star awaiting commissioning.`;
    }

    // The approach refuses a new restore: no watch follows to splice it.
    if (roomId === "archive" && nextIsApproach) {
      return "The crew repaired the archive: it awaits commissioning in the next watch, but the approach that follows can't restore anything.";
    }

    if (roomId === "archive") {
      return "The crew repaired the archive: once commissioned in the next watch, it can restore one corrupted record or the navigation record a turn.";
    }

    if (places > 0) {
      return `The crew repaired ${room}: once commissioned in the next watch, +${places} life support places.`;
    }

    return `The crew repaired ${room}: it awaits commissioning in the next watch.`;
  }

  if (refit.gained > 0) {
    return `The repair of ${room} is ${share(refit.progress / refit.work)} done.`;
  }

  if (capacity > 0) {
    return `The repair of ${room} waited: the crew spent the years on other work.`;
  }

  return `The repair of ${room} stalled: ${stall}.`;
}

// `cannotBurn`: this turn or the next is the approach, so no later turn can
// cruise or push. `stall`: why no work was done with no capacity.
function describeDriveRepair(
  refit: RefitProgress,
  capacity: number,
  isLastTurn: boolean,
  cannotBurn: boolean,
  stall: string,
): string {
  if (refit.progress >= refit.work) {
    if (isLastTurn) {
      return "The crew repaired the drive: it reaches the star awaiting commissioning.";
    }

    if (cannotBurn) {
      return "The crew repaired the drive: it awaits commissioning in the next watch, but no turn before the star is left to burn: the approach always coasts.";
    }

    return "The crew repaired the drive: once commissioned in the next watch, it can cruise or push.";
  }

  if (refit.gained > 0) {
    return `The drive's repair is ${share(refit.progress / refit.work)} done.`;
  }

  if (capacity > 0) {
    return "The drive's repair waited: the crew spent the years on other work.";
  }

  return `The drive's repair stalled: ${stall}.`;
}

// A share of a job done, in words where it is a plain fraction.
function share(fraction: number): string {
  if (fraction === 0.5) {
    return "half";
  }

  return percent(fraction);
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
// the fuel it adds to the years' burn and the places it adds to life support,
// once it is built and an engineer commissions it in the following watch.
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

  return `${changes.join(" and ")}, once built and commissioned`;
}
