import type { Bay, BayId } from "./bays";
import type { ArchiveRecordId, Restoring } from "./archive-records";
import { isBreachResolved } from "./breach";
import { clone } from "./clone";
import type { CryoBank } from "./cryo";
import { randomSpot } from "./crew";
import { eachDoor, eachRoom, roomArea, SIDE_ROOM_IDS, type DoorId, type RoomId } from "./deck";
import { drillSeed } from "./drill";
import { dockedDrones, type Drone } from "./drones";
import { isOutside, startExpedition, type Eva, type Expedition } from "./expedition";
import { checkFailure } from "./failure";
import { nextFloat, nextInt, pick, toSeed, type RngSource } from "./rng";
import { isOnline, type RoomCondition, type SystemCondition, type SystemId } from "./rooms";
import type { Person, Resources, Ship } from "./ship";
import { addTask, blocksEndWatch, seedTasks, TASK_SALT, type Task, type TaskId } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

// "eva": outside the ship, or walking to the airlock to leave (CrewMember.eva).
// "tasked": sent to a task (CrewMember.task), walking to it or working it.
export type Activity =
  | "idle"
  | "walking"
  | "eating"
  | "sleeping"
  | "working"
  | "fleeing"
  | "eva"
  | "tasked";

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
  // Set from launch until the member is back aboard or dies outside.
  eva: Eva | null;
  // The task the player sent them to, until it closes or they are recalled,
  // released or launched on EVA (tasks.ts).
  task: TaskId | null;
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
  // The task stream's PRNG state (seed ^ TASK_SALT): only tasks draw from it.
  taskRng: number;
  // The dead stay, with alive: false.
  crew: CrewMember[];
  nextCrewNumber: number;
  // Air in tile-volumes; a full room holds its area.
  rooms: Record<RoomId, { powered: boolean; air: number }>;
  doors: Record<DoorId, { open: boolean }>;
  resources: Resources;
  // The Ship's bays; only a commission live step changes one (docs/adr/0014).
  bays: Record<BayId, Bay>;
  // Each bay's power switch (toggleModulePower); endWatch hands it back.
  modulePower: Record<BayId, boolean>;
  drones: Drone[];
  // A breach watch has a breach; an expedition watch has an expedition
  // instead. Never both, never neither.
  breach: Breach | null;
  expedition: Expedition | null;
  // In the order they were added; closed tasks stay, done or escalated.
  tasks: Task[];
  // Copied from the Ship; set when EVA crew bring a probe's record aboard.
  recoveredRecord: boolean;
  // Copied from the Ship and handed back unchanged: a watch covers no distance.
  distance: number;
  // Copied from the Ship and handed back: the deck draws the vault from it.
  // Only a generation turn wakes or thaws; a pod splice live step makes a
  // repaired pod sound (docs/adr/0014), and a pod alarm that runs out sets its
  // sleeper's alarmRanOut (pod-alarm.ts), which the vault doesn't draw.
  cryo: CryoBank;
  // Copied from the Ship and handed back unchanged: only births move it.
  genePool: number;
  // Copied from the Ship and handed back: a room that isn't online stays
  // unpowered (rooms.ts); only a generation turn repairs, and only a commission
  // live step brings a repaired room online (docs/adr/0014).
  roomCondition: Record<RoomId, RoomCondition>;
  // Copied from the Ship and handed back: the sidebar reads navigation; only
  // live steps change them, commissioning the drive or splicing navigation
  // back (docs/adr/0014).
  systems: Record<SystemId, SystemCondition>;
  // Carried for the generation turn; nothing in a watch reads them.
  corrupted: ArchiveRecordId[];
  // Copied from the Ship and handed back: the restore awaiting its splice. A
  // record splice live step marks a record spliced, and clears a navigation
  // restore once navigation works (docs/adr/0014).
  restoring: Restoring | null;
  failure: Failure | null;
};

const BREACH_EARLIEST_TICK = 30 * TICKS_PER_SECOND;
const BREACH_LATEST_TICK = 90 * TICKS_PER_SECOND;
const STARTING_NEED_MAX = 0.6;

// `drill` adds one drill (src/sim/drill.ts), for tests and the dev lever.
export function startWatch(ship: Ship, seed: number, { drill = false } = {}): Watch {
  if (ship.expedition !== null && ship.breachedRoom !== null) {
    throw new Error("an expedition watch can't carry a breach");
  }

  const carried = clone(ship);
  const normalisedSeed = toSeed(seed);
  const source: RngSource = { rng: normalisedSeed };
  const rooms = eachRoom((roomId) => ({
    powered: carried.roomPower[roomId] && isOnline(carried.roomCondition[roomId]),
    air: roomArea(roomId),
  }));

  // An expedition watch has no breach. Otherwise a breach sealed but never
  // patched is this watch's crisis, already airless, or one is scheduled at a
  // seeded time and room.
  const carriedBreach = carried.breachedRoom;
  let breach: Breach | null = null;

  if (carriedBreach !== null) {
    breach = { roomId: carriedBreach, startTick: 0, patched: false };
    rooms[carriedBreach].air = 0;
  } else if (carried.expedition === null) {
    breach = {
      roomId: pick(source, SIDE_ROOM_IDS),
      startTick: nextInt(source, BREACH_EARLIEST_TICK, BREACH_LATEST_TICK),
      patched: false,
    };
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
      eva: null,
      task: null,
    });
  }

  const watch: Watch = {
    seed: normalisedSeed,
    tick: 0,
    rng: source.rng,
    taskRng: 0,
    crew,
    nextCrewNumber: carried.nextCrewNumber,
    rooms,
    doors: eachDoor((doorId) => ({ open: carried.doorOpen[doorId] })),
    resources: carried.resources,
    bays: carried.bays,
    modulePower: carried.modulePower,
    drones: dockedDrones(),
    breach,
    expedition: null,
    tasks: [],
    recoveredRecord: carried.recoveredRecord,
    distance: carried.distance,
    cryo: carried.cryo,
    genePool: carried.genePool,
    roomCondition: carried.roomCondition,
    systems: carried.systems,
    corrupted: carried.corrupted,
    restoring: carried.restoring,
    failure: null,
  };

  // Rolled after the crew, so a breach watch's draws keep their order.
  if (carried.expedition !== null) {
    watch.expedition = startExpedition(source, carried.expedition);
    watch.rng = source.rng;
  }

  // From a stream of their own, after every draw above, so no draw moves.
  const taskSource: RngSource = { rng: toSeed(normalisedSeed ^ TASK_SALT) };

  watch.tasks = seedTasks(carried, taskSource);

  if (drill) {
    addTask(watch.tasks, drillSeed(taskSource, breach?.roomId ?? null), 0);
  }

  watch.taskRng = taskSource.rng;

  // A ship handed over with nobody alive or no air starts already failed.
  checkFailure(watch);

  return watch;
}

// End watch is offered only when the run hasn't failed, the breach (if any) is
// sealed or patched, no incident is pending or open (tasks.ts) and nobody
// alive is outside. It reads the latest snapshot, commands issued since the
// last tick included.
export function canEndWatch(watch: Watch): boolean {
  if (watch.failure !== null || !isBreachResolved(watch) || blocksEndWatch(watch)) {
    return false;
  }

  return !watch.crew.some((member) => member.alive && isOutside(member));
}

export function endWatch(watch: Watch): Ship {
  if (!canEndWatch(watch)) {
    throw new Error(
      "endWatch needs a watch that hasn't failed, whose breach is sealed or patched, with no incident pending or open and nobody alive outside",
    );
  }

  const crew: Person[] = [];

  for (const member of watch.crew) {
    if (member.alive) {
      crew.push({
        id: member.id,
        name: member.name,
        age: member.age,
        skill: member.skill,
        origin: member.origin,
        integrated: member.integrated,
      });
    }
  }

  let breachedRoom: RoomId | null = null;

  if (watch.breach !== null && !watch.breach.patched) {
    breachedRoom = watch.breach.roomId;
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
    // An expedition lasts one watch.
    expedition: null,
    recoveredRecord: watch.recoveredRecord,
    distance: watch.distance,
    cryo: watch.cryo,
    genePool: watch.genePool,
    roomCondition: watch.roomCondition,
    systems: watch.systems,
    corrupted: watch.corrupted,
    restoring: watch.restoring,
  });
}
