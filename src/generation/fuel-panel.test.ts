import { describe, expect, test } from "vitest";

import { BRAKING_RESERVE, createShip, type Bay, type BayId, type Ship } from "../sim";
import { describeLeft } from "./expedition-offer";
import { formatFuel, fuelLines, reserveMargin } from "./fuel-panel";

function shipWith({
  fuel = 10_000,
  bays = {},
}: {
  fuel?: number;
  bays?: Partial<Record<BayId, Bay>>;
}): Ship {
  const ship = createShip(1);

  return { ...ship, resources: { ...ship.resources, fuel }, bays: { ...ship.bays, ...bays } };
}

describe("the Fuel section", () => {
  test("a first turn with nothing built and no expedition", () => {
    expect(fuelLines(shipWith({}), null, 1)).toEqual({
      now: "Fuel 10000 · braking reserve 5000",
      years: "The twenty years burn 440: rooms 440.",
      after: "After this turn: 9560, 4560 above the braking reserve.",
      ahead:
        "The 5 turns after this one need at least 2200 for standing power, plus what watches and expeditions use.",
    });
  });

  test("names each built module that draws power, and what an expedition leaves", () => {
    const ship = shipWith({
      fuel: 7_310,
      bays: { "bay-2": { status: "built", module: "hydroponics-bay" } },
    });

    expect(fuelLines(ship, "comet", 3)).toEqual({
      now: "Fuel 7310 · braking reserve 5000",
      years: "The twenty years burn 560: rooms 440, hydroponics bay 120.",
      after: "After this turn, with the expedition: 6250, 1250 above the braking reserve.",
      ahead:
        "The 3 turns after this one need at least 1680 for standing power, plus what watches and expeditions use.",
    });
  });

  test("turn 5: clearing the reserve now still leaves the last turn's need", () => {
    expect(fuelLines(shipWith({ fuel: 6_100 }), "derelict-probe", 5)).toEqual({
      now: "Fuel 6100 · braking reserve 5000",
      years: "The twenty years burn 440: rooms 440.",
      after: "After this turn, with the expedition: 5160, 160 above the braking reserve.",
      ahead:
        "The turn after this one needs at least 440 for standing power, plus what watches and expeditions use.",
    });
  });

  test("an expedition that leaves less than the years need: they burn the rest", () => {
    const lines = fuelLines(shipWith({ fuel: 700 }), "comet", 2);

    expect(lines.years).toBe(
      "The twenty years need 440 (rooms 440); 200 is left after the expedition, and the years burn it all.",
    );
    expect(lines.after).toBe(
      "After this turn, with the expedition: 0, 5000 below the braking reserve. Nothing aboard will be powered in the next watch.",
    );
  });

  test("exactly the expedition's cost, and a tank the years empty on their own", () => {
    expect(fuelLines(shipWith({ fuel: 500 }), "comet", 2).years).toBe(
      "The twenty years need 440 (rooms 440); 0 is left after the expedition, and the years burn it all.",
    );
    expect(fuelLines(shipWith({ fuel: 300 }), null, 2).years).toBe(
      "The twenty years need 440 (rooms 440); the tank holds 300, and the years burn it all.",
    );
  });

  test("running short keeps the breakdown of what the years need", () => {
    const bays = {
      "bay-1": { status: "built", module: "hydroponics-bay" },
      "bay-2": { status: "built", module: "air-scrubber" },
    } as const;

    expect(fuelLines(shipWith({ fuel: 1_000, bays }), "derelict-probe", 5).years).toBe(
      "The twenty years need 640 (rooms 440, hydroponics bay 120, air scrubber 80); 500 is left after the expedition, and the years burn it all.",
    );
    expect(fuelLines(shipWith({ fuel: 540, bays }), null, 6).years).toBe(
      "The twenty years need 640 (rooms 440, hydroponics bay 120, air scrubber 80); the tank holds 540, and the years burn it all.",
    );
  });

  test("the last turn: no turns after it, the check instead", () => {
    expect(fuelLines(shipWith({ fuel: 5_400 }), null, 6)).toEqual({
      now: "Fuel 5400 · braking reserve 5000",
      years: "The twenty years burn 440: rooms 440.",
      after: "After this turn: 4960, 40 below the braking reserve.",
      ahead:
        "Then the deceleration check: the ship can brake at the star only if it still holds 5000.",
    });
  });

  test("a dry tank on the last turn says nothing about a next watch", () => {
    expect(fuelLines(shipWith({ fuel: 100 }), null, 6).after).toBe(
      "After this turn: 0, 5000 below the braking reserve.",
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
    // Greedy ?seed=11, turn 5: shown as 4170 after the turn.
    expect(formatFuel(4_170.4)).toBe("4170");
    expect(reserveMargin(4_170.4)).toBe("830 below the braking reserve");
    expect(reserveMargin(6_505.7)).toBe("1505 above the braking reserve");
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
    expect(describeLeft(shipWith({ fuel: 5_400 }), "comet")).toBe(
      "leaves 4460 after the years, below the braking reserve",
    );
    expect(describeLeft(shipWith({ fuel: 700 }), "comet")).toBe(
      "leaves 0 after the years, below the braking reserve: nothing aboard will be powered in the next watch",
    );
    expect(describeLeft(shipWith({ fuel: 941 }), "comet")).toBe(
      "leaves 1 after the years, below the braking reserve",
    );
  });
});
