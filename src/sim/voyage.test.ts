import { describe, expect, test } from "vitest";

import {
  BRAKING_RESERVE,
  COAST_DISTANCE,
  createShip,
  decelerationCheck,
  formatDistance,
  reachesStar,
  turnsToStar,
  VOYAGE_DISTANCE,
  type Arrival,
  type Ship,
} from ".";

function withFuel(fuel: number): Ship {
  const ship = createShip(1);

  return { ...ship, resources: { ...ship.resources, fuel } };
}

function at(distance: number): Ship {
  return { ...createShip(1), distance };
}

describe("the voyage", () => {
  test("a fresh ship is 4.0 ly out and coasts it in ten turns", () => {
    expect(createShip(1).distance).toBe(VOYAGE_DISTANCE);
    expect(VOYAGE_DISTANCE).toBe(40);
    expect(COAST_DISTANCE).toBe(4);
    expect(turnsToStar(40)).toBe(10);
    expect(turnsToStar(36)).toBe(9);
  });

  test("a short last leg is still a turn, and the star is reached at 0", () => {
    expect(turnsToStar(5)).toBe(2);
    expect(turnsToStar(4)).toBe(1);
    expect(turnsToStar(1)).toBe(1);
    expect(turnsToStar(0)).toBe(0);
  });

  test("the turn that covers what is left reaches the star", () => {
    expect(reachesStar(at(5))).toBe(false);
    expect(reachesStar(at(4))).toBe(true);
    expect(reachesStar(at(1))).toBe(true);
  });

  test("distance reads in light-years", () => {
    expect(formatDistance(40)).toBe("4.0 ly");
    expect(formatDistance(32)).toBe("3.2 ly");
    expect(formatDistance(0)).toBe("0.0 ly");
  });

  test("the deceleration check grades the landing; exactly a threshold reaches it", () => {
    const hard = { ending: "arrived", grade: "hard", multiplier: 0.5 };
    const rough = { ending: "arrived", grade: "rough", multiplier: 0.75 };
    const clean = { ending: "arrived", grade: "clean", multiplier: 1 };

    expect(BRAKING_RESERVE).toBe(800);
    expect(decelerationCheck(withFuel(0))).toEqual({ ending: "overshot" });
    expect(decelerationCheck(withFuel(799.99))).toEqual({ ending: "overshot" });
    expect(decelerationCheck(withFuel(800))).toEqual(hard);
    expect(decelerationCheck(withFuel(2_599.99))).toEqual(hard);
    expect(decelerationCheck(withFuel(2_600))).toEqual(rough);
    expect(decelerationCheck(withFuel(4_099.99))).toEqual(rough);
    expect(decelerationCheck(withFuel(4_100))).toEqual(clean);
  });

  test("an arrival pairs each grade with its own multiplier (checked by tsc)", () => {
    // @ts-expect-error a rough landing at the clean multiplier
    const mismatched: Arrival = { ending: "arrived", grade: "rough", multiplier: 1 };

    expect(mismatched.ending).toBe("arrived");
  });

  test("a fresh ship holds enough for a clean landing", () => {
    expect(decelerationCheck(createShip(1))).toEqual({
      ending: "arrived",
      grade: "clean",
      multiplier: 1,
    });
  });
});
