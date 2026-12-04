import { createSignal, onCleanup, onSettled, untrack } from "solid-js";
import type { Application, Ticker } from "pixi.js";

import { Stage } from "../app/stage";
import {
  canEndWatch,
  endWatch,
  issue,
  startWatch,
  type Command,
  type Failure,
  type Ship,
  type Watch,
} from "../sim";
import { createDeckScene } from "./deck-scene";
import { WatchHud, type Phase } from "./hud";
import { dueTicks, runTicks, type Speed } from "./tick-clock";
import "./watch.css";

type WatchViewProps = {
  // Read once, at mount: a new watch needs a new view. The callbacks are read
  // when they are called.
  ship: Ship;
  seed: number;
  // The watch's place in the voyage, from 1; read at mount too.
  number: number;
  // A dev lever: start the watch with a test drill (docs/adr/0013); read at
  // mount too.
  drill?: boolean;
  // End watch was pressed; `ship` is endWatch of the latest snapshot.
  onEnd: (ship: Ship) => void;
  // The watch failed. Called once, also for a ship that starts failed.
  onFail: (failure: Failure) => void;
};

// One watch, from startWatch to endWatch or failure. Each callback runs at
// most once, after the view has stopped (the sidebar shows it and, when the
// deck is up, the deck shows the last snapshot), and never after the view is
// disposed, so a caller may unmount it from inside one.
export function WatchView(props: WatchViewProps) {
  // The loop's source of truth. Solid publishes a signal write on the next
  // microtask, so every decision reads these, never the signal.
  let current: Watch = untrack(() =>
    startWatch(props.ship, props.seed, { drill: props.drill === true }),
  );
  // Mount-bound like the ship: the heading names the watch this view runs.
  const number = props.number;
  let previous = current;
  // A ship with no crew or no air starts failed.
  const startFailure = current.failure;
  let phase: Phase = "running";

  if (startFailure !== null) {
    phase = "failed";
  }

  let isReady = false;
  let isDisposed = false;
  // Draws the current pair at once, between frames; set while the deck is up.
  let drawNow: (() => void) | undefined = undefined;
  let carryMs = 0;
  let alpha = 0;

  const [snapshot, setSnapshot] = createSignal(current);
  const [shownPhase, setShownPhase] = createSignal<Phase>(phase);
  const [ready, setReady] = createSignal(false);
  const [paused, setPaused] = createSignal(false);
  const [speed, setSpeed] = createSignal<Speed>(1);

  onCleanup(() => {
    isDisposed = true;
  });

  function publish() {
    setSnapshot(current);
  }

  // Callbacks run on a microtask queued after the phase write, so Solid has
  // already updated the sidebar, a failing frame has finished, and a caller
  // that disposes the view first hears nothing.
  function report(callback: () => void) {
    queueMicrotask(() => {
      if (!isDisposed) {
        callback();
      }
    });
  }

  // Reported without waiting for the renderer.
  if (startFailure !== null) {
    onSettled(() => {
      report(() => props.onFail(startFailure));
    });
  }

  function isPlayable(): boolean {
    return isReady && phase === "running";
  }

  function onCommand(command: Command) {
    if (!isPlayable()) {
      return;
    }

    current = issue(current, command);
    publish();
  }

  function onEndWatch() {
    if (!isPlayable() || !canEndWatch(current)) {
      return;
    }

    const next = endWatch(current);

    phase = "ended";
    drawNow?.();
    setShownPhase(phase);
    publish();
    report(() => props.onEnd(next));
  }

  function onReady(app: Application) {
    const scene = createDeckScene(
      app,
      { onCommand },
      current.expedition?.target ?? null,
      current.cryo,
    );

    function frame(ticker: Ticker) {
      const isAdvancing = phase === "running" && !untrack(paused);

      if (isAdvancing) {
        const due = dueTicks(carryMs, ticker.deltaMS, untrack(speed));

        carryMs = due.carryMs;
        alpha = due.alpha;

        // Frames with no tick due only move alpha, so crew glide between ticks.
        if (due.ticks > 0) {
          const batch = runTicks(current, due.ticks);

          previous = batch.previous;
          current = batch.current;

          const failure = current.failure;

          if (failure !== null) {
            phase = "failed";
            alpha = 0;
            scene.draw(previous, current, alpha);
            setShownPhase(phase);
            publish();
            report(() => props.onFail(failure));

            return;
          }

          publish();
        }
      }

      scene.draw(previous, current, alpha);
    }

    // Renders at once rather than on the next tick, so a caller that removes
    // the view from onEnd has seen the deck's last state.
    drawNow = () => {
      scene.draw(previous, current, alpha);
      app.render();
    };
    drawNow();
    app.ticker.add(frame);
    isReady = true;
    setReady(true);

    return () => {
      drawNow = undefined;
      app.ticker.remove(frame);
      scene.destroy();
    };
  }

  return (
    <div class="watch">
      <WatchHud
        watch={snapshot()}
        number={number}
        phase={shownPhase()}
        ready={ready()}
        paused={paused()}
        speed={speed()}
        onCommand={onCommand}
        onPauseToggle={() => setPaused((isPaused) => !isPaused)}
        onSpeed={setSpeed}
        onEndWatch={onEndWatch}
      />
      <Stage onReady={onReady} />
    </div>
  );
}
