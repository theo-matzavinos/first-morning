import { openingArchive, type Archive } from "../generation/archive";
import { afterTheRay, createShip, type Failure, type Ship } from "../sim";
import { toSeed } from "../sim/rng";

// The run's flow: the ray's opening, then a watch, then a generation turn, then
// the next watch, until a turn covers the last of the distance to the star,
// then the epilogue; a failed watch ends it early, quiet. Pure, so the app
// holds one Screen and every transition builds the next one from the screen it
// leaves.

// Before the first watch: what the ray did, read before anything ticks.
export type RayScreen = {
  kind: "ray";
  runSeed: number;
  // The ship and archive the first watch starts with.
  ship: Ship;
  archive: Archive;
};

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

export type Screen = RayScreen | WatchScreen | TurnScreen | QuietScreen | EpilogueScreen;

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
// number written in digits only (0 included), else undefined, which keeps the
// ray's salvage. A dev lever to try refits without playing an expedition
// first; the app reads it only under `pnpm dev`.
export function parseFeedstock(search: string): number | undefined {
  const requested = new URLSearchParams(search).get("feedstock") ?? "";
  const feedstock = Number(requested);
  const isDigits = /^\d+$/.test(requested);

  if (!isDigits || !Number.isSafeInteger(feedstock)) {
    return undefined;
  }

  return feedstock;
}

// Whether `?drill` is present, with or without a value: a dev lever that adds
// a test drill (docs/adr/0013) to every watch, to try tasks before real
// incident kinds exist; the app reads it only under `pnpm dev`.
export function parseDrill(search: string): boolean {
  return new URLSearchParams(search).has("drill");
}

// Every run opens after the ray (src/sim/ray.ts). `feedstock`, when given,
// replaces the salvage the ray leaves.
export function startRun(seed: number, { feedstock }: { feedstock?: number } = {}): RayScreen {
  const runSeed = toSeed(seed);
  const damaged = afterTheRay(createShip(runSeed), runSeed);
  let ship = damaged;

  if (feedstock !== undefined) {
    ship = { ...damaged, resources: { ...damaged.resources, feedstock } };
  }

  return { kind: "ray", runSeed, ship, archive: openingArchive(ship) };
}

// The first watch, on the ship the ray left.
export function afterTheRayScreen(opening: RayScreen): WatchScreen {
  return {
    kind: "watch",
    runSeed: opening.runSeed,
    number: 1,
    ship: opening.ship,
    archive: opening.archive,
    seed: watchSeed(opening.runSeed, 1),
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
