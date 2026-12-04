import { isBreachActive } from "./breach";
import { DECK, DOOR_IDS, ROOM_IDS, roomArea, type RoomId } from "./deck";
import { isRoomShorted } from "./fault";
import { isRoomPowered } from "./power";
import type { Watch } from "./watch";

// Each room holds air in tile-volumes (full = its area, pressure 1). Constants
// from prototype-1: an ignored breach with open doors empties the reserve in
// about 195 s; the leak alone takes 6 000 s.

const VENT_KEPT_PER_SECOND = 0.5;
const DOOR_FLOW_PER_PRESSURE_SECOND = 11;
const LIFE_SUPPORT_PER_SECOND = 1;
const RESERVE_LEAK_PER_SECOND = 0.2;

export const BREATHABLE_PRESSURE = 0.5;

// A fresh ship's reserve; an air scrubber refills it no further.
export const AIR_RESERVE_CAPACITY = 1_200;

export function pressure(watch: Watch, roomId: RoomId): number {
  return watch.rooms[roomId].air / roomArea(roomId);
}

export function isBreathable(watch: Watch, roomId: RoomId): boolean {
  return pressure(watch, roomId) >= BREATHABLE_PRESSURE;
}

export function runAir(draft: Watch, seconds: number): void {
  const breachRoomId = draft.breach?.roomId ?? null;
  const isBreachVenting = isBreachActive(draft);

  // The breached room loses its own air to space until patched, doors or not,
  // and never gets life support, so a sealed breach stays airless. A room a
  // fault shorted (fault.ts) vents the same way for the rest of the watch; a
  // room with both vents once.
  for (const roomId of ROOM_IDS) {
    const isBreached = isBreachVenting && roomId === breachRoomId;

    if (isBreached || isRoomShorted(draft, roomId)) {
      draft.rooms[roomId].air *= VENT_KEPT_PER_SECOND ** seconds;
    }
  }

  for (const doorId of DOOR_IDS) {
    if (!draft.doors[doorId].open) {
      continue;
    }

    const [from, to] = DECK.doors[doorId].rooms;
    const fromRoom = draft.rooms[from];
    const toRoom = draft.rooms[to];
    const fromArea = roomArea(from);
    const toArea = roomArea(to);
    const flow =
      DOOR_FLOW_PER_PRESSURE_SECOND * (fromRoom.air / fromArea - toRoom.air / toArea) * seconds;
    const equalising = (fromRoom.air * toArea - toRoom.air * fromArea) / (fromArea + toArea);
    let moved = flow;

    if (Math.abs(equalising) < Math.abs(flow)) {
      moved = equalising;
    }

    fromRoom.air -= moved;
    toRoom.air += moved;
  }

  const resources = draft.resources;

  for (const roomId of ROOM_IDS) {
    const isVentingRoom = isBreachVenting && roomId === breachRoomId;

    if (isVentingRoom || !isRoomPowered(draft, roomId)) {
      continue;
    }

    const room = draft.rooms[roomId];
    const topUp = Math.min(
      LIFE_SUPPORT_PER_SECOND * seconds,
      roomArea(roomId) - room.air,
      resources.airReserve,
    );

    if (topUp > 0) {
      room.air += topUp;
      resources.airReserve -= topUp;
    }
  }

  resources.airReserve = Math.max(0, resources.airReserve - RESERVE_LEAK_PER_SECOND * seconds);
}
