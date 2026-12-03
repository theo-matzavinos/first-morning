import { describe, expect, test } from "vitest";

import { BRAKING_RESERVE, createShip, type Bay, type BayId, type Ship } from "../sim";
import { describeLeft } from "./expedition-offer";
import { formatFuel, fuelLines, reserveMargin } from "./fuel-panel";

// `distance` 40 is a fresh ship's first turn; 4 or less is the turn that
// reaches the star.
function shipWith({
  fuel = 10_000,
  bays = {},
  distance = 40,
}: {
  fuel?: number;
  bays?: Partial<Record<BayId, Bay>>;
  distance?: number;
}): Ship {
  const ship = createShip(1);

  return {
    ...ship,
    resources: { ...ship.resources, fuel },
    bays: { ...ship.bays, ...bays },
    distance,
  };
}

describe("the Fuel section", () => {
  test("a first turn with nothing built and no expedition", () => {
    expect(fuelLines(shipWith({ distance: 40 }), null)).toEqual({
      now: "Fuel 10000 · braking reserve 800",
      years: "The twenty years burn 440: rooms 440.",
      after: "After this turn: 9560, 8760 above the braking reserve.",
      ahead:
        "The 9 turns after this one need at least 3960 for standing power, plus what watches and expeditions use. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    });
  });

  test("names each built module that draws power, and what an expedition leaves", () => {
    const ship = shipWith({
      fuel: 7_310,
      bays: { "bay-2": { status: "built", module: "hydroponics-bay" } },
    });

    expect(fuelLines({ ...ship, distance: 16 }, "comet")).toEqual({
      now: "Fuel 7310 · braking reserve 800",
      years: "The twenty years burn 560: rooms 440, hydroponics bay 120.",
      after: "After this turn, with the expedition: 6250, 5450 above the braking reserve.",
      ahead:
        "The 3 turns after this one need at least 1680 for standing power, plus what watches and expeditions use. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    });
  });

  test("two turns out: clearing the reserve now still leaves the last turn's need", () => {
    expect(fuelLines(shipWith({ distance: 8, fuel: 6_100 }), "derelict-probe")).toEqual({
      now: "Fuel 6100 · braking reserve 800",
      years: "The twenty years burn 440: rooms 440.",
      after: "After this turn, with the expedition: 5160, 4360 above the braking reserve.",
      ahead:
        "The turn after this one needs at least 440 for standing power, plus what watches and expeditions use. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    });
  });

  test("an expedition that leaves less than the years need: they burn the rest", () => {
    const lines = fuelLines(shipWith({ distance: 36, fuel: 700 }), "comet");

    expect(lines.years).toBe(
      "The twenty years need 440 (rooms 440); 200 is left after the expedition, and the years burn it all.",
    );
    expect(lines.after).toBe(
      "After this turn, with the expedition: 0, 800 below the braking reserve. Nothing aboard will be powered in the next watch.",
    );
  });

  test("exactly the expedition's cost, and a tank the years empty on their own", () => {
    expect(fuelLines(shipWith({ distance: 36, fuel: 500 }), "comet").years).toBe(
      "The twenty years need 440 (rooms 440); 0 is left after the expedition, and the years burn it all.",
    );
    expect(fuelLines(shipWith({ distance: 36, fuel: 300 }), null).years).toBe(
      "The twenty years need 440 (rooms 440); the tank holds 300, and the years burn it all.",
    );
  });

  test("running short keeps the breakdown of what the years need", () => {
    const bays = {
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": { status: "built", module: "air-scrubber" },
    } as const;

    expect(fuelLines(shipWith({ distance: 8, fuel: 1_000, bays }), "derelict-probe").years).toBe(
      "The twenty years need 640 (rooms 440, hydroponics bay 120, air scrubber 80); 500 is left after the expedition, and the years burn it all.",
    );
    expect(fuelLines(shipWith({ distance: 4, fuel: 540, bays }), null).years).toBe(
      "The twenty years need 640 (rooms 440, hydroponics bay 120, air scrubber 80); the tank holds 540, and the years burn it all.",
    );
  });

  test("the turn that reaches the star: no turns after it, the check instead", () => {
    expect(fuelLines(shipWith({ distance: 4, fuel: 5_400 }), null)).toEqual({
      now: "Fuel 5400 · braking reserve 800",
      years: "The twenty years burn 440: rooms 440.",
      after: "After this turn: 4960, 4160 above the braking reserve.",
      ahead:
        "Then the deceleration check: below 800 the ship overshoots the star. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    });
  });

  test("a dry tank on the turn that reaches the star says nothing about a next watch", () => {
    expect(fuelLines(shipWith({ distance: 4, fuel: 100 }), null).after).toBe(
      "After this turn: 0, 800 below the braking reserve.",
    );
  });

  test("a short last leg is the last turn too", () => {
    expect(fuelLines(shipWith({ distance: 1, fuel: 5_400 }), null).ahead).toBe(
      "Then the deceleration check: below 800 the ship overshoots the star. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    );
    expect(fuelLines(shipWith({ distance: 5, fuel: 5_400 }), null).ahead).toBe(
      "The turn after this one needs at least 440 for standing power, plus what watches and expeditions use. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    );
  });
});

describe("the reserve margin", () => {
  test("from the raw comparison, never rounding a shortfall away", () => {
    expect(reserveMargin(BRAKING_RESERVE + 1_240)).toBe("1240 above the braking reserve");
    expect(reserveMargin(BRAKING_RESERVE)).toBe("exactly the braking reserve");
    expect(reserveMargin(BRAKING_RESERVE - 0.4)).toBe("under 1 below the braking reserve");
    expect(reserveMargin(BRAKING_RESERVE + 0.4)).toBe("under 1 above the braking reserve");
    expect(reserveMargin(BRAKING_RESERVE - 300)).toBe("300 below the braking reserve");
  });

  test("a deficit rounds up against the floored fuel, so the two add up", () => {
    // Shown as 770 after the turn.
    expect(formatFuel(770.4)).toBe("770");
    expect(reserveMargin(770.4)).toBe("30 below the braking reserve");
    expect(reserveMargin(2_305.7)).toBe("1505 above the braking reserve");
  });

  test("fuel shows in whole units, a sliver above none as under 1", () => {
    expect(formatFuel(7_310.9)).toBe("7310");
    expect(formatFuel(0.2)).toBe("under 1");
    expect(formatFuel(0)).toBe("0");
  });
});

describe("an offer's fuel", () => {
  test("leaves what the turn hands over: the expedition and the years' burn", () => {
    expect(describeLeft(shipWith({ fuel: 6_100 }), "comet")).toBe("leaves 5160 after the years");
    expect(describeLeft(shipWith({ fuel: 1_700 }), "comet")).toBe(
      "leaves 760 after the years, below the braking reserve",
    );
    expect(describeLeft(shipWith({ fuel: 1_740 }), "comet")).toBe("leaves 800 after the years");
    expect(describeLeft(shipWith({ fuel: 700 }), "comet")).toBe(
      "leaves 0 after the years, below the braking reserve: nothing aboard will be powered in the next watch",
    );
    expect(describeLeft(shipWith({ fuel: 941 }), "comet")).toBe(
      "leaves 1 after the years, below the braking reserve",
    );
  });
});
