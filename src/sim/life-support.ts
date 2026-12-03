import { BAY_IDS, type Bay, type BayId } from "./bays";
import { DECK, ROOM_IDS } from "./deck";
import { MODULES, type ModuleKind } from "./modules";

// How many people can be awake: the deck's rooms plus every built module that
// keeps people alive (hydroponics bay, air scrubber). A generation turn reads
// it at its start, so wakes and births never take the crew past it. A bay
// still being built adds nothing, and switches don't matter: like the years'
// burn (docs/adr/0004), it counts what is built. Numbers are the P2 balance's
// (prototype-1), to tune by play.

export type LifeSupportParts = {
  // The deck's rooms.
  rooms: number;
  // Each built module that adds places, in bay order.
  modules: { module: ModuleKind; places: number }[];
  total: number;
};

export function lifeSupportCapacity(bays: Readonly<Record<BayId, Bay>>): number {
  return lifeSupportParts(bays).total;
}

// The capacity and where it comes from, for the turn screen's line.
export function lifeSupportParts(bays: Readonly<Record<BayId, Bay>>): LifeSupportParts {
  let rooms = 0;
  const modules: LifeSupportParts["modules"] = [];

  for (const roomId of ROOM_IDS) {
    rooms += DECK.rooms[roomId].lifeSupport;
  }

  let total = rooms;

  for (const bayId of BAY_IDS) {
    const bay = bays[bayId];

    if (bay.status !== "built") {
      continue;
    }

    const places = MODULES[bay.module].lifeSupport;

    if (places > 0) {
      modules.push({ module: bay.module, places });
      total += places;
    }
  }

  return { rooms, modules, total };
}
