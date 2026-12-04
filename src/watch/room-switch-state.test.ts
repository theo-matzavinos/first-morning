import { afterEach, describe, expect, test, vi } from "vitest";

import { addTask, createShip, DECK, startWatch, TASK_KINDS, type Watch } from "../sim";
import { roomSwitchState } from "./hud";

afterEach(() => {
  vi.restoreAllMocks();
});

// Watch 1 of a fresh ship, without its own faults: a test-owned draft.
function fresh(): Watch {
  vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValue([]);

  return structuredClone(startWatch(createShip(1), 1));
}

function withFault(watch: Watch, state: "open" | "done" | "escalated"): Watch {
  const room = DECK.rooms.galley;
  const fault = addTask(
    watch.tasks,
    { kind: "fault", roomId: "galley", x: room.x + 1, y: room.y + 1, opensAt: 0, subject: null },
    0,
  );

  fault.state = state;

  return watch;
}

describe("the HUD's room power state", () => {
  test("a room's switch position, or why it won't switch", () => {
    const watch = fresh();

    expect(roomSwitchState(watch, "galley")).toBe("On");

    watch.rooms.galley.powered = false;

    expect(roomSwitchState(watch, "galley")).toBe("Off");

    watch.roomCondition.galley = { status: "offline" };

    expect(roomSwitchState(watch, "galley")).toBe("Offline · repair in a generation turn");
  });

  test("a room a fault holds says it needs an engineer, until the fault is done", () => {
    expect(roomSwitchState(withFault(fresh(), "open"), "galley")).toBe(
      "Tripped · needs an engineer",
    );
    expect(roomSwitchState(withFault(fresh(), "done"), "galley")).toBe("On");
  });

  test("a room a fault shorted says it is venting", () => {
    expect(roomSwitchState(withFault(fresh(), "escalated"), "galley")).toBe("Shorted · venting");
  });
});
