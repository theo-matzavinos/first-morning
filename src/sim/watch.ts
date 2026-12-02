import type { Bay, BayId } from "./bays";
import { isBreachResolved } from "./breach";
import { clone } from "./clone";
import { randomSpot } from "./crew";
import { eachDoor, eachRoom, roomArea, SIDE_ROOM_IDS, type DoorId, type RoomId } from "./deck";
import { dockedDrones, type Drone } from "./drones";
import { checkFailure } from "./failure";
import { nextFloat, nextInt, pick, toSeed, type RngSource } from "./rng";
import type { Person, Resources, Ship } from "./ship";
import { TICKS_PER_SECOND } from "./step";

export type Activity = "idle" | "walking" | "eating" | "sleeping" | "working" | "fleeing";

export type CrewMember = Person & {
  alive: boolean;
  roomId: RoomId;
  // Deck tile coordinates.
  x: number;
  y: number;
  // Urgency from 0 to 1.
  needs: { eat: number; sleep: number; work: number };
  activity: Activity;
  // Doors still to pass on the way to the target.
  route: DoorId[];
  target: { roomId: RoomId; x: number; y: number } | null;
  // Consecutive ticks in a room without breathable air; death at 100 (10 s).
  ticksWithoutAir: number;
};

export type Breach = {
  roomId: RoomId;
  startTick: number;
  patched: boolean;
};

export type Failure = "crew-dead" | "air-out";

// One watch's full state: plain JSON-safe data. `issue` and `step` return a new
// Watch; nothing mutates one after it is returned.
export type Watch = {
  seed: number;
  // Ticks stepped so far.
  tick: number;
  // PRNG state.
  rng: number;
  // The dead stay, with alive: false.
  crew: CrewMember[];
  nextCrewNumber: number;
  // Air in tile-volumes; a full room holds its area.
  rooms: Record<RoomId, { powered: boolean; air: number }>;
  doors: Record<DoorId, { open: boolean }>;
  resources: Resources;
  // The Ship's bays, unchanged for the whole watch.
  bays: Record<BayId, Bay>;
  // Each bay's power switch (toggleModulePower); endWatch hands it back.
  modulePower: Record<BayId, boolean>;
  drones: Drone[];
  breach: Breach;
  failure: Failure | null;
};

const BREACH_EARLIEST_TICK = 30 * TICKS_PER_SECOND;
const BREACH_LATEST_TICK = 90 * TICKS_PER_SECOND;
const STARTING_NEED_MAX = 0.6;

export function startWatch(ship: Ship, seed: number): Watch {
  const carried = clone(ship);
  const normalisedSeed = toSeed(seed);
  const source: RngSource = { rng: normalisedSeed };
  const rooms = eachRoom((roomId) => ({
    powered: carried.roomPower[roomId],
    air: roomArea(roomId),
  }));

  // A breach sealed but never patched is this watch's crisis, already airless;
  // otherwise one is scheduled at a seeded time and room.
  const carriedBreach = carried.breachedRoom;
  let breach: Breach;

  if (carriedBreach === null) {
    breach = {
      roomId: pick(source, SIDE_ROOM_IDS),
      startTick: nextInt(source, BREACH_EARLIEST_TICK, BREACH_LATEST_TICK),
      patched: false,
    };
  } else {
    breach = { roomId: carriedBreach, startTick: 0, patched: false };
    rooms[carriedBreach].air = 0;
  }

  const startingRooms: RoomId[] = [];

  for (const roomId of SIDE_ROOM_IDS) {
    if (roomId !== carriedBreach) {
      startingRooms.push(roomId);
    }
  }

  const crew: CrewMember[] = [];

  for (const person of carried.crew) {
    const roomId = pick(source, startingRooms);
    const spot = randomSpot(source, roomId);
    const eat = nextFloat(source) * STARTING_NEED_MAX;
    const sleep = nextFloat(source) * STARTING_NEED_MAX;
    let work = 0;

    if (person.skill !== null) {
      work = nextFloat(source) * STARTING_NEED_MAX;
    }

    crew.push({
      ...person,
      alive: true,
      roomId,
      x: spot.x,
      y: spot.y,
      needs: { eat, sleep, work },
      activity: "idle",
      route: [],
      target: null,
      ticksWithoutAir: 0,
    });
  }

  const watch: Watch = {
    seed: normalisedSeed,
    tick: 0,
    rng: source.rng,
    crew,
    nextCrewNumber: carried.nextCrewNumber,
    rooms,
    doors: eachDoor((doorId) => ({ open: carried.doorOpen[doorId] })),
    resources: carried.resources,
    bays: carried.bays,
    modulePower: carried.modulePower,
    drones: dockedDrones(),
    breach,
    failure: null,
  };

  // A ship handed over with nobody alive or no air starts already failed.
  checkFailure(watch);

  return watch;
}

// End watch is offered only when the run hasn't failed and the breach is sealed
// or patched. It reads the latest snapshot, commands issued since the last tick
// included.
export function canEndWatch(watch: Watch): boolean {
  return watch.failure === null && isBreachResolved(watch);
}

export function endWatch(watch: Watch): Ship {
  if (!canEndWatch(watch)) {
    throw new Error(
      "endWatch needs a watch that hasn't failed and whose breach is sealed or patched",
    );
  }

  const crew: Person[] = [];

  for (const member of watch.crew) {
    if (member.alive) {
      crew.push({ id: member.id, name: member.name, age: member.age, skill: member.skill });
    }
  }

  let breachedRoom: RoomId | null = watch.breach.roomId;

  if (watch.breach.patched) {
    breachedRoom = null;
  }

  return clone({
    crew,
    nextCrewNumber: watch.nextCrewNumber,
    resources: watch.resources,
    roomPower: eachRoom((roomId) => watch.rooms[roomId].powered),
    doorOpen: eachDoor((doorId) => watch.doors[doorId].open),
    breachedRoom,
    bays: watch.bays,
    modulePower: watch.modulePower,
  });
}
