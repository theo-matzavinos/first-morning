// The one deck a watch is played on: a fixed, hand-authored layout in deck tile
// coordinates. It never changes, so it lives here as data rather than in state.

export type RoomId =
  | "quarters"
  | "galley"
  | "hydroponics"
  | "reactor"
  | "medbay"
  | "archive"
  | "corridor";

export type DoorId =
  | "corridor-quarters"
  | "corridor-galley"
  | "corridor-hydroponics"
  | "corridor-reactor"
  | "corridor-medbay"
  | "corridor-archive"
  | "galley-hydroponics";

// Layouts are read-only, at the type level and frozen at runtime: the sim reads
// them every tick, so a view must not be able to move a wall or a door.
export type RoomLayout = {
  readonly id: RoomId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly powerDraw: number;
  // How many people the room keeps alive awake (life-support.ts).
  readonly lifeSupport: number;
};

export type DoorLayout = {
  readonly id: DoorId;
  readonly rooms: readonly [RoomId, RoomId];
  readonly x: number;
  readonly y: number;
};

//  x: 0       8       16      24
//  y0 +-------+-------+-------+
//     |quarters| galley D hydro |
//  y4 +---D---+---D---+---D---+
//     |          corridor        |
//  y6 +---D---+---D---+---D---+
//     |reactor | medbay | archive|
//  y10+-------+-------+-------+
const ROOMS: Record<RoomId, RoomLayout> = {
  quarters: { id: "quarters", x: 0, y: 0, width: 8, height: 4, powerDraw: 1, lifeSupport: 5 },
  galley: { id: "galley", x: 8, y: 0, width: 8, height: 4, powerDraw: 1, lifeSupport: 2 },
  hydroponics: {
    id: "hydroponics",
    x: 16,
    y: 0,
    width: 8,
    height: 4,
    powerDraw: 3,
    lifeSupport: 2,
  },
  reactor: { id: "reactor", x: 0, y: 6, width: 8, height: 4, powerDraw: 3, lifeSupport: 0 },
  medbay: { id: "medbay", x: 8, y: 6, width: 8, height: 4, powerDraw: 1, lifeSupport: 2 },
  archive: { id: "archive", x: 16, y: 6, width: 8, height: 4, powerDraw: 1, lifeSupport: 0 },
  corridor: { id: "corridor", x: 0, y: 4, width: 24, height: 2, powerDraw: 1, lifeSupport: 0 },
};

// Air flows through doors in this order each tick: the six corridor doors, then
// galley-hydroponics.
const DOORS: Record<DoorId, DoorLayout> = {
  "corridor-quarters": { id: "corridor-quarters", rooms: ["corridor", "quarters"], x: 4, y: 4 },
  "corridor-galley": { id: "corridor-galley", rooms: ["corridor", "galley"], x: 12, y: 4 },
  "corridor-hydroponics": {
    id: "corridor-hydroponics",
    rooms: ["corridor", "hydroponics"],
    x: 20,
    y: 4,
  },
  "corridor-reactor": { id: "corridor-reactor", rooms: ["corridor", "reactor"], x: 4, y: 6 },
  "corridor-medbay": { id: "corridor-medbay", rooms: ["corridor", "medbay"], x: 12, y: 6 },
  "corridor-archive": { id: "corridor-archive", rooms: ["corridor", "archive"], x: 20, y: 6 },
  "galley-hydroponics": { id: "galley-hydroponics", rooms: ["galley", "hydroponics"], x: 16, y: 2 },
};

for (const door of Object.values(DOORS)) {
  Object.freeze(door.rooms);
}

export const DECK: {
  readonly rooms: Readonly<Record<RoomId, RoomLayout>>;
  readonly doors: Readonly<Record<DoorId, DoorLayout>>;
} = Object.freeze({ rooms: freezeEach(ROOMS), doors: freezeEach(DOORS) });

function freezeEach<Key extends string, Layout extends object>(
  layouts: Record<Key, Layout>,
): Readonly<Record<Key, Layout>> {
  for (const layout of Object.values<Layout>(layouts)) {
    Object.freeze(layout);
  }

  return Object.freeze(layouts);
}

// Life support tops rooms up in this order: the six rooms, then the corridor.
export const ROOM_IDS: readonly RoomId[] = Object.freeze([
  "quarters",
  "galley",
  "hydroponics",
  "reactor",
  "medbay",
  "archive",
  "corridor",
]);

export const DOOR_IDS: readonly DoorId[] = Object.freeze([
  "corridor-quarters",
  "corridor-galley",
  "corridor-hydroponics",
  "corridor-reactor",
  "corridor-medbay",
  "corridor-archive",
  "galley-hydroponics",
]);

// Every room a breach can hit and crew can start in; the corridor is the hub.
export const SIDE_ROOM_IDS: readonly RoomId[] = Object.freeze([
  "quarters",
  "galley",
  "hydroponics",
  "reactor",
  "medbay",
  "archive",
]);

export function doorsOf(roomId: RoomId): DoorLayout[] {
  const doors: DoorLayout[] = [];

  for (const doorId of DOOR_IDS) {
    const door = DOORS[doorId];
    const joinsRoom = door.rooms[0] === roomId || door.rooms[1] === roomId;

    if (joinsRoom) {
      doors.push(door);
    }
  }

  return doors;
}

export function roomArea(roomId: RoomId): number {
  const room = ROOMS[roomId];

  return room.width * room.height;
}

export function otherSide(doorId: DoorId, roomId: RoomId): RoomId {
  const [first, second] = DOORS[doorId].rooms;

  if (first === roomId) {
    return second;
  }

  return first;
}

export function eachRoom<T>(value: (roomId: RoomId) => T): Record<RoomId, T> {
  return {
    quarters: value("quarters"),
    galley: value("galley"),
    hydroponics: value("hydroponics"),
    reactor: value("reactor"),
    medbay: value("medbay"),
    archive: value("archive"),
    corridor: value("corridor"),
  };
}

export function eachDoor<T>(value: (doorId: DoorId) => T): Record<DoorId, T> {
  return {
    "corridor-quarters": value("corridor-quarters"),
    "corridor-galley": value("corridor-galley"),
    "corridor-hydroponics": value("corridor-hydroponics"),
    "corridor-reactor": value("corridor-reactor"),
    "corridor-medbay": value("corridor-medbay"),
    "corridor-archive": value("corridor-archive"),
    "galley-hydroponics": value("galley-hydroponics"),
  };
}
