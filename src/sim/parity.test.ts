import { expect, test, vi } from "vitest";

import fixture from "./parity.fixture.txt?raw";
import {
  breachTask,
  canEndWatch,
  createShip,
  doorsOf,
  endWatch,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  type Command,
  type Ship,
  type Watch,
} from "./index";

// Watches with a breach must behave exactly as at W3 (docs/adr/0015). The
// fixture holds a hash of every labelled snapshot along scripted runs, each
// forcing a breach, recorded from the sim at the commit its first line names.
// Each run replays here, whole, and must hash the same. A normal run only
// reads the fixture. Before W3 the fixture was recorded at main 0944ee4 with
// the keys later slices added stripped; W3 moved the breach's draws to the
// task stream and changed how it ends, so it was regenerated.
//
// Regenerate only for an intended change to these runs, and say so in the
// commit. Generate from a clean checkout of the commit whose behaviour is the
// reference, with this file copied in, never from a tree under change:
//
//   git worktree add /tmp/parity <commit>
//   cp src/sim/parity.test.ts /tmp/parity/src/sim/ && cd /tmp/parity && pnpm install
//   touch src/sim/parity.fixture.txt
//   GENERATE_PARITY=<full commit sha> pnpm exec vitest run -u src/sim/parity.test.ts
//   cp src/sim/parity.fixture.txt <this checkout>/src/sim/
//
// The hash is cyrb53 rather than SHA-256: the project has no Node types, and
// 53 bits tells a few hundred snapshots apart. 8 seeds sampled every 100 ticks
// keep the run near 5 s; the commands and the stop are sampled too.

const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34];
const SNAPSHOT_EVERY = 100;
const MAX_TICKS = 3_000;

type Recorder = { lines: string[]; scenario: string; seed: number };

// JSON with object keys sorted, so key order never changes a hash.
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) {
      return inner;
    }

    const sorted: Record<string, unknown> = {};

    for (const key of Object.keys(inner).sort()) {
      sorted[key] = (inner as Record<string, unknown>)[key];
    }

    return sorted;
  });
}

// cyrb53: a 53-bit string hash, enough to tell snapshots apart.
function hash(text: string): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;

  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);

    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }

  first =
    Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second =
    Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);

  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(16).padStart(14, "0");
}

function record(recorder: Recorder, watch: Watch, note: string): void {
  const label = `${recorder.scenario}/${recorder.seed}/${watch.tick}/${note}`;
  const state = { watch, canEnd: canEndWatch(watch), failure: watch.failure };

  recorder.lines.push(`${label} ${hash(stableJson(state))}`);
}

function command(recorder: Recorder, watch: Watch, order: Command, note: string): Watch {
  record(recorder, watch, `before ${note}`);

  const next = issue(watch, order);

  record(recorder, next, `after ${note}`);

  return next;
}

// Steps until `until` holds, the watch fails or MAX_TICKS pass, recording a
// snapshot every SNAPSHOT_EVERY ticks and the last one.
function run(recorder: Recorder, start: Watch, until: (watch: Watch) => boolean): Watch {
  let watch = start;

  while (!until(watch) && watch.failure === null && watch.tick < MAX_TICKS) {
    watch = step(watch);

    if (watch.tick % SNAPSHOT_EVERY === 0) {
      record(recorder, watch, "tick");
    }
  }

  record(recorder, watch, "stop");

  return watch;
}

function breachStart(watch: Watch): number {
  if (watch.breach === null) {
    throw new Error("the watch has no breach");
  }

  return breachTask(watch).opensAt;
}

// Every scenario samples the watch as it starts, before any tick.
function begin(recorder: Recorder, watch: Watch): Watch {
  record(recorder, watch, "start");

  return watch;
}

function seal(recorder: Recorder, start: Watch): Watch {
  let watch = run(recorder, start, (current) => current.tick >= breachStart(current));

  if (watch.failure !== null || watch.breach === null) {
    return watch;
  }

  for (const door of doorsOf(watch.breach.roomId)) {
    if (watch.doors[door.id].open) {
      watch = command(recorder, watch, { type: "toggleDoor", doorId: door.id }, `close ${door.id}`);
    }
  }

  return watch;
}

// Every scenario that calls this reaches End watch on every seed, so a
// regeneration can't record a run cut short.
function finish(recorder: Recorder, watch: Watch): void {
  if (!canEndWatch(watch)) {
    throw new Error(
      `${recorder.scenario}/${recorder.seed}: End watch refused at tick ${watch.tick} (${watch.failure ?? "no failure"})`,
    );
  }

  recorder.lines.push(
    `${recorder.scenario}/${recorder.seed}/${watch.tick}/endWatch ${hash(stableJson(endWatch(watch)))}`,
  );
}

// A watch on a fresh ship with its breach forced.
function breached(seed: number, ship: Ship = createShip(seed)): Watch {
  return startWatch(ship, seed, { breach: true });
}

// A drone dispatched, run until it has patched and docked.
function patch(recorder: Recorder, start: Watch): Watch {
  const watch = command(recorder, start, { type: "dispatchDrone" }, "dispatch");

  return saved(
    recorder,
    run(recorder, watch, (current) => current.drones.every((drone) => drone.phase === "docked")),
  );
}

// A scenario that patches is meant to save the room: a patch landing after
// the clock ran out would still reach End watch, so regeneration checks the
// hole is patched, its incident cleared and its room still online (its
// condition, not its switch: rooms-off switches rooms off).
function saved(recorder: Recorder, watch: Watch): Watch {
  const at = `${recorder.scenario}/${recorder.seed}`;

  if (watch.breach === null || !watch.breach.patched || breachTask(watch).state !== "cleared") {
    throw new Error(`${at}: the patch didn't clear the breach in time`);
  }

  if (watch.roomCondition[watch.breach.roomId].status !== "online") {
    throw new Error(`${at}: the ${watch.breach.roomId} isn't online after its patch`);
  }

  if (!watch.drones.every((drone) => drone.phase === "docked")) {
    throw new Error(`${at}: ended before the drone docked`);
  }

  return watch;
}

const SCENARIOS: Record<string, (recorder: Recorder, seed: number) => void> = {
  // Nobody acts: the breach vents, runs out and vents on until the run fails
  // or the cap.
  venting: (recorder, seed) => {
    const watch = run(recorder, begin(recorder, breached(seed)), () => false);

    // What the scenario is for: the hole ran out unpatched and vented on until
    // the run failed or reached the cap, not a run cut short at expiry.
    if (watch.breach === null || watch.breach.patched || breachTask(watch).state !== "escalated") {
      throw new Error(`venting/${seed}: the breach didn't run out unpatched`);
    }

    if (watch.failure === null && watch.tick < MAX_TICKS) {
      throw new Error(
        `venting/${seed}: stopped at tick ${watch.tick}, before a failure or the cap`,
      );
    }
  },
  // Sealed at the breach, then a while longer, then patched and ended.
  sealed: (recorder, seed) => {
    const watch = seal(recorder, begin(recorder, breached(seed)));
    const later = run(recorder, watch, (current) => current.tick >= watch.tick + 300);

    finish(recorder, patch(recorder, later));
  },
  // A drone dispatched as the breach starts, run until it has patched and docked.
  patched: (recorder, seed) => {
    let watch = run(recorder, begin(recorder, breached(seed)), (current) => {
      return current.tick > breachStart(current);
    });

    watch = command(recorder, watch, { type: "dispatchDrone" }, "dispatch");
    watch = command(recorder, watch, { type: "dispatchDrone" }, "dispatch again");
    watch = run(recorder, watch, (current) =>
      current.drones.every((drone) => drone.phase === "docked"),
    );
    finish(recorder, saved(recorder, watch));
  },
  // Rooms switched off at the start, then sealed and patched.
  "rooms-off": (recorder, seed) => {
    let watch = begin(recorder, breached(seed));

    watch = command(recorder, watch, { type: "toggleRoomPower", roomId: "reactor" }, "reactor off");
    watch = command(recorder, watch, { type: "toggleRoomPower", roomId: "galley" }, "galley off");
    watch = seal(recorder, watch);
    finish(
      recorder,
      patch(
        recorder,
        run(recorder, watch, (current) => current.tick >= watch.tick + 200),
      ),
    );
  },
  // Sealed and left to run out, ended with the room lost, and the next watch
  // started on that ship, its own breach patched.
  lost: (recorder, seed) => {
    const sealed = seal(recorder, begin(recorder, breached(seed)));
    const first = run(recorder, sealed, canEndWatch);

    finish(recorder, first);

    // What the scenario is for, checked apart from End watch: the breach ran
    // out and its room crosses into the next watch offline.
    const handed = endWatch(first);
    const roomId = first.breach?.roomId;

    if (roomId === undefined || breachTask(first).state !== "escalated") {
      throw new Error(`lost/${seed}: the breach didn't run out before End watch`);
    }

    if (handed.roomCondition[roomId].status !== "offline") {
      throw new Error(`lost/${seed}: the ${roomId} wasn't handed back offline`);
    }

    const watch = begin(recorder, breached(seed + 7, handed));

    finish(
      recorder,
      patch(
        recorder,
        run(recorder, watch, (current) => current.tick > breachStart(current)),
      ),
    );
  },
  // Built modules, one switched off and on, then sealed and patched.
  modules: (recorder, seed) => {
    const fresh = createShip(seed);
    const ship: Ship = {
      ...fresh,
      resources: { ...fresh.resources, airReserve: 900 },
      bays: {
        "bay-1": { status: "built", module: "air-scrubber" },
        "bay-2": { status: "built", module: "hydroponics-bay" },
        "bay-3": { status: "refitting", module: "school", progress: 0.5 },
      },
    };
    let watch = run(
      recorder,
      begin(recorder, breached(seed, ship)),
      (current) => current.tick >= 150,
    );

    watch = command(recorder, watch, { type: "toggleModulePower", bayId: "bay-1" }, "scrubber off");
    watch = run(recorder, watch, (current) => current.tick >= 250);
    watch = command(recorder, watch, { type: "toggleModulePower", bayId: "bay-1" }, "scrubber on");
    watch = seal(recorder, watch);
    finish(
      recorder,
      patch(
        recorder,
        run(recorder, watch, (current) => current.tick >= watch.tick + 200),
      ),
    );
  },
};

const SOURCE_PREFIX = "# source ";

function replay(source: string): string {
  const lines: string[] = [`${SOURCE_PREFIX}${source}`];

  for (const [scenario, play] of Object.entries(SCENARIOS)) {
    for (const seed of SEEDS) {
      const recorder: Recorder = { lines: [], scenario, seed };

      play(recorder, seed);
      lines.push(...recorder.lines);
    }
  }

  return `${lines.join("\n")}\n`;
}

// The runs are about the breach, so recording and replay both run without the
// incidents the ship's state seeds: every kind with a `seed` seeds nothing and
// no fallback places one. sickness.test.ts checks an untouched sickness
// against such a run.
function withoutSeededIncidents<T>(run: () => T): T {
  const stubs: { mockRestore(): void }[] = [];

  for (const kind of Object.values(TASK_KINDS ?? {})) {
    if (kind.seed !== undefined) {
      stubs.push(vi.spyOn(kind, "seed").mockReturnValue([]));
    }

    if (kind.fallback !== undefined) {
      stubs.push(vi.spyOn(kind, "fallback").mockReturnValue(null));
    }
  }

  try {
    return run();
  } finally {
    for (const stub of stubs) {
      stub.mockRestore();
    }
  }
}

test("watches with a breach replay exactly as recorded", async () => {
  const generateFrom = import.meta.env["GENERATE_PARITY"];

  if (typeof generateFrom === "string" && generateFrom !== "") {
    if (!/^[0-9a-f]{40}$/.test(generateFrom)) {
      expect.fail("GENERATE_PARITY must be the full sha of the reference commit");
    }

    const recorded = withoutSeededIncidents(() => replay(generateFrom));

    await expect(recorded).toMatchFileSnapshot("./parity.fixture.txt");

    return;
  }

  const expected = fixture.split("\n");
  const source = expected[0] ?? "";

  if (!/^# source [0-9a-f]{40}$/.test(source)) {
    expect.fail(`the fixture's first line must name its source commit's full sha, got "${source}"`);
  }

  const replayed = withoutSeededIncidents(() => replay(source.slice(SOURCE_PREFIX.length)));
  const actual = replayed.split("\n");
  const length = Math.max(expected.length, actual.length);

  for (let index = 0; index < length; index += 1) {
    if (expected[index] !== actual[index]) {
      expect.fail(
        `first divergent snapshot at line ${index + 1}: expected "${expected[index]}", got "${actual[index]}"`,
      );
    }
  }
}, 60_000);
