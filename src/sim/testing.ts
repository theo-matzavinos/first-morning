import { isBreathable } from "./air";
import { issue } from "./commands";
import { doorsOf, ROOM_IDS } from "./deck";
import { isRoomShorted } from "./fault";
import type { CrewId, Ship } from "./ship";
import { canSendCrew, isIncident } from "./tasks";
import type { Breach, Watch } from "./watch";

// Test support, not part of the sim's API (index.ts doesn't export it).

// A breach watch's breach; throws for an expedition watch.
export function breachOf(watch: Watch): Breach {
  if (watch.breach === null) {
    throw new Error("a breach watch needs a breach");
  }

  return watch.breach;
}

// A scripted player's answer to incidents, for a test's loop to call before
// each step: in task order, each open incident in a breathable room that nobody
// is on gets every free member its kind accepts (one member, one task). An
// incident whose room has no air is left to run out. A shorted room is sealed
// once it is empty, as a player seals a breach.
export function respondToIncidents(watch: Watch): Watch {
  let current = watch;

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

// The ship with every cryo pod sound, for tests about something other than
// failing pods that start from the ray's opening (which damages three).
export function withSoundPods(ship: Ship): Ship {
  const sleepers = ship.cryo.sleepers.map((sleeper) => ({ ...sleeper, pod: "sound" as const }));

  return { ...ship, cryo: { ...ship.cryo, sleepers } };
}
