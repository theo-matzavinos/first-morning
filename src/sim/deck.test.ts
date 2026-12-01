import { expect, test } from "vitest";

import { DECK, DOOR_IDS, ROOM_IDS, type RoomLayout } from "./deck";
import { routesFrom } from "./pathing";
import { createShip, startWatch } from "./index";

function isOnEdge(room: RoomLayout, x: number, y: number): boolean {
  const isWithinX = x >= room.x && x <= room.x + room.width;
  const isWithinY = y >= room.y && y <= room.y + room.height;
  const isOnVerticalWall = (x === room.x || x === room.x + room.width) && isWithinY;
  const isOnHorizontalWall = (y === room.y || y === room.y + room.height) && isWithinX;

  return isOnVerticalWall || isOnHorizontalWall;
}

test("every door sits on the wall between the two rooms it joins", () => {
  for (const doorId of DOOR_IDS) {
    const door = DECK.doors[doorId];

    for (const roomId of door.rooms) {
      expect(isOnEdge(DECK.rooms[roomId], door.x, door.y), `${doorId} on ${roomId}`).toBe(true);
    }
  }
});

test("every room is reachable from the corridor with the doors open", () => {
  const routes = routesFrom(startWatch(createShip(1), 1), "corridor", "flight");

  for (const roomId of ROOM_IDS) {
    expect(routes.has(roomId), roomId).toBe(true);
  }
});
