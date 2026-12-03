import { FULL_ARCHIVE, type Archive } from "../generation/archive";
import { createShip, type Failure, type Ship } from "../sim";
import { toSeed } from "../sim/rng";

// The run's flow: a watch, then a generation turn, then the next watch, until
// a turn covers the last of the distance to the star, then the epilogue; a
// failed watch ends it early, quiet. Pure, so the app holds one Screen and
// every transition builds the next one from the screen it leaves.

export type WatchScreen = {
  kind: "watch";
  runSeed: number;
  // The watch number; turn n follows watch n.
  number: number;
  ship: Ship;
  archive: Archive;
  seed: number;
};

export type TurnScreen = {
  kind: "turn";
  runSeed: number;
  number: number;
  // The Ship endWatch returned.
  ship: Ship;
  archive: Archive;
  seed: number;
};

export type QuietScreen = {
  kind: "quiet";
  runSeed: number;
  // The watch that failed.
  number: number;
  failure: Failure;
};

// After the turn that reaches the star: the deceleration check and the
// epilogue it leads to.
export type EpilogueScreen = {
  kind: "epilogue";
  runSeed: number;
  // The number of the turn that reached the star: the voyage took 20 × turns years.
  turns: number;
  // What the last turn's passGeneration returned.
  ship: Ship;
  archive: Archive;
};

export type Screen = WatchScreen | TurnScreen | QuietScreen | EpilogueScreen;

// Each use gets its own stream, as in src/generation/preview.tsx: the ship takes
// the run seed itself, watch n and turn n offsets 1 and 2 past 1000 n. With
// gcd(1000, 2^32) = 8 the three kinds never share a seed, and one kind repeats
// only after 2^29 watches.
const WATCH_OFFSET = 1;
const TURN_OFFSET = 2;

function seedFor(runSeed: number, number: number, offset: number): number {
  return toSeed(runSeed + 1000 * number + offset);
}

export function watchSeed(runSeed: number, number: number): number {
  return seedFor(runSeed, number, WATCH_OFFSET);
}

export function turnSeed(runSeed: number, number: number): number {
  return seedFor(runSeed, number, TURN_OFFSET);
}

// The run seed from `?seed=`: its leading decimal integer, wrapped to 32 bits;
// null when there is none.
export function parseRunSeed(search: string): number | null {
  const requested = Number.parseInt(new URLSearchParams(search).get("seed") ?? "", 10);

  if (!Number.isInteger(requested)) {
    return null;
  }

  return toSeed(requested);
}

// The feedstock a run starts with from `?feedstock=`: a whole nonnegative
// number written in digits only, else 0. A dev lever to try refits without
// playing an expedition first; the app reads it only under `pnpm dev`.
export function parseFeedstock(search: string): number {
  const requested = new URLSearchParams(search).get("feedstock") ?? "";
  const feedstock = Number(requested);
  const isDigits = /^\d+$/.test(requested);

  if (!isDigits || !Number.isSafeInteger(feedstock)) {
    return 0;
  }

  return feedstock;
}

// `feedstock` replaces the ship's starting feedstock (0).
export function startRun(
  seed: number,
  { feedstock = 0 }: { feedstock?: number } = {},
): WatchScreen {
  const runSeed = toSeed(seed);
  const ship = createShip(runSeed);

  return {
    kind: "watch",
    runSeed,
    number: 1,
    ship: { ...ship, resources: { ...ship.resources, feedstock } },
    archive: FULL_ARCHIVE,
    seed: watchSeed(runSeed, 1),
  };
}

export function afterWatch(watch: WatchScreen, ship: Ship): TurnScreen {
  return {
    kind: "turn",
    runSeed: watch.runSeed,
    number: watch.number,
    ship,
    archive: watch.archive,
    seed: turnSeed(watch.runSeed, watch.number),
  };
}

// The next watch, or once the turn has covered the last of the distance the
// epilogue, whatever the turn's number.
export function afterTurn(
  turn: TurnScreen,
  next: { ship: Ship; archive: Archive },
): WatchScreen | EpilogueScreen {
  const hasArrived = next.ship.distance === 0;

  if (hasArrived) {
    return {
      kind: "epilogue",
      runSeed: turn.runSeed,
      turns: turn.number,
      ship: next.ship,
      archive: next.archive,
    };
  }

  const number = turn.number + 1;

  return {
    kind: "watch",
    runSeed: turn.runSeed,
    number,
    ship: next.ship,
    archive: next.archive,
    seed: watchSeed(turn.runSeed, number),
  };
}

export function afterFail(watch: WatchScreen, failure: Failure): QuietScreen {
  return { kind: "quiet", runSeed: watch.runSeed, number: watch.number, failure };
}
