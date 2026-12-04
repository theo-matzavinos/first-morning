import { render } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import "../app/theme.css";
import {
  afterTheRay,
  breachStatus,
  breachTask,
  canDispatchDrone,
  canEndWatch,
  canSendCrew,
  COAST_DISTANCE,
  createShip,
  GENE_POOL_MAX,
  ROOM_IDS,
  STARTING_EMBRYOS,
  TICKS_PER_SECOND,
  decelerationCheck,
  doorsOf,
  endWatch,
  isIncident,
  isRoomShorted,
  issue,
  startWatch,
  step,
  type Arrival,
  type CrewId,
  type Failure,
  type Ship,
  type Watch,
} from "../sim";
import { isBreathable } from "../sim/air";
import { toSeed } from "../sim/rng";
import { GenerationTurn, openingArchive, type Archive } from ".";

// Dev-only page: plays real watches headlessly to their end and mounts a
// generation turn between them, turn after turn, until the turn that reaches
// the star hands over to the deceleration check. ?seed=<n> picks the run.
// The first turn can be staged: ?pool=<n> sets the gene pool, ?embryos=<n> the
// bank, up to the 40 it starts with, ?awake=<n> keeps the first n crew (at least
// one, as every turn starts), ?sleepers=<n> the first n sleepers, ?earthborn=<n>
// makes the last n of them earthborn not yet integrated, as if woken a turn
// before, ?fuel=<n> the fuel, up to what the watch left, and ?approach makes it
// the turn that reaches the star. ?archive brings the archive room online,
// ?navigation brings navigation back and ?drive the drive, as repairs and
// restores on earlier turns would, so each brings what it needs in a run:
// navigation the archive room, the drive navigation and the archive room.
// Seed 14's first turn has three failing pods and a target in range.

type Turn = { number: number; ship: Ship; archive: Archive; seed: number };

const params = new URLSearchParams(location.search);
const runSeed = toSeed(Number(params.get("seed") ?? "1"));

// The first turn's ship with any staged values in place of the watch's.
function staged(ship: Ship): Ship {
  let distance = ship.distance;

  if (params.has("approach")) {
    distance = COAST_DISTANCE;
  }

  let { roomCondition, systems } = ship;

  const hasDrive = params.has("drive");
  const hasNavigation = hasDrive || params.has("navigation");

  if (hasNavigation || params.has("archive")) {
    roomCondition = { ...roomCondition, archive: { status: "online" } };
  }

  if (hasNavigation) {
    systems = { ...systems, navigation: { status: "working" } };
  }

  if (hasDrive) {
    systems = { ...systems, drive: { status: "working" } };
  }

  const fuel = countParam("fuel", ship.resources.fuel, 0, Math.floor(ship.resources.fuel));
  const crew = ship.crew.slice(0, countParam("awake", ship.crew.length, 1, ship.crew.length));
  const earthborn = countParam("earthborn", 0, 0, crew.length);
  const firstEarthborn = crew.length - earthborn;

  return {
    ...ship,
    roomCondition,
    systems,
    resources: { ...ship.resources, fuel },
    crew: crew.map((person, index) => {
      if (index < firstEarthborn) {
        return person;
      }

      return { ...person, origin: "earthborn", integrated: false };
    }),
    cryo: {
      sleepers: ship.cryo.sleepers.slice(
        0,
        countParam("sleepers", ship.cryo.sleepers.length, 0, ship.cryo.sleepers.length),
      ),
      embryos: countParam("embryos", ship.cryo.embryos, 0, STARTING_EMBRYOS),
    },
    genePool: countParam("pool", ship.genePool, 0, GENE_POOL_MAX),
    distance,
  };
}

// A staged whole number from `min` to `max`; anything else (missing, blank, not
// a whole number, out of range) keeps the watch's value, so a bad fixture can't
// stage a state play can't reach.
function countParam(name: string, fallback: number, min: number, max: number): number {
  const text = params.get(name)?.trim() ?? "";

  if (text === "") {
    return fallback;
  }

  const value = Number(text);
  const isInRange = Number.isInteger(value) && value >= min && value <= max;

  if (!isInRange) {
    return fallback;
  }

  return value;
}

// Each use gets its own stream, so a ship's rolls never replay as a turn's.
function seedFor(turnNumber: number, offset: number): number {
  return toSeed(runSeed + 1000 * turnNumber + offset);
}

// A watch's incidents all close within a few minutes; past this the preview
// gives up rather than spin.
const MAX_WATCH_TICKS = 10_000;

// Plays the watch like a player who answers every incident as it opens
// (answerIncidents) and ends the watch once End watch allows; stops at a
// failure instead. An expedition watch sends nobody out.
function playWatch(ship: Ship, seed: number): Ship | Failure {
  let watch = startWatch(ship, seed);

  for (let count = 0; ; count += 1) {
    if (watch.failure !== null) {
      return watch.failure;
    }

    if (canEndWatch(watch)) {
      return endWatch(watch);
    }

    if (count === MAX_WATCH_TICKS) {
      throw new Error(`the preview's watch didn't end in ${MAX_WATCH_TICKS} ticks`);
    }

    watch = step(answerIncidents(watch));
  }
}

// In task order, each open incident in a breathable room that nobody is on
// gets every free member its kind accepts; one without air is left to run out.
// A shorted room is sealed once it is empty. The tests' respondToIncidents
// (src/sim/testing.ts) plays the same way.
function answerIncidents(watch: Watch): Watch {
  let current = watch;

  // A breach (breach.ts) gets a drone as it opens, and its doors are closed
  // once nobody alive is inside, or 15 s after it opened even if someone is.
  const breach = current.breach;

  if (canDispatchDrone(current)) {
    current = issue(current, { type: "dispatchDrone" });
  }

  if (breach !== null && breachStatus(current) === "venting") {
    const isOccupied = current.crew.some(
      (member) => member.alive && member.roomId === breach.roomId,
    );
    const sinceOpening = current.tick - breachTask(current).opensAt;

    if (!isOccupied || sinceOpening >= SEAL_ANYWAY_TICKS) {
      for (const door of doorsOf(breach.roomId)) {
        if (current.doors[door.id].open) {
          current = issue(current, { type: "toggleDoor", doorId: door.id });
        }
      }
    }
  }

  for (const task of current.tasks) {
    const isUnattended = !current.crew.some((member) => member.task === task.id);

    if (task.state !== "open" || !isIncident(task) || !isUnattended) {
      continue;
    }

    if (!isBreathable(current, task.roomId)) {
      continue;
    }

    const crewIds: CrewId[] = [];

    for (const member of current.crew) {
      if (member.task === null && canSendCrew(current, task.id, [member.id])) {
        crewIds.push(member.id);
      }
    }

    if (crewIds.length > 0) {
      current = issue(current, { type: "sendCrew", taskId: task.id, crewIds });
    }
  }

  // A shorted room (fault.ts) vents for the rest of the watch: once nobody
  // alive is inside, close its doors so the deck keeps its air.
  for (const roomId of ROOM_IDS) {
    const isOccupied = current.crew.some((member) => member.alive && member.roomId === roomId);

    if (!isRoomShorted(current, roomId) || isOccupied) {
      continue;
    }

    for (const door of doorsOf(roomId)) {
      if (current.doors[door.id].open) {
        current = issue(current, { type: "toggleDoor", doorId: door.id });
      }
    }
  }

  return current;
}

const SEAL_ANYWAY_TICKS = 15 * TICKS_PER_SECOND;

function Preview() {
  const [turn, setTurn] = createSignal<Turn | null>(null);
  const [failure, setFailure] = createSignal<Failure | null>(null);
  const [ending, setEnding] = createSignal<Arrival | null>(null);
  let failureMessage: HTMLParagraphElement | undefined;
  let endingMessage: HTMLParagraphElement | undefined;

  // After the turn that reaches the star no watch follows: the app shows the
  // epilogue; the preview only names the check's result.
  function continueFrom(current: Turn, ship: Ship, archive: Archive): void {
    const hasArrived = ship.distance === 0;

    if (hasArrived) {
      setTurn(null);
      setEnding(decelerationCheck(ship));
      onSettled(() => {
        endingMessage?.focus();
      });

      return;
    }

    begin(current.number + 1, ship, archive);
  }

  function begin(number: number, ship: Ship, archive: Archive): void {
    const ended = playWatch(ship, seedFor(number, 1));

    if (typeof ended === "string") {
      setTurn(null);
      setFailure(ended);
      onSettled(() => {
        failureMessage?.focus();
      });

      return;
    }

    let next = ended;

    if (number === 1) {
      next = staged(ended);
    }

    setTurn({ number, ship: next, archive, seed: seedFor(number, 2) });
  }

  onSettled(() => {
    const opening = afterTheRay(createShip(runSeed), runSeed);

    begin(1, opening, openingArchive(opening));
  });

  return (
    <main class="app">
      <p class="preview-bar">
        Preview · seed {runSeed}
        <Show when={turn()}>{(current) => <> · turn {current().number}</>}</Show>
      </p>
      <Show when={failure()}>
        {(reason) => (
          <p class="preview-failure" tabindex="-1" ref={(element) => (failureMessage = element)}>
            The next watch failed: {reason()}
          </p>
        )}
      </Show>
      <Show when={ending()}>
        {(result) => (
          <p class="preview-failure" tabindex="-1" ref={(element) => (endingMessage = element)}>
            The voyage is over: {arrivalPhrase(result())}.
          </p>
        )}
      </Show>
      <Show when={turn()} keyed>
        {(current) => (
          <GenerationTurn
            ship={current.ship}
            archive={current.archive}
            seed={current.seed}
            number={current.number}
            onContinue={(next) => continueFrom(current, next.ship, next.archive)}
          />
        )}
      </Show>
    </main>
  );
}

const root = document.getElementById("root");

if (root === null) {
  throw new Error("preview.html has no #root element");
}

render(() => <Preview />, root);

function arrivalPhrase(arrival: Arrival): string {
  if (arrival.ending === "overshot") {
    return "the ship overshot the star";
  }

  return `a ${arrival.grade} landing, ×${arrival.multiplier}`;
}
