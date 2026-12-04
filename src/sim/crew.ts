import { isBreathable } from "./air";
import { DECK, otherSide, type RoomId } from "./deck";
import { AIRLOCK, isOutside } from "./expedition";
import { routesFrom } from "./pathing";
import { isRoomPowered } from "./power";
import { nextFloat, type RngSource } from "./rng";
import type { SkillKind } from "./ship";
import { releaseCrew, slotRoute } from "./tasks";
import type { Activity, CrewMember, Watch } from "./watch";

// Crew act on their own: they flee unbreathable rooms, and otherwise walk to a
// room that meets their most urgent need. The player only shapes the ship
// around them (doors, power, drones) and picks who goes on EVA.
//
// A member sent on EVA walks to the airlock instead; once past it they are
// outside (eva.ts) and take no part in anything here. A member the player sent
// to a task (tasks.ts) walks to their work slot with their needs on hold.

type Need = "eat" | "sleep" | "work";

type Spot = { x: number; y: number };

// Ties go to the earlier need.
const NEEDS: readonly Need[] = ["eat", "sleep", "work"];

const NEED_RISE_PER_SECOND: Record<Need, number> = { eat: 1 / 180, sleep: 1 / 300, work: 1 / 120 };
const NEED_MET_PER_SECOND: Record<Need, number> = { eat: 0.1, sleep: 0.05, work: 0.05 };
const NEED_TO_ACT = 0.4;
const ACTIVITY_FOR: Record<Need, Activity> = { eat: "eating", sleep: "sleeping", work: "working" };

const WORK_ROOMS: Record<SkillKind, RoomId> = {
  engineering: "reactor",
  medicine: "medbay",
  agriculture: "hydroponics",
  history: "archive",
  doctrine: "archive",
};

const WALK_TILES_PER_SECOND = 2;

export const EAT_FOOD_PER_SECOND = 0.2;
export const EAT_WATER_PER_SECOND = 0.3;
// Of the water a meal takes, the recycler returns this share at once.
const RECYCLED_WATER = 0.9;

export const SUFFOCATION_TICKS = 100;

export function randomSpot(source: RngSource, roomId: RoomId): Spot {
  const room = DECK.rooms[roomId];

  return {
    x: room.x + 1 + nextFloat(source) * (room.width - 2),
    y: room.y + 1 + nextFloat(source) * (room.height - 2),
  };
}

export function runCrew(draft: Watch, seconds: number): void {
  for (const member of draft.crew) {
    if (!member.alive || isOutside(member)) {
      continue;
    }

    if (member.eva !== null) {
      walkToAirlock(draft, member, seconds);
      breathe(draft, member);

      continue;
    }

    if (member.task !== null) {
      walkToTask(draft, member, seconds);
      breathe(draft, member);

      continue;
    }

    raiseNeeds(member, seconds);

    if (isBreathable(draft, member.roomId)) {
      live(draft, member, seconds);
    } else {
      flee(draft, member, seconds);
    }

    breathe(draft, member);
  }
}

// Needs don't rise on the way; runEva sees them out once they stand at the
// airlock. A closed door or a room without air on the
// route leaves them waiting where they are; air lost in their own room makes
// them drop the order and flee.
function walkToAirlock(draft: Watch, member: CrewMember, seconds: number): void {
  if (!isBreathable(draft, member.roomId)) {
    member.eva = null;
    goIdle(member);
    flee(draft, member, seconds);

    return;
  }

  const route = routesFrom(draft, member.roomId, "routine").get("corridor");

  if (route === undefined) {
    return;
  }

  member.route = route;
  walk(member, AIRLOCK, seconds);
}

// Needs neither rise nor are met on a task. A room on the way without air or
// a closed door leaves them waiting where they are; air lost in their own room
// makes them drop the task and flee. Once on their slot they stand there, and
// runTasks counts their work.
function walkToTask(draft: Watch, member: CrewMember, seconds: number): void {
  if (!isBreathable(draft, member.roomId)) {
    releaseCrew(member);
    flee(draft, member, seconds);

    return;
  }

  const slot = member.target;
  const route = slotRoute(draft, member);

  if (slot === null || route === undefined) {
    return;
  }

  member.route = route;
  walk(member, slot, seconds);
}

function raiseNeeds(member: CrewMember, seconds: number): void {
  for (const need of NEEDS) {
    const isMeetingIt = member.activity === ACTIVITY_FOR[need];
    const hasNoTrade = need === "work" && member.skill === null;

    if (isMeetingIt || hasNoTrade) {
      continue;
    }

    member.needs[need] = Math.min(1, member.needs[need] + NEED_RISE_PER_SECOND[need] * seconds);
  }
}

// Heads for the nearest breathable room, power or not, crossing any room on the
// way, and keeps checking the refuge still has air and can still be reached.
function flee(draft: Watch, member: CrewMember, seconds: number): void {
  const routes = routesFrom(draft, member.roomId, "flight");
  const refuge = member.target;
  const isRefugeSafe =
    member.activity === "fleeing" &&
    refuge !== null &&
    routes.has(refuge.roomId) &&
    isBreathable(draft, refuge.roomId);

  if (!isRefugeSafe) {
    goIdle(member);

    for (const roomId of routes.keys()) {
      if (isBreathable(draft, roomId)) {
        member.activity = "fleeing";
        member.target = { roomId, ...randomSpot(draft, roomId) };

        break;
      }
    }
  }

  const target = member.target;

  if (target === null) {
    return;
  }

  const route = routes.get(target.roomId);

  if (route === undefined) {
    return;
  }

  member.route = route;
  walk(member, target, seconds);
}

function live(draft: Watch, member: CrewMember, seconds: number): void {
  if (member.activity === "fleeing") {
    goIdle(member);

    return;
  }

  if (member.activity === "idle") {
    chooseNeed(draft, member);

    return;
  }

  if (member.activity === "walking") {
    walkToNeed(draft, member, seconds);

    return;
  }

  meetNeed(draft, member, seconds);
}

function chooseNeed(draft: Watch, member: CrewMember): void {
  const routes = routesFrom(draft, member.roomId, "routine");
  const byUrgency = [...NEEDS].sort((first, second) => member.needs[second] - member.needs[first]);

  for (const need of byUrgency) {
    if (member.needs[need] < NEED_TO_ACT) {
      return;
    }

    const roomId = roomFor(member, need);

    if (roomId === null || !isServiceable(draft, member, roomId)) {
      continue;
    }

    const route = routes.get(roomId);

    if (route === undefined) {
      continue;
    }

    member.activity = "walking";
    member.target = { roomId, ...randomSpot(draft, roomId) };
    member.route = route;

    return;
  }
}

// Rechecked every tick: a room that loses power, air or supplies, or a route
// that closes or passes through a room without air, sends the member idle.
function walkToNeed(draft: Watch, member: CrewMember, seconds: number): void {
  const target = member.target;

  if (target === null || !isServiceable(draft, member, target.roomId)) {
    goIdle(member);

    return;
  }

  const route = routesFrom(draft, member.roomId, "routine").get(target.roomId);

  if (route === undefined) {
    goIdle(member);

    return;
  }

  member.route = route;

  const hasArrived = walk(member, target, seconds);
  const need = needServedBy(member, target.roomId);

  if (hasArrived && need !== null) {
    member.activity = ACTIVITY_FOR[need];
  }
}

function meetNeed(draft: Watch, member: CrewMember, seconds: number): void {
  const need = needServedBy(member, member.roomId);

  if (need === null || !isServiceable(draft, member, member.roomId)) {
    goIdle(member);

    return;
  }

  if (need === "eat") {
    const resources = draft.resources;
    const water = Math.min(EAT_WATER_PER_SECOND * seconds, resources.water);

    resources.food -= Math.min(EAT_FOOD_PER_SECOND * seconds, resources.food);
    resources.water = resources.water - water + water * RECYCLED_WATER;
  }

  member.needs[need] = Math.max(0, member.needs[need] - NEED_MET_PER_SECOND[need] * seconds);

  if (member.needs[need] === 0) {
    goIdle(member);
  }
}

function breathe(draft: Watch, member: CrewMember): void {
  if (isBreathable(draft, member.roomId)) {
    member.ticksWithoutAir = 0;

    return;
  }

  member.ticksWithoutAir += 1;

  if (member.ticksWithoutAir >= SUFFOCATION_TICKS) {
    member.alive = false;
    releaseCrew(member);
  }
}

// Moves toward the next door on the route, or the target once no doors are
// left; returns whether the member stands on the target.
function walk(member: CrewMember, target: Spot, seconds: number): boolean {
  const nextDoor = member.route[0];
  let waypoint: Spot = target;

  if (nextDoor !== undefined) {
    waypoint = DECK.doors[nextDoor];
  }

  const dx = waypoint.x - member.x;
  const dy = waypoint.y - member.y;
  const distance = Math.hypot(dx, dy);
  const stride = WALK_TILES_PER_SECOND * seconds;

  if (distance > stride) {
    member.x += (dx / distance) * stride;
    member.y += (dy / distance) * stride;

    return false;
  }

  member.x = waypoint.x;
  member.y = waypoint.y;

  if (nextDoor !== undefined) {
    member.roomId = otherSide(nextDoor, member.roomId);
    member.route = member.route.slice(1);

    return false;
  }

  return true;
}

function goIdle(member: CrewMember): void {
  member.activity = "idle";
  member.target = null;
  member.route = [];
}

function roomFor(member: CrewMember, need: Need): RoomId | null {
  if (need === "eat") {
    return "galley";
  }

  if (need === "sleep") {
    return "quarters";
  }

  if (member.skill === null) {
    return null;
  }

  return WORK_ROOMS[member.skill.kind];
}

function needServedBy(member: CrewMember, roomId: RoomId): Need | null {
  for (const need of NEEDS) {
    if (roomFor(member, need) === roomId) {
      return need;
    }
  }

  return null;
}

// Breathable and powered; a meal also needs food and water.
function isServiceable(draft: Watch, member: CrewMember, roomId: RoomId): boolean {
  const need = needServedBy(member, roomId);

  if (need === null || !isBreathable(draft, roomId) || !isRoomPowered(draft, roomId)) {
    return false;
  }

  if (need === "eat") {
    return draft.resources.food > 0 && draft.resources.water > 0;
  }

  return true;
}
