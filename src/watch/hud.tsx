import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import {
  BAY_IDS,
  BRAKING_RESERVE,
  breachStatus,
  breachTask,
  canDispatchDrone,
  canEndWatch,
  canSwitchModule,
  canToggleRoomPower,
  DECK,
  formatAlarmedPods,
  formatCryoBank,
  formatDamagedPods,
  formatDistance,
  isModulePowered,
  isOutside,
  isRoomShorted,
  isRoomTripped,
  isWorking,
  REPAIR_WORK,
  TASK_KINDS,
  TICKS_PER_SECOND,
  turnsToStar,
  type Bay,
  type BayId,
  type Command,
  type CrewId,
  type CrewMember,
  type Drone,
  type RoomId,
  type Watch,
} from "../sim";
import { EvaPanel, expeditionAnnouncement, hitsAnnounced, isTeamFull } from "./eva-panel";
import { TaskPanel, taskClock } from "./task-panel";
import { SPEEDS, type Speed } from "./tick-clock";

export type Phase = "running" | "ended" | "failed";

type HudProps = {
  watch: Watch;
  // The watch's place in the voyage, from 1.
  number: number;
  phase: Phase;
  // False until the deck is drawn, and for good if the renderer failed.
  ready: boolean;
  paused: boolean;
  speed: Speed;
  onCommand: (command: Command) => void;
  onPauseToggle: () => void;
  onSpeed: (speed: Speed) => void;
  onEndWatch: () => void;
};

// The bar's full scale: a fresh ship's tank. Nothing refuels, so fuel never
// passes it.
const FUEL_BAR_MAX = 10_000;

const DOORS = Object.values(DECK.doors);
const ROOMS = Object.values(DECK.rooms);

// The sidebar beside the deck: the watch's numbers, time controls, End watch,
// a button for every deck command (the keyboard path), and the crew. An
// expedition watch shows its target and EVA team where another watch shows
// its breach line.
export function WatchHud(props: HudProps) {
  let titleHeading: HTMLHeadingElement | undefined;
  let endButton: HTMLButtonElement | undefined;
  const isPlayable = () => props.ready && props.phase === "running";

  // The screen before (the ray's opening, a turn) unmounts with the button
  // that was focused; the watch heading takes focus while the deck loads.
  onSettled(() => {
    titleHeading?.focus();
  });

  // Who the player has picked for the EVA team, in pick order: UI state until
  // Launch sends it.
  const [picks, setPicks] = createSignal<readonly CrewId[]>([]);
  const canPick = (member: CrewMember) => {
    const expedition = props.watch.expedition;

    return expedition !== null && !expedition.launched && member.alive && member.eva === null;
  };

  function togglePick(crewId: CrewId): void {
    setPicks((current) => {
      if (current.includes(crewId)) {
        return current.filter((other) => other !== crewId);
      }

      if (isTeamFull(props.watch, current)) {
        return current;
      }

      return [...current, crewId];
    });
  }

  // An aria-disabled button still fires; only a switch that flips is sent.
  function toggleRoomPower(roomId: RoomId): void {
    if (canToggleRoomPower(props.watch, roomId)) {
      props.onCommand({ type: "toggleRoomPower", roomId });
    }
  }

  // The hits the live region had shown before the sortie ended. Updating it
  // is idempotent per snapshot, so a re-run of the memo gives the same line.
  let hitsShown = 0;
  const liveLine = createMemo(() => {
    const watch = props.watch;

    if (watch.expedition !== null) {
      hitsShown = hitsAnnounced(hitsShown, watch, watch.expedition);
    }

    return announcement(watch, props.phase, hitsShown);
  });

  // A watch's bays never change, but the snapshot does every tick: the list is
  // rebuilt with equal ids, so For keeps each button (and its focus).
  const switchable = createMemo(() =>
    BAY_IDS.filter((bayId) => canSwitchModule(props.watch, bayId)),
  );

  // The crew list, with a Pick toggle on each member who can go on EVA.
  function crewList() {
    return (
      <>
        <h2 class="hud-heading">Crew</h2>
        <ul class="hud-crew">
          <For each={props.watch.crew} keyed={(member) => member.id}>
            {(member) => (
              <li class={{ "is-dead": !member().alive }}>
                <span>
                  {member().name} · {member().skill?.kind ?? "no trade"} · {placeLine(member())} ·{" "}
                  {activityLine(props.watch, member())}
                </span>
                {/* The label stays "Pick", so its name matches what is shown;
                      aria-pressed and the "Picked" text carry the state. */}
                <Show when={canPick(member())}>
                  <span class="hud-pick">
                    <Show when={picks().includes(member().id)}>Picked</Show>
                    <button
                      type="button"
                      aria-pressed={pressed(picks().includes(member().id))}
                      aria-label={`Pick ${member().name} for the EVA team`}
                      disabled={
                        !isPlayable() ||
                        (!picks().includes(member().id) && isTeamFull(props.watch, picks()))
                      }
                      onClick={() => togglePick(member().id)}
                    >
                      Pick
                    </button>
                  </span>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </>
    );
  }

  return (
    <aside class="hud" aria-label="Watch">
      <p class="hud-announcement" role="status" aria-live="polite" aria-atomic="true">
        {liveLine()}
      </p>

      <h1 class="hud-title" tabindex="-1" ref={(element) => (titleHeading = element)}>
        First Morning
      </h1>
      <p class="hud-line">
        Watch {props.number} · {voyageLine(props.watch)} · {clock(props.watch.tick)} · Seed{" "}
        {props.watch.seed}
      </p>

      <dl class="hud-resources">
        <div>
          <dt>Fuel</dt>
          <dd>{Math.floor(props.watch.resources.fuel)}</dd>
        </div>
        <div>
          <dt>Food</dt>
          <dd>{Math.floor(props.watch.resources.food)}</dd>
        </div>
        <div>
          <dt>Water</dt>
          <dd>{Math.floor(props.watch.resources.water)}</dd>
        </div>
        <div>
          <dt>Air reserve</dt>
          <dd>{Math.floor(props.watch.resources.airReserve)}</dd>
        </div>
      </dl>
      {/* The bar is a picture of the line below it, so only the line is read. */}
      <div
        class={{ "hud-fuel-bar": true, "is-short": isShort(props.watch.resources.fuel) }}
        aria-hidden="true"
      >
        <div class="hud-fuel-fill" style={{ width: `${barShare(props.watch.resources.fuel)}%` }} />
        <div class="hud-fuel-reserve" style={{ left: `${barShare(BRAKING_RESERVE)}%` }} />
      </div>
      <p class={{ "hud-line": true, "is-short": isShort(props.watch.resources.fuel) }}>
        {reserveLine(props.watch.resources.fuel)}
      </p>

      <p class="hud-line">
        Crew {livingCrew(props.watch)} / {props.watch.crew.length}
      </p>
      <p class="hud-line">
        Cryo {formatCryoBank(props.watch.cryo)}
        <Show when={formatDamagedPods(props.watch.cryo)}>{(damaged) => <> · {damaged()}</>}</Show>
        <Show when={formatAlarmedPods(props.watch.cryo)}>{(alarmed) => <> · {alarmed()}</>}</Show>
      </p>
      <Show when={props.watch.breach !== null}>
        <p class="hud-line">
          Breach <strong>{breachLine(props.watch)}</strong>
        </p>
      </Show>
      <p class="hud-line">
        Drones <strong>{props.watch.drones.map(droneLine).join(" · ")}</strong>
      </p>
      <p class="hud-final">{finalLine(props.watch, props.phase)}</p>

      <div class="hud-time">
        <button
          type="button"
          aria-pressed={pressed(props.paused)}
          disabled={!isPlayable()}
          onClick={() => props.onPauseToggle()}
        >
          Pause
        </button>
        {SPEEDS.map((speed) => (
          <button
            type="button"
            aria-pressed={pressed(props.speed === speed)}
            disabled={!isPlayable()}
            onClick={() => props.onSpeed(speed)}
          >
            {speed}x
          </button>
        ))}
      </div>
      <button
        type="button"
        class="hud-end"
        ref={(element) => (endButton = element)}
        disabled={!isPlayable() || !canEndWatch(props.watch)}
        onClick={() => props.onEndWatch()}
      >
        End watch
      </button>

      {/* Focus that was in a task the watch just closed goes to End watch once
          it can be pressed, else back to the watch heading. */}
      <TaskPanel
        watch={props.watch}
        playable={isPlayable()}
        onCommand={props.onCommand}
        onFocusLost={() => {
          if (endButton !== undefined && !endButton.disabled) {
            endButton.focus();
          } else {
            titleHeading?.focus();
          }
        }}
      />

      {/* An expedition watch puts the sortie and the crew to pick from first, so
          they show without scrolling past the ship's controls. */}
      <Show when={props.watch.expedition}>
        {(expedition) => (
          <>
            <EvaPanel
              watch={props.watch}
              expedition={expedition()}
              playable={isPlayable()}
              picks={picks()}
              onCommand={props.onCommand}
            />
            {crewList()}
          </>
        )}
      </Show>

      {/* Each toggle keeps one name; its state is the description and aria-pressed. */}
      <h2 class="hud-heading">Ship</h2>
      <div class="hud-ship">
        {DOORS.map((door) => (
          <button
            type="button"
            aria-pressed={pressed(!props.watch.doors[door.id].open)}
            aria-labelledby={`door-${door.id}`}
            aria-describedby={`door-${door.id}-state`}
            disabled={!isPlayable()}
            onClick={() => props.onCommand({ type: "toggleDoor", doorId: door.id })}
          >
            <span id={`door-${door.id}`}>
              {title(door.rooms[0])}–{title(door.rooms[1])} door
            </span>
            <span id={`door-${door.id}-state`}>{doorState(props.watch.doors[door.id].open)}</span>
          </button>
        ))}
        <For each={switchable()}>
          {(bayId) => (
            <button
              type="button"
              aria-pressed={pressed(props.watch.modulePower[bayId])}
              aria-labelledby={`module-${bayId}`}
              aria-describedby={`module-${bayId}-state`}
              disabled={!isPlayable()}
              onClick={() => props.onCommand({ type: "toggleModulePower", bayId })}
            >
              <span id={`module-${bayId}`}>
                {bayName(bayId)} {moduleName(props.watch.bays[bayId])} power
              </span>
              <span id={`module-${bayId}-state`}>{moduleState(props.watch, bayId)}</span>
            </button>
          )}
        </For>
        {ROOMS.map((room) => {
          // Out of order or tripped by a fault: still a tab stop
          // (aria-disabled, not disabled) so a keyboard user hears why it won't
          // switch; issue refuses it anyway.
          const canToggle = () => canToggleRoomPower(props.watch, room.id);

          return (
            <button
              type="button"
              aria-pressed={roomPressed(canToggle(), props.watch.rooms[room.id].powered)}
              aria-labelledby={`power-${room.id}`}
              aria-describedby={`power-${room.id}-state`}
              aria-disabled={ariaDisabled(!canToggle())}
              disabled={!isPlayable()}
              onClick={() => toggleRoomPower(room.id)}
            >
              <span id={`power-${room.id}`}>{title(room.id)} power</span>
              <span id={`power-${room.id}-state`}>{roomSwitchState(props.watch, room.id)}</span>
            </button>
          );
        })}
        <Show when={props.watch.breach !== null}>
          <button
            type="button"
            disabled={!isPlayable() || !canDispatchDrone(props.watch)}
            onClick={() => props.onCommand({ type: "dispatchDrone" })}
          >
            Dispatch drone
          </button>
        </Show>
      </div>

      <h2 class="hud-heading">Bays</h2>
      <ul class="hud-bays">
        {BAY_IDS.map((bayId) => (
          <li>
            {bayName(bayId)} · {bayLine(props.watch.bays[bayId])}
          </li>
        ))}
      </ul>

      <Show when={props.watch.expedition === null}>{crewList()}</Show>
    </aside>
  );
}

// The fuel against the braking reserve, from the raw comparison: a shortfall
// under one unit still reads as short.
export function reserveLine(fuel: number): string {
  const spare = fuel - BRAKING_RESERVE;
  const reserve = `Braking reserve ${BRAKING_RESERVE}`;

  if (spare === 0) {
    return `${reserve} · reserve met`;
  }

  if (spare > 0) {
    return `${reserve} · ${wholeOrUnderOne(spare)} to spare`;
  }

  return `${reserve} · ${shortfall(-spare)} short`;
}

function isShort(fuel: number): boolean {
  return fuel < BRAKING_RESERVE;
}

function barShare(fuel: number): number {
  return Math.min(100, (fuel / FUEL_BAR_MAX) * 100);
}

// Whole units; a sliver above zero isn't shown as none.
function wholeOrUnderOne(amount: number): string {
  if (amount < 1) {
    return "under 1";
  }

  return String(Math.floor(amount));
}

// Rounded up against the floored fuel above it, so the two add up to the
// reserve; a sliver is "under 1".
function shortfall(amount: number): string {
  if (amount < 1) {
    return "under 1";
  }

  return String(Math.ceil(amount));
}

function pressed(isPressed: boolean): "true" | "false" {
  if (isPressed) {
    return "true";
  }

  return "false";
}

// How far the star is and how many generation turns of coasting that is, or
// that the distance is unknown while navigation is damaged (docs/adr/0010).
export function voyageLine(watch: Pick<Watch, "distance" | "systems">): string {
  if (!isWorking(watch.systems.navigation)) {
    return "distance unknown";
  }

  const turns = turnsToStar(watch.distance);
  const distance = formatDistance(watch.distance);

  if (turns === 1) {
    return `${distance} to the star, 1 turn coasting`;
  }

  return `${distance} to the star, ${turns} turns coasting`;
}

function clock(tick: number): string {
  const seconds = Math.floor(tick / TICKS_PER_SECOND);
  const minutes = Math.floor(seconds / 60);

  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function title(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function bayName(bayId: BayId): string {
  return title(bayId.replace("-", " "));
}

function moduleName(bay: Bay): string {
  if (bay.status === "empty") {
    return "";
  }

  return bay.module.replaceAll("-", " ");
}

function bayLine(bay: Bay): string {
  if (bay.status === "empty") {
    return "empty";
  }

  if (bay.status === "refitting") {
    return `${moduleName(bay)}, ${Math.round(bay.progress * 100)}% built`;
  }

  if (bay.status === "awaiting-commission") {
    return `${moduleName(bay)}, awaits commissioning`;
  }

  return moduleName(bay);
}

function livingCrew(watch: Watch): number {
  let living = 0;

  for (const member of watch.crew) {
    if (member.alive) {
      living += 1;
    }
  }

  return living;
}

// The breach's room, whether it is lost, how it stands, its clock while open
// and who is inside while it vents or is sealed:
// "Galley · venting · 1:12 left · 2 inside", "Galley · lost · sealed",
// "Galley · patched".
export function breachLine(watch: Watch): string {
  const status = breachStatus(watch);

  if (watch.breach === null) {
    return "none";
  }

  if (status === "pending") {
    return "not yet";
  }

  const roomId = watch.breach.roomId;
  const task = breachTask(watch);
  const parts = [title(roomId)];

  if (task.state === "escalated") {
    parts.push("lost");
  }

  parts.push(status);

  if (task.state === "open" && task.clock !== null) {
    parts.push(`${taskClock(task).clock} left`);
  }

  const inside = watch.crew.filter((member) => member.alive && member.roomId === roomId).length;

  if (status !== "patched" && inside > 0) {
    parts.push(`${inside} inside`);
  }

  return parts.join(" · ");
}

function droneLine(drone: Drone): string {
  if (drone.phase === "docked" || drone.phase === "covering") {
    return drone.phase;
  }

  return `${drone.phase} ${Math.ceil(drone.ticksLeft / TICKS_PER_SECOND)}s`;
}

function doorState(isOpen: boolean): string {
  if (isOpen) {
    return "Open";
  }

  return "Closed";
}

// Only a room with a switch is a toggle; without one, its state text says why.
function roomPressed(hasSwitch: boolean, isOn: boolean): "true" | "false" | undefined {
  if (!hasSwitch) {
    return undefined;
  }

  return pressed(isOn);
}

function ariaDisabled(isDisabled: boolean): "true" | undefined {
  if (isDisabled) {
    return "true";
  }

  return undefined;
}

// An online room's switch position, or why it won't switch: out of order, or
// tripped by a fault.
export function roomSwitchState(watch: Watch, roomId: RoomId): string {
  const condition = watch.roomCondition[roomId];

  if (condition.status === "offline") {
    return "Offline · repair in a generation turn";
  }

  if (condition.status === "repairing") {
    return `Repairing · ${repairShare(condition.progress)}`;
  }

  if (isRoomShorted(watch, roomId)) {
    return "Shorted · venting";
  }

  if (isRoomTripped(watch, roomId)) {
    return "Tripped · needs an engineer";
  }

  if (condition.status === "awaiting-commission") {
    return "Awaits commissioning · send an engineer";
  }

  return switchState(watch.rooms[roomId].powered);
}

function repairShare(progress: number): string {
  const share = progress / REPAIR_WORK;

  if (share === 0) {
    return "not started";
  }

  if (share === 0.5) {
    return "half done";
  }

  return `${Math.round(share * 100)}% done`;
}

function switchState(isOn: boolean): string {
  if (isOn) {
    return "On";
  }

  return "Off";
}

// The switch's position; a switched-on module the reactor can't feed says so.
function moduleState(watch: Watch, bayId: BayId): string {
  const isOn = watch.modulePower[bayId];

  if (isOn && !isModulePowered(watch, bayId)) {
    return "On · no fuel";
  }

  return switchState(isOn);
}

function activityLine(watch: Watch, member: CrewMember): string {
  if (!member.alive) {
    return "dead";
  }

  if (member.activity === "eva") {
    return "on EVA";
  }

  if (member.activity === "tasked") {
    const task = watch.tasks.find((candidate) => candidate.id === member.task);

    if (task !== undefined) {
      return `on ${TASK_KINDS[task.kind].name}`;
    }
  }

  return member.activity;
}

// Past the airlock nobody is in a room.
function placeLine(member: CrewMember): string {
  if (isOutside(member)) {
    return "outside";
  }

  return member.roomId;
}

function finalLine(watch: Watch, phase: Phase): string {
  if (phase === "ended") {
    return "Watch ended";
  }

  if (watch.failure === "air-out") {
    return "The air ran out";
  }

  if (watch.failure === "crew-dead") {
    return "Everyone is dead";
  }

  return "";
}

// Only the crisis and the end are announced; numbers and the clock never are.
function announcement(watch: Watch, phase: Phase, hitsBeforeEnd: number): string {
  const final = finalLine(watch, phase);

  if (final !== "") {
    return final;
  }

  if (watch.expedition !== null) {
    return expeditionAnnouncement(watch, watch.expedition, hitsBeforeEnd);
  }

  return breachAnnouncement(watch);
}

// The breach's live line: as it opens, is sealed, is patched or runs out, and
// every door change after; "" before it opens and on a watch without one.
export function breachAnnouncement(watch: Watch): string {
  if (watch.breach === null) {
    return "";
  }

  const status = breachStatus(watch);
  const room = watch.breach.roomId;

  // A lost room is said with every change, since one batch of ticks can run
  // the clock out and land a patch together.
  if (breachTask(watch).state === "escalated") {
    if (status === "patched") {
      return `The ${room} breach is patched; the ${room} is lost`;
    }

    return `The ${room} breach ran out; the ${room} is lost and ${status}`;
  }

  if (status === "patched") {
    return `The ${room} breach is patched`;
  }

  if (status === "venting") {
    return `Hull breach in the ${room}`;
  }

  if (status === "sealed") {
    return `The ${room} breach is sealed`;
  }

  return "";
}
