import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  breachTask,
  createShip,
  doorsOf,
  startWatch,
  step,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type Watch,
} from "../sim";
import { stageBreach } from "../sim/testing";
import { breachAnnouncement, breachLine } from "./hud";

// The breach is the watch's only incident.
beforeEach(() => {
  vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.friction, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);
  vi.spyOn(TASK_KINDS["pod-alarm"], "seed").mockReturnValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Seed 1's first watch with its breach moved to the galley, open with 1:12 of
// its clock left and nobody inside.
function galleyBreach(): Watch {
  const watch = structuredClone(startWatch(createShip(1), 1, { breach: true }));
  const task = stageBreach(watch, "galley");

  task.clock = 72 * TICKS_PER_SECOND + 5;

  for (const member of watch.crew) {
    if (member.roomId === "galley") {
      member.roomId = "corridor";
    }
  }

  return watch;
}

function seal(watch: Watch): void {
  for (const door of doorsOf("galley")) {
    watch.doors[door.id].open = false;
  }
}

function putInside(watch: Watch, count: number): void {
  for (const member of watch.crew.slice(0, count)) {
    member.roomId = "galley";
  }
}

function runOut(watch: Watch): void {
  breachTask(watch).state = "escalated";
  breachTask(watch).clock = 0;
}

describe("the sidebar's breach line", () => {
  test("before it opens: not yet, and nothing announced", () => {
    const watch = startWatch(createShip(1), 1, { breach: true });

    expect(breachLine(watch)).toBe("not yet");
    expect(breachAnnouncement(watch)).toBe("");
  });

  test("open and venting: the room, its clock and who is inside", () => {
    const watch = galleyBreach();

    putInside(watch, 2);

    expect(breachLine(watch)).toBe("Galley · venting · 1:12 left · 2 inside");
    expect(breachAnnouncement(watch)).toBe("Hull breach in the galley");
  });

  test("open and sealed, with nobody inside", () => {
    const watch = galleyBreach();

    seal(watch);

    expect(breachLine(watch)).toBe("Galley · sealed · 1:12 left");
    expect(breachAnnouncement(watch)).toBe("The galley breach is sealed");
  });

  test("patched in time: the room alone, whoever is in it", () => {
    const watch = galleyBreach();

    putInside(watch, 1);
    watch.breach = { ...watch.breach!, patched: true };
    breachTask(watch).state = "cleared";

    expect(breachLine(watch)).toBe("Galley · patched");
    expect(breachAnnouncement(watch)).toBe("The galley breach is patched");
  });

  test("run out: lost, still venting or sealed, with no clock", () => {
    const venting = galleyBreach();

    putInside(venting, 2);
    runOut(venting);

    expect(breachLine(venting)).toBe("Galley · lost · venting · 2 inside");
    expect(breachAnnouncement(venting)).toBe(
      "The galley breach ran out; the galley is lost and venting",
    );

    const sealed = galleyBreach();

    seal(sealed);
    runOut(sealed);

    expect(breachLine(sealed)).toBe("Galley · lost · sealed");
    expect(breachAnnouncement(sealed)).toBe(
      "The galley breach ran out; the galley is lost and sealed",
    );
  });

  test("patched after it ran out, in the same batch of ticks or later: still lost", () => {
    const watch = galleyBreach();

    runOut(watch);
    watch.breach = { ...watch.breach!, patched: true };

    expect(breachLine(watch)).toBe("Galley · lost · patched");
    expect(breachAnnouncement(watch)).toBe("The galley breach is patched; the galley is lost");
  });

  test("sealed and left alone, the line counts down and reads lost when the clock runs out", () => {
    let watch = galleyBreach();

    seal(watch);
    breachTask(watch).clock = 2 * TICKS_PER_SECOND;
    watch = step(watch);

    expect(breachLine(watch)).toBe("Galley · sealed · 0:01 left");

    for (let count = 0; count < 2 * TICKS_PER_SECOND; count += 1) {
      watch = step(watch);
    }

    expect(breachTask(watch).state).toBe("escalated");
    expect(breachLine(watch)).toBe("Galley · lost · sealed");
  });
});
