import { describe, expect, test } from "vitest";

import { DECK, type Task, type TaskId } from "../sim";
import { pruneMarkers, taskMarkerSpots } from "./deck-scene";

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
