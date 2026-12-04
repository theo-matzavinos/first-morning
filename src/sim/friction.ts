import { isBreathable } from "./air";
import { randomSpot } from "./crew";
import { SIDE_ROOM_IDS, type RoomId } from "./deck";
import { isOutside } from "./expedition";
import { nextFloat, nextInt, pick, type RngSource } from "./rng";
import { JOURNEYMAN, type Person } from "./ship";
import { addTask, type TaskKindSpec, type TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";
import type { CrewMember, Watch } from "./watch";

// The schism's numbers (docs/adr/0009), copied as the kind's own first guesses.
const ODDS_PER_UNINTEGRATED = 0.25;
const ODDS_CAP = 0.75;
const OPENS_FROM = 20 * TICKS_PER_SECOND;
const OPENS_BY = 120 * TICKS_PER_SECOND;
// Quarrels in one watch, the seeded one and those it spreads to.
const MOST_QUARRELS = 3;

// Friction (docs/adr/0017): earthborn outside the ship's doctrine quarrel, and
// while the quarrel is open no other task work goes on in its room. An
// integrated doctrine journeyman settles it. When the clock runs out its room
// stays halted for the rest of the watch and the quarrel spreads to another
// room, three rooms at most. A watch raises one only while someone aboard can
// settle it. The numbers are first guesses for the balance slice.
export const FRICTION: TaskKindSpec = {
  name: "Friction",
  label: (task, watch) => {
    const quarreller = watch.crew.find((member) => member.id === task.subject);

    if (quarreller === undefined) {
      return task.subject ?? "unknown";
    }

    return quarreller.name;
  },
  canWork: (member) => canSettle(member),
  work: 15 * TICKS_PER_SECOND,
  clock: 60 * TICKS_PER_SECOND,
  haltsRoom: true,
  seed: (ship, source, { breachRoom }) => {
    const unintegrated = ship.crew.filter((person) => !person.integrated);
    const canBeSettled = ship.crew.some((person) => canSettle(person));
    const isPossible = ship.crew.length >= 2 && unintegrated.length > 0 && canBeSettled;

    if (!isPossible) {
      return [];
    }

    const odds = Math.min(ODDS_CAP, ODDS_PER_UNINTEGRATED * unintegrated.length);

    if (nextFloat(source) >= odds) {
      return [];
    }

    const quarreller = pick(source, unintegrated);
    const rooms: RoomId[] = [];

    for (const roomId of SIDE_ROOM_IDS) {
      if (roomId !== breachRoom) {
        rooms.push(roomId);
      }
    }

    const roomId = pick(source, rooms);
    const seed: TaskSeed = {
      kind: "friction",
      roomId,
      ...randomSpot(source, roomId),
      opensAt: nextInt(source, OPENS_FROM, OPENS_BY),
      subject: quarreller.id,
    };

    return [seed];
  },
  escalate: (draft, task) => {
    const quarrels = draft.tasks.filter((candidate) => candidate.kind === "friction");
    const living = draft.crew.filter((member) => member.alive);
    const quarrellers = living.filter((member) => isQuarreller(member));
    const canSpread =
      quarrels.length < MOST_QUARRELS && living.length >= 2 && quarrellers.length > 0;

    if (!canSpread) {
      return;
    }

    const rooms = spreadRooms(draft);

    if (rooms.length === 0) {
      return;
    }

    const source: RngSource = { rng: draft.taskRng };
    let quarreller = quarrellers.find((member) => member.id === task.subject);

    if (quarreller === undefined) {
      quarreller = pick(source, quarrellers);
    }

    const roomId = pick(source, rooms);

    addTask(
      draft.tasks,
      {
        kind: "friction",
        roomId,
        ...randomSpot(source, roomId),
        opensAt: draft.tick + 1,
        subject: quarreller.id,
      },
      draft.tick + 1,
    );

    draft.taskRng = source.rng;
  },
};

// An integrated doctrine journeyman, of either origin.
function canSettle(person: Pick<Person, "integrated" | "skill">): boolean {
  const skill = person.skill;

  if (!person.integrated || skill === null) {
    return false;
  }

  return skill.kind === "doctrine" && skill.level >= JOURNEYMAN;
}

// Alive, unintegrated and aboard: a member walking to the airlock still is,
// one who has stepped through is not (the EVA's own boundary).
function isQuarreller(member: CrewMember): boolean {
  return member.alive && !member.integrated && !isOutside(member);
}

// Side rooms a quarrel can spread to: none there yet, breathable now, and not
// the room of a breach still unpatched.
function spreadRooms(draft: Watch): RoomId[] {
  const rooms: RoomId[] = [];

  for (const roomId of SIDE_ROOM_IDS) {
    const hasQuarrel = draft.tasks.some(
      (task) => task.kind === "friction" && task.roomId === roomId,
    );
    const isUnpatchedBreach =
      draft.breach !== null && !draft.breach.patched && draft.breach.roomId === roomId;

    if (!hasQuarrel && !isUnpatchedBreach && isBreathable(draft, roomId)) {
      rooms.push(roomId);
    }
  }

  return rooms;
}
