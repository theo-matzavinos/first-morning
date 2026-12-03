import { describe, expect, test } from "vitest";

import { afterTheRay, createShip, type Person, type Ship } from "../sim";
import {
  FULL_ARCHIVE,
  keepCount,
  openingArchive,
  restoreRefusal,
  skillReturn,
  systemsForTurn,
  type Archive,
} from "./archive";
import { evenCurriculum } from "./curriculum";
import { archiveForTurn, recoverRecord } from "./expedition";
import { cultureLine, restoreNote } from "./generation-turn";
import { passGeneration, type TurnChoices } from "./turn";
import { withSoundPods } from "../sim/testing";

// Run 4's opening (engineering, history and doctrine corrupted) with the
// archive room repaired, as a turn after its repair would start.
function repaired(changes: Partial<Ship> = {}): Ship {
  const opening = withSoundPods(afterTheRay(createShip(4), 4));

  return {
    ...opening,
    roomCondition: { ...opening.roomCondition, archive: { status: "online" } },
    ...changes,
  };
}

const HELD: Archive = ["manual:medicine", "manual:agriculture", "earth-culture"];

function choices(kept: TurnChoices["kept"], restore: TurnChoices["restore"]): TurnChoices {
  return { curriculum: evenCurriculum(), kept, restore };
}

describe("openingArchive", () => {
  test.each([1, 5, 42, 164])("seed %i: holds every record the ray left whole", (seed) => {
    const ship = afterTheRay(createShip(seed), seed);
    const held = openingArchive(ship);

    expect(held).toHaveLength(3);

    for (const record of held) {
      expect(ship.corrupted).not.toContain(record);
    }

    expect(new Set([...held, ...ship.corrupted])).toEqual(new Set(FULL_ARCHIVE));
  });

  test("an undamaged ship holds the full archive", () => {
    expect(openingArchive(createShip(5))).toEqual(FULL_ARCHIVE);
  });
});

describe("restoring the navigation record", () => {
  const KEEP_TWO: TurnChoices["kept"] = ["manual:medicine", "manual:agriculture"];

  test("refused while the archive room is offline or repairing, or once navigation works", () => {
    const opening = afterTheRay(createShip(4), 4);
    const repairing = repaired({
      roomCondition: { ...opening.roomCondition, archive: { status: "repairing", progress: 0.25 } },
    });
    const navigating = repaired({
      systems: { drive: { status: "damaged" }, navigation: { status: "working" } },
    });

    expect(restoreRefusal(opening, "navigation")).toBe("the archive room is offline");
    expect(restoreRefusal(repairing, "navigation")).toBe(
      "the archive room is still being repaired",
    );
    expect(restoreRefusal(navigating, "navigation")).toBe("navigation isn't damaged");
    expect(restoreRefusal(repaired(), "navigation")).toBeNull();

    for (const ship of [opening, repairing, navigating]) {
      expect(() => passGeneration(ship, HELD, choices(KEEP_TWO, "navigation"), 1)).toThrow(
        "can't restore navigation",
      );
    }
  });

  test("offered after the last corrupted record is restored", () => {
    expect(restoreRefusal(repaired({ corrupted: [] }), "navigation")).toBeNull();
  });

  test("brings navigation back as the turn starts and never joins the held archive", () => {
    const ship = repaired();
    const outcome = passGeneration(ship, HELD, choices(KEEP_TWO, "navigation"), 1);

    expect(systemsForTurn(ship, "navigation").navigation).toEqual({ status: "working" });
    expect(systemsForTurn(ship, "manual:history")).toBe(ship.systems);
    expect(outcome.navigationRestored).toBe(true);
    expect(outcome.restored).toBeNull();
    expect(outcome.ship.systems.navigation).toEqual({ status: "working" });
    expect(outcome.ship.corrupted).toEqual(ship.corrupted);
    expect(outcome.forgotten).toEqual(["earth-culture"]);
  });

  test("the drive can be planned in the turn navigation comes back, and not without it", () => {
    const ship = repaired();
    const withNavigation = passGeneration(
      ship,
      HELD,
      { ...choices(KEEP_TWO, "navigation"), refit: { system: "drive" } },
      1,
    );

    expect(withNavigation.ship.systems.drive.status).not.toBe("damaged");
    expect(() =>
      passGeneration(
        ship,
        HELD,
        { ...choices(KEEP_TWO, "manual:history"), refit: { system: "drive" } },
        1,
      ),
    ).toThrow("can't repair the drive: needs navigation");
  });
});

describe("restoring a corrupted record", () => {
  test("refused while the archive room is offline or repairing, or for a record that isn't corrupted", () => {
    const opening = withSoundPods(afterTheRay(createShip(4), 4));
    const repairing = repaired({
      roomCondition: { ...opening.roomCondition, archive: { status: "repairing", progress: 0.25 } },
    });

    expect(restoreRefusal(opening, "manual:history")).toBe("the archive room is offline");
    expect(restoreRefusal(repairing, "manual:history")).toBe(
      "the archive room is still being repaired",
    );
    expect(restoreRefusal(repaired(), "manual:medicine")).toBe("manual:medicine isn't corrupted");
    expect(restoreRefusal(repaired(), "manual:history")).toBeNull();
    expect(() =>
      passGeneration(
        opening,
        HELD,
        choices(["manual:medicine", "manual:agriculture"], "manual:history"),
        1,
      ),
    ).toThrow("can't restore manual:history: the archive room is offline");
  });

  test("without a probe: the restored record joins as the turn starts, in archive order", () => {
    expect(archiveForTurn(repaired(), HELD, 1, "manual:doctrine")).toEqual({
      archive: ["manual:medicine", "manual:agriculture", "manual:doctrine", "earth-culture"],
      recovered: null,
      restored: "manual:doctrine",
    });
    expect(archiveForTurn(repaired(), HELD, 1)).toEqual({
      archive: HELD,
      recovered: null,
      restored: null,
    });
  });

  test("a probe never finds a corrupted record: with nothing truly lost it brings nothing, and the restore still joins", () => {
    const ship = repaired({ recoveredRecord: true });

    expect(recoverRecord(ship, HELD, 1)).toEqual({ archive: HELD, recovered: null });
    expect(archiveForTurn(ship, HELD, 1, "manual:history")).toEqual({
      archive: ["manual:medicine", "manual:agriculture", "manual:history", "earth-culture"],
      recovered: null,
      restored: "manual:history",
    });
  });

  test("a probe and a restore in one turn: the probe brings a truly lost record and both join", () => {
    const ship = repaired({ recoveredRecord: true });
    const held: Archive = ["manual:medicine"];

    for (let seed = 1; seed <= 20; seed += 1) {
      const turn = archiveForTurn(ship, held, seed, "manual:doctrine");

      expect(["manual:agriculture", "earth-culture"]).toContain(turn.recovered);
      expect(turn.archive).toEqual(
        FULL_ARCHIVE.filter(
          (record) =>
            record === "manual:medicine" ||
            record === "manual:doctrine" ||
            record === turn.recovered,
        ),
      );
    }
  });

  test("the restored record counts toward the keep, teaches if kept and leaves the corrupted set", () => {
    const ship = repaired();

    expect(keepCount(archiveForTurn(ship, HELD, 1, "manual:history").archive, ship.bays)).toBe(2);

    const kept = passGeneration(
      ship,
      HELD,
      choices(["manual:medicine", "manual:history"], "manual:history"),
      1,
    );

    expect(kept.restored).toBe("manual:history");
    expect(kept.archive).toEqual(["manual:medicine", "manual:history"]);
    expect(kept.teaching.history.manual).toBe(true);
    expect(kept.ship.corrupted).toEqual(["manual:engineering", "manual:doctrine"]);
    expect(kept.forgotten).toEqual(["manual:agriculture", "earth-culture"]);
  });

  test("a restore that raises the keep count lets the turn keep one more", () => {
    // Two held keep one; with the restore, three held keep two.
    const ship = repaired();
    const two: Archive = ["manual:medicine", "manual:agriculture"];

    expect(keepCount(two, ship.bays)).toBe(1);

    const outcome = passGeneration(
      ship,
      two,
      choices(["manual:medicine", "manual:history"], "manual:history"),
      1,
    );

    expect(outcome.archive).toEqual(["manual:medicine", "manual:history"]);
    expect(outcome.forgotten).toEqual(["manual:agriculture"]);
  });

  test("dropped, it is lost like any other record, and a probe may find it later", () => {
    const ship = repaired();
    const dropped = passGeneration(
      ship,
      HELD,
      choices(["manual:medicine", "manual:agriculture"], "manual:history"),
      1,
    );

    expect(dropped.forgotten).toContain("manual:history");
    expect(dropped.ship.corrupted).toEqual(["manual:engineering", "manual:doctrine"]);

    const later = { ...dropped.ship, recoveredRecord: true };
    const found = new Set<string>();

    for (let seed = 1; seed <= 40; seed += 1) {
      const recovered = recoverRecord(later, dropped.archive, seed).recovered;

      if (recovered !== null) {
        found.add(recovered);
      }
    }

    expect(found).toContain("manual:history");
    expect(found).not.toContain("manual:engineering");
    expect(found).not.toContain("manual:doctrine");
  });
});

describe("skillReturn", () => {
  function person(id: Person["id"], level: number): Person {
    const template = createShip(4).crew[0];

    if (template === undefined) {
      throw new Error("the ship has no crew");
    }

    return { ...template, id, skill: { kind: "engineering", level } };
  }

  const sleeper = person("crew-11", 0.8);
  const trained = person("crew-3", 0.56);

  test("a journeyman trained this turn by a kept manual credits the manual, not a sleeper", () => {
    const after = { crew: [trained], archive: ["manual:engineering"] as Archive };

    expect(skillReturn("engineering", after, [])).toBe("manual");
  });

  test("a living woken journeyman credits the sleeper, and the manual too when it is kept", () => {
    expect(skillReturn("engineering", { crew: [sleeper], archive: [] }, [sleeper])).toBe("sleeper");
    expect(
      skillReturn("engineering", { crew: [sleeper], archive: ["manual:engineering"] }, [sleeper]),
    ).toBe("both");
  });

  test("a woken sleeper who died leaves only the journeyman they trained", () => {
    expect(skillReturn("engineering", { crew: [trained], archive: [] }, [sleeper])).toBe("trained");
  });

  test("a woken sleeper below journeyman, or in another skill, isn't credited", () => {
    const apprentice = person("crew-11", 0.4);
    const after = { crew: [apprentice, trained], archive: ["manual:engineering"] as Archive };

    expect(skillReturn("engineering", after, [apprentice])).toBe("manual");

    const medic: Person = { ...sleeper, skill: { kind: "medicine", level: 0.8 } };
    const withMedic = { crew: [medic, trained], archive: ["manual:engineering"] as Archive };

    expect(skillReturn("engineering", withMedic, [medic])).toBe("manual");
  });
});

describe("cultureLine", () => {
  test("Earth culture held, still corrupted, or gone", () => {
    expect(cultureLine(["earth-culture"], [], false)).toBe(
      "The archive still holds Earth's songs.",
    );
    expect(cultureLine(["manual:medicine"], ["earth-culture"], false)).toBe(
      "Earth's songs are still corrupted from the ray; the archive can restore them.",
    );
    expect(cultureLine(["manual:medicine"], ["manual:history"], false)).toBe(
      "Nobody aboard remembers Earth's music now.",
    );
  });

  test("a turn that can't restore yet leaves a corrupted Earth culture restorable, not forgotten", () => {
    // Run 2's opening corrupts Earth culture; on turn 1 the archive room is offline.
    const ship = withSoundPods(afterTheRay(createShip(2), 2));

    expect(ship.corrupted).toContain("earth-culture");

    const held = openingArchive(ship);
    const outcome = passGeneration(
      ship,
      held,
      choices(held.slice(0, keepCount(held, ship.bays)), null),
      2,
    );

    expect(cultureLine(outcome.archive, outcome.ship.corrupted, false)).toBe(
      "Earth's songs are still corrupted from the ray; the archive can restore them.",
    );
  });
});

describe("the last turn offers no later restore", () => {
  test("a corrupted Earth culture after the last turn isn't called restorable", () => {
    expect(cultureLine(["manual:medicine"], ["earth-culture"], true)).toBe(
      "Earth's songs are still corrupted from the ray.",
    );
  });

  test("with the archive room offline on the last turn, the note says no turn is left", () => {
    const opening = afterTheRay(createShip(2), 2);
    const reason = restoreRefusal(opening, "earth-culture");

    expect(restoreNote(opening, reason, false)).toBe(
      "The archive room is offline: repair it to restore a record. Until then navigation stays down and the drive can't be repaired; corrupted records wait outside the archive's decay: they can't teach, and nothing more is lost.",
    );
    expect(restoreNote(opening, reason, true)).toBe(
      "The archive room is offline, and no turn is left to restore a record: the corrupted records reach the star unreadable.",
    );
  });

  test("with the archive room online on the last turn, the rest reach the star corrupted", () => {
    expect(restoreNote(repaired(), null, true)).toBe(
      "The navigation record brings navigation back now: the distance shows. A restored record joins the archive now and counts toward this turn's keep; a restored manual teaches if kept. The rest reach the star corrupted.",
    );
  });
});

describe("the restore note with navigation", () => {
  const working = { status: "working" } as const;

  test("navigation damaged and records corrupted: both sentences", () => {
    expect(restoreNote(repaired(), null, false)).toBe(
      "The navigation record brings navigation back now: the distance shows, and from this turn the drive's repair no longer waits for navigation. A restored record joins the archive now and counts toward this turn's keep; a restored manual teaches if kept. The rest stay corrupted, outside the archive's decay: they can't teach, and nothing more is lost.",
    );
  });

  test("navigation damaged after every record is restored: only navigation's sentence", () => {
    const ship = repaired({ corrupted: [] });

    expect(restoreNote(ship, null, false)).toBe(
      "The navigation record brings navigation back now: the distance shows, and from this turn the drive's repair no longer waits for navigation.",
    );
  });

  test("navigation working: the records' sentences alone", () => {
    const ship = repaired();
    const seeing = { ...ship, systems: { ...ship.systems, navigation: working } };

    expect(restoreNote(seeing, null, false)).toBe(
      "A restored record joins the archive now and counts toward this turn's keep; a restored manual teaches if kept. The rest stay corrupted, outside the archive's decay: they can't teach, and nothing more is lost.",
    );
  });

  test("the archive room under repair, only navigation left: when it can be restored", () => {
    const ship = repaired({ corrupted: [] });
    const repairing = {
      ...ship,
      roomCondition: { ...ship.roomCondition, archive: { status: "repairing", progress: 0.25 } },
    } satisfies Ship;
    const reason = restoreRefusal(repairing, "navigation");

    expect(restoreNote(repairing, reason, false)).toBe(
      "The archive room is still being repaired: a record can be restored once its repair is done. Until then navigation stays down and the drive can't be repaired.",
    );
    expect(restoreNote(repairing, reason, true)).toBe(
      "The archive room is still being repaired, and no turn is left to restore the navigation record.",
    );
  });
});
