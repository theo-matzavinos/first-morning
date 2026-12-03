import { describe, expect, test } from "vitest";

import { refitNote } from "./refit-panel";

describe("what a refit option changes for later turns", () => {
  test("a capacity module names the fuel and the life support places it adds to every later turn", () => {
    expect(refitNote("hydroponics-bay", false)).toBe(
      "+120 fuel a turn and +3 life support places, from the turn after it is built",
    );
    expect(refitNote("air-scrubber", false)).toBe(
      "+80 fuel a turn and +2 life support places, from the turn after it is built",
    );
  });

  test("a module that draws nothing and adds no place has no note", () => {
    expect(refitNote("school", false)).toBeNull();
    expect(refitNote("archive-vault", false)).toBeNull();
  });

  test("the last turn shows no note: no turn follows", () => {
    expect(refitNote("hydroponics-bay", true)).toBeNull();
    expect(refitNote("air-scrubber", true)).toBeNull();
  });
});
