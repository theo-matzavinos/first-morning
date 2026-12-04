import { createSignal, Show } from "solid-js";

import { GenerationTurn } from "../generation";
import { WatchView } from "../watch/watch-view";
import {
  afterFail,
  afterTheRayScreen,
  afterTurn,
  afterWatch,
  parseDrill,
  parseFeedstock,
  parseRunSeed,
  startRun,
  type Screen,
} from "./flow";
import { Epilogue } from "./epilogue";
import { ShipWentQuiet } from "./ship-went-quiet";
import { TheRay } from "./the-ray";

// The run: the ray's opening, then watch, generation turn, next watch, until a turn reaches the star,
// then the epilogue; or until the ship goes quiet. `?seed=<integer>` replays a
// run's start; otherwise, and on every Restart or New run, the run seed is
// random. Under `pnpm dev`, `?feedstock=<n>` starts every run,
// Restart and New run included, with that much feedstock, and `?drill` adds a
// test drill to every watch.
export function App() {
  const start = { feedstock: devFeedstock() };
  const drill = devDrill();
  const [screen, setScreen] = createSignal<Screen>(
    startRun(parseRunSeed(location.search) ?? randomSeed(), start),
  );

  const ray = () => only(screen(), "ray");
  const watch = () => only(screen(), "watch");
  const turn = () => only(screen(), "turn");
  const quiet = () => only(screen(), "quiet");
  const epilogue = () => only(screen(), "epilogue");

  // Each handler builds the next screen from the one it was mounted with, never
  // from screen(), so it can't read a value Solid hasn't committed yet.
  return (
    <main class="app">
      <Show when={ray()} keyed>
        {(current) => (
          <TheRay ship={current.ship} onBegin={() => setScreen(afterTheRayScreen(current))} />
        )}
      </Show>
      <Show when={watch()} keyed>
        {(current) => (
          <WatchView
            ship={current.ship}
            seed={current.seed}
            number={current.number}
            drill={drill}
            onEnd={(ship) => setScreen(afterWatch(current, ship))}
            onFail={(failure) => setScreen(afterFail(current, failure))}
          />
        )}
      </Show>
      <Show when={turn()} keyed>
        {(current) => (
          <GenerationTurn
            ship={current.ship}
            archive={current.archive}
            seed={current.seed}
            number={current.number}
            onContinue={(next) => setScreen(afterTurn(current, next))}
          />
        )}
      </Show>
      <Show when={quiet()} keyed>
        {(current) => (
          <ShipWentQuiet
            failure={current.failure}
            watchNumber={current.number}
            runSeed={current.runSeed}
            onRestart={() => setScreen(startRun(randomSeed(), start))}
          />
        )}
      </Show>
      <Show when={epilogue()} keyed>
        {(current) => (
          <Epilogue
            ship={current.ship}
            archive={current.archive}
            turns={current.turns}
            runSeed={current.runSeed}
            onNewRun={() => setScreen(startRun(randomSeed(), start))}
          />
        )}
      </Show>
    </main>
  );
}

// The current screen if it is of `kind`. Every transition builds a new object,
// so a keyed Show mounts a fresh view per watch and per turn.
function only<Kind extends Screen["kind"]>(
  screen: Screen,
  kind: Kind,
): Extract<Screen, { kind: Kind }> | null {
  if (screen.kind !== kind) {
    return null;
  }

  return screen as Extract<Screen, { kind: Kind }>;
}

// Only the dev server, whatever its NODE_ENV: it gives every module a hot
// context, and a build sets import.meta.hot to undefined in every mode, so
// NODE_ENV=development or --mode development can't ship the lever.
// Undefined leaves the ray's salvage.
function devFeedstock(): number | undefined {
  if (import.meta.hot === undefined) {
    return undefined;
  }

  return parseFeedstock(location.search);
}

// Under the dev server only, like devFeedstock.
function devDrill(): boolean {
  if (import.meta.hot === undefined) {
    return false;
  }

  return parseDrill(location.search);
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}
