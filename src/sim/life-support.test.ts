import { expect, test } from "vitest";

import {
  afterTheRay,
  createShip,
  eachBay,
  lifeSupportCapacity,
  lifeSupportParts,
  onlineRooms,
  type Bay,
  type BayId,
} from "./index";

const empty: Bay = { status: "empty" };

// A ship's bays with every room online, as before the ray.
function withBays(bays: Record<BayId, Bay>) {
  return { bays, roomCondition: onlineRooms() };
}

test("the deck's rooms keep eleven awake", () => {
  expect(lifeSupportCapacity(withBays(eachBay(() => empty)))).toBe(11);
});

test("a built hydroponics bay adds three places and an air scrubber two", () => {
  const hydroponics = lifeSupportCapacity(
    withBays({
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": empty,
      "bay-3": empty,
    }),
  );
  const scrubber = lifeSupportCapacity(
    withBays({
      "bay-1": empty,
      "bay-2": empty,
      "bay-3": { status: "built", module: "air-scrubber" },
    }),
  );
  const both = lifeSupportCapacity(
    withBays({
      "bay-1": { status: "built", module: "air-scrubber" },
      "bay-2": { status: "built", module: "hydroponics-bay" },
      "bay-3": { status: "built", module: "school" },
    }),
  );

  expect(hydroponics).toBe(14);
  expect(scrubber).toBe(13);
  expect(both).toBe(16);
});

test("a module still being built adds nothing", () => {
  const capacity = lifeSupportCapacity(
    withBays({
      "bay-1": { status: "refitting", module: "hydroponics-bay", progress: 0.99 },
      "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.5 },
      "bay-3": { status: "built", module: "archive-vault" },
    }),
  );

  expect(capacity).toBe(11);
});

test("the parts name the rooms and each built module that adds places, in bay order", () => {
  expect(
    lifeSupportParts(
      withBays({
        "bay-1": { status: "built", module: "air-scrubber" },
        "bay-2": { status: "built", module: "school" },
        "bay-3": { status: "built", module: "hydroponics-bay" },
      }),
    ),
  ).toEqual({
    rooms: 11,
    offline: [],
    modules: [
      { module: "air-scrubber", places: 2 },
      { module: "hydroponics-bay", places: 3 },
    ],
    total: 16,
  });
  expect(lifeSupportParts(withBays(eachBay(() => empty)))).toEqual({
    rooms: 11,
    offline: [],
    modules: [],
    total: 11,
  });
});

test("rooms the ray left offline keep nobody alive: seven places at the opening", () => {
  const ship = afterTheRay(createShip(1), 1);

  expect(lifeSupportCapacity(ship)).toBe(7);
  expect(lifeSupportParts(ship)).toEqual({
    rooms: 7,
    offline: [
      { room: "hydroponics", places: 2 },
      { room: "medbay", places: 2 },
    ],
    modules: [],
    total: 7,
  });
});

test("a room under repair still counts for nothing; a switched-off room still counts", () => {
  const ship = afterTheRay(createShip(1), 1);
  const repairing = {
    ...ship,
    roomCondition: {
      ...ship.roomCondition,
      medbay: { status: "repairing", progress: 0.25 } as const,
    },
  };
  const switchedOff = {
    ...createShip(1),
    roomPower: { ...createShip(1).roomPower, galley: false },
  };

  expect(lifeSupportCapacity(repairing)).toBe(7);
  expect(lifeSupportCapacity(switchedOff)).toBe(11);
});
