import { expect, test } from "vitest";

import { pressure } from "./air";
import { DECK, ROOM_IDS, SIDE_ROOM_IDS } from "./deck";
import {
  BAY_IDS,
  BAYS,
  breachStatus,
  createShip,
  doorsOf,
  endWatch,
  issue,
  startWatch,
  step,
  type Ship,
  type Watch,
} from "./index";
import { routesFrom } from "./pathing";
import { breachTask } from "./breach";
import { breachOf } from "./testing";

type Rectangle = { x: number; y: number; width: number; height: number };

function overlaps(first: Rectangle, second: Rectangle): boolean {
  const isApartX = first.x + first.width <= second.x || second.x + second.width <= first.x;
  const isApartY = first.y + first.height <= second.y || second.y + second.height <= first.y;

  return !isApartX && !isApartY;
}

// The approved layout: which room each bay sits behind, the mapping slice D3
// draws from.
const ROOM_IN_FRONT = { "bay-1": "reactor", "bay-2": "medbay", "bay-3": "archive" } as const;

function withBays(ship: Ship, bays: Partial<Ship["bays"]>): Ship {
  return { ...ship, bays: { ...ship.bays, ...bays } };
}

// Steps to the seeded breach start, at most that many ticks, so a watch that
// fails early can't loop forever on the same pending snapshot.
function toBreach(start: Watch): Watch {
  let watch = start;

  while (watch.tick < breachTask(start).opensAt) {
    const next = step(watch);

    expect(next.tick).toBe(watch.tick + 1);
    watch = next;
  }

  expect(watch.failure).toBeNull();
  expect(breachStatus(watch)).toBe("venting");

  return watch;
}

// Seals the open breach and has a drone patch it (250 ticks), which closes its
// incident so End watch can be offered.
function patchBreach(watch: Watch): Watch {
  let patched = watch;

  for (const door of doorsOf(breachOf(patched).roomId)) {
    patched = issue(patched, { type: "toggleDoor", doorId: door.id });
  }

  patched = issue(patched, { type: "dispatchDrone" });

  for (let tick = 0; tick < 250; tick += 1) {
    patched = step(patched);
  }

  expect(breachStatus(patched)).toBe("patched");

  return patched;
}

// A ship with modules that leave food and water alone, so meals can't differ
// from the control's.
function shipWithModules(seed: number): Ship {
  const fresh = createShip(seed);

  return withBays(
    { ...fresh, resources: { ...fresh.resources, airReserve: 1_000 } },
    {
      "bay-1": { status: "built", module: "air-scrubber" },
      "bay-2": { status: "built", module: "school" },
      "bay-3": { status: "built", module: "archive-vault" },
    },
  );
}

function withoutResourcesAndBays(watch: Watch): Omit<Watch, "resources" | "bays"> {
  const { resources: _resources, bays: _bays, ...rest } = watch;

  return rest;
}

function withoutBays(ship: Ship): Ship {
  return { ...ship, bays: createShip(1).bays };
}

test("a fresh ship has three empty bays and no feedstock", () => {
  const ship = createShip(1);

  expect(Object.keys(ship.bays)).toEqual([...BAY_IDS]);

  for (const bayId of BAY_IDS) {
    expect(ship.bays[bayId]).toEqual({ status: "empty" });
  }

  expect(ship.resources.feedstock).toBe(0);
});

test("each bay sits wall to wall behind one room on the deck's south side", () => {
  expect(Object.keys(BAYS)).toEqual([...BAY_IDS]);

  for (const bayId of BAY_IDS) {
    const bay = BAYS[bayId];
    const roomsInFront = ROOM_IDS.filter((roomId) => {
      const room = DECK.rooms[roomId];
      const sharesWall = room.y + room.height === bay.y;

      return sharesWall && room.x === bay.x && room.width === bay.width;
    });

    expect(bay.id).toBe(bayId);
    expect(roomsInFront, bayId).toHaveLength(1);
    expect(roomsInFront[0], `${bayId} sits behind`).toBe(ROOM_IN_FRONT[bayId]);
    expect(bay.width > 0 && bay.height > 0, `${bayId} has an area`).toBe(true);
    expect(bay.height, `${bayId} is as deep as the room in front`).toBe(
      DECK.rooms[roomsInFront[0] ?? "corridor"].height,
    );

    for (const roomId of ROOM_IDS) {
      expect(overlaps(bay, DECK.rooms[roomId]), `${bayId} and ${roomId}`).toBe(false);
    }

    for (const otherId of BAY_IDS) {
      if (otherId !== bayId) {
        expect(overlaps(bay, BAYS[otherId]), `${bayId} and ${otherId}`).toBe(false);
      }
    }
  }
});

test("the bay layout is frozen", () => {
  expect(Object.isFrozen(BAYS)).toBe(true);

  for (const bayId of BAY_IDS) {
    expect(Object.isFrozen(BAYS[bayId]), bayId).toBe(true);
  }
});

test("bays and feedstock pass through a watch, sharing nothing across either boundary", () => {
  const fresh = createShip(3);
  const ship = withBays(
    { ...fresh, resources: { ...fresh.resources, feedstock: 25 } },
    {
      "bay-1": { status: "built", module: "air-scrubber" },
      "bay-2": { status: "refitting", module: "school", progress: 0.5 },
    },
  );
  const started = startWatch(ship, 3, { breach: true });

  expect(started.bays).toEqual(ship.bays);
  expect(started.bays).not.toBe(ship.bays);
  expect(started.bays["bay-2"]).not.toBe(ship.bays["bay-2"]);

  const patched = patchBreach(toBreach(started));
  const ended = endWatch(patched);

  expect(ended.bays).toEqual(ship.bays);
  expect(ended.resources.feedstock).toBe(25);
  expect(ended.bays).not.toBe(patched.bays);
  expect(ended.bays["bay-2"]).not.toBe(patched.bays["bay-2"]);
});

test("built modules leave every route unchanged", () => {
  const ship = shipWithModules(1);
  let withModules = startWatch(ship, 1, { breach: true });
  let control = startWatch(withoutBays(ship), 1, { breach: true });

  const expectSameRoutes = (when: string): void => {
    for (const roomId of ROOM_IDS) {
      for (const mode of ["flight", "routine"] as const) {
        expect(routesFrom(withModules, roomId, mode), `${roomId} ${mode} ${when}`).toEqual(
          routesFrom(control, roomId, mode),
        );
      }
    }
  };

  expectSameRoutes("at the start");

  // Then with the breach venting and a door closed.
  const ventingTick = breachTask(control).opensAt + 20;

  while (control.tick < ventingTick) {
    const tick = control.tick + 1;

    withModules = step(withModules);
    control = step(control);

    expect(withModules.tick).toBe(tick);
    expect(control.tick).toBe(tick);
  }

  withModules = issue(withModules, { type: "toggleDoor", doorId: "corridor-galley" });
  control = issue(control, { type: "toggleDoor", doorId: "corridor-galley" });

  expect(breachStatus(control)).toBe("venting");
  expect(control.doors["corridor-galley"].open).toBe(false);
  expect(withModules.doors).toEqual(control.doors);
  expect(withModules.rooms).toEqual(control.rooms);
  expectSameRoutes("while venting");
});

// The bound: this holds while none of the resources the existing rules check
// runs short in either watch: fuel (room power), the air reserve (top-ups, the
// leak and air-out) and food and water (meals). Past it a scrubber can keep a
// breached deck breathing longer and module draw can empty the tank sooner, the
// modules' intended effects through resources, not a change to the layout.
test("built modules change only resources while no resource runs short", () => {
  const ship = shipWithModules(1);
  let withModules = startWatch(ship, 1, { breach: true });
  let control = startWatch(withoutBays(ship), 1, { breach: true });
  const breachRoom = breachOf(control).roomId;
  let hasVented = false;

  expect(SIDE_ROOM_IDS).toContain(breachRoom);

  for (let tick = 1; tick <= 600; tick += 1) {
    withModules = step(withModules);
    control = step(control);

    expect(withModules.tick).toBe(tick);
    expect(control.tick).toBe(tick);
    expect(withModules.failure).toBeNull();
    expect(control.failure).toBeNull();
    // Everything but resources and bays, PRNG state included.
    expect(withoutResourcesAndBays(withModules)).toEqual(withoutResourcesAndBays(control));

    if (breachStatus(control) === "venting" && pressure(control, breachRoom) < 0.5) {
      hasVented = true;
    }
  }

  expect(hasVented).toBe(true);
  expect(withModules.resources.airReserve).toBeGreaterThan(control.resources.airReserve);
  expect(withModules.resources.fuel).toBeLessThan(control.resources.fuel);
});
