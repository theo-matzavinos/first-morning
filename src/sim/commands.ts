import type { BayId } from "./bays";
import { clone } from "./clone";
import type { DoorId, RoomId } from "./deck";
import { canCoverTeam, canDispatchDrone, launchCover, launchDrone } from "./drones";
import { canLaunchEva, canRecall, launchEva, recallTeam } from "./eva";
import { canSwitchModule } from "./modules";
import { canToggleRoomPower } from "./rooms";
import type { CrewId } from "./ship";
import { canRecallCrew, canSendCrew, recallCrew, sendCrew, type TaskId } from "./tasks";
import type { Watch } from "./watch";

export type Command =
  | { type: "toggleDoor"; doorId: DoorId }
  // Only an online room has a switch (rooms.ts).
  | { type: "toggleRoomPower"; roomId: RoomId }
  // Only a built module that draws power has a switch.
  | { type: "toggleModulePower"; bayId: BayId }
  // The first docked drone heads for the breach.
  | { type: "dispatchDrone" }
  // The picked crew, 1–3 in order, head out through the airlock: once a watch.
  | { type: "launchEva"; crewIds: readonly CrewId[] }
  // The first docked drone heads out to take the next hazard for the team.
  | { type: "coverTeam" }
  // Everyone on EVA turns back: once a watch.
  | { type: "recall" }
  // The crew named, in order, leave what they are doing for an open task.
  | { type: "sendCrew"; taskId: TaskId; crewIds: readonly CrewId[] }
  // The crew named leave their tasks and go back to their own needs.
  | { type: "recallCrew"; crewIds: readonly CrewId[] };

// Applies a player's command at once, without time passing, so it works while
// paused too. A command that can't apply returns the same watch.
export function issue(watch: Watch, command: Command): Watch {
  if (watch.failure !== null) {
    return watch;
  }

  if (command.type === "dispatchDrone" && !canDispatchDrone(watch)) {
    return watch;
  }

  if (command.type === "toggleRoomPower" && !canToggleRoomPower(watch, command.roomId)) {
    return watch;
  }

  if (command.type === "toggleModulePower" && !canSwitchModule(watch, command.bayId)) {
    return watch;
  }

  if (command.type === "launchEva" && !canLaunchEva(watch, command.crewIds)) {
    return watch;
  }

  if (command.type === "coverTeam" && !canCoverTeam(watch)) {
    return watch;
  }

  if (command.type === "recall" && !canRecall(watch)) {
    return watch;
  }

  if (command.type === "sendCrew" && !canSendCrew(watch, command.taskId, command.crewIds)) {
    return watch;
  }

  if (command.type === "recallCrew" && !canRecallCrew(watch, command.crewIds)) {
    return watch;
  }

  const draft = clone(watch);

  switch (command.type) {
    case "toggleDoor": {
      const door = draft.doors[command.doorId];

      door.open = !door.open;

      break;
    }
    case "toggleRoomPower": {
      const room = draft.rooms[command.roomId];

      room.powered = !room.powered;

      break;
    }
    case "toggleModulePower": {
      draft.modulePower[command.bayId] = !draft.modulePower[command.bayId];

      break;
    }
    case "dispatchDrone": {
      launchDrone(draft);

      break;
    }
    case "launchEva": {
      launchEva(draft, command.crewIds);

      break;
    }
    case "coverTeam": {
      launchCover(draft);

      break;
    }
    case "recall": {
      recallTeam(draft);

      break;
    }
    case "sendCrew": {
      sendCrew(draft, command.taskId, command.crewIds);

      break;
    }
    case "recallCrew": {
      recallCrew(draft, command.crewIds);

      break;
    }
  }

  return draft;
}
