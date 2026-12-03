import { describe, expect, test } from "vitest";

import { ROOM_IDS } from "./deck";
import { afterTheRay, ARCHIVE_RECORDS, createShip, RAY } from "./index";

const SEEDS = [1, 5, 42, 164, 2 ** 32 - 1];
// The pods the P5 prototypes' damage stream picked for these runs (checked
// against their damagedAtRay, prototype-1.patch).
const PROTOTYPE_DAMAGED: Record<number, string[]> = {
  1: ["sleeper-1", "sleeper-2", "sleeper-5"],
  201: ["sleeper-1", "sleeper-2", "sleeper-3"],
};

describe("afterTheRay", () => {
  test.each(SEEDS)("seed %i: the first five awake, the bank intact, 40 feedstock", (seed) => {
    const fresh = createShip(seed);
    const ship = afterTheRay(fresh, seed);

    expect(ship.crew.map((person) => person.id)).toEqual([
      "crew-1",
      "crew-2",
      "crew-3",
      "crew-4",
      "crew-5",
    ]);
    expect(ship.crew).toEqual(fresh.crew.slice(0, 5));
    // The sleepers and embryos are untouched; only some pods are damaged.
    expect(ship.cryo.embryos).toBe(fresh.cryo.embryos);
    expect(ship.cryo.sleepers.map(({ pod: _pod, ...sleeper }) => sleeper)).toEqual(
      fresh.cryo.sleepers.map(({ pod: _pod, ...sleeper }) => sleeper),
    );
    expect(ship.nextCrewNumber).toBe(fresh.nextCrewNumber);
    expect(ship.resources).toEqual({ ...fresh.resources, feedstock: RAY.salvage });
    expect(RAY.salvage).toBe(40);
  });

  test.each(SEEDS)("seed %i: hydroponics, the medbay and the archive offline", (seed) => {
    const ship = afterTheRay(createShip(seed), seed);
    const offline: string[] = [];

    for (const roomId of ROOM_IDS) {
      const condition = ship.roomCondition[roomId];

      if (condition.status !== "online") {
        expect(condition).toEqual({ status: "offline" });
        offline.push(roomId);
      }
    }

    expect(offline).toEqual(["hydroponics", "medbay", "archive"]);
    // Switches stay on; the watch reads the condition (rooms.ts).
    expect(ship.roomPower).toEqual(createShip(seed).roomPower);
  });

  test.each(SEEDS)("seed %i: the drive and navigation damaged", (seed) => {
    expect(afterTheRay(createShip(seed), seed).systems).toEqual({
      drive: { status: "damaged" },
      navigation: { status: "damaged" },
    });
  });

  test.each(SEEDS)("seed %i: three distinct records corrupted, in archive order", (seed) => {
    const { corrupted } = afterTheRay(createShip(seed), seed);
    const inArchiveOrder: string[] = [];

    for (const record of ARCHIVE_RECORDS) {
      if (corrupted.includes(record)) {
        inArchiveOrder.push(record);
      }
    }

    expect(corrupted).toHaveLength(3);
    expect(corrupted).toEqual(inArchiveOrder);
  });

  test.each(SEEDS)("seed %i: three pods damaged, the rest sound", (seed) => {
    const fresh = createShip(seed);
    const { cryo } = afterTheRay(fresh, seed);

    expect(fresh.cryo.sleepers.every((sleeper) => sleeper.pod === "sound")).toBe(true);
    expect(cryo.sleepers.filter((sleeper) => sleeper.pod === "damaged")).toHaveLength(
      RAY.damagedPods,
    );
    expect(RAY.damagedPods).toBe(3);
  });

  test("runs 1 and 201 damage the pods the P5 prototypes measured", () => {
    expect(damagedIds(1)).toEqual(PROTOTYPE_DAMAGED[1]);
    expect(damagedIds(201)).toEqual(PROTOTYPE_DAMAGED[201]);
  });

  test("run 4 corrupts the engineering, history and doctrine manuals (the balance replays' stream)", () => {
    expect(afterTheRay(createShip(4), 4).corrupted).toEqual([
      "manual:engineering",
      "manual:history",
      "manual:doctrine",
    ]);
  });

  test("seeded: the same seed corrupts the same records and damages the same pods, and seeds differ", () => {
    const picks = new Set<string>();
    const pods = new Set<string>();

    for (let seed = 0; seed < 40; seed += 1) {
      const ship = afterTheRay(createShip(seed), seed);

      expect(afterTheRay(createShip(seed), seed)).toEqual(ship);
      picks.add(ship.corrupted.join(","));
      pods.add(damagedIds(seed).join(","));
    }

    expect(picks.size).toBeGreaterThan(1);
    expect(pods.size).toBeGreaterThan(1);
  });

  test("leaves the undamaged ship as it was", () => {
    const fresh = createShip(7);
    const before = structuredClone(fresh);

    afterTheRay(fresh, 7);

    expect(fresh).toEqual(before);
    expect(fresh.roomCondition.archive).toEqual({ status: "online" });
    expect(fresh.systems).toEqual({
      drive: { status: "working" },
      navigation: { status: "working" },
    });
    expect(fresh.corrupted).toEqual([]);
  });
});

function damagedIds(seed: number): string[] {
  const { cryo } = afterTheRay(createShip(seed), seed);

  return cryo.sleepers.filter((sleeper) => sleeper.pod === "damaged").map((sleeper) => sleeper.id);
}
