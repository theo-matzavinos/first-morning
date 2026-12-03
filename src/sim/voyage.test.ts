import { describe, expect, test } from "vitest";

import {
  BRAKING_RESERVE,
  BURN_KINDS,
  BURNS,
  COAST_DISTANCE,
  createShip,
  decelerationCheck,
  formatDistance,
  reachesStar,
  travel,
  turnsToStar,
  VOYAGE_DISTANCE,
  type Arrival,
  type Burn,
  type Ship,
} from ".";
import { nextInt, toSeed, type RngSource } from "./rng";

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

describe("burns", () => {
  test("coast, cruise and push cover 0.4, 0.6 and 1.0 ly for 0, 300 and 1000 fuel", () => {
    expect(BURN_KINDS).toEqual(["coast", "cruise", "push"]);
    expect(BURNS).toEqual({
      coast: { distance: 4, fuel: 0 },
      cruise: { distance: 6, fuel: 300 },
      push: { distance: 10, fuel: 1_000 },
    });
  });

  test("coasting's ETA is distance / 0.4 rounded up, as before the burns", () => {
    for (let distance = 0; distance <= VOYAGE_DISTANCE; distance += 1) {
      expect(turnsToStar(distance)).toBe(Math.ceil(distance / COAST_DISTANCE));
      expect(turnsToStar(distance, "coast")).toBe(Math.ceil(distance / COAST_DISTANCE));
    }
  });

  test("the ETA at a burn counts the burning turns and the coasting approach", () => {
    expect(turnsToStar(32, "push")).toBe(4);
    expect(turnsToStar(32, "cruise")).toBe(6);
    expect(turnsToStar(12, "push")).toBe(2);
    expect(turnsToStar(5, "push")).toBe(2);
    expect(turnsToStar(4, "push")).toBe(1);
    expect(turnsToStar(0, "push")).toBe(0);
  });

  test("the approach covers what is left at any burn; any other turn stops short", () => {
    for (let distance = 1; distance <= VOYAGE_DISTANCE; distance += 1) {
      for (const burn of BURN_KINDS) {
        const covered = travel(at(distance), burn);

        if (reachesStar(at(distance))) {
          expect(covered).toBe(distance);
        } else {
          expect(covered).toBe(Math.min(BURNS[burn].distance, distance - 1));
          expect(distance - covered).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  test("a short leg: at 0.5 ly every burn covers 0.4, no faster than coasting", () => {
    expect(travel(at(5), "coast")).toBe(4);
    expect(travel(at(5), "cruise")).toBe(4);
    expect(travel(at(5), "push")).toBe(4);
  });

  test("pushing from turn 3 reaches the star on turn 6", () => {
    const left = [VOYAGE_DISTANCE];
    let ship = at(VOYAGE_DISTANCE);
    const burns: Burn[] = ["coast", "coast", "push", "push", "push", "push"];

    for (const burn of burns) {
      ship = { ...ship, distance: ship.distance - travel(ship, burn) };
      left.push(ship.distance);
    }

    expect(left).toEqual([40, 36, 32, 22, 12, 2, 0]);
  });

  test("whatever the burns, the distance reaches 0 only on a turn that starts on the approach", () => {
    const source: RngSource = { rng: toSeed(7) };

    for (let voyage = 0; voyage < 200; voyage += 1) {
      let ship = at(VOYAGE_DISTANCE);

      while (ship.distance > 0) {
        const burn = BURN_KINDS[nextInt(source, 0, BURN_KINDS.length - 1)] ?? "coast";
        const isApproach = reachesStar(ship);
        const covered = travel(ship, burn);

        // Every turn moves the ship on, so the loop ends.
        expect(covered).toBeGreaterThan(0);

        ship = { ...ship, distance: ship.distance - covered };

        expect(ship.distance === 0).toBe(isApproach);
      }
    }
  });
});
