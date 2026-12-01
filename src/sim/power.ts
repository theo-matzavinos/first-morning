import { DECK, ROOM_IDS, type RoomId } from "./deck";
import type { Watch } from "./watch";

// The reactor burns fuel for whatever the powered rooms draw. With no fuel,
// nothing is powered, so life support stops everywhere.

const FUEL_PER_DRAW_SECOND = 0.08;
const HYDROPONICS_WATER_PER_SECOND = 0.05;
const FOOD_PER_WATER = 1;

export function isRoomPowered(watch: Watch, roomId: RoomId): boolean {
  return watch.rooms[roomId].powered && watch.resources.fuel > 0;
}

export function powerDraw(watch: Watch): number {
  let draw = 0;

  for (const roomId of ROOM_IDS) {
    if (isRoomPowered(watch, roomId)) {
      draw += DECK.rooms[roomId].powerDraw;
    }
  }

  return draw;
}

export function runPower(draft: Watch, seconds: number): void {
  const resources = draft.resources;
  const isHydroponicsRunning = isRoomPowered(draft, "hydroponics");
  const burn = powerDraw(draft) * FUEL_PER_DRAW_SECOND * seconds;

  resources.fuel = Math.max(0, resources.fuel - burn);

  if (isHydroponicsRunning) {
    const water = Math.min(HYDROPONICS_WATER_PER_SECOND * seconds, resources.water);

    resources.water -= water;
    resources.food += water * FOOD_PER_WATER;
  }
}
