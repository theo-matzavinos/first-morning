import { DECK, ROOM_IDS, type RoomId } from "./deck";
import { isRoomTripped } from "./fault";
import { MODULES, poweredModules, runModule } from "./modules";
import type { Watch } from "./watch";

// The reactor burns fuel for whatever the powered rooms and modules draw. With
// no fuel, nothing is powered, so life support stops everywhere. A room a fault
// has tripped (fault.ts) is unpowered whatever its switch says.

const FUEL_PER_DRAW_SECOND = 0.08;
const HYDROPONICS_WATER_PER_SECOND = 0.05;
const FOOD_PER_WATER = 1;

export function isRoomPowered(watch: Watch, roomId: RoomId): boolean {
  return watch.rooms[roomId].powered && watch.resources.fuel > 0 && !isRoomTripped(watch, roomId);
}

export function powerDraw(watch: Watch): number {
  let draw = 0;

  for (const roomId of ROOM_IDS) {
    if (isRoomPowered(watch, roomId)) {
      draw += DECK.rooms[roomId].powerDraw;
    }
  }

  for (const kind of poweredModules(watch)) {
    draw += MODULES[kind].powerDraw;
  }

  return draw;
}

// The hydroponics room and the modules are chosen before the burn, so they
// still work on the tick the fuel runs out. Life support checks power later in
// the tick (runAir), after the burn, so it stops on that tick.
export function runPower(draft: Watch, seconds: number): void {
  const resources = draft.resources;
  const isHydroponicsRunning = isRoomPowered(draft, "hydroponics");
  const runningModules = poweredModules(draft);
  const burn = powerDraw(draft) * FUEL_PER_DRAW_SECOND * seconds;

  resources.fuel = Math.max(0, resources.fuel - burn);

  if (isHydroponicsRunning) {
    const water = Math.min(HYDROPONICS_WATER_PER_SECOND * seconds, resources.water);

    resources.water -= water;
    resources.food += water * FOOD_PER_WATER;
  }

  for (const kind of runningModules) {
    runModule(kind, resources, seconds);
  }
}
