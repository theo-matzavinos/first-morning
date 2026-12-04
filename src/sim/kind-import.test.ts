// A kind file imported first, as a kind's own test or probe would: its imports
// lead back to the registry (drill → crew → tasks), which must not read the
// kind while it is still initialising. Keep `./drill` the first import.
import { DRILL } from "./drill";
import { TASK_KINDS } from "./tasks";

import { expect, test } from "vitest";

test("a kind imported before the registry is the registry's entry", () => {
  expect(TASK_KINDS.drill).toBe(DRILL);
});
