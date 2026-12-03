import { BAY_IDS } from "./bays";
import { DECK, ROOM_IDS, type RoomId } from "./deck";
import { MODULES, type ModuleKind } from "./modules";
import { isOnline } from "./rooms";
import type { Ship } from "./ship";

// How many people can be awake: the deck's online rooms plus every built
// module that keeps people alive (hydroponics bay, air scrubber). A generation
// turn reads it at its start, so wakes and births never take the crew past it.
// An offline room, a room still being repaired and a bay still being built add
// nothing, and switches don't matter: like the years' burn (docs/adr/0004), it
// counts what is built and working. Numbers are the P2 balance's
// (prototype-1), to tune by play.

// What the count reads from the ship.
export type LifeSupportSource = Pick<Ship, "bays" | "roomCondition">;

export type LifeSupportParts = {
  // The deck's online rooms.
  rooms: number;
  // Each room that would add places but is offline or under repair, in room
  // order: what the ray took away.
  offline: { room: RoomId; places: number }[];
  // Each built module that adds places, in bay order.
  modules: { module: ModuleKind; places: number }[];
  total: number;
};

export function lifeSupportCapacity(ship: LifeSupportSource): number {
  return lifeSupportParts(ship).total;
}

// The capacity and where it comes from, for the turn screen's line.
export function lifeSupportParts(ship: LifeSupportSource): LifeSupportParts {
  let rooms = 0;
  const offline: LifeSupportParts["offline"] = [];
  const modules: LifeSupportParts["modules"] = [];

  for (const roomId of ROOM_IDS) {
    const places = DECK.rooms[roomId].lifeSupport;

    if (isOnline(ship.roomCondition[roomId])) {
      rooms += places;
    } else if (places > 0) {
      offline.push({ room: roomId, places });
    }
  }

  let total = rooms;

  for (const bayId of BAY_IDS) {
    const bay = ship.bays[bayId];

    if (bay.status !== "built") {
      continue;
    }

    const places = MODULES[bay.module].lifeSupport;

    if (places > 0) {
      modules.push({ module: bay.module, places });
      total += places;
    }
  }

  return { rooms, offline, modules, total };
}
