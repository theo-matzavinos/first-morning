// The power rules imported first, as the deck or a sim caller might: power.ts
// reads fault.ts, whose imports lead back through crew.ts to power.ts and to
// the registry. Nothing may read a kind or a cyclic binding while modules
// initialise. Keep `./power` the first import.
import { isRoomPowered } from "./power";
import { FAULT } from "./fault";
import { TASK_KINDS } from "./tasks";
import { startWatch } from "./watch";
import { createShip } from "./ship";

import { expect, test } from "vitest";

test("entering through the power rules, the fault is the registry's entry and a watch starts", () => {
  expect(TASK_KINDS.fault).toBe(FAULT);

  const watch = startWatch(createShip(1), 1);

  expect(isRoomPowered(watch, "quarters")).toBe(true);
});
