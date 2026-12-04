import { isBreathable } from "./air";
import { breachStatus, breachTask } from "./breach";
import { clone } from "./clone";
import { issue } from "./commands";
import { DECK, doorsOf, ROOM_IDS, type RoomId } from "./deck";
import { canDispatchDrone } from "./drones";
import { isRoomShorted } from "./fault";
import type { CrewId, Ship } from "./ship";
import { addTask, canSendCrew, isIncident, TASK_KINDS, type Task } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";
import { startWatch, type Breach, type Watch } from "./watch";

// Test support, not part of the sim's API (index.ts doesn't export it).

// The watch's breach; throws for a watch without one.
export function breachOf(watch: Watch): Breach {
  if (watch.breach === null) {
    throw new Error("the watch has no breach");
  }

  return watch.breach;
}

// Moves the draft's breach, or gives it one, into `roomId`, opening in the
// snapshot being built from it (draft.tick) with its full clock: a breach
// staged mid-watch. The draft keeps a single breach incident.
export function stageBreach(draft: Watch, roomId: RoomId): Task {
  const room = DECK.rooms[roomId];
  const seed = {
    kind: "breach" as const,
    roomId,
    x: room.x + room.width / 2,
    y: room.y + room.height / 2,
    opensAt: draft.tick,
    subject: null,
  };
  const existing = draft.tasks.find((task) => task.id === draft.breach?.taskId);
  let task: Task;

  if (existing === undefined) {
    task = addTask(draft.tasks, seed, draft.tick);
  } else {
    task = Object.assign(existing, seed, {
      work: 0,
      clock: TASK_KINDS.breach.clock,
      state: "open" as const,
    });
  }

  draft.breach = { roomId, taskId: task.id, patched: false };

  return task;
}

// A scripted player's answer to the breach (breach.ts), for a test's loop to
// call before each step: a drone as it opens, and its doors closed once nobody
// alive is inside, or 15 s after it opened even if someone is. The preview's
// answerIncidents (src/generation/preview.tsx) plays the same way.
export function respondToBreach(watch: Watch): Watch {
  let current = watch;
  const breach = current.breach;

  if (canDispatchDrone(current)) {
    current = issue(current, { type: "dispatchDrone" });
  }

  if (breach === null || breachStatus(current) !== "venting") {
    return current;
  }

  const isOccupied = current.crew.some((member) => member.alive && member.roomId === breach.roomId);
  const sinceOpening = current.tick - breachTask(current).opensAt;

  if (isOccupied && sinceOpening < SEAL_ANYWAY_TICKS) {
    return current;
  }

  for (const door of doorsOf(breach.roomId)) {
    if (current.doors[door.id].open) {
      current = issue(current, { type: "toggleDoor", doorId: door.id });
    }
  }

  return current;
}

// A scripted player's answer to incidents, for a test's loop to call before
// each step: the breach as respondToBreach answers it, then in task order,
// each open incident in a breathable room that nobody is on gets every free
// member its kind accepts (one member, one task). An incident whose room has no
// air is left to run out. A shorted room is sealed once it is empty, as a
// player seals a breach. The preview's answerIncidents
// (src/generation/preview.tsx) plays the same way.
export function respondToIncidents(watch: Watch): Watch {
  let current = respondToBreach(watch);

  for (const task of current.tasks) {
    const isUnattended = !current.crew.some((member) => member.task === task.id);

    if (task.state !== "open" || !isIncident(task) || !isUnattended) {
      continue;
    }

    if (!isBreathable(current, task.roomId)) {
      continue;
    }

    const crewIds: CrewId[] = [];

    for (const member of current.crew) {
      if (member.task === null && canSendCrew(current, task.id, [member.id])) {
        crewIds.push(member.id);
      }
    }

    if (crewIds.length > 0) {
      current = issue(current, { type: "sendCrew", taskId: task.id, crewIds });
    }
  }

  // A shorted room (fault.ts) vents for the rest of the watch: once nobody
  // alive is inside, close its doors so the deck keeps its air.
  for (const roomId of ROOM_IDS) {
    const isOccupied = current.crew.some((member) => member.alive && member.roomId === roomId);

    if (!isRoomShorted(current, roomId) || isOccupied) {
      continue;
    }

    for (const door of doorsOf(roomId)) {
      if (current.doors[door.id].open) {
        current = issue(current, { type: "toggleDoor", doorId: door.id });
      }
    }
  }

  return current;
}

const SEAL_ANYWAY_TICKS = 15 * TICKS_PER_SECOND;

const LIVE_STEP_KINDS: ReadonlySet<Task["kind"]> = new Set([
  "commission",
  "pod-splice",
  "record-splice",
]);

// The ship as a watch hands it back once crew have finished every live step it
// raised (docs/adr/0014), and nothing else: each step's own done hook, for
// rule tests that need the turn's work commissioned and its pods and record
// spliced without playing the watch. It runs the hooks whoever is aboard, so a
// test that needs to know crew could do the work plays the watch instead. A
// commissioned room comes back switched on, as End watch hands it over.
export function withLiveStepsDone(ship: Ship): Ship {
  const watch = startWatch(ship, 0);

  for (const task of clone(watch.tasks)) {
    if (LIVE_STEP_KINDS.has(task.kind)) {
      TASK_KINDS[task.kind].done?.(watch, task);
    }
  }

  const roomPower = { ...ship.roomPower };

  for (const roomId of ROOM_IDS) {
    const wasWaiting = ship.roomCondition[roomId].status === "awaiting-commission";

    if (wasWaiting && watch.rooms[roomId].powered) {
      roomPower[roomId] = true;
    }
  }

  return {
    ...ship,
    roomPower,
    bays: watch.bays,
    roomCondition: watch.roomCondition,
    systems: watch.systems,
    cryo: watch.cryo,
    restoring: watch.restoring,
  };
}

// The ship with every cryo pod sound, for tests about something other than
// failing pods that start from the ray's opening (which damages three).
export function withSoundPods(ship: Ship): Ship {
  const sleepers = ship.cryo.sleepers.map((sleeper) => ({ ...sleeper, pod: "sound" as const }));

  return { ...ship, cryo: { ...ship.cryo, sleepers } };
}
