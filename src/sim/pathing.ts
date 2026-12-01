import { isBreathable } from "./air";
import { DOOR_IDS, DECK, otherSide, type DoorId, type RoomId } from "./deck";
import type { Watch } from "./watch";

// Crew move room to room through open doors. A flight route may cross any room
// to reach air; a routine route only passes through breathable rooms, so nobody
// walks through a venting room on the way to dinner.
export type RouteMode = "flight" | "routine";

// Every reachable room with the doors to pass, nearest first (fewest doors;
// ties in door order).
export function routesFrom(watch: Watch, from: RoomId, mode: RouteMode): Map<RoomId, DoorId[]> {
  const routes = new Map<RoomId, DoorId[]>([[from, []]]);
  const queue: { roomId: RoomId; route: DoorId[] }[] = [{ roomId: from, route: [] }];

  // The loop also visits entries pushed while it runs.
  for (const { roomId, route } of queue) {
    for (const doorId of DOOR_IDS) {
      const door = DECK.doors[doorId];
      const joinsRoom = door.rooms[0] === roomId || door.rooms[1] === roomId;

      if (!joinsRoom || !watch.doors[doorId].open) {
        continue;
      }

      const next = otherSide(doorId, roomId);
      const isEnterable = mode === "flight" || isBreathable(watch, next);

      if (routes.has(next) || !isEnterable) {
        continue;
      }

      const nextRoute = [...route, doorId];

      routes.set(next, nextRoute);
      queue.push({ roomId: next, route: nextRoute });
    }
  }

  return routes;
}
