import { expect, test } from "vitest";

import { eachBay, lifeSupportCapacity, lifeSupportParts, type Bay } from "./index";

const empty: Bay = { status: "empty" };

test("the deck's rooms keep eleven awake", () => {
  expect(lifeSupportCapacity(eachBay(() => empty))).toBe(11);
});

test("a built hydroponics bay adds three places and an air scrubber two", () => {
  const hydroponics = lifeSupportCapacity({
    "bay-1": { status: "built", module: "hydroponics-bay" },
    "bay-2": empty,
    "bay-3": empty,
  });
  const scrubber = lifeSupportCapacity({
    "bay-1": empty,
    "bay-2": empty,
    "bay-3": { status: "built", module: "air-scrubber" },
  });
  const both = lifeSupportCapacity({
    "bay-1": { status: "built", module: "air-scrubber" },
    "bay-2": { status: "built", module: "hydroponics-bay" },
    "bay-3": { status: "built", module: "school" },
  });

  expect(hydroponics).toBe(14);
  expect(scrubber).toBe(13);
  expect(both).toBe(16);
});

test("a module still being built adds nothing", () => {
  const capacity = lifeSupportCapacity({
    "bay-1": { status: "refitting", module: "hydroponics-bay", progress: 0.99 },
    "bay-2": { status: "refitting", module: "air-scrubber", progress: 0.5 },
    "bay-3": { status: "built", module: "archive-vault" },
  });

  expect(capacity).toBe(11);
});

test("the parts name the rooms and each built module that adds places, in bay order", () => {
  expect(
    lifeSupportParts({
      "bay-1": { status: "built", module: "air-scrubber" },
      "bay-2": { status: "built", module: "school" },
      "bay-3": { status: "built", module: "hydroponics-bay" },
    }),
  ).toEqual({
    rooms: 11,
    modules: [
      { module: "air-scrubber", places: 2 },
      { module: "hydroponics-bay", places: 3 },
    ],
    total: 16,
  });
  expect(lifeSupportParts(eachBay(() => empty))).toEqual({ rooms: 11, modules: [], total: 11 });
});
