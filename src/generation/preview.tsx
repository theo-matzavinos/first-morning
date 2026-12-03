import { render } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import "../app/theme.css";
import {
  createShip,
  decelerationCheck,
  doorsOf,
  endWatch,
  issue,
  startWatch,
  step,
  type Arrival,
  type Failure,
  type Ship,
} from "../sim";
import { toSeed } from "../sim/rng";
import { FULL_ARCHIVE, GenerationTurn, type Archive } from ".";

// Dev-only page: plays real watches headlessly to a sealed end and mounts a
// generation turn between them, turn after turn, until the turn that reaches
// the star hands over to the deceleration check. ?seed=<n> picks the run.

type Turn = { number: number; ship: Ship; archive: Archive; seed: number };

const runSeed = toSeed(Number(new URLSearchParams(location.search).get("seed") ?? "1"));

// Each use gets its own stream, so a ship's rolls never replay as a turn's.
function seedFor(turnNumber: number, offset: number): number {
  return toSeed(runSeed + 1000 * turnNumber + offset);
}

// Steps until the breach starts, seals it and ends the watch, like a player
// who closes every door of the breached room; stops at a failure instead. An
// expedition watch ends at once, nobody sent out.
function playWatch(ship: Ship, seed: number): Ship | Failure {
  let watch = startWatch(ship, seed);
  const breach = watch.breach;

  if (breach === null) {
    return watch.failure ?? endWatch(watch);
  }

  while (watch.failure === null && watch.tick < breach.startTick) {
    watch = step(watch);
  }

  if (watch.failure !== null) {
    return watch.failure;
  }

  for (const door of doorsOf(breach.roomId)) {
    if (watch.doors[door.id].open) {
      watch = issue(watch, { type: "toggleDoor", doorId: door.id });
    }
  }

  return endWatch(watch);
}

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

    setTurn({ number, ship: ended, archive, seed: seedFor(number, 2) });
  }

  onSettled(() => {
    begin(1, createShip(runSeed), FULL_ARCHIVE);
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
