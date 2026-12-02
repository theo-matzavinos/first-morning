import { createMemo, For } from "solid-js";

import {
  BAY_IDS,
  breachStatus,
  canDispatchDrone,
  canEndWatch,
  canSwitchModule,
  DECK,
  isModulePowered,
  TICKS_PER_SECOND,
  type Bay,
  type BayId,
  type Command,
  type Drone,
  type Watch,
} from "../sim";
import { SPEEDS, type Speed } from "./tick-clock";

export type Phase = "running" | "ended" | "failed";

type HudProps = {
  watch: Watch;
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

const DOORS = Object.values(DECK.doors);
const ROOMS = Object.values(DECK.rooms);

// The sidebar beside the deck: the watch's numbers, time controls, End watch,
// a button for every deck command (the keyboard path), and the crew.
export function WatchHud(props: HudProps) {
  const isPlayable = () => props.ready && props.phase === "running";
  // A watch's bays never change, but the snapshot does every tick: the list is
  // rebuilt with equal ids, so For keeps each button (and its focus).
  const switchable = createMemo(() =>
    BAY_IDS.filter((bayId) => canSwitchModule(props.watch, bayId)),
  );

  return (
    <aside class="hud" aria-label="Watch">
      <p class="hud-announcement" role="status" aria-live="polite" aria-atomic="true">
        {announcement(props.watch, props.phase)}
      </p>

      <h1 class="hud-title">First Morning</h1>
      <p class="hud-line">
        Watch {clock(props.watch.tick)} · Seed {props.watch.seed}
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

      <p class="hud-line">
        Crew {livingCrew(props.watch)} / {props.watch.crew.length}
      </p>
      <p class="hud-line">
        Breach <strong>{breachLine(props.watch)}</strong>
      </p>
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
        disabled={!isPlayable() || !canEndWatch(props.watch)}
        onClick={() => props.onEndWatch()}
      >
        End watch
      </button>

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
        {ROOMS.map((room) => (
          <button
            type="button"
            aria-pressed={pressed(props.watch.rooms[room.id].powered)}
            aria-labelledby={`power-${room.id}`}
            aria-describedby={`power-${room.id}-state`}
            disabled={!isPlayable()}
            onClick={() => props.onCommand({ type: "toggleRoomPower", roomId: room.id })}
          >
            <span id={`power-${room.id}`}>{title(room.id)} power</span>
            <span id={`power-${room.id}-state`}>
              {switchState(props.watch.rooms[room.id].powered)}
            </span>
          </button>
        ))}
        <button
          type="button"
          disabled={!isPlayable() || !canDispatchDrone(props.watch)}
          onClick={() => props.onCommand({ type: "dispatchDrone" })}
        >
          Dispatch drone
        </button>
      </div>

      <h2 class="hud-heading">Bays</h2>
      <ul class="hud-bays">
        {BAY_IDS.map((bayId) => (
          <li>
            {bayName(bayId)} · {bayLine(props.watch.bays[bayId])}
          </li>
        ))}
      </ul>

      <h2 class="hud-heading">Crew</h2>
      <ul class="hud-crew">
        <For each={props.watch.crew} keyed={(member) => member.id}>
          {(member) => (
            <li class={{ "is-dead": !member().alive }}>
              {member().name} · {member().skill?.kind ?? "no trade"} · {member().roomId} ·{" "}
              {activityLine(member().alive, member().activity)}
            </li>
          )}
        </For>
      </ul>
    </aside>
  );
}

function pressed(isPressed: boolean): "true" | "false" {
  if (isPressed) {
    return "true";
  }

  return "false";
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

function breachLine(watch: Watch): string {
  const status = breachStatus(watch);

  if (status === "pending") {
    return "not yet";
  }

  return `${title(watch.breach.roomId)} · ${status}`;
}

function droneLine(drone: Drone): string {
  if (drone.phase === "docked") {
    return "docked";
  }

  return `${drone.phase} ${Math.ceil(drone.ticksLeft / TICKS_PER_SECOND)}s`;
}

function doorState(isOpen: boolean): string {
  if (isOpen) {
    return "Open";
  }

  return "Closed";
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

function activityLine(isAlive: boolean, activity: string): string {
  if (isAlive) {
    return activity;
  }

  return "dead";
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
function announcement(watch: Watch, phase: Phase): string {
  const final = finalLine(watch, phase);

  if (final !== "") {
    return final;
  }

  const status = breachStatus(watch);
  const room = watch.breach.roomId;

  if (status === "venting") {
    return `Hull breach in the ${room}`;
  }

  if (status === "sealed") {
    return `The ${room} breach is sealed`;
  }

  if (status === "patched") {
    return `The ${room} breach is patched`;
  }

  return "";
}
