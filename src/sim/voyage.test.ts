import { describe, expect, test } from "vitest";

import { BRAKING_RESERVE, createShip, decelerationCheck, VOYAGE_TURNS, type Ship } from ".";

function withFuel(fuel: number): Ship {
  const ship = createShip(1);

  return { ...ship, resources: { ...ship.resources, fuel } };
}

describe("the voyage", () => {
  test("is six generation turns", () => {
    expect(VOYAGE_TURNS).toBe(6);
  });

  test("the deceleration check: the reserve or more arrives, anything less overshoots", () => {
    expect(decelerationCheck(withFuel(BRAKING_RESERVE + 1_000))).toBe("arrived");
    expect(decelerationCheck(withFuel(BRAKING_RESERVE))).toBe("arrived");
    expect(decelerationCheck(withFuel(BRAKING_RESERVE - 0.01))).toBe("overshot");
    expect(decelerationCheck(withFuel(0))).toBe("overshot");
  });

  test("a fresh ship holds enough to brake", () => {
    expect(decelerationCheck(createShip(1))).toBe("arrived");
  });
});
