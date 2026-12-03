import { describe, expect, test } from "vitest";

import { voyageLine } from "./hud";

const WORKING = { status: "working" } as const;
const DAMAGED = { status: "damaged" } as const;

describe("the HUD's voyage line", () => {
  test("blind: the distance is unknown", () => {
    expect(voyageLine({ distance: 32, systems: { drive: DAMAGED, navigation: DAMAGED } })).toBe(
      "distance unknown",
    );
  });

  test("seeing: the distance and the turns of coasting, the next one included", () => {
    const systems = { drive: DAMAGED, navigation: WORKING };

    expect(voyageLine({ distance: 32, systems })).toBe("3.2 ly to the star, 8 turns coasting");
    expect(voyageLine({ distance: 4, systems })).toBe("0.4 ly to the star, 1 turn coasting");
  });
});
