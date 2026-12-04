import { describe, expect, test } from "vitest";

import { createShip, DECK, startWatch, step, type Ship, type Task, type TaskId } from "../sim";
import { baySignature, pruneMarkers, taskMarkerSpots, vaultSignature } from "./deck-scene";

function drill(id: TaskId, x: number, y: number, state: Task["state"] = "open"): Task {
  return {
    id,
    kind: "drill",
    roomId: "galley",
    x,
    y,
    opensAt: 0,
    subject: null,
    work: 0,
    clock: 600,
    state,
  };
}

describe("taskMarkerSpots", () => {
  test("the only open task in a room stands on its own spot; closed tasks have none", () => {
    const spots = taskMarkerSpots([drill("task-1", 12, 2), drill("task-2", 13, 3, "done")]);

    expect([...spots]).toEqual([["task-1", { x: 12, y: 2 }]]);
  });

  test("tasks far apart in one room keep their own x, in their side-to-side order", () => {
    const spots = taskMarkerSpots([drill("task-1", 15, 1), drill("task-2", 9, 3)]);

    expect(spots.get("task-1")).toEqual({ x: 15, y: 2 });
    expect(spots.get("task-2")).toEqual({ x: 9, y: 2 });
  });

  test("tasks closer than the gap stand apart, ordered by x and then list order", () => {
    const spots = taskMarkerSpots([
      drill("task-1", 12.5, 2),
      drill("task-2", 12, 2),
      drill("task-3", 12.5, 2),
    ]);

    expect(spots.get("task-2")).toEqual({ x: 12, y: 2 });
    expect(spots.get("task-1")?.x).toBeCloseTo(13.2);
    expect(spots.get("task-3")?.x).toBeCloseTo(14.4);
  });

  test("a row near a wall stays inside the room", () => {
    const room = DECK.rooms.galley;
    const edge = room.x + room.width - 1;
    const spots = [
      ...taskMarkerSpots([
        drill("task-1", edge, 2),
        drill("task-2", edge, 2),
        drill("task-3", edge, 2),
      ]).values(),
    ];
    const xs = spots.map((spot) => spot.x);

    expect(new Set(xs).size).toBe(3);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(room.x + 0.6);
    expect(Math.max(...xs)).toBeLessThanOrEqual(room.x + room.width - 0.6 + 1e-9);
  });

  test("a row too long for its room closes up to stay inside it", () => {
    const room = DECK.rooms.quarters;
    const tasks = Array.from({ length: 8 }, (_, index) => ({
      ...drill(`task-${index + 1}`, room.x + 4, 2),
      roomId: "quarters" as const,
    }));
    const xs = [...taskMarkerSpots(tasks).values()].map((spot) => spot.x);

    expect(xs).toEqual([...xs].sort((one, other) => one - other));
    expect(new Set(xs).size).toBe(8);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(room.x + 0.6 - 1e-9);
    expect(Math.max(...xs)).toBeLessThanOrEqual(room.x + room.width - 0.6 + 1e-9);
  });
});

describe("pruneMarkers", () => {
  test("a member whose record a hook removed loses their figure; the rest keep theirs", () => {
    const destroyed: string[] = [];
    const figure = (id: string) => ({ destroy: () => destroyed.push(id) });
    const markers = new Map([
      ["crew-1", figure("crew-1")],
      ["crew-2", figure("crew-2")],
    ]);
    const kept = markers.get("crew-2");

    pruneMarkers(markers, ["crew-2"]);

    expect(destroyed).toEqual(["crew-1"]);
    expect([...markers.keys()]).toEqual(["crew-2"]);
    expect(markers.get("crew-2")).toBe(kept);
  });
});

describe("what the bays and the vault are redrawn on", () => {
  // A comet watch (nothing vents) with a module built, one awaiting
  // commissioning, one being built, and a pod awaiting its splice.
  function ship(): Ship {
    const fresh = createShip(1);

    return {
      ...fresh,
      expedition: "comet",
      bays: {
        "bay-1": { status: "built", module: "hydroponics-bay" },
        "bay-2": { status: "awaiting-commission", module: "air-scrubber" },
        "bay-3": { status: "refitting", module: "school", progress: 0.5 },
      },
      cryo: {
        ...fresh.cryo,
        sleepers: fresh.cryo.sleepers.map((sleeper) =>
          sleeper.id === "sleeper-2" ? { ...sleeper, pod: "awaiting-splice" as const } : sleeper,
        ),
      },
    };
  }

  test("a watch nobody touches keeps every signature, though each step copies its snapshot", () => {
    const first = startWatch(ship(), 1);
    let later = first;

    for (let tick = 0; tick < 50; tick += 1) {
      later = step(later);
    }

    expect(later.bays).not.toBe(first.bays);
    expect(later.cryo).not.toBe(first.cryo);

    for (const bayId of ["bay-1", "bay-2", "bay-3"] as const) {
      expect(baySignature(later.bays[bayId])).toBe(baySignature(first.bays[bayId]));
    }

    expect(vaultSignature(later.cryo)).toBe(vaultSignature(first.cryo));
  });

  test("a commission, a splice, a woken sleeper or a thawed embryo changes one", () => {
    const watch = startWatch(ship(), 1);
    const bay = watch.bays["bay-2"];

    expect(baySignature({ status: "built", module: "air-scrubber" })).not.toBe(baySignature(bay));
    expect(baySignature({ status: "refitting", module: "school", progress: 0.75 })).not.toBe(
      baySignature(watch.bays["bay-3"]),
    );

    const spliced = watch.cryo.sleepers.map((sleeper) => ({ ...sleeper, pod: "sound" as const }));

    expect(vaultSignature({ ...watch.cryo, sleepers: spliced })).not.toBe(
      vaultSignature(watch.cryo),
    );
    expect(vaultSignature({ ...watch.cryo, sleepers: watch.cryo.sleepers.slice(1) })).not.toBe(
      vaultSignature(watch.cryo),
    );
    expect(vaultSignature({ ...watch.cryo, embryos: watch.cryo.embryos - 1 })).not.toBe(
      vaultSignature(watch.cryo),
    );
  });
});

describe("the deck's task markers", () => {
  test("the breach has none: its own red marker shows it", () => {
    const breach: Task = { ...drill("task-1", 12, 2), kind: "breach" };

    expect([...taskMarkerSpots([breach, drill("task-2", 9, 3)])]).toEqual([
      ["task-2", { x: 9, y: 3 }],
    ]);
  });
});
