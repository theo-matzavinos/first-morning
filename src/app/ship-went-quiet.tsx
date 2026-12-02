import { onSettled } from "solid-js";

import type { Failure } from "../sim";
import "./ship-went-quiet.css";

type ShipWentQuietProps = {
  failure: Failure;
  // The watch that failed.
  watchNumber: number;
  runSeed: number;
  onRestart: () => void;
};

const REASONS: Record<Failure, (watchNumber: number) => string> = {
  "air-out": (watchNumber) => `The air reserve ran dry in watch ${watchNumber}.`,
  "crew-dead": (watchNumber) => `No one aboard was left alive in watch ${watchNumber}.`,
};

// The end of a run. It takes focus from the watch that failed, so its heading
// carries the reason as its description.
export function ShipWentQuiet(props: ShipWentQuietProps) {
  let heading: HTMLHeadingElement | undefined;

  onSettled(() => {
    heading?.focus();
  });

  return (
    <section class="ship-went-quiet" aria-labelledby="quiet-heading">
      <div class="quiet-content">
        <h1
          id="quiet-heading"
          class="quiet-heading"
          tabindex="-1"
          aria-describedby="quiet-reason"
          ref={(element) => (heading = element)}
        >
          The ship went quiet.
        </h1>
        <p id="quiet-reason" class="quiet-reason">
          {REASONS[props.failure](props.watchNumber)}
        </p>
        <p class="quiet-seed">Run seed {props.runSeed}</p>
        <button type="button" class="quiet-restart" onClick={() => props.onRestart()}>
          Restart
        </button>
      </div>
    </section>
  );
}
