import { describe, expect, test } from "vitest";

import { afterTheRay, createShip, type Burn, type Ship, type TargetKind } from "../sim";
import { withSoundPods } from "../sim/testing";
import {
  keepCount,
  openingArchive,
  restoredRecord,
  systemsForTurn,
  type Archive,
  type Restore,
} from "./archive";
import { burnLine, burnWithExpedition, describeBurn, driveNote } from "./burn-panel";
import { evenCurriculum } from "./curriculum";
import { archiveForTurn } from "./expedition";
import { describeLeft } from "./expedition-offer";
import { burnRefusal } from "./fuel";
import { fuelLines } from "./fuel-panel";
import { distanceLine, turnLede } from "./generation-turn";
import { driveRepairRefusal, type RefitPlan, type RefitProgress } from "./refit";
import { describeProgress, describeSystems, driveRepairNote, planWithRestore } from "./refit-panel";
import { passGeneration, type TurnOutcome } from "./turn";

const WORKING = { status: "working" } as const;
const DAMAGED = { status: "damaged" } as const;

// A fresh ship with the systems given: navigation and the drive both work by
// default.
function shipWith({
  distance = 40,
  fuel = 10_000,
  systems = { drive: WORKING, navigation: WORKING },
}: {
  distance?: number;
  fuel?: number;
  systems?: Ship["systems"];
} = {}): Ship {
  const fresh = createShip(1);

  return { ...fresh, distance, systems, resources: { ...fresh.resources, fuel } };
}

describe("a burn option", () => {
  test("seeing: how far, the fuel and the turns to the star at that burn", () => {
    const ship = shipWith();

    expect(describeBurn(ship, "coast")).toBe(
      "Coast · 0.4 ly · no extra fuel · the star in 10 turns at this burn",
    );
    expect(describeBurn(ship, "cruise")).toBe(
      "Cruise · 0.6 ly · 300 fuel · the star in 7 turns at this burn",
    );
    expect(describeBurn(ship, "push")).toBe(
      "Push · 1.0 ly · 1000 fuel · the star in 5 turns at this burn",
    );
  });

  test("the short leg before the approach: a burn no faster than coasting says so", () => {
    const ship = shipWith({ distance: 5 });

    expect(describeBurn(ship, "cruise")).toBe(
      "Cruise · 0.4 ly · 300 fuel · the star in 2 turns at this burn · no sooner at the star than coasting",
    );
    expect(describeBurn(ship, "push")).toBe(
      "Push · 0.4 ly · 1000 fuel · the star in 2 turns at this burn · no sooner at the star than coasting",
    );
  });

  test("a burn that goes further but reaches the approach on the same turn says so too", () => {
    const ship = shipWith({ distance: 8 });

    expect(describeBurn(ship, "coast")).toBe(
      "Coast · 0.4 ly · no extra fuel · the star in 2 turns at this burn",
    );
    expect(describeBurn(ship, "push")).toBe(
      "Push · 0.7 ly · 1000 fuel · the star in 2 turns at this burn · no sooner at the star than coasting",
    );
    expect(describeBurn(shipWith({ distance: 9 }), "push")).toBe(
      "Push · 0.8 ly · 1000 fuel · the star in 2 turns at this burn",
    );
  });

  test("blind: only the fuel", () => {
    const ship = shipWith({ systems: { drive: WORKING, navigation: DAMAGED } });

    expect(describeBurn(ship, "coast")).toBe("Coast · no extra fuel");
    expect(describeBurn(ship, "push")).toBe("Push · 1000 fuel");
  });
});

describe("the drive's note while it offers no burn", () => {
  test("damaged and blind, damaged and seeing, and under repair", () => {
    expect(driveNote(shipWith({ systems: { drive: DAMAGED, navigation: DAMAGED } }))).toBe(
      "The drive is damaged: the ship coasts. Its repair needs navigation back first.",
    );
    expect(driveNote(shipWith({ systems: { drive: DAMAGED, navigation: WORKING } }))).toBe(
      "The drive is damaged: the ship coasts. Its repair is a job under Work.",
    );
    expect(
      driveNote(
        shipWith({
          systems: { drive: { status: "repairing", progress: 0.25 }, navigation: WORKING },
        }),
      ),
    ).toBe("The drive is being repaired: the ship coasts until the repair is done.");
  });
});

describe("the systems note under Work", () => {
  test("per condition, with this turn's restore applied", () => {
    expect(describeSystems(shipWith({ systems: { drive: DAMAGED, navigation: DAMAGED } }))).toBe(
      "Navigation and the drive are damaged: the drive's repair needs navigation, whose record the archive can restore.",
    );
    expect(describeSystems(shipWith({ systems: { drive: DAMAGED, navigation: WORKING } }))).toBe(
      "The drive is damaged: the ship can only coast until it is repaired.",
    );
    expect(describeSystems(shipWith({ systems: { drive: WORKING, navigation: DAMAGED } }))).toBe(
      "Navigation is damaged: the archive can restore its record.",
    );
    expect(
      describeSystems(
        shipWith({
          systems: { drive: { status: "repairing", progress: 0.25 }, navigation: WORKING },
        }),
      ),
    ).toBeNull();
    expect(describeSystems(shipWith())).toBeNull();
  });
});

describe("the distance lede", () => {
  test("blind: unknown, but the approach announces itself", () => {
    const blind = { drive: DAMAGED, navigation: DAMAGED };

    expect(distanceLine(shipWith({ systems: blind }), "coast")).toBe(
      "Navigation is down: the distance to the star is unknown.",
    );
    expect(distanceLine(shipWith({ systems: blind, distance: 4 }), "coast")).toBe(
      "The star fills the forward view: this turn brakes for it.",
    );
  });

  test("seeing: the distance and the turns at the chosen burn", () => {
    const ship = shipWith();

    expect(distanceLine(ship, "coast")).toBe(
      "4.0 ly to the star: 10 turns of coasting, this one included.",
    );
    expect(distanceLine(ship, "push")).toBe(
      "4.0 ly to the star: 5 turns if the ship pushes every turn until the last, this one included.",
    );
    expect(distanceLine(shipWith({ distance: 3 }), "coast")).toBe(
      "0.3 ly to the star: this turn reaches it.",
    );
  });
});

describe("the approach while blind", () => {
  test("the second lede says the ship brakes, not how long until the star", () => {
    const ship = shipWith({ distance: 4, systems: { drive: DAMAGED, navigation: DAMAGED } });
    const blind = turnLede(ship, 10, "embryos", ship.crew.length, true);

    expect(blind).toMatch(
      /^The ship turns and brakes for the star at this turn's end, if the fuel holds\./,
    );
    expect(blind).not.toMatch(/years|ly/);
    expect(turnLede(ship, 10, "embryos", ship.crew.length, false)).toMatch(
      /^Twenty years to the star\./,
    );
  });
});

describe("what the drive's repair promises", () => {
  const seeing = { drive: DAMAGED, navigation: WORKING };

  // The ship with its crew's trades replaced: one engineer per level given
  // (0.5 or more a journeyman, below an apprentice), the rest medics.
  function crewedWith(ship: Ship, engineers: readonly number[]): Ship {
    const crew = ship.crew.map((person, index) => {
      const level = engineers[index];

      if (level === undefined) {
        return { ...person, skill: { kind: "medicine" as const, level: 0.8 } };
      }

      return { ...person, skill: { kind: "engineering" as const, level } };
    });

    return { ...ship, crew };
  }

  const note = (distance: number, engineers: readonly number[], isLastTurn = false) =>
    driveRepairNote(crewedWith(shipWith({ systems: seeing, distance }), engineers), isLastTurn);
  const PROMISE = "unlocks cruise and push from the turn after it is repaired";
  const APPROACH_NEXT =
    "too late to burn: once it is repaired at this crew's pace, the next turn is the approach, which always coasts";
  const NOT_IN_TIME =
    "too late to burn: at this crew's pace the approach comes before it is repaired";
  const NO_GAIN =
    "too late to arrive sooner: once it is repaired at this crew's pace, no burn reaches the star sooner than coasting";

  test("cruise and push from the turn after it is repaired, while a burn still gains a turn", () => {
    expect(note(40, [0.8])).toBe(PROMISE);
    // A journeyman repairs it this turn: 0.9 ly left, a push arrives in 2, coasting in 3.
    expect(note(13, [0.8])).toBe(PROMISE);
    // An apprentice takes two turns: 1.2 ly left, still a turn to gain.
    expect(note(20, [0.3])).toBe(PROMISE);
  });

  test("a repair done this turn with the approach next, or too close to gain a turn", () => {
    expect(note(8, [0.8])).toBe(APPROACH_NEXT);
    // 0.5 ly left: a push stops at 0.1 ly, then the approach, as coasting would.
    expect(note(9, [0.8])).toBe(NO_GAIN);
  });

  test("a repair that takes the crew more than this turn is judged where it ends", () => {
    // An apprentice's 0.25 a turn: done after two turns of coasting, at 0.4 ly.
    expect(note(12, [0.3])).toBe(APPROACH_NEXT);
    // Done at 0.8 ly: push and coast both reach the star in two.
    expect(note(16, [0.3])).toBe(NO_GAIN);
    // The same 1.2 ly with a journeyman: done this turn, at 0.8 ly.
    expect(note(12, [0.8])).toBe(NO_GAIN);
    // Done only on the approach itself: 0.4 ly after this turn.
    expect(note(8, [0.3])).toBe(NOT_IN_TIME);
    // From 0.6 ly the second turn starts at 0.2 ly: the approach, unfinished.
    expect(note(6, [0.3])).toBe(NOT_IN_TIME);
    // Two apprentices are a journeyman's pace.
    expect(note(12, [0.3, 0.3])).toBe(NO_GAIN);
  });

  test("no engineer, blind or the last turn: the plain promise, or nothing", () => {
    expect(note(8, [])).toBe(PROMISE);
    expect(note(4, [0.8], true)).toBeNull();

    const blind = shipWith({ systems: { drive: DAMAGED, navigation: DAMAGED }, distance: 8 });

    expect(driveRepairNote(crewedWith(blind, [0.8]), false)).toBe(PROMISE);
  });

  test("a repair finished the turn before the approach promises no burn", () => {
    const done: RefitProgress = { system: "drive", progress: 0.5, work: 0.5, gained: 0.5 };

    expect(describeProgress(done, 0.5, false, null, false)).toBe(
      "The crew repaired the drive: it can cruise or push from the next turn.",
    );
    expect(describeProgress(done, 0.5, false, null, true)).toBe(
      "The crew repaired the drive, but no turn before the star is left to burn: the approach always coasts.",
    );
  });
});

describe("the Fuel section with a burn", () => {
  test("a push: its price before the years, and the turns left if the ship coasts after", () => {
    expect(fuelLines(shipWith(), null, "push")).toEqual({
      now: "Fuel 10000 · braking reserve 800",
      years: "The push burns 1000. The twenty years burn 440: rooms 440.",
      after: "After this turn, with the push: 8560, 7760 above the braking reserve.",
      ahead:
        "If the ship coasts after this push, the 8 turns after this one need at least 3520 for standing power, plus what watches and expeditions use. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    });
  });

  test("an expedition and a cruise that leave less than the years need", () => {
    const lines = fuelLines(shipWith({ fuel: 1_000 }), "comet", "cruise");

    expect(lines.years).toBe(
      "The cruise burns 300. The twenty years need 440 (rooms 440); 200 is left after the expedition and the cruise, and the years burn it all.",
    );
    expect(lines.after).toBe(
      "After this turn, with the expedition and the cruise: 0, 800 below the braking reserve. Nothing aboard will be powered in the next watch.",
    );
  });

  test("blind: the turns left are unknown", () => {
    const lines = fuelLines(shipWith({ systems: { drive: DAMAGED, navigation: DAMAGED } }), null);

    expect(lines.ahead).toBe(
      "How many turns are left is unknown until navigation is restored. At the star: 800 for a hard landing, 2600 for a rough one, 4100 for a clean one.",
    );
  });
});

describe("the burn when the target changes", () => {
  test("a burn the expedition leaves enough for stays", () => {
    expect(burnWithExpedition(shipWith({ fuel: 1_500 }), "push", "comet")).toEqual({
      burn: "push",
      note: "",
    });
  });

  test("one it doesn't drops to coast with a note", () => {
    expect(burnWithExpedition(shipWith({ fuel: 1_499 }), "push", "comet")).toEqual({
      burn: "coast",
      note: "Switched from push to coast: with the expedition, the fuel left can't pay for the push.",
    });
  });

  test("clearing the target keeps the burn", () => {
    expect(burnWithExpedition(shipWith({ fuel: 1_499 }), "push", null)).toEqual({
      burn: "push",
      note: "",
    });
  });
});

describe("the drive's report", () => {
  function outcomeWith(burn: Burn, travelled: number, driveFuel: number, ship: Ship): TurnOutcome {
    return { burn, travelled, driveFuel, ship } as TurnOutcome;
  }

  test("seeing: how far the burn went and how far is left", () => {
    const ship = shipWith({ distance: 30 });

    expect(burnLine(outcomeWith("coast", 4, 0, ship))).toBe(
      "The ship coasted: 0.4 ly. 3.0 ly to the star.",
    );
    expect(burnLine(outcomeWith("cruise", 6, 300, ship))).toBe(
      "The drive cruised for 300 fuel: 0.6 ly. 3.0 ly to the star.",
    );
    expect(burnLine(outcomeWith("push", 10, 1_000, ship))).toBe(
      "The drive pushed for 1000 fuel: 1.0 ly. 3.0 ly to the star.",
    );
  });

  test("blind: how far is unknown", () => {
    const ship = shipWith({ systems: { drive: DAMAGED, navigation: DAMAGED } });

    expect(burnLine(outcomeWith("coast", 4, 0, ship))).toBe(
      "The ship coasted; how far is unknown until navigation is restored.",
    );
  });
});

// The screen's sequences, each step through the same calls its handlers and
// memos make (chooseRestore, chooseJob, chooseExpedition, chooseBurn, the
// staged start, heldWith), asserted at each selection.
describe("the turn screen's fall-backs", () => {
  // Run 4's opening on turn 2: the archive room repaired on turn 1, the ray's
  // damage otherwise as it left it (navigation and the drive damaged;
  // engineering, history and doctrine corrupted), feedstock for the drive.
  // Its pods are sound: failing pods are pods.test.ts's.
  const SEED = 4;
  const opening = withSoundPods(afterTheRay(createShip(SEED), SEED));
  const turnTwo: Ship = {
    ...opening,
    distance: 36,
    roomCondition: { ...opening.roomCondition, archive: { status: "online" } },
    resources: { ...opening.resources, feedstock: 40 },
  };
  const archive: Archive = openingArchive(opening);

  function staged(restore: Restore | null): Ship {
    return { ...turnTwo, systems: systemsForTurn(turnTwo, restore) };
  }

  function heldWith(restore: Restore | null): Archive {
    return archiveForTurn(turnTwo, archive, SEED, restoredRecord(restore)).archive;
  }

  test("D2: navigation chosen, the drive planned, the restore switched away and back", () => {
    // 1. Restore navigation: the distance and the ETA show, the drive can be planned.
    let restore: Restore | null = "navigation";
    let plan: RefitPlan | null = null;

    expect(heldWith(restore)).toEqual(archive);
    expect(distanceLine(staged(restore), "coast")).toBe(
      "3.6 ly to the star: 9 turns of coasting, this one included.",
    );
    expect(fuelLines(staged(restore), null).ahead).toMatch(/^The 8 turns after this one need/);
    expect(driveRepairRefusal(staged(restore))).toBeNull();

    // 2. Plan the drive's repair.
    plan = { system: "drive" };
    expect(driveRepairRefusal(staged(restore))).toBeNull();

    // 3. Switch the restore to a manual: the manual is held, the keep count
    // follows ADR 0008, the drive job goes with its note, the screen is blind.
    restore = "manual:engineering";

    let next = planWithRestore(turnTwo, plan, restore);

    plan = next.plan;
    expect(next).toEqual({ plan: null, note: "Unplanned the drive repair: it needs navigation." });
    expect(heldWith(restore)).toContain("manual:engineering");
    expect(heldWith(restore)).toHaveLength(archive.length + 1);
    expect(keepCount(heldWith(restore), turnTwo.bays)).toBe(Math.ceil((archive.length + 1) / 2));
    expect(distanceLine(staged(restore), "coast")).toBe(
      "Navigation is down: the distance to the star is unknown.",
    );
    expect(fuelLines(staged(restore), null).ahead).toMatch(/^How many turns are left is unknown/);
    expect(driveRepairRefusal(staged(restore))).toBe("needs navigation");

    // 4. Switch to none: still blind, no job, nothing more dropped.
    restore = null;
    next = planWithRestore(turnTwo, plan, restore);
    expect(next).toEqual({ plan: null, note: "" });
    expect(heldWith(restore)).toEqual(archive);
    expect(distanceLine(staged(restore), "coast")).toBe(
      "Navigation is down: the distance to the star is unknown.",
    );

    // 5. Back to navigation, reselect the drive, pass.
    restore = "navigation";
    expect(planWithRestore(turnTwo, plan, restore)).toEqual({ plan: null, note: "" });
    expect(driveRepairRefusal(staged(restore))).toBeNull();
    plan = { system: "drive" };

    const outcome = passGeneration(
      turnTwo,
      archive,
      {
        curriculum: evenCurriculum(),
        kept: heldWith(restore).slice(0, keepCount(heldWith(restore), turnTwo.bays)),
        restore,
        refit: plan,
      },
      SEED,
    );

    expect(outcome.navigationRestored).toBe(true);
    expect(outcome.ship.systems.navigation).toEqual(WORKING);
    expect(outcome.refits.some((refit) => "system" in refit)).toBe(true);
    expect(outcome.ship.resources.feedstock).toBe(20);
  });

  test("navigation is still offered after every corrupted record is restored", () => {
    const allRestored: Ship = { ...turnTwo, corrupted: [] };

    expect(planWithRestore(allRestored, null, "navigation")).toEqual({ plan: null, note: "" });
    expect(
      distanceLine({ ...allRestored, systems: systemsForTurn(allRestored, "navigation") }, "coast"),
    ).toBe("3.6 ly to the star: 9 turns of coasting, this one included.");
  });

  describe("D5: the expedition wins over a burn it leaves too little for", () => {
    const driving: Ship = {
      ...turnTwo,
      systems: { drive: WORKING, navigation: WORKING },
      corrupted: [],
    };

    function at(fuel: number): Ship {
      return { ...driving, resources: { ...driving.resources, fuel } };
    }

    test("push drafted at 1499, then the comet: the offer, Fuel and the burn all read coast", () => {
      const ship = at(1_499);
      let burn: Burn = "push";
      let expedition: TargetKind | null = null;

      expect(burnRefusal(ship, burn, expedition)).toBeNull();
      expect(describeLeft(ship, "comet", burn)).toBe(
        "leaves 559 after the years, below the braking reserve; the drive coasts: the expedition leaves too little for the push",
      );

      expedition = "comet";

      const next = burnWithExpedition(ship, burn, expedition);

      burn = next.burn;
      expect(next.note).toBe(
        "Switched from push to coast: with the expedition, the fuel left can't pay for the push.",
      );
      expect(burn).toBe("coast");
      expect(fuelLines(ship, expedition, burn).after).toBe(
        "After this turn, with the expedition: 559, 241 below the braking reserve.",
      );

      const outcome = passGeneration(
        ship,
        [],
        { curriculum: evenCurriculum(), kept: [], expedition, burn },
        SEED,
      );

      expect(outcome.expedition).toBe("comet");
      expect(outcome.travelled).toBe(4);
      expect(outcome.ship.distance).toBe(32);
      expect(outcome.ship.resources.fuel).toBe(559);
    });

    test("at 1500 the push stays", () => {
      const ship = at(1_500);

      expect(burnWithExpedition(ship, "push", "comet")).toEqual({ burn: "push", note: "" });
      expect(fuelLines(ship, "comet", "push").after).toBe(
        "After this turn, with the expedition and the push: 0, 800 below the braking reserve. Nothing aboard will be powered in the next watch.",
      );
    });

    test("the target first, then push: push is refused", () => {
      expect(burnRefusal(at(1_499), "push", "comet")).toBe("needs 1000 fuel");
      expect(burnRefusal(at(1_499), "cruise", "comet")).toBeNull();
    });
  });
});
