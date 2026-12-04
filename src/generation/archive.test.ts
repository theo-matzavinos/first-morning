import { describe, expect, test } from "vitest";

import {
  afterTheRay,
  COAST_DISTANCE,
  createShip,
  type ArchiveRecordId,
  type Person,
  type Ship,
} from "../sim";
import {
  FULL_ARCHIVE,
  keepCount,
  openingArchive,
  restoreRefusal,
  skillReturn,
  type Archive,
} from "./archive";
import { evenCurriculum } from "./curriculum";
import { recoverRecord, turnStart } from "./expedition";
import { cultureLine, restoreNote, waitingSplice } from "./generation-turn";
import { passGeneration, type TurnChoices } from "./turn";
import { withLiveStepsDone, withSoundPods } from "../sim/testing";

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

  test("refused while the archive room is offline, repairing or awaiting commissioning, or once navigation works", () => {
    const opening = afterTheRay(createShip(4), 4);
    const repairing = repaired({
      roomCondition: { ...opening.roomCondition, archive: { status: "repairing", progress: 0.25 } },
    });
    const waiting = repaired({
      roomCondition: { ...opening.roomCondition, archive: { status: "awaiting-commission" } },
    });
    const navigating = repaired({
      systems: { drive: { status: "damaged" }, navigation: { status: "working" } },
    });

    expect(restoreRefusal(opening, "navigation")).toBe("the archive room is offline");
    expect(restoreRefusal(repairing, "navigation")).toBe(
      "the archive room is still being repaired",
    );
    expect(restoreRefusal(waiting, "navigation")).toBe("the archive room awaits commissioning");
    expect(restoreRefusal(navigating, "navigation")).toBe("navigation isn't damaged");
    expect(restoreRefusal(repaired(), "navigation")).toBeNull();

    for (const ship of [opening, repairing, waiting, navigating]) {
      expect(() => passGeneration(ship, HELD, choices(KEEP_TWO, "navigation"), 1)).toThrow(
        "can't restore navigation",
      );
    }
  });

  test("offered after the last corrupted record is restored", () => {
    expect(restoreRefusal(repaired({ corrupted: [] }), "navigation")).toBeNull();
  });

  test("chosen, it awaits its splice: navigation stays damaged this turn and never joins the held archive", () => {
    const ship = repaired();
    const outcome = passGeneration(ship, HELD, choices(KEEP_TWO, "navigation"), 1);

    expect(outcome.restored).toBeNull();
    expect(outcome.ship.systems.navigation).toEqual({ status: "damaged" });
    expect(outcome.ship.restoring).toEqual({ record: "navigation", spliced: false });
    expect(outcome.ship.corrupted).toEqual(ship.corrupted);
    expect(outcome.forgotten).toEqual(["earth-culture"]);

    // The next watch's splice brings navigation back and ends the restore.
    const spliced = withLiveStepsDone(outcome.ship);

    expect(spliced.systems.navigation).toEqual({ status: "working" });
    expect(spliced.restoring).toBeNull();
    expect(turnStart(spliced, outcome.archive, 2).archive).toEqual(outcome.archive);
  });

  test("the drive can be planned the turn after the nav record's splice, not the turn it is restored", () => {
    const ship = repaired();

    expect(() =>
      passGeneration(
        ship,
        HELD,
        { ...choices(KEEP_TWO, "navigation"), refit: { system: "drive" } },
        1,
      ),
    ).toThrow("can't repair the drive: needs navigation");

    const restored = passGeneration(ship, HELD, choices(KEEP_TWO, "navigation"), 1);
    const plan = { ...choices(["manual:medicine"], null), refit: { system: "drive" } } as const;

    expect(() => passGeneration(restored.ship, restored.archive, plan, 2)).toThrow(
      "can't repair the drive: needs navigation",
    );

    const next = passGeneration(withLiveStepsDone(restored.ship), restored.archive, plan, 2);

    expect(next.ship.systems.drive.status).not.toBe("damaged");
  });
});

describe("restoring a corrupted record", () => {
  test("refused while the archive room is offline, repairing or awaiting commissioning, or for a record that isn't corrupted", () => {
    const opening = withSoundPods(afterTheRay(createShip(4), 4));
    const repairing = repaired({
      roomCondition: { ...opening.roomCondition, archive: { status: "repairing", progress: 0.25 } },
    });
    const waiting = repaired({
      roomCondition: { ...opening.roomCondition, archive: { status: "awaiting-commission" } },
    });

    expect(restoreRefusal(opening, "manual:history")).toBe("the archive room is offline");
    expect(restoreRefusal(repairing, "manual:history")).toBe(
      "the archive room is still being repaired",
    );
    expect(restoreRefusal(waiting, "manual:history")).toBe("the archive room awaits commissioning");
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

  test("one at a time: refused while another awaits its splice", () => {
    const history = repaired({ restoring: { record: "manual:history", spliced: false } });
    const navigation = repaired({ restoring: { record: "navigation", spliced: false } });

    expect(restoreRefusal(history, "manual:doctrine")).toBe("the history manual awaits its splice");
    expect(restoreRefusal(history, "navigation")).toBe("the history manual awaits its splice");
    expect(restoreRefusal(navigation, "manual:doctrine")).toBe(
      "the navigation record awaits its splice",
    );
    expect(() =>
      passGeneration(history, HELD, choices(["manual:medicine", "earth-culture"], "navigation"), 1),
    ).toThrow("can't restore navigation: the history manual awaits its splice");
  });

  test("on the approach no watch follows to splice it, so none is chosen", () => {
    const approach = repaired({ distance: COAST_DISTANCE });

    expect(restoreRefusal(approach, "manual:history")).toBe("no watch follows to splice it");
    expect(restoreRefusal(approach, "navigation")).toBe("no watch follows to splice it");
  });

  test("chosen, it stays corrupted and out of the archive until its splice; a probe never finds it", () => {
    const ship = repaired();
    const outcome = passGeneration(
      ship,
      HELD,
      choices(["manual:medicine", "manual:agriculture"], "manual:history"),
      1,
    );

    expect(outcome.restored).toBeNull();
    expect(outcome.archive).toEqual(["manual:medicine", "manual:agriculture"]);
    expect(outcome.teaching.history.manual).toBe(false);
    expect(outcome.ship.corrupted).toEqual(ship.corrupted);
    expect(outcome.ship.restoring).toEqual({ record: "manual:history", spliced: false });

    const probing = { ...outcome.ship, recoveredRecord: true };

    for (let seed = 1; seed <= 40; seed += 1) {
      expect(turnStart(probing, outcome.archive, seed).recovered).not.toBe("manual:history");
    }

    // A splice missed last watch carries on, still waiting.
    const missed = passGeneration(
      outcome.ship,
      outcome.archive,
      choices(["manual:medicine"], null),
      2,
    );

    expect(missed.ship.restoring).toEqual({ record: "manual:history", spliced: false });
    expect(missed.restored).toBeNull();
  });

  test("spliced last watch, it joins as the next turn starts, in archive order", () => {
    const spliced = repaired({ restoring: { record: "manual:doctrine", spliced: true } });
    const start = turnStart(spliced, HELD, 1);

    expect(start.archive).toEqual([
      "manual:medicine",
      "manual:agriculture",
      "manual:doctrine",
      "earth-culture",
    ]);
    expect(start.recovered).toBeNull();
    expect(start.restored).toBe("manual:doctrine");
    expect(start.ship.corrupted).toEqual(["manual:engineering", "manual:history"]);
    expect(start.ship.restoring).toBeNull();
    // The incoming ship is untouched.
    expect(spliced.corrupted).toContain("manual:doctrine");

    // Not yet spliced, nothing joins and the ship is as it came.
    const waiting = repaired({ restoring: { record: "manual:doctrine", spliced: false } });

    expect(turnStart(waiting, HELD, 1)).toEqual({
      archive: HELD,
      recovered: null,
      restored: null,
      ship: waiting,
    });
  });

  test("a probe never finds a corrupted record: with nothing truly lost it brings nothing, and the spliced record still joins", () => {
    const ship = repaired({
      recoveredRecord: true,
      restoring: { record: "manual:history", spliced: true },
    });

    expect(recoverRecord(ship, HELD, 1)).toEqual({ archive: HELD, recovered: null });
    expect(turnStart(ship, HELD, 1)).toMatchObject({
      archive: ["manual:medicine", "manual:agriculture", "manual:history", "earth-culture"],
      recovered: null,
      restored: "manual:history",
    });
  });

  test("a probe and a spliced record in one turn: the probe brings a truly lost record and both join", () => {
    const ship = repaired({
      recoveredRecord: true,
      restoring: { record: "manual:doctrine", spliced: true },
    });
    const held: Archive = ["manual:medicine"];

    for (let seed = 1; seed <= 20; seed += 1) {
      const turn = turnStart(ship, held, seed);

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

  test("the admitted record counts toward the keep, teaches if kept and leaves the corrupted set", () => {
    const ship = repaired({ restoring: { record: "manual:history", spliced: true } });

    expect(keepCount(turnStart(ship, HELD, 1).archive, ship.bays)).toBe(2);

    const kept = passGeneration(
      ship,
      HELD,
      choices(["manual:medicine", "manual:history"], null),
      1,
    );

    expect(kept.restored).toBe("manual:history");
    expect(kept.archive).toEqual(["manual:medicine", "manual:history"]);
    expect(kept.teaching.history.manual).toBe(true);
    expect(kept.ship.corrupted).toEqual(["manual:engineering", "manual:doctrine"]);
    expect(kept.ship.restoring).toBeNull();
    expect(kept.forgotten).toEqual(["manual:agriculture", "earth-culture"]);
  });

  test("an admission that raises the keep count lets the turn keep one more", () => {
    // Two held keep one; with the admitted record, three held keep two.
    const ship = repaired({ restoring: { record: "manual:history", spliced: true } });
    const two: Archive = ["manual:medicine", "manual:agriculture"];

    expect(keepCount(two, ship.bays)).toBe(1);

    const outcome = passGeneration(
      ship,
      two,
      choices(["manual:medicine", "manual:history"], null),
      1,
    );

    expect(outcome.archive).toEqual(["manual:medicine", "manual:history"]);
    expect(outcome.forgotten).toEqual(["manual:agriculture"]);
  });

  test("the admission frees the restore that turn: another is accepted, the admitted one refused", () => {
    const ship = repaired({ restoring: { record: "manual:history", spliced: true } });
    const keep = ["manual:medicine", "manual:history"] as const;

    // Raw, the incoming ship still shows the spliced record corrupted.
    expect(restoreRefusal(turnStart(ship, HELD, 1).ship, "manual:doctrine")).toBeNull();

    const next = passGeneration(ship, HELD, choices([...keep], "manual:doctrine"), 1);

    expect(next.restored).toBe("manual:history");
    expect(next.ship.restoring).toEqual({ record: "manual:doctrine", spliced: false });
    expect(next.ship.corrupted).toEqual(["manual:engineering", "manual:doctrine"]);
    expect(() => passGeneration(ship, HELD, choices([...keep], "manual:history"), 1)).toThrow(
      "can't restore manual:history: manual:history isn't corrupted",
    );
  });

  test("on the approach a record spliced in the last watch still joins", () => {
    const ship = repaired({
      distance: COAST_DISTANCE,
      restoring: { record: "manual:history", spliced: true },
    });
    const outcome = passGeneration(
      ship,
      HELD,
      choices(["manual:medicine", "manual:history"], null),
      1,
    );

    expect(outcome.restored).toBe("manual:history");
    expect(outcome.archive).toContain("manual:history");
    expect(outcome.ship.restoring).toBeNull();
  });

  test("dropped, it is lost like any other record, and a probe may find it later", () => {
    const ship = repaired({ restoring: { record: "manual:history", spliced: true } });
    const dropped = passGeneration(
      ship,
      HELD,
      choices(["manual:medicine", "manual:agriculture"], null),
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
    expect(cultureLine(["earth-culture"], { corrupted: [], restoring: null }, false)).toBe(
      "The archive still holds Earth's songs.",
    );
    expect(
      cultureLine(["manual:medicine"], { corrupted: ["earth-culture"], restoring: null }, false),
    ).toBe("Earth's songs are still corrupted from the ray; the archive can restore them.");
    expect(
      cultureLine(["manual:medicine"], { corrupted: ["manual:history"], restoring: null }, false),
    ).toBe("Nobody aboard remembers Earth's music now.");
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

    expect(cultureLine(outcome.archive, outcome.ship, false)).toBe(
      "Earth's songs are still corrupted from the ray; the archive can restore them.",
    );
  });
});

describe("the last turn offers no later restore", () => {
  test("a corrupted Earth culture after the last turn isn't called restorable", () => {
    expect(
      cultureLine(["manual:medicine"], { corrupted: ["earth-culture"], restoring: null }, true),
    ).toBe("Earth's songs are still corrupted from the ray.");
  });

  // docs/adr/0014: the approach refuses a new restore, but a splice already
  // waiting can still finish in the last watch and join the approach's keep.
  test("before the approach a corrupted Earth culture isn't called restorable, unless its splice waits", () => {
    const corrupted: ArchiveRecordId[] = ["earth-culture"];

    expect(cultureLine(["manual:medicine"], { corrupted, restoring: null }, false, true)).toBe(
      "Earth's songs are still corrupted from the ray; the approach that follows can't restore them.",
    );
    expect(
      cultureLine(
        ["manual:medicine"],
        { corrupted, restoring: { record: "earth-culture", spliced: false } },
        false,
        true,
      ),
    ).toBe(
      "Earth's songs are still corrupted from the ray; their record awaits its splice in the next watch.",
    );
    expect(
      cultureLine(
        ["manual:medicine"],
        { corrupted, restoring: { record: "earth-culture", spliced: false } },
        false,
      ),
    ).toBe(
      "Earth's songs are still corrupted from the ray; their record awaits its splice in the next watch.",
    );
  });

  test("with the archive room offline, before and on the last turn", () => {
    const opening = afterTheRay(createShip(2), 2);
    const reason = restoreRefusal(opening, "earth-culture");

    expect(restoreNote(opening, reason, false)).toBe(
      "The archive room is offline: repair it to restore a record. Until then navigation stays down and the drive can't be repaired; corrupted records wait outside the archive's decay: they can't teach, and nothing more is lost.",
    );
    expect(restoreNote(opening, reason, true)).toBe(
      "No watch follows to splice a restored record: the corrupted records reach the star unreadable.",
    );
  });

  test("on the approach no watch follows to splice a restore, whatever the archive room", () => {
    const approach = repaired({ distance: COAST_DISTANCE });
    const reason = restoreRefusal(approach, "manual:history");

    expect(reason).toBe("no watch follows to splice it");
    expect(restoreNote(approach, reason, true)).toBe(
      "No watch follows to splice a restored record: the corrupted records reach the star unreadable.",
    );

    const blindOnly = repaired({ distance: COAST_DISTANCE, corrupted: [] });

    expect(restoreNote(blindOnly, restoreRefusal(blindOnly, "navigation"), true)).toBe(
      "No watch follows to splice a restored record.",
    );
  });

  test("a restore whose splice the last watch missed says so, before and on the approach", () => {
    const missed = repaired({ restoring: { record: "navigation", spliced: false } });
    const reason = restoreRefusal(missed, "manual:history");

    expect(reason).toBe("the navigation record awaits its splice");
    expect(restoreNote(missed, reason, false)).toBe(
      "The navigation record still awaits its splice: last watch's crew didn't get to it. It awaits its splice in the next watch; until then no other record can be restored.",
    );

    // The raw rule names the outstanding restore before the approach.
    const approach = { ...missed, distance: COAST_DISTANCE };

    expect(restoreRefusal(approach, "manual:history")).toBe(
      "the navigation record awaits its splice",
    );
    expect(restoreNote(approach, restoreRefusal(approach, "manual:history"), true)).toBe(
      "The navigation record still awaits its splice: last watch's crew didn't get to it. No watch follows to splice it.",
    );
  });
});

describe("the restore note with navigation", () => {
  const working = { status: "working" } as const;

  test("navigation damaged and records corrupted: both sentences", () => {
    expect(restoreNote(repaired(), null, false)).toBe(
      "A restored navigation record waits for a historian to splice it in the next watch: then navigation works, the distance shows, and the drive's repair no longer waits for it. A restored record waits for a historian to splice it in the next watch, and joins the archive as the turn after it starts. The rest stay corrupted, outside the archive's decay: they can't teach, and nothing more is lost.",
    );
  });

  test("navigation damaged after every record is restored: only navigation's sentence", () => {
    const ship = repaired({ corrupted: [] });

    expect(restoreNote(ship, null, false)).toBe(
      "A restored navigation record waits for a historian to splice it in the next watch: then navigation works, the distance shows, and the drive's repair no longer waits for it.",
    );
  });

  test("navigation working: the records' sentences alone", () => {
    const ship = repaired();
    const seeing = { ...ship, systems: { ...ship.systems, navigation: working } };

    expect(restoreNote(seeing, null, false)).toBe(
      "A restored record waits for a historian to splice it in the next watch, and joins the archive as the turn after it starts. The rest stay corrupted, outside the archive's decay: they can't teach, and nothing more is lost.",
    );
  });

  test("the archive room under repair or awaiting commissioning, only navigation left: when it can be restored", () => {
    const ship = repaired({ corrupted: [] });
    const repairing = {
      ...ship,
      roomCondition: { ...ship.roomCondition, archive: { status: "repairing", progress: 0.25 } },
    } satisfies Ship;
    const waiting = {
      ...ship,
      roomCondition: { ...ship.roomCondition, archive: { status: "awaiting-commission" } },
    } satisfies Ship;

    expect(restoreNote(repairing, restoreRefusal(repairing, "navigation"), false)).toBe(
      "The archive room is still being repaired: a record can be restored once its repair is done and an engineer commissions it. Until then navigation stays down and the drive can't be repaired.",
    );
    expect(restoreNote(waiting, restoreRefusal(waiting, "navigation"), false)).toBe(
      "The archive room awaits commissioning: a record can be restored once an engineer commissions it in the next watch. Until then navigation stays down and the drive can't be repaired.",
    );
    expect(restoreNote(repairing, restoreRefusal(repairing, "navigation"), true)).toBe(
      "No watch follows to splice a restored record.",
    );
  });
});

describe("the report's restore awaiting its splice", () => {
  const before = repaired();
  const chosen = repaired({ restoring: { record: "manual:history", spliced: false } });

  test("chosen this turn, it awaits the next watch, or reaches the star", () => {
    expect(waitingSplice(before, chosen, false)).toBe(
      "The history manual awaits its splice in the next watch.",
    );
    expect(waitingSplice(before, chosen, true)).toBe(
      "The history manual reaches the star awaiting its splice.",
    );

    const nav = repaired({ restoring: { record: "navigation", spliced: false } });

    expect(waitingSplice(before, nav, false)).toBe(
      "The navigation record awaits its splice in the next watch.",
    );
  });

  test("carried from a watch that missed it, it says so", () => {
    expect(waitingSplice(chosen, chosen, false)).toBe(
      "The history manual still awaits its splice: last watch's crew didn't get to it. It awaits its splice in the next watch.",
    );
    expect(waitingSplice(chosen, chosen, true)).toBe(
      "The history manual still awaits its splice: last watch's crew didn't get to it. No watch follows to splice it.",
    );

    // A record spliced last watch joined; one chosen after it is new.
    const spliced = repaired({ restoring: { record: "manual:doctrine", spliced: true } });

    expect(waitingSplice(spliced, chosen, false)).toBe(
      "The history manual awaits its splice in the next watch.",
    );
  });

  test("nothing restoring, or a splice already done, has no line", () => {
    expect(waitingSplice(before, repaired(), false)).toBeNull();
    expect(
      waitingSplice(
        before,
        repaired({ restoring: { record: "earth-culture", spliced: true } }),
        false,
      ),
    ).toBeNull();
  });
});
