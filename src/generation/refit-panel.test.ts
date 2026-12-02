import { describe, expect, test } from "vitest";

import { refitFuelNote } from "./refit-panel";

describe("a refit option's fuel price", () => {
  test("a drawing module names what it adds to every later turn", () => {
    expect(refitFuelNote("hydroponics-bay", false)).toBe(
      "+120 fuel a turn, from the turn after it is built",
    );
    expect(refitFuelNote("air-scrubber", false)).toBe(
      "+80 fuel a turn, from the turn after it is built",
    );
  });

  test("a module that draws nothing has no price", () => {
    expect(refitFuelNote("school", false)).toBeNull();
    expect(refitFuelNote("archive-vault", false)).toBeNull();
  });

  test("the last turn shows no price: no turn follows to charge it", () => {
    expect(refitFuelNote("hydroponics-bay", true)).toBeNull();
    expect(refitFuelNote("air-scrubber", true)).toBeNull();
  });
});
