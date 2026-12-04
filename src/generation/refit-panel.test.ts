import { describe, expect, test } from "vitest";

import { afterTheRay, createShip, type Ship } from "../sim";
import {
  describeProgress,
  missedWork,
  moduleJobRefusal,
  refitNote,
  repairNote,
} from "./refit-panel";

describe("what a refit option changes for later turns", () => {
  test("a capacity module names the fuel and the life support places it adds to every later turn", () => {
    expect(refitNote("hydroponics-bay", false)).toBe(
      "+120 fuel a turn and +3 life support places, once built and commissioned",
    );
    expect(refitNote("air-scrubber", false)).toBe(
      "+80 fuel a turn and +2 life support places, once built and commissioned",
    );
  });

  test("a module that draws nothing and adds no place has no note", () => {
    expect(refitNote("school", false)).toBeNull();
    expect(refitNote("archive-vault", false)).toBeNull();
  });

  test("the last turn shows no note: no turn follows", () => {
    expect(refitNote("hydroponics-bay", true)).toBeNull();
    expect(refitNote("air-scrubber", true)).toBeNull();
  });
});

describe("why a module can't be this turn's job", () => {
  function fullBays(feedstock: number): Ship {
    const opening = afterTheRay(createShip(1), 1);

    return {
      ...opening,
      resources: { ...opening.resources, feedstock },
      bays: {
        "bay-1": { status: "built", module: "air-scrubber" },
        "bay-2": { status: "built", module: "hydroponics-bay" },
        "bay-3": { status: "refitting", module: "archive-vault", progress: 0.5 },
      },
    };
  }

  test("with every bay in use, an unplaced module names the bays, not the feedstock", () => {
    expect(moduleJobRefusal(fullBays(20), "school")).toBe("every bay is in use");
  });

  test("a module already built or under way says so, even with every bay in use", () => {
    expect(moduleJobRefusal(fullBays(20), "air-scrubber")).toBe("already built");
    expect(moduleJobRefusal(fullBays(20), "archive-vault")).toBe("already under way");
  });

  test("with a bay free, feedstock is the reason", () => {
    const ship = afterTheRay(createShip(1), 1);

    expect(moduleJobRefusal(ship, "school")).toBe("needs 60 feedstock");
  });
});

describe("a stalled job's reason", () => {
  const room = { roomId: "medbay", progress: 0, work: 1, gained: 0 } as const;
  const bay = { bayId: "bay-1", module: "school", progress: 0, work: 1, gained: 0 } as const;
  const drive = { system: "drive", progress: 0, work: 0.5, gained: 0 } as const;

  test("with no engineers aboard, says so", () => {
    expect(describeProgress(room, 0)).toBe(
      "The repair of the medbay stalled: there were no engineers aboard when the turn began.",
    );
  });

  test("a given reason replaces it for a room, a bay and the drive", () => {
    expect(describeProgress(room, 0, false, "they were kept apart")).toBe(
      "The repair of the medbay stalled: they were kept apart.",
    );
    expect(describeProgress(bay, 0, false, "they were kept apart")).toBe(
      "The school refit in bay 1 stalled: they were kept apart.",
    );
    expect(describeProgress(drive, 0, false, "they were kept apart")).toBe(
      "The drive's repair stalled: they were kept apart.",
    );
  });
});

describe("the archive's repair and the navigation record", () => {
  test("its option and its report name the navigation record beside the corrupted ones", () => {
    expect(repairNote("archive", false)).toBe(
      "lets the archive restore one corrupted record or the navigation record a turn, once repaired and commissioned",
    );
    expect(
      describeProgress({ roomId: "archive", progress: 0.5, work: 0.5, gained: 0.5 }, 0.5),
    ).toBe(
      "The crew repaired the archive: once commissioned in the next watch, it can restore one corrupted record or the navigation record a turn.",
    );
  });

  // docs/adr/0014: the approach refuses a new restore.
  test("repaired before the approach, its report promises no restore", () => {
    const archive = { roomId: "archive", progress: 0.5, work: 0.5, gained: 0.5 } as const;

    expect(describeProgress(archive, 0.5, false, null, true)).toBe(
      "The crew repaired the archive: it awaits commissioning in the next watch, but the approach that follows can't restore anything.",
    );
    expect(
      describeProgress(
        { roomId: "medbay", progress: 0.5, work: 0.5, gained: 0.5 },
        0.5,
        false,
        null,
        true,
      ),
    ).toBe(
      "The crew repaired the medbay: once commissioned in the next watch, +2 life support places.",
    );
  });
});

describe("work the last watch didn't commission", () => {
  test("each waiting job is named as missed, bays, rooms then the drive", () => {
    const opening = afterTheRay(createShip(2), 2);
    const missed: Ship = {
      ...opening,
      bays: {
        "bay-1": { status: "built", module: "school" },
        "bay-2": { status: "awaiting-commission", module: "air-scrubber" },
        "bay-3": { status: "refitting", module: "archive-vault", progress: 0.5 },
      },
      roomCondition: { ...opening.roomCondition, medbay: { status: "awaiting-commission" } },
      systems: { ...opening.systems, drive: { status: "awaiting-commission" } },
    };

    expect(missedWork(missed)).toEqual([
      "The air scrubber in bay 2 still awaits commissioning: last watch's crew didn't get to it.",
      "The medbay still awaits commissioning: last watch's crew didn't get to it.",
      "The drive still awaits commissioning: last watch's crew didn't get to it.",
    ]);
  });

  test("a ship with nothing waiting has no line", () => {
    expect(missedWork(afterTheRay(createShip(2), 2))).toEqual([]);
  });
});
