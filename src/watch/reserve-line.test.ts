import { describe, expect, test } from "vitest";

import { BRAKING_RESERVE } from "../sim";
import { reserveLine } from "./hud";

describe("the HUD's reserve line", () => {
  test("says how far above or below the braking reserve the fuel is", () => {
    expect(reserveLine(BRAKING_RESERVE + 2_310.7)).toBe("Braking reserve 800 · 2310 to spare");
    expect(reserveLine(BRAKING_RESERVE)).toBe("Braking reserve 800 · reserve met");
    expect(reserveLine(BRAKING_RESERVE - 300)).toBe("Braking reserve 800 · 300 short");
  });

  test("a shortfall rounds up, so it and the floored fuel add up to the reserve", () => {
    // The sidebar shows 798 fuel.
    expect(reserveLine(BRAKING_RESERVE - 1.1)).toBe("Braking reserve 800 · 2 short");
  });

  test("a sliver either side never reads as none", () => {
    expect(reserveLine(BRAKING_RESERVE - 0.4)).toBe("Braking reserve 800 · under 1 short");
    expect(reserveLine(BRAKING_RESERVE + 0.4)).toBe("Braking reserve 800 · under 1 to spare");
  });
});
